import { expect, type Page, test } from "@playwright/test";

const TEST_PASSPHRASE = process.env.E2E_TEST_PASSPHRASE || "m1-e2e-synthetic-passphrase";

// Minimal valid 1x1 PNG buffer (synthetic test image)
const TINY_PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f8cf000002050102a71d7e920000000049454e44ae426082",
  "hex",
);

async function checkWidth(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow, "页面不应横向滚动").toBeLessThanOrEqual(0);
}

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("所有者口令").fill(TEST_PASSPHRASE);
  await page.getByRole("button", { name: "进入空间" }).click();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "今日关注" })).toBeVisible();
}

test("M5 核心闭环：Journal 强隔离、日记照片/灵感、未来信件服务端封存与时钟篡改无效", async ({
  page,
  baseURL,
}, testInfo) => {
  const unexpected: string[] = [];
  const journalRequestsOnHome: string[] = [];
  let onHomeCheck = false;

  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin !== baseURL) {
      unexpected.push(`${req.method()} ${url.href}`);
      return route.abort();
    }
    if (onHomeCheck && url.pathname.startsWith("/journal")) {
      journalRequestsOnHome.push(url.pathname);
    }
    return route.continue();
  });

  const tag = testInfo.project.name;
  const headers = { Origin: baseURL ?? "http://127.0.0.1:3221" };

  // 1. Anonymous requests to /journal and /api/journal/* must be blocked
  const anonApi = await page.request.get("/api/journal/overview");
  expect(anonApi.status()).toBe(401);
  await page.goto("/journal");
  await expect(page).toHaveURL(/\/login/);

  // 2. Login and enter /journal
  await login(page);
  await page.goto("/journal");
  await checkWidth(page);

  const diaryCanary = `DIARY-CANARY-${tag}-8821`;
  const ideaCanary = `IDEA-CANARY-${tag}-7712`;
  const sealedSecret = `SEALED-CAPSULE-SECRET-${tag}-9940`;

  // 3. Create Diary with mood, music, and private PNG photo
  await page.getByRole("button", { name: "写一篇日记" }).click();
  const diaryDialog = page.getByRole("dialog");
  await diaryDialog.getByRole("button", { name: "平静", exact: true }).click();
  await diaryDialog.getByLabel("曲名").fill("Clair de Lune");
  await diaryDialog.getByLabel("艺人").fill("Debussy");
  await diaryDialog.getByLabel("日记正文").fill(`安静的午后 ${diaryCanary}`);
  await diaryDialog.getByRole("button", { name: "保存日记" }).click();
  await expect(diaryDialog).toBeHidden();

  const detailRegion = page.getByRole("region", { name: "记录详情" });
  await expect(detailRegion).toContainText(`安静的午后 ${diaryCanary}`);
  await expect(detailRegion).toContainText("Clair de Lune — Debussy");

  // Upload private PNG photo and verify isolation from generic /api/files/[id]
  await page.getByLabel("上传私密照片").setInputFiles({
    name: `afternoon-${tag}.png`,
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  const photoImg = page.locator(".journal-photo-card img").first();
  await expect(photoImg).toBeVisible();
  const photoSrc = await photoImg.getAttribute("src");
  expect(photoSrc).toMatch(/^\/api\/journal\/files\/[0-9a-f-]+\?inline=1$/);
  const photoId = photoSrc?.match(/\/api\/journal\/files\/([0-9a-f-]+)/)?.[1] ?? "";
  expect(photoId).toBeTruthy();

  const genericProbe = await page.request.get(`/api/files/${photoId}`);
  expect(genericProbe.status()).toBe(404);
  const journalPhotoProbe = await page.request.get(`/api/journal/files/${photoId}?inline=1`);
  expect(journalPhotoProbe.status()).toBe(200);
  expect(journalPhotoProbe.headers()["cache-control"]).toContain("no-store");
  expect(journalPhotoProbe.headers()["x-content-type-options"]).toBe("nosniff");

  // 4. Create & edit Idea
  await page.getByRole("tab", { name: /灵感/ }).click();
  await page.getByRole("button", { name: "记一条灵感" }).click();
  const ideaDialog = page.getByRole("dialog");
  await ideaDialog.getByLabel("灵感内容").fill(ideaCanary);
  await ideaDialog.getByRole("button", { name: "保存灵感" }).click();
  await expect(ideaDialog).toBeHidden();
  await expect(detailRegion).toContainText(ideaCanary);

  // 5. Seal a Future Letter (2-step confirmation) -> verify locked, 403 on edit/delete, client clock tamper ineffective
  await page.getByRole("tab", { name: /未来信件/ }).click();
  await page.getByRole("button", { name: "写给未来的信" }).click();
  const letterDialog = page.getByRole("dialog");
  const unlockYearDate =
    tag === "desktop" ? "2030-01-01" : tag === "tablet" ? "2030-02-02" : "2030-03-03";
  await letterDialog.getByLabel("开启日期").fill(unlockYearDate);
  await letterDialog.getByLabel("开启时间").fill("09:00");
  await letterDialog.getByLabel("未来信件正文").fill(sealedSecret);
  await letterDialog.getByRole("button", { name: "下一步：确认封存" }).click();
  await expect(letterDialog.getByRole("region", { name: "封存前确认" })).toBeVisible();
  await letterDialog.getByRole("button", { name: "确认封存这封信" }).click();
  await expect(letterDialog).toBeHidden();

  await expect(page.getByTestId("sealed-letter-view")).toBeVisible();
  await expect(page.getByTestId("sealed-letter-view")).toContainText(unlockYearDate);
  await expect(page.locator("body")).not.toContainText(sealedSecret);

  // Verify direct API detail redacts body AND PATCH/DELETE return 403
  const listRes = await page.request.get("/api/journal/entries?kind=letter");
  expect(listRes.ok()).toBe(true);
  const lettersData = (await listRes.json()) as {
    entries: Array<{ id: string; body: string | null; locked: boolean; unlockAt: string | null }>;
  };
  const sealedEntry = lettersData.entries.find((e) => e.unlockAt?.startsWith(unlockYearDate));
  expect(sealedEntry).toBeTruthy();
  expect(sealedEntry?.locked).toBe(true);
  expect(sealedEntry?.body).toBeNull();

  if (sealedEntry) {
    const directRes = await page.request.get(`/api/journal/entries/${sealedEntry.id}`);
    const directJson = (await directRes.json()) as { entry: { body: string | null; locked: boolean } };
    expect(directJson.entry.locked).toBe(true);
    expect(directJson.entry.body).toBeNull();

    const patchRes = await page.request.patch(`/api/journal/entries/${sealedEntry.id}`, {
      headers,
      data: { body: "尝试篡改" },
    });
    expect(patchRes.status()).toBe(403);

    const delRes = await page.request.delete(`/api/journal/entries/${sealedEntry.id}`, {
      headers,
    });
    expect(delRes.status()).toBe(403);
  }

  // Tampering client clock to year 2035 MUST NOT unlock the server-sealed letter
  await page.evaluate(() => {
    const fakeNow = new Date("2035-06-01T00:00:00.000Z").getTime();
    Date.now = () => fakeNow;
  });
  await page.reload();
  await page.getByRole("tab", { name: /未来信件/ }).click();
  await expect(page.locator("body")).not.toContainText(sealedSecret);

  // 6. Verify Home, Search, Timeline NEVER prefetch /journal or expose Journal canaries or counts
  onHomeCheck = true;
  await page.goto("/");
  await checkWidth(page);
  await expect(page.locator("body")).not.toContainText(diaryCanary);
  await expect(page.locator("body")).not.toContainText(ideaCanary);
  await expect(page.locator("body")).not.toContainText(sealedSecret);
  expect(journalRequestsOnHome, "首页不应预取 /journal").toEqual([]);

  const searchDiary = await page.request.get(
    `/api/home/search?q=${encodeURIComponent(diaryCanary)}`,
  );
  expect(((await searchDiary.json()) as { matches: unknown[] }).matches).toEqual([]);
  const searchLetter = await page.request.get(
    `/api/home/search?q=${encodeURIComponent(sealedSecret)}`,
  );
  expect(((await searchLetter.json()) as { matches: unknown[] }).matches).toEqual([]);

  const tlRes = await page.request.get("/api/timeline");
  const tlText = await tlRes.text();
  expect(tlText).not.toContain(diaryCanary);
  expect(tlText).not.toContain(ideaCanary);
  expect(tlText).not.toContain(sealedSecret);
  onHomeCheck = false;

  // Clean up non-sealed diary & idea entries (locked 2030 letter stays intentionally undeletable)
  const overviewRes = await page.request.get("/api/journal/overview");
  if (overviewRes.ok()) {
    const ov = (await overviewRes.json()) as {
      entries: Array<{ id: string; kind: string; locked: boolean }>;
    };
    for (const e of ov.entries) {
      if (!e.locked) {
        await page.request.delete(`/api/journal/entries/${e.id}`, { headers });
      }
    }
  }

  expect(unexpected, "不应产生任何外域请求").toEqual([]);
});
