const $ = (id) => document.getElementById(id);

const state = {
  file: null,
  sample: null,
  result: null,
  tab: "content",
  config: null,
};

const SAMPLE_LABELS = {
  "classroom-desk.png": "书桌场景",
  "color-chart.png": "信息图",
};

/* ----------------------------- 初始化 ----------------------------- */

async function boot() {
  try {
    state.config = await (await fetch("/api/config")).json();
  } catch {
    state.config = { hasKey: false, model: "gemini-4-hydrogen", api: "generateContent" };
  }
  $("model").value = state.config.model;
  $("api").value = state.config.api;
  $("prompt").value = state.config.defaultPrompt || "";
  $("mock").checked = !state.config.hasKey;

  const keyState = $("keyState");
  if (state.config.hasKey) {
    keyState.textContent = "API Key 已配置 · 可直接调用真实模型";
    keyState.classList.add("ok");
  } else {
    keyState.textContent = "未配置 API Key · 先用「模拟输出」看结构";
    keyState.classList.add("bad");
  }

  try {
    const samples = await (await fetch("/api/samples")).json();
    const box = $("samples");
    for (const name of samples) {
      const btn = document.createElement("button");
      btn.className = "sample";
      btn.type = "button";
      btn.title = name;
      btn.innerHTML = `<img src="/samples/${name}" alt="${SAMPLE_LABELS[name] || name}" />`;
      btn.addEventListener("click", () => selectSample(name, btn));
      box.appendChild(btn);
    }
    if (samples[0]) selectSample(samples[0], box.firstElementChild);
  } catch {
    /* 没有示例图也不影响上传 */
  }
}

/* --------------------------- 图片选择 --------------------------- */

function selectSample(name, btn) {
  state.sample = name;
  state.file = null;
  document.querySelectorAll(".sample").forEach((el) => el.classList.remove("active"));
  btn?.classList.add("active");
  const img = $("preview");
  img.src = `/samples/${name}`;
  img.hidden = false;
  $("dropEmpty").hidden = true;
}

function selectFile(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    setStatus("请选择图片文件", "error");
    return;
  }
  if (file.size > 20 * 1024 * 1024) {
    setStatus("图片超过 20MB，请压缩后再试", "error");
    return;
  }
  state.file = file;
  state.sample = null;
  document.querySelectorAll(".sample").forEach((el) => el.classList.remove("active"));
  const img = $("preview");
  if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
  const url = URL.createObjectURL(file);
  img.dataset.url = url;
  img.src = url;
  img.hidden = false;
  $("dropEmpty").hidden = true;
  setStatus(`${file.name} · ${(file.size / 1024).toFixed(0)} KB`);
}

function wireDropzone() {
  const zone = $("dropzone");
  zone.addEventListener("click", () => $("fileInput").click());
  zone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      $("fileInput").click();
    }
  });
  $("fileInput").addEventListener("change", (e) => selectFile(e.target.files[0]));

  for (const type of ["dragenter", "dragover"]) {
    zone.addEventListener(type, (e) => {
      e.preventDefault();
      zone.classList.add("dragging");
    });
  }
  for (const type of ["dragleave", "drop"]) {
    zone.addEventListener(type, (e) => {
      e.preventDefault();
      zone.classList.remove("dragging");
    });
  }
  zone.addEventListener("drop", (e) => selectFile(e.dataTransfer.files[0]));
}

/* ----------------------------- 调用 ----------------------------- */

async function run() {
  if (!state.file && !state.sample) {
    setStatus("请先选择一张图片", "error");
    return;
  }
  const mock = $("mock").checked;
  if (!mock && !state.config?.hasKey) {
    setStatus("未配置 API Key，可勾选「模拟输出」先看结构", "error");
    return;
  }

  const btn = $("run");
  btn.disabled = true;
  setStatus(mock ? "生成模拟结果…" : "正在请求 Gemini…", "working");

  const form = new FormData();
  if (state.file) form.append("image", state.file, state.file.name);
  else form.append("sample", state.sample);
  form.append("prompt", $("prompt").value);
  form.append("model", $("model").value.trim());
  form.append("api", $("api").value);
  if (mock) form.append("mock", "1");

  try {
    const res = await fetch("/api/analyze", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
    state.result = data;
    state.tab = "content";
    renderResult();
    setStatus(`完成 · ${data.savedAs ? "已保存 " + data.savedAs : ""}`);
  } catch (err) {
    setStatus(err.message, "error");
  } finally {
    btn.disabled = false;
  }
}

/* ----------------------------- 渲染 ----------------------------- */

function renderResult() {
  const r = state.result;
  if (!r) return;

  const meta = $("meta");
  meta.innerHTML = "";
  const chips = [
    ["chip " + (r.mode === "mock" ? "mock" : "live"), r.mode === "mock" ? "模拟输出" : "真实调用"],
    ["chip", `模型 ${r.model}`],
    ["chip", r.source === "interactions" ? "interactions" : "generateContent"],
    ["chip", `${r.elapsedMs} ms`],
  ];
  if (r.usage?.total_tokens != null) chips.push(["chip", `tokens ${r.usage.total_tokens}`]);
  const imageTokens = r.usage?.by_modality?.find((m) => /image/i.test(m.modality))?.tokens;
  if (imageTokens != null) chips.push(["chip", `图片 ${imageTokens} tokens`]);
  if (r.content?.objects) chips.push(["chip", `物体 ${r.content.objects.length} 个`]);
  for (const [cls, text] of chips) {
    const span = document.createElement("span");
    span.className = cls;
    span.textContent = text;
    meta.appendChild(span);
  }

  if (r.warnings?.length) {
    const ul = document.createElement("ul");
    ul.className = "warnings";
    for (const w of r.warnings) {
      const li = document.createElement("li");
      li.textContent = w;
      ul.appendChild(li);
    }
    meta.appendChild(ul);
  }

  $("tabs").hidden = false;
  $("code").hidden = false;
  $("copy").disabled = false;

  const download = $("download");
  download.hidden = false;
  if (download.dataset.url) URL.revokeObjectURL(download.dataset.url);
  const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
  download.dataset.url = url;
  download.href = url;
  download.download = (r.savedAs || "gemini-image-result.json").replace(/^.*?-/, "");

  renderTab();
}

function renderTab() {
  const r = state.result;
  const code = $("code");
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.dataset.tab === state.tab));

  if (state.tab === "content") {
    code.innerHTML = highlight(r.content ?? { note: "没有解析出 JSON，看 text / raw 标签" });
  } else if (state.tab === "text") {
    const div = document.createElement("div");
    div.className = "code-plain";
    div.textContent = r.text || "(空)";
    code.replaceChildren(div);
  } else {
    code.innerHTML = highlight(r.raw ?? {});
  }
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

/** 一个够用的小型 JSON 高亮：key 蓝、字符串绿、数字橙、布尔紫。 */
function highlight(value) {
  const json = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  const re = /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/g;
  let out = "";
  let last = 0;
  let match;
  while ((match = re.exec(json))) {
    out += escapeHtml(json.slice(last, match.index));
    const [full, str, colon, bool] = match;
    if (str) {
      out += `<span class="${colon ? "k" : "s"}">${escapeHtml(str)}</span>`;
      if (colon) out += colon;
    } else if (bool) {
      out += `<span class="b">${bool}</span>`;
    } else {
      out += `<span class="n">${full}</span>`;
    }
    last = match.index + full.length;
  }
  return out + escapeHtml(json.slice(last));
}

function setStatus(text, kind = "") {
  const el = $("status");
  el.textContent = text;
  el.className = "status" + (kind ? " " + kind : "");
}

/* ----------------------------- 事件 ----------------------------- */

$("run").addEventListener("click", run);
document.querySelectorAll(".tab").forEach((tab) =>
  tab.addEventListener("click", () => {
    state.tab = tab.dataset.tab;
    renderTab();
  }),
);
$("copy").addEventListener("click", async () => {
  if (!state.result) return;
  const text = state.result.text || JSON.stringify(state.result.content, null, 2);
  await navigator.clipboard.writeText(text).catch(() => {});
  const btn = $("copy");
  const old = btn.textContent;
  btn.textContent = "已复制 ✓";
  setTimeout(() => (btn.textContent = old), 1200);
});

wireDropzone();
boot();
