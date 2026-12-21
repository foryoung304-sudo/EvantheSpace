# Evanthe Space 部署、自动备份、PWA 与 GCP 云端迁移指南

本指南覆盖当前阶段 **本机 Docker + Tailscale + 手机 PWA** 长期运行方案，以及后续利用 **Google Cloud 额度** 平滑迁移至云端的完整架构与操作步骤。全程坚持「代码、运行配置、私人数据、加密密钥」四分离原则，云端迁移**无需重构任何核心业务代码**。

---

## 一、云迁移零重构设计（已内置于代码层）

| 层级 | 本机 Docker + Tailscale | 未来 GCP 云端（GCE 或 Cloud Run + Cloud SQL） | 迁移需要改业务代码？ |
| --- | --- | --- | --- |
| 应用容器 | `Dockerfile` (`node:24-bookworm-slim`, `read_only: true`) | 同一镜像推 Artifact Registry | **不需要** |
| 数据库 | Docker PostgreSQL 19.0 (`pg_data` 命名卷) | GCE Persistent Disk PG **或** Cloud SQL PostgreSQL (`DATABASE_URL` + `DATABASE_SSL=require`) | **不需要** |
| 私有附件 | `BlobBackend` (`LocalFsBlobBackend` + `private_files` 卷) | GCE Persistent Disk **或** Cloud Run GCS FUSE 挂载卷 (`PRIVATE_STORAGE_DIR`) | **不需要** |
| 来源与鉴权 | `APP_ORIGIN` + `APP_ORIGINS`（支持本机与 Tailscale 双域共存） | 切换为云端 HTTPS 域名，关闭 `ALLOW_INSECURE_LOCAL_COOKIE=0` | **不需要** |
| 健康检查 | `GET /api/health`（零敏感信息，检查 DB 连通性） | Docker Healthcheck / GCP Cloud Run Startup & Liveness Probe | **不需要** |
| 数据搬家 | 加密全量备份包 `.evsp`（含全部 6 空间 + Journal + 原件 + SHA-256） | 单命令 `cli.mjs restore --in <archive>.evsp` 整库+全原件原子恢复 | **不需要** |

---

## 二、阶段一：本机 Windows Docker + Tailscale 部署

### 1. 仓库外目录布局（严禁放进 Git 仓库）

```text
E:\evanthe-runtime\
├── docker.env                      # Compose 环境变量（路径、APP_ORIGIN/APP_ORIGINS）
├── secrets\
│   ├── db_password.txt             # PostgreSQL 随机高强度密码（无换行）
│   ├── app_database_url.txt        # postgresql://evanthe_migrator:<pwd>@db:5432/evanthe_space
│   └── backup_passphrase.txt       # 自动加密备份口令（离线也保留一份抄本，不挂载给 web 容器）
└── backups\
    ├── evanthe-YYYYMMDD-HHMMSS.evsp
    ├── evanthe-YYYYMMDD-HHMMSS.evsp.sha256
    ├── weekly\                     # 每周日归档保留 4 份
    └── backup.log
```

### 2. 启动与首次初始化

```powershell
cd "E:\Evanthe's Space"
docker compose --env-file ../evanthe-runtime/docker.env up -d --build
docker compose --env-file ../evanthe-runtime/docker.env exec web node scripts/cli.mjs migrate
# 仅首次执行：在终端无回显设置你的唯一所有者登录口令（至少 10 位）
docker compose --env-file ../evanthe-runtime/docker.env exec web node scripts/cli.mjs init-owner --tz Asia/Shanghai
```

健康校验：`Invoke-RestMethod http://127.0.0.1:3000/api/health` 返回 `{"ok":true,"db":"ok"}`。

### 3. 配置 Tailscale HTTPS（手机端访问 + PWA 必备）

iOS Safari 与 Android Chrome 仅在 **HTTPS** 来源下允许安装完整 PWA 与启用 Service Worker。Tailscale Serve 自动签发受信任的 Let's Encrypt HTTPS 证书，且不暴露任何公网端口：

1. Windows 本机安装并登录 Tailscale（与手机登录同一账号）：
   ```powershell
   winget install Tailscale.Tailscale
   ```
2. 在 Tailscale 控制台（https://login.tailscale.com/admin/dns）开启 **MagicDNS** 与 **HTTPS Certificates**。
3. 在本机执行一条命令，将 `127.0.0.1:3000` 以私有 HTTPS 暴露给你的 Tailnet：
   ```powershell
   tailscale serve --bg http://127.0.0.1:3000
   tailscale serve status
   ```
   记录输出中的私有域名，例如 `https://evanthe-pc.tailXXXX.ts.net`。
4. 更新 `E:\evanthe-runtime\docker.env`：
   - **推荐（全 HTTPS，最高安全等级 `__Host-session`）**：电脑与手机统一用 `https://evanthe-pc.tailXXXX.ts.net` 访问：
     ```env
     APP_ORIGIN=https://evanthe-pc.tailXXXX.ts.net
     APP_ORIGINS=
     ALLOW_INSECURE_LOCAL_COOKIE=0
     ```
   - **或双域模式（本机用 `127.0.0.1:3000`、手机用 Tailscale HTTPS）**：
     ```env
     APP_ORIGIN=http://127.0.0.1:3000
     APP_ORIGINS=http://127.0.0.1:3000,https://evanthe-pc.tailXXXX.ts.net
     ALLOW_INSECURE_LOCAL_COOKIE=1
     ```
5. 使配置生效（零数据影响，约 3 秒）：
   ```powershell
   docker compose --env-file ../evanthe-runtime/docker.env up -d web
   ```

---

## 三、手机端 PWA 安装与隐私边界

### 安装步骤
- **iOS（Safari）**：打开 Tailscale HTTPS 地址 -> 底部「分享」->「添加到主屏幕」-> 主屏点击星轨图标全屏独立启动（已适配刘海/灵动岛与底部安全区 `safe-area-inset`）。
- **Android（Chrome / Edge）**：打开 Tailscale HTTPS 地址 -> 菜单「安装应用 / 添加到主屏幕」-> 支持自适应 Maskable 图标与桌面快捷入口。

### 隐私防泄漏约定（Service Worker）
- `public/sw.js` **仅缓存**不可变静态资源（`/_next/static/*`、图标、背景插图、静态离线页 `/offline.html`）。
- **严格禁止缓存** `/api/*`、`/journal*`、所有鉴权 HTML 与私有媒体附件；断网时仅展示本地静态离线提示页，浏览器 Cache Storage 零隐私残留。
- 清单快捷方式刻意排除 `/journal`，遵守 ADR 002 隔离红线。

---

## 四、自动加密备份与异地容灾

### Windows 本机定时备份
- 脚本：[scripts/backup-docker.ps1](../scripts/backup-docker.ps1)（支持每日保留 14 份、周日归档保留 4 份、生成 `.sha256` 校验文件，并可选同步到 Google Drive / OneDrive 同步目录做异地密文备份）。
- 安装每日凌晨 03:30 定时任务：
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/install-backup-task.ps1
  ```
- 如需自动同步密文到云盘（`.evsp` 已用 AES-256-GCM 强加密，云盘方无法读取任何内容）：
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/install-backup-task.ps1 -OffsiteSyncDir "G:\My Drive\EvantheBackups"
  ```
- 手动立即执行一次验证：
  ```powershell
  powershell -ExecutionPolicy Bypass -File scripts/backup-docker.ps1
  ```

---

## 五、阶段二：未来迁移至 Google Cloud（GCP）路线图

当你准备使用 Google AI Pro / Google Cloud 额度迁移上云时，有两条零代码重构路径：

### 路径 A（最推荐 · 成本最低、体验与本机 100% 一致）：GCP Compute Engine + Persistent Disk
- 规格：1 台 `e2-small` 或 `e2-medium` Linux VM（带 30GB+ `pd-balanced` 持久盘 + GCP 自动磁盘快照策略，远在额度内）。
- 部署：
  1. VM 装 Docker + Tailscale（或 Caddy 反向代理自动 HTTPS）。
  2. `git clone https://github.com/foryoung304-sudo/EvantheSpace.git /opt/evanthe-space`
  3. 配置 `/etc/evanthe/docker.env` 与 `/etc/evanthe/secrets/`（`ALLOW_INSECURE_LOCAL_COOKIE=0`，`APP_ORIGIN=https://<你的云端域名或Tailscale域名>`）。
  4. 启动空栈并迁移：`docker compose --env-file /etc/evanthe/docker.env up -d --build && docker compose --env-file /etc/evanthe/docker.env exec web node scripts/cli.mjs migrate`
  5. 配置 Linux 定时备份 + GCS 异地存储桶上传（`scripts/backup-docker.sh` 已内置 `GCS_BUCKET_URI=gs://...` 支持）。

### 路径 B（托管数据库 + 无服务器扩展）：Cloud SQL + Cloud Run（或 GCE + `docker-compose.cloud.yml`）
- 数据库：GCP Cloud SQL PostgreSQL，配置 `DATABASE_URL`（支持 Unix Socket `/cloudsql/PROJECT:REGION:INSTANCE` 或 TLS）+ `DATABASE_SSL=require` + `DATABASE_POOL_MAX=5`。
- 私有文件：Cloud Run 挂载 **Google Cloud Storage FUSE 卷**到 `/var/lib/evanthe-space/files`（或在 GCE 上使用 `docker-compose.cloud.yml` 指向持久盘挂载点）。
- 健康检查：Cloud Run Startup/Liveness Probe 指向 `GET /api/health`。
- 密钥管理：使用 GCP Secret Manager 注入 `DATABASE_URL`（或挂载 secret file 到 `DATABASE_URL_FILE`）。

### 无损切换步骤（约 5 分钟完成）
1. **本机停写并打最终加密包**：
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts/backup-docker.ps1
   ```
2. **上传加密包与校验文件到 GCP 主机**（如 `gcloud compute scp` 或从 GCS 存储桶拉取），先核对 `sha256sum -c`。
3. **在云端执行全量原子恢复**（自动迁移表结构、还原全部 6 空间与 Journal、按 SHA-256 逐件校验所有照片/视频/PDF、清空旧会话）：
   ```bash
   docker compose --env-file /etc/evanthe/docker.env exec -T web sh -c 'cat > /tmp/restore.evsp' < evanthe-final.evsp
   docker compose --env-file /etc/evanthe/docker.env exec web node scripts/cli.mjs restore --in /tmp/restore.evsp
   docker compose --env-file /etc/evanthe/docker.env exec web rm -f /tmp/restore.evsp
   ```
4. **验收**：登录云端地址 -> 核对 Home / Learning / Research / Projects / Journal（含照片灯箱、视频流、未来信件封存状态与时区）。
5. **切换入口**：手机端重新「添加到主屏幕」绑定新域名；本机 Docker 保留 7 天冷备后再下线。

---

## 六、后续日常迭代更新流程

- **常规 UI / 功能更新**：
  ```sh
  git pull
  docker compose --env-file <env-file> up -d --build web
  ```
- **含数据库结构变更**：先执行一次加密备份 -> 重建 `web` -> 执行 `docker compose exec web node scripts/cli.mjs migrate`。
