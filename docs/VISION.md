# Evanthe Space · 立项宣言与设计理念

> **PERSONAL DIGITAL UNIVERSE · EST. 2026**
>
> **Everything that makes me, me.**
>
> A private space for life, research, creation and everything in between.
>
> *(Private by design · Long-term personal platform · 伴随整个职业生涯)*
>
> **活文档说明**：本文档定义项目的长期灵魂与北极星方向，而非一成不变的死规矩。视觉与交互随迭代演进，实际已落地的 UI 与 Token 以 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) 为准，演化后同步回写本文档。

---

## 一、核心灵魂与长期设计原则

这个网站不应该只记录你做成了什么。它必须同样忠实地保存：

- 你曾经想做、但还没做的事情；
- 你曾经不理解、后来终于理解的知识；
- 失败过的实验与走偏过的假设；
- 做过的错误决定及其当时的约束；
- 某天突然产生的灵感；
- 某个普通但很开心的下午。

如果它最终只是一份越来越漂亮的履历，就浪费了这个产品的价值。

> **它应该既能在你需要的时候帮你工作，也能在你什么都不想做的时候，安静地保存生活。**

---

## 二、产品总体架构

采用 **1 个核心平台 + 6 个业务空间 + 1 个统一数据中心 + 1 条贯穿全站的 Timeline（人生时间轴）**：

- **EVANTHE SPACE（Personal Operating System）**：唯一所有者的个人工作与生活空间。
- **Personal Data Core**：统一数据库 · 文件存储 · 搜索 · 备份 · 权限。
- **Timeline（人生时间轴）**：不是孤立模块，而是通过统一的 `Activity Event` 机制，把学习、科研、项目与生活记录（在遵守隐私隔离边界下）自然串联起来。

### 六个业务空间

| 空间 | 定位 | 核心组成与特别设计 |
| --- | --- | --- |
| **01. Home** | 每天打开的个人入口（非传统仪表盘） | **M0 已落地形态**：84px 磨砂左轨（顶置星空轨道星标）+ 报头横线 + 时段大字问候与可展开历书 + 六色顶条「今日关注」票卡（最多 3 项、拖拽改期）+ 反色深墨「快速记录」条（右上可拖拽图钉与收件箱）+ 星空表盘「风景时钟」+ 六个房间性格展陈 + 竖脊时间线与 Token 骨架。<br>**后续接入数据后规划**：`Currently Exploring`、`Mood Snapshot`、`On This Day`（几年后重见去年今天的自己） |
| **02. Toolbox** | 可持续扩展的个人工具平台 | 工具统一注册机制，新增工具无需重改整站。首批方向：`Tensor Calculator`、`Coordinate Lab`、`Signal Analyzer`、`Experiment Metrics`、`Paper Helper`、`Image Studio`、`Time Converter`、`JSON Explorer` |
| **03. Learning** | 个人知识成长系统（回答“几年后我究竟学会了什么”） | 四层结构：`Learning Roadmap`（知识路线图）、`Daily Logs`（每日学习记录）、`Knowledge Base`（知识笔记与关联）、`Progress`（阶段回顾）。**掌握度必须允许手动调整，不只按时长机械判定** |
| **04. Research** | 个人科研实验室（记录研究工作与证据链） | `Paper Library`、`Research Questions`、`Experiment Tracker`、`Dataset Registry`、`Model Registry`、`Research Timeline`。实验全链路可追溯：`实验目标 → 数据集 → 模型配置 → Git Commit → 实验结果 → 结论` |
| **05. Projects** | 项目档案（而非简单链接列表） | 每项目独立档案页：简介、技术栈、系统架构、开发时间线、关键问题与解决过程、音视频/演示、GitHub 仓库、最终成果、个人复盘。首批空档案：智能车无人机协同、BJT 自动测试系统、V2X 协同感知、GT5 音乐软件、夜班便利店 H5 |
| **06. Journal** | 只属于自己的静谧空间（不像工作软件） | 日记碎碎念、心情标签、图文视频、音乐记录、灵感、日历视图、全文搜索。三大核心体验：**Mood Calendar**（一年状态一眼可见）、**Time Capsule**（未到开启日期服务端不返回正文）、**Memory Lane**（按日期汇聚当年今日的照片、日记、学习与项目） |

---

## 三、技术与数据原则

1. **模块化单体架构（Modular Monolith）**：优先稳定、好维护、易扩展，不提前拆微服务。
2. **技术栈基线**：Next.js + TypeScript + Tailwind CSS + 自定义组件、PostgreSQL + Drizzle ORM、单用户认证（支持 Passkey/2FA）、私有磁盘/对象存储、ECharts/Recharts、Vitest + Playwright、Docker Compose、PWA。具体锁定版本见 [ARCHITECTURE.md](ARCHITECTURE.md)。
3. **先统一数据模型，再做页面**：禁止做一个页面就随意建一张表。核心实体涵盖 `JournalEntry`、`LearningLog`、`KnowledgeTopic`、`Paper`、`Experiment`、`Project`、`Milestone`、`Asset`、`Tag`、`FutureLetter`、`ToolConfig` 与统一 `Activity Event`。详见 [DATABASE.md](DATABASE.md)。

---

## 四、私人数据安全红线（从第一天起执行）

必须彻底隔离代码协作与私人数据：

- **GitHub 代码仓库（可公开）**：仅保存程序代码、测试、文档、无隐私的合成示例数据。
- **Private Storage（严禁公开、严禁入仓）**：日记、心情、照片、实验原始数据、数据库、密钥与备份。

强制要求：

1. 不开放公开注册，仅唯一所有者登录。
2. 所有数据接口必须鉴权；私人附件禁止公开 URL 直链访问。
3. 数据库与附件定期加密备份，并提供完整 JSON/ZIP 便携导出。
4. 零第三方广告、零追踪分析。
5. 未来 AI Agent 接入必须**逐模块授权，默认无权读取 Journal**。开发协作（Codex / Gemini / Muse 等）只接触代码仓，不自动读取私人生活数据。
6. 初期先本机运行与安全验证，再考虑私有网络（如 Tailscale）或受保护网关部署。

---

## 五、视觉系统理念：混合视觉，而非风格大杂烩

- **统一骨架**：全站共享字体体系（`Noto Serif SC` + `Cormorant Variable` + `DM Sans Variable` + `IBM Plex Mono`，全部本地打包零外域请求）、间距阶梯、84px 磨砂左轨（手机切底部导航）、圆角与克制动效；支持苔石纸白 / 松烟黑曜深浅双色；避免千篇一律的卡片瀑布。
- **模块性格**：不同空间拥有独立辅助色与版式节奏——Home（黄昏橙 · 编辑书房）、Toolbox（青瓷蓝 · 方格器械台）、Learning（苔绿 · 路线图与笔记）、Research（靛蓝 · 文献卡与实验档案）、Projects（砖红 · 建造日志与里程碑）、Journal（梅紫 · 星空静谧私密空间）。
- 现行视觉 Token 与首页高保真规范见 [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md)。

---

## 六、里程碑规划与验收铁律

项目按阶段推进（详见 [ROADMAP.md](ROADMAP.md)）：

- **Milestone 0 — Product Foundation**：PRD、系统架构、数据模型、设计系统、高保真首页与核心导航、ADR。
- **Milestone 1 — Core Platform**：工程基座、单用户认证、PostgreSQL 统一模型、响应式 Home 与快速记录。
- **Milestone 2 — Personal Workspace**：Journal、Learning、Projects、Timeline、全局搜索与完整导出。
- **Milestone 3 — Research & Toolbox**：论文库、实验追踪、工具注册平台与首批科研工具、GitHub 只读关联。
- **Milestone 4 — Long-term Infrastructure**：私有部署、PWA、加密备份恢复、时间胶囊、AI Agent 分模块授权与全量安全/性能测试。

**任何阶段禁止只以一句「已完成」结项，必须同时交付**：

1. 实际可运行的应用；
2. 修改过的源代码；
3. 自动化测试结果（类型检查、静态检查、单元/端到端测试）；
4. 生产构建结果；
5. 功能截图或实机演示；
6. 同步更新后的文档；
7. 诚实的已知问题清单。
