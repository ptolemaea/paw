/* SPDX-License-Identifier: GPL-3.0-only */
#include "timeline_ui.h"
/* a demo song as a person would lay it out */
static void bar(uint32_t t, uint32_t b, const char *pat, int drum)
{   /* synth: "C4---.E4-..." 16 cells of note / - tie / . rest ; drum: lanes given by letters per step, space separated */
    uint32_t i = 0, base; track_t *tr = &trk[t];
    song.sel = (uint8_t)t; tl_cur = (uint16_t)b; tl_service(); base = (b & 3u) * 16u;
    while (*pat && i < 16) {
        if (drum) { memset(&tr->dstep[base + i], 0, 10); while (*pat && *pat != ' ') { if (*pat != '.') dstep_set(&tr->dstep[base + i], *pat >= 'a' ? *pat - 'a' : *pat - 'A', *pat >= 'a' ? LV_NORM : LV_GHOST, 0); pat++; } if (*pat) pat++; }
        else { step_t *s = &tr->step[base + i]; memset(s, 0, 10); if (*pat == '.') s->time = ST_REST; else if (*pat == '-') s->time = ST_TIE; else { s->time = ST_NOTE; s->n = 1; s->note[0] = (uint8_t)(36 + (*pat >= 'a' ? *pat - 'a' + 12 : *pat - 'A')); s->vel = 100; } pat++; }
        i++;
    }
    tl_service();
}
static void demo(void)
{
    static const char *const BL[4] = {"A--.A.A-..H-..K.", "A--.A.A-..H-..K.", "F--.F.F-..F-..H.", "H--.H.H-..H-..G."};
    static const char *const LD[4] = {"m-..o-p---r-p-o-", "m-..o-p---k-----", "r-..p-o---m-o-p-", "o---------------"};
    static const char *const PD[4] = {"p---------------", "o---------------", "m---------------", "k-------m-------"};
    static const char *const D1 = "ai . i . ei . i a ai . ai . ei . i k", *const D2 = "ai . i . ei . i a ai . ai . ei e ei e";
    uint32_t b, t, k;
    if (song.playing) seq_stop();
    tl_blank(); for (t = 0; t < NTRK; t++) steps_clear(&trk[t]); tl_service();
    for (b = 0; b < 8; b++) bar(1, b, PD[b & 3], 0);
    for (b = 4; b < 24; b++) bar(0, b, BL[b & 3], 0);
    for (b = 8; b < 24; b++) bar(TRK_DRUM, b, (b & 7) == 7 ? D2 : D1, 1);
    for (b = 12; b < 20; b++) bar(2, b, LD[b & 3], 0);
    for (b = 20; b < 28; b++) bar(1, b, PD[b & 3], 0);
    for (t = 0; t < NTRK; t++) for (b = 0; b < 28; b++) if ((tl.c[t][b] & TLC_IN) && b && (tl.c[t][b - 1] & TLC_IN) && b % (t == 1 ? 8 : 4)) tl.c[t][b] &= (uint16_t)~TLC_ST;
    static const uint8_t MB[5][2] = {{0, 1}, {4, 2}, {12, 4}, {20, 5}, {24, 10}};
    for (k = 0; k < 5; k++) tl_mark_set(MB[k][0], MB[k][1]);
    tl_gen++; tl_loop_set(12, 8, 0); song.g[G_BPM] = 112; song.sel = 0; tl_cur = 0; tl_service();
}
int main(int argc, char **argv)
{
    uint32_t i, a, e;
    outdir = argc > 1 ? argv[1] : "build/host";
    memset(flash, 0xFF, sizeof flash);
    power_on(); frames(3); ppm("tl-empty");
    check(on_tl_page(), "power-on: the timeline");
    demo(); song.sel = 2; tl_cur = 13; ui.force = 1; frames(3); ppm("tl-16");
    turn(EN_K4, 1); frames(60); ppm("tl-32"); turn(EN_K4, 1); frames(60); ppm("tl-64"); turn(EN_K4, 1); frames(60); ppm("tl-all");
    turn(EN_K4, -4); frames(60); ppm("tl-8"); turn(EN_K4, -1); frames(60); ppm("tl-4"); turn(EN_K4, 2);
    frames(60); press(B_SAVE); frames(40); ppm("tl-arrange"); release(B_SAVE); frames(3);
    tap(B_PLAY); frames(60); ppm("tl-playing"); tap(B_PLAY); frames(4);
    tl_loop_set(12, 8, 1); tap(B_REC); frames(10); ppm("tl-armed"); tap(B_PLAY); frames(20); fm1_in.notes = 1 << 5; frames(15); fm1_in.notes = 0; frames(20); ppm("tl-recording"); tap(B_PLAY); tap(B_REC); if (rec_wait) tap(B_REC); frames(4);
    undo_swap(0); tl_loop_set(12, 8, 0); frames(3);
    tap(B_SEQ); frames(4); ppm("tl-notes"); tap(B_HOME); frames(3); check(on_tl_page(), "SEQ: the clip's notes; HOME: back");
    song.sel = TRK_DRUM; frames(2); tap(B_SEQ); frames(4); ppm("tl-drums"); tap(B_HOME); frames(2);
    tap(B_HOME); frames(3); ppm("tl-mixer"); tap(B_HOME); frames(3);
    /* ---- the knobs and ARRANGE, through the real buttons */
    demo(); song.sel = 2; tl_cur = 12; frames(90);
    turn(EN_K1, 4); check(tl_clip(&tl, 2, 16, &a, &e) && a == 16 && e == 20 && tl_cur == 16, "KNOB 1 MOVE: the clip 4 bars later, the cursor with it");
    turn(EN_K1, -4); check(tl_clip(&tl, 2, 12, &a, &e) && a == 12 && e == 16 && tl_clip(&tl, 2, 16, &a, &e) && a == 16 && e == 20 && (tl.c[2][16] & TLC_H), "back again: what it was dragged over is there as before");
    frames(100); turn(EN_K2, 2); check(tl_clip(&tl, 2, 12, &a, &e) && e - a == 6 && (tl.c[2][16] & TLC_H) == (tl.c[2][12] & TLC_H), "KNOB 2 LENGTH: longer, its notes go round");
    turn(EN_K2, -4); check(tl_clip(&tl, 2, 12, &a, &e) && e - a == 2 && (tl.c[2][16] & TLC_ST), "shorter: the clip after it is back");
    undo_swap(0); undo_swap(0); frames(100); check(tl_clip(&tl, 2, 12, &a, &e) && e - a == 4, "two knob turns are two undo steps");
    demo(); song.sel = TRK_DRUM; tl_cur = 20; frames(100); turn(EN_K3, 3); check(tl_clip(&tl, TRK_DRUM, 32, &a, &e) && a == 32 && e == 36, "KNOB 3 COPIES: three more clips");
    frames(100); song.sel = 1; tl_cur = 2; arrange(0); check(tl_cb_n == 8, "ARRANGE COPY"); turn(EN_SELECT, 1); tl_cur = 40; arrange(1); check(tl_clip(&tl, 1, 41, &a, &e) && a == 40 && e == 48, "PASTE at the cursor");
    tl_cur = 44; arrange(4); check(tl_clip(&tl, 1, 44, &a, &e) && a == 44, "SPLIT"); arrange(3); check(!tl_clip(&tl, 1, 44, &a, &e) && tl_clip(&tl, 1, 43, &a, &e), "DELETE");
    arrange(12); check(tl_clip(&tl, 1, 44, &a, &e), "UNDO"); arrange(13); check(!tl_clip(&tl, 1, 44, &a, &e), "REDO");
    tl_cur = 3; arrange(5); check(tl_mark_at(3) == 1, "MARK"); arrange(5); check(tl_mark_at(3) == 2, "MARK again: the next name"); arrange(7); check(tl_cur == 4, "MARK >: to the next section");
    demo(); tl_loop_set(4, 4, 0); song.sel = 0; tl_cur = 5; frames(3); arrange(8); check(tl.lp_on, "LOOP on"); i = tl_end; arrange(9); check(tl_end == i + 4 && tl.lp_a == 8 && (tl.c[0][8] & TLC_H) == (tl.c[0][4] & TLC_H), "REPEAT: the loop's bars again, the rest later"); arrange(11); check(tl_end == i, "REMOVE: out again"); arrange(12); arrange(12);
    tl_loop_set(4, 4, 0);
    /* ---- recording with the keys, straight on */
    demo(); song.sel = 2; tl_cur = 30; frames(5); turn(EN_K4, 0); tap(B_REC); check(rec_wait, "REC: armed"); fm1_in.notes = 1 << 3; frames(12); check(song.playing && song.rec == 4 && tl_bar == 30, "the first note starts the take at the cursor"); fm1_in.notes = 0;
    for (i = 0; i < 9; i++) { frames(30); fm1_in.notes = 1u << (i + 2); frames(20); fm1_in.notes = 0; }
    frames(3); ppm("tl-take"); tap(B_PLAY); frames(4); check(!song.playing && tl_clip(&tl, 2, 30, &a, &e) && a == 30 && e >= 33, "PLAY: stopped; the take is a clip");
    { uint32_t n = 0; for (i = a; i < e; i++) n += tl_h_ok(tl.c[2][i] & TLC_H); check(n >= 3, "with notes in it"); }
    press(B_EDIT); frames(3); edges_btn |= BT(B_OCTDN); fm1_in.buttons |= BT(B_OCTDN); frame(); fm1_in.buttons &= ~BT(B_OCTDN); release(B_EDIT); check(!(tl.c[2][30] & TLC_IN), "EDIT + OCT-: the take undone");
    /* ---- the note editors walk along the song */
    demo(); song.sel = 0; tl_cur = 7; go_home(); frames(3); tap(B_SEQ); check(on_notes_page() && tl_bar_no(ui.cursor) == 8, "SEQ: NOTES on the cursor's bar");
    for (i = 0; i < 40 && tl_bar_no(ui.cursor) < 10; i++) turn(EN_K1, 1); check(tl_bar_no(ui.cursor) == 10, "KNOB 1 goes on past the ring's four bars"); ppm("tl-notes2");
    for (i = 0; i < 60 && tl_bar_no(ui.cursor) > 8; i++) turn(EN_K1, -1); check(tl_bar_no(ui.cursor) == 8, "and back"); tap(B_HOME); frames(2); check(on_tl_page() && tl_cur == 7, "HOME: the timeline, on that bar");
    song.sel = TRK_DRUM; tl_cur = 11; frames(2); tap(B_SEQ); check(on_drum_page(), "SEQ on the drums: the GRID"); tap(B_OCTUP); check(tl_bar_no(drum_cursor) == 13, "OCT+: the next bar, past the ring"); tap(B_OCTDN); check(tl_bar_no(drum_cursor) == 12, "OCT-: back"); tap(B_HOME); frames(2);
    /* ---- flash: kept, across power, cut at any moment; samples in the way; SLOOP's own song taken over */
    { static tl_song_t was; int ok = 1; demo(); trk[0].p[P_LEVEL] = 77; song.sel = 1; frames(5); tap(B_SAVE); check(!tl_changed(), "SAVE: the song is in flash"); was = tl;
      power_on(); { uint32_t t, b; for (t = 0; t < NTRK; t++) for (b = 0; b < TL_BARS; b++) ok &= ((was.c[t][b] ^ tl.c[t][b]) & (TLC_IN | TLC_ST)) == 0 && !(was.c[t][b] & TLC_H) == !(tl.c[t][b] & TLC_H); }
      check(ok && !memcmp(was.mk, tl.mk, sizeof was.mk) && trk[0].p[P_LEVEL] == 77 && song.sel == 1 && song.g[G_BPM] == 112, "power off and on: the clips, the sections, the mix, the tempo");
      tl_cur = 50; tl_service(); song.sel = 0; tl_new_clip(); tl_service();
      for (i = 1; i < 400; i += 3) { static uint8_t keep[sizeof flash]; uint32_t end0, end1 = tl_end; memcpy(keep, flash, sizeof flash); fl_ops = 0; fl_fail_at = i; (void)tl_save(); fl_fail_at = 0;
        power_on(); end0 = tl_end; if (end0 != 28 && end0 != end1) { ok = 0; printf("cut at %u: end %u\n", i, end0); } if (end0 == end1) break; memcpy(flash, keep, sizeof flash); power_on(); tl_cur = 50; tl_service(); song.sel = 0; tl_new_clip(); tl_service(); }
      check(ok && i < 400, "a save cut short at any write: the old song or the new one, never neither"); printf("timeline ui: (a save is %u flash operations)\n", i); }
    memset(flash, 0xFF, sizeof flash); power_on();
    { smp_user_hdr_t h; memset(&h, 0, sizeof h); h.magic = SMP_USER_MAGIC; memcpy(flash + 0xE7000, &h, sizeof h); usr_nz[3] = 3; demo(); fl_erases = 0; frames(2500); check(!fl_erases, "samples in USR4: the song is not kept over them unasked");
      tap(B_SAVE); check(!fl_erases && usr_nz[3], "SAVE: it asks"); frames(5); tap(B_SAVE); check(fl_erases && !usr_nz[3] && !tl_changed(), "SAVE again: done"); }
    {   /* an FM-1 with SLOOP 2.8.5 on it: sections A and B, the song A A B */
        static project_t p; int ok; uint32_t was_er; memset(flash, 0xFF, sizeof flash); power_on(); demo(); proj_capture(&p);
        p.t[0].p[P_SLEN] = 32; p.t[1].p[P_SLEN] = 16; p.t[2].p[P_SLEN] = 12; p.t[3].p[P_SLEN] = 16; p.t[1].p[P_SDIV] = 1; for (i = 0; i < 3; i++) proj_blank_steps(&p.t[i], 0); proj_blank_steps(&p.t[3], 1);
        p.t[0].step[0].time = ST_NOTE; p.t[0].step[0].n = 1; p.t[0].step[0].note[0] = 40; p.t[0].step[31] = p.t[0].step[0]; p.t[1].step[1] = p.t[0].step[0]; p.t[2].step[11] = p.t[0].step[0]; dstep_set(&p.t[3].dstep[4], 2, LV_NORM, 0); p.t[0].p[P_LEVEL] = 55; p.sum = proj_sum(&p);
        st_save(OBJ_PROJECT0, &p, sizeof p); p.t[0].step[0].note[0] = 52; p.t[0].p[P_LEVEL] = 11; p.sum = proj_sum(&p); st_save(OBJ_PROJECT0 + 1, &p, sizeof p);
        arrangement.count = 3; for (i = 0; i < 3; i++) arrangement.entry[i].scene = i == 2, arrangement.entry[i].bars = 2 + i; song_dirty = 1; settings_save();
        was_er = fl_erases; { static uint8_t keep[0x9000]; memcpy(keep, flash + 0x97000, sizeof keep); power_on(); ok = tl_end == 9 && trk[0].p[P_LEVEL] == 55; tap(B_SAVE); ok &= !memcmp(keep, flash + 0x97000, sizeof keep); }
        check(ok && fl_erases > was_er, "an FM-1 with a SLOOP 2.8.5 song: its sections laid out on the timeline, the originals untouched"); ui.force = 1; frames(3); ppm("tl-import");
        tl_cur = 0; tl_service(); ok = trk[0].step[0].note[0] == 40 && trk[0].step[31].n && trk[1].step[2].n && trk[1].step[2].time == ST_NOTE && !trk[1].step[1].n && trk[2].step[11].n && trk[2].step[23].n && trk[2].step[43].n;
        tl_cur = 5; tl_service(); ok &= trk[0].step[16].note[0] == 52; check(ok, "its notes: 1/8 steps on the 1/16 grid, a 12-step pattern going round, section B's own"); }
    /* ---- more tracks: + TRACK and - TRACK, the mixer, MUTE, undo, flash */
    {   static tl_song_t was; int ok; uint32_t k, end1;
        memset(flash, 0xFF, sizeof flash); power_on(); demo(); go_home(); song.sel = TRK_DRUM; tl_cur = 8; frames(3);
        arrange(14); check(trk_count() == 5 && song.sel == 3 && trk_pos(song.sel) == 4 && !strcmp(ui.msg, "NEW TRACK 5"), "+ TRACK: track 5, selected"); frames(120);
        fm1_in.notes = 1 << 5; frames(8); { uint32_t q = 0; for (i = 0; i < NVOICE; i++) q |= trk[3].v[i].active; check(q, "the keys play it"); } fm1_in.notes = 0; frames(5);
        bar(3, 12, "a---a---c---c---", 0); bar(3, 13, "e---e---c---c---", 0); frames(3); ppm("tl-5");
        turn(EN_ALGO, -1); check(song.sel == TRK_DRUM, "ALGORITHM: up to the drums"); turn(EN_ALGO, 1); check(song.sel == 3, "and down again");
        arrange(14); arrange(14); arrange(14); check(trk_count() == 8 && trk_pos(song.sel) == 7, "+ TRACK three times more: eight"); arrange(14); check(trk_count() == 8 && !strcmp(ui.msg, "8 TRACKS AT MOST"), "no ninth");
        bar(4, 16, "h-h-h-h-k-k-k-k-", 0); bar(5, 18, "a.c.e.g.a.c.e.g.", 0); bar(6, 20, "m---------------", 0); bar(6, 21, "m---------------", 0); song.sel = 4; tl_cur = 16; frames(120); ppm("tl-8t");
        press(B_SAVE); frames(40); ppm("tl-arrange8"); release(B_SAVE); frames(3);
        tap(B_HOME); frames(3); ppm("tl-mixer8"); press(B_GLO); frames(40); ppm("tl-mix8"); key(key_of_white(0)); release(B_GLO); frames(2);
        check(trk[trk_at(trk_row0())].p[P_MUTE], "GLO held: the first key mutes the first of the four rows shown"); trk[trk_at(trk_row0())].p[P_MUTE] = 0; tap(B_HOME); frames(3);
        song.sel = 5; arrange(15); check(trk_count() == 7 && !trk_has(5) && song.sel == 4 && !tl_clip(&tl, 5, 18, &a, &e), "- TRACK: gone, the one above is selected"); arrange(12); check(trk_count() == 8 && tl_clip(&tl, 5, 18, &a, &e), "UNDO: it is back, its clip too");
        song.sel = 1; arrange(15); check(trk_count() == 8 && !strcmp(ui.msg, "1-4 ALWAYS STAY"), "the first four stay"); frames(120);
        /* flash */
        trk[5].p[P_LEVEL] = 61; preset_go_to(&trk[6], 40); song.sel = 5; frames(20); tap(B_SAVE); check(!tl_changed(), "SAVE"); was = tl; k = trk[6].eng_req * 256u + trk[6].preset;
        power_on(); ok = trk_count() == 8 && song.sel == 5 && trk[5].p[P_LEVEL] == 61 && trk[6].eng_req * 256u + trk[6].preset == k; for (a = 0; a < NTRK; a++) for (e = 0; e < TL_BARS; e++) ok &= !(was.c[a][e] & TLC_H) == !(tl.c[a][e] & TLC_H) && ((was.c[a][e] ^ tl.c[a][e]) & (TLC_IN | TLC_ST)) == 0;
        check(ok && !tl_changed(), "power off and on: eight tracks, their clips, sounds and mix");
        ok = 1; tl_cur = 60; song.sel = 6; tl_service(); tl_new_clip(); tl_service(); end1 = tl_end;
        for (i = 1; i < 600; i += 2) { static uint8_t keep[sizeof flash]; memcpy(keep, flash, sizeof flash); fl_ops = 0; fl_fail_at = i; (void)tl_save(); fl_fail_at = 0; power_on();
            if (trk_count() != 8 || trk[5].p[P_LEVEL] != 61 || !tl_clip(&tl, 5, 18, &a, &e)) { ok = 0; printf("cut at %u: %u tracks\n", i, trk_count()); } if (tl_end == end1) break; ok &= tl_end == 28; memcpy(flash, keep, sizeof flash); power_on(); tl_cur = 60; song.sel = 6; tl_service(); tl_new_clip(); tl_service(); }
        check(ok && i < 600, "a save cut short at any write: always the old song or the new one, all eight tracks"); printf("timeline ui: (a save is %u flash operations)\n", i);
        flash[0xF9000u + (uint32_t)tl_copy_at * 0x1000u + 900u] ^= 1; k = (uint32_t)tl_copy_at; power_on(); check(trk_count() == 8 && (uint32_t)tl_copy_at != k, "its added tracks' sector damaged: the copy before it");
        flash[0xF9000u + 900u] ^= 2; flash[0xFA000u + 900u] ^= 2; power_on(); check(trk_count() == 4 && tl_clip(&tl, 0, 4, &a, &e) && tl_end >= 24, "both damaged: the four tracks are still there");
        /* the engines that share their room: the list steps over what does not fit */
        memset(flash, 0xFF, sizeof flash); power_on(); go_home(); for (i = 0; i < 4; i++) arrange(14); set_engine_of(&trk[0], ENGI_PHYS); set_engine_of(&trk[1], ENGI_GRAIN); set_engine_of(&trk[2], ENGI_PHYS); frames(30);
        song.sel = 4; ok = 1; { uint32_t seen = 0; for (i = 0; i < 230; i++) { turn(EN_PRESET, 1); ok &= eng_size(trk[4].eng_req) == 0; seen |= 1u << trk[4].eng_req; } check(ok && (seen & 0x87Fu) == 0x87Fu, "PRESETS walks over the sounds there is no room for, through all the others"); }
        set_engine_of(&trk[4], ENGI_FM6); check(trk[4].eng_req != ENGI_FM6 && !strcmp(ui.msg, "NO ROOM FOR THIS ENGINE"), "asked for one from outside: it says so");
        /* NEW SONG */
        frames(100); { int16_t *vp; (void)vp; tl_edit(); } }
    /* ---- SAVE + OCT+: a blank track; SAVE + OCT- twice: a blank song */
    {   uint32_t c, was_cur; int gap; memset(flash, 0xFF, sizeof flash); power_on(); demo(); go_home(); song.sel = 1; tl_cur = 9; frames(3); c = tl_end; was_cur = tl_cur;
        press(B_SAVE); tap(B_OCTUP); check(trk_count() == 5 && song.sel == 3 && !strcmp(ui.msg, "NEW TRACK 5") && !tl_clip(&tl, 3, 0, &a, &e) && tl_cur == was_cur, "SAVE + OCT+: a blank track, selected"); frames(40); ppm("tl-new-track"); tap(B_OCTUP); check(trk_count() == 6 && song.sel == 4, "again: one more"); frames(5); release(B_SAVE); frames(3); check(on_tl_page() && trk_count() == 6 && tl_changed(), "SAVE let go: the timeline, nothing saved by it"); ui.force = 1; frames(3); ppm("tl-new-track2");
        fm1_in.notes = 1 << 5; frames(8); { uint32_t q = 0; for (i = 0; i < NVOICE; i++) q |= trk[4].v[i].active; check(q, "the keys play it"); } fm1_in.notes = 0; frames(5);
        tap(B_OCTUP); check(trk_count() == 6 && song.octave == 1, "OCT+ alone: the octave, as before"); tap(B_OCTDN); frames(3);
        press(B_SAVE); tap(B_OCTDN); check(tl_end == c && trk_count() == 6 && !strcmp(ui.msg, "NEW SONG? OCT-"), "SAVE + OCT-: it asks"); ppm("tl-new-song"); frames(120); tap(B_OCTDN); check(tl_end == c, "too late: it asks again"); frames(3); tap(B_OCTUP); check(trk_count() == 7, "OCT+ in between"); tap(B_OCTDN); check(tl_end == c, ".. and it asks again");
        frames(5); tap(B_OCTDN); check(tl_end == 0 && trk_count() == 4 && song.sel == 0 && tl_cur == 0 && !strcmp(ui.msg, "NEW SONG"), "twice: a blank song, four tracks"); release(B_SAVE); frames(5); ui.force = 1; frames(3); ppm("tl-new-song2");
        press(B_EDIT); frames(3); tap(B_OCTDN); release(B_EDIT); check(tl_end == c && trk_count() == 7, "EDIT + OCT-: the old one's clips and tracks are back"); frames(5);
        press(B_SAVE); frames(3); tap(B_HOME); release(B_SAVE); frames(3); tap(B_OCTUP); check(trk_count() == 8, "SAVE locked open with HOME: OCT+ too"); tap(B_OCTUP); check(trk_count() == 8 && !strcmp(ui.msg, "8 TRACKS AT MOST"), "eight at most"); tap(B_HOME); frames(5);
        tap(B_PLAY); frames(10); press(B_SAVE); tap(B_OCTDN); check(!strcmp(ui.msg, "STOP FIRST"), "playing: stop first"); frames(3); tap(B_OCTDN); check(tl_end == c, "nothing gone"); release(B_SAVE); tap(B_PLAY); frames(5);
        tap(B_REC); fm1_in.notes = 1 << 3; frames(10); fm1_in.notes = 0; press(B_SAVE); gap = (int)trk_count(); tap(B_OCTUP); tap(B_OCTDN); tap(B_OCTDN); check((int)trk_count() == gap && song.rec && tl_end >= c, "recording: neither"); release(B_SAVE); tap(B_PLAY); frames(5); memset(flash, 0xFF, sizeof flash); power_on(); }
    /* ---- the tempo: ARRANGE's KNOB 4 and nothing else on the panel */
    {   static const uint8_t BT[] = {B_ENV, B_LFO, B_FX, B_EDIT, B_ARP, B_SEQ, B_SCL, B_GLO, B_SAVE}; uint32_t q, d; int16_t was = song.g[G_BPM]; int ok = 1;
        for (d = 0; d < 2u; d++) { song.sel = d ? TRK_DRUM : 0; tap(B_HOME); frames(3);
            for (q = 0; q < sizeof BT; q++) { press(BT[q]); frames(30); turn(EN_SELECT, 3); turn(EN_SELECT, -7); if (BT[q] == B_GLO) { key(key_of_white(15)); frames(20); key(key_of_white(15)); frames(20); } release(BT[q]); frames(4);
                if (song.g[G_BPM] != was) { printf("  held %u track %u\n", q, d); ok = 0; song.g[G_BPM] = was; }
                if (BT[q] == B_SAVE) continue;
                tap(BT[q]); frames(4); turn(EN_SELECT, 40); turn(EN_SELECT, -40); tap(B_REC); frames(3); turn(EN_SELECT, 5); tap(B_REC); frames(3); if (BT[q] == B_GLO) turn(EN_K1, 3);
                if (song.g[G_BPM] != was) { printf("  page %u track %u\n", q, d); ok = 0; song.g[G_BPM] = was; }
                tap(B_HOME); frames(4); turn(EN_SELECT, 6); turn(EN_SELECT, -6); tap(B_HOME); frames(4); turn(EN_SELECT, 6); turn(EN_SELECT, -6); if (song.g[G_BPM] != was) { printf("  home %u track %u\n", q, d); ok = 0; song.g[G_BPM] = was; } } }
        check(ok, "SELECT, GLO and its keys never change the tempo, on any page, layer or track");
        press(B_SAVE); frames(30); turn(EN_K4, 3); release(B_SAVE); frames(3); check(song.g[G_BPM] != was, "SAVE + KNOB 4 does"); song.g[G_BPM] = was;
        memset(&settings, 0, sizeof settings); memset(flash, 0xFF, sizeof flash); power_on(); demo(); }
    /* ---- the default palette: black and pink; what was chosen stays */
    {   uint32_t k, keep = settings.palette; persist_t q; power_on(); check(!theme_shown() && settings.palette == PAL_PAW && TE_COL[0] == RGB(255, 36, 132) && C_BLACK == 0u && pal_hi == TE_COL[0], "the default: PAW, black and pink"); frames(3); ppm("tl-default");
        for (k = 0; k < NPALETTES; k++) { settings.palette = k; palette_set(k); settings_save(); memset(&settings, 0, sizeof settings); power_on(); if (settings.palette != k || theme_shown()) break; } check(k == NPALETTES, "each palette kept over a power-off, MONO and PAW too");
        settings.palette = 4; persist_fill(&q); check(q.palette == 4 && ((q.lights >> 17) & 15u) == 1u, "MONO kept as SLOOP reads it"); settings.palette = PAL_PAW; persist_fill(&q); check(q.palette == 4 && !((q.lights >> 17) & 15u), "PAW kept as SLOOP's default, and the other way round");
        settings.palette = PAL_PAW; palette_set(PAL_PAW); (void)keep; settings_save(); power_on(); demo(); }
    /* ---- themes */
    {   theme2_t q; uint32_t k; memset(&q, 0, sizeof q); q.t.magic = THEME_MAGIC; memcpy(q.t.name, "PAPER", 5); q.t.bg = 0xFFFF; for (k = 0; k < 5; k++) q.t.c[k] = RGB(200 - 40 * k, 200 - 40 * k, 200 - 40 * k); q.t.c[4] = 0; q.t.hi = RGB(20, 20, 20); q.t.trk[0] = RGB(230, 90, 60); q.t.trk[1] = RGB(60, 160, 120); q.t.trk[2] = RGB(230, 170, 30); q.t.trk[3] = RGB(80, 110, 220); q.t.crc = st_crc32(&q.t, 36);
        q.x.play = RGB(220, 40, 40); q.x.rec = RGB(220, 40, 40); q.x.cur = 0; q.x.grid = RGB(220, 220, 224); q.x.clip = 1; q.x.lines = 2; q.x.notes = 1; q.crc = st_crc32(&q, 52);
        check(th2_ok(&q) && !thb_put(2, &q), "a theme into the bank"); demo(); song.sel = 2; tl_cur = 13; theme_step(1); check(theme_shown() && thx.clip == 1, "MENU > COLOR comes to it after the built-in ones"); ui.force = 1; frames(3); ppm("th-paper"); settings_save();
        power_on(); check(theme_shown() && thx.clip == 1 && thx.play == q.x.play, "kept over a power-off, the timeline's part too"); demo(); song.sel = 1; tl_cur = 3; ui.force = 1; thx.clip = 2; frames(2); ppm("th-outline"); theme_on = 0; palette_set(4); }
    /* ---- the lights (the companion's Lights page) */
    {   led_cfg_t q = LEDC_DEF; uint32_t k, on; int ok; uint32_t er;
        demo(); song.sel = 0; ledc = q; frames(3); check(!led_now.btn[2] && !led_now.keys[2] && led_now.btn[0] == 1u << B_SAVE && !fm1_led_div && fm1_led_dim_t == 96u, "lights: as made, only the page's button");
        ledc.lvl = 5; ledc.btn = 1u << B_PLAY | 1u << B_REC; ledc.keys = KEYS_MINE; ledc.mine = 0x5u; ledc.lit = 2; ledc.glow = 1; frames(3);
        check(led_now.btn[2] == (1u << B_PLAY | 1u << B_REC) && led_now.keys[2] == 5u && fm1_led_bg_ns == 1500u && fm1_led_div == 3u && fm1_led_dim_t == 24u, "lights: chosen buttons, chosen keys, level, brightness, landmarks");
        ledc.keys = KEYS_BLACK; frames(2); for (k = on = 0; k < 27u; k++) on += led_now.keys[2] >> k & 1u; check(on == 11u, "lights: the 11 black keys"); ledc.keys = KEYS_WHITE; frames(2); for (k = on = 0; k < 27u; k++) on += led_now.keys[2] >> k & 1u; check(on == 16u, "lights: the 16 white keys");
        ledc.keys = KEYS_ROOT; trk[0].p[P_ROOT] = 0; frames(2); check(led_now.keys[2] == (1u << 7 | 1u << 19), "lights: the roots, two C"); ledc.keys = KEYS_SCALE; frames(2); check(led_now.keys[2] == scale_keys(0) && scale_keys(0), "lights: the scale"); song.sel = TRK_DRUM; frames(2); check(led_now.keys[1] && !(led_now.keys[1] & led_now.keys[2]), "lights: on the drums the landmarks glow over it"); ledc.glow = 0; frames(2); check(!led_now.keys[1], "lights: the landmarks off");
        ledc.flags = 0; song.sel = 0; frames(2); check(!led_now.btn[0], "lights: no page button"); press(B_FX); frames(30); for (k = on = 0; k < 40; k++) { frame(); on |= led_now.btn[0] >> B_FX & 1u; } release(B_FX); check(on, "lights: a layer held is still shown"); go_home();
        for (k = 0; k < 4u; k++) { uint32_t nn = 0, was = 0, n = 0; ledc.play = (uint8_t)k; tl_cur = 0; transport_req = 1; frames(10); for (i = 0; i < 536; i++) { frame(); on = led_now.btn[0] >> B_PLAY & 1u; nn += on; n += on && !was; was = on; } transport_req = 2; frames(20);
            ok = k == 0 ? n >= 14u && n <= 18u : k == 1 ? n >= 3u && n <= 5u : k == 2 ? nn == 536u : !nn; if (!ok) printf("play %u: %u flashes, %u frames\n", k, n, nn); check(ok, k == 0 ? "lights: PLAY on the beat" : k == 1 ? "lights: PLAY on the bar" : k == 2 ? "lights: PLAY steady" : "lights: PLAY dark"); }
        ledc.flags = 7; ledc.idle = 1; frames(5); tap(B_OCTUP); tap(B_OCTDN); check(led_now.btn[2] != 0, "lights: awake"); frames(3900); check(!led_now.btn[0] && !led_now.btn[2] && !led_now.keys[2], "lights: dark after a minute untouched"); tap(B_OCTUP); check(led_now.btn[2] != 0, "lights: a touch lights them"); tap(B_OCTDN);
        transport_req = 1; frames(4500); check(led_now.btn[2] != 0, "lights: never dark while it plays"); transport_req = 2; frames(400);
        frames(600); check(!ledc_changed(), "lights: kept by themselves"); q = ledc; er = fl_erases; frames(600); check(er == fl_erases, "lights: and written once"); settings_save(); power_on(); check(!memcmp(&q, &ledc, 20), "lights: there after a power-off"); check(thb_used(2) && theme_valid, "lights: the themes beside them too");
        check((lights_word() & 255u) == (2u | KEYS_OFF << 4), "lights: SLOOP 2.8.5 would read MID"); { static uint8_t keep[4096]; memcpy(keep, flash + 0xFB000, 4096); flash[0xFB000 + 520] ^= 1; power_on(); check(ledc.lvl == 4 && ledc.btn == 0x3FFF && ledc_ok(&ledc), "lights: a damaged record: SLOOP's own settings instead"); memcpy(flash + 0xFB000, keep, 4096); }
        ledc = (led_cfg_t)LEDC_DEF; }
    /* ---- EDIT held: the clip under the cursor, and no other */
    {   uint32_t s0; for (i = 0; i < NTRK; i++) tl_wipe(i, 0, TL_BARS); tl_reload(); song.sel = 0; trk[0].p[P_VOICE] = V_POLY;
        for (i = 0; i < 4; i++) { static const uint8_t B[4] = {0, 1, 3, 6}, S[4] = {0, 15, 15, 2}; step_t *q; tl_cur = B[i]; frames(2); q = &trk[0].step[(B[i] & 3) * 16 + S[i]]; memset(q, 0, sizeof *q); q->time = ST_NOTE; q->n = 1; q->note[0] = (uint8_t)(60 + i); q->vel = 100; frames(2); }
        tl.c[0][0] = (uint16_t)((tl.c[0][0] & TLC_H) | TLC_IN | TLC_ST); tl.c[0][1] = (uint16_t)((tl.c[0][1] & TLC_H) | TLC_IN); tl.c[0][3] = (uint16_t)((tl.c[0][3] & TLC_H) | TLC_IN | TLC_ST); tl_reload(); tl_cur = 0; frames(5);
#define NOTE_AT(b, s) (tl_cur = (b), frames(3), trk[0].step[((b) & 3) * 16 + (s)].time == ST_NOTE ? trk[0].step[((b) & 3) * 16 + (s)].note[0] : 0)
        press(B_EDIT); frames(40); turn(EN_K1, 1); release(B_EDIT); frames(100); check(NOTE_AT(0, 1) == 60 && NOTE_AT(0, 0) == 61 && NOTE_AT(3, 15) == 62 && !tl.c[0][2], "EDIT + KNOB 1: the clip's notes a step later, round in it; the next clip as it was");
        tl_cur = 1; press(B_EDIT); frames(40); turn(EN_K1, -3); release(B_EDIT); frames(100); check(NOTE_AT(1, 14) == 60 && NOTE_AT(1, 13) == 61, "EDIT + KNOB 1 the other way, over the clip's start"); undo_swap(0); frames(3);
        tl_cur = 0; frames(100); press(B_EDIT); frames(40); turn(EN_K3, 5); release(B_EDIT); frames(100); check(NOTE_AT(0, 1) == 65 && NOTE_AT(0, 0) == 66 && NOTE_AT(3, 15) == 62, "EDIT + KNOB 3: the clip five semitones up"); undo_swap(0); frames(3); check(NOTE_AT(0, 1) == 60, ".. one UNDO");
        s0 = key_of_white(3); e = kb_map(TSEL, s0); tl_cur = 0; frames(3); for (i = 2; i < 49; i += 23) { step_t *q = &trk[0].step[i]; memset(q, 0, sizeof *q); q->time = ST_NOTE; q->n = 1; q->note[0] = (uint8_t)e; q->vel = 100; } frames(3); press(B_EDIT); frames(5); key(s0); release(B_EDIT); frames(5);
        check(!NOTE_AT(0, 2) && !NOTE_AT(1, 9) && NOTE_AT(0, 0) == 61 && NOTE_AT(3, 0) == e, "EDIT + a key: that note out of the whole clip, not of the next one"); undo_swap(0); frames(3); check(NOTE_AT(0, 2) == e && NOTE_AT(1, 9) == e, ".. UNDO");
        for (i = 0; i < NTRK; i++) tl_wipe(i, 0, TL_BARS); tl.c[0][4] = tl.c[1][4] = TLC_IN | TLC_ST; tl_reload(); song.sel = 0; tl_cur = 4; frames(120); turn(EN_K2, 3); turn(EN_ALGO, 1); turn(EN_K2, 1); check(tl_clip(&tl, 0, 4, &a, &e) && e - a == 4 && tl_clip(&tl, 1, 4, &a, &e) && e - a == 2, "a knob on one track, then at once on another: both stay"); }
    /* ---- anything pressed, turned, held: no access out of bounds, a sound map, the notes always playable */
    {   uint32_t n, mx = 0, x = 2463534242u, seed = argc > 2 ? (uint32_t)atoi(argv[2]) : 40000u; int ok = 1; demo();
#define RN(m) (x ^= x << 13, x ^= x >> 17, x ^= x << 5, x % (m))
        for (n = 0; n < seed && ok; n++) { uint32_t r = RN(100);
            if (r < 30) encs[RN(7)] += (int32_t)RN(7) - 3; else if (r < 50) { uint32_t b = RN(14); fm1_in.buttons ^= 1u << b; if (fm1_in.buttons >> b & 1u) edges_btn |= 1u << b; } else if (r < 85) fm1_in.notes ^= 1u << RN(27); else if (r < 86) fm1_in.notes = fm1_in.buttons = 0;
            if (r == 99 && !RN(4)) { fm1_in.buttons = 0; ui.menu = 0; }
            if ((fm1_in.buttons & (BT(B_OCTDN) | BT(B_OCTUP))) == (BT(B_OCTDN) | BT(B_OCTUP))) fm1_in.buttons = 0;
            if (ui.menu && mi_sec(ui.menu_sel) == MS_SYSTEM) ui.menu = 0;
            frame(); if (!(n % 50)) { uint32_t q, z; ok = tl_blocks_ok(tl_heap, tl_top) && tl_cells_ok(tl.c[0], NTRK * TL_BARS) && trk_on == (TRK_BASE | (uint32_t)TL_ADD(tl.add) << 3) && trk_has(song.sel) && trk[0].p[P_SDIV] == 2 && trk_len(&trk[0]) == tl_r * tl_spb && trk_len(&trk[6]) == tl_r * tl_spb; mx = trk_count() > mx ? trk_count() : mx;
                for (q = 3; q < NPART; q++) if (!trk_has(q)) for (z = 0; z < TL_BARS; z++) ok &= !tl.c[q][z];   /* (a track that is not there has no clips) */ } }
        printf("timeline ui: (up to %u tracks)\n", mx); check(mx > 5, "added tracks were in it");
        fm1_in.notes = fm1_in.buttons = 0; if (song.playing) transport_req = 2; frames(5); check(ok, "random use of every button, key and knob"); }
    (void)i; (void)a; (void)e;
    printf("timeline ui: %s\n", fails ? "FAILED" : "all ok");
    return fails != 0;
}
