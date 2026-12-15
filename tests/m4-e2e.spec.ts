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

async function cleanupM4State(page: Page, baseURL?: string) {
  const headers = { Origin: baseURL ?? "http://127.0.0.1:3221" };
  const [homeRes, learnRes, researchRes, projRes] = await Promise.all([
    page.request.get("/api/home/overview"),
    page.request.get("/api/learning/overview"),
    page.request.get("/api/research/overview"),
    page.request.get("/api/projects/overview"),
  ]);

  if (homeRes.ok()) {
    const home = (await homeRes.json()) as {
      focusItems: Array<{ id: string }>;
      activeCaptures: Array<{ id: string }>;
      archivedCaptures: Array<{ id: string }>;
    };
    for (const f of home.focusItems) {
      await page.request.delete(`/api/home/focus/${f.id}`, { headers });
    }
    for (const c of [...home.activeCaptures, ...home.archivedCaptures]) {
      await page.request.delete(`/api/home/captures/${c.id}`, { headers });
    }
  }

  if (projRes.ok()) {
    const proj = (await projRes.json()) as {
      projects: Array<{
        id: string;
        architectureRecords: Array<{ id: string }>;
        developmentLogs: Array<{ id: string }>;
        milestones: Array<{ id: string }>;
      }>;
    };
    for (const p of proj.projects) {
      for (const a of p.architectureRecords) {
        await page.request.delete(`/api/projects/architecture/${a.id}`, { headers });
      }
      for (const l of p.developmentLogs) {
        await page.request.delete(`/api/projects/logs/${l.id}`, { headers });
      }
      for (const m of p.milestones) {
        await page.request.delete(`/api/projects/milestones/${m.id}`, { headers });
      }
      await page.request.delete(`/api/projects/${p.id}`, { headers });
    }
  }

  if (researchRes.ok()) {
    const r = (await researchRes.json()) as {
      experiments: Array<{ id: string }>;
      questions: Array<{ id: string }>;
      papers: Array<{ id: string }>;
      datasets: Array<{ id: string; versions: Array<{ id: string }> }>;
      models: Array<{ id: string; versions: Array<{ id: string }> }>;
    };
    for (const e of r.experiments) {
      await page.request.delete(`/api/research/experiments/${e.id}`, { headers });
    }
    for (const q of r.questions) {
      await page.request.delete(`/api/research/questions/${q.id}`, { headers });
    }
    for (const p of r.papers) {
      await page.request.delete(`/api/research/papers/${p.id}`, { headers });
    }
    for (const d of r.datasets) {
      for (const v of d.versions) {
        await page.request.delete(`/api/research/dataset-versions/${v.id}`, { headers });
      }
      await page.request.delete(`/api/research/datasets/${d.id}`, { headers });
    }
    for (const m of r.models) {
      for (const v of m.versions) {
        await page.request.delete(`/api/research/model-versions/${v.id}`, { headers });
      }
      await page.request.delete(`/api/research/models/${m.id}`, { headers });
    }
  }

  if (learnRes.ok()) {
    const learn = (await learnRes.json()) as {
      paths: Array<{ id: string; steps: Array<{ id: string }> }>;
      logs: Array<{ id: string }>;
      notes: Array<{ id: string }>;
    };
    for (const l of learn.logs) {
      await page.request.delete(`/api/learning/logs/${l.id}`, { headers });
    }
    for (const n of learn.notes) {
      await page.request.delete(`/api/learning/notes/${n.id}`, { headers });
    }
    for (const p of learn.paths) {
      for (const s of p.steps) {
        await page.request.delete(`/api/learning/steps/${s.id}?detach=1`, { headers });
      }
      await page.request.delete(`/api/learning/paths/${p.id}`, { headers });
    }
  }
}

test("M4 核心闭环：Research 论文去重/版本锁定/实验重跑、Projects 暂停重启/ADR/里程碑及跨空间双向关联", async ({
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
  await cleanupM4State(page, baseURL);

  // 1. Research: Paper DOI deduplication
  await page.goto("/research");
  await checkWidth(page);

  await page.getByRole("tab", { name: /论文库/ }).click();
  await page.getByRole("button", { name: "收录论文", exact: true }).click();
  const paperTitle = `[${tag}] Where2comm V2X 论文`;
  const paperDialog = page.getByRole("dialog");
  await paperDialog.getByLabel("论文标题").fill(paperTitle);
  await paperDialog.getByLabel("作者").fill("Hu et al.");
  await paperDialog.getByLabel("发表年份").fill("2022");
  await paperDialog.getByLabel("DOI").fill("https://doi.org/10.48550/ARXIV.2209.12836");
  await paperDialog.getByRole("button", { name: "收录论文", exact: true }).click();
  await expect(paperDialog).toBeHidden();
  await expect(page.getByRole("heading", { name: paperTitle, level: 2 })).toBeVisible();

  // Duplicate normalized DOI should be blocked with 409 duplicate alert
  await page.getByRole("button", { name: "收录论文", exact: true }).click();
  const dupDialog = page.getByRole("dialog");
  await dupDialog.getByLabel("论文标题").fill("重复 DOI 测试条目");
  await dupDialog.getByLabel("DOI").fill("doi:10.48550/arxiv.2209.12836");
  await dupDialog.getByRole("button", { name: "收录论文", exact: true }).click();
  await expect(dupDialog.getByRole("alert")).toContainText("已收录");
  await dupDialog.getByRole("button", { name: "打开已有文献" }).click();
  await expect(dupDialog).toBeHidden();

  // 2. Research: Dataset & Model versions
  await page.getByRole("tab", { name: /数据集与模型/ }).click();
  const dsName = `[${tag}] DAIR-V2X`;
  await page.getByRole("button", { name: "登记数据集" }).first().click();
  const dsDialog = page.getByRole("dialog");
  await dsDialog.getByLabel("数据集名称").fill(dsName);
  await dsDialog.getByRole("button", { name: "确认保存" }).click();
  await expect(dsDialog).toBeHidden();

  await page.getByRole("button", { name: "发新版本" }).first().click();
  const dvDialog = page.getByRole("dialog");
  await dvDialog.getByLabel("版本标识").fill("v1.0");
  await dvDialog.getByLabel("来源 / Git Commit（可选）").fill("sha256:synthetic01");
  await dvDialog.getByRole("button", { name: "确认保存" }).click();
  await expect(dvDialog).toBeHidden();

  const modelName = `[${tag}] BEVFusion`;
  await page.getByRole("button", { name: "登记模型" }).first().click();
  const mDialog = page.getByRole("dialog");
  await mDialog.getByLabel("模型名称").fill(modelName);
  await mDialog.getByRole("button", { name: "确认保存" }).click();
  await expect(mDialog).toBeHidden();

  await page.getByRole("button", { name: "发新版本" }).last().click();
  const mvDialog = page.getByRole("dialog");
  await mvDialog.getByLabel("版本标识").fill("v1.0");
  await mvDialog.getByLabel("来源 / Git Commit（可选）").fill("git:abc1234");
  await mvDialog.getByRole("button", { name: "确认保存" }).click();
  await expect(mvDialog).toBeHidden();

  // 3. Research Question + Link Paper + Experiment lifecycle + Rerun
  await page.getByRole("tab", { name: /研究问题/ }).click();
  await page.getByRole("button", { name: "新建研究问题" }).click();
  const qTitle = `[${tag}] 低带宽特征对齐假设`;
  const qDialog = page.getByRole("dialog");
  await qDialog.getByLabel("问题标题").fill(qTitle);
  await qDialog.getByRole("button", { name: "确认保存" }).click();
  await expect(qDialog).toBeHidden();

  await page.getByLabel("选择要关联的论文").selectOption({ label: paperTitle });
  await page.getByRole("button", { name: "关联论文", exact: true }).click();
  await expect(page.getByRole("button", { name: paperTitle, exact: true })).toBeVisible();

  // Create experiment bound to dataset v1.0 & model v1.0
  await page.getByRole("button", { name: "为此问题建实验" }).click();
  const expTitle = `[${tag}] 4x 压缩基线`;
  const expDialog = page.getByRole("dialog");
  await expDialog.getByLabel("实验名称").fill(expTitle);
  await expDialog.getByLabel("实验方案").fill("固定随机种子 42，记录 mAP 与通信开销");
  await expDialog.getByText(`${dsName} @ v1.0`).click();
  await expDialog.getByText(`${modelName} @ v1.0`).click();
  await expDialog.getByRole("button", { name: "创建实验" }).click();
  await expect(expDialog).toBeHidden();

  // Start running -> inputs locked -> mark succeeded
  await page.getByRole("button", { name: "开始运行（锁定输入）" }).click();
  await expect(page.getByText(/输入已锁定/)).toBeVisible();
  await page.getByRole("button", { name: "标记成功" }).click();
  const finDialog = page.getByRole("dialog");
  await finDialog.getByLabel("实验结果或原因").fill("mAP@0.5 = 74.2%");
  await finDialog.getByRole("button", { name: "确认更新状态" }).click();
  await expect(finDialog).toBeHidden();
  await expect(page.getByText("mAP@0.5 = 74.2%")).toBeVisible();

  // Rerun -> spawns new planned experiment preserving original
  await page.getByRole("button", { name: "重跑（新建实验）" }).click();
  await expect(page.getByRole("button", { name: "开始运行（锁定输入）" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "实验记录 (2)" })).toBeVisible();

  // Question MUST still be open (never auto-resolved)
  await page.getByRole("tab", { name: /研究问题/ }).click();
  await expect(page.getByText("RESEARCH QUESTION · OPEN")).toBeVisible();

  // 4. Projects: create, pause, restart, ADR, dev log, milestone (no auto-close), link experiment
  await page.goto("/projects");
  await checkWidth(page);

  const projTitle = `[${tag}] V2X 车端部署`;
  await page.getByRole("button", { name: "新建项目档案" }).click();
  const projDialog = page.getByRole("dialog");
  await projDialog.getByLabel("项目名称").fill(projTitle);
  await projDialog.getByRole("button", { name: "创建项目" }).click();
  await expect(projDialog).toBeHidden();

  // Add ADR, Dev Log, Milestone
  await page.getByRole("button", { name: "写架构决策" }).click();
  const adrDialog = page.getByRole("dialog");
  await adrDialog.getByLabel("决策标题").fill("ADR-01: 选用 TensorRT");
  await adrDialog.getByLabel("决策正文").fill("Orin 平台下 FP16 推理延迟稳定在 15ms 以内。");
  await adrDialog.getByRole("button", { name: "保存 ADR" }).click();
  await expect(adrDialog).toBeHidden();

  await page.getByRole("button", { name: "记开发日志" }).click();
  const devDialog = page.getByRole("dialog");
  await devDialog.getByLabel("开发日志内容").fill("完成点云前处理算子集成。");
  await devDialog.getByRole("button", { name: "保存日志" }).click();
  await expect(devDialog).toBeHidden();

  await page.getByLabel("新里程碑标题").fill("20 FPS 稳定推理");
  await page.getByRole("button", { name: "添加里程碑", exact: true }).click();
  await expect(page.getByRole("checkbox", { name: "20 FPS 稳定推理" })).toBeVisible();

  // Pause & Restart -> records stay intact
  await page.getByLabel("项目状态").selectOption("paused");
  await expect(page.getByText("PROJECT DOSSIER · 已暂停")).toBeVisible();
  await page.getByLabel("项目状态").selectOption("active");
  await expect(page.getByText("PROJECT DOSSIER · 进行中")).toBeVisible();
  await expect(page.getByText("ADR-01: 选用 TensorRT")).toBeVisible();

  // Check the only milestone -> project MUST stay active (no auto-close)
  await page.getByRole("checkbox", { name: "20 FPS 稳定推理" }).check();
  await expect(page.getByRole("checkbox", { name: "20 FPS 稳定推理" })).toBeChecked();
  await expect(page.getByText("PROJECT DOSSIER · 进行中")).toBeVisible();

  // Link Experiment to Project
  await page.getByLabel("选择要关联的科研实验").selectOption({ label: expTitle });
  await page.getByRole("button", { name: "关联实验", exact: true }).click();
  await expect(page.getByRole("link", { name: expTitle })).toBeVisible();

  // 5. Cross-module: Learning Note cites Paper; Home Focus links Project + Timeline filters
  await page.goto("/learning?tab=notes");
  await page.getByRole("button", { name: "新建笔记" }).click();
  const noteTitle = `[${tag}] 协同感知综述笔记`;
  const noteDialog = page.getByRole("dialog");
  await noteDialog.getByLabel("笔记标题").fill(noteTitle);
  await noteDialog.getByLabel("笔记正文").fill("稀疏通信掩码显著降低带宽占用。");
  await noteDialog.getByRole("button", { name: "保存" }).click();
  await expect(noteDialog).toBeHidden();

  await page.getByLabel("选择要引用的论文").selectOption({ label: paperTitle });
  await page.getByRole("button", { name: "引用论文", exact: true }).click();
  await expect(page.getByRole("link", { name: paperTitle })).toBeVisible();

  // Home Focus links Project & verify reverse backlink on /projects + Timeline filters
  await page.goto("/");
  await checkWidth(page);
  const focusTitle = `[${tag}] 车端部署联调`;
  const todayRegion = page.getByRole("region", { name: "今日关注" });
  await todayRegion.getByRole("button", { name: "添加关注", exact: true }).click();
  const focusDialog = page.getByRole("dialog");
  await focusDialog.getByLabel("关注内容").fill(focusTitle);
  await focusDialog.getByRole("button", { name: "添加" }).click();
  await expect(focusDialog).toBeHidden();

  await todayRegion.getByRole("button", { name: focusTitle, exact: true }).click();
  const editFocusDialog = page.getByRole("dialog");
  await editFocusDialog.getByLabel("选择要关联的学习笔记").selectOption({ label: projTitle });
  await editFocusDialog.getByRole("button", { name: "关联笔记" }).click();
  await expect(editFocusDialog.getByRole("link", { name: projTitle })).toBeVisible();

  // Click linked project -> lands on /projects with Home reverse backlink visible
  await editFocusDialog.getByRole("link", { name: projTitle }).click();
  await expect(page).toHaveURL(/\/projects\?projectId=/);
  await expect(page.getByRole("region", { name: "来自首页的关联" })).toContainText(focusTitle);
  await checkWidth(page);

  // Timeline module filters for Research & Projects
  await page.goto("/?open=timeline");
  const tlDialog = page.getByRole("dialog");
  await tlDialog.getByRole("tab", { name: "科研空间" }).click();
  await expect(tlDialog).toContainText(expTitle);
  await tlDialog.getByRole("tab", { name: "项目空间" }).click();
  await expect(tlDialog).toContainText(projTitle);
  await page.keyboard.press("Escape");

  await cleanupM4State(page, baseURL);
  expect(unexpected, "不应产生任何外域请求").toEqual([]);
});
