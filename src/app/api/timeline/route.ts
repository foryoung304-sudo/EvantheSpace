import { NextResponse } from "next/server";
import { listTimelineEvents } from "@/features/home/server/timeline-service";
import { isValidIsoDate } from "@/features/home/server/types";
import { PRIVATE_NO_STORE_HEADERS, requireOwnerSession } from "@/server/auth/guard";
import { getDb } from "@/server/db";
import { ITEM_KINDS, type ItemKind } from "@/server/db/schema";

const KIND_SET = new Set<string>(ITEM_KINDS);
const MODULE_KINDS: Record<string, ItemKind[]> = {
  home: ["focus_items", "captures"],
  learning: ["learning_paths", "learning_steps", "learning_logs", "notes"],
  research: ["papers", "research_questions", "dataset_versions", "model_versions", "experiments"],
  projects: ["projects", "architecture_records", "development_logs", "milestones"],
};

export async function GET(request: Request) {
  const auth = await requireOwnerSession();
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const dateParam = url.searchParams.get("date") ?? undefined;
  if (dateParam && !isValidIsoDate(dateParam)) {
    return NextResponse.json(
      { error: "无效的日期筛选参数" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  const kindParam = url.searchParams.get("kind") ?? undefined;
  if (kindParam && !KIND_SET.has(kindParam)) {
    return NextResponse.json(
      { error: "无效的模块筛选参数" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }
  const moduleParam = url.searchParams.get("module") ?? undefined;
  const moduleKinds = moduleParam ? MODULE_KINDS[moduleParam] : undefined;
  if (moduleParam && !moduleKinds) {
    return NextResponse.json(
      { error: "无效的空间筛选参数" },
      { status: 400, headers: PRIVATE_NO_STORE_HEADERS },
    );
  }

  const cursor = url.searchParams.get("cursor") ?? undefined;
  const limitRaw = Number(url.searchParams.get("limit") ?? "20");
  const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(50, Math.floor(limitRaw))) : 20;

  const db = await getDb();
  const result = await listTimelineEvents(db, {
    timeZone: auth.owner.timeZone,
    localDate: dateParam,
    kind: kindParam as ItemKind | undefined,
    kinds: kindParam ? undefined : moduleKinds,
    cursor,
    limit,
  });

  return NextResponse.json(result, { status: 200, headers: PRIVATE_NO_STORE_HEADERS });
}
