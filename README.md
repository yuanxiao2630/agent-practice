# Agent Practice

[English](README.en.md)

这是一个 AI Agent 练习仓库，包含本地聊天、工具调用、图片理解和技能示例。

| 项目 | 功能 |
| --- | --- |
| [repo-agent](repo-agent/) | 在网页上和 DeepSeek 聊天，让 Agent 读取所选目录的文件或搜索网页。 |
| [mini-agent-harness](mini-agent-harness/README.md) | 用一个 Python 脚本演示模型如何调用工具、读取结果并继续执行。 |
| [multimodal-practice](multimodal-practice/README.md) | 用 Gemini 分析图片，查看结构化 JSON 输出。 |
| [skill-practice](skill-practice/README.MD) | 查看 PDF 处理和模拟机票查询的技能示例。 |

## 快速开始

**运行最小 Agent。** 在仓库根目录运行以下命令，需要 Python 3，无需 API Key。运行后可以在 `mini-agent-harness/sandbox/summary.md` 看到生成的摘要。

```bash
python3 mini-agent-harness/mini_harness.py
```

**试试图片理解。** 在仓库根目录运行以下命令，需要 Node.js 22.18 或更新版本。模拟模式会直接在终端显示示例 JSON，无需 API Key。

```bash
node multimodal-practice/src/cli.js multimodal-practice/assets/samples/classroom-desk.png --mock
```

**启动网页 Agent。** 准备 Node.js 22.18 或更新版本，在 `repo-agent/apps/server/.env` 中填入 `DEEPSEEK_API_KEY=你的密钥`。然后在仓库根目录运行以下命令，打开 [本地聊天页面](http://127.0.0.1:5173)。如果想让 Agent 读取文件，先在页面里选择工作区。

```bash
cd repo-agent
npm ci
npm run dev
```
