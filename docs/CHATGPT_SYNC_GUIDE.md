# ChatGPT Plus 学习进度与计划同步指南（Phase 1）

本指南对应 [ADR 004 · AI 学习协作的分阶段边界与结构化导入协议](adr/004-ai-structured-import.md) 的 **Phase 1（零公网暴露 · 结构化导入 + Diff 人工确认）**。

## 一、核心安全边界

- **零公网暴露**：无需开放任何公网端口或暴露主站点、主口令、浏览器会话 Cookie。
- **Journal 永久隔离**：`evanthe.learning.sync.v1` 白名单仅包含 `paths`、`logs`、`notes`、`dailyFocus` 四类学习/关注数据；任何含 `journal`、`diary`、`letter`、`idea`、`owner`、`files`、`token` 等键的 JSON 都会被服务端直接拦截。
- **绝不静默覆盖既有记录**：
  - 同名学习路线仅复用，不覆盖原有路线目标；
  - 同名知识笔记直接标为「已保护拦截」，绝不覆盖既有正文；
  - 同日内容相同的日志与关注自动识别为「重复跳过」；
  - 同日已满 3 项的首页关注自动保护拦截；
  - AI 建议完成的节点（`suggestedDone: true`）拆为独立状态变更项，**默认不勾选**，必须由本人人工勾选才生效。

---

## 二、日常使用工作流（3 步）

1. **在 ChatGPT Plus 建立专属 Project（或 Custom GPT）**
   - 打开 Evanthe Space -> 进入 **Learning** 空间 -> 点击顶栏 **「AI 结构化导入」** -> 点击 **「复制 ChatGPT 提示词（含路线上下文）」**。
   - 将复制好的提示词粘贴到 ChatGPT Plus 的 **Project Instructions**（或对话开头）。
   - *说明*：该提示词仅包含你当前的学习路线标题、节点标题和今明两日关注槽位余量，**不含任何 Journal、笔记正文或私有附件**。
2. **平时正常聊天、学习、推进毕设**
   - 不需要手写日报；聊完后直接发一句：**「整理今天的学习记录」**。
   - ChatGPT 会输出一个严格符合 `evanthe.learning.sync.v1` 的 ```` ```json ```` 代码块。
3. **粘贴 -> 核对 Diff -> 一键确认入库**
   - 回到 Evanthe Space 的 **Learning -> AI 结构化导入** -> 直接粘贴（无需手工删除 ```` ```json ```` 围栏）-> 点击 **「校验并生成 Diff 预览」**。
   - 逐项查看「新建 / 复用原件 / 状态变更·需确认 / 重复跳过 / 已保护拦截」-> 按需勾选节点完成项 -> 点击 **「确认写入所选」**。

---

## 三、JSON 契约参考（`evanthe.learning.sync.v1`）

```json
{
  "schemaVersion": "evanthe.learning.sync.v1",
  "date": "2026-12-22",
  "summary": "可选：一句话总结今日进展（仅用于预览展示）",
  "paths": [
    {
      "title": "毕设 · 多模态检索",
      "goal": "可选：仅新建路线时写入，已有路线绝不覆盖",
      "steps": [
        { "title": "精读 CLIP 论文并整理损失推导", "suggestedDone": true },
        { "title": "实现最小对比损失训练脚本", "suggestedDone": false }
      ]
    }
  ],
  "logs": [
    {
      "date": "2026-12-22",
      "pathTitle": "可选：所属路线名称",
      "stepTitle": "可选：关联节点名称（填此项必须同时填 pathTitle）",
      "body": "今天实际学懂了什么、卡在哪里、下一步结论"
    }
  ],
  "notes": [
    {
      "title": "InfoNCE 温度系数与归一化要点",
      "pathTitle": "可选：所属路线名称",
      "stepTitle": "可选：关联节点名称",
      "body": "可长期复用的知识要点（若与既有笔记重名将被保护拦截）"
    }
  ],
  "dailyFocus": [
    {
      "date": "2026-12-23",
      "title": "跑通 CLIP baseline 数据管道与前向传播"
    }
  ]
}
```

---

## 四、未来平滑演进（同契约，零业务重写）

- **Phase 2（Tailscale 内网快捷导入）**：保留零公网暴露，增加内网可吊销 Scoped Token 与 iOS 快捷指令，手机复制 ChatGPT JSON 后一键直推预览/入库。
- **Phase 3（GCP 云端可选 Agent API）**：迁移至 GCP 后，如需 Custom GPT Actions 直连，仅在反向代理放行 `/api/agent/*` 受限子路径，复用同一 `evanthe.learning.sync.v1` 契约与防覆盖引擎。
