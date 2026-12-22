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

async function cleanupLearningAndFocus(page: Page, baseURL?: string) {
  const originHeaders = { Origin: baseURL ?? "http://127.0.0.1:3221" };
  const [homeRes, learnRes] = await Promise.all([
    page.request.get("/api/home/overview"),
    page.request.get("/api/learning/overview"),
  ]);
  if (homeRes.ok()) {
    const home = (await homeRes.json()) as {
      focusItems: Array<{ id: string }>;
    };
    for (const f of home.focusItems) {
      await page.request.delete(`/api/home/focus/${f.id}`, { headers: originHeaders });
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
}

test("AI 结构化学习导入：边界拦截 Journal、Diff 预览与人工确认、防覆盖幂等校验", async ({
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
  await cleanupLearningAndFocus(page, baseURL);

  // Verify context endpoint works and never leaks Journal
  const ctxRes = await page.request.get("/api/learning/import/context");
  expect(ctxRes.status()).toBe(200);
  const ctxJson = (await ctxRes.json()) as { context: { today: string }; promptText: string };
  const today = ctxJson.context.today;
  expect(ctxJson.promptText).toContain("evanthe.learning.sync.v1");

  await page.goto("/learning");
  await checkWidth(page);

  await page.getByRole("button", { name: "AI 结构化导入" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();

  // 1. Hard-reject JSON attempting to touch Journal
  await dialog
    .getByLabel("结构化学习 JSON")
    .fill(JSON.stringify({ schemaVersion: "evanthe.learning.sync.v1", journal: [{ body: "x" }] }));
  await dialog.getByRole("button", { name: "校验并生成 Diff 预览" }).click();
  await expect(dialog.getByRole("alert")).toContainText("安全边界拒绝");

  // 2. Paste ChatGPT fenced JSON with path, steps (suggestedDone=true), log, note, and dailyFocus
  const pathTitle = `[${tag}] 毕设多模态路线`;
  const stepDoneTitle = "精读 CLIP 论文";
  const stepTodoTitle = "实现最小对比损失脚本";
  const noteTitle = `[${tag}] InfoNCE 笔记`;
  const focusTitle = `[${tag}] 跑通 baseline 数据管道`;

  const chatGptOutput = [
    "```json",
    JSON.stringify(
      {
        schemaVersion: "evanthe.learning.sync.v1",
        date: today,
        summary: "完成了 CLIP 原理梳理，规划了最小实验脚本",
        paths: [
          {
            title: pathTitle,
            goal: "按期交付毕设原型",
            steps: [
              { title: stepDoneTitle, suggestedDone: true },
              { title: stepTodoTitle, suggestedDone: false },
            ],
          },
        ],
        logs: [
          {
            date: today,
            pathTitle,
            stepTitle: stepDoneTitle,
            body: `[${tag}] 推导了对称交叉熵损失，明确了 batch size 影响。`,
          },
        ],
        notes: [
          {
            title: noteTitle,
            pathTitle,
            stepTitle: stepDoneTitle,
            body: "记录 temperature 缩放与特征 L2 归一化细节。",
          },
        ],
        dailyFocus: [{ date: today, title: focusTitle }],
      },
      null,
      2,
    ),
    "```",
  ].join("\n");

  await dialog.getByLabel("结构化学习 JSON").fill(chatGptOutput);
  await dialog.getByRole("button", { name: "校验并生成 Diff 预览" }).click();

  await expect(dialog.getByTestId("ai-import-diff-preview")).toBeVisible();
  // Verify manual-progress invariant: suggestedDone creates a separate complete_step UNCHECKED by default
  const completeOpCheckbox = dialog
    .getByTestId("ai-diff-op-step-done:0:0")
    .locator('input[type="checkbox"]');
  await expect(completeOpCheckbox).not.toBeChecked();

  // Capture desktop Diff preview screenshot for visual audit
  if (tag === "desktop") {
    await page.screenshot({
      path: "test-results/ai-import-diff-preview-desktop.png",
      fullPage: false,
    });
  }

  // Explicitly opt-in to mark step completed and commit all 7 operations
  await completeOpCheckbox.check();
  await expect(completeOpCheckbox).toBeChecked();
  await dialog.getByRole("button", { name: /确认写入所选（7 项）/ }).click();
  await expect(dialog).toBeHidden();

  // Reload Learning and confirm persisted path, 50% progress (1/2 completed), log, and note
  await page.reload();
  await expect(page.getByText(pathTitle).first()).toBeVisible();
  await expect(page.getByText("50%").first()).toBeVisible();
  await page.getByRole("tab", { name: /学习日志/ }).click();
  await expect(page.getByText("推导了对称交叉熵损失")).toBeVisible();
  await page.getByRole("tab", { name: /知识笔记/ }).click();
  await expect(page.getByText(noteTitle).first()).toBeVisible();

  // 3. Re-import the exact same JSON -> must be idempotent & protect existing note from overwrite
  await page.getByRole("button", { name: "AI 结构化导入" }).click();
  const reDialog = page.getByRole("dialog");
  await reDialog.getByLabel("结构化学习 JSON").fill(chatGptOutput);
  await reDialog.getByRole("button", { name: "校验并生成 Diff 预览" }).click();
  await expect(reDialog.getByTestId("ai-import-diff-preview")).toBeVisible();
  await expect(reDialog.getByTestId("ai-diff-op-note:0")).toContainText("已保护拦截");
  await expect(reDialog.getByRole("button", { name: "无可写入项" })).toBeDisabled();
  await reDialog.getByRole("button", { name: "取消" }).click();
  await expect(reDialog).toBeHidden();

  // 4. Verify Home dailyFocus was also created cleanly (visible in Focus AND Timeline)
  await page.goto("/");
  await checkWidth(page);
  await expect(page.getByRole("button", { name: focusTitle, exact: true })).toBeVisible();
  await expect(page.locator(".excerpt", { hasText: focusTitle }).first()).toBeVisible();

  await cleanupLearningAndFocus(page, baseURL);
  expect(unexpected, "禁止出现任何外域请求").toEqual([]);
});
