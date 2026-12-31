#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
"""The Firmware Hub's checks (web/timeline/hubcheck/) as one page, with the three packages it installs:
   python3 web/build_hubcheck.py paw-1.4.3.fwsc FM1_OPEN OUT.html
   FM1_OPEN: a clone of github.com/m-vave/fm1_open (the official V15 and its Apache-2.0 licence)"""
import base64, gzip, hashlib, html, json, re, sys
from pathlib import Path
W = Path(__file__).resolve().parent
sys.path.insert(0, str(W))
import make_site as M
V15 = "db1642b2b6fa5c2cccb11ffd13878068bb28601678d3644049f99dc40e7edb8a"      # fm1pkg.js STOCK_V15_SHA256


def main(paw, fm1open, out):
    paw, fm1open = Path(paw), Path(fm1open)
    raw = {"paw": paw.read_bytes(), "sloop": (W.parent / "docs/firmware/sloop-2.8.5.fwsc").read_bytes(), "v15": (fm1open / "sdk/firmware/FM-1_015.fwsc").read_bytes()}
    ver = re.fullmatch(r"paw-(\d+\.\d+\.\d+)\.fwsc", paw.name)[1]
    names = {"paw": ("PAW " + ver, paw.name), "sloop": ("SLOOP 2.8.5", "sloop-2.8.5.fwsc"), "v15": ("FM-1 V15", "FM-1_015.fwsc")}
    pkg = {k: {"name": names[k][0], "id": M.product_of(b), "sha": hashlib.sha256(b).hexdigest(), "file": names[k][1]} for k, b in raw.items()}
    a, b, c = map(int, ver.split("."))
    assert pkg["paw"]["id"] == f"FM-1_729{a}{b:02d}{c}" and pkg["sloop"]["id"] == "FM-1_900" and pkg["v15"]["sha"] == V15, pkg
    third = (fm1open / "THIRD_PARTY.md").read_text(encoding="utf-8")
    lic = re.search(r"[ ]+Apache License\n[ ]+Version 2\.0, January 2004.*?END OF TERMS AND CONDITIONS", third, re.S)[0]
    mod = lambda f: re.sub(r"^export (?=const|class|function|async)", "", (W / f).read_text(encoding="utf-8"), flags=re.M)
    js = (W / "timeline/hubcheck/hubcheck.js").read_text(encoding="utf-8").replace("/*PKG*/{}", json.dumps(pkg))
    h = (W / "timeline/hubcheck/hubcheck.html").read_text(encoding="utf-8")
    tags = "\n".join(f'<script type="application/gzip" id="p-{k}">{base64.b64encode(gzip.compress(b, 9, mtime=0)).decode()}</script>' for k, b in raw.items())
    logo = (W.parent / "assets/logo/paw-logo.svg").read_text(encoding="utf-8").strip().replace("#ff2484", "#d90f66")
    for x, y in (("<!--LOGO-->", logo), ("<!--APACHE-->", html.escape(lic)), ("<!--PACKAGES-->", tags), ("/*UPDATE*/", mod("fm1ota.js") + mod("fm1pkg.js")), ("/*HUBCHECK*/", js)):
        assert h.count(x) == 1, x
        h = h.replace(x, y)
    Path(out).write_text(h, encoding="utf-8")
    print(out, len(h))


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit(__doc__)
    main(*sys.argv[1:])
