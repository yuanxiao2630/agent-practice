# 多模态练习：用 Gemini 看懂图片，并看清它返回的 JSON

一个**不用装依赖**的小项目：把图片发给 Google 的图片理解模型，把返回的三层 JSON
（原始响应 → text 字符串 → 解析后的对象）在终端和网页里完整拆开给你看。

- 接口：Gemini API（`generateContent` 经典写法 + `interactions` 新版写法都支持）
- 默认模型：`gemini-4-hydrogen`（可用 `GEMINI_MODEL` 换成 `gemini-2.5-flash` 等）
- 结构化输出：用 JSON Schema 约束字段，模型只返回符合 Schema 的 JSON
- 不配 Key 也能先跑：`--mock` 用示例图片的参考结果演示完整结构

> 想知道 JSON 每一层是什么、坐标怎么还原成像素，直接看
> **[docs/output-format.md](docs/output-format.md)** —— 那就是这个练习的核心笔记。

---

## 快速开始

要求：Node.js ≥ 22.18（用到内置 `fetch` / `FormData`，无需 `npm install`）。

```bash
cd multimodal-practice

# 1) 先不花钱看结构
node src/cli.js assets/samples/classroom-desk.png --mock

# 2) 配置 Key
cp .env.example .env
#    打开 .env 填入 GEMINI_API_KEY（https://aistudio.google.com/apikey）

# 3) 真实调用
node src/cli.js assets/samples/classroom-desk.png --save

# 4) 打开网页版（上传 / 换提示词 / 切换 API 风格）
npm start          # → http://127.0.0.1:8787
```

`--save` 会把完整结果写到 `outputs/`，`outputs/example-*.json` 是已经生成好的样例。

---

## 三种玩法

### 1. 终端：一行命令看完整 JSON

```bash
node src/cli.js assets/samples/color-chart.png
```

输出分两段：stderr 是摘要（物体数、token、耗时），stdout 是完整结果 JSON。
适合配合 `jq`：

```bash
node src/cli.js assets/samples/color-chart.png --save --name chart | jq '.content.objects'
jq '.content.objects[] | "\(.label) \(.box_2d)"' outputs/example-content.json
```

### 2. 网页：上传图片、改提示词、切 API

```bash
npm start
```

- 左侧选示例图或拖入自己的图片；勾选「模拟输出」时不用 Key
- 右侧三个标签分别对应三层 JSON：`content` / `text` / `raw`
- 支持切换 `generateContent` / `interactions`、换模型、复制、下载完整 JSON
- 每次分析都会在 `outputs/` 留一份完整结果

### 3. 当代码库读：改 Schema 看输出怎么变

`src/schema.js` 里 `IMAGE_ANALYSIS_SCHEMA` 就是输出的「合同」。
改字段 / 增删 required，重跑一次，`content` 的形状会立刻跟着变——
这是理解结构化输出最直接的方式。

---

## 目录结构

```text
multimodal-practice/
├── src/
│   ├── schema.js      # JSON Schema + 默认提示词（改这里就能改输出字段）
│   ├── gemini.js      # 读图 → 调 API → 拆三层 JSON（核心，约 300 行）
│   ├── cli.js         # 命令行入口
│   ├── server.js      # 本地 HTTP 服务 + 静态页面
│   ├── config.js      # .env / 环境变量 / MIME
│   └── fixtures.js    # 示例图的参考结果（mock 模式和对照用）
├── public/            # 网页版（原生 JS，无构建步骤）
├── assets/samples/    # 两张练习图 + 生成脚本 make_samples.py
├── docs/output-format.md  # ★ JSON 结构详解
├── outputs/           # 每次分析保存的完整结果
└── scripts/check.mjs  # 自检：node scripts/check.mjs
```

---

## 输出长什么样（速览）

一次调用得到三层：

```text
raw（原始响应）
 └─ text（字符串，内容是 JSON）
     └─ content（解析后的对象，字段由 Schema 决定）
```

`generateContent` 里正文在 `candidates[0].content.parts[0].text`，
`interactions` 里正文在 `steps[]` 中 `type: "model_output"` 的 `content[].text`。
两处都是**字符串**，都要 `JSON.parse`。本项目统一返回：

| 字段 | 说明 |
| --- | --- |
| `content` | 解析后的 JSON 对象，业务直接用 |
| `text` | 模型输出的原始字符串 |
| `raw` | 接口原始响应（含 finishReason / token 统计 / responseId） |
| `warnings` | 截断、解析失败、安全拦截等提示 |
| `usage` | 统一后的 token 统计（含图片 token） |

一个 `objects[]` 元素长这样：

```json
{ "label": "咖啡杯", "box_2d": [483, 99, 594, 204], "confidence": 0.96 }
```

`box_2d` 是 `[ymin, xmin, ymax, xmax]`，宽高都按 1000 归一化。
完整说明和像素换算见 **[docs/output-format.md](docs/output-format.md)**。

---

## 配置项

都放在 `.env`（或直接导出环境变量）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `GEMINI_API_KEY` | 空 | 必填，也接受 `GOOGLE_API_KEY` |
| `GEMINI_MODEL` | `gemini-4-hydrogen` | 换成 `gemini-2.5-flash` 更快更便宜 |
| `GEMINI_API` | `generateContent` | `generateContent` / `interactions` |
| `GEMINI_API_REVISION` | `2026-05-20` | 仅 interactions 使用的 `Api-Revision` 头 |
| `PORT` | `8787` | 网页版端口 |

模型名会随 Google 更新；如果报「model not found」，先用 `interactions` 或换成
`gemini-2.5-flash` 验证 Key 是否正常。

---

## 常见问题

| 现象 | 处理 |
| --- | --- |
| `API key not valid` | Key 填错或没启用 Generative Language API；重新去 AI Studio 申请 |
| `429 RESOURCE_EXHAUSTED` | 免费额度用完，等一会儿或换模型 |
| `finishReason: MAX_TOKENS` | 输出被截断，调大 `maxOutputTokens` 或精简 Schema |
| `JSON.parse` 失败 | 看 `warnings` 和 `text`；确认 Schema 没超出模型输出能力 |
| 网页显示「模拟输出」 | 没有 Key 时的默认行为，勾掉前先配置 `.env` 并重启 |

---

## 自检

```bash
node scripts/check.mjs
```

覆盖：Schema 转换、读图、两种 API 的 mock 响应解析、缺少 Key 的报错。
