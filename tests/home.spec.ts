import { expect, type Page, test } from "@playwright/test";

async function checkWidth(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    return root.scrollWidth - root.clientWidth;
  });
  expect(overflow, "页面不应横向滚动").toBeLessThanOrEqual(0);
}

test("今日关注、收件箱与时间线仅保留本页操作", async ({ page, baseURL }) => {
  const unexpected: string[] = [];
  await page.route("**/*", (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const type = request.resourceType();
    const isHome = type === "document" && url.pathname === "/" && !url.search;
    const isAsset =
      ["script", "stylesheet", "font", "image", "media"].includes(type) &&
      !/^\/api(?:\/|$)/.test(url.pathname);
    if (url.origin === baseURL && request.method() === "GET" && (isHome || isAsset)) {
      return route.continue();
    }
    unexpected.push(`${request.method()} ${type} ${url.origin}${url.pathname}`);
    return route.abort();
  });
  page.on("websocket", (socket) => unexpected.push(socket.url()));

  await page.goto("/");
  await checkWidth(page);
  const add = page.getByRole("button", { name: "添加关注", exact: true });
  const dialog = page.getByRole("dialog");
  const checks = page.getByRole("checkbox");
  const editor = page.getByRole("textbox", { name: "快速记录" });
  const focus = "检查临时记录的键盘操作";
  const note = "这段临时文字应在刷新后消失";

  await expect(checks).toHaveCount(0);
  for (const title of [focus, "核对空状态", "检查手机排版"]) {
    await add.click();
    await dialog.getByRole("textbox", { name: "关注内容" }).fill(title);
    await dialog.getByRole("button", { name: "添加", exact: true }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(checks).toHaveCount(3);
  await expect(add).toBeDisabled();
  await checks.first().check();
  await expect(checks.first()).toBeChecked();
  await expect(add).toBeDisabled();
  await checks.first().uncheck();
  await expect(checks.first()).not.toBeChecked();

  await editor.fill(note);
  await page.getByRole("button", { name: "记录", exact: true }).click();
  await expect(editor).toHaveValue("");
  await page.getByRole("button", { name: "收件箱" }).click();
  await expect(dialog).toContainText(note);
  await checkWidth(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  await page.getByRole("button", { name: "时间线", exact: true }).click();
  await expect(dialog).toContainText(focus);
  await expect(dialog).toContainText(note);
  await checkWidth(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();

  expect(await page.context().cookies()).toEqual([]);
  const storage = await page.evaluate(async () => ({
    local: localStorage.length,
    session: sessionStorage.length,
    databases: (await indexedDB.databases()).length,
    caches: (await window.caches.keys()).length,
  }));
  expect(storage).toEqual({ local: 0, session: 0, databases: 0, caches: 0 });

  await page.reload();
  await expect(add).toBeEnabled();
  await expect(checks).toHaveCount(0);
  await expect(editor).toHaveValue("");
  await expect(page.locator("body")).not.toContainText(focus);
  await expect(page.locator("body")).not.toContainText(note);
  expect(unexpected, "预览只应读取同源页面和静态资源").toEqual([]);
});

test("关注按上海日期归属，跨年不复制，切回原日期可修改和删除", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-31T15:59:58Z"));
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  const add = page.getByRole("button", { name: "添加关注", exact: true });
  await add.click();
  await expect(dialog.getByRole("textbox", { name: "关注内容" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
  await add.click();
  const text = "长文本".repeat(32);
  await dialog.getByRole("textbox", { name: "关注内容" }).fill(text);
  await page.mouse.click(2, 2);
  await expect(dialog.getByRole("textbox", { name: "关注内容" })).toHaveValue(text);
  await expect(dialog.getByRole("textbox", { name: "关注内容" })).toBeFocused();
  await page.keyboard.press("Enter");
  await checkWidth(page);
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.clock.setFixedTime(new Date("2026-12-31T16:00:01Z"));
  await expect(page.getByRole("button", { name: "2027年1月1日" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "2026年12月31日" }).click();
  await page.getByRole("button", { name: text, exact: true }).click();
  await dialog.getByRole("textbox", { name: "关注内容" }).fill("修订后的关注");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(page.getByText("修订后的关注", { exact: true })).toHaveCount(2);
  await page.getByRole("button", { name: "修订后的关注", exact: true }).click();
  await dialog.getByRole("button", { name: "删除" }).click();
  await expect(dialog.getByRole("button", { name: "取消" })).toBeFocused();
  await dialog.getByRole("button", { name: "确认删除" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("修订后的关注");
});

test("模块展示范围，搜索只匹配本页条目", async ({ page }) => {
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "展开风景时钟" }).click();
  for (const name of ["余晖", "夜幕", "轨道"]) {
    const mode = page.getByRole("button", { name, exact: true });
    await mode.click();
    await expect(mode).toHaveAttribute("aria-pressed", "true");
  }
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "切换深色" }).click();
  await expect(page.getByRole("button", { name: "切换浅色" })).toBeVisible();
  for (const name of ["工具箱", "学习", "科研", "项目", "日记"]) {
    await page
      .getByRole("navigation")
      .getByRole("button", { name: new RegExp(name) })
      .click();
    await expect(dialog).toContainText("规划中");
    await expect(dialog.getByRole("textbox")).toHaveCount(0);
    await page.keyboard.press("Escape");
  }
  const input = page.getByRole("textbox", { name: "快速记录" });
  await input.fill("    ");
  await expect(page.getByRole("button", { name: "记录", exact: true })).toBeDisabled();
  await input.fill("临时内容 PDF");
  await input.press("Control+Enter");
  await page.keyboard.press("Control+k");
  const search = dialog.getByRole("searchbox");
  await search.fill("未记录");
  await expect(dialog).toContainText("没有匹配内容");
  await search.fill("pdf");
  await dialog.getByText("临时内容 PDF").click();
  await expect(dialog.getByRole("textbox")).toHaveValue("临时内容 PDF");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "展开风景时钟" }).click();
  await expect(dialog.getByRole("heading")).toHaveText("风景时钟");
  await checkWidth(page);
});

async function gesture(page: Page, start: string, finish: string, touch: boolean) {
  const point = async (name: string) =>
    page.getByRole("button", { name, exact: true }).evaluate((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
  const from = await point(start);
  const to = await point(finish);
  if (!touch) {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 12 });
    await page.mouse.up();
    return;
  }
  const session = await page.context().newCDPSession(page);
  await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
  for (let i = 1; i <= 10; i++) {
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: from.x + ((to.x - from.x) * i) / 10,
          y: from.y + ((to.y - from.y) * i) / 10,
        },
      ],
    });
  }
  await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await session.detach();
}

test("翻页、月末切换与键盘选日", async ({ page }, info) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.clock.setFixedTime(new Date("2026-12-09T04:00:00Z"));
  await page.goto("/");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  await expect(button("2026年12月9日")).toHaveAttribute("aria-pressed", "true");
  await gesture(page, "2026年12月12日", "2026年12月8日", !!info.project.use.hasTouch);
  await expect(button("2026年12月16日")).toHaveAttribute("aria-pressed", "true");
  await button("展开月历").click();
  await expect(page.locator(".number path").first()).toHaveCSS("animation-name", "none");
  await expect(button("2026年12月31日")).toBeVisible();
  await button("下一月").click();
  await button("2027年1月31日").click();
  await expect(button("展开月历")).toBeVisible();
  await button("2027年1月31日").press("ArrowRight");
  await expect(button("2027年2月1日")).toBeFocused();
  await button("今天").click();
  await expect(button("2026年12月9日")).toHaveAttribute("aria-pressed", "true");
  await checkWidth(page);
});

test("拖动图钉添加关注，改期可撤销并保留原文", async ({ page }, info) => {
  await page.clock.setFixedTime(new Date("2026-12-09T04:00:00Z"));
  await page.goto("/");
  await expect(page.getByRole("button", { name: "2026年12月9日" })).toBeVisible();
  const input = page.getByRole("textbox", { name: "快速记录" });
  const text = "测试图钉";
  await input.fill(text);
  await gesture(page, "钉到日历", "2026年12月10日", !!info.project.use.hasTouch);
  const check = page.getByRole("checkbox", { name: text });
  await expect(check).toBeVisible();
  await expect(input).toHaveValue("");
  await check.check();
  await gesture(page, "调整日期", "2026年12月11日", !!info.project.use.hasTouch);
  await expect(page.getByRole("button", { name: "2026年12月11日" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(check).toBeChecked();
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(page.getByRole("button", { name: "2026年12月10日" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(check).toBeChecked();
  await page.getByRole("button", { name: "收件箱" }).click();
  await expect(page.getByRole("dialog")).toContainText(text);
  await checkWidth(page);
});

test("点图钉可为长速记选日期，满三项时不覆盖，撤销后保留原文", async ({ page }) => {
  await page.clock.setFixedTime(new Date("2026-12-09T04:00:00Z"));
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  const add = dialog.getByRole("button", { name: "添加", exact: true });
  for (const text of ["一", "二", "三"]) {
    await page.getByRole("button", { name: "添加关注", exact: true }).click();
    await dialog.getByRole("textbox", { name: "关注内容" }).fill(text);
    await add.click();
  }
  const note = `临时标题\n${"正文".repeat(90)}`;
  await page.getByRole("textbox", { name: "快速记录" }).fill(note);
  await page.getByRole("button", { name: "钉到日历" }).click();
  await expect(dialog.getByRole("textbox", { name: "关注内容" })).toHaveValue("临时标题");
  await expect(add).toBeDisabled();
  await dialog.getByLabel("日期").fill("2026-12-15");
  await add.click();
  await expect(page.getByRole("checkbox")).toHaveCount(1);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "今天", exact: true }).click();
  await expect(page.getByRole("checkbox")).toHaveCount(3);
  await page.getByRole("button", { name: "收件箱" }).click();
  await dialog.getByRole("button", { name: /临时标题/ }).click();
  await expect(dialog.getByRole("textbox")).toHaveValue(note);
  await checkWidth(page);
});
