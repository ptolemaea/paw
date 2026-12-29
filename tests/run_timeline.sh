#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# Fableton's own tests (SLOOP TIMELINE until 1.1) (from the repo root, after a build): the engine, the whole UI with a simulated flash, the
# companion's formats, the companion in Chromium against the firmware's code.   sh tests/run_timeline.sh
set -e
cd "$(dirname "$0")/.."
O=build/host; mkdir -p $O
S="-O1 -g -w -fsanitize=address,undefined -fno-sanitize=shift-base,signed-integer-overflow,alignment -Ibuild/gen -Ifirmware/src -Ifirmware/hal"
CC=${CC:-cc}
$CC $S -DSLOOP_TIMELINE=1 -o $O/timeline_test tests/timeline_test.c -lm; $O/timeline_test
$CC $S -o $O/timeline_ui_test tests/timeline_ui_test.c -lm; $O/timeline_ui_test $O
$CC $S -o $O/chop_test tests/chop_test.c -lm; $O/chop_test $O
$CC $S -o $O/splash_view tests/splash_view.c -lm; $O/splash_view $O
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/tl_split_test tests/tl_split_test.c -lm -lpthread; $O/tl_split_test
$CC $S -fno-sanitize-recover=undefined -o $O/tl_host tests/tl_host.c -lm
python3 web/build_timeline.py
node web/timeline/test_core.mjs
node web/timeline/test_e2e.mjs $O
node web/timeline/test_breaks.mjs $O
echo "ALL FABLETON TESTS PASSED"
