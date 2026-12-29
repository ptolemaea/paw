# SLOOP TIMELINE 1.1

A modified version of [SLOOP 2.8.5](https://github.com/isod89/sloop-fm1) (GPL-3.0, based on Felucca by Leo Kuroshita / Hügelton Instruments) for the M-VAVE FM-1. SLOOP is built around loops and sections; here the whole song lies on one timeline, and the web companion has a Timeline page and a Theme studio.

<p align="center"><img src="assets/screens/timeline.png" alt="The timeline on the FM-1 and in the browser, four themes, the lights page" width="720"></p>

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
| SAVE | tap: save the song. Held: ARRANGE, one edit per white key, named on the screen: COPY PASTE DUPE DELETE, SPLIT MARK < MARK MARK >, LOOP REPEAT INSERT REMOVE, UNDO REDO START END; the knobs are LOOP AT, BARS, SWING, BPM |
| EDIT + OCT- / OCT+ | undo / redo (6 steps) |
| MENU > COLOR | the built-in palettes, then your themes |

Sounds, effects, arpeggiator, scales, punch-in effects, mixer, samples and USB audio are SLOOP's: see [SLOOP.md](SLOOP.md).

## The lights

The companion's Lights page sets all of them, and shows the FM-1's lights as they are at that moment: which buttons and keys glow, and how brightly (8 levels); how bright a lit one is; what PLAY does while the song plays; notes and drum hits on the keys; the marks on keys 1, 5, 9 and 13; all dark after 1 to 30 minutes untouched. The FM-1 keeps them by itself once it is stopped. MENU > LIGHTS on the FM-1 has the brightness, the keys and the notes. The FM-1 has one light per key and button, without colours.

**1.1:** the Lights page. A backup made with the companion now also holds the song, the themes and the lights, and can be restored (those made with 1.0 were refused; they open now, but hold no song).

## What is different from SLOOP

- 200 bars on four tracks, 4/4, a 1/16 grid. One sound per track for the whole song.
- Gone: sections A to D, the quick chain, SONG REC, the free take, pattern LEN and DIV per track, the full-screen visualiser.
- One song on the FM-1. The companion saves and opens the others as files, and exports the whole song as MIDI.
- **The song is kept where SLOOP keeps the samples of USR4.** If there are samples there, the FM-1 asks before it replaces them (SAVE twice). USR1 to USR3 are as they were.
- A song of SLOOP 2.8.5 found on the FM-1 is laid out on the timeline once. SLOOP's own projects are only read, never written, so they are still there if you go back.

## Build and test

    python3 tools/build.py                 # the firmware (SLOOP_TIMELINE=0 builds SLOOP 2.8.5 as it was)
    python3 web/build_timeline.py          # web/timeline/* into web/editor.html
    python3 web/make_timeline.py build/felucca.fwsc OUT     # the installer and the companion as single files
    sh tests/run_timeline.sh               # engine, UI with a simulated flash, companion in Chromium against the firmware code

New files: `firmware/src/timeline.c` (engine), `ui_timeline.c`, `tl_store.c`, `themes.c`, `editor_tl.c` (protocol, documented at its top), `web/timeline/`. Everything else is behind `SLOOP_TIMELINE`.
