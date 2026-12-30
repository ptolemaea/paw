/* SPDX-License-Identifier: GPL-3.0-only */
/* PAW's part of the editor protocol (editor_tl.c, lights, themes) given anything: well-formed asks with random arguments, and
 * noise; while it plays, records and is played on. No access out of bounds, the song always whole.   ed_tl_fuzz [asks [seed]] */
#define FELUCCA_OTA 1
#define FELUCCA_UAC 0
#include "timeline_ui.h"
#include <poll.h>
#include <unistd.h>
#include <time.h>
static uint32_t ota_now_ms(void) { return fm1_ms; }
static uint8_t rx[4096]; static uint32_t rxn, replies;
static void rx_take(void)
{
    while (so_r != so_w) {
        uint32_t pkt = sx_out_q[so_r % SXQ], cin = pkt & 15u, k, nb = cin == 4u || cin == 7u ? 3u : cin == 6u ? 2u : 1u;
        so_r++;
        for (k = 0; k < nb; k++) {
            uint8_t b = (uint8_t)(pkt >> (8u * (k + 1u)));
            if (b == 0xF0u) rxn = 0;
            if (rxn < sizeof rx) rx[rxn++] = b;
            if (b == 0xF7u) { uint8_t h[2] = { (uint8_t)rxn, (uint8_t)(rxn >> 8) }; (void)h; replies++; if (rxn > 2000) printf("a reply of %u bytes\n", rxn); }
        }
    }
}
static void ota_idle(void) { rx_take(); }
static void fl_inval(uint32_t off, uint32_t n) { (void)off; (void)n; }
static int fl_erase4k_quiet(uint32_t off, uint32_t *took) { *took = 0; return st_erase(off); }
static int fl_write(uint32_t off, const uint8_t *s, uint32_t n)   /* a page at a time, as fm1_flash.h */
{ int rc = 0; while (n && !rc) { uint32_t k = 256u - (off & 255u); k = k < n ? k : n; rc = st_prog(off, s, k); off += k, s += k, n -= k; } return rc; }
#include "../firmware/src/editor.c"

static uint32_t x = 88172645u; static uint32_t R(uint32_t m) { x ^= x << 13; x ^= x >> 17; x ^= x << 5; return x % m; }
static void ask(const uint8_t *b, uint32_t n)
{
    uint32_t i; for (i = 0; i < n; i += 3) { uint32_t k = n - i >= 3 ? 3 : n - i, cin = k == 3 && i + 3 < n ? 4u : k == 3 ? 7u : 4u + k;
        midi_in_event(cin | (uint32_t)b[i] << 8 | (k > 1 ? (uint32_t)b[i + 1] << 16 : 0) | (k > 2 ? (uint32_t)b[i + 2] << 24 : 0)); }
    ed_service(); rx_take(); sx_ready = 0;
}
static uint32_t p7(const uint8_t *s, uint32_t n, uint8_t *o) { uint32_t i, k = 0; for (i = 0; i < n; i += 7) { uint32_t j, m = 0, at = k++; for (j = 0; j < 7 && i + j < n; j++) { m |= (uint32_t)(s[i + j] >> 7) << j; o[k++] = s[i + j] & 127; } o[at] = (uint8_t)m; } return k; }
static uint32_t v14w(uint8_t *o, int32_t v) { v += 8192; o[0] = v & 127, o[1] = (v >> 7) & 127; return 2; }
static int whole(void) { uint32_t q, z; if (!(tl_blocks_ok(tl_heap, tl_top) && tl_cells_ok(tl.c[0], NTRK * TL_BARS) && trk_has(song.sel) && tl.lp_n && tl.lp_a + tl.lp_n <= TL_BARS && tl_cur < TL_BARS && trk_len(&trk[0]) == tl_r * tl_spb && tl_r * tl_spb <= NSTEP)) return 0; for (q = 0; q < NTRK; q++) if (trk_len(&trk[q]) != tl_r * tl_spb || trk[q].p[P_SDIV] != 2) return 0; for (q = 3; q < NPART; q++) if (!trk_has(q)) for (z = 0; z < TL_BARS; z++) if (tl.c[q][z]) return 0; for (q = 0; q < TL_MK; q++) if (tl.mk[q].name > TL_MKNAMES || tl.mk[q].bar >= TL_BARS) return 0; return 1; }
int main(int argc, char **argv)
{
    uint32_t n, N = argc > 1 ? (uint32_t)atoi(argv[1]) : 60000; int ok = 1; x ^= (argc > 2 ? (uint32_t)atoi(argv[2]) : 0) * 2654435761u; outdir = "build/host";
    memset(flash, 0xFF, sizeof flash); power_on(); usb.config = 1; frames(3);
    for (n = 0; n < N && ok; n++) {
        uint8_t b[600], *q = b, raw[400]; uint32_t i, k, r = R(100); *q++ = 0xF0; *q++ = ED_HDR0; *q++ = ED_HDR1; *q++ = ED_HDR2;
        if (r < 82) { uint32_t op = R(24); *q++ = 78; *q++ = (uint8_t)op;
            if (op == 9) { static track_t t; uint32_t l; *q++ = (uint8_t)R(9); q += v14w(q, (int32_t)R(210) - 4); *q++ = (uint8_t)R(4); memset(&t, 0, sizeof t); t = trk[R(NTRK)]; for (i = 0; i < 6; i++) ((uint8_t *)&t.step[R(NSTEP)])[R(10)] = (uint8_t)R(256); l = R(6) ? tl_encode(&t, R(3) * tl_spb, raw) : 0; if (!R(4)) { l = R(360); for (i = 0; i < l; i++) raw[i] = (uint8_t)(R(3) ? raw[i] : R(256)); } if (l && !R(6)) raw[R(l)] ^= (uint8_t)(1u << R(8)); q += p7(raw, l, q); }
            else if (op == 15 && R(40)) continue; else if (op == 13 && R(30)) continue;
            else if (R(5)) switch (op) { case 5: *q++ = (uint8_t)R(9); q += v14w(q, (int32_t)R(230) - 10); break; case 6: *q++ = (uint8_t)(1 + R(3)); *q++ = (uint8_t)R(8); q += v14w(q, (int32_t)R(40)); q += v14w(q, (int32_t)R(60) - 30); break; case 7: q += v14w(q, (int32_t)R(220) - 10); q += v14w(q, (int32_t)R(12)); *q++ = (uint8_t)R(3); break;
                case 8: q += v14w(q, (int32_t)R(220) - 5); *q++ = (uint8_t)R(14); break; case 10: q += v14w(q, (int32_t)R(210)); break; case 11: *q++ = (uint8_t)R(8); q += v14w(q, (int32_t)R(205)); q += v14w(q, (int32_t)R(20)); break; case 12: *q++ = (uint8_t)R(8); q += v14w(q, (int32_t)R(40)); *q++ = (uint8_t)R(8); q += v14w(q, (int32_t)R(210) - 5); *q++ = (uint8_t)R(2); break; case 2: q += v14w(q, (int32_t)R(700)); break; default: k = R(8); while (k--) *q++ = (uint8_t)R(128); }
            else { k = R(12); while (k--) *q++ = (uint8_t)R(128); } }
        else if (r < 88) { *q++ = (uint8_t)(79 + R(2)); k = R(70); while (k--) *q++ = (uint8_t)R(128); }
        else if (r < 90) { *q++ = 3; *q++ = (uint8_t)R(2); *q++ = (uint8_t)R(P_COUNT); q += v14w(q, (int32_t)R(300) - 40); }   /* any parameter */
        else if (r < 92) { k = R(560); while (k--) *q++ = (uint8_t)R(128); }
        else { if (R(2)) fm1_in.notes ^= 1u << R(27); else if (R(3) == 0) transport_req = song.playing ? 2 : 1; else if (R(2)) tap(B_REC); else encs[R(7)] += (int32_t)R(5) - 2; frame(); if (!R(30)) fm1_in.notes = 0; continue; }
        *q++ = 0xF7; ask(b, (uint32_t)(q - b)); if (!(n % 7)) frame(); if (!(n % 20)) { if (ui.menu) ui.menu = 0; ok = whole(); if (!ok) printf("ask %u: the song is not whole\n", n); }
    }
    printf("companion's asks: %s, %u asks, %u answers\n", ok ? "all ok" : "FAILED", n, replies); return !ok;
}
