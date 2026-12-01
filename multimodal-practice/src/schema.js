/**
 * 让 Gemini 必须按这个 JSON Schema 输出。
 *
 * 注意：这是「Google 原生 Schema」格式（OpenAPI 子集），与标准 JSON Schema 有几处不同：
 *   - type 用大写：OBJECT / ARRAY / STRING / INTEGER / NUMBER / BOOLEAN
 *   - 不支持 additionalProperties / $ref / oneOf 等高级关键字
 *   - 字段顺序按 properties 声明顺序返回，所以这里的顺序就是最终 JSON 的顺序
 *
 * 图片里的坐标一律归一化到 0-1000（Gemini 的约定），
 * 1000 是图片宽/高，使用时要乘回真实像素尺寸。
 */

export const IMAGE_ANALYSIS_SCHEMA = {
  type: "OBJECT",
  properties: {
    summary: { type: "STRING", description: "用一到两句话概括这张图片的主体内容" },
    scene: {
      type: "OBJECT",
      properties: {
        type: { type: "STRING", description: "场景类型，如 室内办公桌 / 街景 / 产品图 / 信息图" },
        location_guess: { type: "STRING", description: "推测的拍摄地点或环境；无法判断时写“无法判断”" },
        time_of_day: { type: "STRING", description: "推测的时间，如 白天 / 夜晚 / 无法判断" },
        lighting: { type: "STRING", description: "光线描述，如 自然光、暖色灯光、逆光" },
      },
      required: ["type", "location_guess", "time_of_day", "lighting"],
    },
    objects: {
      type: "ARRAY",
      description: "画面中的主要物体，按显著程度排序，最多 8 个",
      items: {
        type: "OBJECT",
        properties: {
          label: { type: "STRING", description: "物体名称（中文）" },
          box_2d: {
            type: "ARRAY",
            description: "物体外接矩形 [ymin, xmin, ymax, xmax]，归一化到 0-1000",
            items: { type: "INTEGER" },
          },
          confidence: { type: "NUMBER", description: "识别置信度，0 到 1" },
        },
        required: ["label", "box_2d", "confidence"],
      },
    },
    text: {
      type: "OBJECT",
      properties: {
        detected: { type: "BOOLEAN", description: "图片中是否有可读文字" },
        language: { type: "STRING", description: "文字语言，如 中文 / 英文 / 中英混排" },
        content: { type: "ARRAY", description: "逐条提取出的文字，保持原文", items: { type: "STRING" } },
      },
      required: ["detected", "language", "content"],
    },
    colors: {
      type: "ARRAY",
      description: "画面主色，按占比从高到低，最多 3 个",
      items: {
        type: "OBJECT",
        properties: {
          hex: { type: "STRING", description: "十六进制颜色，如 #2F6FED" },
          name: { type: "STRING", description: "颜色名称" },
        },
        required: ["hex", "name"],
      },
    },
    details: {
      type: "ARRAY",
      description: "3 到 6 条可验证的细节观察，不要臆测",
      items: { type: "STRING" },
    },
    possible_question: {
      type: "STRING",
      description: "基于这张图片，一道可以考察图片理解能力的简短问题",
    },
  },
  required: ["summary", "scene", "objects", "text", "colors", "details", "possible_question"],
};

/** 默认提示词：把「看图 + 结构化输出」的要求说清楚，Schema 负责约束格式。 */
export const DEFAULT_PROMPT = `请仔细理解这张图片，并按给定的 JSON Schema 输出分析结果。

要求：
1. 只输出 JSON，不要 Markdown 代码块，不要额外解释。
2. objects 里只列画面中真实存在的显著物体，最多 8 个；box_2d 用 [ymin, xmin, ymax, xmax]，归一化到 0-1000。
3. text 字段只抄写图片中真实可见的文字，看不清就不要编造。
4. details 写能直接从图里看出来的细节，避免猜测。
5. 所有描述使用简体中文。`;
