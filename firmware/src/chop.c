/* SPDX-License-Identifier: GPL-3.0-only */
/* PAW: breaks. A user slot whose header says so (rsv: its bars, 1, 2 or 4) holds a break: up to 16 zones, one a slice,
 * and in the second half of its data the same slices backwards. It plays on a SAMPLE track, so a chop is a note like any
 * other: 60..75 the slices, + 16 backwards, + 32 an octave down (twice as slow), + 48 both. The idea of the keys and the
 * pads is CHOPPAH's (Laurens Profittlich); the code is PAW's own.
 *   the white keys  the 16 slices
 *   the black keys  held: ROLL 1/8 1/16 1/32 | REVERSE HALF SHUFFLE (of what the song plays too) | STOP GATE LOW ECHO CRUSH
 *                   (the punch-in effects of the whole mix)
 *   SEL held        a white key: the clip chopped anew (chop_make); the knobs how much; the break */
#ifndef CHOP_UI
#define CHOP_N0 60u
static uint8_t usr_brk[SMP_USER_SLOTS];             /* a slot's bars, 0 = no break (smp_user_scan) */
static volatile uint8_t chop_pads, chop_trk;        /* 1 REVERSE 2 HALF 4 SHUFFLE, held on this track */
static volatile uint8_t chop_last = CHOP_N0;        /* the slice played last (what a ROLL pad repeats) */
static volatile uint8_t chop_said;                  /* the pad pressed + 1, for the screen */
static uint32_t chop_rnd(uint32_t *s) { return (*s = *s * 1664525u + 1013904223u) >> 16; }
static uint32_t chop_of(const track_t *t)           /* the bars of the break t plays, 0 none */
{
    uint32_t k = (uint32_t)t->p[P_E0] - SMP_NSETS;
    return !is_drum(t) && t->eng_req == ENGI_SAMPLE && k < SMP_USER_SLOTS && usr_nz[k] ? usr_brk[k] : 0u;
}
/* a note of a break: its zone (as v->s[4]), 0xFFFF none; the voice reads the slice's half of the data (ph[2]) */
UI_SMALL static uint32_t chop_zone(const track_t *t, voice_t *v, uint32_t k)
{
    static uint32_t seed;
    uint32_t j = (uint32_t)v->note - CHOP_N0, held = t == &trk[chop_trk % NTRK] ? chop_pads : 0u;
    if (j > 63u)
        return 0xFFFFu;
    if (held & 4u)
        j = (j & 48u) | (chop_rnd(&seed) & 15u);
    j |= (held & 3u) << 4;
    chop_last = (uint8_t)(CHOP_N0 + j);
    if ((j & 15u) >= usr_nz[k])
        return 0xFFFFu;
    if (j & 16u)
        v->ph[2] = ((const smp_user_hdr_t *)smp_user_xip(k))->data_len / 2u;
    return 0x8400u | (j & 32u) << 6 | k << 5 | (j & 15u);
}
#else
static const char *const CHOP_PAD[11] = {"ROLL 1/8", "ROLL 1/16", "ROLL 1/32", "REVERSE", "HALF SPEED", "SHUFFLE", "STOP", "GATE", "LOW", "ECHO", "CRUSH"};
static uint8_t chop_k[3] = {50, 25, 20};            /* how much: CHOP, ROLLS, REVERSE */
static uint8_t chop_v;                              /* the one made last */
/* the clip under the cursor (none: four bars from it) filled with chop v: 0 the break as it is, 1..15 each its own, the
 * same again for the same knobs. Four bars, then round; the last ones busier */
UI_SMALL static void chop_make(uint32_t v)
{
    uint32_t t = song.sel, bars = chop_of(TSEL), a, e, b, n, prev = 0, seed = v * 40503u + 77u, i, spb = tl_sig_spb(), x5 = spb > 16u;
    if (song.rec) {
        ui_message("STOP REC FIRST");
        return;
    }
    tl_edit();
    if (!tl_clip(&tl, t, tl_cur, &a, &e))
        for (a = tl_cur, e = a + 1u; e < a + 4u && e < TL_BARS && !(tl.c[t][e] & TLC_IN); e++)
            ;
    n = e - a < 4u ? e - a : 4u;
    for (b = 0; b < n; b++) {
        uint32_t h;
        uint8_t *o = tl_enc + 5u + x5;
        memset(tl_enc, 0, 6);
        for (i = 0; i < spb; i++)                   /* (ties: a slice rings on to the next) */
            tl_enc[i < 16u ? i >> 2 : 5u] |= (uint8_t)(1u << (2u * (i & 3u)));
        tl_enc[4] = (uint8_t)(x5 << 7);
        for (i = 0; i < spb; i += bars) {           /* (a bar that is not 4/4: the break goes on over the bar line) */
            uint32_t s = ((b % bars) * spb + i) % (16u * bars) / bars, r = 0, k, at = i;
            uint32_t busy = 2u + (b == n - 1u && i >= 8u) * 2u;
            if (v) {
                if (chop_rnd(&seed) % 200u < chop_k[0] * (s & 7u ? busy : 1u)) {
                    k = chop_rnd(&seed) & 7u;       /* the same place of the other half, another beat's, the last again, any */
                    s = k < 3u ? s ^ 8u : k < 5u ? (s + 4u * k) & 15u : k == 5u ? prev : chop_rnd(&seed) & 15u;
                }
                prev = s;
                if (chop_rnd(&seed) % 600u < chop_k[2] * busy)
                    s |= 16u;
                if (chop_rnd(&seed) % 600u < chop_k[1] * busy)
                    r = 1u + (chop_rnd(&seed) & 1u);
            }
            do {                                    /* a roll: each 1/16 of the slice again, twice or three times */
                tl_enc[at < 16u ? at >> 2 : 5u] += (uint8_t)(1u << (2u * (at & 3u)));
                *o++ = 0x11u;                       /* (a note, how many: tl_encode's bytes) */
                *o++ = r ? 2u : 0u;
                *o++ = (uint8_t)(CHOP_N0 + s);
                *o++ = 1;
                if (r)
                    *o++ = (uint8_t)r;
            } while (r && ++at < i + bars);
        }
        h = tl_store(tl_enc, (uint32_t)(o - tl_enc));
        if (!h)
            tl_full = 1;
        tl_cell(t, a + b, h | TLC_IN | (b ? 0u : TLC_ST));
    }
    for (; a + b < e; b++)
        tl_cell(t, a + b, (tl.c[t][a + b % n] & TLC_H) | TLC_IN);
    chop_v = (uint8_t)v;
    tl_reload();
}
UI_SMALL static void chop_say(void)                 /* once a frame: the pad pressed, by its name */
{
    if (chop_said)
        ui_message(CHOP_PAD[chop_said - 1u]);
    chop_said = 0;
}
UI_SMALL static void chop_knob(uint32_t k, int32_t s)
{
    track_t *t = TSEL;
    int32_t j = t->p[P_E0];
    if (k < 3u) {
        chop_k[k] = (uint8_t)clamp(chop_k[k] + accel(EN_K1 + k, s, 100), 0, 100);
        return;
    }
    do                                              /* the next slot that holds a break */
        j += s < 0 ? -1 : 1;
    while (j >= (int32_t)SMP_NSETS && j < (int32_t)SMP_NALL && !(usr_nz[j - SMP_NSETS] && usr_brk[j - SMP_NSETS]));
    if (j >= (int32_t)SMP_NSETS && j < (int32_t)SMP_NALL)
        t->p[P_E0] = (int16_t)j;
}
UI_SMALL static void chop_tiles(tile_t *q, char *sub, const char **lab, char (*v)[10], int32_t *ratio)
{
    uint32_t i;
    for (i = 0; i < 16u; i++) {
        if (i)
            fmt_int(q[i].lab, (int32_t)i);
        else
            str_cpy(q[i].lab, "as is", 8);
        q[i].bg = i == chop_v ? TE_COL[TC(song.sel)] : TE_G1;
        q[i].fg = i == chop_v ? C_BLACK : C_WHITE;
    }
    str_cpy(sub, "bar ", 24);
    tl_bar_str(sub + 4, tl_cur);
    lab[0] = "chop", lab[1] = "rolls", lab[2] = "reverse", lab[3] = "break";
    for (i = 0; i < 3u; i++) {
        fmt_int(v[i], chop_k[i]);
        ratio[i] = chop_k[i] * 10;
    }
    i = (uint32_t)TSEL->p[P_E0] - SMP_NSETS;
    fmt_int(v[3], (int32_t)i + 1);
    ratio[3] = (int32_t)i * 500;
}
#endif
