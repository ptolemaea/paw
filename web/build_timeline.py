#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Put PAW's pages (web/timeline/) into the editor: web/editor.html is SLOOP 2.8.5's, patched in place once.
   python3 web/build_timeline.py        (again after a change in web/timeline/)"""
import base64
import gzip
import re
from pathlib import Path
W = Path(__file__).resolve().parent
P = W / "timeline"
f = W / "editor.html"
s = f.read_text(encoding="utf-8")


def block(name, body, s, at=None, after=True):
    a, b = f"TL-{name}-BEGIN", f"TL-{name}-END"
    pre, post = ("/*", "*/") if name in ("CSS", "CORE", "PAGE") else ("<!--", "-->")
    new = f"{pre}{a}{post}\n{body.rstrip()}\n{pre}{b}{post}"
    m = re.search(re.escape(pre + a + post) + r".*?" + re.escape(pre + b + post), s, re.S)
    if m:
        return s[:m.start()] + new + s[m.end():]
    i = s.index(at)
    i = i + len(at) if after else i
    return s[:i] + "\n" + new + "\n" + s[i:]


r = lambda n: (P / n).read_text(encoding="utf-8")
if "TL-CSS-BEGIN" not in s:                          # the first time: SLOOP's Theme page out, the tabs, the hooks
    i = s.index('    <section class="panel" id="p-theme"'); j = s.index("    </section>", i) + len("    </section>\n")
    s = s[:i] + s[j:]
    i = s.index("/* ---- SLOOP 2.7: the THEME page (firmware v11"); j = s.index("/* ----", i + 10)
    s = s[:i] + "/* (SLOOP TIMELINE: the Theme studio is in web/timeline/studio.js) */\n" + s[j:]
    s = s.replace('      <button role="tab" data-tab="live"', '      <button role="tab" data-tab="timeline" data-t="tabTimeline" data-ic="symbol_grid"></button>\n      <button role="tab" data-tab="live"', 1)
    s = s.replace('const TABS = ["live",', 'const TABS = ["timeline", "live",', 1)
    s = s.replace('  if (want === "live" && ready) lvShow(); else lvHide();', '  tlShow();                                            /* SLOOP TIMELINE */\n  if (want === "live" && ready) lvShow(); else lvHide();', 1)
    s = s.replace("    case CMD.LIVE: return a[0] === args[0];\n    default: return true;", "    case CMD.LIVE: return a[0] === args[0];\n    case 78: return a[0] === args[0] && ([1].includes(args[0]) ? a[1] === args[1] : args[0] === 2 ? a[1] === args[1] && a[2] === args[2] : true);   /* TL */\n    case 79: return a[0] === args[0] && (args[0] !== 1 || a[1] === args[1]);   /* THEMES */\n    default: return true;", 1)
    s = s.replace('    tabTheme: "Theme",', '    tabTimeline: "Timeline", tabBackup: "Backup",\n    tabTheme: "Themes",', 1).replace('    tabTheme: "テーマ",', '    tabTimeline: "タイムライン", tabBackup: "バックアップ",\n    tabTheme: "テーマ",', 1)
    s = s.replace('  return "sound";\n})();\nconst hasTracks', '  return "timeline";\n})();\nconst hasTracks', 1)
    s = s.replace("async function lvTap(layer, w) {", "async function lvTap(layer, w) { if (tlOk() && layer === LIVE.LY_SONG) return;   /* (SLOOP TIMELINE: those keys are ARRANGE) */", 1)
    s = s.replace("const lvSongNext = () => {", "const lvSongNext = () => { if (tlOk()) return;", 1)
    s = s.replace('const TAB_KEY = "felucca-editor-tab";', 'const TAB_KEY = "sloop-timeline-tab";', 1)
    s = s.replace("  const newest = Math.max(0, ...[0, 2, 3, 4, 5]", "  if (info.proto >= 13) for (const id of [0, 2, 3, 4, 5, 35]) m.delete(id);   /* SLOOP TIMELINE: no projects, USR4 holds the song */\n  const newest = Math.max(0, ...[0, 2, 3, 4, 5]", 1)
    s = s.replace("<title>SLOOP Editor</title>", "<title>PAW companion</title>", 1).replace("      <span>editor</span>\n", "      <span>companion</span>\n", 1)
    s = s.replace("<footer>SLOOP, based on Felucca", "<footer>PAW by ptolemaea, built on SLOOP 2.8.5 by isod89, which is based on Felucca", 1)
if "tlBackup(arc)" not in s:                         # 1.1: the Lights page; the song, the themes and the lights in a backup
    one = lambda a, b: s.replace(a, b, 1) if s.count(a) == 1 else (_ for _ in ()).throw(SystemExit("not once: " + a[:60]))
    s = one('      <button role="tab" data-tab="theme"', '      <button role="tab" data-tab="lights" data-t="tabLights" data-ic="symbol_pan"></button>\n      <button role="tab" data-tab="theme"')
    s = one('"settings", "theme"];', '"settings", "lights", "theme"];')
    s = one('  tlShow();                                            /* SLOOP TIMELINE */', '  tlShow(); liShow();                                  /* SLOOP TIMELINE */')
    s = one('tabTimeline: "Timeline",', 'tabTimeline: "Timeline", tabLights: "Lights", tlBkHelp: "Everything on the FM-1 in one file: the song with its sounds, your themes and lights, the user presets, the FM6 patch bank, the samples and the settings. Restoring it replaces all of these.",')
    s = one('tabTimeline: "タイムライン",', 'tabTimeline: "タイムライン", tabLights: "ライト", tlBkHelp: "FM-1 のすべてを 1 つのファイルに: ソング、テーマ、ライト、ユーザープリセット、FM6 パッチ、サンプル、設定。復元するとこれらが置き換わります。",')
    s = one("    case 79: return a[0] === args[0] &&", "    case 80: return a[0] === args[0];   /* LEDS */\n    case 79: return a[0] === args[0] &&")
    s = one("if (!m.has(0) || !m.has(1))", "if (!(m.has(0) || file.timeline || / TL \\d|FABLETON|PAW/.test(file.firmware || \"\")) || !m.has(1))")
    s = one('dev.info, bkProgress("bkSaving"));\n    download(', 'dev.info, bkProgress("bkSaving"));\n    await tlBackup(arc);\n    download(')
    s = one("file = JSON.parse(await f.text()); backupObjects(file); }", "file = JSON.parse(await f.text()); backupObjects(file); tlBackupCheck(file); }")
    s = one('await backupRestore(rq, file, bkProgress("bkRestoring"));', 'await backupRestore(rq, file, bkProgress("bkRestoring"));\n      await tlRestore(file);')
if "tlBarIds" not in s:                              # 1.3, PAW: its name; the track bar and the Sound pages know tracks 5 to 8
    one = lambda a, b: s.replace(a, b, 1) if s.count(a) == 1 else (_ for _ in ()).throw(SystemExit("not once: " + a[:60]))
    i = s.index('      <svg viewBox="44 24 572 186"'); j = s.index("</svg>", i) + len("</svg>\n")
    s = s[:i] + "      " + (W.parent / "assets" / "logo" / "paw-logo.svg").read_text().strip().replace("<svg ", '<svg class="paw" ') + "\n" + s[j:]
    s = one('<a class="brand" href="#sound" aria-label="SLOOP">', '<a class="brand" href="#timeline" aria-label="PAW">')
    for a, b in (('nodevice: "SLOOP not found.', 'nodevice: "PAW not found.'), ('nodevice: "SLOOP が', 'nodevice: "PAW が'), ('installer: "SLOOP installer"', 'installer: "PAW installer"'),
                 ('installer: "SLOOP インストーラー"', 'installer: "PAW インストーラー"'), ("`SLOOP-backup-", "`PAW-backup-"), ("`SLOOP-live-", "`PAW-live-"),
                 ("`sloop-track${tr + 1}.mid`", "`paw-track${tr + 1}.mid`"), ("name: `SLOOP track ", "name: `PAW track ")):
        s = one(a, b)
    s = one("  const ntrk = hasTracks() ? dev.info.ntrk : 0;\n  if (box.children.length !== ntrk || box.dataset.lang !== lang) {\n    box.dataset.lang = lang;",
            "  const ntrk = hasTracks() ? dev.info.ntrk : 0, ids = tlBarIds(ntrk);\n  if (box.dataset.ids !== ids.join() || box.dataset.lang !== lang) {\n    box.dataset.lang = lang; box.dataset.ids = ids.join();")
    s = one("...Array.from({ length: ntrk }, (_, i) => el(\"button\", { type: \"button\", \"data-i\": i, style: `--c:${TCOL[i % 4]}`,\n      onclick: () => selectTrack(i) }, el(\"span\", { class: \"no\", text: String(i + 1) })",
            "...ids.map((i, row) => el(\"button\", { type: \"button\", \"data-i\": i, style: `--c:${tlBarCol(i)}`,\n      onclick: () => selectTrack(i) }, el(\"span\", { class: \"no\", text: String(row + 1) })")
    s = one("const i = +b.dataset.i, x = dev.mix && dev.mix.tracks[i];\n    b.setAttribute", "const i = +b.dataset.i, x = (dev.mix && dev.mix.tracks[i]) || (dev.tks || [])[i];\n    b.setAttribute")
    s = one('    b.title = `${t("track")} ${i + 1}`;', '    b.title = `${t("track")} ${ids.indexOf(i) + 1}`;')
    s = one('setProperty("--trk", TCOL[(dev.sel || 0) % 4]);\n  renderPreview', 'setProperty("--trk", tlBarCol(dev.sel || 0));\n  renderPreview')
    s = one("    LV.target = dev.sel ?? 0;", "    LV.target = dev.sel < 4 ? dev.sel : 0;               /* (this page has tracks 1 to 4) */")
    s = one("  d.mix = m;\n  if (m.sel", "  d.mix = m;\n  if (tlHas8()) await tlReadMix();\n  if (m.sel")
if 'data-tab="breaks"' not in s:                     # 1.3: the Breaks page
    one = lambda a, b: s.replace(a, b, 1) if s.count(a) == 1 else (_ for _ in ()).throw(SystemExit("not once: " + a[:60]))
    s = one('      <button role="tab" data-tab="samples"', '      <button role="tab" data-tab="breaks" data-t="tabBreaks" data-ic="symbol_drum"></button>\n      <button role="tab" data-tab="samples"')
    s = one('"song", "library", "samples",', '"song", "library", "breaks", "samples",')
    s = one('tlShow(); liShow(); ', 'tlShow(); liShow(); brShow(); ')
    s = one('tabTimeline: "Timeline",', 'tabTimeline: "Timeline", tabBreaks: "Breaks",')
    s = one('tabTimeline: "タイムライン",', 'tabTimeline: "タイムライン", tabBreaks: "ブレイク",')
    s = one("async function smpUpload(k, prog, ask = true, d = smpDraft[k]) {", "async function smpUpload(k, prog, ask = true, d = smpDraft[k], made = null) {")
    s = one("  try { built = buildSlot(d.name,", "  try { built = made || buildSlot(d.name,")
if "Not a SLOOP backup" in s:                       # what the companion says of itself
    assert s.count('$("version").textContent = d.info.version;') == 1
    s = s.replace('$("version").textContent = d.info.version;', '$("version").textContent = d.info.version.replace(/^FELUCCA (?=PAW)/, "");')
    for a, b in (("Not a SLOOP song file", "Not a song file"), ("Not a SLOOP playlist", "Not a playlist"), ("Not a SLOOP backup, or damaged: ", "Not a PAW or SLOOP backup, or damaged: "),
                 ("This backup comes from a newer SLOOP: update", "This backup comes from a newer version: update")):
        assert s.count(a) == 1, a
        s = s.replace(a, b)
for o, n in (("Four slots (USR1–USR4) of about 7 s each.", "Three slots (USR1 to USR3) of about 7 s each; SLOOP has a fourth, where PAW keeps the song."), ("Select USR1–USR4 with SET", "Select USR1 to USR3 with SET"),
             ("Download the editor (offline on a computer: open it in Chrome or Edge)", "Download the companion (offline on a computer: open it in Chrome or Edge)")):
    if n not in s:
        assert s.count(o) == 1, o
        s = s.replace(o, n)
if '["PAW", [[64' not in s:                         # the FM-1's sixth palette, the default (gfx.c)
    a = "[186, 186, 186], [226, 226, 226]]]],"
    assert s.count(a) == 1
    s = s.replace(a, '[186, 186, 186], [226, 226, 226]]],\n    ["PAW", [[64, 14, 40], [112, 30, 72], [190, 84, 136], [240, 150, 192], [255, 222, 236]]]],')
if "--on:" not in s:                                # PAW: pink and white; #000, the text on a colour, is a token
    one = lambda a, b: s.replace(a, b, 1) if s.count(a) == 1 else (_ for _ in ()).throw(SystemExit("not once: " + a[:60]))
    s = one("--bg: #000; --s1: #0b0b0e; --s2: #1a1a1e; --s3: #36363c; --line: #232329; --dim: #76767e; --fg2: #c4c4cc; --fg: #f2f2f2;",
            "--bg: #fff; --s1: #fff5f9; --s2: #ffe4ef; --s3: #f3adca; --line: #fad2e2; --dim: #8f4a6b; --fg2: #5a2440; --fg: #2a0a19;")
    s = one("--red: #ff2c34; --t1: #287cff; --t2: #1ecc70; --t3: #ffc618; --t4: #ff621a; --trk: var(--t1);",
            "--red: #c8102e; --t1: #e0116b; --t2: #8a1650; --t3: #bb4784; --t4: #a31fab; --on: #fff; --trk: var(--t1);")
    s = one("    color-scheme: dark;\n", "    color-scheme: light;\n")
    s = one('<meta name="theme-color" content="#000000">', '<meta name="theme-color" content="#ffffff">')
    i, j = s.index("<style>"), s.index("</style>")
    s = s[:i] + re.sub(r"#000\b", "var(--on)", s[i:j]) + s[j:]
s = block("CSS", r("style.css"), s, "</style>", False)
s = block("MARKUP", r("markup.html"), s, "    <!-- 2.7: LIVE, the FM-1 under the hands", False)
s = block("THEME", r("theme.html"), s, "    <footer>PAW", False)
s = block("BREAKS", r("breaks.html"), s, '    <section class="panel" id="p-samples"', False)
s = block("LIGHTS", r("lights.html"), s, "<!--TL-THEME-BEGIN-->", False)
lib = [("TAPE", "tape", 140, 2), ("OLDSKOOL", "oldskool", 159.56, 2), ("JUNGLE", "jungle", 175, 2)]
lib = "const BRK_LIB = [\n" + "".join(f'  {{ name: "{n}", bpm: {b}, bars: {k}, data: "{base64.b64encode((P / "breaks" / (f_ + ".flac")).read_bytes()).decode()}" }},\n' for n, f_, b, k in lib) + "];"
s = block("CORE", r("core.js").replace("/*BRK-LIB*/", lib), s, "/*PROTO-END*/", False)
s = block("PAGE", r("page.js") + r("studio.js") + r("lights.js") + r("breaks.js") + "(() => {\n" + r("export/enc/encoder.min.js").strip() + "\n})();\n" + r("export/export.js"), s, "/* (SLOOP TIMELINE: the Theme studio is in web/timeline/studio.js) */")
z64 = lambda n: base64.b64encode(gzip.compress((P / "export" / n).read_bytes(), 9, mtime=0)).decode()   # (unpacked when first used)
s = block("EXPORT", "<!-- Export as: the FM-1's code (GPL-3.0-only), LAME (LGPL-2.0-or-later) and libvorbis / libogg (BSD), see LICENSING.md -->\n" +
          "\n".join(f'<script type="application/wasm" id="{i}">{z64(n)}</script>' for i, n in (("x-engine", "engine.wasm"), ("x-mp3", "enc/mp3.wasm"), ("x-ogg", "enc/ogg.wasm"))),
          s, "<script>", False)
f.write_text(s, encoding="utf-8")
print("web/editor.html:", len(s), "bytes")
