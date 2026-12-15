import { expect, type Page, test } from "@playwright/test";

const TEST_PASSPHRASE = process.env.E2E_TEST_PASSPHRASE || "m1-e2e-synthetic-passphrase";

async function checkWidth(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow, "页面不应横向滚动").toBeLessThanOrEqual(0);
}

test("匿名访问被隔离到登录页，未授权接口与跨站写入均被拒绝", async ({ page, request, baseURL }) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.origin === baseURL) return route.continue();
    unexpected.push(`${req.method()} ${url.href}`);
    return route.abort();
  });

  // Unauthenticated GET / redirects to /login with no workspace data leaked
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: /Evanthe Space/ })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("添加关注");
  await checkWidth(page);

  // Anonymous API access returns 401 + private, no-store
  for (const endpoint of ["/api/owner/settings", "/api/home/overview", "/api/timeline"]) {
    const res = await request.get(endpoint);
    expect(res.status()).toBe(401);
    expect(res.headers()["cache-control"]).toContain("no-store");
  }

  // Cross-origin login POST is rejected with 403
  const csrfAttempt = await request.post("/api/auth/login", {
    headers: { Origin: "https://evil.example" },
    data: { passphrase: TEST_PASSPHRASE },
  });
  expect(csrfAttempt.status()).toBe(403);

  // Wrong passphrase shows unified error and remains on /login
  await page.getByLabel("所有者口令").fill("wrong-passphrase-000");
  await page.getByRole("button", { name: "进入空间" }).click();
  await expect(page.locator("main").getByRole("alert")).toContainText("口令无效或无法登录");
  await expect(page).toHaveURL(/\/login$/);
  expect(unexpected).toEqual([]);
});

test("所有者登录进入首页，更新时区持久化，退出后拒绝再访问", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("所有者口令").fill(TEST_PASSPHRASE);
  await page.getByRole("button", { name: "进入空间" }).click();

  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await expect(page.getByRole("heading", { name: "今日关注" })).toBeVisible();
  await expect(page.locator(".m1-tz-label")).toHaveText("Asia/Shanghai");
  await checkWidth(page);

  // Open owner settings and update timezone -> persists across reload
  await page.getByRole("button", { name: "所有者设置" }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("显示时区").fill("Europe/London");
  await dialog.getByRole("button", { name: "保存时区" }).click();
  await expect(page.locator(".m1-tz-label")).toHaveText("Europe/London");
  await page.keyboard.press("Escape");

  await page.reload();
  await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
  await expect(page.locator(".m1-tz-label")).toHaveText("Europe/London");
  await checkWidth(page);

  // Reset back to Asia/Shanghai for clean sibling project runs
  await page.getByRole("button", { name: "所有者设置" }).first().click();
  await dialog.getByLabel("显示时区").fill("Asia/Shanghai");
  await dialog.getByRole("button", { name: "保存时区" }).click();
  await expect(page.locator(".m1-tz-label")).toHaveText("Asia/Shanghai");
  await page.keyboard.press("Escape");

  // Logout redirects to /login and invalidates session
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});
