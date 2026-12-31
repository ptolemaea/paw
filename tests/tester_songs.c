/* SPDX-License-Identifier: GPL-3.0-only */
/* the songs web/timeline/tester loads into an FM-1: blank (GATE as songs before 1.4 had it, so that the check of quick notes
 * is one of the firmware), heavy (eight full tracks, an FM6 sound, all the effects, 32 bars).   tester_songs OUT_DIR */
#include "timeline_ui.h"
static void bars_out(const char *dir, const char *name)
{
    char p[300]; tl_hdr_t h; FILE *f; uint32_t k; tl_save_now(); frames(3); k = (uint32_t)tl_copy_at; assert(!st_read(TLF_BASE(k), &h, sizeof h));
    snprintf(p, sizeof p, "%s/%s.bin", dir, name); f = fopen(p, "wb"); assert(f); fwrite(flash + TLF_BASE(k) + 256, 1, TLF_META, f); fwrite(flash + TLF_BASE(k) + 0x1000, 4, h.words, f); fclose(f);
    if (TL_ADD(tl.add)) { snprintf(p, sizeof p, "%s/%s-x.bin", dir, name); f = fopen(p, "wb"); assert(f); fwrite(flash + TLX_BASE(k) + 256, 1, TLX_META, f); fclose(f); }
    printf("%s: %u words, %u bars, %u tracks\n", name, h.words, tl_end, trk_count());
}
static void sound(uint32_t t, uint32_t kind, const char *name) { uint32_t i; for (i = 0; i < NBANK; i++) if (str_eq(BANK[i].name, name)) break; assert(i < NBANK); (void)kind; while (song.sel != t) track_select(t); set_engine(BANK[i].e); apply_preset(bank_pi[i]); frames(30); assert(trk[t].eng_req == BANK[i].e); }
static step_t *at(uint32_t t, uint32_t b, uint32_t s) { while (song.sel != t) track_select(t); if (tl_cur != b) { tl_cur = (uint16_t)b; frames(2); } return &trk[t].step[(b & 3) * 16 + s]; }
static void note(uint32_t t, uint32_t b, uint32_t s, uint32_t len, uint32_t n, uint32_t vel) { step_t *q = at(t, b, s); uint32_t k; if (q->time != ST_NOTE) { memset(q, 0, sizeof *q); q->time = ST_NOTE; q->vel = (uint8_t)vel; } q->note[q->n++] = (uint8_t)n; for (k = 1; k < len; k++) { memset(q + k, 0, sizeof *q); q[k].time = ST_TIE; } }
static void ids(const char *dir)                  /* the numbers of the settings the page turns */
{
    char p[300]; FILE *f; snprintf(p, sizeof p, "%s/ids.json", dir); f = fopen(p, "w"); assert(f);
    fprintf(f, "{\"BPM\": %d, \"CLICK\": %d, \"MIDI\": %d, \"SYNC\": %d, \"ROUTE\": %d, \"CH1\": %d, \"CH2\": %d, \"CH3\": %d, \"DRCH\": %d, \"OTHER\": %d, \"FXCH\": %d, \"RMCH\": %d, \"CLKOUT\": %d, \"P_VOICE\": %d, \"P_LEVEL\": %d}\n",
            G_BPM, G_CLOCK, G_MIDI, G_SYNC, G_ROUTE, G_CH1, G_CH2, G_CH3, G_DRCH, G_CHOTH, G_FXCH, G_RMCH, G_CLKOUT, P_VOICE, P_LEVEL); fclose(f);
}
int main(int argc, char **argv)
{
    static const uint8_t ROOT[4] = {36, 32, 39, 34}, CH[4][3] = {{60, 63, 67}, {60, 63, 68}, {58, 63, 67}, {58, 62, 65}}, MEL[16] = {0, 3, 7, 10, 12, 10, 7, 3, 5, 7, 10, 12, 15, 12, 10, 7};
    uint32_t i, b, s; const char *dir = argc > 1 ? argv[1] : "web/timeline/tester"; outdir = "/tmp";
    memset(flash, 0xFF, sizeof flash); power_on(); frames(3); for (i = 0; i < NTRK; i++) trk[i].p[P_SGATE] = 64; song.g[G_BPM] = 120; bars_out(dir, "blank");
    memset(flash, 0xFF, sizeof flash); power_on(); frames(3); bank_resolve(); for (i = 0; i < 4; i++) arrange(14); song.g[G_BPM] = 124;
    sound(0, 0, "NES BASS"); sound(1, 0, "TINE EP"); sound(2, 0, "WARM PAD"); sound(3, 0, "SYNC LEAD"); sound(4, 0, "KALIMBA"); sound(5, 0, "CHOIR AAH"); sound(6, 0, "WIND");
    for (b = 0; b < 32; b++) { uint32_t c = b >> 1 & 3;
        for (s = 0; s < 16; s += 2) note(0, b, s, 1, ROOT[c] + (s == 6 || s == 14 ? 12 : 0), 100);
        for (i = 0; i < 3; i++) { note(1, b, 0, 3, CH[c][i], 90); note(1, b, 6, 2, CH[c][i], 80); note(1, b, 11, 4, CH[c][i], 90); }
        for (i = 0; i < 3; i++) note(2, b, 0, 16, CH[c][i] - 12, 70);
        for (s = 0; s < 16; s++) note(3, b, s, 1, 60 + MEL[(s + b) & 15], 60 + (s % 4 == 0) * 40);
        for (s = 1; s < 16; s += 3) note(4, b, s, 1, 72 + MEL[(s * 3 + b) & 15], 90);
        for (i = 0; i < 2; i++) note(5, b, 0, 16, CH[c][i] + 12, 60);
        for (s = 2; s < 16; s += 4) note(6, b, s, 2, 84 + MEL[(s + b * 3) & 15] - 12, 80);
        for (s = 0; s < 16; s++) { dstep_t *d; at(TRK_DRUM, b, s); d = &TDRUM->dstep[(b & 3) * 16 + s]; if (s % 4 == 0) dstep_set(d, 0, LV_NORM, 0); if (s == 4 || s == 12) dstep_set(d, 2, LV_NORM, 0); dstep_set(d, s % 4 == 2 ? 5 : 4, s & 1 ? LV_GHOST : LV_NORM, 0); if (b % 4 == 3 && s > 11) dstep_set(d, 9 + (s & 1), LV_NORM, 0); } }
    for (i = 0; i < NPART; i++) { trk[i].p[P_LEVEL] = 58; trk[i].p[P_DLY] = 30; trk[i].p[P_REV] = 40; }
    frames(4); song.sel = 0; tl_cur = 0; frames(4); bars_out(dir, "heavy"); ids(dir); return 0;
}
