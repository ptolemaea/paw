#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Fableton's boot screen, drawn once with a real typeface and kept as firmware/src/fableton_splash.h (committed: a build
needs neither the font nor this):   tools/gen_splash.py Manrope-Medium.ttf Manrope-Medium.ttf [preview.png]
   tools/gen_splash.py --svg Manrope-Medium.ttf assets/logo/fableton-logo.svg      the same mark as a drawing
Black, white text, the o a ring with a pink pair of notes in it, the maker's name pink (assets/logo/fableton-logo.svg is the same mark). Font: Manrope (SIL Open Font License 1.1, github.com/sharanda/manrope).
A byte: the low four bits a colour (0 black, 1..7 black to white, 8..13 black to pink), the high four its run - 1; colour 14:
as many pixels as the row above has them (black over the first row of a half), 15: (high + 1) x 16 of those."""
import math
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
W, H, S = 240, 240, 8
PINK = (255, 36, 132)
SIZE, GAP = 0.32, 0.05                                 # the circle in place of the o: its radius, the air beside it (of the type size)
LINE, NOTE = 0.088, 0.62                               # the ring's line, as thick as the letters' (of the type size); the notes (of the ring)


def note(cx, cy, r):
    """the logo's note, made for a circle of radius r: polygons (two eighth notes under one beam: heads, stems, beam)"""
    a = math.radians(-22)
    head = lambda hx, hy: [(hx + 0.27 * math.cos(t) * math.cos(a) - 0.20 * math.sin(t) * math.sin(a), hy + 0.27 * math.cos(t) * math.sin(a) + 0.20 * math.sin(t) * math.cos(a))
                           for t in (2 * math.pi * k / 48 for k in range(48))]
    stem = lambda x, y: [(x, y - 0.94), (x + 0.13, y - 0.94), (x + 0.13, y), (x, y)]
    beam = [(-0.34, -0.50), (0.60, -0.68), (0.60, -0.40), (-0.34, -0.22)]
    return [[(cx + (x + 0.05) * r, cy + (y + 0.02) * r) for x, y in q] for q in (head(-0.46, 0.46), head(0.35, 0.30), stem(-0.34, 0.45), stem(0.47, 0.29), beam)]


def text(img, font, size, y, s, track=0.0, disc=None):
    """s centred on the line whose baseline is y; the letter at disc: a ring with the pink notes in it"""
    f = ImageFont.truetype(font, int(size * S))
    ink, xs, x = ImageDraw.Draw(img[0]), [], 0.0
    for i, c in enumerate(s):
        xs.append(x)
        if i == disc:
            x += 2 * SIZE * size * S + 2 * GAP * size * S + track * S
        else:
            x += (f.getlength(s[i:i + 2]) - f.getlength(s[i + 1:i + 2]) if i + 1 < len(s) and i + 1 != disc else f.getlength(c)) + track * S
    x0 = (W * S - (xs[-1] + f.getbbox(s[-1])[2] - f.getbbox(s[0])[0])) / 2 - f.getbbox(s[0])[0]
    for i, c in enumerate(s):
        if i != disc:
            ink.text((x0 + xs[i], y * S), c, font=f, fill=255, anchor="ls")
            continue
        t, b = f.getbbox("o", anchor="ls")[1], f.getbbox("o", anchor="ls")[3]
        r, cx, cy = SIZE * size * S, x0 + xs[i] + (SIZE + GAP) * size * S, y * S + (t + b) / 2
        ink.ellipse((cx - r, cy - r, cx + r, cy + r), outline=255, width=round(LINE * size * S))
        for q in note(cx, cy, r * NOTE):
            ImageDraw.Draw(img[1]).polygon(q, fill=255)


def svg(font, out, track=-0.046):
    """the wordmark as a drawing: the letters in currentColor, the notes pink"""
    from fontTools.pens.svgPathPen import SVGPathPen
    from fontTools.pens.transformPen import TransformPen
    from fontTools.ttLib import TTFont
    t = TTFont(font)
    gs, cm, k = t.getGlyphSet(), t.getBestCmap(), 100 / t["head"].unitsPerEm
    num = lambda v: ("%.1f" % v).rstrip("0").rstrip(".")
    pen, x, o = SVGPathPen(gs, ntos=num), 0.0, None
    for i, c in enumerate("Fableton"):
        if i == 6:
            o = (x + (SIZE + GAP) * 100, 80 - 27.5, SIZE * 100)
            x += 200 * (SIZE + GAP) + track * 100
            continue
        gs[cm[ord(c)]].draw(TransformPen(pen, (k, 0, 0, -k, x, 80)))
        x += gs[cm[ord(c)]].width * k + track * 100
    d = "".join('<path d="M' + "L".join(f"{num(a)} {num(b)}" for a, b in (q[::3] if len(q) > 9 else q)) + 'Z"/>' for q in note(o[0], o[1], o[2] * NOTE))
    Path(out).write_text(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {x + 6:.0f} 90" role="img" aria-label="Fableton"><path fill="currentColor" d="{pen.getCommands()}"/>'
                         f'<circle fill="none" stroke="currentColor" stroke-width="{num(LINE * 100)}" cx="{num(o[0])}" cy="{num(o[1])}" r="{num(o[2] - LINE * 50)}"/><g fill="#ff2484">{d}</g></svg>\n')


def main(med, reg, preview=None):
    ink = [Image.new("L", (W * S, H * S), 0) for _ in range(2)]
    text(ink, med, 56, 126, "Fableton", -2.6, disc=6)
    text(ink[1:], reg, 16, 154, "by ptolemaea", -0.35)     # (pink, as the notes)
    text(ink, reg, 16, 218, "Built on SLOOP", -0.35)
    small = [i.resize((W, H), Image.BOX) for i in ink]
    px = []
    for k, p in zip(small[0].tobytes(), small[1].tobytes()):
        a, b = round(k * 7 / 255), round(p * 6 / 255)
        px.append(7 + b if b else a)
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
    pal = [(round(255 * k / 7),) * 3 for k in range(8)] + \
          [tuple(round(c * k / 6) for c in PINK) for k in range(1, 7)]
    if preview:
        im = Image.new("RGB", (W, H))
        im.putdata([pal[p] for p in px])
        im.resize((W * 3, H * 3), Image.NEAREST).save(preview)
    h = ["/* SPDX-License-Identifier: GPL-3.0-only */", "/* made by tools/gen_splash.py: Fableton's boot screen, 240 x 240 (the letters: Manrope, SIL OFL 1.1) */",
         "static const uint16_t FB_SPLASH_PAL[14] = {" + ", ".join("RGB(%d, %d, %d)" % p for p in pal) + "};",
         "static const uint8_t FB_SPLASH_RLE[%d] = {" % len(out)]
    h += ["    " + "".join(f"{b}," for b in out[k:k + 40]) for k in range(0, len(out), 40)]
    (Path(__file__).resolve().parent.parent / "firmware" / "src" / "fableton_splash.h").write_text("\n".join(h) + "\n};\n")
    print("splash:", len(out), "B")


if sys.argv[1] == "--svg":
    svg(*sys.argv[2:])
else:
    main(*sys.argv[1:])
