# PAW for RemoteFM1

`paw-1.4.2.rfm1` is this source built with [FM1VST](https://github.com/Quixotic7/FM1VST), commit `a0eee0f` of the branch `rfm1-manager`, and the glue in `paw-fm1vst.patch` (GPL-3.0-only): FM1VST's glue for SLOOP, with PAW's timeline, themes and lights.

1. In a clone of FM1VST at that commit: `git apply paw-fm1vst.patch`, and put PAW's repository at `cores/paw`.
2. `cmake -S . -B build-rfm1 -DFM1_RFM1_ONLY=ON -DFM1_ONLY_CORES=paw`
3. `cmake --build build-rfm1 --target rfm1_paw rfm1_run`

The file is `build-rfm1/rfm1/paw-1.4.2.rfm1`. It was built with Emscripten 4.0.9; FM1VST's own tested version is 6.0.13.
