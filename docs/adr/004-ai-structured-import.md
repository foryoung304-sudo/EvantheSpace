# ADR 004 · AI 学习协作的分阶段边界与结构化导入协议

**状态**　采纳（Phase 1 立即实施，Phase 2 / Phase 3 保持同契约平滑演进）。

## 背景与约束

所有者希望在日常与 ChatGPT Plus 交流、学习与推进毕设后，由 AI 将实际学习进度与后续计划整理入 Evanthe Space，减少重复手写日报的负担。

但 [ADR 002](002-privacy.md) 与 [SECURITY.md](../SECURITY.md) 已确立不可退让的隐私与安全边界：

1. `Journal` 及其附件永久禁止任何第三方与 AI Agent 读取或写入；
2. 主站点、所有者口令与浏览器主会话 Cookie 严禁暴露给公网或第三方 AI；
3. AI 只能按模块获得最小范围能力，绝不获得整站权限；
4. AI 不得在未经人工核对的情况下静默覆盖或删除已有学习记录，学习节点的「已完成」状态必须由所有者显式确认。

## 决策：三阶段演进，统一数据结构契约

定义统一、版本化的结构化同步契约 `evanthe.learning.sync.v1`，三个阶段共享同一校验与 Diff 入库内核，不推翻重写：

| 阶段 | 入口形态 | 网络暴露面 | 鉴权方式 | 落库保护 |
| --- | --- | --- | --- | --- |
| **Phase 1（当前）** | ChatGPT 生成标准 JSON -> Learning 页面弹窗粘贴导入 | **零公网暴露**（延续本机 + Tailscale 私有内网） | 复用既有所有者 `__Host-session` Cookie + 同源校验 | 严格 Schema 校验 + 逐项 Diff 预览 + 人工勾选确认 + `planHash` 防陈旧覆盖 |
| **Phase 2（预留）** | iOS 快捷指令 / 本机小工具直推预览或草稿 | **零公网暴露**（仅 Tailscale 私有内网可达） | 独立可吊销 Scoped Token（仅限 `learning` / `home:focus`） | 复用同一 `import-schema` 与 `import-service`，仍禁止覆盖既有记录 |
| **Phase 3（可选）** | 迁移 GCP 后的云端受限 Agent API / Custom GPT Actions | 仅在反向代理层暴露 `/api/agent/*` 子路径，主站与 `/journal` 保持隔离 | 独立 Scoped Token + 限流 + 审计日志，代码层硬禁 `journal/*`、`files/*`、`owner/*` | 复用同一契约与幂等/防覆盖引擎 |

## Phase 1 核心安全规则

1. **白名单契约与硬隔离**：`evanthe.learning.sync.v1` 仅允许 `paths`、`logs`、`notes`、`dailyFocus` 四类受控数据；解析器递归拒绝任何未知键及敏感域键（如 `journal`、`diary`、`letter`、`idea`、`owner`、`password`、`session`、`files`、`token`）。
2. **绝不静默覆盖既有记录**：
   - 同名学习路线仅复用，不覆盖原路线目标 `goal`；
   - 同名知识笔记直接标为 `conflict_blocked` 拦截，绝不覆盖原正文；
   - 同日内容相同的学习日志与同日同名关注标为 `duplicate_skip`（幂等防重复）；
   - 同日已满 3 项的每日关注标为 `conflict_blocked` 保护既有安排；
   - AI 建议的节点完成状态（`suggestedDone: true`）拆分为独立 `complete_step` 项，且**默认不勾选**，必须由所有者人工勾选后才变更完成状态。
3. **预览与提交一致性**：预览接口返回基于标准化载荷与相关数据快照计算的 `planHash`；提交接口在单个数据库事务内复算 `planHash`，若期间数据已在别处变更则返回 `409` 并附最新 Diff 预览，拒绝盲写。
4. **最小化上下文导出**：向 ChatGPT 提供「复制提示词与当前路线上下文」时，仅导出学习路线标题、节点标题及近期每日关注剩余槽位，**不包含任何 Journal、笔记正文、附件或系统配置**。

## 后果与取舍

- Phase 1 需要用户复制一次 ChatGPT 输出的 JSON 并点击确认，牺牲了极少数「完全免操作」的便利，换取**零公网攻击面、零误覆盖风险与完全可控的学习进度**。
- 由于核心校验、Diff 规划与事务入库全部收敛在 `src/features/learning/server/import-schema.ts` 与 `import-service.ts`，进入 Phase 2（Tailscale 快捷指令）与 Phase 3（GCP Scoped Agent API）时无需重构业务层。
