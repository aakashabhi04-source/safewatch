"""Draw the SafeWatch app icon (teal rounded square with a white shield and tick)."""
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
def icon(size, maskable=False):
    S = size * 4
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    grad = Image.new("RGBA", (S, S))
    gd = ImageDraw.Draw(grad)
    for y in range(S):
        t = y / S
        gd.line([(0, y), (S, y)], fill=(int(14 + (13 - 14) * t), int(165 + (124 - 165) * t), int(233 + (136 - 233) * t), 255))
    mask = Image.new("L", (S, S), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, S - 1, S - 1], radius=0 if maskable else int(S * 0.22), fill=255)
    img.paste(grad, (0, 0), mask)
    d = ImageDraw.Draw(img)
    k = 0.62 if maskable else 0.78  # keep the shield inside the safe zone for maskable icons
    w = S * 0.5 * k; cx = S / 2; top = S * (0.5 - 0.42 * k); bot = S * (0.5 + 0.46 * k)
    shield = [(cx, top), (cx + w, top + S * 0.12 * k), (cx + w, S * 0.5), (cx, bot), (cx - w, S * 0.5), (cx - w, top + S * 0.12 * k)]
    d.polygon(shield, fill=(255, 255, 255, 255))
    lw = int(S * 0.075 * k)
    d.line([(cx - w * 0.45, S * 0.5), (cx - w * 0.08, S * 0.5 + w * 0.38), (cx + w * 0.5, S * 0.5 - w * 0.4)], fill=(19, 123, 136, 255), width=lw, joint="curve")
    return img.resize((size, size), Image.LANCZOS)
for s in (192, 512):
    icon(s).save(f"{out}/icon-{s}.png")
    icon(s, True).save(f"{out}/maskable-{s}.png")
icon(180, True).convert("RGB").save(f"{out}/apple-touch-icon.png")
icon(64).save(f"{out}/favicon.png")
