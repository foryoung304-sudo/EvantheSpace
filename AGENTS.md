<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

---

## Evanthe Space · 项目立项与设计理念（Agent 必读）

> **PERSONAL DIGITAL UNIVERSE · EST. 2026** — *Everything that makes me, me.*
>
> 完整立项宣言见 `docs/VISION.md`（**核心北极星方向，允许随实际设计与交互演化并同步更新，不必教条死守**）；落地细则同步维护在 `docs/PRD.md`、`docs/ARCHITECTURE.md`、`docs/DATABASE.md`、`docs/DESIGN_SYSTEM.md`、`docs/SECURITY.md` 与 `docs/ROADMAP.md`。

### 1. 产品灵魂（为什么做它）
- 这是唯一所有者（Evanthe）伴随整个职业生涯的**私人长期个人平台**，不是公开社区，也不是履历展示页。
- **核心原则**：不只记录做成了什么，还要安静地保存未竟的想法、从不懂到懂的过程、失败的实验、错误的决定、突发灵感与普通但开心的下午。
- **它应该既能在需要的时候帮人工作，也能在什么都不想做的时候，安静地保存生活。**

### 2. 架构与六空间骨架
- **模块化单体（Modular Monolith）**：1 个核心平台 + 6 个业务空间（`Home` / `Toolbox` / `Learning` / `Research` / `Projects` / `Journal`）+ 1 个 `Personal Data Core`（PostgreSQL + Drizzle ORM + 私有存储 + 搜索 + 备份 + 单用户鉴权）+ 贯穿全站的统一 `Activity Event` / `Timeline`。
- **先统一数据模型，再写页面**：禁止做一个页面就随手建表；Learning 掌握度必须支持手动调整；Research 实验必须全链路可追溯（`实验目标 → 数据集 → 模型配置 → Git Commit → 实验结果 → 结论`）；Toolbox 通过统一注册清单扩展；Journal 保持独立私密体验（Mood Calendar / Time Capsule / Memory Lane）。

### 3. 视觉方向：混合视觉，而非风格大杂烩
- 全站共享一套字体、间距、导航、圆角与克制动效骨架，支持深浅双色，拒绝千篇一律的 SaaS 卡片瀑布与无意义炫技动画。
- 六个空间通过各自辅助色与版式节奏体现性格（Home 编辑晨报、Toolbox 方格器械台、Learning 路线图与笔记、Research 图纸与实验档案、Projects 建造日志、Journal 静谧私密空间）。
- 所有字体与视觉资产须本地随包提供，零外域请求与零第三方追踪。

### 4. 安全与隐私红线（第一天即生效）
- **代码仓与私人数据彻底隔离**：本 Git 仓库仅放代码、测试、文档与无隐私的合成示例；**严禁**真实日记、照片、实验原数据、数据库、密钥、日志或备份进入仓库或截图。
- 无公开注册、全接口鉴权、附件无公开直链、支持完整加密备份与便携导出；AI Agent 未来接入必须逐模块授权且**默认禁止读取 Journal**。

### 5. 阶段交付验收铁律
任何 Milestone 或重要功能交付，禁止只说「已完成」，必须同步给出：
1. 可实际运行的应用与修改后的源码；
2. 自动化测试结果（`typecheck` / `lint` / `test`）；
3. 生产构建结果（`build`）；
4. 实机截图或演示验证；
5. 同步更新后的文档；
6. 已知问题与边界清单。
