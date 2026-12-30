#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""The tester (web/timeline/tester/) as one page: the protocol of web/editor.html, the sound engine of "Export as", the test songs.
   python3 web/build_tester.py OUT.html [another out.bin of songs ..]        (the songs: tests/tester_songs.c)"""
import base64, gzip, json, sys
from pathlib import Path
W = Path(__file__).resolve().parent
P = W / "timeline"; T = P / "tester"
b64 = lambda d: base64.b64encode(d).decode()
ed = (W / "editor.html").read_text(encoding="utf-8")
lib = ed[ed.index("/*PROTO-BEGIN*/"):ed.index("/*PROTO-END*/")]
ex = (P / "export" / "export.js").read_text(encoding="utf-8")
cut = lambda a, b: ex[ex.index(a):ex.index(b, ex.index(a))]
lib = 'const $ = (id) => document.getElementById(id);\n' + lib + "\n" + cut("const EXP =", "const expSay") + cut("async function expLoad", "/* out of the FM-1") + cut("function expWav", "const EXPF") + cut("const expYield", "const expTime")
song = lambda n: {"img": b64((T / f"{n}.bin").read_bytes()), **({"more": b64((T / f"{n}-x.bin").read_bytes())} if (T / f"{n}-x.bin").exists() else {})}
pics = {f.stem: "data:image/png;base64," + b64(f.read_bytes()) for f in sorted(T.glob("*.png"))}
js = (T / "tester.js").read_text(encoding="utf-8")
js = js.replace("/*IDS*/{}", (T / "ids.json").read_text().strip()).replace("/*SONGS*/{}", json.dumps({n: song(n) for n in ("blank", "heavy")})).replace("/*PICS*/{}", json.dumps(pics))
z = b64(gzip.compress((P / "export" / "engine.wasm").read_bytes(), 9, mtime=0))
h = (T / "tester.html").read_text(encoding="utf-8")
for a, b in (("<!--LOGO-->", (W.parent / "assets/logo/paw-logo.svg").read_text().strip()), ("<!--ENGINE-->", f'<script type="application/wasm" id="x-engine">{z}</script>'), ("/*LIB*/", lib), ("/*TESTER*/", js)):
    assert h.count(a) == 1, a
    h = h.replace(a, b)
out = Path(sys.argv[1]); out.write_text(h, encoding="utf-8")
print(out, len(h))
