#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, basename, dirname } from "node:path";
import { config, ROOT } from "./config.js";
import { analyzeImage } from "./gemini.js";
import { DEFAULT_PROMPT } from "./schema.js";

const HELP = `用法：node src/cli.js <图片> [更多图片...] [选项]

选项：
  --prompt "问题"     自定义提示词（默认使用 src/schema.js 里的 DEFAULT_PROMPT）
  --model <名字>      模型，默认 ${config.model}
  --api <方式>        generateContent（默认）| interactions
  --mock              不调用 API，直接输出示例 JSON（用于先看结构）
  --out <文件>        只处理一张图时，把完整结果写到指定路径
  --save              把完整结果写到 outputs/ 目录（自动编号）
  --name <名字>       配合 --save 指定文件名，如 example-content
  --pretty            不打印完整结果，只在最后打印模型输出的 content JSON
  -h, --help          显示帮助

示例：
  node src/cli.js assets/samples/classroom-desk.png --mock
  node src/cli.js assets/samples/classroom-desk.png --save
  node src/cli.js assets/samples/color-chart.png --api interactions --prompt "这张图说明了什么？"
`;

function parseArgs(argv) {
  const opts = { images: [], mock: false, save: false, pretty: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-h" || arg === "--help") opts.help = true;
    else if (arg === "--mock") opts.mock = true;
    else if (arg === "--save") opts.save = true;
    else if (arg === "--name") opts.name = argv[++i];
    else if (arg === "--pretty") opts.pretty = true;
    else if (arg === "--prompt") opts.prompt = argv[++i];
    else if (arg === "--model") opts.model = argv[++i];
    else if (arg === "--api") opts.api = argv[++i];
    else if (arg === "--out") opts.out = argv[++i];
    else if (arg.startsWith("-")) throw new Error(`未知选项：${arg}`);
    else opts.images.push(arg);
  }
  return opts;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) return console.log(HELP);
  if (!opts.images.length) {
    console.log(HELP);
    process.exitCode = 1;
    return;
  }
  if (opts.api && !["generateContent", "interactions"].includes(opts.api)) {
    throw new Error(`--api 只能是 generateContent 或 interactions，收到：${opts.api}`);
  }

  const results = [];
  for (const imagePath of opts.images) {
    const abs = resolve(imagePath);
    if (!existsSync(abs)) throw new Error(`找不到图片：${abs}`);

    console.error(`\n▶ ${basename(abs)}  model=${opts.model || config.model}  api=${opts.api || config.api}${opts.mock ? "  (mock)" : ""}`);
    const result = await analyzeImage({
      imagePath: abs,
      prompt: opts.prompt || DEFAULT_PROMPT,
      model: opts.model || config.model,
      api: opts.api || config.api,
      mock: opts.mock,
    });
    results.push({ imagePath, abs, result });
    printSummary(result);
  }

  if (opts.pretty) {
    for (const { result } of results) {
      console.log(JSON.stringify(result.content, null, 2));
    }
  }

  if (opts.out && results.length === 1) {
    const outPath = resolve(opts.out);
    await mkdir(dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(results[0].result, null, 2) + "\n");
    console.error(`\n已写入 ${outPath}`);
  } else if (opts.save) {
    const dir = join(ROOT, "outputs");
    await mkdir(dir, { recursive: true });
    for (const { result } of results) {
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const name = opts.name
        ? `${opts.name}.json`
        : `${stamp}-${result.mode}-${basename(result.image.name).replace(/\.[^.]+$/, "")}.json`;
      const outPath = join(dir, name);
      await writeFile(outPath, JSON.stringify(result, null, 2) + "\n");
      console.error(`已写入 ${outPath}`);
    }
  }

  if (!opts.pretty) {
    console.log("\n===== 完整结果 JSON（可直接用 jq 或编辑器折叠查看）=====\n");
    console.log(JSON.stringify(results.length === 1 ? results[0].result : results.map((r) => r.result), null, 2));
  }
}

function printSummary(result) {
  const { content, usage, warnings } = result;
  if (warnings.length) {
    for (const w of warnings) console.error(`⚠️  ${w}`);
  }
  if (!content) return;
  console.error(`✅ ${content.summary}`);
  console.error(
    `   物体 ${content.objects?.length ?? 0} 个 · 文字 ${content.text?.content?.length ?? 0} 行 · ` +
      `tokens ${usage?.total_tokens ?? "?"}（图片 ${usage?.by_modality?.find((m) => /image/i.test(m.modality))?.tokens ?? "?"}） · ${result.elapsedMs}ms`,
  );
}

main().catch((err) => {
  console.error(`\n❌ ${err.message}`);
  if (err.details) console.error(JSON.stringify(err.details, null, 2));
  process.exitCode = 1;
});
