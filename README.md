# Evanthe Space

当前已完成 **Milestone 0（产品与视觉基线）** 与 **Milestone 1（私人数据边界、单所有者鉴权、私有附件基座与加密灾备）**。正式入口默认强制鉴权，未登录访问 `/` 自动跳转 `/login`，无公开注册，无未认证预览泄漏。

## 本地运行（M1）

在项目根目录使用 Node.js 24+/26 LTS 与 npm。页面全部使用本地字体与插图，零外域请求。

```sh
npm ci
```

1. 准备环境变量（参考 [`.env.example`](.env.example)，**不要提交真实 `.env`**；生产环境使用 [`docker-compose.yml`](docker-compose.yml) + Compose `secrets`）：
   - 生产 / Docker PostgreSQL：`DATABASE_URL=postgresql://...`
   - 无 Docker 本机调试：`DATABASE_URL=pglite://../evanthe-private-data/db`（必须指向**仓库外**路径）
   - 私有附件目录：`PRIVATE_STORAGE_DIR=../evanthe-private-data/files`（必须指向**仓库外**路径）
   - 信任来源：`APP_ORIGIN=http://127.0.0.1:3000`（本机 HTTP 调试另设 `ALLOW_INSECURE_LOCAL_COOKIE=1`；HTTPS 生产环境禁止设置）
2. 执行数据库迁移与唯一所有者初始化（主机终端无回显输入口令，严禁通过 URL 或命令行参数传明文密码）：

```sh
npm run cli -- migrate
npm run cli -- init-owner --tz Asia/Shanghai
```

3. 构建并启动：

```sh
npm run build
npm run start
```

打开 [http://127.0.0.1:3000/](http://127.0.0.1:3000/)（未登录自动跳转 `/login`）。

## 主机维护命令

```sh
npm run cli -- migrate
npm run cli -- init-owner --tz Asia/Shanghai
npm run cli -- reset-password
npm run cli -- export --out ../evanthe-backups/portable.evsp
npm run cli -- backup --out ../evanthe-backups/recovery.evsp
npm run cli -- restore --in ../evanthe-backups/recovery.evsp
```

## 验证

```sh
npm run typecheck
npm run lint
npm run test:unit
npm run build
npm run test:e2e
```

- `npm run test:unit`（Vitest）：基于嵌入式 PostgreSQL（PGlite）验证 M1.1 空库/幂等迁移、M1.2 并发单所有者初始化与 12h 闲置 / 7d 绝对过期会话、M1.3 私有附件暂存/魔数/路径越界/删除、M1.4 加密便携导出与隔离灾备恢复（含缺件/篡改中止与旧会话清空）。
- `npm run test:e2e`（Playwright）：基于隔离临时库与生产构建验证 desktop（1440×960）、tablet（820×1180）、phone（390×844）三端的匿名拦截、401/403 跨站防护、真实登录、时区持久化与退出失效。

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

本仓库只放代码、文档、无私人内容的设计素材和测试。**严禁**把真实日记、照片、附件、数据库、导出物、日志、密钥或备份放进项目目录。
