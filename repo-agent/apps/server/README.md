# 本地 Agent 服务

`src/index.ts` 初始化数据、恢复会话、加载扩展并启动 Express。HTTP 路由位于 `src/routes`。聊天编排、角色工具选择和仓库上下文位于 `src/services`。`src/storage` 管理会话和工作区文件。

## 配置

首次启动会创建 `.data/config.json`。可参照根目录的 `.data/config.example.json` 填写 `model`、`mcp`、`plugins` 和 `enableGitCommands`。服务端也读取项目根目录的 `.env`。其中 `MODEL`、`DEEPSEEK_BASE_URL` 和 `MAX_ROUNDS` 可以覆盖 JSON 中相应的模型配置，密钥由 `model.apiKeyEnv` 指定的环境变量提供，默认是 `DEEPSEEK_API_KEY`。监听地址默认是 `127.0.0.1:3000`，用 `HOST` 和 `PORT` 修改。开发时可在根目录的 `.env` 设置 `PORT=3001`，Vite 和 Express 会读取同一个端口。终端设置的 `PORT` 优先。

网页的「模型」下拉菜单会根据 `.env` 中的密钥启用 DeepSeek（`DEEPSEEK_API_KEY`）以及 GPT‑5.4 Mini 和 GPT‑6.2 Sol（`OPENAI_API_KEY`）。`GET /api/models` 返回模型 ID、名称和可用状态。`POST /api/chat` 可用 `modelId` 选择本轮模型，省略时使用服务端配置的默认模型。GPT‑6.2 Sol 的内置选项 ID 是 `openai-sol`，调用 OpenAI Responses API，支持流式回答和现有工具。

`mcp` 以服务器名称为键。也可使用 `.data/mcp.json` 的 `mcpServers` 字段，同名服务器以 `config.json` 为准。

| 传输 | 字段 |
| --- | --- |
| stdio | `type: "stdio"`、`command`，可选 `args`、`env`、`cwd` |
| HTTP | `type: "http"` 或 `"streamable-http"`、`url`，可选 `headers` |
| SSE | `type: "sse"`、`url`，可选 `headers` |

三个传输都支持 `prefix`，用于区分重名工具。配置 `AMAP_WEB_KEY` 会自动加载高德地图 MCP，也可通过名为 `amap` 的配置指定连接。连接失败时，服务仍可处理其他工具及聊天。

技能来自引擎内置目录和 `~/.repo-agent/skills/<技能目录>/SKILL.md`。已有的 `~/.my-agent/skills` 也会加载，同名时采用新目录中的技能。在 YAML 头中声明 `name` 与 `description`。模型先收到摘要，再通过 `use_skill` 读取正文。

`plugins` 接受已安装的包名或文件路径。以 `./` 开头的路径相对数据目录解析。插件导出 `tools` 数组和可选的 `hooks.beforeRun`、`hooks.afterRun`。本地 TypeScript 文件使用 Node.js 原生可擦除的类型语法。配置 `"enableGitCommands": true` 可向代码仓库助手开放 `runShell` 的三个预设命令 `git status`、`git branch` 和 `git log`。

## 存储与恢复

- `.data/sessions/index.json` 按最近更新记录历史及角色。普通会话的 `workspaceId` 为 `null`，仓库会话关联工作区索引。每个会话的 JSONL 逐行保存用户消息及助手答复，会话元数据由索引保存。
- `.data/workspaces/index.json` 保存已选过的目录及其 ID。手动编辑对应目录的 `memory.md`，可以让代码仓库助手在构建提示词时读取架构记忆。
- `.data/role-memories/cycling-planner.md` 保存骑行助手的常驻城市、FTP 瓦数和地形偏好。`daily-chat.md` 保存日常回答风格。可以在对话里要求记住、更新或清除偏好，也可以直接编辑文件。
- `.data/artifacts/<会话 ID>/` 保存该会话的导出文件。骑行助手可使用已确认的 WGS84 轨迹点导出 GPX。从对话下方打开下载链接，历史会话也会显示之前的文件。
- `.data/checkpoints/<会话 ID>.checkpoint.json` 保存各会话最近的一份完整恢复快照。目录中的 `.active.json` 记录当前会话 ID。异常重启会标记未完成任务并补齐缺失的工具回执。删除快照后，已归档对话可从 `.data/sessions` 重新打开并继续。
- `.data/logs/app.log` 保存服务启动、关闭、警告和异常。`llm-trace.jsonl` 按事件记录模型和工具过程，可用 `sessionId` 和 `taskId` 筛选。旧的 `.data/events` 会合并到追踪文件，原始文件归档在日志目录下。
- `.data/tmp` 存放调试响应和长工具输出。设置 `API_DEBUG_CAPTURE=1` 后会保存 JSON 接口的响应，单条响应超过 256 KiB 时保存预览。追踪日志中的工具输出超过 64 KiB 时保存预览和缓存路径，聊天会话保留完整上下文。临时文件可按需清理。
- 首次使用默认数据路径时，服务导入 `logs/checkpoint.json` 和 `logs/sessions/*.jsonl` 中的旧会话。每个 ID 只导入一次，原文件保留。可用 `DATA_DIR` 指定另一数据目录。`CHECKPOINT_DIR` 和 `LOG_DIR` 可分别覆盖断点和日志目录。首次启动会自动拆分旧会话文件，并迁移旧的 `sessions/.active.json`。`CHECKPOINT_FILE` 可指定一个旧版单文件迁移来源。

常用路由包括 `POST /api/chat`、`POST /api/chat/cancel`、`GET /api/sessions`、`POST /api/sessions/select` 和 `POST /api/reset`。服务面向本地单用户，同一时间执行一轮对话。开发时只运行一套使用相同数据目录的服务。
