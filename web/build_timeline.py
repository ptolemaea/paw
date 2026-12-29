#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""Put SLOOP TIMELINE's pages (web/timeline/) into the editor: web/editor.html is SLOOP 2.8.5's, patched in place once.
   python3 web/build_timeline.py        (again after a change in web/timeline/)"""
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
    s = s.replace("<title>SLOOP Editor</title>", "<title>SLOOP TIMELINE companion</title>", 1).replace("      <span>editor</span>\n", "      <span>timeline</span>\n", 1)
    s = s.replace("<footer>SLOOP, based on Felucca", "<footer>SLOOP TIMELINE, a modified version of SLOOP 2.8.5 by isod89, based on Felucca", 1)
if "tlBackup(arc)" not in s:                         # 1.1: the Lights page; the song, the themes and the lights in a backup
    one = lambda a, b: s.replace(a, b, 1) if s.count(a) == 1 else (_ for _ in ()).throw(SystemExit("not once: " + a[:60]))
    s = one('      <button role="tab" data-tab="theme"', '      <button role="tab" data-tab="lights" data-t="tabLights" data-ic="symbol_pan"></button>\n      <button role="tab" data-tab="theme"')
    s = one('"settings", "theme"];', '"settings", "lights", "theme"];')
    s = one('  tlShow();                                            /* SLOOP TIMELINE */', '  tlShow(); liShow();                                  /* SLOOP TIMELINE */')
    s = one('tabTimeline: "Timeline",', 'tabTimeline: "Timeline", tabLights: "Lights", tlBkHelp: "Everything on the FM-1 in one file: the song with its sounds, your themes and lights, the user presets, the FM6 patch bank, the samples and the settings. Restoring it replaces all of these.",')
    s = one('tabTimeline: "タイムライン",', 'tabTimeline: "タイムライン", tabLights: "ライト", tlBkHelp: "FM-1 のすべてを 1 つのファイルに: ソング、テーマ、ライト、ユーザープリセット、FM6 パッチ、サンプル、設定。復元するとこれらが置き換わります。",')
    s = one("    case 79: return a[0] === args[0] &&", "    case 80: return a[0] === args[0];   /* LEDS */\n    case 79: return a[0] === args[0] &&")
    s = one("if (!m.has(0) || !m.has(1))", "if (!(m.has(0) || file.timeline || / TL \\d/.test(file.firmware || \"\")) || !m.has(1))")
    s = one('dev.info, bkProgress("bkSaving"));\n    download(', 'dev.info, bkProgress("bkSaving"));\n    await tlBackup(arc);\n    download(')
    s = one("file = JSON.parse(await f.text()); backupObjects(file); }", "file = JSON.parse(await f.text()); backupObjects(file); tlBackupCheck(file); }")
    s = one('await backupRestore(rq, file, bkProgress("bkRestoring"));', 'await backupRestore(rq, file, bkProgress("bkRestoring"));\n      await tlRestore(file);')
s = block("CSS", r("style.css"), s, "</style>", False)
s = block("MARKUP", r("markup.html"), s, "    <!-- 2.7: LIVE, the FM-1 under the hands", False)
s = block("THEME", r("theme.html"), s, "    <footer>SLOOP TIMELINE", False)
s = block("LIGHTS", r("lights.html"), s, "<!--TL-THEME-BEGIN-->", False)
s = block("CORE", r("core.js"), s, "/*PROTO-END*/", False)
s = block("PAGE", r("page.js") + r("studio.js") + r("lights.js"), s, "/* (SLOOP TIMELINE: the Theme studio is in web/timeline/studio.js) */")
f.write_text(s, encoding="utf-8")
print("web/editor.html:", len(s), "bytes")
