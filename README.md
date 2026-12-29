<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo/fableton-logo-dark.svg"><img src="assets/logo/fableton-logo-light.svg" alt="Fableton" width="360"></picture></p>

# Fableton 1.2

Song-writing firmware for the M-VAVE FM-1, by [ptolemaea](https://github.com/ptolemaea). The whole song lies on one timeline of up to eight tracks, and the web companion has a Timeline page, a Theme studio and a Lights page. Called SLOOP TIMELINE until 1.1.

Built on [SLOOP 2.8.5](https://github.com/isod89/sloop-fm1) by isod89, a groovebox made around loops and sections, which is based on [Felucca](https://github.com/hugelton/Felucca) by Leo Kuroshita / Hügelton Instruments. Free and open source, GPL-3.0. Not made by, or connected with, Ableton AG or M-VAVE.

<p align="center"><img src="assets/screens/fableton.png" alt="The timeline on the FM-1 and in the browser, four themes, the lights page" width="720"></p>

**Status: beta.** It builds, and passes its tests on a computer (below). It has not been run on a physical FM-1. Install at your own risk, and save a backup first.

## On the FM-1

| Control | What it does |
| --- | --- |
| SELECT | the cursor along the bars |
| ALGORITHM / PRESETS | the track / its sound |
| KNOB 1 to 4 | MOVE, LENGTH (a clip pulled longer repeats), COPIES, ZOOM (4 to 64 bars, or the whole song) |
| PLAY | from the cursor |
| REC | arms; the first note (or PLAY) starts the take, which goes straight on. REC again ends it (the song plays on), PLAY stops. Pressed while the song plays: records from there |
| SEQ | the notes of the clip under the cursor: piano roll or drum grid. HOME goes back |
| HOME | the mixer and back; while playing, back to the play head. Held: the menu |
| SAVE | tap: save the song. Held: ARRANGE, one edit per white key, named on the screen: COPY PASTE DUPE DELETE, SPLIT MARK < MARK MARK >, LOOP REPEAT INSERT REMOVE, UNDO REDO, +TRACK -TRACK; the knobs are LOOP AT, BARS, SWING, BPM |
| EDIT + OCT- / OCT+ | undo / redo (6 steps) |
| MENU > COLOR | the built-in palettes, then your themes |

## More tracks

A song starts with four tracks: three synths and the drums. **+TRACK** adds a synth track below them, up to eight tracks in all, each with a sound to start from; change it with PRESETS. **-TRACK** takes the selected one out with its clips (tracks 1 to 4 always stay), and UNDO brings it back. The companion's Timeline page has a "+ track" button, and an x on every added track.

What eight tracks share, because the FM-1 has only so much memory and speed:

- Eight synth notes at once in the whole song, as before. When there are more, the oldest quiet ones give way.
- One drum track.
- GRAIN and PHYS sounds on three tracks at most, FM6 and WHEEL counting a quarter each. PRESETS steps over the sounds there is no room for.
- The slicer's STUT on four tracks at most.
- The mixer and MUTE / SOLO show four tracks at a time, round the selected one. The companion's Live page has tracks 1 to 4.
- Added tracks have no MIDI channel of their own; a channel set to play the selected track plays them.

Sounds, effects, arpeggiator, scales, punch-in effects, mixer, samples and USB audio are SLOOP's: see [SLOOP.md](SLOOP.md), the manual of the original, and [its README](SLOOP-README.md).

## The lights

The companion's Lights page sets all of them, and shows the FM-1's lights as they are at that moment: which buttons and keys glow, and how brightly (8 levels); how bright a lit one is; what PLAY does while the song plays; notes and drum hits on the keys; the marks on keys 1, 5, 9 and 13; all dark after 1 to 30 minutes untouched. The FM-1 keeps them by itself once it is stopped. MENU > LIGHTS on the FM-1 has the brightness, the keys and the notes. The FM-1 has one light per key and button, without colours.

## Versions

**1.2:** Fableton, the new name and boot screen. Up to eight tracks. HOT PINK, a white and pink theme. A song, a song file, a backup or a theme made with SLOOP TIMELINE 1.0 or 1.1 opens as it was. (1.1 opens a song of 1.2 too, with its first four tracks.)

**1.1:** the Lights page. A backup made with the companion now also holds the song, the themes and the lights, and can be restored (those made with 1.0 were refused; they open now, but hold no song).

## What is different from SLOOP

- 200 bars on up to eight tracks, 4/4, a 1/16 grid. One sound per track for the whole song.
- Gone: sections A to D, the quick chain, SONG REC, the free take, pattern LEN and DIV per track, the full-screen visualiser.
- One song on the FM-1. The companion saves and opens the others as files, and exports the whole song as MIDI.
- **The song is kept where SLOOP keeps the samples of USR4.** If there are samples there, the FM-1 asks before it replaces them (SAVE twice). USR1 to USR3 are as they were.
- A song of SLOOP 2.8.5 found on the FM-1 is laid out on the timeline once. SLOOP's own projects are only read, never written, so they are still there if you go back.

## Build and test

    python3 tools/build.py                 # the firmware (SLOOP_TIMELINE=0 builds SLOOP 2.8.5 as it was)
    python3 web/build_timeline.py          # web/timeline/* into web/editor.html
    python3 web/make_fableton.py build/felucca.fwsc OUT     # the installer and the companion as single files
    sh tests/run_timeline.sh               # engine, UI with a simulated flash, companion in Chromium against the firmware code

New files: `firmware/src/timeline.c` (engine), `ui_timeline.c`, `tl_store.c`, `themes.c`, `editor_tl.c` (protocol, documented at its top), `web/timeline/`. Everything else is behind `SLOOP_TIMELINE`.

The letters of the logo and the boot screen: [Manrope](https://github.com/sharanda/manrope) (SIL OFL 1.1), drawn by `tools/gen_splash.py`.
