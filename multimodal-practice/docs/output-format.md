# Gemini 图片识别的 JSON 到底长什么样

这份笔记只回答一个问题：**把图片丢给 Google 的图片理解模型，返回的 JSON 是什么结构？**

结论先说：一次调用会得到**三层 JSON**。

```text
第 1 层  原始响应（raw）      ← 模型/接口的「信封」
   └─ 第 2 层  text 字符串     ← 信封里装着一段字符串，内容才是模型输出的 JSON
        └─ 第 3 层  content   ← 解析后的对象，字段由你传入的 Schema 决定
```

同一个事实，在 `generateContent` 和 `interactions` 两种 API 里装在不同的位置；
下面用 `outputs/` 里保存的真实结构逐层拆开。

---

## 0. 请求：告诉模型「必须输出什么 JSON」

结构化输出靠两件事：

| 手段 | 作用 |
| --- | --- |
| `responseMimeType: "application/json"` | 让模型只输出 JSON 文本，不带 Markdown 代码块 |
| `responseSchema`（JSON Schema） | 约束字段名、类型、必填项；字段顺序也按 Schema 走 |

`src/schema.js` 里的 Schema 是一个普通对象（`IMAGE_ANALYSIS_SCHEMA`），
`src/gemini.js` 的 `toGeminiSchema()` 会把它转成 Google 原生格式：

| 标准 JSON Schema | Gemini 原生 Schema |
| --- | --- |
| `"type": "object"` | `"type": "OBJECT"`（大写） |
| `"type": "integer"` | `"type": "INTEGER"` |
| `additionalProperties` | 不支持，会被丢弃 |
| `$ref` / `oneOf` / `allOf` | 不支持，需展开 |

被发送到接口的请求体（`generateContent`，省略了 base64 图片数据）：

```json
{
  "contents": [
    {
      "role": "user",
      "parts": [
        { "text": "请仔细理解这张图片，并按给定的 JSON Schema 输出分析结果……" },
        { "inlineData": { "mimeType": "image/png", "data": "iVBORw0KGgo..." } }
      ]
    }
  ],
  "generationConfig": {
    "temperature": 0.2,
    "responseMimeType": "application/json",
    "responseSchema": {
      "type": "OBJECT",
      "properties": {
        "summary": { "type": "STRING", "description": "用一到两句话概括这张图片的主体内容" }
      },
      "required": ["summary"]
    }
  }
}
```

> 图片走 `inlineData` 时有 20MB 的请求上限；更大的图要先用 Files API 上传。
> 也支持直接传公网 URL（`fileData.fileUri`），但需要该 URL 可被 Google 访问。
> 在 `interactions` 里对应的字段是 `{ "type": "image", "uri": "..." }`。

---

## 1. 第 1 层：原始响应（raw）· generateContent

`POST /v1beta/models/{model}:generateContent` 的响应壳子固定是这几个字段
（下面这组数值来自 `outputs/example-content.json` 的模拟结果，结构是真实的）：

```json
{
  "candidates": [
    {
      "content": {
        "role": "model",
        "parts": [
          { "text": "{\n  \"summary\": \"……\",\n  \"objects\": [……]\n}" }
        ]
      },
      "finishReason": "STOP",
      "index": 0,
      "avgLogprobs": -0.0312
    }
  ],
  "usageMetadata": {
    "promptTokenCount": 912,
    "candidatesTokenCount": 361,
    "totalTokenCount": 1273,
    "promptTokensDetails": [
      { "modality": "TEXT", "tokenCount": 132 },
      { "modality": "IMAGE", "tokenCount": 780 }
    ]
  },
  "modelVersion": "gemini-4-hydrogen",
  "responseId": "mock-xxxxxxxx"
}
```

| 字段 | 含义 |
| --- | --- |
| `candidates[]` | 候选回答，默认只要第一个；安全拦截时可能为空 |
| `candidates[0].content.parts[].text` | **模型输出本体，是一个字符串**，不是对象 |
| `finishReason` | `STOP` 正常；`MAX_TOKENS` 被截断；`SAFETY`/`RECITATION` 等原因会被拦 |
| `usageMetadata.promptTokensDetails` | 按模态拆分输入 token；`IMAGE` 那项就是「这张图算多少 token」 |
| `modelVersion` | 实际处理请求的模型快照 |

**关键点**：结构化输出不会把 JSON 直接变成对象，而是塞进 `text` 字符串里。
所以客户端必须 `JSON.parse(text)` 才能拿到第 3 层。

> `avgLogprobs`、`modelVersion`、`responseId` 是帮助排查问题的附加字段，
> 不同模型/时间可能出现也可能没有，解析时不要强依赖。

---

## 2. 第 1 层：原始响应（raw）· interactions（新版 API）

Google 现在把 `interactions` 作为推荐入口，响应从「candidates」换成了「steps 时间线」：

```json
{
  "id": "int_123",
  "object": "interaction",
  "created": "2026-11-25T01:07:00Z",
  "updated": "2026-11-25T01:07:03Z",
  "model": "gemini-4-hydrogen",
  "status": "completed",
  "steps": [
    {
      "type": "user_input",
      "status": "done",
      "content": [
        { "type": "text", "text": "请仔细理解这张图片……" },
        { "type": "image", "mime_type": "image/png", "data": "……" }
      ]
    },
    {
      "type": "model_output",
      "status": "done",
      "content": [
        { "type": "text", "text": "{\n  \"summary\": \"……\"\n}" }
      ]
    }
  ],
  "usage": {
    "total_input_tokens": 912,
    "total_output_tokens": 361,
    "total_thought_tokens": 0,
    "total_tokens": 1273,
    "input_tokens_by_modality": [
      { "modality": "text", "tokens": 132 },
      { "modality": "image", "tokens": 780 }
    ]
  }
}
```

| generateContent | interactions | 说明 |
| --- | --- | --- |
| `candidates[0].content.parts` | `steps[]` 里 `type: "model_output"` 的 `content[]` | 文本位置变了 |
| `parts[].text` | `content[].text` | 仍然是字符串 |
| `finishReason` | `status`（`completed` / `incomplete` / `failed`） | 完成状态 |
| `usageMetadata` | `usage` | 字段名不同，语义接近 |
| `promptTokensDetails` | `input_tokens_by_modality` | 图片 token 在这里 |

SDK 里的 `interaction.output_text` 是一个**便捷属性**（把末尾连续的 text 块拼起来），
REST 原始响应里并没有这个键；本项目的 `src/gemini.js` 自己实现了等价的 `pickInteractionText()`。

> 请求头需要带 `x-goog-api-key`；`interactions` 还建议带
> `Api-Revision: 2026-05-20`（本项目默认带上，可用 `GEMINI_API_REVISION` 覆盖）。

---

## 3. 第 2 层：text —— 模型输出的原始字符串

无论哪种 API，取出来的 `text` 都是一段**带换行和转义的 JSON 字符串**：

```json
{
  "summary": "一张俯拍的浅木色书桌：正中是一台打开的银色笔记本电脑……",
  "scene": {
    "type": "室内办公桌",
    "location_guess": "书房或办公室的桌面",
    "time_of_day": "白天",
    "lighting": "右上角有暖色自然光，整体均匀"
  },
  "objects": [ … ]
}
```

它看起来像 JSON，但类型上是 `string`。直接 `console.log(text)` 会看到 `"{\n \"summary\": …"`，
需要 `JSON.parse(text)` 才变成可访问的对象。截断或夹带说明文字时 `JSON.parse` 会失败，
所以封装层里要单独兜底（见 `src/gemini.js` 的 `warnings`）。

---

## 4. 第 3 层：content —— Schema 定义的对象

这是你真正拿来写业务代码的部分。本项目 Schema 的字段如下：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `summary` | string | 一两句话概括画面 |
| `scene.type` | string | 场景类型（室内办公桌 / 街景 / 信息图……） |
| `scene.location_guess` | string | 推测地点，判断不了就写「无法判断」 |
| `scene.time_of_day` | string | 白天 / 夜晚 / 无法判断 |
| `scene.lighting` | string | 光线描述 |
| `objects[]` | array | 显著物体，最多 8 个 |
| `objects[].label` | string | 物体名称 |
| `objects[].box_2d` | [int, int, int, int] | `[ymin, xmin, ymax, xmax]`，归一化到 0–1000 |
| `objects[].confidence` | number | 0–1 |
| `text.detected` | boolean | 图中是否有可读文字 |
| `text.language` | string | 文字语言 |
| `text.content[]` | string[] | 逐条抄写的文字 |
| `colors[]` | array | 主色，`{ hex, name }` |
| `details[]` | string[] | 可验证的细节观察 |
| `possible_question` | string | 基于图片的一道理解题 |

实际输出（`outputs/example-content.json` 的 `.content`，示例图是书桌场景）：

```json
{
  "summary": "一张俯拍的浅木色书桌：正中是一台打开的银色笔记本电脑，左边放着一杯咖啡，右边依次是一盆多肉和一本蓝色封面的《多模态练习手册》，右下角还有一枚回形针。",
  "scene": {
    "type": "室内办公桌",
    "location_guess": "书房或办公室的桌面",
    "time_of_day": "白天",
    "lighting": "右上角有暖色自然光，整体均匀"
  },
  "objects": [
    { "label": "笔记本电脑", "box_2d": [479, 312, 750, 651], "confidence": 0.98 },
    { "label": "咖啡杯", "box_2d": [483, 99, 594, 204], "confidence": 0.96 },
    { "label": "多肉盆栽", "box_2d": [442, 661, 618, 758], "confidence": 0.94 },
    { "label": "蓝色书籍", "box_2d": [549, 755, 701, 833], "confidence": 0.93 },
    { "label": "回形针", "box_2d": [778, 885, 861, 923], "confidence": 0.81 },
    { "label": "木质书桌", "box_2d": [0, 0, 1000, 1000], "confidence": 0.99 }
  ],
  "text": { "detected": true, "language": "中英混排", "content": ["COFFEE", "多模态练习手册", "多模态"] },
  "colors": [
    { "hex": "#E8D9C5", "name": "浅木色" },
    { "hex": "#C3C8CF", "name": "银灰色" },
    { "hex": "#2F5D9E", "name": "藏蓝色" }
  ],
  "details": [
    "笔记本电脑屏幕朝上、机身打开，屏幕上有一块蓝色方形图标。",
    "咖啡杯是白色陶瓷杯，杯口露出深褐色咖啡液面，右侧有杯把。",
    "多肉植物由多片深绿色椭圆形叶片组成，种在浅灰色花盆里。",
    "蓝色书籍立在盆栽右侧，封面上是竖排的白色中文标题。",
    "桌面有明显的横向木纹，画面里没有人物出现。"
  ],
  "possible_question": "桌面上从左到右依次摆放了哪四样主要物品？"
}
```

### 坐标怎么还原成像素

Gemini 的约定是**把图片宽/高都看成 1000**，坐标顺序是 `[ymin, xmin, ymax, xmax]`：

```js
const [ymin, xmin, ymax, xmax] = box_2d;
const px = {
  left:   (xmin / 1000) * imageWidth,
  top:    (ymin / 1000) * imageHeight,
  right:  (xmax / 1000) * imageWidth,
  bottom: (ymax / 1000) * imageHeight,
};
// 以 960×720 的示例图为例：
// 咖啡杯 [483, 99, 594, 204] → x 95–190, y 348–428
```

这个顺序容易记反：**先 y 后 x**。另外 `box_2d` 是外接矩形，不是多边形；
需要分割掩码时 Schema 可以加 `mask: [[x,y], ...]`（同样归一化到 0–1000）。

---

## 5. 封装层：本项目的 result 结构

为了把上面三层放一起看，`analyzeImage()` 返回：

```json
{
  "source": "generateContent",
  "model": "gemini-4-hydrogen",
  "mode": "mock",
  "createdAt": "2026-11-25T01:07:08.000Z",
  "elapsedMs": 1,
  "finishReason": "STOP",
  "warnings": [],
  "usage": { "prompt_tokens": 912, "candidates_tokens": 361, "thoughts_tokens": 0, "total_tokens": 1273, "by_modality": [ … ] },
  "image": { "name": "classroom-desk.png", "mimeType": "image/png", "bytes": 20066 },
  "text": "{\n  \"summary\": \"……\"\n}",
  "content": { "summary": "……", "objects": [ … ] },
  "raw": { "candidates": [ … ] }
}
```

| 字段 | 用途 |
| --- | --- |
| `content` | 业务代码直接用 |
| `text` | 调试「模型到底吐了什么字符串」 |
| `raw` | 排查接口层问题（finishReason、token、responseId） |
| `mode` | `live` / `mock`，防止把示例数据当真 |
| `warnings` | JSON 解析失败、被截断、被安全拦截时的提示 |

---

## 6. 出错时返回什么

错误也是 JSON，结构由 Google RPC 约定：

```json
{
  "error": {
    "code": 400,
    "message": "API key not valid. Please pass a valid API key.",
    "status": "INVALID_ARGUMENT",
    "details": [
      {
        "@type": "type.googleapis.com/google.rpc.ErrorInfo",
        "reason": "API_KEY_INVALID",
        "domain": "googleapis.com",
        "metadata": { "service": "generativelanguage.googleapis.com" }
      }
    ]
  }
}
```

常见 `status`：`INVALID_ARGUMENT`（Key / 参数问题）、`PERMISSION_DENIED`（没开通）、
`RESOURCE_EXHAUSTED`（配额）、`INTERNAL`（服务端）。本项目会把这个 `details`
原样放进错误对象的 `err.details`，CLI 会打印出来。

---

## 7. 三个容易踩的坑

1. **`parts[].text` 不是对象。** 不管 Schema 多严格，它都是字符串，必须 `JSON.parse`。
2. **`responseMimeType` 只是「要求」，不是「保证」。** 模型被截断或安全拦截时仍可能返回非法 JSON；
   生产代码要处理 `finishReason !== "STOP"` 和解析失败。
3. **Schema 不是越细越好。** 字段越多、嵌套越深，模型越容易漏字段或超 token；
   先保证核心字段，再按需加 `details` 这类自由文本。
