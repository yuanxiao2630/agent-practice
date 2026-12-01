import { readFile, stat } from "node:fs/promises";
import { basename } from "node:path";
import { config, mimeFromPath } from "./config.js";
import { DEFAULT_PROMPT, IMAGE_ANALYSIS_SCHEMA } from "./schema.js";
import { mockContent } from "./fixtures.js";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta";

/* ------------------------------------------------------------------ *
 * 1. 准备图片：读文件 → base64 → inline_data
 * ------------------------------------------------------------------ */

export async function readImageFile(filePath) {
  const info = await stat(filePath);
  const mimeType = mimeFromPath(filePath);
  if (!mimeType) {
    throw new Error(`不支持的图片格式：${filePath}（支持 jpg/png/webp/gif/heic）`);
  }
  if (info.size > config.maxImageBytes) {
    throw new Error(
      `图片 ${(info.size / 1024 / 1024).toFixed(1)}MB 超过 20MB 的 inlineData 上限，请压缩或改用 Files API`,
    );
  }
  const data = await readFile(filePath);
  return { data: data.toString("base64"), mimeType, fileName: basename(filePath), bytes: info.size };
}

/* ------------------------------------------------------------------ *
 * 2. Gemini 原生 Schema 只支持 OpenAPI 子集，先清理掉不支持的键
 * ------------------------------------------------------------------ */

const ALLOWED = new Set([
  "type",
  "format",
  "title",
  "description",
  "nullable",
  "enum",
  "items",
  "properties",
  "required",
  "minimum",
  "maximum",
  "minItems",
  "maxItems",
  "minProperties",
  "maxProperties",
  "propertyOrdering",
]);

const TYPE_NAMES = {
  object: "OBJECT",
  array: "ARRAY",
  string: "STRING",
  integer: "INTEGER",
  number: "NUMBER",
  boolean: "BOOLEAN",
  null: "NULL",
};

export function toGeminiSchema(node) {
  if (Array.isArray(node)) return node.map(toGeminiSchema);
  if (node === null || typeof node !== "object") return node;

  const out = {};
  for (const [key, value] of Object.entries(node)) {
    if (!ALLOWED.has(key)) continue;
    if (key === "type" && typeof value === "string") {
      out.type = TYPE_NAMES[value.toLowerCase()] || value;
    } else if (key === "properties") {
      out.properties = Object.fromEntries(
        Object.entries(value).map(([name, schema]) => [name, toGeminiSchema(schema)]),
      );
    } else if (key === "items") {
      out.items = toGeminiSchema(value);
    } else {
      out[key] = value;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ *
 * 3. 发起请求（两种 API 写法）
 * ------------------------------------------------------------------ */

async function callGenerateContent({ prompt, model, image, schema }) {
  const url = `${ENDPOINT}/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    contents: [
      {
        role: "user",
        parts: [{ text: prompt }, { inlineData: { mimeType: image.mimeType, data: image.data } }],
      },
    ],
    generationConfig: {
      temperature: 0.2,
      // 关键：这两行让模型输出“符合 Schema 的 JSON 字符串”
      responseMimeType: "application/json",
      responseSchema: schema,
    },
  };
  return post(url, body);
}

async function callInteractions({ prompt, model, image, schema, extra }) {
  const url = `${ENDPOINT}/interactions`;
  const input = [
    { type: "text", text: prompt },
    { type: "image", data: image.data, mime_type: image.mimeType },
  ];
  if (extra?.imageUrl) input[1] = { type: "image", uri: extra.imageUrl, mime_type: image.mimeType };

  const body = {
    model,
    input,
    response_format: schema
      ? { type: "text", mime_type: "application/json", schema }
      : undefined,
  };
  return post(url, body, { "Api-Revision": config.apiRevision });
}

async function post(url, body, headers = {}) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey, ...headers },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`Gemini 返回了非 JSON 响应（HTTP ${res.status}）：${text.slice(0, 300)}`);
  }
  if (!res.ok) {
    // interactions 的错误体外面多包了一层数组：[{ error: {...} }]
    const payload = Array.isArray(json) ? json[0] : json;
    const e = payload?.error || {};
    const hint =
      res.status === 400 && /API key not valid/i.test(e.message || "")
        ? "（Key 无效：去 https://aistudio.google.com/apikey 重新申请；想先看结构可加 --mock）"
        : "";
    const err = new Error(`Gemini 请求失败（HTTP ${res.status} ${e.status || ""}）：${e.message || text}${hint}`);
    err.details = payload;
    err.upstreamStatus = res.status;
    throw err;
  }
  return json;
}

/* ------------------------------------------------------------------ *
 * 4. 从响应里取文本 / 统计 / 完整 JSON
 * ------------------------------------------------------------------ */

function collectText(parts = []) {
  return parts.map((p) => p.text || "").join("").trim();
}

function normalizeUsage(usageMetadata) {
  if (!usageMetadata) return null;
  return {
    prompt_tokens: usageMetadata.promptTokenCount ?? null,
    candidates_tokens: usageMetadata.candidatesTokenCount ?? null,
    thoughts_tokens: usageMetadata.thoughtsTokenCount ?? null,
    total_tokens: usageMetadata.totalTokenCount ?? null,
    by_modality: (usageMetadata.promptTokensDetails || []).map((d) => ({
      modality: d.modality,
      tokens: d.tokenCount,
    })),
  };
}

function normalizeInteractionUsage(usage) {
  if (!usage) return null;
  return {
    prompt_tokens: usage.total_input_tokens ?? null,
    candidates_tokens: usage.total_output_tokens ?? null,
    thoughts_tokens: usage.total_thought_tokens ?? null,
    total_tokens: usage.total_tokens ?? null,
    by_modality: usage.input_tokens_by_modality || [],
  };
}

function pickInteractionText(interaction) {
  const steps = interaction.steps || [];
  const output = [...steps].reverse().find((s) => s.type === "model_output");
  return collectText(output?.content || []);
}

/* ------------------------------------------------------------------ *
 * 5. 对外唯一入口
 * ------------------------------------------------------------------ */

export async function analyzeImage({
  imagePath,
  imageUrl,
  prompt = DEFAULT_PROMPT,
  model = config.model,
  api = config.api,
  schema = IMAGE_ANALYSIS_SCHEMA,
  mock = false,
  now = () => new Date(),
}) {
  const started = now();
  const t0 = performance.now();

  let image;
  if (imageUrl) {
    image = { data: "", mimeType: mimeFromPath(imageUrl) || "image/jpeg", fileName: imageUrl, bytes: 0 };
  } else {
    if (!imagePath) throw new Error("缺少图片路径");
    image = await readImageFile(imagePath);
  }

  if (!mock && !config.apiKey) {
    throw new Error(
      "没有找到 GEMINI_API_KEY。可以在 .env 里配置，或先加 --mock 看输出结构。",
    );
  }

  const geminiSchema = schema ? toGeminiSchema(schema) : null;
  let raw;
  let content = null;
  let text = "";
  let usage = null;
  let finishReason = null;
  let warnings = [];

  if (mock) {
    text = JSON.stringify(mockContent(image.fileName), null, 2);
    content = JSON.parse(text);
    finishReason = "STOP";
    usage = {
      prompt_tokens: 912,
      candidates_tokens: 361,
      thoughts_tokens: 0,
      total_tokens: 1273,
      by_modality: [
        { modality: "TEXT", tokens: 132 },
        { modality: "IMAGE", tokens: 780 },
      ],
    };
    const response = api === "interactions" ? mockInteraction(text, model, image) : mockGenerateContent(text, model, usage);
    raw = response;
    if (api === "interactions") usage = normalizeInteractionUsage(response.usage);
  } else if (api === "interactions") {
    raw = await callInteractions({
      prompt,
      model,
      image,
      schema: geminiSchema,
      extra: { imageUrl },
    });
    text = pickInteractionText(raw);
    usage = normalizeInteractionUsage(raw.usage);
    finishReason = raw.status;
    if (raw.status === "incomplete") warnings.push("模型输出被截断（status=incomplete），JSON 可能不完整。");
    if (raw.status === "failed") warnings.push("模型调用失败（status=failed）。");
  } else {
    raw = await callGenerateContent({ prompt, model, image, schema: geminiSchema });
    const candidate = raw.candidates?.[0];
    finishReason = candidate?.finishReason ?? null;
    text = collectText(candidate?.content?.parts);
    usage = normalizeUsage(raw.usageMetadata);
    if (!candidate) warnings.push("响应里没有 candidates，可能是提示词被安全策略拦截。");
    if (finishReason && !["STOP", "FINISH_REASON_UNSPECIFIED"].includes(finishReason)) {
      warnings.push(`模型非正常结束：finishReason=${finishReason}，输出可能不完整。`);
    }
  }

  if (text) {
    try {
      content = JSON.parse(text);
    } catch {
      warnings.push("模型返回的 text 不是合法 JSON（可能是被截断或夹带了说明文字）。");
    }
  } else if (!warnings.length) {
    warnings.push("响应中没有找到文本内容。");
  }

  const elapsedMs = Math.round(performance.now() - t0);
  return {
    source: api,
    model,
    mode: mock ? "mock" : "live",
    createdAt: started.toISOString(),
    elapsedMs,
    finishReason,
    warnings,
    usage,
    image: {
      name: image.fileName,
      mimeType: image.mimeType,
      bytes: image.bytes,
    },
    text,
    content,
    raw,
  };
}

/* --------------------------- mock 响应壳 --------------------------- */

function mockGenerateContent(text, model, usage) {
  return {
    candidates: [
      {
        content: { role: "model", parts: [{ text }] },
        finishReason: "STOP",
        index: 0,
        avgLogprobs: -0.0312,
      },
    ],
    usageMetadata: {
      promptTokenCount: usage.prompt_tokens,
      candidatesTokenCount: usage.candidates_tokens,
      totalTokenCount: usage.total_tokens,
      promptTokensDetails: usage.by_modality.map((m) => ({
        modality: m.modality,
        tokenCount: m.tokens,
      })),
    },
    modelVersion: model,
    responseId: "mock-" + Math.random().toString(36).slice(2, 10),
  };
}

function mockInteraction(text, model, image) {
  const created = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  return {
    id: "mock_" + Math.random().toString(36).slice(2, 12),
    object: "interaction",
    created,
    updated: created,
    model,
    status: "completed",
    steps: [
      {
        type: "user_input",
        status: "done",
        content: [
          { type: "text", text: "[mock] 请分析这张图片" },
          { type: "image", mime_type: image.mimeType, data: "<base64 omitted>" },
        ],
      },
      {
        type: "model_output",
        status: "done",
        content: [{ type: "text", text }],
      },
    ],
    usage: {
      total_input_tokens: 912,
      total_output_tokens: 361,
      total_thought_tokens: 0,
      total_tokens: 1273,
      total_cached_tokens: 0,
      input_tokens_by_modality: [
        { modality: "text", tokens: 132 },
        { modality: "image", tokens: 780 },
      ],
    },
  };
}
