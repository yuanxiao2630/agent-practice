/**
 * 不依赖测试框架的自检：node scripts/check.mjs
 * 覆盖：Schema 转换、mock 输出、两种 API 的响应解析、错误处理。
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { ROOT, config } from "../src/config.js";
import { analyzeImage, toGeminiSchema, readImageFile } from "../src/gemini.js";
import { IMAGE_ANALYSIS_SCHEMA } from "../src/schema.js";

const ORIGINAL_KEY = config.apiKey;
let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}\n  ${err.message}`);
    process.exitCode = 1;
  }
}

const sample = join(ROOT, "assets", "samples", "classroom-desk.png");

await test("Schema 转成 Gemini 原生格式（大写 type、去掉 additionalProperties）", () => {
  const s = toGeminiSchema(IMAGE_ANALYSIS_SCHEMA);
  assert.equal(s.type, "OBJECT");
  assert.equal(s.properties.objects.type, "ARRAY");
  assert.equal(s.properties.objects.items.properties.box_2d.items.type, "INTEGER");
  assert.equal(s.additionalProperties, undefined);
  assert.ok(s.required.includes("summary"));
});

await test("读图：返回 base64 与 MIME", async () => {
  const img = await readImageFile(sample);
  assert.equal(img.mimeType, "image/png");
  assert.ok(img.data.length > 1000);
  assert.ok(!img.data.startsWith("data:"));
});

await test("mock + generateContent：content 与 raw 对得上", async () => {
  const r = await analyzeImage({ imagePath: sample, mock: true, api: "generateContent" });
  assert.equal(r.mode, "mock");
  assert.equal(r.source, "generateContent");
  assert.equal(r.content.summary, r.content.summary.trim());
  assert.ok(r.content.objects.length >= 4);
  assert.equal(r.raw.candidates[0].finishReason, "STOP");
  assert.deepEqual(JSON.parse(r.raw.candidates[0].content.parts[0].text), r.content);
  assert.equal(r.usage.total_tokens, 1273);
});

await test("mock + interactions：文本在 steps[].content[] 里", async () => {
  const r = await analyzeImage({ imagePath: sample, mock: true, api: "interactions" });
  assert.equal(r.source, "interactions");
  assert.equal(r.raw.status, "completed");
  const step = r.raw.steps.find((s) => s.type === "model_output");
  assert.deepEqual(JSON.parse(step.content[0].text), r.content);
  assert.equal(r.usage.total_tokens, 1273);
});

await test("无 Key 且非 mock：给出可读的错误提示", async () => {
  await assert.rejects(
    () => analyzeImage({ imagePath: sample, mock: false }),
    /GEMINI_API_KEY/,
  );
});

await test("真正发出去的 generateContent 请求体包含 responseSchema", async () => {
  const realFetch = globalThis.fetch;
  let captured;
  globalThis.fetch = async (url, init) => {
    captured = { url, body: JSON.parse(init.body) };
    return new Response(
      JSON.stringify({
        candidates: [{ content: { role: "model", parts: [{ text: "{\"ok\":true}" }] }, finishReason: "STOP" }],
        usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };
  config.apiKey = "test-key";
  try {
    const r = await analyzeImage({ imagePath: sample, mock: false, api: "generateContent" });
    assert.match(captured.url, /:generateContent$/);
    assert.equal(captured.body.generationConfig.responseMimeType, "application/json");
    assert.equal(captured.body.generationConfig.responseSchema.type, "OBJECT");
    assert.ok(captured.body.contents[0].parts[1].inlineData.data.length > 1000);
    assert.deepEqual(r.content, { ok: true });
  } finally {
    globalThis.fetch = realFetch;
    config.apiKey = ORIGINAL_KEY;
  }
});

await test("interactions 的错误体是数组时会取到里面的 error", async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(JSON.stringify([{ error: { code: 400, message: "API key not valid.", status: "INVALID_ARGUMENT" } }]), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  config.apiKey = "bad-key";
  try {
    await assert.rejects(
      () => analyzeImage({ imagePath: sample, mock: false, api: "interactions" }),
      /API key not valid/,
    );
  } finally {
    globalThis.fetch = realFetch;
    config.apiKey = ORIGINAL_KEY;
  }
});

console.log(`\n${passed} 项通过${process.exitCode ? "（有失败）" : ""}`);
