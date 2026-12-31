/* SPDX-License-Identifier: GPL-3.0-only */
/* Pads recorded by hand (a player's report, 1.4.2): four bars of chords, each held until the next one is down, the keys of
 * a chord a few ms apart, a little before or after the beat; and the first chord on the "one" after the count-in. Every
 * chord must be in the song: all of its notes, starting on its bar line, held to the next one. */
#define SLOOP_TIMELINE 1
#define FELUCCA_ARRANGER 1
#define main hostsim_main
#include "hostsim.c"
#undef main
static void ui_message(const char *s) { (void)s; }
static uint8_t sync_reload;
static void tl_def_sound(uint32_t k) { trk[k].eng_req = 0; }
static int fails;
static void check(int ok, const char *w) { printf("chords: %-86s %s\n", w, ok ? "ok" : "FAIL"); fails += !ok; }
static uint32_t rnd = 1; static uint32_t R(uint32_t n) { rnd = rnd * 1664525u + 1013904223u; return (rnd >> 8) % n; }
static uint32_t nblk;
static void block(void) { int32_t o[CTL * 2]; mix_block(o, CTL); if (++nblk % 22u == 0u) { fm1_ms += 16; tl_service(); } }
#define BL(ms) ((int32_t)(ms) * (int32_t)(FS / CTL) / 1000)
static void reset(uint32_t bpm)
{
    uint32_t i;
    if (song.playing) seq_stop();
    host_tracks_init(); tl_blank();
    for (i = 0; i < NTRK; i++) { steps_clear(&trk[i]); trk_all_off(&trk[i]); trk[i].p[P_VOICE] = V_POLY; }
    memset(&drums, 0, sizeof drums); drums.set = -2; memset(live_held, 0, sizeof live_held);
    song.g[G_BPM] = (int16_t)bpm; song.rec = 0; rec_wait = 0; song.sel = 0; rec_tempo = 1; rec_count = 0; ci_on = 0; tl_cur = 0;
    undo_sess = 1; fm1_in.notes = fm1_in.buttons = 0; kb_prev = 0; tl_service();
}
typedef struct { int32_t at; uint8_t on, note; } ev_t;
static ev_t ev[512]; static uint32_t nev;
static void add(int32_t at, int on, uint32_t note) { ev[nev].at = at; ev[nev].on = (uint8_t)on; ev[nev++].note = (uint8_t)note; }
static int cmp(const void *a, const void *b) { const ev_t *x = a, *y = b; return x->at != y->at ? (x->at < y->at ? -1 : 1) : (int)x->on - (int)y->on; }
static track_t bt;
static void show(uint32_t bars)
{
    uint32_t b, i, k;
    for (b = 0; b < bars; b++) {
        tl_decode(&bt, 0, tl.c[0][b] & TLC_H); printf("   bar %u:", b + 1);
        for (i = 0; i < 16; i++) { step_t *s = &bt.step[i]; if (s->time == ST_TIE) printf(" -"); else if (s->time == ST_REST || !s->n) printf(" ."); else { printf(" ["); for (k = 0; k < s->n; k++) printf("%s%u%s", k ? " " : "", s->note[k], s->flags & SF_CONT(k) ? "~" : ""); printf("]"); } }
        printf("\n");
    }
}
/* the notes that start in step i of bar b, and the ones that sound in it */
static uint32_t heard(uint32_t b, uint32_t at, uint8_t *st, uint32_t *ns, uint8_t *snd)
{
    uint8_t cur[4]; uint32_t n = 0, i, k, q;
    for (q = 0; q <= b; q++) {
        tl_decode(&bt, 0, tl.c[0][q] & TLC_H);
        for (i = 0; i < 16u && !(q == b && i > at); i++) {
            step_t *s = &bt.step[i]; *ns = 0;
            if (s->time == ST_TIE) continue;
            n = 0; if (s->time == ST_REST) continue;
            for (k = 0; k < s->n; k++) { cur[n++] = s->note[k]; if (!(s->flags & SF_CONT(k))) st[(*ns)++] = s->note[k]; }
        }
    }
    memcpy(snd, cur, 4); return n;
}
static int has(const uint8_t *a, uint32_t n, uint32_t v) { uint32_t i; for (i = 0; i < n; i++) if (a[i] == v) return 1; return 0; }
static const uint8_t TRI[4][4] = {{57, 60, 64}, {53, 57, 60}, {48, 52, 55}, {55, 59, 62}};                    /* Am F C G */
static const uint8_t SEV[4][4] = {{57, 60, 64, 67}, {53, 57, 60, 64}, {48, 52, 55, 59}, {55, 59, 62, 65}};      /* Am7 Fmaj7 Cmaj7 G7 */
static const uint8_t FAR4[4][4] = {{57, 61, 64, 68}, {58, 62, 65, 69}, {59, 63, 66, 70}, {60, 65, 67, 72}};     /* no note in common */
/* early: ms the chord comes before its beat (< 0 after); over: ms the old chord's keys stay down after the new one is; spread: ms */
static int take(const uint8_t c[4][4], uint32_t nn, uint32_t bpm, int early, int over, int spread, int mode, int loud)
{
    int32_t bar = (int32_t)(4u * 60u * FS / CTL / bpm), t0 = 0, now, end; uint32_t i, k, e = 0; int ok = 1;
    reset(bpm); nev = 0;
    for (i = 0; i < 4; i++) for (k = 0; k < nn; k++) {
        int32_t on = (int32_t)i * bar - BL(early) + BL(spread) * (int32_t)R(100) / 100;
        int32_t off = (int32_t)(i + 1u) * bar - BL(early) + (i < 3u ? BL(over) + BL(spread) * (int32_t)R(100) / 100 : -BL(200));
        int same = 0; uint32_t j; if (i < 3u) for (j = 0; j < nn; j++) same |= c[i + 1][j] == c[i][k];
        if (same && over > -20) off = (int32_t)(i + 1u) * bar - BL(early) - BL(20);             /* (the same key again: it has to come up first) */
        add(on, 1, c[i][k]); add(off, 0, c[i][k]);
    }
    qsort(ev, nev, sizeof ev[0], cmp);
    rec_wait = 1;
    if (mode) { rec_count = 1; transport_req = 1; now = -bar; } else { now = ev[0].at; }             /* 1: count-in; 0: the first note starts it */
    end = 4 * bar + BL(100);
    if (!mode) { int32_t s = ev[0].at; for (i = 0; i < nev; i++) ev[i].at -= ev[i].at < bar / 2 ? s : 0; now = 0; }
    for (; now < end; now++) {
        while (e < nev && ev[e].at <= now) { if (ev[e].on) input_on(&trk[0], ev[e].note, 100); else input_off(&trk[0], ev[e].note); e++; }
        block();
    }
    transport_req = 2; for (i = 0; i < 66; i++) block();
    for (i = 0; i < 4; i++) {
        uint8_t st[4], snd[4]; uint32_t ns, n = heard(i, 0, st, &ns, snd);
        for (k = 0; k < nn; k++) ok &= has(st, ns, c[i][k]);
        ok &= n == nn || over > 200;                    /* (held on for real: it may sound into the next one) */
        n = heard(i, 8, st, &ns, snd); for (k = 0; k < nn; k++) ok &= has(snd, n, c[i][k]); ok &= n == nn && !ns;
    }
    if (loud && !ok) { printf("   %u BPM, %d ms early, old keys down %d ms longer, %d ms spread:\n", bpm, early, over, spread); show(5); }
    (void)t0; return ok;
}
int main(int argc, char **argv)
{
    static const int OV[] = {-60, -10, 10, 30, 60, 120, 250}; static const int EA[] = {-28, -12, 0, 12, 28};      /* % of a step off the beat */
    static const struct { const uint8_t (*c)[4]; uint32_t n; const char *w; } CH[] = {{TRI, 3, "triads"}, {SEV, 4, "sevenths, notes in common"}, {FAR4, 4, "four notes, none in common"}};
    uint32_t c, m, o, a, r, i, k; int loud = argc > 1;
    for (m = 0; m < 2; m++) for (c = 0; c < 3; c++) for (o = 0; o < 7; o++) {
        uint32_t ok = 0, n = 0; char w[140], first = 1;
        for (a = 0; a < 5; a++) for (r = 0; r < 4; r++) { int g; rnd = 1u + a * 100u + r; g = take(CH[c].c, CH[c].n, 70 + 30 * r, EA[a] * 150 / (70 + 30 * (int)r), OV[o], 25, (int)m, loud && first); if (!g) first = 0; ok += (uint32_t)g; n++; }
        snprintf(w, sizeof w, "%s, %s, old keys up %d ms after: %u of %u takes whole", m ? "count-in" : "first note starts", CH[c].w, OV[o], ok, n);
        check(ok == n, w);
    }
    {   /* the count-in */
        int32_t bar, now; uint8_t st[4], snd[4]; uint32_t ns, n, q; int ok = 1;
        for (q = 0; q < 6; q++) {               /* one chord, its first key 5, 40, 90 ms before the "one"; let go before it, or held */
            static const int E[3] = {5, 40, 90}; int e = E[q % 3], tap = q > 2; reset(90); bar = 4 * 60 * FS / CTL / 90; rec_wait = 1; rec_count = 1; transport_req = 1;
            for (now = -bar; now < bar; now++) {
                for (k = 0; k < 3; k++) { if (now == -BL(e) + (int32_t)k * BL(4)) input_on(&trk[0], TRI[0][k], 100); if (now == (tap ? -BL(e) + BL(30) : bar - BL(100)) + (int32_t)k) input_off(&trk[0], TRI[0][k]); }
                block(); }
            transport_req = 2; for (i = 0; i < 66; i++) block();
            n = heard(0, 0, st, &ns, snd); for (k = 0; k < 3; k++) ok &= has(st, ns, TRI[0][k]); if (!ok && loud) show(2);
        }
        check(ok, "count-in: a chord 5 to 90 ms before the \"one\", held or already let go: on the first step");
        reset(90); rec_wait = 1; rec_count = 1; transport_req = 1; for (now = -bar; now < bar; now++) { if (now == -bar / 2) input_on(&trk[0], 60, 100); if (now == -bar / 2 + BL(200)) input_off(&trk[0], 60); block(); }
        transport_req = 2; for (i = 0; i < 66; i++) block(); check(!(tl.c[0][0] & TLC_H), "count-in: a note of the second beat, let go, is not recorded");
        reset(90); song.sel = TRK_DRUM; rec_wait = 1; rec_count = 1; transport_req = 1; for (now = -bar; now < bar; now++) { if (now == -bar / 2) drum_input(3, LV_NORM, 0, 1); if (now == -BL(40)) drum_input(0, LV_NORM, 0, 1); block(); }
        transport_req = 2; for (i = 0; i < 66; i++) block(); { static track_t d; memset(&d, 0, sizeof d); tl_tmp_of = TRK_DRUM; tl_decode(&tl_tmp, 0, tl.c[TRK_DRUM][0] & TLC_H); check(dstep_mask(&tl_tmp.dstep[0]) == 1u, "count-in: a kick 40 ms before the \"one\" is on it, a hit two beats before is not"); }
        for (q = 0; q < 2; q++) {               /* the take on: is the first chord heard twice? */
            uint32_t on = 0, a; reset(90); rec_wait = 1; rec_count = 1; transport_req = 1;
            for (now = -bar; now < bar / 2; now++) { if (now == -BL(q ? 40 : 0)) for (k = 0; k < 3; k++) input_on(&trk[0], TRI[0][k], 100); a = vage; block(); (void)a; if (now == BL(20)) on = vage; }
            check(vage == on, q ? "count-in: a chord before the \"one\" sounds once, not again on it" : "count-in: a chord on the \"one\" sounds once"); transport_req = 2; for (i = 0; i < 66; i++) block();
        }
    }
    {   /* a drone under chords, six bars; a held note over a clip's own; a loop */
        int32_t bar = 4 * 60 * FS / CTL / 100, now; int ok = 1; uint8_t st[4], snd[4]; uint32_t ns, n, b;
        reset(100); rec_wait = 1; for (now = 0; now < 6 * bar; now++) { if (now == 0) input_on(&trk[0], 36, 100); if (now == 6 * bar - BL(300)) input_off(&trk[0], 36); for (b = 1; b < 6; b++) { if (now == (int32_t)b * bar - bar / 2) input_on(&trk[0], 60 + b, 100); if (now == (int32_t)b * bar) input_off(&trk[0], 60 + b); } block(); }
        transport_req = 2; for (i = 0; i < 66; i++) block();
        for (b = 0; b < 6; b++) { n = heard(b, 4, st, &ns, snd); ok &= n == 1 && snd[0] == 36 && !ns; if (b < 5) { n = heard(b, 8, st, &ns, snd); ok &= n == 2 && has(snd, n, 36) && ns == 1 && st[0] == 61 + b; n = heard(b, 15, st, &ns, snd); ok &= n == 2; } }
        if (!ok && loud) show(6); check(ok, "a bass note held for six bars under five others: one note, all the way");
        reset(100); tl_loop_set(0, 2, 1); tl_service(); rec_wait = 1; ok = 1;
        for (now = 0; now < 6 * bar; now++) { for (b = 0; b < 6; b++) { if (now == (int32_t)b * bar - (b ? BL(15) : 0)) for (k = 0; k < 4; k++) input_on(&trk[0], FAR4[b % 2][k], 100); if (now == (int32_t)(b + 1) * bar + BL(40)) for (k = 0; k < 4; k++) input_off(&trk[0], FAR4[b % 2][k]); } block(); }
        transport_req = 2; for (i = 0; i < 66; i++) block();
        for (b = 0; b < 2; b++) { n = heard(b, 0, st, &ns, snd); ok &= n == 4 && ns == 4; for (k = 0; k < 4; k++) ok &= has(st, ns, FAR4[b][k]); n = heard(b, 9, st, &ns, snd); ok &= n == 4 && !ns; }
        if (!ok && loud) show(3); check(ok, "a loop of two bars, the same two chords played over it three times: still those two chords");
    }
    return fails;
}
