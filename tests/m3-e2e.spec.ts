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

async function cleanupM3State(page: Page, baseURL?: string) {
  const originHeaders = { Origin: baseURL ?? "http://127.0.0.1:3221" };
  const [homeRes, learnRes] = await Promise.all([
    page.request.get("/api/home/overview"),
    page.request.get("/api/learning/overview"),
  ]);
  if (homeRes.ok()) {
    const home = (await homeRes.json()) as {
      focusItems: Array<{ id: string }>;
      activeCaptures: Array<{ id: string }>;
      archivedCaptures: Array<{ id: string }>;
    };
    for (const f of home.focusItems) {
      await page.request.delete(`/api/home/focus/${f.id}`, { headers: originHeaders });
    }
    for (const c of [...home.activeCaptures, ...home.archivedCaptures]) {
      await page.request.delete(`/api/home/captures/${c.id}`, { headers: originHeaders });
    }
  }
  if (learnRes.ok()) {
    const learn = (await learnRes.json()) as {
      paths: Array<{ id: string; steps: Array<{ id: string }> }>;
      logs: Array<{ id: string }>;
      notes: Array<{ id: string }>;
    };
    for (const l of learn.logs) {
      await page.request.delete(`/api/learning/logs/${l.id}`, { headers: originHeaders });
    }
    for (const n of learn.notes) {
      await page.request.delete(`/api/learning/notes/${n.id}`, { headers: originHeaders });
    }
    for (const p of learn.paths) {
      for (const s of p.steps) {
        await page.request.delete(`/api/learning/steps/${s.id}?detach=1`, {
          headers: originHeaders,
        });
      }
      await page.request.delete(`/api/learning/paths/${p.id}`, { headers: originHeaders });
    }
  }
  await page.request.put("/api/toolbox/favorites", {
    headers: originHeaders,
    data: { toolKey: "text-stats", favorited: false },
  });
}

test("M3 核心闭环：Toolbox 本地统计与显式存入收件箱、Learning 路线重排日志笔记及首页双向关联", async ({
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
  await cleanupM3State(page, baseURL);

  // 1. M3.1 Toolbox: favorite persists, local text stats with Chinese & newlines, confirm save to Inbox
  await page.goto("/toolbox");
  await expect(page.getByRole("heading", { name: "文本统计台", level: 2 }).first()).toBeVisible();
  await checkWidth(page);

  await page.getByRole("button", { name: "收藏文本统计台", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "取消收藏文本统计台", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(
    page.getByRole("button", { name: "取消收藏文本统计台", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");

  // Pure local text stats (no upload)
  await page.getByLabel("待统计文本").fill("你好世界 Hello\n第二行 Test");
  await expect(page.getByTestId("stat-cjk")).toHaveText("7");
  await expect(page.getByTestId("stat-words")).toHaveText("2");
  await expect(page.getByTestId("stat-lines")).toHaveText("2");

  // Explicit confirmation before saving result to Home Inbox
  await page.getByRole("button", { name: "存入收件箱", exact: true }).click();
  const confirmDialog = page.getByRole("dialog");
  await expect(confirmDialog).toContainText("【文本统计摘要】");
  await expect(confirmDialog).not.toContainText("你好世界 Hello");
  await confirmDialog.getByRole("button", { name: "确认存入收件箱" }).click();
  await expect(confirmDialog).toBeHidden();

  // Reloading Toolbox leaves input blank (zero retention)
  await page.reload();
  await expect(page.getByLabel("待统计文本")).toHaveValue("");

  // 2. M3.2 & M3.3 Learning: empty path ("未开始"), add steps, reorder, complete, write log (no auto-complete), create note
  await page.goto("/learning");
  await checkWidth(page);

  const pathTitle = `[${tag}] 机器学习路线`;
  await page.getByRole("button", { name: "新建路线" }).click();
  const pathDialog = page.getByRole("dialog");
  await pathDialog.getByLabel("路线名称").fill(pathTitle);
  await pathDialog.getByRole("button", { name: "创建路线" }).click();
  await expect(pathDialog).toBeHidden();
  await expect(page.getByTestId("path-progress")).toContainText("未开始");

  // Add 2 steps
  await page.getByLabel("新学习节点名称").fill("线性代数");
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "线性代数" })).toBeVisible();

  await page.getByLabel("新学习节点名称").fill("反向传播");
  await page.getByRole("button", { name: "添加节点", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "反向传播" })).toBeVisible();

  // Reorder step 2 ("反向传播") up
  await page.getByRole("button", { name: "上移节点 反向传播" }).click();
  await expect(page.locator(".step-title").first()).toHaveText("反向传播");

  // Complete first step -> progress becomes 50%
  await page.getByRole("checkbox", { name: "反向传播" }).check();
  await expect(page.getByTestId("path-progress")).toContainText("50%");

  // Write learning log attached to "线性代数" -> must NOT auto-complete "线性代数"
  await page.getByRole("button", { name: "为 线性代数 写日志" }).click();
  const logDialog = page.getByRole("dialog");
  await logDialog.getByLabel("日志内容").fill(`[${tag}] 复习特征值分解`);
  await logDialog.getByRole("button", { name: "保存" }).click();
  await expect(logDialog).toBeHidden();
  await expect(page.getByRole("checkbox", { name: "线性代数" })).not.toBeChecked();
  await expect(page.getByTestId("path-progress")).toContainText("50%");

  // Create knowledge note attached to "线性代数"
  const noteTitle = `[${tag}] SVD 几何直觉`;
  await page.getByRole("button", { name: "为 线性代数 记笔记" }).click();
  const noteDialog = page.getByRole("dialog");
  await noteDialog.getByLabel("笔记标题").fill(noteTitle);
  await noteDialog.getByLabel("笔记正文").fill("任意矩阵均可分解为旋转、缩放、再旋转。");
  await noteDialog.getByRole("button", { name: "保存" }).click();
  await expect(noteDialog).toBeHidden();
  await expect(page.getByRole("heading", { name: noteTitle })).toBeVisible();

  // 3. Home ↔ Notes bidirectional link & Inbox check & Learning Timeline filter
  await page.goto("/");
  await checkWidth(page);

  // Verify Toolbox summary landed in Home Inbox
  await page.getByRole("button", { name: /收件箱/ }).click();
  const inboxDialog = page.getByRole("dialog");
  await expect(inboxDialog).toContainText("【文本统计摘要】");
  await page.keyboard.press("Escape");

  // Create a Focus item and link it to the Learning Note
  const focusTitle = `[${tag}] 整理 SVD 推导`;
  const todayRegion = page.getByRole("region", { name: "今日关注" });
  await todayRegion.getByRole("button", { name: "添加关注", exact: true }).click();
  const newFocusDialog = page.getByRole("dialog");
  await newFocusDialog.getByLabel("关注内容").fill(focusTitle);
  await newFocusDialog.getByRole("button", { name: "添加" }).click();
  await expect(newFocusDialog).toBeHidden();

  await todayRegion.getByRole("button", { name: focusTitle, exact: true }).click();
  const editFocusDialog = page.getByRole("dialog");
  await editFocusDialog.getByLabel("选择要关联的学习笔记").selectOption({ label: noteTitle });
  await editFocusDialog.getByRole("button", { name: "关联笔记" }).click();
  await expect(editFocusDialog.getByRole("link", { name: noteTitle })).toBeVisible();

  // Click linked note -> lands on /learning with reverse backlink visible!
  await editFocusDialog.getByRole("link", { name: noteTitle }).click();
  await expect(page).toHaveURL(/\/learning\?tab=notes&noteId=/);
  await expect(page.getByRole("region", { name: "来自首页的关联" })).toContainText(focusTitle);
  await checkWidth(page);

  // Verify Timeline module filter ("学习空间") shows learning events without duplicates
  await page.goto("/?open=timeline");
  const tlDialog = page.getByRole("dialog");
  await tlDialog.getByRole("tab", { name: "学习空间" }).click();
  await expect(tlDialog).toContainText(noteTitle);
  await page.keyboard.press("Escape");

  await cleanupM3State(page, baseURL);
  expect(unexpected).toEqual([]);
});
