/* SPDX-License-Identifier: GPL-3.0-only */
/* breaks (chop.c): a break of 16 slices put in USR1, played and chopped with the real keys (tests/run_timeline.sh) */
#include "timeline_ui.h"
#define SN 4000u
static void ima(const int16_t *x, uint32_t n, uint8_t *o)
{
    int32_t pr = 0, ix = 0; uint32_t i;
    for (i = 0; i < n; i++) {
        int32_t st = IMA_STEP[ix], d = x[i] - pr, c = 0, vd = st >> 3;
        if (d < 0) c = 8, d = -d;
        if (d >= st) c |= 4, d -= st, vd += st;
        if (d >= st >> 1) c |= 2, d -= st >> 1, vd += st >> 1;
        if (d >= st >> 2) c |= 1, vd += st >> 2;
        pr = clamp(pr + (c & 8 ? -vd : vd), -32768, 32767); ix = clamp(ix + IMA_IDX[c & 7], 0, 88);
        if (i & 1u) o[i >> 1] |= (uint8_t)(c << 4); else o[i >> 1] = (uint8_t)c;
    }
}
static void break_in(uint32_t k, uint32_t bars, uint32_t nz)   /* slice j: a tone of its own, dying away */
{
    static int16_t x[SN], y[SN]; uint32_t i, j; uint8_t *p = flash + SMP_USER_OFF(k), *d = p + SMP_USER_DATA;
    smp_user_hdr_t h; memset(&h, 0, sizeof h); memset(p, 0xFF, SMP_USER_SIZE);
    h.magic = SMP_USER_MAGIC; h.version = 1; h.nz = (uint8_t)nz; h.rsv = (uint8_t)bars; memcpy(h.name, "TEST", 4); h.data_len = nz * SN;
    for (j = 0; j < nz; j++) {
        for (i = 0; i < SN; i++) x[i] = (int16_t)(20000.0 * exp(-(double)i / 900.0) * sin(i * 0.02 * (j + 2)));
        for (i = 0; i < SN; i++) y[i] = x[SN - 1 - i];
        ima(x, SN, d + j * SN / 2); ima(y, SN, d + (nz + j) * SN / 2);
        h.zone[j] = (smp_zone_t){j * SN / 2, SN, 0, SN - 1, 32768, (int16_t)((60 + j) * 16), 0, 0, (uint8_t)(60 + j), (uint8_t)(60 + j), 0};
    }
    h.crc = st_crc32(d, h.data_len); memcpy(p, &h, sizeof h); smp_user_scan(k);
}
static uint32_t slice_now(void) { uint32_t i; for (i = 0; i < NVOICE; i++) if (TSEL->v[i].active && !TSEL->v[i].s[6]) return ((uint32_t)TSEL->v[i].s[4] & 15u) | (TSEL->v[i].ph[2] ? 16u : 0u) | (TSEL->v[i].s[4] & 0x800 ? 32u : 0u); return 99; }
static uint32_t black(uint32_t b) { uint32_t k; for (k = 0; k < 27u; k++) if ((uint32_t)punch_fx_of_key(k) == 16u + b) return k; return 0; }
static void hold(uint32_t k) { fm1_in.notes |= 1u << k; frame(); }
static void up(uint32_t k) { fm1_in.notes &= ~(1u << k); frame(); }
static double loud(uint32_t blocks) { double e = 0; static int32_t o[CTL * 2]; uint32_t i, q; for (q = 0; q < blocks; q++) { mix_block(o, CTL); for (i = 0; i < CTL * 2; i++) e += (double)o[i] * o[i]; } return e; }
static uint32_t notes_of(uint32_t b, uint32_t *rev, uint32_t *rat, uint32_t *plain)   /* bar b of the selected track, unpacked */
{
    static track_t t; uint32_t i, n = 0; memset(&t, 0, sizeof t); for (i = 0; i < NLOCK; i++) t.lock[i].step = LOCK_FREE;
    tl_decode(&t, 0, tl.c[song.sel][b] & TLC_H);
    for (i = 0; i < 16; i++) if (t.step[i].time == ST_NOTE && t.step[i].n) { uint32_t q = t.step[i].note[0]; assert(q >= 60 && q < 92 && t.step[i].n == 1); n++; *rev += q > 75; *rat += t.step[i].rat != 0; *plain += q == 60 + ((b & 1) * 16 + i) / 2 && !t.step[i].rat; }
    return n;
}
int main(int argc, char **argv)
{
    uint32_t i, a, e, r = 0, q = 0, p = 0, n = 0, bank; double x, y;
    outdir = argc > 1 ? argv[1] : "build/host"; memset(flash, 0xFF, sizeof flash);
    break_in(0, 2, 16); break_in(1, 1, 8); power_on(); frames(3);
    check(usr_brk[0] == 2 && usr_brk[1] == 1 && !usr_brk[2], "two breaks found at power-on");
    for (bank = 0; bank < NBANK && !str_eq(BANK[bank].name, "BREAK 1"); bank++) ;
    bank_resolve(); check(bank < NBANK && bank_pi[bank] != 0xFF && bank_pi[bank + 2] != 0xFF, "PRESETS has BREAK 1 to 3");
    set_engine(ENGI_SAMPLE); apply_preset(bank_pi[bank]); frames(40);
    check(chop_of(TSEL) == 2 && TSEL->p[P_VOICE] == V_MONO && TSEL->engine == ENGI_SAMPLE, "BREAK 1 on the track");
    for (i = 0; i < 16; i++) { hold(key_of_white(i)); if (slice_now() != i) break; up(key_of_white(i)); } check(i == 16, "white key n plays slice n");
    frames(40); hold(black(3)); hold(key_of_white(4)); check(slice_now() == 20, "REVERSE held: the slice backwards"); up(key_of_white(4)); up(black(3)); check(!chop_pads, ".. let go"); frames(60);
    hold(black(4)); hold(key_of_white(4)); check(slice_now() == 36, "HALF held: the slice slow"); up(key_of_white(4)); up(black(4)); frames(60);
    fm1_in.notes |= 1u << key_of_white(2); x = loud(200); y = loud(200); fm1_in.notes = 0; frames(60); check(x > 4 * y, "forwards it dies away");
    hold(black(3)); fm1_in.notes |= 1u << key_of_white(2); x = loud(125); y = loud(125); fm1_in.notes = 0; frames(60); check(y > 4 * x && !chop_pads, "backwards it swells");
    /* its pitch: slice 2 at its own speed lasts SN samples of 22050 Hz = 8000 of 44100 */
    fm1_in.notes |= 1u << key_of_white(2); { static int32_t o[CTL * 2]; for (n = 0; n < 1000; n++) { mix_block(o, CTL); if (n > 2 && slice_now() == 99) break; } } fm1_in.notes = 0; frames(20);
    check(n * CTL > 7800 && n * CTL < 8300, "a slice at its own speed");
    /* SEL held: the clip */
    tl_cur = 4; press(B_SCL); frames(30); ppm("tl-chop"); key(key_of_white(0)); release(B_SCL); frames(3);
    check(tl_clip(&tl, 0, 4, &a, &e) && a == 4 && e == 8, "SEL + key 1: a clip of four bars at the cursor");
    for (n = 0, i = 4; i < 8; i++) n += notes_of(i, &r, &q, &p); check(n == 32 && p == 32 && !r && !q, "the break as it is: 16 slices in 2 bars, twice");
    song.g[G_BPM] = 120; tap(B_PLAY); { uint32_t s = 0, last = 99, seen = 0; for (i = 0; i < 260; i++) { frame(); s = slice_now(); if (s != last && s != 99) seen |= 1u << s; last = s; } check(seen == 0xFFFFu, "it plays: every slice heard"); }
    hold(black(3)); frames(30); check(slice_now() == 99 || slice_now() >= 16, "REVERSE held while it plays"); up(black(3)); frames(30); check(slice_now() == 99 || slice_now() < 16, ".. and back");
    hold(black(1)); { uint32_t hits = 0, was = 0, one = chop_last; for (i = 0; i < 60; i++) { frame(); n = TSEL->v[0].ph[0]; hits += n < was; was = n; } check(hits >= 6 && chop_last == one, "ROLL 1/16 held: the slice again and again, the song's own wait"); } up(black(1));
    hold(black(6)); check(punch.req == PX_STOP, "STOP"); up(black(6)); check(punch.req == -1, ".. and back"); tap(B_PLAY); frames(10);
    { uint16_t was[8]; uint32_t diff = 0, k; memcpy(was, &tl.c[0][4], sizeof was);
      press(B_SCL); frames(30); key(key_of_white(5)); release(B_SCL); frames(3); r = q = p = n = 0; for (i = 4; i < 8; i++) n += notes_of(i, &r, &q, &p);
      printf("chop 5: %u notes, %u reversed, %u rolled, %u as they were\n", n, r, q, p); check(n >= 32 && p < 28 && p > 4, "SEL + key 6: chopped, still the break"); check(tl_clip(&tl, 0, 4, &a, &e) && a == 4 && e == 8, "the same clip");
      memcpy(was, &tl.c[0][4], sizeof was); chop_make(5); check(!memcmp(was, &tl.c[0][4], 8), "the same key again: the same chop"); for (k = 1; k < 16; k++) { chop_make(k); diff += memcmp(was, &tl.c[0][4], 8) != 0; } check(diff == 14, "the others all differ");
      for (i = 0; i < 6; i++) undo_swap(0); chop_make(1); check(undo_swap(0) && undo_swap(1), "undo, redo"); }
    chop_k[0] = chop_k[1] = chop_k[2] = 0; chop_make(9); r = q = p = n = 0; for (i = 4; i < 8; i++) n += notes_of(i, &r, &q, &p); check(p == 32, "all knobs at 0: the break as it is"); chop_k[0] = chop_k[1] = chop_k[2] = 100;
    tap(B_PLAY); for (i = 0; i < 60; i++) { chop_make(i & 15u); frames(7); } check(song.playing, "chopped again and again while it plays"); tap(B_PLAY); chop_k[0] = 50, chop_k[1] = 25, chop_k[2] = 20;
    press(B_SCL); turn(EN_K1, 5); turn(EN_K4, 1); check(chop_k[0] > 50 && TSEL->p[P_E0] == SMP_NSETS + 1, "the knobs: CHOP, the next break"); turn(EN_K4, 1); check(TSEL->p[P_E0] == SMP_NSETS + 1, "an empty slot is passed over"); release(B_SCL);
    chop_make(0); r = q = p = n = 0; for (i = 4; i < 8; i++) { static track_t t; memset(&t, 0, sizeof t); tl_decode(&t, 0, tl.c[0][i] & TLC_H); for (a = 0; a < 16; a++) n += t.step[a].time == ST_NOTE; } check(n == 64, "a break of one bar: a slice each 1/16");
    hold(key_of_white(12)); check(slice_now() == 99, "a key past its slices: silent"); up(key_of_white(12));
    /* recorded */
    TSEL->p[P_E0] = SMP_NSETS; tl_cur = 40; frames(3); tap(B_REC); hold(key_of_white(3)); frames(10); up(key_of_white(3)); hold(black(3)); hold(key_of_white(6)); frames(8); up(key_of_white(6)); up(black(3)); hold(black(2)); frames(30); up(black(2)); frames(200); tap(B_PLAY); frames(5);
    { static track_t t; uint32_t f3 = 0, r6 = 0, rr = 0; memset(&t, 0, sizeof t); for (i = 40; i < 44; i++) { tl_decode(&t, 0, tl.c[0][i] & TLC_H); for (a = 0; a < 16; a++) if (t.step[a].time == ST_NOTE) f3 += t.step[a].note[0] == 63, r6 += t.step[a].note[0] == 60 + 22, rr += t.step[a].rat != 0; } printf("recorded: %u %u %u\n", f3, r6, rr); check(f3 && r6 && rr, "recorded: a slice, one backwards, a roll as ratchets"); }
    /* a drum or a plain sample slot as before */
    song.sel = 1; frames(3); check(!chop_of(TSEL) && kb_map(TSEL, 1) != KB_SILENT, "other tracks: the keys as before"); song.sel = 0;
    { uint32_t s = 5; for (i = 0; i < 6000; i++) { s = s * 1664525u + 1013904223u; if (s >> 31) fm1_in.notes ^= 1u << ((s >> 8) % 27u); if (!((s >> 20) & 15u)) fm1_in.buttons ^= BT(B_SCL); if (!((s >> 14) & 63u)) tap((s >> 24) & 1 ? B_PLAY : B_REC); if (!((s >> 13) & 31u)) turn(EN_K1 + ((s >> 24) & 3u), (s >> 26) & 1 ? 1 : -1); if (!((s >> 12) & 127u)) song.sel = (uint8_t)((s >> 24) & 3u); frame(); } fm1_in.notes = 0; fm1_in.buttons = 0; frames(100); check(!chop_pads, "random keys: nothing left held"); }
    printf(fails ? "chop: %d FAILED\n" : "chop: all ok\n", fails); return fails != 0;
}
