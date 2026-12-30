/* SPDX-License-Identifier: GPL-3.0-only */
/* The audio interrupt (firmware/src/audio.c) against a sound chip that does not wait: two halves of 2.9 ms go round, a half
 * done sets the pending bit (one bit: a second one before the ack is lost). Renders of any length, some past their time: the
 * song must not fall behind.   audio_late_test */
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#define FS 44100u
#define CTL 32u
#define FELUCCA_UAC 0
#define FELUCCA_CPU1 0
#define HALF_FRAMES 128u
#define FM1_AUDIO_HALF 0x80u
#define FM1_TICKS_PER_US 24u
static uint64_t T, flips;                          /* now, in ticks of 24 MHz; halves the chip has finished */
static int pend;
static uint32_t per_ticks(void) { return (uint32_t)(128ull * 24000000ull / FS); }
static void run(uint32_t n)
{ T += n; while ((flips + 1) * per_ticks() <= T) { flips++; pend = 1; } }
static uint32_t fm1_ticks(void) { return (uint32_t)T; }
static uint8_t fm1_audio_pending(void) { return pend ? 0x80u : 0u; }
static void fm1_audio_ack_aux(uint8_t p) { (void)p; }
static uint32_t fm1_audio_free_half(void) { return (uint32_t)(flips & 1u) ^ 1u; }
static void fm1_audio_ack_half(void) { pend = 0; }
static void fm1_audio_init(int32_t *b, uint32_t n, void (*f)(void), uint32_t p) { (void)b, (void)n, (void)f, (void)p; }
static void shed_voice(void) {}
static struct { uint32_t cpu_q8; } song;
static volatile uint32_t audio_late, audio_worst;
static int32_t vis_tap[CTL * 2u];
static uint64_t blocks;
static uint32_t rnd(void) { static uint32_t s = 7; s ^= s << 13; s ^= s >> 17; s ^= s << 5; return s; }
static uint32_t mean, spike, every;                /* a half's render in percent of its time; a longer one each so many */
static void mix_block(int32_t *o, uint32_t n)
{
    static uint32_t q;
    (void)o, (void)n;
    if (!(blocks % 4u))
        q = every && (blocks / 4u) % every == every - 1u ? spike : mean + rnd() % 21u - 10u;
    blocks++;
    run(per_ticks() / 4u * q / 100u);
}
#include "../firmware/src/audio.c"
void isr_alnk0(void) {}
/* mean and spikes in percent of a half; every: a spike each so many halves */
static double play(uint32_t a, uint32_t b, uint32_t c, uint32_t sec, uint32_t *late)
{
    uint64_t main_t = 0;
    mean = a, spike = b, every = c;
    T = flips = blocks = 0, pend = 0; audio_late = 0;
    while (T < (uint64_t)sec * 24000000u) {
        if (!pend) { run(240); main_t += 240; continue; }
        fm1_alnk0_irq();
    }
    *late = audio_late;
    printf("  mean %u %%, every %u a spike of %u %%: the song ran %.3f %% slow, %u late, the main loop had %.0f %%\n", mean, every, spike,
           100.0 - 100.0 * (double)blocks * CTL / FS / sec, audio_late, 100.0 * (double)main_t / (double)T);
    return 100.0 - 100.0 * (double)blocks * CTL / FS / sec;
}
int main(void)
{
    uint32_t l; int ok = 1; double d;
    d = play(64, 64, 0, 60, &l); ok &= d < 0.02 && !l;
    d = play(64, 106, 160, 60, &l); ok &= d < 0.02 && l > 100;            /* (what an FM-1 with eight full tracks did) */
    d = play(70, 150, 40, 60, &l); ok &= d < 0.02;
    d = play(64, 190, 160, 60, &l); ok &= d < 0.02;
    play(120, 120, 0, 10, &l);                                            /* (for good too much: it does not hang) */
    printf("audio interrupt: %s\n", ok ? "all ok" : "FAILED");
    return !ok;
}
