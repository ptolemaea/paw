#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""PAW's website, https://ptolemaea.github.io/paw/ (the branch gh-pages), from web/site/:
     web/make_pages.py build/felucca.fwsc paw-1.4.2.rfm1 OUT_DIR
   The page, its Install button's firmware (checked against firmware.json), the demo (the .rfm1), the companion and the guide.
   --preview keeps the song form in, even without its key."""
import hashlib
import json
import re
import shutil
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
import make_paw as P
import make_site as M


def main(pkg, rfm1, out):
    out, raw, site = Path(out), Path(pkg).read_bytes(), M.HERE / "site"
    ver, product = P.VER.removeprefix("PAW "), M.product_of(raw)
    tmp = out.with_name(out.name + ".paw")
    P.main(pkg, tmp)                                 # its checks, and the companion as one file
    if f'"version": "{ver}"' not in Path(rfm1).read_bytes().decode("latin-1") and f'"version":"{ver}"' not in Path(rfm1).read_bytes().decode("latin-1"):
        raise SystemExit(f"{rfm1} is not PAW {ver}")
    shutil.rmtree(out, ignore_errors=True)
    shutil.copytree(site, out)
    h = (site / "index.html").read_text(encoding="utf-8")
    logo = (M.HERE.parent / "assets/logo/paw-logo.svg").read_text(encoding="utf-8")
    h = P.one(P.one(h, "<!--LOGO-->", logo.replace("#ff2484", "#d90f66").replace('role="img" aria-label="PAW"', 'aria-hidden="true"')), "<!--VER-->", ver)
    if not re.search(r'^const KEY = "[0-9a-f-]{36}";', (site / "song.js").read_text(encoding="utf-8"), re.M) and "--preview" not in sys.argv:
        h = re.sub(r"<!--SONG-->.*?<!--/SONG-->", "", h, flags=re.S)      # no key yet: no form
        (out / "song.js").unlink()
        print("no song form: web/site/song.js has no KEY")
    i, j = h.index("<body>"), h.index("<dialog")        # the two names never broken at their hyphen
    h = h[:i] + re.sub(r">([^<>{}]+)<", lambda m: ">" + re.sub(r"M-VAVE|FM-1\b", r'<span class="n">\g<0></span>', m[1]) + "<", h[i:j]) + h[j:]
    (out / "index.html").write_text(h, encoding="utf-8")
    name = f"paw-{ver}.fwsc"
    (out / name).write_bytes(raw)
    (out / "firmware.json").write_text(json.dumps({"version": ver, "product": product, "file": name, "sha256": hashlib.sha256(raw).hexdigest()}) + "\n")
    shutil.copy(rfm1, out / "paw.wasm")
    for f in ("fm1ota.js", "fm1pkg.js"):
        shutil.copy(M.HERE / f, out / f)
    (out / "companion").mkdir()
    shutil.move(tmp / "PAW Companion.html", out / "companion/index.html")
    shutil.rmtree(tmp)
    shutil.copy(M.HERE.parent / "download/PAW-User-Guide.pdf", out / "PAW-User-Guide.pdf")
    shutil.copy(M.HERE.parent / "LICENSE", out / "LICENSE")
    (out / ".nojekyll").write_text("")
    (out / "README.md").write_text(f"The website of [PAW](https://github.com/ptolemaea/paw) {ver}, made by `web/make_pages.py` from the main branch. GPL-3.0-only.\n")
    print(sum(f.stat().st_size for f in out.rglob("*") if f.is_file()), "bytes in", out)


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if a != "--preview"]
    if len(args) != 3:
        sys.exit(__doc__)
    main(*args)
