/* SPDX-License-Identifier: GPL-3.0-only */
/* the time signatures: the length of a bar as it plays, the notes in it, the click, the count-in, UNDO, the song in flash
 *   (tests/run_timeline.sh) */
#include "timeline_ui.h"
static void hit(uint32_t t, uint32_t b, uint32_t s, uint32_t note)      /* a note at step s of bar b, through the ring (stopped) */
{
    uint32_t base;
    song.sel = (uint8_t)t; tl_cur = (uint16_t)b; frames(2); base = tl_cur % tl_rm * tl_spb;
    if (t == TRK_DRUM) dstep_set(&trk[t].dstep[base + s], note, LV_NORM, 0);
    else { step_t *q = &trk[t].step[base + s]; memset(q, 0, sizeof *q); q->time = ST_NOTE; q->n = 1; q->note[0] = (uint8_t)note; q->vel = 100; }
    frames(2);
}
static uint32_t bar_note(uint32_t t, uint32_t b, uint32_t s)            /* the note there in the map, 0 none */
{
    static track_t x; uint32_t i; memset(&x, 0, sizeof x); for (i = 0; i < NLOCK; i++) x.lock[i].step = LOCK_FREE;
    x.eng_req = trk[t].eng_req; tl_decode(&x, 0, tl.c[t][b] & TLC_H);
    return x.step[s].time == ST_NOTE && x.step[s].n ? x.step[s].note[0] : 0u;
}
static void sig_to(uint32_t want) { uint32_t now; while ((now = tl_sig(tl.add)) != want) tl_sig_turn(want > now ? 1 : -1); frames(3); }
/* played for `bars`: the samples from one start of bar to the next, as events_block counts them */
static uint32_t bar_len(uint32_t *lo, uint32_t *hi, uint32_t bars)
{
    uint32_t n = 0, last = 0, was = tl_bar, k = 0, seen = 0, q = (uint32_t)tl_q; static int32_t o[CTL * 2]; *lo = ~0u; *hi = 0;
    while (seen < bars + 1 && n < 60000000u) {
        mix_block(o, CTL); n += CTL; if (!(++k % 44)) { fm1_ms += 16; tl_service(); }
        if ((uint32_t)tl_q != q || tl_bar != was) { q = (uint32_t)tl_q; was = tl_bar; if (seen++) { uint32_t d = n - last; if (d < *lo) *lo = d; if (d > *hi) *hi = d; } last = n; }
    }
    return seen;
}
int main(int argc, char **argv)
{
    uint32_t g, b, lo, hi, i; char m[96]; outdir = argc > 1 ? argv[1] : "build/host";
    for (g = 0; g < TL_NSIG; g++) {
        uint32_t s = TL_SIGS[g][0] * 16u / TL_SIGS[g][1], want, ok; int lp;
        memset(flash, 0xFF, sizeof flash); power_on(); frames(3); song.g[G_BPM] = 133; sig_to(g);
        snprintf(m, sizeof m, "%u/%u: %u steps a bar, %u bars in the ring", TL_SIGS[g][0], TL_SIGS[g][1], tl_spb, tl_rm);
        check(tl_spb == s && trk_len(&trk[0]) == tl_rm * s && tl_rm * s <= NSTEP, m);
        for (b = 0; b < 12; b++) { hit(0, b, 0, 40 + b); hit(0, b, s - 1, 70 + b); hit(TRK_DRUM, b, s / 2, b & 15); }
        for (ok = 1, b = 0; b < 12; b++) { ok &= bar_note(0, b, 0) == 40 + b && bar_note(0, b, s - 1) == 70 + b; for (i = 1; i < s - 1; i++) ok &= !bar_note(0, b, i); }
        check(ok, "  its first and last step: written, packed and read again");
        want = (uint32_t)(s * 60.0 / 133 / 4 * FS);
        for (lp = 0; lp < 4; lp++) {                /* straight on; a loop of 1, 3 and 7 bars */
            static const uint8_t N[4] = {0, 1, 3, 7}; uint32_t seen;
            tl_loop_set(2, N[lp] ? N[lp] : 1, N[lp] != 0); tl_cur = N[lp] ? 1 : 0; frames(3); transport_req = 1; frames(1);
            seen = bar_len(&lo, &hi, 9);
            if (!(seen == 10 && lo + 2 * CTL >= want && hi <= want + 2 * CTL)) { printf("    bars %u..%u samples, not %u (%u seen)\n", lo, hi, want, seen); ok = 0; }
            transport_req = 2; frames(6);
        }
        check(ok, "  a bar lasts what it should, straight on and in loops of 1, 3 and 7 bars");
        {   /* what sounds, over 12 bars: every note once, at its place */
            uint32_t at[128], cnt[128], n = 0, k = 0, x, on[128]; static int32_t o[CTL * 2]; memset(cnt, 0, sizeof cnt); memset(on, 0, sizeof on);
            tl_loop_set(0, 4, 0); song.sel = 0; trk[0].p[P_VOICE] = V_POLY; trk[0].p[P_QUANT] = 0; tl_cur = 0; frames(3); transport_req = 1;
            for (n = 0; n < 12 * want + 20000 && (song.playing || n < 1000); n += CTL) { mix_block(o, CTL); if (!(++k % 44)) { fm1_ms += 16; tl_service(); }
                for (x = 0; x < trk[0].seq_n; x++) { uint32_t q = trk[0].seq_notes[x]; if (!on[q]) { on[q] = 1; cnt[q]++; at[q] = n; } } }
            for (ok = 1, b = 0; b < 12; b++) { double e = b * want, l = e + (s - 1) * 60.0 / 133 / 4 * FS; ok &= cnt[40 + b] == 1 && cnt[70 + b] == 1 && fabs(at[40 + b] - e) < 400 && fabs(at[70 + b] - l) < 400;
                if (!ok) { printf("    bar %u: %u x at %u (not %.0f), %u x at %u (not %.0f)\n", b + 1, cnt[40 + b], at[40 + b], e, cnt[70 + b], at[70 + b], l); break; } }
            check(ok, "  every note sounds once, on its step"); check(!song.playing, "  it stops at the end of the song"); if (song.playing) { transport_req = 2; } frames(5);
        }
        {   /* saved, power off and on */
            uint16_t was[TL_BARS]; memcpy(was, tl.c[0], sizeof was); tl_cur = 1; song.sel = 0; frames(3); tl_save_now(); frames(3); power_on(); frames(3);
            for (ok = tl_sig(tl.add) == g && tl_spb == s, b = 0; b < 12; b++) ok &= bar_note(0, b, 0) == 40 + b && bar_note(0, b, s - 1) == 70 + b;
            check(ok, "  saved: there after a power-off");
        }
        ui.msg_t = 0; ui.force = 1; song.sel = 0; tl_cur = 5; frames(4); snprintf(m, sizeof m, "sig-%u-%u", TL_SIGS[g][0], TL_SIGS[g][1]); ppm(m);
        tap(B_SEQ); frames(4); ui.force = 1; frames(2); m[3] = 'n'; ppm(m); tap(B_HOME); frames(3); song.sel = TRK_DRUM; frames(2); tap(B_SEQ); frames(4); m[3] = 'd'; ppm(m); check(tl_cur == 5, "  SEQ opens the cursor's bar"); tap(B_OCTUP); frames(3); tap(B_HOME); frames(3);
        press(B_SAVE); frames(40); m[3] = 'a'; ppm(m); release(B_SAVE); frames(3); press(B_SEQ); frames(40); m[3] = 's'; ppm(m); release(B_SEQ); frames(3); tap(B_HOME); frames(4); m[3] = 'm'; ppm(m); tap(B_HOME); frames(3);
    }
    /* another signature for a song that has notes */
    memset(flash, 0xFF, sizeof flash); power_on(); frames(3); hit(0, 0, 0, 40); hit(0, 0, 13, 41); hit(0, 1, 11, 42); hit(0, 1, 12, 43); song.sel = 0; frames(3);
    press(B_SAVE); frames(40); turn(EN_K3, -1); frames(3); release(B_SAVE); frames(3); check(tl_sig(tl.add) == 1 && tl_spb == 12, "SAVE + KNOB 3 a detent back: 3/4");
    check(bar_note(0, 0, 0) == 40 && bar_note(0, 1, 11) == 42, "what fits in the shorter bar stays"); tl_cur = 0; frames(5); sig_to(2); check(bar_note(0, 0, 13) == 41 && bar_note(0, 1, 12) == 43, "turned back in the same go: all of it there"); sig_to(1); frames(120); sig_to(2); check(!bar_note(0, 0, 13) && !bar_note(0, 1, 12), "what does not is gone");
    undo_swap(0); undo_swap(0); frames(5); check(tl_sig(tl.add) == 2 && bar_note(0, 0, 13) == 41 && bar_note(0, 1, 12) == 43, "UNDO: 4/4 again, with all its notes");
    frames(200); check(bar_note(0, 0, 13) == 41 && trk[0].step[13].note[0] == 41, ".. and they stay");
    sig_to(0); sig_to(7); undo_swap(0); undo_swap(0); undo_swap(0); undo_swap(0); undo_swap(0); undo_swap(0); undo_swap(0); frames(3); check(tl_sig(tl.add) == 2 && bar_note(0, 0, 13) == 41, "through all of them in one turn: one UNDO brings the notes back");
    {   /* while it plays, from the next bar line */
        for (b = 0; b < 8; b++) hit(0, b, 0, 40 + b); song.g[G_BPM] = 120; tl_cur = 0; frames(3); transport_req = 1; frames(20); tl_sig_turn(4); check(tl_spb == 16, "changed while it plays: the bar that plays stays as it is"); bar_len(&lo, &hi, 1); check(tl_spb == 14, ".. the next one is 7/8");
        bar_len(&lo, &hi, 3); check(lo > 77000 && hi < 77400, ".. and lasts 7/8"); undo_swap(0); bar_len(&lo, &hi, 1); bar_len(&lo, &hi, 2); check(tl_spb == 16 && lo > 88000 && hi < 88400, "UNDO while it plays: 4/4 from the next bar"); transport_req = 2; frames(6); }
    {   uint32_t n = 0; song.g[G_CLOCK] = 0; sig_to(5); rec_count = 1; tl_cur = 0; tap(B_REC); tap(B_PLAY); while (!song.playing && n++ < 400) frame(); rec_count = 0; check(n > 90 && n < 97, "the count-in: one bar of 6/8"); transport_req = 2; frames(5); }
    printf("signatures: %s\n", fails ? "FAILED" : "all ok");
    return fails != 0;
}
