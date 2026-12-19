"""Generate PNG icons + Open Graph image for Neon Pong (Pillow)."""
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


def mono(size):
    return font(["consolab.ttf", "consola.ttf", "DejaVuSansMono-Bold.ttf"], size)


def radial_glow(size, color, strength=0.18, center=(0.5, 0.5)):
    grad = Image.radial_gradient("L").resize(size, Image.Resampling.BICUBIC)
    mask = Image.eval(grad, lambda v: int((255 - v) * strength))
    layer = Image.new("RGB", size, color)
    return layer, mask


def glow_layer(size, draw_fn, blur, color):
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    draw_fn(d, color + (255,))
    return layer.filter(ImageFilter.GaussianBlur(blur))


def make_icon(size):
    img = Image.new("RGB", (size, size), BG)
    layer, mask = radial_glow((size, size), (198, 255, 61), 0.16)
    img = Image.composite(layer, img, mask)

    overlay = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)

    # dot grid
    step = size / 11.0
    for i in range(1, 11):
        for j in range(1, 11):
            x, y = i * step, j * step
            r = max(1.0, size * 0.0035)
            d.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255, 16))

    # net
    lw = max(2, int(size * 0.008))
    dash = size * 0.026
    gap = size * 0.034
    y = size * 0.12
    while y < size * 0.88:
        d.line([(size / 2, y), (size / 2, min(y + dash, size * 0.88))], fill=(255, 255, 255, 42), width=lw)
        y += dash + gap

    # center circle
    cr = size * 0.18
    d.ellipse([size / 2 - cr, size / 2 - cr, size / 2 + cr, size / 2 + cr], outline=(255, 255, 255, 18), width=max(2, int(size * 0.006)))

    pw = size * 0.058
    ph = size * 0.44
    py = (size - ph) / 2
    lx = size * 0.165
    rx = size - size * 0.165 - pw
    br = size * 0.062
    bx, by = size / 2, size / 2

    # glows (one per paddle colour + a soft one for the ball)
    def left_glow(dd, color):
        dd.rounded_rectangle([lx, py, lx + pw, py + ph], radius=pw / 2, fill=color)

    def right_glow(dd, color):
        dd.rounded_rectangle([rx, py, rx + pw, py + ph], radius=pw / 2, fill=color)

    def ball_glow(dd, color):
        dd.ellipse([bx - br, by - br, bx + br, by + br], fill=color)

    for fn, col in ((left_glow, (198, 255, 61)), (right_glow, (69, 230, 255)), (ball_glow, (238, 255, 180))):
        img = Image.alpha_composite(
            img.convert("RGBA"),
            glow_layer((size, size), fn, size * 0.035, col),
        ).convert("RGB")

    # colored crisp shapes on their own layer
    layer = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    rad = pw / 2
    d.rounded_rectangle([lx, py, lx + pw, py + ph], radius=rad, fill=LIME + (255,))
    d.rounded_rectangle([rx, py, rx + pw, py + ph], radius=rad, fill=CYAN + (255,))
    # highlights
    d.rounded_rectangle([lx + pw * 0.26, py + pw * 0.7, lx + pw * 0.52, py + ph - pw * 0.7], radius=pw * 0.13, fill=(255, 255, 255, 95))
    d.rounded_rectangle([rx + pw * 0.26, py + pw * 0.7, rx + pw * 0.52, py + ph - pw * 0.7], radius=pw * 0.13, fill=(255, 255, 255, 95))
    d.ellipse([bx - br, by - br, bx + br, by + br], fill=WHITE + (255,))
    d.ellipse([bx - br * 0.42, by - br * 0.5, bx + br * 0.06, by + br * 0.06], fill=(255, 255, 255, 235))
    img = Image.alpha_composite(img.convert("RGBA"), layer).convert("RGB")

    # inner border
    d2 = ImageDraw.Draw(img)
    m = size * 0.045
    d2.rounded_rectangle([m, m, size - m, size - m], radius=size * 0.09, outline=(255, 255, 255, 20), width=max(1, int(size * 0.004)))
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

    # glows
    for cx, cy, col, strength in ((600, 120, (198, 255, 61), 0.20), (1050, 580, (69, 230, 255), 0.16)):
        grad = Image.radial_gradient("L").resize((900, 900), Image.Resampling.BICUBIC)
        mask = Image.eval(grad, lambda v: int((255 - v) * strength))
        layer = Image.new("RGB", (900, 900), col)
        tmp = Image.new("RGB", (w, h), BG)
        tmp.paste(layer, (cx - 450, cy - 450))
        full_mask = Image.new("L", (w, h), 0)
        full_mask.paste(mask, (cx - 450, cy - 450))
        img = Image.composite(tmp, img, full_mask)

    d = ImageDraw.Draw(img)

    # dot grid
    for x in range(28, w, 46):
        for y in range(24, h, 46):
            d.ellipse([x - 1.5, y - 1.5, x + 1.5, y + 1.5], fill=(255, 255, 255, 14) if False else (30, 34, 42))

    # net
    for y in range(34, h - 34, 34):
        d.line([(w / 2, y), (w / 2, min(y + 16, h - 34))], fill=(24, 28, 36), width=3)

    # paddles + ball with glow
    def shapes(dd, color):
        dd.rounded_rectangle([180, 170, 212, 430], radius=16, fill=color)
        dd.rounded_rectangle([988, 170, 1020, 430], radius=16, fill=color)
        dd.ellipse([752, 288, 800, 336], fill=color)

    glow = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    shapes(ImageDraw.Draw(glow), (198, 255, 61, 150))
    glow = glow.filter(ImageFilter.GaussianBlur(26))
    img = Image.alpha_composite(img.convert("RGBA"), glow).convert("RGB")
    d = ImageDraw.Draw(img)

    d.rounded_rectangle([180, 170, 212, 430], radius=16, fill=LIME)
    d.rounded_rectangle([988, 170, 1020, 430], radius=16, fill=CYAN)
    d.rounded_rectangle([188, 196, 196, 404], radius=4, fill=(255, 255, 255))
    d.rounded_rectangle([996, 196, 1004, 404], radius=4, fill=(255, 255, 255))

    # ball trail (blended toward the background)
    for i, (x, off, alpha) in enumerate(((755, 0, 0.55), (740, -8, 0.32), (727, -18, 0.18), (716, -30, 0.1))):
        r = 24 - i * 2
        col = tuple(int(c * alpha + b * (1 - alpha)) for c, b in zip(LIME, BG))
        d.ellipse([x - r, 312 + off - r, x + r, 312 + off + r], fill=col)
    d.ellipse([752, 288, 800, 336], fill=WHITE)
    d.ellipse([762, 296, 780, 314], fill=(255, 255, 255))

    # kicker
    tracked_text(d, 600, 96, "ARCADE TABLE TENNIS", semi(20), LIME, tracking=8)

    # title with gradient fill
    title = "NEON PONG"
    tf = bold(118)
    mask = Image.new("L", (w, h), 0)
    md = ImageDraw.Draw(mask)
    tracked_text(md, 600, 138, title, tf, 255, tracking=2)

    grad = Image.new("RGB", (w, h), LIME)
    gd = ImageDraw.Draw(grad)
    for x in range(w):
        t = x / (w - 1)
        if t < 0.5:
            k = t / 0.5
            col = tuple(int(a + (b - a) * k) for a, b in zip((238, 255, 200), LIME))
        else:
            k = (t - 0.5) / 0.5
            col = tuple(int(a + (b - a) * k) for a, b in zip(LIME, CYAN))
        gd.line([(x, 0), (x, h)], fill=col)
    img = Image.composite(grad, img, mask)

    d = ImageDraw.Draw(img)
    tracked_text(d, 600, 300, "Fast hands. Sharp angles. First to eleven wins.", regular(26), MUTED, tracking=0.5)
    tracked_text(d, 600, 540, "1 PLAYER  ·  2 PLAYERS  ·  MOUSE  ·  TOUCH  ·  KEYBOARD", semi(16), (110, 120, 136), tracking=3)

    # border
    d.rounded_rectangle([18, 18, w - 18, h - 18], radius=22, outline=(255, 255, 255, 16), width=2)
    return img


def main():
    icon512 = make_icon(512)
    icon512.save(ICONS / "icon-512.png", optimize=True)
    make_icon(192).save(ICONS / "icon-192.png", optimize=True)
    make_icon(180).save(ICONS / "apple-touch-icon.png", optimize=True)
    make_og().save(ICONS / "og-image.png", optimize=True)
    print("Wrote icons:", sorted(p.name for p in ICONS.glob("*.png")))


if __name__ == "__main__":
    main()
