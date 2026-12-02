# Agent Practice

[English](README.en.md)

这是一个 AI Agent 练习仓库，包含本地聊天、工具调用、图片理解和技能示例。

| 项目 | 功能 |
| --- | --- |
| [repo-agent](repo-agent/) | 在网页上和 DeepSeek 聊天，让 Agent 读取所选目录的文件或搜索网页。 |
| [mini-agent-harness](mini-agent-harness/README.md) | 用一个 Python 脚本演示模型如何调用工具、读取结果并继续执行。 |
| [multimodal-practice](multimodal-practice/README.md) | 用 Gemini 分析图片，查看结构化 JSON 输出。 |
| [skill-practice](skill-practice/) | 查看 PDF 处理和模拟机票查询的技能示例。 |

## 目录架构

根目录的两份 README 提供项目导航和快速开始。`repo-agent/` 是自己的 npm workspace，Python Harness 和多模态练习各自提供运行入口，`skill-practice/` 按技能存放说明、参考资料和脚本。

### `mini-agent-harness/`

```text
mini-agent-harness/
├── mini_harness.py  # CLI、模型适配器、工作区工具与 Agent 主循环
├── sandbox/         # 默认工作区
│   ├── brief.txt    # 随仓库提供的输入范例
│   └── summary.md   # 默认任务生成的摘要
└── runs/            # 本地运行记录
    └── trace.jsonl  # 模型响应、工具调用和工具结果的逐行记录
```

从 `mini_harness.py` 的 `main()` 入手。它选择模拟模型或 DeepSeek，再交给 `AgentHarness.run()` 执行。模型发出工具调用，`WorkspaceTools` 在指定工作区中执行，模型依据工具结果决定下一步。默认任务读取 `sandbox/brief.txt`、写入并读回 `sandbox/summary.md`。摘要和 `runs/trace.jsonl` 都是本地运行产物。

### `multimodal-practice/`

```text
multimodal-practice/
├── .env.example           # Gemini 密钥和模型配置示例
├── package.json           # 启动网页、运行 CLI 和自检的 npm 命令
├── src/
│   ├── cli.js             # 解析命令行参数，打印或保存分析结果
│   ├── server.js          # 提供静态页面、图片上传和分析接口
│   ├── gemini.js          # 读取图片、调用 Gemini，并解析返回内容
│   ├── schema.js          # 定义默认提示词与结构化输出字段
│   ├── config.js          # 读取环境变量并识别图片 MIME 类型
│   └── fixtures.js        # 提供模拟分析的参考数据
├── public/
│   ├── index.html         # 网页入口与页面结构
│   ├── app.js             # 选择或上传图片、发起分析并展示结果
│   └── styles.css         # 网页样式
├── assets/samples/        # 示例图片与生成脚本
├── outputs/               # 示例结果和运行时保存的 JSON
├── docs/output-format.md  # JSON 层次、字段与坐标格式说明
└── scripts/check.mjs      # 多模态流程自检
```

CLI 和网页服务都调用 `gemini.js` 的 `analyzeImage()`。结果包含 `raw`（API 原始响应）、`text`（其中的模型输出文本）和 `content`（解析后的对象）。想改输出字段，从 `src/schema.js` 入手。网页分析成功后会保存结果，CLI 则通过 `--save` 保存。[输出格式详解](multimodal-practice/docs/output-format.md)

### `repo-agent/`

```text
repo-agent/
├── package.json                         # 声明 npm workspace 及开发、构建和测试命令
├── .env.example                         # 服务端环境变量示例
├── .data/config.example.json            # 模型、MCP 和插件配置示例
├── apps/
│   ├── web/                             # React 与 Vite 前端
│   │   ├── index.html                   # 浏览器加载的 HTML 入口
│   │   ├── vite.config.ts               # 配置开发代理与前端构建
│   │   └── src/
│   │       ├── main.tsx                 # 挂载 React 应用并初始化主题
│   │       ├── App.tsx                  # 组装聊天页面并协调会话与模型选择
│   │       ├── components/              # 会话侧栏、输入框、聊天内容、工具面板和工作区选择
│   │       │   ├── SessionSidebar.tsx   # 会话列表与切换
│   │       │   ├── Composer.tsx         # 消息输入与发送
│   │       │   ├── TurnView.tsx         # 呈现一轮对话和执行进度
│   │       │   └── WorkspaceDialog.tsx  # 浏览并选择本地工作区
│   │       ├── hooks/                   # 聊天轮次、流式事件及工作区状态
│   │       │   ├── useChat.ts           # 聊天轮次和流式状态
│   │       │   └── useWorkspace.ts      # 工作区选择状态
│   │       ├── api/                     # 聊天 SSE、会话、工作区和工具的 API 客户端
│   │       │   └── chat.ts              # 聊天请求、SSE 解码与取消
│   │       ├── assets/                  # 界面图片资源
│   │       ├── colorThemes.ts           # 界面主题配色
│   │       └── styles.css               # 全局样式
│   └── server/                          # Express HTTP 服务
│       ├── src/
│       │   ├── index.ts                 # 初始化数据、恢复会话、加载工具并启动服务
│       │   ├── config/                  # 读取模型、端口、数据目录和扩展配置
│       │   ├── http/                    # Express 应用、SSE、错误响应及静态文件服务
│       │   │   ├── app.ts               # 组装 Express 应用与中间件
│       │   │   └── sse.ts               # 设置 SSE 响应并编码事件
│       │   ├── routes/                  # 聊天、会话、工作区、工具和产物下载的 HTTP 接口
│       │   │   ├── index.ts             # 集中声明 API 路由表
│       │   │   └── chat.route.ts        # 处理聊天、取消和模型列表请求
│       │   ├── services/                # 聊天编排、提示词、会话状态、工具选择和导出
│       │   │   ├── chat.service.ts      # 编排单轮执行并发布事件
│       │   │   ├── prompt.service.ts    # 将角色、历史和工作区信息组装成上下文
│       │   │   ├── session.service.ts   # 管理会话状态、恢复和归档
│       │   │   └── tools.service.ts     # 加载工具和扩展，按角色挑选工具
│       │   ├── storage/                 # 会话归档、断点快照、事件日志、记忆和产物存储
│       │   │   ├── message.repo.ts      # 会话索引与对话存储
│       │   │   ├── checkpoint.ts        # 会话恢复快照和当前会话标记
│       │   │   └── event-log.ts         # 记录模型和工具相关事件
│       │   └── types/                   # 服务端任务状态类型
│       └── scripts/                     # MCP 连接检查脚本
├── packages/
│   ├── agent-core/src/                  # Agent 执行和扩展机制
│   │   ├── index.ts                     # 核心包的公共导出
│   │   ├── runtime/
│   │   │   ├── AgentLoop.ts             # 迭代调用模型、执行工具并发出事件
│   │   │   ├── ModelAdapter.ts          # 定义模型适配接口并接入 OpenAI 兼容接口
│   │   │   └── ContextBuilder.ts        # 组装基础上下文和最终回答提示
│   │   ├── tools/                       # 工具定义、注册表及文件、网页搜索等内置工具
│   │   │   ├── ToolRegistry.ts          # 注册工具并维护启用状态
│   │   │   └── builtin/                 # 文件、系统与网页工具
│   │   ├── mcp/                         # 管理 MCP 连接并转接外部工具
│   │   ├── skills/                      # 扫描和读取技能，包含内置的仓库导览技能
│   │   ├── plugins/                     # 加载本地插件，注册工具及执行前后钩子
│   │   └── profiles/                    # 仓库助手、骑行助手与日常对话的角色配置
│   └── shared/src/                      # 前端、后端和核心包共用的类型
│       ├── events.ts                    # 聊天消息、工具调用与运行事件协议
│       ├── sessions.ts                  # 角色、会话、工作区和工具列表类型
│       ├── models.ts                    # 模型列表及可用状态类型
│       └── artifacts.ts                 # 会话导出文件元数据
├── scripts/dev.mjs                      # 同时启动前端和服务端的开发进程
├── playground/                          # 独立的 HTTP、SSE 练习与输出示例
└── CHANGELOG.md                         # Repo Agent 的变更记录
```

**一条聊天消息如何流转**

1. `apps/web/src/hooks/useChat.ts` 负责发送消息和更新聊天状态，借助 `apps/web/src/api/chat.ts` 向 `POST /api/chat` 发请求并解析 SSE。
2. `apps/server/src/routes/chat.route.ts` 校验请求、启动会话中的运行任务并建立 SSE 响应。`apps/server/src/services/chat.service.ts` 按角色选择工具，根据会话历史和工作区构建提示词，再调用 Agent 核心。
3. `packages/agent-core/src/runtime/AgentLoop.ts` 调用模型、执行工具，把工具结果加回消息上下文，直到生成回答或触发停止条件。前端、后端和核心包使用 `packages/shared` 中的消息和事件类型。
4. 服务端保存用于恢复的快照和关键事件，并将事件通过 SSE 发送给网页。回复的流式增量用于即时展示，恢复时使用保存的完整消息。

**运行时文件**

下表路径相对 `repo-agent/`。`.data/` 是默认数据目录。

| 路径 | 内容 |
| --- | --- |
| `.env`、`.data/config.json` | 本地环境变量与模型、MCP、插件配置。 |
| `.data/sessions/` | 会话索引与 JSONL 对话记录。 |
| `.data/checkpoints/` | 每个会话最近的恢复快照，以及当前会话标记。 |
| `.data/workspaces/`、`.data/role-memories/` | 工作区索引、工作区记忆与角色偏好。 |
| `.data/artifacts/` | 按会话存放的导出文件，例如 GPX。 |
| `.data/logs/`、`.data/tmp/` | 服务日志、模型和工具追踪，以及调试文件与缓存。 |
| `apps/web/dist/` | `npm run build` 生成的前端产物，由 Express 提供静态服务。 |

配置项和恢复细节见[服务端文档](repo-agent/apps/server/README.md)。

### `skill-practice/`

```text
skill-practice/
├── README.MD
├── CHANGELOG.MD                 # 技能练习变更记录
├── pdf-processing/
│   ├── SKILL.md                 # PDF 处理技能的描述及使用说明
│   ├── FORMS.md                 # PDF 表单填写说明
│   ├── REFERENCE.md             # PDF 处理库及用法参考
│   └── scripts/fill_forms.py    # PDF 表单辅助脚本
└── search-flight/
    ├── SKILL.md                 # 机票查询技能的名称和描述
    └── script/search-flight.js  # 返回预设数据的模拟机票查询
```

每个技能目录从 `SKILL.md` 读起，需要时再查阅同目录的参考资料或脚本。Repo Agent 自带的 `repo-onboarding` 技能位于 `repo-agent/packages/agent-core/src/skills/builtin-skills/`。

## 快速开始

**运行最小 Agent。** 在仓库根目录运行以下命令，需要 Python 3，无需 API Key。运行后可以在 `mini-agent-harness/sandbox/summary.md` 看到生成的摘要。

```bash
python3 mini-agent-harness/mini_harness.py
```

**试试图片理解。** 在仓库根目录运行以下命令，需要 Node.js 22.18 或更新版本。模拟模式会直接在终端显示示例 JSON，无需 API Key。

```bash
node multimodal-practice/src/cli.js multimodal-practice/assets/samples/classroom-desk.png --mock
```

**启动网页 Agent。** 准备 Node.js 22.18 或更新版本，在 `repo-agent/.env` 中填入 `DEEPSEEK_API_KEY=你的密钥`。然后在仓库根目录运行以下命令，打开 [本地聊天页面](http://127.0.0.1:5173)。如果想让 Agent 读取文件，先在页面里选择工作区。

```bash
cd repo-agent
npm ci
npm run dev
```
