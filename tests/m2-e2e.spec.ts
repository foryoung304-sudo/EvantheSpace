import { expect, type Page, test } from "@playwright/test";

const TEST_PASSPHRASE = process.env.E2E_TEST_PASSPHRASE || "m1-e2e-synthetic-passphrase";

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

test("M2 核心闭环：3 项关注上限持久化、收件箱归档恢复、搜索与时间线回溯及级联删除", async ({
  page,
  baseURL,
}, testInfo) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === baseURL) return route.continue();
    unexpected.push(`${req.method()} ${url.href}`);
    return route.abort();
  });

  const tag = testInfo.project.name;
  await login(page);
  await checkWidth(page);

  // Ensure clean state before running even if a prior run aborted
  const originHeaders = { Origin: baseURL ?? "http://127.0.0.1:3221" };
  const initRes = await page.request.get("/api/home/overview");
  if (initRes.ok()) {
    const overview = (await initRes.json()) as {
      focusItems: Array<{ id: string }>;
      activeCaptures: Array<{ id: string }>;
      archivedCaptures: Array<{ id: string }>;
    };
    for (const f of overview.focusItems) {
      await page.request.delete(`/api/home/focus/${f.id}`, { headers: originHeaders });
    }
    for (const c of [...overview.activeCaptures, ...overview.archivedCaptures]) {
      await page.request.delete(`/api/home/captures/${c.id}`, { headers: originHeaders });
    }
    if (
      overview.focusItems.length ||
      overview.activeCaptures.length ||
      overview.archivedCaptures.length
    ) {
      await page.reload();
    }
  }

  // 1. Add 3 focus items -> 4th blocked ("当天已满 3 项")
  const todayRegion = page.getByRole("region", { name: "今日关注" });
  const titles = [`[${tag}] 关注一`, `[${tag}] 关注二`, `[${tag}] 关注三`];
  for (const title of titles) {
    await todayRegion.getByRole("button", { name: "添加关注", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("关注内容").fill(title);
    await dialog.getByRole("button", { name: "添加" }).click();
    await expect(dialog).toBeHidden();
    await expect(todayRegion.getByRole("button", { name: title, exact: true })).toBeVisible();
  }
  await expect(todayRegion.getByRole("button", { name: "添加关注", exact: true })).toBeDisabled();
  await expect(todayRegion.getByText("当天已满 3 项")).toBeVisible();

  // Check first focus item -> reload persists all 3 items and completion state
  await page.getByRole("checkbox", { name: titles[0] }).check();
  await expect(page.getByText("1 / 3 已完成")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("checkbox", { name: titles[0] })).toBeChecked();
  await expect(page.getByText("1 / 3 已完成")).toBeVisible();
  await checkWidth(page);

  // 2. Quick capture -> persists across reload -> archive -> restore
  const capText = `[${tag}] 合成速记条目`;
  const capEdited = `[${tag}] 修订后的速记条目`;
  await page.getByLabel("快速记录").fill(capText);
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await expect(page.getByLabel("快速记录")).toHaveValue("");

  await page.reload();
  await page.getByRole("button", { name: /收件箱/ }).click();
  const inboxDialog = page.getByRole("dialog");
  await expect(inboxDialog.getByText(capText)).toBeVisible();

  // Edit capture
  await inboxDialog.getByText(capText).click();
  await inboxDialog.getByLabel("记录内容").fill(capEdited);
  await inboxDialog.getByRole("button", { name: "保存" }).click();
  await expect(inboxDialog).toBeHidden();

  // Archive & verify archived tab, then restore
  await page.getByRole("button", { name: /收件箱/ }).click();
  await expect(inboxDialog.getByText(capEdited)).toBeVisible();
  await inboxDialog.getByRole("button", { name: "归档记录" }).first().click();
  await expect(inboxDialog.getByRole("tab", { name: /已归档 \(1\)/ })).toBeVisible();
  await inboxDialog.getByRole("tab", { name: /已归档/ }).click();
  await expect(inboxDialog.getByText(capEdited)).toBeVisible();
  await inboxDialog.getByRole("button", { name: "恢复记录" }).first().click();
  await inboxDialog.getByRole("tab", { name: /进行中/ }).click();
  await expect(inboxDialog.getByText(capEdited)).toBeVisible();
  await page.keyboard.press("Escape");

  // 3. Timeline modal: filter & click event to jump to live source
  await page.getByRole("button", { name: "查看全部" }).click();
  const tlDialog = page.getByRole("dialog");
  await tlDialog.getByRole("tab", { name: "快速记录" }).click();
  await expect(tlDialog.getByText(capEdited).first()).toBeVisible();
  await tlDialog.getByText(capEdited).first().click();
  // Clicking event opens source capture editor
  await expect(tlDialog.getByLabel("记录内容")).toHaveValue(capEdited);

  // Confirmed delete capture -> removes from DB & timeline
  await tlDialog.getByRole("button", { name: "删除" }).click();
  await tlDialog.getByRole("button", { name: "确认删除" }).click();
  await expect(tlDialog).toBeHidden();

  // 4. Live Search finds focus item and opens source editor
  await page.getByRole("button", { name: "搜索" }).click();
  const searchDialog = page.getByRole("dialog");
  await searchDialog.getByLabel("搜索记录").fill(titles[1]);
  await expect(searchDialog.getByText(titles[1])).toBeVisible();
  await searchDialog.getByText(titles[1]).click();
  await expect(searchDialog.getByLabel("关注内容")).toHaveValue(titles[1]);
  await page.keyboard.press("Escape");

  // Clean up all 3 focus items so subsequent device projects start from a clean day
  for (const title of titles) {
    await todayRegion.getByRole("button", { name: title, exact: true }).click();
    const editDialog = page.getByRole("dialog");
    await editDialog.getByRole("button", { name: "删除" }).click();
    await editDialog.getByRole("button", { name: "确认删除" }).click();
    await expect(editDialog).toBeHidden();
  }
  await expect(page.getByText("0 / 3 已完成")).toBeVisible();
  expect(unexpected).toEqual([]);
});
