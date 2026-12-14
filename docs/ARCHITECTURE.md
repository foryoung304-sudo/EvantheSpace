# Evanthe Space 系统架构

## 运行边界

**M0 只运行本机首页。** `npm run build` 将 App Router 的 `/` 预渲染成静态页面。启动器在 `127.0.0.1` 提供页面、字体和插画，关闭 [Next.js 遥测](https://nextjs.org/telemetry)。客户端挂载后按上海时间显示日期和时钟，所有录入只经过 React 状态。无数据路由、远程字体、生产凭据、数据库或上传目录。预览的本机限制不能代替认证。M1 在首份真实资料进入之前完成下图中的身份、存储和恢复边界。

## 目标架构

```mermaid
flowchart TB
  owner["所有者的浏览器"] -->|"本机或私人 VPN，通过 HTTPS"| proxy["主机 TLS 反向代理"]
  subgraph host["私有主机"]
    proxy -->|"仅环回端口"| web
    subgraph app["一个 Next.js 应用进程"]
      web["App Router 页面、Server Actions、Route Handlers"] --> guard["校验所有者会话、请求来源与输入"]
      guard --> services["按模块调用服务"]
      services --> normal["Home、Toolbox、Learning、Research、Projects"]
      services --> journal["Journal 专用读写"]
      normal --> timeline["Timeline 事件和引用"]
      normal --> store["附件归属与流式读写"]
      journal --> store
      guard --> sql["Drizzle 和 pg 连接池"]
      normal --> sql
      journal --> sql
      timeline --> sql
      store --> sql
    end
    sql --> db[("PostgreSQL 私有卷")]
    store --> files[("私有文件卷")]
    cli["经主机授权的维护命令"] --> db
    cli --> files
  end
  cli -->|"停写、校验、加密"| archive["离线导出与恢复备份"]
```

图中应用内连线均为函数调用。Compose 管理应用与数据库两项常驻服务。TLS 代理由主机负责，维护命令复用同一版本代码，按需执行。Journal 直接通过专有服务读取，通用对象登记、Timeline 和全局搜索不能访问它。详见 [ADR 001](adr/001-modular-monolith.md) 与 [ADR 002](adr/002-privacy.md)。

## 请求与数据流

| 入口 | 授权后的工作 | 失败时的结果 |
| --- | --- | --- |
| 私有页面与服务端查询 | 服务端读取当前会话，按功能返回最小可见字段，私有响应禁止缓存 | 会话无效转登录，数据库故障显示不可用，不显示假空列表 |
| 关注完成等命令 | 校验来源和输入，业务服务检查版本，在同一事务修改来源并追加允许的事件 | 重复目标状态不重复记事件，版本冲突要求重新确认，事务失败不留动态 |
| Home 与 Timeline | 按时间和 ID 取事件，按来源批量回查当前摘要。只允许 [数据契约](DATABASE.md#动态事件) 枚举的来源 | 已删除或无权访问的来源不返回标题、计数或正文。游标越过已扫描行 |
| 文件 Route Handler | 查元数据、父对象和状态，按随机存储键在私有根目录内流式读写 | 无会话返回 401，越权或不可用返回 404，失败的暂存文件进入回收流程 |
| 首次初始化、导出、恢复 | 只在主机终端使用单独授权，执行确认、校验和审计 | 任一步失败保留原环境和上一个有效副本 |

使用 [Next.js 服务端鉴权模式](https://nextjs.org/docs/app/guides/authentication)。页面通过服务端模块读取，不给自己发 HTTP。简单表单用 Server Actions，流式上传下载使用 Route Handlers。每个入口自行验证所有者。除登录流程外，不设置匿名数据接口或注册路由。详见[权限矩阵及会话方案](SECURITY.md)。

**举例**　M4 更新一次实验时，Research 在事务内检查所属问题、版本和允许的状态转换。Timeline 只能拿到实验 ID、动作和时间。Projects 通过显式关联回看同一实验，始终由 Research 提供详情。实验所附文件另走受保护的读取入口。

## 代码组织与依赖方向

```text
src/
  app/                     路由、元数据、页面组装、全局样式
  features/
    home/                  当前预览组件、日期计算与内存状态
    <feature>/             使用时才新增
      ui/                  组件及客户端交互
      server/              业务用例、仓储、Drizzle 表定义
      model/               纯规则、输入和返回类型
      index.ts             对其他模块开放的最小接口
  shared/ui/               可复用的对话框及基础控件
  server/                  M1 的鉴权、连接池和私有存储适配器
public/                    随代码发布的原创插画等静态资源
scripts/                   本机启动器，后续加入维护命令
tests/                     浏览器测试，后续按需增设集成测试
docs/adr/                  变更成本高的决策及复查条件
```

- 路由只做组装。每个 feature 拥有自己的表、校验、事务与测试。跨域读取走公开用例，禁止引用其他模块的仓储或直接改表。共享层不依赖业务模块。标记仅服务端可用的入口，客户端不得导入数据库或密钥。
- Timeline 的写入函数接收当前事务。读取由组合层注入各来源的批量摘要函数，避免模块环形依赖。Journal 没有摘要提供者。新实体的导出函数和恢复校验跟随模块交付。
- 只在多个用例证明需要后抽取共享接口。M0 的 `preview.ts` 没有存储兼容义务，M2 用鉴权用例替换，预览输入不迁移。

## 版本基线

2026-12-12 对照官方文档、npm 注册表的稳定发布标签与 Docker Hub。版本选择排除预发布通道。**已用依赖**的完整版本与完整性校验在 [package-lock.json](../package-lock.json)，直接依赖在 [package.json](../package.json) 均无浮动范围。`.node-version` 固定 LTS 运行时。

| 层 | 固定版本 | 依据 |
| --- | --- | --- |
| 运行时与页面 | Node.js 26.15.0 LTS，Next.js 16.5.1，React 与 React DOM 19.3.1 | [Node.js LTS](https://nodejs.org/en/about/previous-releases)、[App Router 安装](https://nextjs.org/docs/app/getting-started/installation)、[React 发布](https://react.dev/versions) |
| 类型与样式 | TypeScript 7.0.2，Tailwind CSS 和其 PostCSS 插件 4.3.5，PostCSS 8.5.35 | [TypeScript 安装](https://www.typescriptlang.org/download/)、[Tailwind Next.js 集成](https://tailwindcss.com/docs/installation/framework-guides/nextjs) |
| 检查 | Biome 2.6.10，Playwright Test 1.66.0 | [Biome](https://biomejs.dev/guides/getting-started/)、[Playwright](https://playwright.dev/docs/intro) |

**M1 规划锁定值**单列于下表。M0 未安装数据库客户端、未构建服务镜像。到实施时复查安全公告和兼容性，如需更新同步修改版本记录、实际锁文件和演练报告。

| 用途 | 基线 | 核对来源 |
| --- | --- | --- |
| 数据库 | PostgreSQL 19.0，`postgres:19.0-bookworm@sha256:f8b826440669ad283328d2ac8326682539eddd91867904ad5abf4ec19269d241` | [版本支持期](https://www.postgresql.org/support/versioning/)、[镜像清单](https://hub.docker.com/v2/repositories/library/postgres/tags/19.0-bookworm) |
| 存取和迁移 | `drizzle-orm` 0.45.4，`drizzle-kit` 0.31.11，`pg` 与 `@types/pg` 8.23.1 | [Drizzle PostgreSQL 接入](https://orm.drizzle.team/docs/get-started-postgresql)、[迁移流程](https://orm.drizzle.team/docs/migrations) |
| 口令和部署 | `@node-rs/argon2` 2.2.2，Docker Compose 5.8.1 | [Argon2 包](https://registry.npmjs.org/@node-rs/argon2/2.2.2)、[Compose 发布记录](https://docs.docker.com/compose/releases/release-notes/) |

## 单机部署与升级

1. 选择所有者控制的主机。代码与镜像只含应用和静态资源。生产数据、备份与凭据分属仓库外的独立受限路径。Compose 的 [secrets](https://docs.docker.com/compose/how-tos/use-secrets/) 按服务挂载。备份解密私钥离线保管，应用无权限读取。不给开发工具和 Agent 挂载这些路径。
2. 在隔离环境从干净检出运行 `npm ci`、类型检查、测试和生产构建。固定应用镜像摘要与数据库摘要。容器内应用监听容器网络，主机只映射 `127.0.0.1`。M0 启动脚本仅供本机。数据库无主机端口。主机代理配置受信 HTTPS 和来源校验，远程设备先接入私人 VPN。
3. 首次先创建空卷，等待数据库健康。用迁移角色应用已审查 SQL，用主机 CLI 建立唯一所有者。以低权限角色运行应用。验证匿名拒绝、授权读写及附件隔离。无认证的 M0 预览不得部署到该入口。
4. 升级前停写并备份。用副本做上一版本升级与恢复测试，再迁移和启动。健康检查验证连接和迁移版本，不向公网发布诊断信息。失败时保持停写，切回相容的上一版镜像，必要时用升级前的数据库与附件成对恢复。PostgreSQL 跨大版本需单独演练。
5. 日常监测磁盘容量、数据库可用性、备份时效和恢复结果。保留最小运行日志。导出格式、密钥、保留建议及季度演练步骤见 [SECURITY](SECURITY.md) 和 [ADR 003](adr/003-portability.md)。
