# Evanthe Space 数据模型

本文定义 [PRD](PRD.md) 中各功能的目标数据契约。M0 仅有浏览器内存预览，未连接 PostgreSQL，未创建表或迁移。按 [路线图](ROADMAP.md) 逐步落库，每个 feature 维护自己的 Drizzle 定义和读写逻辑。

## ER 图

共用层只处理身份、引用、事件和文件归属。一个实例只有一个所有者，业务表不重复存账户或租户字段。每次读写仍须在服务端校验所有者会话，详见[安全设计](SECURITY.md)。

```mermaid
erDiagram
    owners ||--o{ sessions : "持有"
    items ||--o{ item_links : "发起"
    items ||--o{ item_links : "被引用"
    items ||--o{ timeline_events : "产生"
    items |o--o{ files : "普通附件"
    journal_entries |o--o{ files : "私密附件"
    items ||--o| focus_items : "今日关注"
    items ||--o| captures : "快速记录"
```

`items` 是一张只含主键和类型的登记表。下图中除两张实验关联表外，每个实体和上图的 `focus_items`、`captures` 一样，都以 `item_id` 同时作为主键和指向 `items.id` 的外键。图中省略这些重复连线。Toolbox 收藏独立存放，Journal 不参与登记。

```mermaid
erDiagram
    learning_paths ||--o{ learning_steps : "包含"
    learning_steps |o--o{ learning_logs : "记录"
    learning_steps |o--o{ notes : "归属"
    research_questions ||--o{ experiments : "验证"
    datasets ||--o{ dataset_versions : "版本"
    models ||--o{ model_versions : "版本"
    experiments ||--o{ experiment_datasets : "使用"
    dataset_versions ||--o{ experiment_datasets : "锁定"
    experiments ||--o{ experiment_models : "使用"
    model_versions ||--o{ experiment_models : "锁定"
    projects ||--o{ architecture_records : "描述"
    projects ||--o{ development_logs : "记录"
    projects ||--o{ milestones : "包含"
    research_questions }o..o{ papers : "经 item_links 引用"
    notes }o..o{ papers : "经 item_links 引用"
    projects }o..o{ experiments : "经 item_links 引用"
```

## 存储约定

- 除明确给出其他主键的表，实体 ID 用 UUID。可编辑实体有 `created_at`、`updated_at`，更新时比对上次读到的版本时间，冲突返回最新版本供确认。下表中 `?` 表示允许为空，必填文本去除两端空白后须非空。状态和类型用带 `CHECK` 的文本。
- `*_at` 用 `timestamptz`，数据库连接用 UTC。另存 IANA 时区，初值 `Asia/Shanghai`。自然日用 `date` 固定，改变时区不重写过去的日期。按日过滤事件时将当地连续两个零点换算成 UTC，取左闭右开区间。参见 [PostgreSQL 日期与时间](https://www.postgresql.org/docs/current/datatype-datetime.html)。
- 所有 `*_id` 引用均建外键，领域内引用直指目标表主键。唯一性、范围和归属互斥由[数据库约束](https://www.postgresql.org/docs/current/ddl-constraints.html)保证。跨表的类型配对和状态流转由所属服务在[同一事务](https://orm.drizzle.team/docs/transactions)校验，并在恢复时复核。

## 身份、引用和附件

| 表 | 关键字段 | 数据规则 |
| --- | --- | --- |
| `owners` | `id smallint PK, password_hash, time_zone` | `CHECK (id = 1)`，仅 CLI 初始化。保存 Argon2id 哈希 |
| `sessions` | `token_hash bytea PK, owner_id, created_at, last_seen_at, expires_at` | 仅存令牌的 SHA-256 摘要。按过期时间清理，恢复后全量清空 |
| `items` | `id PK, kind` | 类型取已启用的业务表名。插入业务行时同时创建同 ID 的唯一登记，类型不可变。无通用读写接口 |
| `item_links` | `source_id, target_id` | 两端指向 `items`，联合主键，禁止自引用。另建目标索引供反查 |
| `timeline_events` | `id PK, item_id, action, occurred_at` | 只存来源、动作和服务端发生时间。动作见[动态事件](#动态事件) |
| `files` | `id PK, storage_key, original_name, media_type, byte_size bigint, sha256, state, item_id?, journal_entry_id?` | 随机存储键唯一，大小非负，摘要校验原文件。文件字节存于仓库外私有卷 |

**可引用关系**按下列方向建立，允许零至多个目标。保存引用前从两端所属 feature 验证存在性及类型。引用不复制内容，解除引用保留两端原件。

| 来源 | 允许的目标 |
| --- | --- |
| 今日关注、快速记录 | 学习笔记、研究问题、项目 |
| 学习笔记、研究问题 | 论文 |
| 项目 | 实验 |

**附件归属**由 `files` 行约束。文件在 `staged` 暂存，校验并写妥后才可转为 `ready`，此时两个父外键恰有一个非空。普通附件只允许挂在笔记、论文、实验、数据集版本、模型版本、项目、架构记录或开发日志，Journal 仅允许日记和灵感。删除时先在事务内解除归属并改为 `pending_delete`，提交后删除实体文件，失败可重试。暂存和待删文件均不可读取。任何列表、下载都要验证父对象权限，不能从普通附件入口枚举 Journal。

## 各模块实体

### Home 与 Toolbox

| 表 | 关键字段 | 数据规则 |
| --- | --- | --- |
| `focus_items` | `local_date, slot smallint, title, completed_at?` | `slot` 限 1–3，`(local_date, slot)` 唯一。完成仍占位，撤销清空完成时间。并发争抢同一位置时重新读可用位置，已满则提示 |
| `captures` | `body, archived_at?` | 纯文本。归档保留引用和事件，恢复后回到收件箱。按归档状态及创建时间查询 |
| `tool_favorites` | `tool_key text PK, created_at` | 工具清单由代码管理，稳定键标记收藏。无输入、输出或运行历史。明确保存结果时由 Home 新建一条记录 |

### Learning

| 表 | 关键字段 | 数据规则 |
| --- | --- | --- |
| `learning_paths` | `title, goal?` | 进度由完成节点数和总数计算，空路线显示未开始 |
| `learning_steps` | `path_id, position int, title, completed_at?` | 路线内位置为正且唯一，重排在单一事务完成 |
| `learning_logs` | `step_id?, local_date, body` | 独立记录或挂一个节点，按日期查询 |
| `notes` | `step_id?, title, body` | 路线由可选节点推导，论文经引用访问 |

### Research

| 表 | 关键字段 | 数据规则 |
| --- | --- | --- |
| `papers` | `title, authors?, published_year?, doi?, notes?` | 规范化 DOI 后对非空值去重，允许无 DOI 的文献 |
| `research_questions` | `title, description?, state, conclusion?` | `open` 与 `resolved` 可互转 |
| `experiments` | `question_id, title, state, protocol, parameters?, result?, started_at?, ended_at?` | 每次运行独立，参数用 JSONB，开始和结束按状态写入 |
| `datasets`、`models` | 各含 `name, description?` | 实体只描述资源，版本单列 |
| `dataset_versions`、`model_versions` | 各含 `dataset_id` 或 `model_id`，以及 `version_label, source?, description?` | 同一资源版本名唯一。外部来源仅存文本，已使用的版本和其附件禁止覆盖 |
| `experiment_datasets`、`experiment_models` | `experiment_id` 与 `dataset_version_id` 或 `model_version_id` | 各以两列联合为主键。实验可绑定多份确定版本，禁止浮动到最新版 |

实验从 `planned` 转为 `running`，之后为 `succeeded` 或 `failed`。计划或运行中可以转为 `cancelled`。进入终态时 `result` 记录实验结果或失败、取消原因。开始后锁定输入版本、方案和参数，重跑创建新实验，保留原记录。

### Projects

| 表 | 关键字段 | 数据规则 |
| --- | --- | --- |
| `projects` | `title, summary?, state` | 摘要描述目标和范围。状态为 `planned / active / paused / completed`，允许重新启动 |
| `architecture_records` | `project_id, title, body` | 正文记录约束、选择、理由和后果，每次新决策独立成篇 |
| `development_logs` | `project_id, local_date, body` | 同日可多条，按项目和日期排序 |
| `milestones` | `project_id, title, due_date?, completed_at?` | 目标日可选，完成可撤销 |

### Journal

`journal_entries(id PK, kind, local_date, body, mood?, music_title?, music_artist?, unlock_at?)` 按 `(local_date, id)` 建索引。日记 `diary` 可记心情、曲名和艺人，照片通过私有附件保存。灵感 `idea` 可单独记录。未来信件 `letter` 必须指定解锁时间，其余类型必须为空。封存时按所有者时区确定绝对时刻，服务器到时才允许读取正文。未到期仅返回解锁日期，不允许编辑或删除，完整私有导出和备份仍包含原文。

Journal 和附件不进入 Home、Timeline、跨模块引用或全局搜索。任何派生摘要、计数、文件名和缩略图都受同一限制。

## 动态事件

同一事务内成功变更源记录后追加事件。重复提交同一目标状态不产生新事件。新建统一记为 `created`，其余可用动作如下。

| 来源 | 新建 | 其他可记录的动作 |
| --- | --- | --- |
| 关注、里程碑 | 是 | `completed`、`reopened` |
| 快速记录 | 是 | `archived`、`restored` |
| 学习路线、学习日志、笔记 | 是 | 无 |
| 学习节点 | 否 | `completed`、`reopened` |
| 论文、研究问题、数据集版本、模型版本 | 是 | 无 |
| 实验 | 是 | `running`、`succeeded`、`failed`、`cancelled` |
| 项目、架构记录、开发日志 | 是 | 无 |

未列动作一律跳过，包括编辑正文、增删关联、工具运行或收藏。Home 最近动态与 Timeline 共用按 `(occurred_at DESC, id DESC)` 排序的索引与游标，按 `items.kind` 过滤模块。鉴权后分类型批量回源，仅返回允许显示的当前摘要。源不可用则跳过，分页游标按已扫描记录推进。

## 删除、迁移与恢复

1. 先解决领域内依赖。路线仍有节点、问题仍有实验、版本仍被使用或项目仍有子记录时，外键限制删除。允许独立的日志与笔记可先解除节点关系。删除业务实体和登记行用同一个事务，删除登记行级联移除双向涉及的引用与来源事件。保留历史备份直到其按保留策略过期。
2. 分阶段提交并审查 [Drizzle 生成的 SQL 迁移](https://orm.drizzle.team/docs/migrations)。M1 先有账户、会话、登记与私有文件，M2 加入 Home、事件和引用，M3–M5 按模块扩展类型、表与约束，M5 增加文件的 Journal 外键。每次变更同时更新导出字段和格式版本，验证空库安装及上一版升级。
3. [私有导出和灾备](SECURITY.md) 分开验证。导出保留稳定 ID、时区、业务字段、引用、事件、收藏及所有已就绪附件，排除凭据与会话。恢复到隔离库后核对各表行数、每条登记的唯一对应实体、引用类型、每个可读文件的归属和 SHA-256。任一缺失或错配都阻止切换，旧库与旧文件保持可用。
