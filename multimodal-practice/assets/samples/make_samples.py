"""生成两张练习用图片（真实绘制，不是下载的素材）。

运行：
  /Users/johnathanwang/.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/python/bin/python3 assets/samples/make_samples.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
W, H = 960, 720

FONT_CJK = "/System/Library/Fonts/Hiragino Sans GB.ttc"
FONT_LATIN = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    try:
        return ImageFont.truetype(FONT_CJK, size, index=1 if bold else 0)
    except OSError:
        return ImageFont.truetype(FONT_LATIN, size)


def rounded(draw, box, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(box, radius=radius, fill=fill, outline=outline, width=width)


def make_desk() -> None:
    img = Image.new("RGB", (W, H), "#E8D9C5")
    draw = ImageDraw.Draw(img)

    # 木纹：几条很淡的横向曲线
    for y in range(0, H, 26):
        shade = "#E3D2BC" if (y // 26) % 2 == 0 else "#EDDFCB"
        draw.line([(0, y), (W, y)], fill=shade, width=2)
    for i in range(14):
        y = 40 + i * 47
        draw.arc([-200, y - 18, W + 200, y + 26], 180, 360, fill="#DCC9B0", width=1)

    # 右上角自然光
    glow = Image.new("RGB", (W, H), "#000000")
    gd = ImageDraw.Draw(glow)
    gd.ellipse([W - 430, -260, W + 180, 340], fill="#FFF6E4")
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    img = Image.blend(img, ImageChops_screen(img, glow), 0.16)
    draw = ImageDraw.Draw(img)

    # 笔记本电脑（银色机身 + 深色屏幕）
    rounded(draw, (300, 345, 625, 520), 14, "#C3C8CF", outline="#9AA1AA", width=2)
    rounded(draw, (313, 357, 612, 495), 6, "#1E2430")
    draw.rectangle([313, 358, 612, 378], fill="#2A3140")
    for i, c in enumerate(["#FF5F57", "#FEBC2E", "#28C840"]):
        draw.ellipse([324 + i * 16, 363, 334 + i * 16, 373], fill=c)
    for i, (x, y, w, h) in enumerate(
        [(330, 398, 150, 10), (330, 416, 210, 8), (330, 432, 120, 8), (330, 448, 180, 8), (330, 464, 90, 8)]
    ):
        rounded(draw, (x, y, x + w, y + h), 4, "#3C4A66" if i == 0 else "#2E3A52")
    rounded(draw, (548, 402, 596, 470), 5, "#2F6FED")
    draw.ellipse([560, 414, 584, 438], outline="#FFFFFF", width=3)
    # 键盘面
    rounded(draw, (300, 520, 625, 540), 6, "#B7BDC6")
    draw.rectangle([318, 526, 607, 534], fill="#C9CED6")
    draw.ellipse([447, 526, 478, 534], fill="#AEB5BF")

    # 咖啡杯
    draw.ellipse([95, 392, 180, 428], fill="#E9E4DA")  # 杯底阴影
    rounded(draw, (100, 352, 175, 418), 10, "#FFFFFF", outline="#D8D2C8", width=2)
    draw.ellipse([105, 348, 170, 372], fill="#FFFFFF", outline="#D8D2C8", width=2)
    draw.ellipse([112, 352, 163, 368], fill="#4A2E1F")
    draw.arc([160, 366, 196, 402], 270, 90, fill="#D8D2C8", width=9)
    draw.ellipse([118, 356, 140, 364], fill="#6B4630")
    # 杯身小字
    draw.text((113, 384), "COFFEE", font=font(13), fill="#B7B0A5")

    # 多肉盆栽
    draw.ellipse([640, 415, 725, 445], fill="#D9C8B0")
    draw.polygon([(645, 380), (720, 380), (708, 432), (657, 432)], fill="#D9D4CB")
    draw.rectangle([645, 374, 720, 388], fill="#E4DFD6", outline="#C9C2B5", width=2)
    leaves = [
        ([660, 340, 705, 386], "#3F7D4A"),
        ([635, 352, 676, 388], "#4C8F57"),
        ([690, 350, 728, 388], "#36703F"),
        ([648, 322, 686, 366], "#5AA267"),
        ([680, 318, 716, 362], "#468A52"),
        ([666, 332, 700, 372], "#2F6A3A"),
    ]
    for box, color in leaves:
        draw.ellipse(box, fill=color, outline="#2C5E36", width=1)

    # 蓝色书籍
    rounded(draw, (725, 395, 800, 505), 5, "#2F5D9E", outline="#244875", width=2)
    draw.rectangle([725, 395, 735, 505], fill="#264D85")
    for i in range(6):
        draw.rectangle([729, 405 + i * 16, 731, 411 + i * 16], fill="#9DB7D8")
    chars = "多模态练习手册"
    for i, ch in enumerate(chars[:5]):
        draw.text((742, 404 + i * 18), ch, font=font(17, bold=True), fill="#FFFFFF")
    for i, ch in enumerate(chars[5:]):
        draw.text((766, 404 + i * 18), ch, font=font(17, bold=True), fill="#FFFFFF")
    draw.text((741, 478), "多模态", font=font(13), fill="#C9D8EC")

    # 一枚回形针
    draw.arc([850, 560, 886, 620], 300, 210, fill="#9AA0A8", width=4)
    draw.arc([856, 566, 880, 614], 300, 210, fill="#B4BAC2", width=3)

    img.save(HERE / "classroom-desk.png", optimize=True)


def ImageChops_screen(a, b):
    from PIL import ImageChops

    return ImageChops.screen(a, b)


def make_chart() -> None:
    img = Image.new("RGB", (W, H), "#FFFFFF")
    draw = ImageDraw.Draw(img)

    # 标题
    draw.text((330, 52), "色彩占比示例", font=font(46, bold=True), fill="#1F2328")
    draw.line([(330, 112), (630, 112)], fill="#E15554", width=4)

    circles = [
        ((110, 145, 375, 405), "#E15554"),
        ((400, 145, 665, 405), "#2F6FED"),
        ((690, 145, 955, 405), "#3FA34D"),
    ]
    for box, color in circles:
        draw.ellipse(box, fill=color, outline="#1F2328", width=3)

    # 柱状图：基线 y=600
    base = 600
    bars = [((520, 330, 600, 600), "#E15554"), ((640, 385, 720, 600), "#2F6FED"), ((760, 430, 840, 600), "#3FA34D")]
    for box, color in bars:
        draw.rectangle(box, fill=color, outline="#1F2328", width=2)
    draw.line([(490, base), (870, base)], fill="#1F2328", width=3)
    for i, (label, value) in enumerate([("红色", "38%"), ("蓝色", "34%"), ("绿色", "28%")]):
        x = 520 + i * 120
        draw.text((x + 12, base + 16), label, font=font(24), fill="#1F2328")
        draw.text((x - 2, 292), value, font=font(22, bold=True), fill="#1F2328")

    draw.text((760, 660), "练习数据 · 2026", font=font(18), fill="#6B6F76")
    img.save(HERE / "color-chart.png", optimize=True)


if __name__ == "__main__":
    make_desk()
    make_chart()
    for name in ("classroom-desk.png", "color-chart.png"):
        p = HERE / name
        print(f"{name}: {p.stat().st_size / 1024:.0f} KB")
