/* SPDX-License-Identifier: GPL-3.0-only */
/* test tracks: songs made as a person makes them, with the real keys, buttons and knobs (takes over loops on every track, clips
 * moved, stretched, copied, split, bars repeated, inserted, removed), each in its own tempo, swing and time signature. Then
 * played from bar 1, and what leaves the sequencer (MIDI OUT, and the added tracks' own notes) held against the timeline:
 * every note once, on its step, in time; nothing left sounding; the same again after a save and a power-off.
 *   tracks_test [songs [from [verbose]]]   (tests/run_timeline.sh) */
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
static uint32_t rs = 1; static uint32_t R(uint32_t n) { rs = rs * 1103515245u + 12345u; return (rs >> 16) % n; }
static int verbose, bad;
#define BAD(...) do { bad++; if (verbose || bad < 4) { printf("      "); printf(__VA_ARGS__); printf("\n"); } } while (0)
typedef struct { uint8_t on[NTRK][TL_BARS][TL_SPBX][2]; } sheet_t;        /* what each step starts: how many, their sum */
static sheet_t want, got;
static uint32_t frees(void) { uint32_t i, k, n = 0; for (i = 0; i < NTRK; i++) for (k = 0; k < NVOICE; k++) n += trk[i].v[k].active && trk[i].v[k].gate; return n; }
static void sheet(sheet_t *s)                     /* from the map */
{
    uint32_t t, b, i, k; static track_t x; memset(s, 0, sizeof *s);
    for (t = 0; t < NTRK; t++) { uint8_t on[4]; uint32_t n = 0, j; if (!trk_has(t)) continue;
        for (b = 0; b < TL_BARS; b++) { if (!(tl.c[t][b] & TLC_H) || (tl.c[t][b] & (TLC_IN | TLC_ST)) != TLC_IN) n = 0; if (!(tl.c[t][b] & TLC_H)) continue;
            memset(&x, 0, sizeof x); for (i = 0; i < NLOCK; i++) x.lock[i].step = LOCK_FREE;
            { static track_t keep; keep = trk[t]; trk[t] = x; trk[t].eng_req = keep.eng_req; tl_decode(&trk[t], 0, tl.c[t][b] & TLC_H); x = trk[t]; trk[t] = keep; }
            for (i = 0; i < tl_spb; i++) { uint8_t *o = s->on[t][b][i];
                if (t == TRK_DRUM) { uint32_t m = dstep_mask(&x.dstep[i]); for (k = 0; k < 16; k++) if (m >> k & 1u) { uint32_t h = 1u + dstep_rat(&x.dstep[i], k); o[0] += h; o[1] += h * LANE_NOTE[k]; } continue; }
                if (x.step[i].time == ST_TIE) continue; if (x.step[i].time != ST_NOTE) { n = 0; continue; }
                for (k = 0; k < x.step[i].n; k++) { for (j = 0; j < n && on[j] != x.step[i].note[k]; j++) ; if ((x.step[i].flags & SF_CONT(k)) && j < n) continue;
                    if (x.step[i].flags & SF_CONT(k)) { x.step[i].note[k] = 128; continue; }   /* (the tail of a note cut off from it: not heard) */
                    { uint32_t h = 1u + ((x.step[i].rat >> (2 * k)) & 3u); o[0] += h; o[1] += h * x.step[i].note[k]; } }
                n = x.step[i].n; memcpy(on, x.step[i].note, 4); } } }
}
static uint32_t where_b[NTRK], where_s[NTRK];
static double u16s;                                /* samples a 1/16 */
static double play(sheet_t *s, uint32_t *late)     /* from bar 1 to the end: into *s; the seconds it took */
{
    uint32_t n = 0, t, k = 0, e = tl_end; static int32_t o[CTL * 2]; uint32_t was[NTRK], ons = 0, offs = 0, seen[NTRK][4]; memset(s, 0, sizeof *s); memset(seen, 0, sizeof seen); *late = 0;
    for (t = 0; t < NTRK; t++) was[t] = SEQ_NONE; mo_r = mo_w; tl_loop_set(tl.lp_a, tl.lp_n, 0); tl_cur = 0; frames(4); transport_req = 1;
    do { mix_block(o, CTL); n += CTL; if (!(++k % 44)) { fm1_ms += 16; tl_service(); }
        for (t = 0; t < NTRK; t++) if (trk[t].seq_abs != was[t] && trk[t].seq_abs != SEQ_NONE && song.playing) { double at, d; was[t] = trk[t].seq_abs; where_b[t] = tl_win[trk[t].seq_idx / tl_spb]; where_s[t] = trk[t].seq_idx % tl_spb;
            if (where_b[t] < TL_BARS && !trk[t].micro[trk[t].seq_idx] && !((where_s[t] & 1) && (song.g[G_SWING] + trk[t].p[P_SSWING]))) { at = ((double)where_b[t] * tl_spb + where_s[t]) * u16s; d = fabs(n - CTL - at); if (d > *late) *late = (uint32_t)d; } }
        for (; mo_r != mo_w; mo_r++) { uint32_t q = midi_out_q[mo_r % MQ], st = q >> 8 & 0xF0, ch = q >> 8 & 15, nt = q >> 16 & 127; t = ch == 9 ? TRK_DRUM : ch; if (st == 0x80) offs++; if (st != 0x90) continue; ons++;
            if (ch != 9 && ch > 2) { BAD("a note on channel %u", ch + 1); continue; } if (where_b[t] < TL_BARS) { s->on[t][where_b[t]][where_s[t]][0]++; s->on[t][where_b[t]][where_s[t]][1] += (uint8_t)nt; } }
    } while ((song.playing || n < 9000) && n < (e + 3) * tl_spb * u16s);
    if (song.playing) { BAD("still playing after the end"); transport_req = 2; }
    frames(4); for (; mo_r != mo_w; mo_r++) { uint32_t q = midi_out_q[mo_r % MQ], st = q >> 8 & 0xF0; ons += st == 0x90; offs += st == 0x80; }
    if (ons != offs) BAD("%u notes on, %u off", ons, offs); if (frees()) BAD("%u notes left sounding", frees());
    return n / (double)FS;
}
static void compare(const sheet_t *a, const sheet_t *b, const char *w)
{
    uint32_t t, x, i; for (t = 0; t < NTRK; t++) if (t < 3 || t == TRK_DRUM) for (x = 0; x < TL_BARS; x++) for (i = 0; i < tl_spb; i++) if (a->on[t][x][i][0] != b->on[t][x][i][0] || a->on[t][x][i][1] != b->on[t][x][i][1])
        BAD("%s: track %u bar %u step %u: %u notes (%u), not %u (%u)", w, trk_pos(t) + 1, x + 1, i + 1, b->on[t][x][i][0], b->on[t][x][i][1], a->on[t][x][i][0], a->on[t][x][i][1]);
}
static void bars_go(double bars) { frames((uint32_t)(bars * tl_spb * u16s / 704)); }
static void take(uint32_t passes, uint32_t bars, uint32_t style)      /* played by hand: a riff of its own, a little off the grid, the same each pass or more */
{
    uint32_t f, n = (uint32_t)(passes * bars * tl_spb * u16s / 704), k, held[27]; memset(held, 0, sizeof held);
    for (f = 0; f < n; f++) { double pos = f * 704.0 / u16s; uint32_t s = (uint32_t)pos, on = (uint32_t)(pos - 704.0 / u16s) != s && f;
        for (k = 0; k < 27; k++) if (held[k] && !--held[k]) fm1_in.notes &= ~(1u << k);
        if (on) { uint32_t dense = style == 0 ? 2 : style == 1 ? 3 : 5, c = style == 2 ? 3 : 1; if (R(dense) == 0) while (c--) { k = key_of_white(R(16)); if (!held[k]) { held[k] = (uint32_t)(u16s / 704 * (style == 0 ? 0.6 : 0.4 + R(style == 2 ? 90 : 50) / 10.0)) + 1; fm1_in.notes |= 1u << k; } } }
        frame(); }
    fm1_in.notes = 0; frames(3);
}
int main(int argc, char **argv)
{
    uint32_t run, runs = argc > 1 ? (uint32_t)atoi(argv[1]) : 24, from = argc > 2 ? (uint32_t)atoi(argv[2]) : 0, fails_ = 0, notes = 0; outdir = "build/host"; verbose = argc > 3;
    for (run = from; run < from + runs; run++) {
        uint32_t i, t, nt, la, ln, late, ed, tn = 0, how, hows = 0; double sec; bad = 0; rs = run * 7919u + 11u;
        memset(flash, 0xFF, sizeof flash); break_in(0, 2, 16); break_in(1, 1, 8); power_on(); frames(3); song.g[G_BPM] = (int16_t)(70 + R(110)); song.g[G_MIDI] = 1; song.g[G_SWING] = (int16_t)(R(3) ? 0 : R(70)); rec_quant_off = !R(3); usb.config = 1;
        { int32_t w = R(3) ? 2 : (int32_t)R(8), h; while ((h = (int32_t)tl_sig(tl.add)) != w) tl_sig_turn(w > h ? 1 : -1); } frames(3); u16s = 60.0 / song.g[G_BPM] / 4 * FS;
        nt = 4 + (R(2) ? R(5) : 0); while (trk_count() < nt) arrange(14);
        ln = 1 + R(8); la = R(4) * 4; if (!bank_ready) bank_resolve();
        for (i = 0; i < nt; i++) {                 /* a take on each track, over the ones before */
            t = trk_at(i); while (song.sel != t) turn(EN_ALGO, trk_pos(t) > trk_pos(song.sel) ? 1 : -1);
            if (t != TRK_DRUM) { turn(EN_PRESET, (int32_t)R(9) - 4); frames(20); }
            tl_loop_set((int32_t)la, (int32_t)ln, 1); tl_cursor((int32_t)la); frames(3);
            how = R(3) ? 0 : 1 + R(5); if (t == TRK_DRUM && how != 3) how = 0; hows |= 1u << how;       /* the arp, a chord a key, the roll (ARP held), a break chopped, a break played */
            if (how == 1) { TSEL->p[P_AMODE] = (int16_t)(1 + R(4)); TSEL->p[P_ARATE] = (int16_t)R(5); } if (how == 2) TSEL->p[P_CHORD] = (int16_t)(1 + R(5)); if (how == 3) song.g[G_ROLL] = (int16_t)R(5);
            if (how >= 4) { uint32_t q; for (q = 0; q < NBANK && !str_eq(BANK[q].name, R(2) ? "BREAK 1" : "BREAK 2"); q++) ; set_engine(ENGI_SAMPLE); if (q < NBANK && bank_pi[q] != 0xFF) apply_preset(bank_pi[q]); frames(30); }
            if (how == 4 && chop_of(TSEL)) { press(B_SCL); frames(20); key(key_of_white(R(16))); release(B_SCL); frames(3); continue; }
            if (how == 3) { fm1_in.buttons |= BT(B_ARP); edges_btn |= BT(B_ARP); frames(30); }
            if (R(2)) { tap(B_REC); frames(2); take(1 + R(3), ln, t == TRK_DRUM ? 0 : R(3)); if (R(2)) { tap(B_REC); bars_go(0.7); } if (song.playing) tap(B_PLAY); if (rec_wait) tap(B_REC); }   /* armed, the first note starts it */
            else { tap(B_PLAY); bars_go(R(100) / 60.0); tap(B_REC); take(1 + R(2), ln, t == TRK_DRUM ? 0 : R(3)); tap(B_REC); frames(3); if (song.playing) tap(B_PLAY); }
            if (how == 3) release(B_ARP); if (how == 1) TSEL->p[P_AMODE] = 0; if (how == 2) TSEL->p[P_CHORD] = 0; frames(8);
        }
        for (ed = 10 + R(30); ed; ed--) {          /* arranged */
            uint32_t w; while (song.sel != trk_at((w = R(nt)) % trk_count())) turn(EN_ALGO, trk_pos(trk_at(w % trk_count())) > trk_pos(song.sel) ? 1 : -1);
            tl_cursor((int32_t)R(la + ln * 3 + 4)); frames(2); w = R(12);
            if (w == 0) turn(EN_K1, (int32_t)R(9) - 4); else if (w == 1) turn(EN_K2, (int32_t)R(9) - 3); else if (w == 2) turn(EN_K3, (int32_t)R(3)); else if (w == 3) { arrange(0); tl_cursor((int32_t)R(40)); arrange(1); } else if (w == 4) arrange(2); else if (w == 5 && !R(3)) arrange(3);
            else if (w == 6) arrange(4); else if (w == 7) arrange(9); else if (w == 8) arrange(10); else if (w == 9 && !R(3)) arrange(11); else if (w == 10) { arrange(12); if (R(2)) arrange(13); } else arrange(5); frames(3);
        }
        if (!tl_end) { tl_cursor(0); continue; }
        frames(4); song.sel = 0; for (i = 0; i < NTRK; i++) if (trk_has(i)) trk[i].p[P_MUTE] = 0; song.solo = 0; frames(3);
        sheet(&want); for (t = 0; t < NTRK; t++) for (i = 0; i < TL_BARS * TL_SPBX; i++) tn += want.on[t][i / TL_SPBX][i % TL_SPBX][0]; notes += tn;
        sec = play(&got, &late); compare(&want, &got, "played"); if (late > 60) BAD("a step %u samples off its place", late);
        { double e = tl_end * tl_spb * u16s / FS; if (fabs(sec - e) > 0.02) BAD("%.2f s long, not %.2f", sec, e); }
        { static tl_song_t was; was = tl; tl_save_now(); frames(3); power_on(); frames(5); usb.config = 1; song.g[G_MIDI] = 1; if (memcmp(tl.mk, was.mk, sizeof was.mk) || tl.add != was.add) BAD("saved: sections or tracks changed"); sheet(&got); compare(&want, &got, "saved"); play(&got, &late); compare(&want, &got, "saved, played"); }
        printf("track %2u: %u/%u, %3d BPM, swing %2d, quantize %s, %u tracks, %3u bars, %4u notes, %5.1f s%s%s%s%s  %s\n", run, TL_SIGS[tl_sig(tl.add)][0], TL_SIGS[tl_sig(tl.add)][1], song.g[G_BPM], song.g[G_SWING], rec_quant_off ? "off" : "on ", trk_count(), tl_end, tn, sec, hows & 2 ? ", arp" : "", hows & 4 ? ", chords" : "", hows & 8 ? ", roll" : "", hows & 48 ? ", break" : "", bad ? "FAIL" : "ok"); fails_ += bad != 0;
    }
    printf("test tracks: %s, %u songs, %u notes\n", fails_ ? "FAILED" : "all ok", runs, notes);
    return fails_ != 0;
}
