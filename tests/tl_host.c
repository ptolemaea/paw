/* SPDX-License-Identifier: GPL-3.0-only */
/* The firmware as a native program that talks SysEx over stdin / stdout (a 16-bit length, then F0 .. F7), for testing the
 * companion against the real protocol code: web/timeline/test_e2e.mjs. No sound, no hardware. */
#define FELUCCA_OTA 1
#define FELUCCA_UAC 0
#include "timeline_ui.h"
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
int main(int argc, char **argv)
{
    uint32_t t0, i, shot = 0;
    memset(flash, 0xFF, sizeof flash);
    if (argc > 2) { FILE *f = fopen(argv[2], "rb"); if (f) { fread(flash, 1, sizeof flash, f); fclose(f); } }
    outdir = argc > 1 ? argv[1] : "build/host"; power_on(); usb.config = 1;
    t0 = now() - fm1_ms;
    for (;;) {
        struct pollfd p = { 0, POLLIN, 0 };
        if (poll(&p, 1, 4) > 0) {
            uint8_t h[2], b[4096]; uint32_t n;
            if (!rd(h, 2)) break;
            n = h[0] | (uint32_t)h[1] << 8;
            if (n > sizeof b || !rd(b, n)) break;
            if (n == 1) { char nm[32]; sprintf(nm, "e2e-%02u", shot++); if (b[0] == 'S') ppm(nm); continue; }
            for (i = 0; i < n; i += 3) {
                uint32_t k = n - i >= 3 ? 3 : n - i, cin = k == 3 && i + 3 < n ? 4u : k == 3 ? 7u : 4u + k;
                midi_in_event(cin | (uint32_t)b[i] << 8 | (k > 1 ? (uint32_t)b[i + 1] << 16 : 0) | (k > 2 ? (uint32_t)b[i + 2] << 24 : 0));
            }
            ed_service(); rx_take();
            sx_ready = 0;
        }
        while ((int32_t)(now() - t0 - fm1_ms) >= 16) { ed_service(); rx_take(); frame(); if ((int32_t)(now() - t0 - fm1_ms) > 500) t0 = now() - fm1_ms; }
    }
    if (argc > 2) { FILE *f = fopen(argv[2], "wb"); if (f) { fwrite(flash, 1, sizeof flash, f); fclose(f); } }
    return 0;
}
