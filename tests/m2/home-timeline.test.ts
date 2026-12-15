import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  createCapture,
  deleteCapture,
  listCaptures,
  updateCapture,
} from "@/features/home/server/capture-service";
import {
  createFocusItem,
  deleteFocusItem,
  getFocusItem,
  listFocusByRange,
  updateFocusItem,
} from "@/features/home/server/focus-service";
import {
  createItemLink,
  listItemLinks,
  listTimelineEvents,
  searchHomeItems,
} from "@/features/home/server/timeline-service";
import { initOwner, updateOwnerTimeZone } from "@/server/auth/service";
import { createPortableExport, readAndVerifyPortableExport } from "@/server/backup/export";
import { createRecoveryBackup, restoreRecoveryBackup } from "@/server/backup/recovery";
import { createDatabaseHandle } from "@/server/db";
import { applyMigrations } from "@/server/db/migrate";
import { items, timelineEvents } from "@/server/db/schema";

async function freshDb() {
  const handle = await createDatabaseHandle("pglite://memory");
  await applyMigrations(handle);
  await initOwner(handle.db, "m2-synthetic-passphrase-01", "Asia/Shanghai");
  return handle;
}

describe("M2.1 — Daily Focus slots, concurrency, idempotency, and fixed local_date", () => {
  it("enforces strictly 3 slots per local_date under concurrent race and validates inputs", async () => {
    const handle = await freshDb();
    try {
      const blank = await createFocusItem(handle.db, { localDate: "2026-12-14", title: "   " });
      expect(blank.ok).toBe(false);
      if (!blank.ok) expect(blank.status).toBe(400);

      const badDate = await createFocusItem(handle.db, {
        localDate: "2026-02-30",
        title: "不存在的日期",
      });
      expect(badDate.ok).toBe(false);
      if (!badDate.ok) expect(badDate.status).toBe(400);

      const f1 = await createFocusItem(handle.db, { localDate: "2026-12-14", title: "关注 1" });
      const f2 = await createFocusItem(handle.db, { localDate: "2026-12-14", title: "关注 2" });
      expect(f1.ok && f2.ok).toBe(true);

      // 5 concurrent writers racing for slot 3 -> strictly 1 succeeds, 4 get 409
      const race = await Promise.all(
        Array.from({ length: 5 }, (_, i) =>
          createFocusItem(handle.db, { localDate: "2026-12-14", title: `并发槽位 ${i}` }),
        ),
      );
      const winners = race.filter((r) => r.ok);
      const conflicts = race.filter((r) => !r.ok);
      expect(winners).toHaveLength(1);
      expect(conflicts).toHaveLength(4);
      for (const c of conflicts) {
        if (!c.ok) expect(c.status).toBe(409);
      }

      const dayItems = await listFocusByRange(handle.db, "2026-12-14", "2026-12-14");
      expect(dayItems).toHaveLength(3);
      expect(dayItems.map((i) => i.slot)).toEqual([1, 2, 3]);
    } finally {
      await handle.close();
    }
  });

  it("keeps fixed local_date across owner timezone changes, enforces idempotent completion & optimistic conflicts", async () => {
    const handle = await freshDb();
    try {
      const t0 = new Date("2026-12-14T10:00:00Z");
      const created = await createFocusItem(handle.db, {
        localDate: "2026-12-14",
        title: "原始关注项",
        now: t0,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      // Owner switches timezone -> stored local_date MUST NOT shift
      const tzRes = await updateOwnerTimeZone(handle.db, "America/Los_Angeles");
      expect(tzRes.ok).toBe(true);
      const fetched = await getFocusItem(handle.db, created.item.id);
      expect(fetched?.localDate).toBe("2026-12-14");

      // Complete twice -> only ONE completed event written
      const c1 = await updateFocusItem(handle.db, created.item.id, {
        done: true,
        now: new Date("2026-12-14T10:05:00Z"),
      });
      expect(c1.ok).toBe(true);
      if (!c1.ok) return;
      expect(c1.item.completedAt).not.toBeNull();

      const c2 = await updateFocusItem(handle.db, created.item.id, {
        done: true,
        now: new Date("2026-12-14T10:06:00Z"),
      });
      expect(c2.ok).toBe(true);

      const r1 = await updateFocusItem(handle.db, created.item.id, {
        done: false,
        now: new Date("2026-12-14T10:07:00Z"),
      });
      expect(r1.ok).toBe(true);
      if (!r1.ok) return;
      expect(r1.item.completedAt).toBeNull();

      const r2 = await updateFocusItem(handle.db, created.item.id, {
        done: false,
        now: new Date("2026-12-14T10:08:00Z"),
      });
      expect(r2.ok).toBe(true);

      const evRows = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, created.item.id));
      expect(evRows.map((e) => e.action).sort()).toEqual(["completed", "created", "reopened"]);

      // Optimistic concurrency conflict with stale expectedUpdatedAt
      const stale = await updateFocusItem(handle.db, created.item.id, {
        title: "过期客户端覆盖",
        expectedUpdatedAt: t0.toISOString(),
      });
      expect(stale.ok).toBe(false);
      if (!stale.ok) {
        expect(stale.status).toBe(409);
        expect(stale.latest?.id).toBe(created.item.id);
      }

      // Reschedule to another day and delete cascades timeline_events
      const moved = await updateFocusItem(handle.db, created.item.id, {
        localDate: "2026-12-15",
        expectedUpdatedAt: r1.item.updatedAt,
      });
      expect(moved.ok).toBe(true);
      if (moved.ok) expect(moved.item.localDate).toBe("2026-12-15");

      expect(await deleteFocusItem(handle.db, created.item.id)).toBe(true);
      const afterDeleteEvents = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, created.item.id));
      expect(afterDeleteEvents).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });
});

describe("M2.2 — Persistent Inbox, edit conflict, idempotent archive/restore, and cascade delete", () => {
  it("validates blank input, surfaces 409 conflicts, archives/restores idempotently, and deletes cleanly", async () => {
    const handle = await freshDb();
    try {
      const blank = await createCapture(handle.db, { body: " \n\t " });
      expect(blank.ok).toBe(false);
      if (!blank.ok) expect(blank.status).toBe(400);

      const t0 = new Date("2026-12-14T11:00:00Z");
      const created = await createCapture(handle.db, { body: "初始速记想法", now: t0 });
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      const t1 = new Date("2026-12-14T11:01:00Z");
      const edited = await updateCapture(handle.db, created.capture.id, {
        body: "修订后的速记内容",
        expectedUpdatedAt: created.capture.updatedAt,
        now: t1,
      });
      expect(edited.ok).toBe(true);
      if (!edited.ok) return;

      // Stale edit returns 409 + latest without clobbering
      const conflict = await updateCapture(handle.db, created.capture.id, {
        body: "旧版本覆盖",
        expectedUpdatedAt: t0.toISOString(),
      });
      expect(conflict.ok).toBe(false);
      if (!conflict.ok) {
        expect(conflict.status).toBe(409);
        expect(conflict.latest?.body).toBe("修订后的速记内容");
      }

      // Archive twice -> idempotent single archived event
      const a1 = await updateCapture(handle.db, created.capture.id, {
        archived: true,
        now: new Date("2026-12-14T11:02:00Z"),
      });
      const a2 = await updateCapture(handle.db, created.capture.id, {
        archived: true,
        now: new Date("2026-12-14T11:03:00Z"),
      });
      expect(a1.ok && a2.ok).toBe(true);
      expect(await listCaptures(handle.db, { archived: false })).toHaveLength(0);
      expect(await listCaptures(handle.db, { archived: true })).toHaveLength(1);

      // Restore twice -> idempotent single restored event
      const r1 = await updateCapture(handle.db, created.capture.id, {
        archived: false,
        now: new Date("2026-12-14T11:04:00Z"),
      });
      const r2 = await updateCapture(handle.db, created.capture.id, {
        archived: false,
        now: new Date("2026-12-14T11:05:00Z"),
      });
      expect(r1.ok && r2.ok).toBe(true);
      expect(await listCaptures(handle.db, { archived: false })).toHaveLength(1);

      const evRows = await handle.db
        .select()
        .from(timelineEvents)
        .where(eq(timelineEvents.itemId, created.capture.id));
      expect(evRows.map((e) => e.action).sort()).toEqual(["archived", "created", "restored"]);

      expect(await deleteCapture(handle.db, created.capture.id)).toBe(true);
      expect(
        await handle.db
          .select()
          .from(timelineEvents)
          .where(eq(timelineEvents.itemId, created.capture.id)),
      ).toHaveLength(0);
    } finally {
      await handle.close();
    }
  });
});

describe("M2.3 — Unified Timeline, timezone boundaries, item_links matrix, search, and M2 backup recovery", () => {
  it("filters timeline accurately across midnight boundary, paginates cleanly, and hydrates live summaries", async () => {
    const handle = await freshDb();
    try {
      // 2026-12-31T15:59:59Z === 2026-12-31 23:59:59 Asia/Shanghai
      const fBeforeMidnight = await createFocusItem(handle.db, {
        localDate: "2026-12-31",
        title: "跨年前一秒的关注",
        now: new Date("2026-12-31T15:59:59Z"),
      });
      // 2026-12-31T16:00:01Z === 2027-01-01 00:00:01 Asia/Shanghai
      const cAfterMidnight = await createCapture(handle.db, {
        body: "新年第一秒的速记",
        now: new Date("2026-12-31T16:00:01Z"),
      });
      const fNextMorning = await createFocusItem(handle.db, {
        localDate: "2027-01-01",
        title: "元旦早上的关注",
        now: new Date("2027-01-01T01:00:00Z"),
      });
      expect(fBeforeMidnight.ok && cAfterMidnight.ok && fNextMorning.ok).toBe(true);
      if (!fBeforeMidnight.ok || !cAfterMidnight.ok || !fNextMorning.ok) return;

      const dec31 = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        localDate: "2026-12-31",
      });
      expect(dec31.events.map((e) => e.itemId)).toEqual([fBeforeMidnight.item.id]);

      const jan01 = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        localDate: "2027-01-01",
      });
      expect(jan01.events.map((e) => e.itemId)).toEqual([
        fNextMorning.item.id,
        cAfterMidnight.capture.id,
      ]);

      // Kind filter
      const onlyCaptures = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        kind: "captures",
      });
      expect(onlyCaptures.events.map((e) => e.itemId)).toEqual([cAfterMidnight.capture.id]);

      // Cursor pagination (limit 2 -> 2 + 1, no duplicates)
      const p1 = await listTimelineEvents(handle.db, { timeZone: "Asia/Shanghai", limit: 2 });
      expect(p1.events).toHaveLength(2);
      expect(p1.nextCursor).not.toBeNull();
      const p2 = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        limit: 2,
        cursor: p1.nextCursor ?? undefined,
      });
      expect(p2.events).toHaveLength(1);
      expect(p2.nextCursor).toBeNull();
      expect([...p1.events, ...p2.events].map((e) => e.itemId)).toEqual([
        fNextMorning.item.id,
        cAfterMidnight.capture.id,
        fBeforeMidnight.item.id,
      ]);

      // Live summary hydration after editing source title
      await updateFocusItem(handle.db, fBeforeMidnight.item.id, {
        title: "修订后的跨年前关注",
      });
      const afterEdit = await listTimelineEvents(handle.db, {
        timeZone: "Asia/Shanghai",
        localDate: "2026-12-31",
      });
      expect(afterEdit.events[0]?.summary).toBe("修订后的跨年前关注");

      // Home search matches both focus and capture
      const searchRes = await searchHomeItems(handle.db, "新年", "Asia/Shanghai");
      expect(searchRes).toHaveLength(1);
      expect(searchRes[0]?.id).toBe(cAfterMidnight.capture.id);
    } finally {
      await handle.close();
    }
  });

  it("validates item_links allowed matrix and round-trips M2 data through encrypted backup & isolated restore", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "evanthe-m2-backup-"));
    const srcFilesDir = path.join(tmpDir, "src-files");
    const dstFilesDir = path.join(tmpDir, "dst-files");
    const backupFile = path.join(tmpDir, "m2.enc");
    const handle = await freshDb();
    const restoredHandle = await createDatabaseHandle("pglite://memory");
    try {
      const f = await createFocusItem(handle.db, {
        localDate: "2026-12-14",
        title: "可追溯关注项",
      });
      const c = await createCapture(handle.db, { body: "可追溯速记" });
      expect(f.ok && c.ok).toBe(true);
      if (!f.ok || !c.ok) return;

      // Synthetic M3 note row to verify allowed link target matrix
      const noteId = crypto.randomUUID();
      await handle.db.insert(items).values({ id: noteId, kind: "notes", createdAt: new Date() });

      // Disallowed: focus -> capture & self-link
      const disallowed = await createItemLink(handle.db, f.item.id, c.capture.id);
      expect(disallowed.ok).toBe(false);
      const selfLink = await createItemLink(handle.db, f.item.id, f.item.id);
      expect(selfLink.ok).toBe(false);

      // Allowed: focus -> notes & capture -> notes
      const link1 = await createItemLink(handle.db, f.item.id, noteId);
      const link2 = await createItemLink(handle.db, c.capture.id, noteId);
      expect(link1.ok && link2.ok).toBe(true);
      expect(await listItemLinks(handle.db, f.item.id)).toEqual({
        outgoing: [{ id: noteId, kind: "notes" }],
        incoming: [],
      });

      // Portable encrypted export includes M2 tables
      const portableFile = path.join(tmpDir, "portable.enc");
      const portExp = await createPortableExport(
        handle.db,
        srcFilesDir,
        portableFile,
        "portable-passphrase-synthetic-m2",
      );
      expect(portExp.itemCount).toBe(3);
      const inspected = readAndVerifyPortableExport(portableFile, "portable-passphrase-synthetic-m2");
      expect(inspected.formatVersion).toBe(2);
      expect(inspected.counts.focusItems).toBe(1);
      expect(inspected.counts.captures).toBe(1);
      expect(inspected.counts.itemLinks).toBe(2);
      expect(inspected.counts.timelineEvents).toBe(2);

      // Encrypted recovery backup -> isolated restore into empty DB
      const recExp = await createRecoveryBackup(
        handle.db,
        srcFilesDir,
        backupFile,
        "backup-passphrase-synthetic-m2",
      );
      expect(recExp.itemCount).toBe(3);

      const rec = await restoreRecoveryBackup(
        restoredHandle,
        dstFilesDir,
        backupFile,
        "backup-passphrase-synthetic-m2",
      );
      expect(rec.itemCount).toBe(3);
      expect(rec.sessionsCleared).toBe(true);

      const restoredFocus = await listFocusByRange(restoredHandle.db, "2026-12-14", "2026-12-14");
      expect(restoredFocus).toHaveLength(1);
      expect(restoredFocus[0]?.title).toBe("可追溯关注项");

      const restoredCaptures = await listCaptures(restoredHandle.db);
      expect(restoredCaptures).toHaveLength(1);
      expect(restoredCaptures[0]?.body).toBe("可追溯速记");

      const restoredLinks = await listItemLinks(restoredHandle.db, f.item.id);
      expect(restoredLinks.outgoing).toEqual([{ id: noteId, kind: "notes" }]);

      const restoredTl = await listTimelineEvents(restoredHandle.db, { timeZone: "Asia/Shanghai" });
      expect(restoredTl.events).toHaveLength(2);
    } finally {
      await handle.close();
      await restoredHandle.close();
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});
