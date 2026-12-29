/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 ptolemaea (PAW) */
/* The FM-1's own code as a WebAssembly module, for "Export as" in the companion: the whole firmware but its drivers, as the
 * tests run it (tests/timeline_ui.h). The companion copies the song, the samples and the banks into it with the editor
 * protocol, as into an FM-1, has it play, and takes the sound out: the same sound, sample by sample, without waiting for it.
 *   paw_boot()        power on, an empty memory
 *   paw_msg()         where a SysEx message goes in, paw_in(n) takes n bytes of it (0: time passes); the messages that came out
 *                     are at paw_out(), one after the other, their length returned
 *   paw_pcm()         where the sound comes out: 16 bit, left and right
 *   paw_play()        from bar 1, no loop, MASTER all the way up
 *   paw_render(n)     n passes of 704 samples -> samples written (n at most PASSES)
 *   paw_playing(), paw_bar(), paw_bars() */
#define FELUCCA_OTA 1
#define FELUCCA_UAC 0
#include "../../../tests/timeline_ui.h"
#define PASSES 64u
#define PASS (22u * CTL)
static uint32_t ota_now_ms(void) { return fm1_ms; }
static uint8_t msg[4096], ans[8192];
static uint32_t ansn, anso;                       /* whole messages; what is written */
static int16_t pcm[PASSES * PASS * 2u];
static void take(void)
{
    while (so_r != so_w) {
        uint32_t pkt = sx_out_q[so_r % SXQ], cin = pkt & 15u, k, nb = cin == 4u || cin == 7u ? 3u : cin == 6u ? 2u : 1u;
        so_r++;
        for (k = 0; k < nb; k++) {
            uint8_t b = (uint8_t)(pkt >> (8u * (k + 1u)));
            if (b == 0xF0u)
                anso = ansn;
            if (anso < sizeof ans)
                ans[anso++] = b;
            if (b == 0xF7u)
                ansn = anso;
        }
    }
}
static void ota_idle(void) { take(); }
static void fl_inval(uint32_t off, uint32_t n) { (void)off; (void)n; }
static int fl_erase4k_quiet(uint32_t off, uint32_t *took) { *took = 0; return st_erase(off); }
static int fl_write(uint32_t off, const uint8_t *s, uint32_t n)      /* a page at a time, as fm1_flash.h */
{
    int rc = 0;
    while (n && !rc) {
        uint32_t k = 256u - (off & 255u);
        k = k < n ? k : n;
        rc = st_prog(off, s, k);
        off += k;
        s += k;
        n -= k;
    }
    return rc;
}
#include "../../../firmware/src/editor.c"
#ifdef __wasm__
#undef __attribute__
#define EXPORT(n) __attribute__((export_name(#n)))
#else
#define EXPORT(n)
#endif
static uint32_t pass(int16_t *to)                 /* 16 ms: the sound, then the main loop once, without the screen */
{
    static int32_t o[CTL * 2u];
    uint32_t q, i;
    for (q = 0; q < 22u; q++) {
        mix_block(o, CTL);
        for (i = 0; to && i < CTL * 2u; i++)
            *to++ = (int16_t)(o[i] > 32767 ? 32767 : o[i] < -32768 ? -32768 : o[i]);
    }
    ed_service();
    take();
    ui_input();
    autosave_tick();
    sections_flush();
    fm1_ms += 16;
    return PASS;
}
EXPORT(paw_boot) void paw_boot(void)
{
    uint32_t i;
    memset(flash, 0xFF, sizeof flash);
    outdir = "";
    power_on();
    usb.config = 1;
    for (i = 0; i < 4u; i++)
        pass(0);
}
EXPORT(paw_msg) uint8_t *paw_msg(void) { return msg; }
EXPORT(paw_out) uint8_t *paw_out(void) { return ans; }
EXPORT(paw_pcm) int16_t *paw_pcm(void) { return pcm; }
EXPORT(paw_in) uint32_t paw_in(uint32_t n)
{
    uint32_t i, w;
    ansn = 0;
    for (i = 0; i < n; i += 3u) {
        uint32_t k = n - i >= 3u ? 3u : n - i, cin = k == 3u && i + 3u < n ? 4u : k == 3u ? 7u : 4u + k;
        midi_in_event(cin | (uint32_t)msg[i] << 8 | (k > 1u ? (uint32_t)msg[i + 1u] << 16 : 0u) | (k > 2u ? (uint32_t)msg[i + 2u] << 24 : 0u));
    }
    ed_service();
    take();
    for (w = 0; !ansn && w < 200u; w++)           /* (some answers come from the main loop) */
        pass(0);
    return ansn;
}
EXPORT(paw_play) void paw_play(void)
{
    uint32_t i;
    for (i = 0; i < 40u; i++)                     /* what was loaded settles: engines, buffers */
        pass(0);
    song.master_q12 = 4096;
    rng_state = 0x1234567u;                       /* what runs freely (on an FM-1 it depends on when PLAY is pressed) starts */
    fx.cho_ph = fx.rev_ph = 0;                    /* from the same place every time: the same song, the same file */
    for (i = 0; i < NTRK; i++) {
        trk[i].lfo_ph = 0;
        trk[i].lfo_rnd = 0;
    }
    tl.lp_on = 0;
    tl_cursor(0);
    tl_sync();
    transport_req = 1;
    ui_input();
}
EXPORT(paw_render) uint32_t paw_render(uint32_t n)
{
    uint32_t i, w = 0;
    for (i = 0; i < n && i < PASSES; i++)
        w += pass(pcm + 2u * w);
    return w;
}
EXPORT(paw_playing) uint32_t paw_playing(void) { return song.playing != 0; }
EXPORT(paw_bar) uint32_t paw_bar(void) { return tl_bar; }
EXPORT(paw_bars) uint32_t paw_bars(void) { return tl_end; }
