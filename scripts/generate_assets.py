"""Generate PNG icons + Open Graph image for Topspin (Pillow)."""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
ICONS.mkdir(exist_ok=True)

LIME = (198, 255, 61)
CYAN = (69, 230, 255)
BG = (5, 7, 12)
WHITE = (246, 255, 223)
MUTED = (139, 149, 167)
HANDLE = (232, 247, 200)


def font(names, size):
    for name in names:
        for base in (Path("C:/Windows/Fonts"), Path("/usr/share/fonts/truetype"), Path("/System/Library/Fonts")):
            p = base / name
            if p.exists():
                try:
                    return ImageFont.truetype(str(p), size)
                except Exception:
                    pass
    return ImageFont.load_default()


def bold(size):
    return font(["segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"], size)


def semi(size):
    return font(["seguisb.ttf", "segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"], size)


def regular(size):
    return font(["segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"], size)


def add_radial_glow(img, cx, cy, radius, color, strength=0.18):
    w, h = img.size
    size = radius * 2
    grad = Image.radial_gradient("L").resize((size, size), Image.Resampling.BICUBIC)
    mask = Image.eval(grad, lambda v: int((255 - v) * strength))
    layer = Image.new("RGB", (w, h), color)
    full_mask = Image.new("L", (w, h), 0)
    full_mask.paste(mask, (cx - radius, cy - radius))
    return Image.composite(layer, img, full_mask)


def dot_grid(draw, w, h, step, alpha_color=(22, 27, 36)):
    for x in range(step // 2, w, step):
        for y in range(step // 2, h, step):
            draw.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=alpha_color)


def paddle_layer(size, cx, cy, scale, rotate, glow_color=None, highlight=False):
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    s = scale
    if glow_color:
        blade = glow_color + (255,)
        handle = glow_color + (255,)
    else:
        blade = LIME + (255,)
        handle = HANDLE + (255,)
    # handle
    d.rounded_rectangle([cx - 22 * s, cy + 62 * s, cx + 22 * s, cy + 236 * s], radius=20 * s, fill=handle)
    # blade
    d.ellipse([cx - 114 * s, cy - 140 * s, cx + 114 * s, cy + 140 * s], fill=blade)
    if highlight:
        d.ellipse([cx - 76 * s, cy - 104 * s, cx - 18 * s, cy + 40 * s], fill=(255, 255, 255, 62))
        d.rounded_rectangle([cx - 7 * s, cy + 84 * s, cx + 7 * s, cy + 212 * s], radius=7 * s, fill=(255, 255, 255, 55))
    return layer.rotate(rotate, resample=Image.Resampling.BICUBIC, center=(cx, cy))


def ball_layer(size, cx, cy, r, glow_color=None, highlight=False):
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    if glow_color:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=glow_color + (255,))
    else:
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=WHITE + (255,))
        if highlight:
            d.ellipse([cx - r * 0.55, cy - r * 0.62, cx - r * 0.02, cy - r * 0.1], fill=(255, 255, 255, 240))
    return layer


def trail_arc(d, points, color):
    for i, (x, y, r, a) in enumerate(points):
        d.ellipse([x - r, y - r, x + r, y + r], fill=color + (a,))


def make_icon_512():
    S = 512
    img = Image.new("RGB", (S, S), BG)
    img = add_radial_glow(img, 230, 220, 330, LIME, 0.16)
    img = add_radial_glow(img, 390, 380, 260, CYAN, 0.14)

    d = ImageDraw.Draw(img)
    dot_grid(d, S, S, 46, (20, 25, 34))

    # inner border
    d.rounded_rectangle([20, 20, S - 20, S - 20], radius=56, outline=(255, 255, 255, 14), width=2)

    # Glow layers
    gl = paddle_layer((S, S), 238, 236, 1.0, -26, glow_color=LIME)
    gl = gl.filter(ImageFilter.GaussianBlur(22))
    img = Image.alpha_composite(img.convert("RGBA"), gl).convert("RGB")
    gb = ball_layer((S, S), 358, 366, 48, glow_color=(214, 255, 150))
    gb = gb.filter(ImageFilter.GaussianBlur(20))
    img = Image.alpha_composite(img.convert("RGBA"), gb).convert("RGB")

    # Trail
    tl = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    td = ImageDraw.Draw(tl)
    trail_arc(td, [(300, 396, 15, 130), (272, 412, 11, 85), (250, 424, 8, 48), (232, 434, 5, 26)], CYAN)
    img = Image.alpha_composite(img.convert("RGBA"), tl).convert("RGB")

    # Crisp paddle + ball
    img = Image.alpha_composite(img.convert("RGBA"), paddle_layer((S, S), 238, 236, 1.0, -26, highlight=True)).convert("RGB")
    img = Image.alpha_composite(img.convert("RGBA"), ball_layer((S, S), 358, 366, 48, highlight=True)).convert("RGB")
    return img


def tracked_text(draw, cx, y, text, fnt, fill, tracking=0.0):
    width = sum(draw.textlength(ch, font=fnt) for ch in text) + tracking * max(0, len(text) - 1)
    x = cx - width / 2
    for ch in text:
        draw.text((x, y), ch, font=fnt, fill=fill)
        x += draw.textlength(ch, font=fnt) + tracking


def make_og():
    w, h = 1200, 630
    img = Image.new("RGB", (w, h), BG)
    img = add_radial_glow(img, 250, 300, 520, LIME, 0.16)
    img = add_radial_glow(img, 980, 560, 520, CYAN, 0.13)

    d = ImageDraw.Draw(img)
    dot_grid(d, w, h, 46, (22, 27, 36))

    # Decorative table line + net on the right edge
    d.line([(1135, 60), (1135, 570)], fill=(255, 255, 255, 10), width=3)

    # Paddle + ball graphic on the left
    pad = paddle_layer((w, h), 250, 286, 1.22, -24, highlight=True)
    glow = paddle_layer((w, h), 250, 286, 1.22, -24, glow_color=LIME).filter(ImageFilter.GaussianBlur(28))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")
    tl = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    trail_arc(ImageDraw.Draw(tl), [(362, 468, 22, 130), (322, 486, 16, 85), (290, 500, 11, 48), (264, 512, 7, 26)], CYAN)
    img = Image.alpha_composite(img.convert("RGBA"), tl).convert("RGB")
    img = Image.alpha_composite(img.convert("RGBA"), pad).convert("RGB")
    bg_ball = ball_layer((w, h), 430, 434, 54, glow_color=(214, 255, 150)).filter(ImageFilter.GaussianBlur(24))
    img = Image.alpha_composite(img.convert("RGBA"), bg_ball).convert("RGB")
    img = Image.alpha_composite(img.convert("RGBA"), ball_layer((w, h), 430, 434, 54, highlight=True)).convert("RGB")

    d = ImageDraw.Draw(img)
    cx = 790

    tracked_text(d, cx, 128, "TABLE TENNIS", semi(21), LIME, tracking=9)

    # Gradient title
    title = "TOPSPIN"
    tf = bold(126)
    mask = Image.new("L", (w, h), 0)
    md = ImageDraw.Draw(mask)
    tracked_text(md, cx, 172, title, tf, 255, tracking=2)

    grad = Image.new("RGB", (w, h), LIME)
    gd = ImageDraw.Draw(grad)
    for x in range(w):
        t = x / (w - 1)
        if t < 0.45:
            k = t / 0.45
            col = tuple(int(a + (b - a) * k) for a, b in zip((242, 255, 214), LIME))
        else:
            k = (t - 0.45) / 0.55
            col = tuple(int(a + (b - a) * k) for a, b in zip(LIME, CYAN))
        gd.line([(x, 0), (x, h)], fill=col)
    img = Image.composite(grad, img, mask)

    d = ImageDraw.Draw(img)
    tracked_text(d, cx, 342, "Serve diagonally. Rally with spin.", regular(29), (206, 214, 226), tracking=0.5)
    tracked_text(d, cx, 386, "First to eleven, win by two.", regular(29), MUTED, tracking=0.5)
    tracked_text(d, cx, 520, "1 PLAYER VS CPU  ·  2 PLAYERS  ·  MOUSE  ·  TOUCH  ·  KEYBOARD", semi(16), (106, 118, 136), tracking=3)

    d.rounded_rectangle([18, 18, w - 18, h - 18], radius=22, outline=(255, 255, 255, 16), width=2)
    return img


def main():
    icon512 = make_icon_512()
    icon512.save(ICONS / "icon-512.png", optimize=True)
    icon512.resize((192, 192), Image.Resampling.LANCZOS).save(ICONS / "icon-192.png", optimize=True)
    icon512.resize((180, 180), Image.Resampling.LANCZOS).save(ICONS / "apple-touch-icon.png", optimize=True)
    make_og().save(ICONS / "og-image.png", optimize=True)
    print("Wrote icons:", sorted(p.name for p in ICONS.glob("*.png")))


if __name__ == "__main__":
    main()
