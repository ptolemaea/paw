#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# The FM-1's code as WebAssembly for the companion's "Export as" (engine.c), after python3 tools/build.py (it needs build/gen).
#   pip install ziglang==0.17.1;  sh web/timeline/export/build.sh        then python3 web/build_timeline.py
set -e
cd "$(dirname "$0")/../../.."
python3 -m ziglang cc -target wasm32-wasi -mexec-model=reactor -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal \
    -Iweb/timeline/export/shim -Wl,--strip-all -o web/timeline/export/engine.wasm web/timeline/export/engine.c -lm
ls -l web/timeline/export/engine.wasm
