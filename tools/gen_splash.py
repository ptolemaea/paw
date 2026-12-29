#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""PAW's boot screen, drawn once with a real typeface and kept as firmware/src/paw_splash.h (committed: a build needs
neither the font nor this):   tools/gen_splash.py Manrope-Medium.ttf [preview.png]
   tools/gen_splash.py --svg Manrope-Medium.ttf assets/logo/paw-logo.svg      the mark and the name beside it, as a drawing
Black, white text, a paw with a pink pair of notes in its pad, the maker's name pink. Font: Manrope (SIL Open Font License 1.1, github.com/sharanda/manrope).
A byte: the low four bits a colour (0 black, 1..3 black to white, 4..6 black to pink, 7..8 white to pink), the high four its run - 1; colour 14:
as many pixels as the row above has them (black over the first row of a half), 15: (high + 1) x 16 of those."""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
W, H, S = 240, 240, 8
PINK = (255, 36, 132)
KERN = {"PA": -0.085, "AW": -0.075}                    # Manrope's own, as its kerning table has them, about (of the type size)
NOTE = (0.0, 0.15, 0.66)                               # the notes in the pad: where, how big (of the pad's half width)
TOP, BOTTOM, SIDE = -1.70, 0.90, 1.33                  # what the paw covers


def bez(p0, p1, p2, p3, n=24):
    return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d for a, b, c, d in zip(p0, p1, p2, p3))
            for t in (k / n for k in range(n + 1))]


def oval(x, y, rx, ry, deg, n=48):
    a = math.radians(deg)
    return [(x + rx * math.cos(t) * math.cos(a) - ry * math.sin(t) * math.sin(a), y + rx * math.cos(t) * math.sin(a) + ry * math.sin(t) * math.cos(a))
            for t in (2 * math.pi * k / n for k in range(n))]


def paw(cx, cy, r):
    """a paw whose pad is 2 r wide, the pad's middle at cx, cy: polygons, the pad first, then four toes"""
    half = bez((0, -0.74), (0.44, -0.74), (0.58, -0.26), (0.86, 0.04)) + bez((0.86, 0.04), (1.16, 0.38), (0.98, 0.92), (0.52, 0.88))[1:] + bez((0.52, 0.88), (0.28, 0.86), (0.22, 0.79), (0, 0.79))[1:]
    pad = half + [(-x, y) for x, y in half[::-1]][1:-1]
    toes = [oval(-1.03, -0.52, 0.255, 0.375, -24), oval(-0.42, -1.27, 0.275, 0.42, -7), oval(0.42, -1.27, 0.275, 0.42, 7), oval(1.03, -0.52, 0.255, 0.375, 24)]
    return [[(cx + x * r, cy + y * r) for x, y in q] for q in [pad] + toes]


def note(cx, cy, r):
    """the logo's note, made for a circle of radius r: polygons (two eighth notes under one beam: heads, stems, beam)"""
    a = math.radians(-22)
    head = lambda hx, hy: [(hx + 0.27 * math.cos(t) * math.cos(a) - 0.20 * math.sin(t) * math.sin(a), hy + 0.27 * math.cos(t) * math.sin(a) + 0.20 * math.sin(t) * math.cos(a))
                           for t in (2 * math.pi * k / 48 for k in range(48))]
    stem = lambda x, y: [(x, y - 0.94), (x + 0.13, y - 0.94), (x + 0.13, y), (x, y)]
    beam = [(-0.34, -0.50), (0.60, -0.68), (0.60, -0.40), (-0.34, -0.22)]
    return [[(cx + (x + 0.05) * r, cy + (y + 0.02) * r) for x, y in q] for q in (head(-0.46, 0.46), head(0.35, 0.30), stem(-0.34, 0.45), stem(0.47, 0.29), beam)]


def text(ink, font, size, y, s, track=0.0):
    """s centred on the line whose baseline is y"""
    f, xs, x = ImageFont.truetype(font, int(size * S)), [], 0.0
    for i, c in enumerate(s):
        xs.append(x)
        x += (f.getlength(s[i:i + 2]) - f.getlength(s[i + 1:i + 2]) if i + 1 < len(s) and s[i:i + 2] not in KERN else f.getlength(c)) + (track + KERN.get(s[i:i + 2], 0) * size) * S
    x0 = (W * S - (xs[-1] + f.getbbox(s[-1])[2] - f.getbbox(s[0])[0])) / 2 - f.getbbox(s[0])[0]
    for i, c in enumerate(s):
        ImageDraw.Draw(ink).text((x0 + xs[i], y * S), c, font=f, fill=255, anchor="ls")


def svg(font, out, track=-0.03):
    """the paw, then the name, as a drawing: in currentColor, the notes pink"""
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont
    t = TTFont(font)
    gs, cm, k = t.getGlyphSet(), t.getBestCmap(), 100 / t["head"].unitsPerEm
    num = lambda v: ("%.1f" % v).rstrip("0").rstrip(".")
    path = lambda q: "M" + "L".join(f"{num(a)} {num(b)}" for a, b in q) + "Z"
    r = 78 / (BOTTOM - TOP)                             # (the paw a little taller than the capitals, 8..80)
    cx, cy = SIDE * r + 2, 5 - TOP * r
    pen, x = SVGPathPen(gs, ntos=num), 2 * SIDE * r + 14
    for i, c in enumerate("PAW"):
        gs[cm[ord(c)]].draw(TransformPen(pen, (k, 0, 0, -k, x, 80)))
        x += gs[cm[ord(c)]].width * k + (track + KERN.get("PAW"[i:i + 2], 0)) * 100
    d = "".join(path(q[::3] if len(q) > 9 else q) for q in note(cx + NOTE[0] * r, cy + NOTE[1] * r, NOTE[2] * r))
    Path(out).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x + 2:.0f} 88" role="img" aria-label="PAW"><path fill="currentColor" d="{"".join(path(q[::2]) for q in paw(cx, cy, r))}{pen.getCommands()}"/>'
                         f'<path fill="#ff2484" d="{d}"/></svg>\n')


def main(font, preview=None):
    ink = [Image.new("L", (W * S, H * S), 0) for _ in range(2)]
    r, cx, cy = 33 * S, W * S / 2, 73 * S
    for q in paw(cx, cy, r):
        ImageDraw.Draw(ink[0]).polygon(q, fill=255)
    for q in note(cx + NOTE[0] * r, cy + NOTE[1] * r, NOTE[2] * r):
        ImageDraw.Draw(ink[0]).polygon(q, fill=0)
        ImageDraw.Draw(ink[1]).polygon(q, fill=255)
    text(ink[0], font, 56, 157, "PAW", -1.6)
    text(ink[0], font, 15, 180, "portable audio workstation", -0.3)
    text(ink[1], font, 15, 200, "by ptolemaea", -0.3)     # (pink, as the notes)
    text(ink[0], font, 15, 228, "Built on SLOOP", -0.3)
    small = [i.resize((W, H), Image.BOX) for i in ink]
    px = []
    for k, p in zip(small[0].tobytes(), small[1].tobytes()):
        a, b = round(k * 3 / 255), round(p * 3 / 255)
        px.append(a if not b else 6 + b if a and b < 3 else 3 + b)
    up = [0 if i % (W * 120) < W else px[i - W] for i in range(len(px))]
    end = len(px)
    cost = [0] * (end + 1)                                  # the shortest way from i to the end: bytes, what to do there
    how = [None] * end
    for i in range(end - 1, -1, -1):
        best = (1 << 30, 0, 0)
        n = 0
        while n < 16 and i + n < end and px[i + n] == px[i]:
            n += 1
        best = min(best, (1 + cost[i + n], n, (n - 1) << 4 | px[i]))
        n = 0
        while n < 256 and i + n < end and px[i + n] == up[i + n]:
            n += 1
        if n:
            m = min(n, 16)
            best = min(best, (1 + cost[i + m], m, (m - 1) << 4 | 14))
        if n >= 16:
            best = min(best, (1 + cost[i + (n & ~15)], n & ~15, ((n >> 4) - 1) << 4 | 15))
        cost[i], how[i] = best[0], best[1:]
    out, i = [], 0
    while i < end:
        out.append(how[i][1])
        i += how[i][0]
    while out and (out[-1] & 15) in (14, 15) and not any(px[-W * 8:]):
        out.pop()                                       # (nothing new to the end: the decoder goes on copying)
    pal = [(round(255 * k / 3),) * 3 for k in range(4)] + [tuple(round(c * k / 3) for c in PINK) for k in range(1, 4)] + \
          [tuple(round(255 - (255 - c) * k / 3) for c in PINK) for k in range(1, 3)]
    if preview:
        im = Image.new("RGB", (W, H))
        im.putdata([pal[p] for p in px])
        im.resize((W * 3, H * 3), Image.NEAREST).save(preview)
    h = ["/* SPDX-License-Identifier: GPL-3.0-only */", "/* made by tools/gen_splash.py: PAW's boot screen, 240 x 240 (the letters: Manrope, SIL OFL 1.1) */",
         "static const uint16_t PAW_SPLASH_PAL[9] = {" + ", ".join("RGB(%d, %d, %d)" % p for p in pal) + "};",
         "static const uint8_t PAW_SPLASH_RLE[%d] = {" % len(out)]
    h += ["    " + "".join(f"{b}," for b in out[k:k + 40]) for k in range(0, len(out), 40)]
    (Path(__file__).resolve().parent.parent / "firmware" / "src" / "paw_splash.h").write_text("\n".join(h) + "\n};\n")
    print("splash:", len(out), "B")


if sys.argv[1] == "--svg":
    svg(*sys.argv[2:])
else:
    main(*sys.argv[1:])
