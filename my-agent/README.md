# My Agent

[English](#english)

这是一个在本地运行的网页助手。你可以和 DeepSeek 聊天、搜索网页，也可以选择一个目录，让它读取文件或查找函数。回答可以边生成边显示，也可以随时停止。

## 快速开始

准备 Node.js 22.18 或更新版本。在仓库根目录运行：

```sh
cd my-agent
npm ci
```

在 `my-agent` 目录下创建 `apps/server/.env`，填入你的 DeepSeek API 密钥。要用高德地图工具时，再配置 `AMAP_WEB_KEY`。

```dotenv
DEEPSEEK_API_KEY=your_deepseek_api_key
# AMAP_WEB_KEY=your_amap_web_key
```

运行 `npm run dev`，打开 [本地聊天页面](http://127.0.0.1:5173)。要让助手读取文件，先在页面里选择工作区。

也可以运行 `npm run build` 再运行 `npm start`，然后打开 [构建后的页面](http://127.0.0.1:3000)。

## English

My Agent is a web assistant that runs locally. You can chat with DeepSeek, search the web, or select a folder so the assistant can read files and find functions. You can stream replies as they are generated or stop them at any time.

### Quick start

Use Node.js 22.18 or later. From the repository root, run:

```sh
cd my-agent
npm ci
```

Inside `my-agent`, create `apps/server/.env` and add your DeepSeek API key. Set `AMAP_WEB_KEY` if you want to use the Amap tools.

```dotenv
DEEPSEEK_API_KEY=your_deepseek_api_key
# AMAP_WEB_KEY=your_amap_web_key
```

Run `npm run dev` and open the [local chat page](http://127.0.0.1:5173). Select a workspace in the browser to let the assistant read files in that folder.

You can also run `npm run build`, then `npm start`, and open the [built app](http://127.0.0.1:3000).
