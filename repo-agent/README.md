# Repo Agent

[English](#english)

Repo Agent 是本地网页助手，提供代码仓库助手、骑行规划助手和日常对话。左侧可开启新对话或恢复历史，普通会话和仓库会话都可以跨重启保留。回答通过 SSE 推送，生成过程中可随时停止。

## 启动

使用 Node.js 22.18 或更新版本，在项目根目录运行以下命令。

```sh
npm ci
cp -n .env.example .env  # 首次配置时执行
npm run dev
```

在项目根目录的 `.env` 填写 `DEEPSEEK_API_KEY`。要使用高德地图 MCP，再填入 `AMAP_WEB_KEY`。打开 [本地开发页面](http://127.0.0.1:5173)。也可运行 `npm run build && npm start`，打开 [构建后的页面](http://127.0.0.1:3000)。

输入框下方的「模型」下拉菜单可切换 DeepSeek、GPT‑5.4 Mini 和 GPT‑6.2 Sol，所选模型从下一条消息生效。要启用 GPT 模型，在项目根目录的 `.env` 填写 `OPENAI_API_KEY` 后重启服务。

在网页里选择仓库后，代码仓库助手可以读取该仓库内的文件。切换仓库或角色会开启新对话，历史对话仍可从左侧打开。要自定义模型、MCP 或插件，参见 [服务端配置和存储说明](apps/server/README.md)。

## 项目结构

| 目录 | 职责 |
| --- | --- |
| `apps/web` | React 页面、会话侧栏及 SSE 客户端 |
| `apps/server` | Express 路由、会话服务、动态提示词和数据持久化 |
| `packages/shared` | 前后端共享的消息、会话和 SSE 协议 |
| `packages/agent-core` | 模型适配器、工具循环、工具注册、MCP、技能与角色配置 |
| `playground` | HTTP 和 SSE 练习及示例输出 |
| `.data` | 本地模型和 MCP 配置、会话索引、JSONL 消息、断点快照、工作区和角色记忆、会话导出文件、运行日志和临时缓存 |

`npm run typecheck` 检查类型，`npm test` 运行测试，`npm run build` 构建前端。

## English

Repo Agent is a local web assistant with repository, cycling, and everyday chat profiles, streamed replies, and persistent chat history. Use Node.js 22.18+, run `npm ci`, copy `.env.example` to `.env` in the project root, and set `DEEPSEEK_API_KEY`. Set `OPENAI_API_KEY` to enable GPT‑5.4 Mini and GPT‑6.2 Sol in the model menu, and `AMAP_WEB_KEY` for Amap tools. Start development with `npm run dev` and open the [development page](http://127.0.0.1:5173). To serve the built React app, run `npm run build && npm start` and open the [local app](http://127.0.0.1:3000).
