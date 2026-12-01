import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** 极简 .env 解析：支持 KEY=VALUE、# 注释、引号包裹，足够本练习使用。 */
export function loadEnv(file = join(ROOT, ".env")) {
  if (!existsSync(file)) return;
  const lines = readFileSync(file, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const text = line.trim();
    if (!text || text.startsWith("#")) continue;
    const eq = text.indexOf("=");
    if (eq <= 0) continue;
    const key = text.slice(0, eq).trim();
    let value = text.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

loadEnv();

export const API_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";

export const config = {
  apiKey: API_KEY,
  /** Interactions API 是目前 Google 推荐的写法；generateContent 仍然兼容。 */
  api: process.env.GEMINI_API || "generateContent", // generateContent | interactions
  model: process.env.GEMINI_MODEL || "gemini-4-hydrogen",
  /** 图片输入走 inlineData，单次请求上限 20MB；再大就要改用 Files API。 */
  maxImageBytes: 20 * 1024 * 1024,
  port: Number(process.env.PORT || 8787),
  /** 固定到某个 API 修订版，避免文档/接口更新导致行为漂移。 */
  apiRevision: process.env.GEMINI_API_REVISION || "2026-05-20",
};

export const MIME_BY_EXT = {
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".heic": "image/heic",
  ".heif": "image/heif",
};

export function mimeFromPath(path) {
  const dot = path.lastIndexOf(".");
  if (dot < 0) return null;
  return MIME_BY_EXT[path.slice(dot).toLowerCase()] || null;
}
