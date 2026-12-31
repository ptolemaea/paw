/* SPDX-License-Identifier: GPL-3.0-only */
/* The firmware as a native program that talks SysEx over stdin / stdout (a 16-bit length, then F0 .. F7), for testing the
 * companion against the real protocol code: web/timeline/test_e2e.mjs. No sound, no hardware.
 * With TL_RT=1 (web/timeline/tester/test_tester.mjs) also notes and sound, each with its time (a double: ms since 1970):
 *   in   2, time, 3 bytes: a MIDI message, played at that time     3, op, a, b: 1 a knob turned (which, + 100 steps), 2 a button (which, down), 3 a key (which, down)
 *        (TL_DROP=1: its sound drops out now and then; TL_LATE=1: it loses 2.9 ms a beat)
 *   out  2, time, 3 bytes: one the FM-1 sent                       4, time, 704 x 2 x 16 bits: what it played from then on */
#define FELUCCA_OTA 1
#define FELUCCA_UAC 0
#include "timeline_ui.h"
#include <math.h>
#include <poll.h>
#include <unistd.h>
#include <time.h>
static uint32_t ota_now_ms(void) { return fm1_ms; }
static uint8_t rx[4096]; static uint32_t rxn;
static void rx_take(void)
{
    while (so_r != so_w) {
        uint32_t pkt = sx_out_q[so_r % SXQ], cin = pkt & 15u, k, nb = cin == 4u || cin == 7u ? 3u : cin == 6u ? 2u : 1u;
        so_r++;
        for (k = 0; k < nb; k++) {
            uint8_t b = (uint8_t)(pkt >> (8u * (k + 1u)));
            if (b == 0xF0u) rxn = 0;
            if (rxn < sizeof rx) rx[rxn++] = b;
            if (b == 0xF7u) { uint8_t h[2] = { (uint8_t)rxn, (uint8_t)(rxn >> 8) }; fwrite(h, 1, 2, stdout); fwrite(rx, 1, rxn, stdout); fflush(stdout); }
        }
    }
}
static void ota_idle(void) { rx_take(); }
static void fl_inval(uint32_t off, uint32_t n) { (void)off; (void)n; }
static int fl_erase4k_quiet(uint32_t off, uint32_t *took) { *took = 0; return st_erase(off); }
static int fl_write(uint32_t off, const uint8_t *s, uint32_t n)   /* a page at a time, as fm1_flash.h */
{ int rc = 0; while (n && !rc) { uint32_t k = 256u - (off & 255u); k = k < n ? k : n; rc = st_prog(off, s, k); off += k, s += k, n -= k; } return rc; }
#include "../firmware/src/editor.c"
static int rd(uint8_t *p, uint32_t n) { while (n) { ssize_t k = read(0, p, n); if (k <= 0) return 0; p += k; n -= (uint32_t)k; } return 1; }
static uint32_t now(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return (uint32_t)(t.tv_sec * 1000 + t.tv_nsec / 1000000); }
/* the notes and the sound as well: a frame (16 ms), its blocks one by one */
static double wall(void) { struct timespec t; clock_gettime(CLOCK_REALTIME, &t); return (double)t.tv_sec * 1000.0 + (double)t.tv_nsec / 1e6; }
static struct { double at; uint32_t pkt; } due[1024];
static uint32_t duen, rt;
static double rt0;                                   /* when its first sample sounded */
static double rtn;                                   /* samples since */
static void put(uint32_t kind, double at, const void *d, uint32_t n)
{ uint32_t l = 9u + n; uint8_t h[11] = { (uint8_t)l, (uint8_t)(l >> 8), (uint8_t)kind }; memcpy(h + 3, &at, 8); fwrite(h, 1, 11, stdout); fwrite(d, 1, n, stdout); }
static void rt_frame(void)
{
    static int32_t o[CTL * 2]; static int16_t pcm[22u * CTL * 2u]; uint32_t q, i, w = 0; double at0 = rt0 + rtn / 44.1;
    for (q = 0; q < 22u; q++) {
        double at = at0 + q * CTL / 44.1;
        for (i = 0; i < duen;) if (due[i].at <= at) { midi_in_event(due[i].pkt); memmove(due + i, due + i + 1, (--duen - i) * sizeof due[0]); } else i++;
        mix_block(o, CTL);
        for (i = 0; i < CTL * 2u; i++) pcm[w++] = (int16_t)(o[i] > 32767 ? 32767 : o[i] < -32768 ? -32768 : o[i]);
        while (mo_r != mo_w) { uint32_t p = midi_out_q[mo_r % MQ]; uint8_t b[3] = { (uint8_t)(p >> 8), (uint8_t)(p >> 16), (uint8_t)(p >> 24) }; mo_r++; put(2, at, b, 3); }
    }
    if (getenv("TL_DROP") && song.playing && fmod(rtn, 44100.0 * 9) < 22 * CTL)          /* late once in 9 s: 3 ms of one sample, as usb.c sends them */
        for (i = 200; i < 200 + 132 * 2; i++) pcm[i] = pcm[198 + (i & 1u)];
    put(4, at0, pcm, sizeof pcm); fflush(stdout); rtn += 22u * CTL;
    if (getenv("TL_LATE") && song.playing) {                  /* a half of sound skipped every beat, as up to PAW 1.4: the song loses its time */
        static uint32_t beat = ~0u;
        if (clk_beat != beat) rt0 += 128 / 44.1, beat = clk_beat;
    }
    ui_input(); ui_leds(); ui_draw(); autosave_tick(); sections_flush(); fm1_ms += 16;
}
int main(int argc, char **argv)
{
    uint32_t t0, i, shot = 0;
    rt = getenv("TL_RT") != 0;
    memset(flash, 0xFF, sizeof flash);
    if (argc > 2) { FILE *f = fopen(argv[2], "rb"); if (f) { fread(flash, 1, sizeof flash, f); fclose(f); } }
    outdir = argc > 1 ? argv[1] : "build/host"; power_on(); usb.config = 1;
    t0 = now() - fm1_ms;
    rt0 = wall();
    for (;;) {
        struct pollfd p = { 0, POLLIN, 0 };
        if (poll(&p, 1, 4) > 0) {
            uint8_t h[2], b[4096]; uint32_t n;
            if (!rd(h, 2)) break;
            n = h[0] | (uint32_t)h[1] << 8;
            if (n > sizeof b || !rd(b, n)) break;
            if (n == 1) { char nm[32]; sprintf(nm, "e2e-%02u", shot++); if (b[0] == 'S') ppm(nm); continue; }
            if (n == 12 && b[0] == 2) { if (duen < 1024u) { memcpy(&due[duen].at, b + 1, 8); due[duen++].pkt = (uint32_t)b[9] >> 4 | (uint32_t)b[9] << 8 | (uint32_t)b[10] << 16 | (uint32_t)b[11] << 24; } continue; }
            if (n == 4 && b[0] == 3) { if (b[1] == 1) encs[panel.enc[b[2]]] += (int32_t)b[3] - 100; else if (b[1] == 3) { if (b[3]) fm1_in.notes |= 1u << b[2]; else fm1_in.notes &= ~(1u << b[2]); } else if (b[3]) edges_btn |= BT(b[2]), fm1_in.buttons |= BT(b[2]); else fm1_in.buttons &= ~BT(b[2]); continue; }
            for (i = 0; i < n; i += 3) {
                uint32_t k = n - i >= 3 ? 3 : n - i, cin = k == 3 && i + 3 < n ? 4u : k == 3 ? 7u : 4u + k;
                midi_in_event(cin | (uint32_t)b[i] << 8 | (k > 1 ? (uint32_t)b[i + 1] << 16 : 0) | (k > 2 ? (uint32_t)b[i + 2] << 24 : 0));
            }
            ed_service(); rx_take();
            sx_ready = 0;
        }
        while (!rt && (int32_t)(now() - t0 - fm1_ms) >= 16) { ed_service(); rx_take(); frame(); if ((int32_t)(now() - t0 - fm1_ms) > 500) t0 = now() - fm1_ms; }
        while (rt && wall() - rt0 - rtn / 44.1 >= 16.0) { ed_service(); rx_take(); rt_frame(); }
    }
    if (argc > 2) { FILE *f = fopen(argv[2], "wb"); if (f) { fwrite(flash, 1, sizeof flash, f); fclose(f); } }
    return 0;
}
