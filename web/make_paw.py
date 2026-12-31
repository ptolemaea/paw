#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""PAW as files to open from the disk in Chrome or Edge (nothing to host):
     web/make_paw.py build/felucca.fwsc OUT_DIR
   OUT_DIR/PAW Installer.html   the installer with the firmware inside
   OUT_DIR/PAW Companion.html   the companion (timeline, themes, sounds, samples, backup)
   OUT_DIR/paw-1.4.2.fwsc      the firmware package, for tools/fm1_install.py"""
import base64
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_site as M

VER = "PAW 1.4.2"
KEYS = [('SELECT', 'moves the cursor along the bars'), ('ALGORITHM', 'picks the track'), ('PRESETS', 'picks its sound'), ('KNOB 1 to 4', 'move the clip, make it longer (it repeats), copy it, zoom'), ('PLAY', 'plays from the cursor'), ('REC', 'arms; your first note starts the take. REC again ends it, PLAY stops'), ('SEQ', "opens the clip's notes; HOME goes back"), ('HOME', 'timeline, mixer, back to the play head'), ('SAVE, tapped', 'saves the song'), ('SAVE, held', 'every edit, named on the screen, one per white key: copy, paste, duplicate, delete, split, section names, loop, repeat, insert, remove, undo, redo, + track, - track'), ('SAVE + OCT+', 'a new blank track, up to eight'), ('SAVE + OCT-, twice', 'a new blank song'), ('EDIT + OCT- / OCT+', 'undo, redo'), ('HOME, held', 'the menu: colours, record count-in, record quantize')]


TABLE = '  <h1>The buttons</h1>\n  <table style="width:100%;border-collapse:collapse">' + "".join(f'<tr style="border-top:1px solid var(--line);vertical-align:top"><td style="padding:6px 16px 6px 0;white-space:nowrap">{a}</td><td style="padding:6px 0;color:var(--dim)">{b}</td></tr>' for a, b in KEYS) + "</table>\n"


def one(html, a, b, n=1):
    if html.count(a) != n:
        raise SystemExit(f"expected {n} x {a[:70]!r}, found {html.count(a)}")
    return html.replace(a, b)


def main(pkg, out):
    raw = Path(pkg).read_bytes()
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    product = M.product_of(raw)
    if product != "FM-1_729{:d}{:02d}{:d}".format(*map(int, VER[4:].split("."))) or b"FELUCCA-LOADER-1" not in raw or \
            VER.encode() not in Path(pkg).with_suffix(".bin").read_bytes():
        raise SystemExit("not a PAW package")
    sys.path.insert(0, str(M.HERE.parent / "tools"))
    import fm1pkg_make as F                      # the package is of the felucca.bin beside it, not of an older one
    b = Path(pkg).parent
    if F.ufw(F.flash_image((b / "felucca.bin").read_bytes(), F.KEY), (b / "loader" / "ota.bin").read_bytes(), product) != raw:
        raise SystemExit(f"{pkg} was not made from {b / 'felucca.bin'}: build again")
    h = (M.HERE / "index_pkg.html").read_text(encoding="utf-8")
    lib = "\n".join(M.strip_module((M.HERE / f).read_text(encoding="utf-8")) for f in ("fm1pkg.js", "fm1ota.js"))
    h = one(h, "/*LIB*/", lib)
    h = one(h, "/*META*/", json.dumps({"version": VER, "product": product, "sha256": hashlib.sha256(raw).hexdigest(),
                                       "pkg": "data:application/octet-stream;base64," + base64.b64encode(raw).decode()}))
    h = one(h, "`${meta.pkg}: HTTP ${r.status}`", "`HTTP ${r.status}`")
    logo = M.HERE.parent / "assets" / "logo" / "paw-logo.svg"
    h = one(h, "<!--LOGO-->", logo.read_text(encoding="utf-8"))
    h = one(h, "<!--STUDIO_GUIDE-->", "") if "<!--STUDIO_GUIDE-->" in h else h
    i, j = h.index("<style>") + 7, h.index("  * { box-sizing: border-box; }")   # PAW: pink and white
    h = h[:i] + """
  :root { --bg: #fff; --fg: #2a0a19; --dim: #8f4a6b; --tile: #fff0f6; --line: #fad2e2; color-scheme: light;
          --blue: #e0116b; --green: #a31fab; --yellow: #bb4784; --orange: #e0116b; --red: #c8102e; }
""" + h[j:]
    h = one(h, "h1 { font-size: 13px; font-weight: 500; letter-spacing: .12em; text-transform: uppercase; color: var(--dim); margin: 0 0 8px; }",
            "h1 { font-size: 24px; line-height: 1.25; font-weight: 600; letter-spacing: -.02em; margin: 0 0 12px; }")
    h = one(h, "background: var(--orange); color: #000; border: 0;", "background: var(--orange); color: #fff; border: 0;")
    h = one(h, "padding: 16px 0; width: 100%; cursor: pointer; letter-spacing: .08em; text-transform: uppercase; }", "padding: 18px 0; width: 100%; cursor: pointer; }")
    h = one(h, '<meta name="theme-color" content="#000000">', '<meta name="theme-color" content="#ffffff">')
    h = one(h, "width: 220px; height: auto; }", "width: 210px; height: auto; }")
    h = one(h, '  <div class="strip"><i></i><i></i><i></i><i></i></div>\n', '  <div class="strip"><i></i></div>\n')
    h = one(h, "<title>SLOOP installer</title>", "<title>PAW installer</title>")
    h = one(h, "<!--BANNER-->", '<p style="border-left:4px solid var(--orange);padding:4px 12px"><b>Beta, run on a real FM-1 by its maker.</b> '
            "It also passes its tests on a computer. Install at your own risk, and save a backup of your FM-1 first: the companion does it with the SLOOP "
            "or SLOOP TIMELINE you have now, on its Backup (or Song &amp; sections) page. A song made with SLOOP TIMELINE 1.0 or 1.1 "
            "stays on the FM-1 and opens. To go back, install SLOOP again from its own site.</p>")
    h = one(h, "  <h1>Firmware for the M-VAVE FM-1</h1>\n", "")
    h = one(h, "say(`SLOOP ${meta.version}`);", "say(meta.version);")
    h, n = re.subn(r'<p class="lead">.*?</p>', '<p class="lead">A portable audio workstation for the M-VAVE FM-1. A whole song on one timeline: up to eight tracks, clips you move, stretch and copy, '
                   "straight recording, chopped breaks, 200 bars. With your own colour themes. Built on SLOOP, with all of its sounds and effects.</p>", h, flags=re.S)
    assert n == 1
    h, n = re.subn(r'<div class="tiles">.*?\n  </div>\n', '''<div class="tiles">
    <div class="tile" style="--c: var(--blue)"><b>8</b><span>tracks at most, 200 bars</span></div>
    <div class="tile" style="--c: var(--green)"><b>rec</b><span>record straight on, no loop to close</span></div>
    <div class="tile" style="--c: var(--yellow)"><b>26</b><span>themes, and your own on the fm-1</span></div>
    <div class="tile" style="--c: var(--orange)"><b>wav</b><span>mp3, ogg or midi: the whole song as a file</span></div>
  </div>
''', h, flags=re.S)
    assert n == 1
    h, n = re.subn(r'  <a class="ed" href="\.\./editor/".*?</a>\n.*?\n.*?id="app".*?\n', '  <p>Then open <b>PAW Companion.html</b>, the file that came with this one.</p>\n' + TABLE + '  <button id="app" hidden></button>\n', h, flags=re.S)
    assert n == 1
    h = one(h, "SLOOP is based on Felucca by", "PAW by ptolemaea (github.com/ptolemaea) is built on SLOOP 2.8.5 by isod89 (github.com/isod89/sloop-fm1), which is based on Felucca by")
    h, n = re.subn(r"<!--PWA-->.*?<!--/PWA-->", "", h, flags=re.S)
    assert n == 1
    (out / "PAW Installer.html").write_text(h, encoding="utf-8")
    e = M.offline_editor((M.HERE / "editor.html").read_text(encoding="utf-8"))
    e, n = re.subn(r'<a class="dim" href="[^"]*webapp/installer/"[^>]*></a>', "", e)
    assert n == 1
    (out / "PAW Companion.html").write_text(e, encoding="utf-8")
    shutil.copy(pkg, out / f"{VER.lower().replace(' ', '-')}.fwsc")
    for f in sorted(out.iterdir()):
        print(f"{f.stat().st_size:9d}  {f.name}")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(*sys.argv[1:])
