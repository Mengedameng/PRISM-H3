from pathlib import Path

from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "output" / "marketing" / "xianyu" / "prism-h3-novice-v1"
W, H = 1080, 1440

FONT_BOLD = r"C:\Windows\Fonts\simhei.ttf"
FONT_REGULAR = r"C:\Windows\Fonts\NotoSansSC-VF.ttf"
FONT_LATIN_BOLD = r"C:\Windows\Fonts\seguisb.ttf"

WHITE = (248, 246, 241)
MUTED = (177, 186, 202)
ORANGE = (255, 111, 64)
BG = (8, 12, 20)
PANEL = (17, 23, 34)
LINE = (57, 69, 87)


def font(size: int, bold: bool = False):
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REGULAR, size=size)


def cover(im: Image.Image, size=(W, H), anchor=(0.5, 0.5)) -> Image.Image:
    im = im.convert("RGB")
    scale = max(size[0] / im.width, size[1] / im.height)
    nw, nh = round(im.width * scale), round(im.height * scale)
    im = im.resize((nw, nh), Image.Resampling.LANCZOS)
    left = round((nw - size[0]) * anchor[0])
    top = round((nh - size[1]) * anchor[1])
    return im.crop((left, top, left + size[0], top + size[1]))


def fit(im: Image.Image, size) -> Image.Image:
    im = im.convert("RGB")
    scale = min(size[0] / im.width, size[1] / im.height)
    return im.resize((round(im.width * scale), round(im.height * scale)), Image.Resampling.LANCZOS)


def rounded_image(im: Image.Image, size, radius=30, anchor=(0.5, 0.5)) -> Image.Image:
    im = cover(im, size, anchor)
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, size[0], size[1]), radius=radius, fill=255)
    out = Image.new("RGBA", size)
    out.paste(im.convert("RGBA"), (0, 0), mask)
    return out


def gradient_overlay(im: Image.Image, top=220, bottom=20, left=0, right=0):
    overlay = Image.new("RGBA", im.size)
    px = overlay.load()
    for y in range(H):
        vy = top + (bottom - top) * y / (H - 1)
        for x in range(W):
            hx = left + (right - left) * x / (W - 1)
            a = max(0, min(255, int(vy + hx)))
            px[x, y] = (4, 8, 15, a)
    return Image.alpha_composite(im.convert("RGBA"), overlay)


def logo(draw: ImageDraw.ImageDraw, x=64, y=54):
    icon_path = ROOT / "public" / "brand-icon.png"
    if icon_path.exists():
        icon = Image.open(icon_path).convert("RGBA").resize((56, 56), Image.Resampling.LANCZOS)
        draw._image.alpha_composite(icon, (x, y))
    draw.text((x + 74, y + 8), "PRISM H3", font=font(31, True), fill=WHITE)
    draw.text((x + 250, y + 15), "控制台", font=font(18, True), fill=ORANGE)


def pill(draw, xy, text, fill=(20, 27, 39, 225), outline=(83, 96, 117), color=WHITE, size=22):
    f = font(size, True)
    box = draw.textbbox((0, 0), text, font=f)
    tw = box[2] - box[0]
    x, y = xy
    draw.rounded_rectangle((x, y, x + tw + 38, y + 48), radius=24, fill=fill, outline=outline, width=1)
    draw.text((x + 19, y + 9), text, font=f, fill=color)
    return x + tw + 52


def save(im, name):
    path = OUT / name
    im.convert("RGB").save(path, quality=96)
    return path


def card_01():
    ai_typography = OUT / "source-01-ai-typography.png"
    if ai_typography.exists():
        return save(Image.open(ai_typography), "01-不懂ComfyUI也能做AI视频.png")
    im = cover(Image.open(OUT / "source-01-cinematic-hero.png"), anchor=(0.5, 0.46)).convert("RGBA")
    im = gradient_overlay(im, top=215, bottom=35, left=70, right=-20)
    draw = ImageDraw.Draw(im)
    logo(draw)
    draw.rounded_rectangle((680, 50, 1016, 122), radius=36, fill=(42, 24, 22, 232), outline=ORANGE, width=2)
    draw.ellipse((710, 77, 726, 93), fill=ORANGE)
    draw.text((744, 67), "MiniMax H3", font=ImageFont.truetype(FONT_LATIN_BOLD, 30), fill=WHITE)
    draw.text((917, 68), "引擎", font=font(25, True), fill=ORANGE)
    draw.text((64, 184), "不懂 ComfyUI", font=font(76, True), fill=WHITE)
    draw.text((64, 282), "也能做 AI 视频", font=font(76, True), fill=WHITE)
    draw.rounded_rectangle((66, 391, 386, 449), radius=29, fill=(255, 102, 51, 235))
    draw.text((92, 402), "一键安装 · 打开就能用", font=font(25, True), fill=(255, 255, 255))
    draw.text((68, 476), "把复杂配置留给软件，把创意留给你", font=font(25), fill=(214, 221, 232))
    x = 64
    for t in ("漫剧", "短视频", "IP角色", "电影感镜头"):
        x = pill(draw, (x, 1320), t, size=20)
    return save(im, "01-不懂ComfyUI也能做AI视频.png")


def card_02():
    im = cover(Image.open(OUT / "source-02-use-cases-grid.png"), anchor=(0.5, 0.5)).convert("RGBA")
    top = Image.new("RGBA", (W, 270), (6, 10, 17, 236))
    top = top.filter(ImageFilter.GaussianBlur(0.2))
    im.alpha_composite(top, (0, 0))
    bottom = Image.new("RGBA", (W, 112), (6, 10, 17, 218))
    im.alpha_composite(bottom, (0, H - 112))
    draw = ImageDraw.Draw(im)
    logo(draw, 60, 42)
    draw.text((60, 130), "一套工具，多种内容都能做", font=font(52, True), fill=WHITE)
    draw.text((62, 204), "真人漫剧、古风角色、原创 IP、商品广告", font=font(25), fill=MUTED)
    draw.text((62, 1360), "内容方向示意", font=font(19), fill=(188, 196, 208))
    draw.text((852, 1348), "从想法到画面", font=font(22, True), fill=ORANGE)
    return save(im, "02-一套工具多种内容都能做.png")


def base_card():
    im = Image.new("RGBA", (W, H), BG + (255,))
    glow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gd.ellipse((-320, -400, 620, 520), fill=(47, 82, 160, 72))
    gd.ellipse((710, -120, 1280, 460), fill=(255, 91, 45, 48))
    glow = glow.filter(ImageFilter.GaussianBlur(115))
    return Image.alpha_composite(im, glow)


def card_03():
    im = base_card()
    draw = ImageDraw.Draw(im)
    logo(draw)
    draw.text((64, 157), "不用搭节点", font=font(65, True), fill=WHITE)
    draw.text((64, 238), "不用研究工作流", font=font(65, True), fill=WHITE)
    draw.text((66, 329), "像使用普通软件一样，完成常用 AI 视频操作", font=font(25), fill=MUTED)

    ui = Image.open(ROOT / "docs" / "manual" / "screenshots" / "01-console-home.png")
    ui = ui.crop((0, 0, ui.width, min(ui.height, 890)))
    panel = rounded_image(ui, (952, 570), radius=30, anchor=(0.5, 0.05))
    shadow = Image.new("RGBA", (980, 598), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((14, 14, 966, 584), radius=34, fill=(0, 0, 0, 145))
    shadow = shadow.filter(ImageFilter.GaussianBlur(18))
    im.alpha_composite(shadow, (50, 389))
    im.alpha_composite(panel, (64, 403))
    draw.rounded_rectangle((64, 403, 1016, 973), radius=30, outline=(106, 67, 55), width=3)

    steps = [
        ("01", "选择方式", "文字或图片"),
        ("02", "放入创意", "输入内容"),
        ("03", "开始生成", "等待成片"),
    ]
    x0, gap, cw = 64, 18, 305
    for i, (num, title, sub) in enumerate(steps):
        x = x0 + i * (cw + gap)
        draw.rounded_rectangle((x, 1025, x + cw, 1282), radius=28, fill=PANEL, outline=LINE, width=2)
        draw.ellipse((x + 24, 1050, x + 88, 1114), fill=ORANGE)
        draw.text((x + 42, 1064), num, font=font(21, True), fill=(8, 10, 14))
        draw.text((x + 24, 1141), title, font=font(31, True), fill=WHITE)
        draw.text((x + 24, 1195), sub, font=font(23), fill=MUTED)
    draw.text((64, 1351), "三个动作，就能开始创作", font=font(27, True), fill=ORANGE)
    return save(im, "03-不用搭节点不用研究工作流.png")


def card_04():
    im = base_card()
    ui = Image.open(OUT / "source-04-blockbuster-shot.png")
    panel = rounded_image(ui, (952, 520), radius=30, anchor=(0.5, 0.5))
    im.alpha_composite(panel, (64, 337))
    draw = ImageDraw.Draw(im)
    logo(draw)
    draw.text((64, 157), "专业能力已经配好", font=font(62, True), fill=WHITE)
    draw.text((66, 238), "AI小白也能一键生成大片", font=font(35), fill=MUTED)
    draw.rounded_rectangle((64, 337, 1016, 857), radius=30, outline=(103, 67, 55), width=3)
    # Player overlay: central play button plus a familiar bottom control strip.
    player_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    pd = ImageDraw.Draw(player_layer)
    for i in range(108):
        alpha = int(172 * (i / 107) ** 1.7)
        pd.rectangle((67, 747 + i, 1013, 747 + i), fill=(0, 0, 0, alpha))
    pd.ellipse((486, 520, 594, 628), fill=(0, 0, 0, 142), outline=(255, 255, 255, 210), width=2)
    pd.polygon([(526, 548), (526, 600), (570, 574)], fill=(255, 255, 255, 242))
    pd.text((92, 805), "0:02", font=font(18, True), fill=(255, 255, 255, 235))
    pd.text((947, 805), "0:05", font=font(18, True), fill=(255, 255, 255, 235))
    pd.rounded_rectangle((150, 816, 929, 822), radius=3, fill=(255, 255, 255, 82))
    pd.rounded_rectangle((150, 816, 456, 822), radius=3, fill=ORANGE)
    pd.ellipse((448, 808, 464, 830), fill=ORANGE, outline=(255, 255, 255, 230), width=2)
    im.alpha_composite(player_layer)
    draw = ImageDraw.Draw(im)

    items = [
        ("完全免费", "本地生成，无额外费用"),
        ("角色参考", "使用图片、视频和声音素材"),
        ("生成历史", "随时查看和复用任务"),
        ("高清输出", "支持1080P / 2K / 4K"),
    ]
    for i, (title, sub) in enumerate(items):
        col, row = i % 2, i // 2
        x, y = 64 + col * 485, 920 + row * 145
        draw.rounded_rectangle((x, y, x + 467, y + 125), radius=24, fill=PANEL, outline=LINE, width=2)
        draw.ellipse((x + 22, y + 24, x + 42, y + 44), fill=ORANGE)
        draw.text((x + 57, y + 16), title, font=font(29, True), fill=WHITE)
        draw.text((x + 57, y + 65), sub, font=font(19), fill=MUTED)
    draw.text((64, 1346), "复杂能力，简单使用", font=font(28, True), fill=ORANGE)
    return save(im, "04-专业能力已经配好.png")


def card_05():
    im = cover(Image.open(OUT / "source-05-creator-workspace.png"), anchor=(0.5, 0.46)).convert("RGBA")
    im = gradient_overlay(im, top=220, bottom=35, left=55, right=-15)
    draw = ImageDraw.Draw(im)
    logo(draw)
    draw.text((64, 175), "不只是体验 AI", font=font(69, True), fill=WHITE)
    draw.text((64, 266), "更是内容生产工具", font=font(69, True), fill=WHITE)
    draw.text((66, 365), "从第一条视频开始，把创意变成作品", font=font(26), fill=(217, 224, 233))
    labels = ["漫剧制作", "账号内容", "商品宣传", "视频接单"]
    x = 64
    for label in labels:
        x = pill(draw, (x, 1306), label, size=20)
    return save(im, "05-内容生产与商业场景.png")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    paths = [card_01(), card_02(), card_03(), card_04(), card_05()]
    print("\n".join(str(p) for p in paths))
