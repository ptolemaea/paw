<p align="center"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/logo/paw-logo-dark.svg"><img src="assets/logo/paw-logo-light.svg" alt="PAW" width="300"></picture></p>

# PAW 1.4.3, a portable audio workstation

Song-writing firmware for the M-VAVE FM-1, by [ptolemaea](https://github.com/ptolemaea). The whole song lies on one timeline of up to eight tracks. Move, stretch and copy clips with the knobs, record straight on, chop breaks, and finish the song in the web companion. Export it as WAV, MP3, OGG or MIDI. Free and open source, GPL-3.0.

**[Website](https://ptolemaea.github.io/paw/)** (hear PAW and install it from your browser) · **[Discord](https://discord.gg/dFP7rqcmgr)** · **[User guide](download/PAW-User-Guide.pdf)**

<p align="center"><img src="assets/screens/paw.png" alt="PAW: the timeline on the FM-1 and in the browser, Export as, a break cut into slices, the themes, and what comes from SLOOP" width="720"></p>

**Status: beta.** ptolemaea has run it on a real FM-1, and it passes its tests on a computer (below). Install at your own risk, and save a backup first.

## Install

**From the website:** save a backup with the [companion](https://ptolemaea.github.io/paw/companion/) and close it. Then open [ptolemaea.github.io/paw](https://ptolemaea.github.io/paw/) in Chrome or Edge on a computer, connect the FM-1 by USB and press **Install PAW**.

**From the files:**

1. Download [PAW-1.4.3.zip](../../raw/main/download/PAW-1.4.3.zip) and unzip it. Open `PAW Installer.html` and `PAW Companion.html` in Chrome or Edge. There is nothing to host. New to it? Read the [user guide](download/PAW-User-Guide.pdf).
2. Save a backup of your FM-1 with the companion (Backup page). It works with the SLOOP you have now.
3. Connect the FM-1 by USB and press install. To go back, install [SLOOP](https://github.com/isod89/sloop-fm1) again.

The first release under this name is 1.3. The one before it, 1.1, was called SLOOP TIMELINE; its songs, themes and backups open in PAW.

## How PAW builds on SLOOP

PAW is a fork of [SLOOP 2.8.5](https://github.com/isod89/sloop-fm1) by isod89, a groovebox you play live with loops and sections. SLOOP is itself based on [Felucca](https://github.com/hugelton/Felucca) by Leo Kuroshita (@kurogedelic), Hügelton Instruments. PAW keeps SLOOP's sound and changes how a song is made.

**From SLOOP, as it was:** the 12 synth engines and 153 sounds, 37 drum kits, 27 punch-in effects, the mixer, delay, reverb and chorus, the arpeggiator, chords and scales, your own samples, USB audio and MIDI, and the companion's sound, library, sample and drum kit pages.

| | SLOOP 2.8.5 | PAW |
| --- | --- | --- |
| The song | four sections, A to D, looped and chained | one timeline, 200 bars |
| Tracks | 3 synths and drums | up to 7 synths and drums |
| Recording | loops of 1, 2 or 4 bars | straight on, for as long as you play |
| Editing | the steps of a loop | clips: move, stretch, copy, split, repeat |
| Drum loops | chopped in the editor, a piece per key | 16 slices with rolls, reverse and automatic chops |
| Themes | 5 palettes and one of your own | black and pink, 26 to start from, eight kept on the FM-1 |
| Lights | three levels | every button and key, eight levels |
| Audio file | recorded over USB on a computer | the whole song as WAV, MP3 or OGG, rendered by the companion |
| MIDI file | a track's loop | the whole song |

Left out of PAW: the sections, the quick chain, the free take, a length and division for each track, and the fourth sample slot (the song is kept there).

## On the FM-1

| Control | What it does |
| --- | --- |
| SELECT | the cursor along the bars |
| ALGORITHM / PRESETS | the track / its sound |
| KNOB 1 to 4 | MOVE, LENGTH (a clip pulled longer repeats), COPIES, ZOOM (4 to 64 bars, or the whole song) |
| PLAY | from the cursor |
| REC | arms; the first note (or PLAY) starts the take, which goes straight on. REC again ends it (the song plays on), PLAY stops. Pressed while the song plays: records from there |
| SEQ | the notes of the clip under the cursor: piano roll or drum grid. HOME goes back |
| SEQ, then OCT+ held | what to do with the note or chord KNOB 1 picked: KNOB 1 turns to MOVE, KNOB 2 slides it by 1/16 steps. NUDGE, COPY and DELETE are there too. OCT- closes it |
| HOME | the mixer and back; while playing, back to the play head. Held: the menu |
| SAVE | tap: save the song. Held: ARRANGE, one edit per white key, named on the screen: COPY PASTE DUPE DELETE, SPLIT MARK < MARK MARK >, LOOP REPEAT INSERT REMOVE, UNDO REDO, +TRACK -TRACK; the knobs are LOOP AT, BARS, TIME (the time signature), BPM |
| SAVE + OCT+ | a new blank track, selected, up to eight |
| SAVE + OCT-, twice | a new blank song (stopped) |
| EDIT + OCT- / OCT+ | undo / redo (6 steps) |
| EDIT held | the clip under the cursor: KNOB 1 shifts its notes by a step, KNOB 3 transposes it; stopped, a key takes that note out |
| MENU > COLOR | the built-in palettes (PAW, black and pink, is the default), then your themes |

## More tracks

A song starts with four tracks: three synths and the drums. **SAVE + OCT+**, or **+TRACK**, adds a blank synth track below them, up to eight tracks in all, each with a sound to start from; change it with PRESETS. **-TRACK** takes the selected one out with its clips (tracks 1 to 4 always stay), and UNDO brings it back. The companion's Timeline page has a "+ track" button, and an x on every added track.

What eight tracks share, because the FM-1 has only so much memory and speed:

- Eight synth notes at once in the whole song, as before. When there are more, the oldest quiet ones give way.
- One drum track.
- GRAIN and PHYS sounds on three tracks at most, FM6 and WHEEL counting a quarter each. PRESETS steps over the sounds there is no room for.
- The slicer's STUT on four tracks at most.
- The mixer and MUTE / SOLO show four tracks at a time, round the selected one. The companion's Live page has tracks 1 to 4.
- Added tracks have no MIDI channel of their own; a channel set to play the selected track plays them.

Sounds, effects, arpeggiator, scales, punch-in effects, mixer, samples and USB audio are SLOOP's: see [SLOOP.md](SLOOP.md), the manual of the original, and [its README](SLOOP-README.md).

## Chopping breaks

The companion's Breaks page cuts a drum loop into 16 slices and puts it on the FM-1. Bring your own: **open a drum loop** takes any file your browser can play. The FM-1 keeps three at a time, in USR1 to USR3. PRESETS has them last in the list: BREAK 1, 2 and 3.

On a track that plays one:

| Control | What it does |
| --- | --- |
| White keys | the 16 slices |
| Black keys, held | ROLL 1/8, 1/16, 1/32; REVERSE, HALF SPEED, SHUFFLE; STOP, GATE, LOW, ECHO, CRUSH |
| SEL held + a white key | the clip under the cursor chopped: key 1 the break as it is, keys 2 to 16 each its own way, the same again every time |
| SEL held + the knobs | how much CHOP, ROLLS and REVERSE, and which BREAK |

A chop is made of ordinary notes (C4 to D#5 the slices, 16 higher backwards, 32 higher at half speed), so clips, undo, the note editors, song files and the MIDI export work as for any track. Rolls, reverse and half speed are recorded with REC; SHUFFLE is only heard. STOP to CRUSH are the punch-in effects: they act on the whole mix and are not recorded.

## Exporting a song

The companion's Timeline page has **Export as**: WAV (44.1 kHz, 16 bit), MP3 (320 kbps), OGG (Vorbis) and MIDI. The audio is the whole song in one file, from bar 1 until the last sound has died away, at most 12 seconds after the end. A loop that is on is left out.

Nothing is recorded. The companion holds the FM-1's own code, compiled for the browser. It copies the song, the banks and the samples from the FM-1, has that code play them, and writes the result to the file. In the tests a song of one minute takes about a second once it is copied; copying a song with samples takes longer. The level is that of the FM-1 with MASTER all the way up.

What runs freely on an FM-1 (the LFOs, the chorus) starts from the same place in every export, so the same song always gives the same file. On the FM-1 it depends on when you press PLAY.

## The lights

The companion's Lights page sets all of them, and shows the FM-1's lights as they are at that moment: which buttons and keys glow, and how brightly (8 levels); how bright a lit one is; what PLAY does while the song plays; notes and drum hits on the keys; the marks on keys 1, 5, 9 and 13; all dark after 1 to 30 minutes untouched. The FM-1 keeps them by itself once it is stopped. MENU > LIGHTS on the FM-1 has the brightness, the keys and the notes. The FM-1 has one light per key and button, without colours.

## Versions

**1.4.3:** recording chords by hand. Nothing changes in your songs. Fixed:

- Chords held until the next one is down: the new chord lost its notes, so every second one went missing. A new chord takes over from the old one now, and keys that come up a little late no longer matter.
- With the count-in on, a chord played just before the "one" was not recorded. It goes on the first step now, drums too.
- A chord whose keys land a few milliseconds apart stays on one step.
- MOVE slides notes that fill their bar (it said NO ROOM). One undo takes the whole move back.
- With the count-in on, the empty timeline says that a bar of clicks comes first.

A step holds four notes: a chord's fifth is heard, not recorded.

**1.4.2:** no more built-in breaks. The Breaks page opens your own drum loops, as before. A break already on your FM-1 stays there. PAW has an identity number of its own, `FM-1_729` and the version, so an installer can tell it from SLOOP. The sound engine and the song are as in 1.4.1.

**1.4.1:** time signatures, from 2/4 to 9/8 (one for the song): SAVE held and KNOB 3 on the FM-1, or the companion's Timeline page. SAVE + OCT+ starts a blank track, SAVE + OCT- twice a blank song. Fixed:

- Recording over a loop could leave notes nobody played: a key held past the loop's end ran on into its first bar, and a new take over a long note could leave the note's tail behind.
- A held note that crosses a bar line was drawn at the bottom of the track in the next bar.
- Quick notes came back about half as long as they were played (GATE is now 75 % for new tracks and for tracks without notes; a track that has notes keeps its own, SEQ > GROOVE > GATE).
- EDIT held (shift, transpose, erase a note) changed the four bars around the cursor, other clips too. It changes the clip under the cursor only.
- A knob turned on one track and at once on another took back the first change.
- A clip that starts in the middle of a held note no longer plays the note's tail. A note overdubbed next to the same note on a one-note sound is struck again.
- With eight full tracks the song ran about 0.6 % slow: when a slice of sound took longer than its time, the next one was skipped. It is made up for now.
- A new song showed the bars the old one was scrolled to, and the drums. It starts at bar 1, track 1.

A song of 1.3 opens as it was. A song in 5/4 or 9/8 needs 1.4; in the other signatures 1.3 plays it as 4/4.

**1.3.2:** on the FM-1 the tempo is set in one place only, SAVE held and KNOB 4 (BPM), next to the loop. SELECT, the GLO page and the tap tempo key no longer change it. An empty song shows an empty timeline, without the hint. Songs, themes and backups are the same as in 1.3.

**1.3:** PAW, the new name, logo and boot screen. The companion and the installer in pink and white. Up to eight tracks. Break chopping and the Breaks page. Export as WAV, MP3 and OGG. A black and pink theme as the default, and HOT PINK, a white and pink one. A song, a song file, a backup or a theme made with SLOOP TIMELINE 1.0 or 1.1 opens as it was. (1.1 opens a song of 1.3 too, with its first four tracks.)

**1.1:** the Lights page. A backup made with the companion now also holds the song, the themes and the lights, and can be restored (those made with 1.0 were refused; they open now, but hold no song).

## The differences in detail

- The tempo: ARRANGE's KNOB 4 only (SAVE held). In SLOOP it is also SELECT, GLO > BPM and the tap tempo key. MIDI clock and the companion still set it.
- 200 bars on up to eight tracks, one time signature for the song (2/4, 3/4, 4/4, 5/4, 5/8, 6/8, 7/8 or 9/8), a 1/16 grid. One sound per track for the whole song.
- A USR slot can hold a break (its header says so); SLOOP plays its slices one per key, forwards.
- Gone: sections A to D, the quick chain, SONG REC, the free take, pattern LEN and DIV per track, the full-screen visualiser.
- One song on the FM-1. The companion saves and opens the others as files, and exports the whole song as audio or MIDI.
- **The song is kept where SLOOP keeps the samples of USR4.** If there are samples there, the FM-1 asks before it replaces them (SAVE twice). USR1 to USR3 are as they were.
- A song of SLOOP 2.8.5 found on the FM-1 is laid out on the timeline once. SLOOP's own projects are only read, never written, so they are still there if you go back.

## Build and test

    python3 tools/build.py                 # the firmware (SLOOP_TIMELINE=0 builds SLOOP 2.8.5, without the timeline)
    python3 web/build_timeline.py          # web/timeline/* into web/editor.html
    python3 web/make_paw.py build/felucca.fwsc OUT     # the installer and the companion as single files
    sh tests/run_timeline.sh               # engine, UI with a simulated flash, companion in Chromium against the firmware code

The sound engine of Export as is in the tree as `web/timeline/export/engine.wasm`. After a change in the firmware, make it again: `sh web/timeline/export/build.sh` (it needs `pip install ziglang==0.17.1`), then `python3 web/build_timeline.py`.

New files: `firmware/src/timeline.c` (engine), `ui_timeline.c`, `tl_store.c`, `chop.c` (breaks), `themes.c`, `editor_tl.c` (protocol, documented at its top), `web/timeline/`. Everything else is behind `SLOOP_TIMELINE`.

`docs/`, `INSTALL-SLOOP.bat`, `OPEN-EDITOR.bat` and `build-sloop.ps1` are SLOOP's own site and Windows scripts, kept as they were: they install SLOOP, not PAW.

## Credits

PAW is by [ptolemaea](https://github.com/ptolemaea), built on [SLOOP 2.8.5](https://github.com/isod89/sloop-fm1) by isod89, which is based on [Felucca](https://github.com/hugelton/Felucca) by Leo Kuroshita (@kurogedelic), Hügelton Instruments. [SLOOP's README](SLOOP-README.md#credits-and-thanks) thanks everyone who worked on it.

- The idea of the break keys and pads: [CHOPPAH](https://github.com/profikid/fm1-break-choppah) by Laurens Profittlich. The code here is PAW's own.
- MP3 and OGG: [LAME](https://lame.sourceforge.io), and [libvorbis and libogg](https://xiph.org) by the Xiph.Org Foundation, in the form of [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) by arseneyr.
- The letters of the logo and the boot screen: [Manrope](https://github.com/sharanda/manrope) by the Manrope Project Authors (SIL OFL 1.1), drawn by `tools/gen_splash.py`.

Licences of the code, sounds and fonts: [LICENSING.md](LICENSING.md). M-VAVE and FM-1 are trademarks of their respective owners. PAW is not affiliated with M-VAVE.
