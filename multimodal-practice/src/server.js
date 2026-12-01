#!/usr/bin/env node
import { createServer } from "node:http";
import { readFile, writeFile, mkdir, stat, readdir, unlink } from "node:fs/promises";
import { extname, join, normalize, resolve, basename } from "node:path";
import { config, ROOT } from "./config.js";
import { analyzeImage } from "./gemini.js";
import { DEFAULT_PROMPT } from "./schema.js";

const PUBLIC_DIR = join(ROOT, "public");
const SAMPLES_DIR = join(ROOT, "assets", "samples");
const OUTPUTS_DIR = join(ROOT, "outputs");
const MAX_BODY = 25 * 1024 * 1024;

const STATIC_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function json(res, status, data) {
  const body = JSON.stringify(data, null, 2);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(body);
}

function safeJoin(base, relative) {
  const target = normalize(join(base, relative));
  return target.startsWith(base + "/") || target === base ? target : null;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("图片或表单太大（上限 25MB）");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function fileFromForm(form, name) {
  const value = form.get(name);
  if (value && typeof value === "object" && "arrayBuffer" in value) return value;
  return null;
}

async function handleAnalyze(req, res) {
  const type = req.headers["content-type"] || "";
  if (!type.includes("multipart/form-data")) {
    return json(res, 415, { error: "请用 multipart/form-data 上传，字段名 image" });
  }

  const body = await readBody(req);
  const form = await new Response(body, { headers: { "content-type": type } }).formData();

  const upload = fileFromForm(form, "image");
  const sample = String(form.get("sample") || "").trim();
  const prompt = String(form.get("prompt") || "").trim() || DEFAULT_PROMPT;
  const model = String(form.get("model") || "").trim() || config.model;
  const api = String(form.get("api") || config.api).trim();
  const mock = form.get("mock") === "1";
  if (!["generateContent", "interactions"].includes(api)) {
    return json(res, 400, { error: `api 只能是 generateContent 或 interactions，收到：${api}` });
  }
  if (!mock && !config.apiKey) {
    return json(res, 400, { error: "未配置 GEMINI_API_KEY，可勾选「模拟输出」先看结构" });
  }

  let imagePath;
  let tempPath = null;
  let displayName = null;
  if (upload && upload.size > 0) {
    if (upload.size > config.maxImageBytes) {
      return json(res, 413, { error: "图片超过 20MB，请压缩后再试" });
    }
    const ext = extname(upload.name || "").toLowerCase() || ".jpg";
    if (![".jpg", ".jpeg", ".png", ".webp", ".gif", ".heic", ".heif"].includes(ext)) {
      return json(res, 415, { error: `不支持的图片类型：${ext}` });
    }
    await mkdir(OUTPUTS_DIR, { recursive: true });
    tempPath = join(OUTPUTS_DIR, `.upload-${Date.now()}${ext}`);
    await writeFile(tempPath, Buffer.from(await upload.arrayBuffer()));
    imagePath = tempPath;
    displayName = basename(upload.name || `upload${ext}`).replace(/[^\w.\-\u4e00-\u9fa5]/g, "_");
  } else if (sample) {
    if (!/^[a-z0-9._-]+$/i.test(sample)) return json(res, 400, { error: "非法的示例图名称" });
    imagePath = join(SAMPLES_DIR, sample);
  } else {
    return json(res, 400, { error: "请上传图片，或选择一个示例图片" });
  }

  try {
    const result = await analyzeImage({ imagePath, prompt, model, api, mock });
    if (displayName) result.image.name = displayName;

    // 每次分析留一份完整结果，方便事后对照 JSON 结构
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const savedAs = `${stamp}-${result.mode}-${basename(result.image.name).replace(/\.[^.]+$/, "")}.json`;
    await writeFile(join(OUTPUTS_DIR, savedAs), JSON.stringify(result, null, 2) + "\n");

    json(res, 200, { ...result, savedAs });
  } finally {
    if (tempPath) await unlink(tempPath).catch(() => {});
  }
}

async function handleSamples(res) {
  try {
    const names = (await readdir(SAMPLES_DIR)).filter((n) => /\.(png|jpe?g|webp)$/i.test(n)).sort();
    json(res, 200, names);
  } catch {
    json(res, 200, []);
  }
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === "/" ? "/index.html" : pathname;
  const target = safeJoin(PUBLIC_DIR, rel);
  if (!target) return json(res, 403, { error: "forbidden" });
  try {
    const info = await stat(target);
    if (!info.isFile()) throw new Error("not a file");
    const body = await readFile(target);
    res.writeHead(200, {
      "Content-Type": STATIC_TYPES[extname(target).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(body);
  } catch {
    json(res, 404, { error: "not found" });
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (req.method === "GET" && pathname === "/api/config") {
      return json(res, 200, {
        hasKey: Boolean(config.apiKey),
        model: config.model,
        api: config.api,
        defaultPrompt: DEFAULT_PROMPT,
        maxImageBytes: config.maxImageBytes,
      });
    }
    if (req.method === "GET" && pathname === "/api/samples") return handleSamples(res);
    if (req.method === "GET" && pathname.startsWith("/samples/")) {
      const name = pathname.slice("/samples/".length);
      if (!/^[a-z0-9._-]+$/i.test(name)) return json(res, 400, { error: "bad name" });
      try {
        const body = await readFile(join(SAMPLES_DIR, name));
        res.writeHead(200, {
          "Content-Type": STATIC_TYPES[extname(name).toLowerCase()] || "application/octet-stream",
          "Cache-Control": "no-store",
        });
        return res.end(body);
      } catch {
        return json(res, 404, { error: "not found" });
      }
    }
    if (req.method === "POST" && pathname === "/api/analyze") return await handleAnalyze(req, res);
    if (req.method === "GET" && pathname === "/api/health") return json(res, 200, { ok: true });
    if (req.method === "GET") return serveStatic(req, res, pathname);
    json(res, 405, { error: "method not allowed" });
  } catch (err) {
    const status = err.upstreamStatus ? 502 : err.statusCode || 500;
    json(res, status, {
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
  }
});

server.listen(config.port, "127.0.0.1", () => {
  const url = `http://127.0.0.1:${config.port}`;
  console.log(`\n  多模态图片理解练习 → ${url}\n`);
  console.log(`  API Key: ${config.apiKey ? "已配置" : "未配置（可先用“模拟输出”模式）"}`);
  console.log(`  默认模型: ${config.model}    API: ${config.api}\n`);
});

export { server };
