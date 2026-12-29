/* SPDX-License-Identifier: GPL-3.0-only */
/* Fableton: seven parts and the drums over the two cores (fx.c units_share). The same output, bit for bit, however they are
 * shared out; each render in a fresh child (as tests/mix_split_test.c) */
#define SLOOP_TIMELINE 1
#define FELUCCA_ARRANGER 1
#define main hostsim_main
#include "hostsim.c"
#undef main
#include <sys/wait.h>
#include <unistd.h>
static void ui_message(const char *s) { (void)s; }
static uint8_t sync_reload;
static void tl_def_sound(uint32_t k) { trk[k].eng_req = 0; }
static uint64_t render(uint32_t scene, int32_t split)
{
    static const uint8_t E[3][7] = {{0, 1, 4, 6, 5, 2, 5}, {10, 9, 8, 7, 9, 3, 11}, {5, 5, 5, 9, 9, 10, 10}};
    uint32_t k, b, i; uint64_t h = 1469598103934665603ull; int32_t o[CTL * 2];
    host_tracks_init(); tl_blank(); tl.add = 15; tl_tracks();
    song.g[G_BPM] = 140; song.g[G_CLOCK] = CLICK_ON;
    for (k = 0; k < NPART; k++) { host_preset(&trk[k], E[scene][k], k); trk[k].p[P_VOICE] = V_POLY; trk[k].p[P_LWAVE] = (int16_t)(k % 6); trk[k].p[P_LRATE] = 100; if (k == 2 || k == 5) trk[k].p[P_ITYPE] = (int16_t)(1 + k % 4); if (k > 2) trk[k].p[P_SLCR] = (int16_t)(k % 3); }
    TDRUM->p[P_SLCR] = SL_STUT; cpu1_units = split;
    song.playing = 1; cpu1_host_mode();
    uint32_t loud = 0;
    for (b = 0; b < 2600; b++) {
        if (b % 90 == 0) trk_note_on(&trk[(b / 90) % NPART], 40 + b % 31, 100);
        if (b % 90 == 70) trk_note_off(&trk[(b / 90) % NPART], 40 + (b - 70) % 31);
        if (b % 120 == 0) drum_on(36 + (b / 120) % 8, 110);
        if (b == 1300) trk[4].p[P_MUTE] = 1;
        mix_block(o, CTL);
        for (i = 0; i < CTL * 2; i++) h = (h ^ (uint32_t)o[i]) * 1099511628211ull, loud += o[i] > 2000;
    }
    if (loud < 5000u || (split && !cpu1_host_jobs())) return b + (uint32_t)split;   /* (nothing heard, nothing shared: no test) */
    return h;
}
int main(void)
{
    static const int32_t M[] = {0, -1, 0xFF, 0x80, 0x55, 0x2A, 0x78};
    uint32_t s, m; int bad = 0;
    for (s = 0; s < 3; s++) {
        uint64_t ref = 0;
        for (m = 0; m < sizeof M / sizeof *M; m++) {
            int p[2]; uint64_t h = 0; if (pipe(p)) return 1;
            if (!fork()) { h = render(s, M[m]); (void)!write(p[1], &h, 8); _exit(0); }
            if (read(p[0], &h, 8) != 8) bad = 1; wait(0); close(p[0]); close(p[1]);
            if (!m) ref = h; else if (h != ref) bad = 1, printf("scene %u split %d: differs\n", s, M[m]);
        }
    }
    printf("fableton split: seven parts and the drums, three scenes, seven ways to share them: %s\n", bad ? "FAILED" : "the same sound, bit for bit");
    return bad;
}
