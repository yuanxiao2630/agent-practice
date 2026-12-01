/**
 * 示例图片的「参考结果」。
 *
 * ⚠️ 这些 JSON 是照着 assets/samples 里图片的真实内容手写的，用于两件事：
 *   1. 没有 API Key 时，用 --mock 立刻看清输出的 JSON 结构；
 *   2. 有 Key 时，和真实模型结果做对比。
 * 它们不是模型实时生成的，所以 UI 里会显示「模拟」。
 * 真实调用时，模型输出可能与这里略有差异（对象数量、坐标、措辞都会浮动）。
 */

const classroom = {
  summary:
    "一张俯拍的浅木色书桌：正中是一台打开的银色笔记本电脑，左边放着一杯咖啡，右边依次是一盆多肉和一本蓝色封面的《多模态练习手册》，右下角还有一枚回形针。",
  scene: {
    type: "室内办公桌",
    location_guess: "书房或办公室的桌面",
    time_of_day: "白天",
    lighting: "右上角有暖色自然光，整体均匀",
  },
  objects: [
    { label: "笔记本电脑", box_2d: [479, 312, 750, 651], confidence: 0.98 },
    { label: "咖啡杯", box_2d: [483, 99, 594, 204], confidence: 0.96 },
    { label: "多肉盆栽", box_2d: [442, 661, 618, 758], confidence: 0.94 },
    { label: "蓝色书籍", box_2d: [549, 755, 701, 833], confidence: 0.93 },
    { label: "回形针", box_2d: [778, 885, 861, 923], confidence: 0.81 },
    { label: "木质书桌", box_2d: [0, 0, 1000, 1000], confidence: 0.99 },
  ],
  text: {
    detected: true,
    language: "中英混排",
    content: ["COFFEE", "多模态练习手册", "多模态"],
  },
  colors: [
    { hex: "#E8D9C5", name: "浅木色" },
    { hex: "#C3C8CF", name: "银灰色" },
    { hex: "#2F5D9E", name: "藏蓝色" },
  ],
  details: [
    "笔记本电脑屏幕朝上、机身打开，屏幕上有一块蓝色方形图标。",
    "咖啡杯是白色陶瓷杯，杯口露出深褐色咖啡液面，右侧有杯把。",
    "多肉植物由多片深绿色椭圆形叶片组成，种在浅灰色花盆里。",
    "蓝色书籍立在盆栽右侧，封面上是竖排的白色中文标题。",
    "桌面有明显的横向木纹，画面里没有人物出现。",
  ],
  possible_question: "桌面上从左到右依次摆放了哪四样主要物品？",
};

const chart = {
  summary: "一张信息图：顶部并排三个红、蓝、绿圆形，下方是对应的柱状图，用 38%、34%、28% 标注三种颜色的占比。",
  scene: {
    type: "信息图",
    location_guess: "无法判断",
    time_of_day: "无法判断",
    lighting: "均匀的平面光照，无阴影",
  },
  objects: [
    { label: "红色圆形", box_2d: [145, 110, 405, 375], confidence: 0.97 },
    { label: "蓝色圆形", box_2d: [145, 400, 405, 665], confidence: 0.97 },
    { label: "绿色圆形", box_2d: [145, 690, 405, 955], confidence: 0.97 },
    { label: "柱状图", box_2d: [520, 220, 830, 880], confidence: 0.92 },
    { label: "标题文字", box_2d: [872, 140, 938, 860], confidence: 0.9 },
  ],
  text: {
    detected: true,
    language: "中文",
    content: ["色彩占比示例", "红色 38%", "蓝色 34%", "绿色 28%"],
  },
  colors: [
    { hex: "#E15554", name: "红色" },
    { hex: "#2F6FED", name: "蓝色" },
    { hex: "#3FA34D", name: "绿色" },
  ],
  details: [
    "左侧三个圆形横向排成一列，大小基本一致。",
    "右侧柱状图有三根竖直柱子，颜色与左侧圆形一一对应。",
    "标题「色彩占比示例」位于图片顶部居中，是画面中最大的文字。",
    "背景为白色，圆形与柱子都带细的深色描边。",
    "红色柱子最高，绿色柱子最矮。",
  ],
  possible_question: "这张图里占比最高的颜色和最低的颜色分别是什么？",
};

const fallback = {
  summary: "（模拟结果）一张待分析的图片；这里展示的是真实调用时 JSON 的字段形状。",
  scene: {
    type: "无法判断",
    location_guess: "无法判断",
    time_of_day: "无法判断",
    lighting: "无法判断",
  },
  objects: [
    { label: "画面主体", box_2d: [120, 120, 880, 880], confidence: 0.8 },
  ],
  text: { detected: false, language: "无法判断", content: [] },
  colors: [
    { hex: "#EAEAEA", name: "浅灰" },
    { hex: "#4A4A4A", name: "深灰" },
  ],
  details: [
    "这是 --mock 生成的占位结果，不是模型真实输出。",
    "配置 GEMINI_API_KEY 后去掉 --mock，即可得到真实分析。",
  ],
  possible_question: "这张图片里最显眼的物体是什么？",
};

/** 按文件名匹配示例图；未知图片返回通用占位结构。 */
export const MOCK_BY_FILE = {
  "classroom-desk.png": classroom,
  "color-chart.png": chart,
};

export function mockContent(fileName) {
  return structuredClone(MOCK_BY_FILE[fileName] || fallback);
}
