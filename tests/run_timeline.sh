#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-only
# PAW's own tests (SLOOP TIMELINE until 1.1) (from the repo root, after a build): the engine, the whole UI with a simulated flash, the
# companion's formats, the companion in Chromium against the firmware's code.   sh tests/run_timeline.sh
set -e
cd "$(dirname "$0")/.."
O=build/host; mkdir -p $O
S="-O1 -g -w -fsanitize=address,undefined -fno-sanitize=shift-base,signed-integer-overflow,alignment -Ibuild/gen -Ifirmware/src -Ifirmware/hal"
CC=${CC:-cc}
$CC $S -DSLOOP_TIMELINE=1 -o $O/timeline_test tests/timeline_test.c -lm; $O/timeline_test
$CC $S -o $O/timeline_ui_test tests/timeline_ui_test.c -lm; $O/timeline_ui_test $O
$CC $S -o $O/chop_test tests/chop_test.c -lm; $O/chop_test $O
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/rec_loop_test tests/rec_loop_test.c -lm; $O/rec_loop_test
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/chord_rec_test tests/chord_rec_test.c -lm; $O/chord_rec_test
$CC $S -o $O/note_move_test tests/note_move_test.c -lm; $O/note_move_test
$CC $S -o $O/sig_test tests/sig_test.c -lm; $O/sig_test $O
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/tracks_test tests/tracks_test.c -lm; $O/tracks_test 60
$CC $S -fno-sanitize-recover=undefined -fno-sanitize=bounds,object-size -o $O/ed_tl_fuzz tests/ed_tl_fuzz.c -lm; $O/ed_tl_fuzz 30000
$CC -O1 -w -o $O/audio_late_test tests/audio_late_test.c -lm; $O/audio_late_test
$CC $S -o $O/splash_view tests/splash_view.c -lm; $O/splash_view $O
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/tl_split_test tests/tl_split_test.c -lm -lpthread; $O/tl_split_test
$CC $S -fno-sanitize-recover=undefined -fno-sanitize=bounds,object-size -o $O/tl_host tests/tl_host.c -lm    # (bounds: the samples in the flash are read by their distance from SMP_DATA)
$CC -O2 -w -Ibuild/gen -Ifirmware/src -Ifirmware/hal -o $O/export_ref tests/export_ref.c -lm
python3 web/build_timeline.py
node web/timeline/test_core.mjs
node web/timeline/test_e2e.mjs $O
node web/timeline/test_breaks.mjs $O
node web/timeline/test_export.mjs $O
# the tester (web/timeline/tester/), its fourteen checks against the firmware's code with notes and sound: about four minutes. TESTER=1 sh tests/run_timeline.sh
if [ -n "$TESTER" ]; then
  R="-O2 -w -U_FORTIFY_SOURCE -D_FORTIFY_SOURCE=0 -Ibuild/gen -Ifirmware/src -Ifirmware/hal"
  $CC $R -o $O/tester_songs tests/tester_songs.c -lm; $O/tester_songs web/timeline/tester
  $CC $R -o $O/tl_host_rt tests/tl_host.c -lm
  python3 web/build_tester.py $O/tester.html
  E1=4 E4=1 node web/timeline/tester/test_tester.mjs $O/tester.html $O/tl_host_rt $O/tester
fi
echo "ALL PAW TESTS PASSED"
