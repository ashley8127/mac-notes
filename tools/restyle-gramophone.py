#!/usr/bin/env python3
"""Restyle the owner's gramophone artwork to fit the pixel room (0.6.4).

The source art (tools/gramophone-src.png — her image, background removed,
flipped so the horn faces right) is detailed, high-contrast and carries a
white JPEG fringe on its cut edge, so it clashed with the flat pastel room.
This pass, keeping the exact silhouette:
  1. defringes: un-premultiplies edge pixels against white, then erodes
     the alpha by ~2px so no pale halo survives;
  2. flattens the shading: downsamples to the room's pixel grid and
     quantises to a small palette;
  3. recolours into the room palette (DAY in renderer/pixel-home.js):
     lifted warm-brown wood, soft honey-cream horn, plum-brown disc,
     gentle pink tint, outline softened to the room's outline brown;
  4. adds a soft 1px room-brown outline so it sits in the scene like the
     hand-drawn furniture.
Output: renderer/assets/gramophone.png (drawn 84x106 units in the room).
"""
import colorsys
import os

from PIL import Image, ImageFilter

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SRC = os.path.join(ROOT, "tools", "gramophone-src.png")
OUT = os.path.join(ROOT, "renderer", "assets", "gramophone.png")

# Room DAY palette anchors (renderer/pixel-home.js)
OUTLINE = (0x5A, 0x3A, 0x34)
WOOD_DARK = (0x7E, 0x57, 0x32)
WOOD = (0xB0, 0x7A, 0x45)
WOOD_LIGHT = (0xD9, 0xAC, 0x77)
CREAM = (0xF6, 0xE3, 0xC2)
HONEY = (0xE8, 0xC0, 0x7E)
DISC = (0x3B, 0x2B, 0x4A)
PINK_TINT = (0xF4, 0xCF, 0xDE)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def ramp(stops, t):
    """stops: list of (pos, rgb) sorted by pos; t in 0..1."""
    if t <= stops[0][0]:
        return stops[0][1]
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if t <= p1:
            return lerp(c0, c1, (t - p0) / max(p1 - p0, 1e-6))
    return stops[-1][1]


def recolor(r, g, b):
    h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
    # perceived lightness, lifted so shadows match the room's soft wood
    lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255
    t = min(1.0, max(0.0, (lum ** 0.72) * 1.04))
    if v < 0.30 and not (s > 0.5 and (h < 0.04 or h > 0.96)):
        # near-black disc / deep shadow -> plum-brown like the record stack
        c = ramp([(0.0, (0x2E, 0x21, 0x3D)), (0.55, DISC), (1.0, (0x5A, 0x45, 0x6E))], t)
    elif (h < 0.025 or h > 0.995) and s > 0.6:
        # reds (disc label, cabinet inlay) -> muted rose
        c = ramp([(0.0, (0x7A, 0x3B, 0x44)), (0.6, (0xB0, 0x55, 0x63)),
                  (1.0, (0xD9, 0x8A, 0x96))], t)
    elif v > 0.62 and s > 0.22:
        # bright brass horn -> soft honey / cream pastel
        c = ramp([(0.0, (0xC9, 0x94, 0x54)), (0.45, HONEY),
                  (0.8, (0xF0, 0xD3, 0x9E)), (1.0, CREAM)], t)
    else:
        # wood / mid browns -> room wood ramp, darkest = outline brown
        c = ramp([(0.0, OUTLINE), (0.3, WOOD_DARK), (0.62, WOOD),
                  (0.88, WOOD_LIGHT), (1.0, (0xE8, 0xC9, 0x9C))], t)
    # whisper of the room's pink so it belongs on the pink wall/floor
    return lerp(c, PINK_TINT, 0.07)


def main():
    im = Image.open(SRC).convert("RGBA")
    w, h = im.size
    px = im.load()

    # 1) decontaminate: edge pixels were cut from a white background, so
    #    un-premultiply against white to remove the pale halo colour.
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                px[x, y] = (0, 0, 0, 0)
            elif a < 255:
                af = a / 255
                px[x, y] = tuple(
                    max(0, min(255, round((c - (1 - af) * 255) / af)))
                    for c in (r, g, b)) + (a,)

    # 2) erode alpha ~2px: kills the remaining fringe ring outright.
    alpha = im.getchannel("A").filter(ImageFilter.MinFilter(5))
    # harden: no wispy semi-transparent edge left to halo
    alpha = alpha.point(lambda a: 255 if a > 110 else 0)
    im.putalpha(alpha)

    # 3) flatten to the room pixel grid: the room draws 1 unit = 4 backing
    #    px and the gramophone spans 84x106 units, so ~2px per unit of art
    #    matches the furniture's chunk. Box-downsample averages the busy
    #    shading, then a small palette makes it flat like the room.
    small = im.resize((168, 212), Image.BOX)
    spx = small.load()
    for y in range(small.height):
        for x in range(small.width):
            r, g, b, a = spx[x, y]
            if a > 110:
                spx[x, y] = recolor(r, g, b) + (255,)
            else:
                spx[x, y] = (0, 0, 0, 0)
    rgb = Image.new("RGB", small.size, (0, 0, 0))
    rgb.paste(small, mask=small.getchannel("A"))
    quant = rgb.quantize(colors=26, method=Image.MEDIANCUT)
    flat = quant.convert("RGB")
    out = flat.convert("RGBA")
    out.putalpha(small.getchannel("A").point(lambda a: 255 if a > 110 else 0))

    # 4) soft room-brown outline ring (dilated alpha minus shape)
    shape = out.getchannel("A")
    grown = shape.filter(ImageFilter.MaxFilter(3))
    ring = Image.new("RGBA", out.size, OUTLINE + (255,))
    ring.putalpha(Image.composite(
        Image.new("L", out.size, 190), Image.new("L", out.size, 0),
        Image.eval(grown, lambda a: 255 if a else 0)))
    # only where the shape itself is empty
    inv = shape.point(lambda a: 0 if a else 255)
    ring.putalpha(Image.composite(ring.getchannel("A"),
                                  Image.new("L", out.size, 0), inv))
    canvas = Image.new("RGBA", out.size, (0, 0, 0, 0))
    canvas.alpha_composite(ring)
    canvas.alpha_composite(out)

    canvas.save(OUT, optimize=True)
    print("wrote", OUT, canvas.size, os.path.getsize(OUT), "bytes")


if __name__ == "__main__":
    main()
