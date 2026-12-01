# Agent Practice

[简体中文](README.md)

This repository contains small AI agent projects for practicing local chat, tool calls, image understanding, and skills.

| Project | What it does |
| --- | --- |
| [repo-agent](repo-agent/) | Chat with DeepSeek in a browser and let the agent read files in a selected folder or search the web. |
| [mini-agent-harness](mini-agent-harness/README.md) | See how a model calls tools, reads their results, and decides what to do next in a single Python script. |
| [multimodal-practice](multimodal-practice/README.md) | Analyze images with Gemini and inspect the structured JSON output. |
| [skill-practice](skill-practice/README.MD) | Explore example skills for PDF processing and simulated flight lookup. |

## Quick start

**Run the minimal agent.** Run this from the repository root with Python 3. No API key is needed. The generated summary is saved to `mini-agent-harness/sandbox/summary.md`.

```bash
python3 mini-agent-harness/mini_harness.py
```

**Try image understanding.** Run this from the repository root with Node.js 22.18 or later. Mock mode prints sample JSON in your terminal without an API key.

```bash
node multimodal-practice/src/cli.js multimodal-practice/assets/samples/classroom-desk.png --mock
```

**Start the web agent.** With Node.js 22.18 or later, add `DEEPSEEK_API_KEY=your_key` to `repo-agent/apps/server/.env`. Run these commands from the repository root, then open the [local chat page](http://127.0.0.1:5173). Select a workspace in the browser if you want the agent to read files.

```bash
cd repo-agent
npm ci
npm run dev
```
