/* SPDX-License-Identifier: GPL-3.0-only */
/* The timeline engine (firmware/src/timeline.c): the packed bars, the sliding ring, playing in order over the whole
 * song, loops of every length, recording into it (straight on, over a loop, over a clip), the clip operations against
 * a plain model of them, undo / redo, the heap when it is full, a song checked before it is taken. */
#define SLOOP_TIMELINE 1
#define FELUCCA_ARRANGER 1
#define main hostsim_main
#include "hostsim.c"
#undef main
#include <assert.h>
static void ui_message(const char *s) { (void)s; }
static uint8_t sync_reload;
static uint32_t def_sounds;
static void tl_def_sound(uint32_t k) { trk[k].eng_req = 0; def_sounds++; }
static int song_ok(void) { return tl_blocks_ok(tl_heap, tl_top) && tl_cells_ok(tl.c[0], NTRK * TL_BARS); }
static void all_tracks(void) { tl.add = 15; tl_reload(); }   /* the song has eight */
static int fails;
static void check(int ok, const char *w) { printf("timeline: %-78s %s\n", w, ok ? "ok" : "FAIL"); fails += !ok; }
typedef struct { uint32_t beat, pos, note; int bar; } ev_t;
static ev_t ev[400000]; static uint32_t nev;
static uint32_t nbars;                          /* bar lines passed (the clock itself is laid back by a loop) */
static void block(void)
{
    int32_t o[CTL * 2]; uint32_t a = drums.age, k;
    { uint32_t bt = clk_beat; mix_block(o, CTL); { static uint32_t lp, lb; if (clk_pos < lp && ++lb % 4u == 0u) nbars++; lp = song.playing ? clk_pos : 0u; if (!song.playing) lb = 0; (void)bt; } }
    if (drums.age != a)
        for (k = 0; k < NDRUM; k++)
            if (drums.v[k].age > a && nev < 400000u) { ev[nev].bar = tl_bar; ev[nev].beat = clk_beat; ev[nev].pos = clk_pos; ev[nev++].note = drums.v[k].note; }
}
static void ms(uint32_t n) { uint32_t i; for (i = 0; i < n; i++) { uint32_t k; for (k = 0; k < 22; k++) block(); fm1_ms += 16; tl_service(); } }
static void bars(uint32_t n) { uint32_t q = nbars; while (song.playing && nbars - q < n) ms(1); }
static void reset(void)
{
    uint32_t i;
    host_tracks_init();
    if (song.playing) seq_stop();
    tl_blank();
    for (i = 0; i < NTRK; i++) { steps_clear(&trk[i]); trk[i].p[P_VOICE] = V_POLY; }
    memset(&drums, 0, sizeof drums); drums.set = -2;
    song.g[G_BPM] = 240; song.rec = 0; rec_wait = 0; song.sel = TRK_DRUM; rec_tempo = 1; rec_count = 0;
    nev = 0; undo_sess = 1; fm1_in.notes = fm1_in.buttons = 0; kb_prev = 0;
    tl_service();
}
static void put_bar(uint32_t b)                 /* bar b says its number: lane b % 16 on step 0, lane b / 16 on step 8 */
{
    tl_cur = (uint16_t)b; tl_service();
    dstep_set(&TDRUM->dstep[(b & 3) * 16], b % 16, LV_NORM, 0);
    dstep_set(&TDRUM->dstep[(b & 3) * 16 + 8], b / 16, LV_NORM, 0);
    tl_service();
}
static int bar_of(uint32_t i) { uint32_t a = 0, b = 0, k; for (k = 0; k < 16; k++) { if (LANE_NOTE[k] == ev[i].note) a = k; if (LANE_NOTE[k] == ev[i + 1].note) b = k; } return (int)(a + 16 * b); }
static uint32_t rnd = 12345; static uint32_t R(uint32_t n) { rnd = rnd * 1664525u + 1013904223u; return (rnd >> 8) % n; }
static void rnd_bar(track_t *t, uint32_t base)
{
    uint32_t i, k;
    for (i = 0; i < 16; i++) {
        step_t *s = &t->step[base + i];
        memset(s, 0, 10); t->micro[base + i] = 0; step_fill_set(t, base + i, 0);
        if (is_drum(t)) { if (R(3) == 0) dstep_set(&t->dstep[base + i], R(16), R(4), R(4)); }
        else { uint32_t c = R(4); s->time = c == 0 ? ST_NOTE : c == 1 ? ST_TIE : ST_REST; if (!c) { s->n = 1 + R(4); for (k = 0; k < s->n; k++) s->note[k] = 36 + R(48); s->vel = R(128); s->flags = R(4); s->lvl = R(256); s->rat = R(3) ? 0 : R(256); } }
        if (R(5) == 0) t->micro[base + i] = (int8_t)(R(64) - 32);
        if (R(7) == 0) step_fill_set(t, base + i, 1 + R(2));
    }
    for (k = 0; k < NLOCK; k++) if (t->lock[k].step / 16 == base / 16 && t->lock[k].step != LOCK_FREE) t->lock[k].step = LOCK_FREE;
    for (k = R(4); k; k--) lock_set(t, base + R(16), P_PAN, (int)R(100) - 50);
}
static uint8_t used_of(uint16_t c) { return (c & TLC_IN) ? ((c & TLC_ST) ? 2 : 1) : 0; }
int main(void)
{
    uint32_t i, k, n;
    reset();
    {   /* pack / unpack */
        uint8_t a[TL_ENC_MAX], b[TL_ENC_MAX]; int ok = 1; uint32_t mx = 0, sum = 0;
        for (i = 0; i < 4000 && ok; i++) {
            track_t *t = &trk[i % NTRK]; uint32_t na, nb, h; step_t s[16]; int8_t mu[16];
            rnd_bar(t, 16); memcpy(s, &t->step[16], sizeof s); memcpy(mu, &t->micro[16], 16);
            na = tl_encode(t, 16, a); if (na > mx) mx = na; sum += na;
            h = tl_store(a, na); if (!na) continue;
            rnd_bar(t, 48);
            tl_decode(t, 48, h); nb = tl_encode(t, 48, b);
            ok = h && na == nb && !memcmp(a, b, na) && !memcmp(s, &t->step[48], sizeof s) && !memcmp(mu, &t->micro[48], 16);
        }
        printf("timeline: a random dense bar packs to %u bytes on average, %u at most\n", sum / 4000, mx);
        check(ok && mx <= TL_ENC_MAX, "4000 random bars packed and unpacked: the same steps, nudges, conditions, locks");
    }
    reset();
    {   /* the whole song in order, then it stops */
        int ok = 1;
        for (i = 0; i < 200; i++) put_bar(i);
        check(tl_end == 200, "200 bars written, each its own clip; the song's end is known");
        tl_cur = 0; tl_service(); nev = 0; seq_start(); check(song.playing, "PLAY");
        while (song.playing && nev < 100000) ms(1);
        ok = nev == 400; for (i = 0; ok && i < 200; i++) ok = bar_of(2 * i) == (int)i && ev[2 * i].bar == (int)i;
        check(ok, "200 bars play in order, each once, on their bar; the song stops at its end");
        for (i = 0, ok = 1; i + 2 < nev && ok; i += 2) ok = ev[i].pos < 240u * CTL * 2u;
        check(ok, "every bar's first step is on the bar line");
        nev = 0; tl_cur = 57; tl_service(); seq_start(); bars(9); seq_stop();
        for (i = 0, ok = nev >= 18; ok && i < 9; i++) ok = bar_of(2 * i) == (int)(57 + i);
        check(ok, "PLAY from bar 58 (not on a group of four): from there on, in order");
    }
    for (k = 1; k <= 9; k++) {   /* loops of 1..9 bars, from inside and from before */
        int ok = 1; char w[90]; uint32_t j;
        for (j = 0; j < 2; j++) {
            uint32_t a = 21, st = j ? a - 2 : a + k / 2, b = st;
            tl_loop_set((int)a, (int)k, 1); tl_cur = (uint16_t)st; tl_service(); nev = 0; seq_start(); bars(3 * k + 4); seq_stop(); tl_service();
            for (i = 0; ok && i < 3 * k + 4; i++) { ok = 2 * i + 1 < nev && bar_of(2 * i) == (int)b; b = b + 1 == a + k ? a : b + 1; }
        }
        snprintf(w, sizeof w, "a loop of %u bars, started inside it and two bars before", k); check(ok, w);
    }
    tl_loop_set(0, 4, 0);
    {   /* the loop switched on while playing, a jump */
        int ok; tl_cur = 0; tl_service(); nev = 0; seq_start(); bars(2); ms(3); tl_loop_set(1, 2, 1); bars(5); tl_loop_set(1, 2, 0); bars(2); tl_jump = 90; bars(3); seq_stop();
        for (i = 0; i + 1 < nev; i += 2) printf("%d ", bar_of(i)); printf("\n");
        { static const int W[] = {0, 1, 2, 1, 2, 1, 2}; for (ok = 1, i = 0; i < 7; i++) ok &= bar_of(2 * i) == W[i]; }
        for (k = 0, i = 0; i + 3 < nev; i += 2) if (bar_of(i) == 90 && bar_of(i + 2) == 91) k = 1;
        check(ok && k, "the loop on and off while playing, a jump to a bar: on the next bar line");
    }
    reset();
    {   /* recording straight on: notes over 11 bars, one held over a bar line */
        int ok; uint32_t a, e; song.sel = 0; tl_cur = 5; tl_service(); rec_wait = 1; transport_req = 1; ms(2);
        check(song.playing && song.rec == 1, "REC, PLAY: it records from the cursor");
        for (i = 0; i < 11; i++) { input_on(&trk[0], 60 + i, 100); ms(8); input_off(&trk[0], 60 + i); if (i == 4) { input_on(&trk[0], 40, 100); ms(70); input_off(&trk[0], 40); } bars(1); }
        transport_req = 2; ms(3);
        ok = tl_clip(&tl, 0, 6, &a, &e); printf("timeline: the take is a clip of bars %u..%u\n", a + 1, e);
        check(ok && a == 5 && e >= 16 && e <= 18, "a take of 11 bars and more is one clip, from its first note on");
        for (n = 0, i = a; i < e; i++) n += (tl.c[0][i] & TLC_H) != 0; check(n >= 11, "its bars hold the notes");
        k = tl_hp; check(k == 1 && undo_swap(0) && tl_end == 0, "one undo step takes the whole take back");
        check(undo_swap(1) && tl_end == e, "redo brings it back");
        for (i = 0; i < NTRK; i++) ok &= !(tl.c[i][5] & TLC_TK); check(ok, "no mark of the take is left in the map");
    }
    reset();
    for (k = 1; k <= 6; k++) {   /* overdub in a loop: a hit a pass, each stays */
        int ok; char w[90]; uint32_t l; reset(); song.sel = TRK_DRUM; tl_loop_set(8, (int)k, 1); tl_cur = 8; tl_service(); rec_wait = 1; transport_req = 1; ms(2);
        for (l = 0; l < 4; l++) { drum_input(l, LV_NORM, 0, 1); bars(k); }
        seq_stop(); song.rec = 0; tl_service(); tl_service();
        for (n = 0, l = 0; l < k; l++) { uint32_t s; tl_cur = (uint16_t)(8 + l); tl_service(); for (s = 0; s < 16; s++) n |= dstep_mask(&TDRUM->dstep[((8 + l) & 3) * 16 + s]); }
        ok = n == 15u && tl_end >= 9 && tl_end <= 8 + k; snprintf(w, sizeof w, "overdub in a loop of %u bars: the hits of four passes are all there", k); check(ok, w);
    }
    reset();
    {   /* the clip operations against a plain model: 6000 random ones on eight tracks, with undo and redo */
        all_tracks();
        static uint8_t cl[NTRK][TL_BARS]; int ok = 1; uint32_t op, cnt[12] = {0};
        (void)cl;
        for (i = 0; i < 60; i++) { song.sel = R(NTRK); tl_cur = R(60); tl_service(); rnd_bar(TSEL, (tl_cur & 3) * 16); tl_service(); }
        for (op = 0; op < 6000 && ok; op++) {
            static tl_song_t before; uint32_t o = R(12), a, e, t; int32_t s; int did = 0;
            song.sel = R(NTRK); tl_cur = R(90); tl_service(); tl_sync(); /* (tails of notes from before a clip: gone, as when it plays) */ t = song.sel; before = tl; fm1_ms += 2000;
            if (o == 0 && tl_clip(&tl, t, tl_cur, &a, &e)) { s = (int32_t)R(30) - 15; did = tl_knob(TO_MOVE, s); s = clamp(s, -(int)a, (int)(TL_BARS - e)); for (n = 0; n < e - a; n++) ok &= (tl.c[t][(int)a + s + (int)n] & TLC_H) == (before.c[t][a + n] & TLC_H); }
            else if (o == 1 && tl_clip(&tl, t, tl_cur, &a, &e)) { s = (int32_t)R(20) - 10; did = tl_knob(TO_LEN, s); s = clamp(s, 1 - (int)(e - a), (int)(TL_BARS - e)); for (n = 0; (int)n < (int)(e - a) + s; n++) ok &= (tl.c[t][a + n] & TLC_H) == (before.c[t][a + n % (e - a)] & TLC_H); { uint32_t a2, e2; ok &= tl_clip(&tl, t, a, &a2, &e2) && a2 == a && e2 == (uint32_t)((int)e + s); } }
            else if (o == 2) did = tl_knob(TO_COPY, (int)R(4));
            else if (o == 3) did = tl_split();
            else if (o == 4 && R(3) == 0) did = tl_del();
            else if (o == 5) did = tl_dup();
            else if (o == 6) { if (tl_copy()) { tl_cur = R(90); before = tl; did = tl_paste() == 1; } }
            else if (o == 7) { tl_loop_set(R(60), 1 + R(8), R(2)); before = tl; did = tl_insert(); if (did) for (t = 0; t < NTRK; t++) for (n = tl_cur; n + tl.lp_n < TL_BARS; n++) ok &= (tl.c[t][n + tl.lp_n] & TLC_H) == (before.c[t][n] & TLC_H); }
            else if (o == 8 && R(3) == 0) { before = tl; did = tl_del_time(); }
            else if (o == 9 && R(2)) { before = tl; did = tl_dup_time(); if (did) for (t = 0; t < NTRK; t++) for (n = 0; n < tl.lp_n; n++) ok &= (tl.c[t][tl.lp_a + n] & TLC_H) == (before.c[t][before.lp_a + n] & TLC_H); }
            else if (o == 10) { rnd_bar(TSEL, (tl_cur & 3) * 16); undo_mark(TSEL, undo_sess += 4); tl_service(); }
            else if (o == 11) { if (undo_swap(0)) { if (R(2)) undo_swap(1); } }
            cnt[o] += (uint32_t)did;
            if (did && ok) { static tl_song_t af; tl_sync(); af = tl; ok = undo_swap(0) && !memcmp(&tl.c, &before.c, sizeof tl.c); if (ok) ok = undo_swap(1) && !memcmp(&tl, &af, sizeof tl); }
            for (t = 0; t < NTRK && ok; t++) for (n = 0; n < TL_BARS; n++) {   /* every map: a clip starts with its start, blocks exist */
                uint16_t c = tl.c[t][n]; ok &= !(c & TLC_H) || ((c & TLC_IN) && tl_h_ok(c & TLC_H));
                ok &= !((c & TLC_IN) && !(c & TLC_ST) && (!n || !used_of(tl.c[t][n - 1]))); ok &= !(!(c & TLC_IN) && c); }
            ok &= song_ok();
            if (!ok) printf("op %u kind %u\n", op, o);
        }
        printf("timeline: done:"); for (i = 0; i < 12; i++) printf(" %u", cnt[i]); printf("\n");
        check(ok, "6000 random clip operations: the right bars, undo and redo exact, a sound map after each");
    }
    reset();
    {   /* full: every bar different and dense */
        uint32_t w = 0; int ok = 1; static uint8_t enc[NTRK][TL_BARS][TL_ENC_MAX]; static uint16_t ln[NTRK][TL_BARS];
        all_tracks();
        for (i = 0; i < 200 && !tl_full; i++) for (k = 0; k < NTRK && !tl_full; k++) { song.sel = k; tl_cur = (uint16_t)i; tl_service(); undo_mark(TSEL, undo_sess += 4); rnd_bar(TSEL, (i & 3) * 16); ln[k][i] = (uint16_t)tl_encode(TSEL, (i & 3) * 16, enc[k][i]); tl_service(); if (!tl_full) w++; }
        printf("timeline: %u dense random bars, all different, fit (heap %u of %u words)\n", w, tl_top, TL_HEAPW);
        check(tl_full && w > 120, "the heap full: it says so, nothing breaks");
        for (n = 0, k = 0; k < NTRK; k++) for (i = 0; i < 200; i++) { uint32_t h = tl.c[k][i] & TLC_H; if (h) { ok &= tl_len(h) == ln[k][i] && !memcmp(tl_data(h), enc[k][i], ln[k][i]); n++; } }
        check(ok && n >= w, "every bar that fitted is intact");
        check(song_ok(), "the full song checks out");
        tl_heap[0] ^= 1u << 20; check(!song_ok(), "a damaged one does not"); tl_heap[0] ^= 1u << 20;
    }
    {   /* a real song's size: eight-note lines and a beat, every bar different */
        reset(); tl_full = 0;
        for (i = 0; i < 200 && !tl_full; i++) for (k = 0; k < 4 && !tl_full; k++) { uint32_t s; track_t *t; song.sel = TW(k); tl_cur = (uint16_t)i; tl_service(); t = TSEL;
            for (s = 0; s < 16; s++) { uint32_t x = (i & 3) * 16 + s; if (k == 3) { memset(&t->dstep[x], 0, 10); if (!(s & 1)) dstep_set(&t->dstep[x], 8, LV_NORM, 0); if (R(4) == 0) dstep_set(&t->dstep[x], R(6), LV_NORM, 0); } else { memset(&t->step[x], 0, 10); t->step[x].time = (s & 1) ? ST_TIE : ST_NOTE; if (!(s & 1)) { t->step[x].n = 1; t->step[x].note[0] = 40 + R(40); t->step[x].vel = 100; } } }
            tl_service(); }
        printf("timeline: 8 notes a bar and a beat, never the same bar twice: %u bars of 200 fit\n", i);
        check(i >= 100, "over 100 bars of four tracks with no bar repeated fit in memory");
    }
    {   /* tracks 5 to 8: added, played with the others, gone and back with undo and redo */
        int ok; uint32_t a, e, q, on;
        reset(); check(trk_count() == 4 && trk_at(3) == TRK_DRUM && !trk_has(3), "a new song has four tracks, the drums the fourth");
        tl_edit(); tl.add = 1; tl_reload(); check(trk_count() == 5 && trk_at(4) == 3 && trk_pos(3) == 4, "a fifth track, below the drums");
        song.sel = 3; tl_cur = 0; tl_service(); trk[3].step[0].time = ST_NOTE; trk[3].step[0].n = 1; trk[3].step[0].note[0] = 60; trk[3].step[0].vel = 100; tl_service(); check(tl_clip(&tl, 3, 0, &a, &e) && e == 1, "notes on it are a clip of its own");
        seq_start(); for (on = 0, i = 0; i < 20; i++) { block(); on |= trk[3].v[0].active; } check(on, "it plays"); seq_stop(); ms(80);
        undo_mark(TSEL, undo_sess += 4); tl_wipe(3, 0, TL_BARS); tl.add = 0; tl_reload(); tl_service(); ok = trk_count() == 4 && song.sel == TRK_DRUM && track_empty(&trk[3]) && tl_end == 0; check(ok, "taken out: its clips too, another one is selected");
        check(undo_swap(0) && trk_count() == 5 && tl_clip(&tl, 3, 0, &a, &e) && trk[3].step[0].note[0] == 60, "undo: it is back, with its notes"); check(undo_swap(1) && trk_count() == 4 && tl_end == 0, "redo: gone again"); undo_swap(0);
        /* the room of the big engines: every order of 20000 changes ends with every part on what it asked for, none on top of another */
        all_tracks(); ok = 1;
        for (i = 0; i < 20000 && ok; i++) {
            uint32_t t = R(NPART), en = R(4) ? (const uint8_t[]){ENGI_FM6, ENGI_GRAIN, ENGI_PHYS, ENGI_DRAWBAR}[R(4)] : R(NENGINES), used = 0;
            if (R(9) == 0) { tl.add ^= (uint8_t)(1u << R(4)); tl_tracks(); }
            if (trk_has(t) && eng_fits(&trk[t], en)) trk[t].eng_req = (uint8_t)en;
            if (trk_has(t) && R(3) == 0) { trk[t].p[P_E0] = 0; trk_note_on(&trk[t], 48 + R(24), 100); }
            for (q = R(12); q; q--) block();
            if (R(20) == 0) { panic_req = 255; for (q = 0; q < 700; q++) block();
                for (t = 0; t < NPART; t++) { uint32_t m = eng_arena_at[t] ? ((1u << eng_arena_q[t]) - 1u) << (eng_arena_at[t] - 1u) : 0u; ok &= !(m & used); used |= m; if (trk_has(t)) ok &= trk[t].engine == trk[t].eng_req && eng_arena_q[t] == eng_size(trk[t].engine); else ok &= !m; } }
        }
        check(ok, "GRAIN, PHYS, FM6 and WHEEL share their room among seven parts: 20000 changes while playing, none in another's way");
        /* STUT: four buffers, eight tracks */
        reset(); all_tracks(); for (k = 0; k < NTRK; k++) trk[k].p[P_SLCR] = SL_STUT; block(); for (n = 0, q = 0, k = 0; k < NTRK; k++) { n += sl_at[k] != 0; if (sl_at[k]) ok &= !((q >> sl_at[k]) & 1u), q |= 1u << sl_at[k]; } trk[0].p[P_SLCR] = 0; block(); block();
        check(ok && n == 4 && !sl_at[0] && sl_at[4], "STUT: four tracks repeat at once, a fifth gets the place of one that stops"); for (k = 0; k < NTRK; k++) trk[k].p[P_SLCR] = 0;
    }
    printf("timeline: %s\n", fails ? "FAILED" : "all ok");
    return fails != 0;
}
