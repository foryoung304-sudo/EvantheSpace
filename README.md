# Evanthe Space

Milestone 0 提供可在本机运行的 Home 设计预览，以及后续私人平台的产品与工程规划。**没有登录保护或数据存储。请只输入临时测试文字，刷新后清空。** 不要将此预览部署到公网或接入真实档案。

## 本地运行

在项目根目录使用 [Node.js 26.15.0 LTS](https://nodejs.org/en/download) 与 npm。首次安装需要访问 npm 注册表。页面使用本地插图和字体。

```sh
npm ci
npm run build
npm run start
```

打开 [本机首页](http://127.0.0.1:3000/)。开发时可单独运行 `npm run dev`。端口占用时用 `npm run start -- --port 3100`。在启动终端按 Ctrl+C 停止。M0 无需数据库、Docker、账号、环境变量或密钥。

- 横滑周历翻页，点击月份展开整月。每天最多三条关注，勾选或撤回，点文字编辑或删除。
- [看 12 秒交互演示](docs/preview/interaction.mp4)。写一句临时文字，把红图钉拖到日期上。拖动关注右侧的把手可改期，也可点击图钉或把手选日期。撤销添加时原文仍在临时收件箱。
- 输入速记，点击记录或按 Ctrl / ⌘ + Enter。打开收件箱、最近动态或时间线查看来源。Ctrl / ⌘ + K 搜索当前页面的关注与速记。
- 点击时钟展开风景视图，选择轨道、余晖与夜幕。导航区的太阳或月亮切换首页深浅色。五个模块入口展示规划说明，点击「本地预览」查看使用边界。

## 验证

```sh
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm test
```

首次使用 Playwright 需要安装浏览器。也可将 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 设为本机兼容的 Chromium 可执行文件路径。测试自动在 `127.0.0.1:3221` 启动已构建的版本。浏览器用例使用合成输入，无需真实数据。

## 设计与规划

| 要查的内容 | 文档 |
| --- | --- |
| 立项宣言、长期原则与全站设计理念 | [立项与理念](docs/VISION.md) |
| 目标、六个模块、Timeline 与用户流程 | [产品需求](docs/PRD.md) |
| 系统图、版本基线、目录边界与部署 | [技术架构](docs/ARCHITECTURE.md) |
| ER 图、实体、事务和状态约束 | [数据模型](docs/DATABASE.md) |
| 单所有者、文件归属、私人导出与恢复 | [安全设计](docs/SECURITY.md) |
| Token、视觉方向和首页交互 | [设计系统](docs/DESIGN_SYSTEM.md) |
| 阶段任务、验收与测试 | [路线图](docs/ROADMAP.md) |
| 决策依据和复查条件 | [模块化单体](docs/adr/001-modular-monolith.md)、[隐私边界](docs/adr/002-privacy.md)、[数据可迁移性](docs/adr/003-portability.md) |

## 仓库与数据

本仓库只放应用、文档、无私人内容的设计素材和测试。不要把真实日记、照片、附件、数据库、导出物、日志、密钥或备份放进项目目录。Git 忽略规则仅作辅助。后续生产部署需要独立权限与仓库外存储。M1 及后续任务须另行启动。
