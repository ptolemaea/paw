/* SPDX-License-Identifier: GPL-3.0-only
 * Copyright (C) 2026 Leo Kuroshita (@kurogedelic), Hügelton Instruments */
/* Engine table: order = PRESETS browsing order (and the engine numbers of the editor protocol). */
#include "dsp.c"
/* SLOOP 2.5: the big per-part state of GRAIN, FM6 and PHYS shares one arena per synth part (a part plays one
 * engine at a time: on a switch the old engine fades out, its voices end, then the new one starts, voice.c
 * engine_block). The first engine to ask for it after another one gets it cleared, as at power-on. */
static void *eng_arena_of(const track_t *t, uint32_t eng);
static inline int32_t voice_amp(int32_t s, const vmod_t *m, uint32_t i) { return mulq15(mulq15(s, amp_at(m, i)), VOICE_FS); }
static inline int32_t soft_knee(int32_t y, int32_t k)   /* linear up to k, then only the peaks saturate */
{
    int32_t a = y < 0 ? -y : y;
    if (a <= k)
        return y;
    a = k + (softclip((a - k) * 2) >> 1);
    return y < 0 ? -a : a;
}
/* (pitch_inc: felucca_tables.h, SLOOP 2.5: from the top octave) */
/* (after Clipper 1.2) UNISON's start-phase spread (voice.c unison_spread): r (Q32: a turn of the note at pitch p16,
 * 1/16 semitone) in turns of an oscillator d16 (1/16 semitone) above it, the share of the same time; per note */
static uint32_t uni_turns(uint32_t r, int32_t p16, int32_t d16)
{
    uint32_t b = pitch_inc((uint32_t)clamp(p16, 0, 2047));
    return b ? (uint32_t)(((uint64_t)r * pitch_inc((uint32_t)clamp(p16 + d16, 0, 2047))) / b) : r;
}

#include "eng_analog.c"
#include "eng_digital.c"
#include "eng_phase.c"
#include "eng_lofi.c"
#include "eng_sample.c"
#include "eng_formant.c"
#include "eng_trio.c"
#include "eng_drawbar.c"
#include "eng_grain.c"
#include "eng_fm6.c"            /* FM6: 6-operator FM, msfa ported (fm6_core.c, Apache-2.0); SLOOP 2.4 */
#include "eng_phys.c"           /* PHYS: physical models, from Felucca 1.0 (DaisySP, Rings: MIT); SLOOP 2.5 */
#include "eng_noise.c"          /* NOISE: from Felucca 1.0; SLOOP 2.5 */

typedef union {
    gr_part_t grain;
    drw_part_t drawbar;                  /* eng_drawbar.c: the part's wheels, percussion and rotary (sloop-lab) */
    fm6_part_t fm6;                      /* eng_fm6.c: six notes and the operator buses */
    uint32_t phys[PHYS_ARENA / 4u];      /* eng_phys.c: two SYMP slots or three small ones */
} eng_arena_t;
#if SLOOP_TIMELINE
/* PAW: seven parts share the room three had. A part holds an arena, or a quarter of one (FM6, WHEEL: their state is
 * small), only while its engine needs it (voice.c engine_block takes and gives back: core 0, before the block's parts are
 * handed out). eng_fits: what the UI asks before a sound: three arenas are enough for any three parts */
#define ARENA_N 3u
#define ARENA_W (PHYS_ARENA / 16u)                /* a quarter, in words */
_Static_assert(sizeof(eng_arena_t) == 16u * ARENA_W && sizeof(fm6_part_t) <= 4u * ARENA_W && sizeof(drw_part_t) <= 4u * ARENA_W, "quarters");
static uint32_t eng_arena[4u * ARENA_N][ARENA_W] __attribute__((section(".pool")));
static uint8_t eng_arena_own[NPART];            /* the engine + 1 whose state is in it, 0 = none */
static uint8_t eng_arena_at[NPART], eng_arena_q[NPART];   /* its first quarter + 1 (0: none), its quarters */
static uint32_t eng_size(uint32_t e) { return e == ENGI_GRAIN || e == ENGI_PHYS ? 4u : e == ENGI_FM6 || e == ENGI_DRAWBAR ? 1u : 0u; }
UI_SMALL static int eng_fits(const track_t *t, uint32_t e)     /* room for engine e on t, with what the song's other tracks play? */
{
    uint32_t k, big = eng_size(e) == 4u, small = eng_size(e) == 1u;
    if (!eng_size(e))
        return 1;
    for (k = 0; k < NPART; k++)
        if (trk_has(k) && &trk[k] != t) {
            big += eng_size(trk[k].eng_req) == 4u;
            small += eng_size(trk[k].eng_req) == 1u;
        }
    return big + (small + 3u) / 4u <= ARENA_N;
}
static uint32_t eng_arena_find(uint32_t q, uint32_t below)   /* q free quarters side by side: the first + 1, 0 none */
{
    uint32_t k, used = 0, a;
    for (k = 0; k < NPART; k++)
        if (eng_arena_at[k])
            used |= ((1u << eng_arena_q[k]) - 1u) << (eng_arena_at[k] - 1u);
    if (q == 4u) {
        for (a = ARENA_N; a-- > 0;)                   /* (the big ones from the end, the small ones from the start) */
            if (!((used >> (4u * a)) & 15u))
                return 4u * a + 1u;
    } else {
        for (a = 0; a < 4u * ARENA_N && a < below; a++)
            if (!((used >> a) & 1u))
                return a + 1u;
    }
    return 0;
}
UI_SMALL static int eng_take(const track_t *t, uint32_t e)     /* part t goes to engine e: its room. 0: none yet (another part gives it back) */
{
    uint32_t p = (uint32_t)(t - trk), q = eng_size(e), k, n;
    if (p >= NPART)
        return 1;
    if (eng_arena_q[p] == q && (!q || eng_arena_at[p]))
        return 1;
    eng_arena_at[p] = eng_arena_q[p] = eng_arena_own[p] = 0;
    if (!q)
        return 1;
    n = eng_arena_find(q, 99u);
    if (!n && q == 4u) {                              /* small ones scattered over two arenas: closed up */
        for (k = 0; k < NPART; k++)
            if (eng_arena_q[k] == 1u && (n = eng_arena_find(1u, eng_arena_at[k] - 1u)) != 0u) {
                memcpy(eng_arena[n - 1u], eng_arena[eng_arena_at[k] - 1u], sizeof eng_arena[0]);
                eng_arena_at[k] = (uint8_t)n;
            }
        n = eng_arena_find(q, 99u);
    }
    eng_arena_at[p] = (uint8_t)n;
    eng_arena_q[p] = (uint8_t)(n ? q : 0u);
    return n != 0u;
}
UI_SMALL static void *eng_arena_of(const track_t *t, uint32_t eng)
{
    uint32_t p = (uint32_t)(t - trk), at;
    if (p >= NPART)
        return 0;
    if (!eng_arena_at[p])
        (void)eng_take(t, eng);                       /* (the tests: an engine set by hand) */
    at = eng_arena_at[p] ? eng_arena_at[p] - 1u : 4u * (p % ARENA_N);
    if (eng_arena_own[p] != eng + 1u) {
        memset(eng_arena[at], 0, 4u * ARENA_W * eng_size(eng));
        eng_arena_own[p] = (uint8_t)(eng + 1u);
    }
    return eng_arena[at];
}
#define ENG_ARENA(p) (eng_arena[eng_arena_at[(p) % NPART] ? eng_arena_at[(p) % NPART] - 1u : 0u])
#else
static eng_arena_t eng_arena[NPART] __attribute__((section(".pool")));
static uint8_t eng_arena_own[NPART];            /* the engine + 1 whose state is in it, 0 = none */
#ifdef ARENA_STATS
static uint32_t eng_arena_claims, eng_arena_bad;   /* host tests: claims, accesses by an engine the part does not play */
#endif
UI_SMALL static void *eng_arena_of(const track_t *t, uint32_t eng)
{
    uint32_t p = (uint32_t)(t - trk);
    if (p >= NPART)
        return 0;
#ifdef ARENA_STATS
    if (t->engine != eng)
        eng_arena_bad++;
#endif
    if (eng_arena_own[p] != eng + 1u) {
        memset(&eng_arena[p], 0, sizeof eng_arena[p]);
        eng_arena_own[p] = (uint8_t)(eng + 1u);
#ifdef ARENA_STATS
        eng_arena_claims++;
#endif
    }
    return &eng_arena[p];
}
#define ENG_ARENA(p) (&eng_arena[(p) % NPART])
#endif

/* fx.c units_split: rendering t this block would draw rng() (libc.c), so t stays on core 0, where the draws
 * keep their order: a sounding voice's slot is not on the part's MODEL (phys_render resets it with a draw).
 * When the arena or the layout is not PHYS's yet, every slot starts over (phys_slot_of): taken as a draw */
static int phys_render_draws(const track_t *t, int32_t model)   /* model: the MODEL this block renders with (fx.c) */
{
    uint32_t p = (uint32_t)(t - trk), md = (uint32_t)model % PM_COUNT, big = md == PM_SYMP, i;
    uint32_t sz = big ? PHYS_SLOT_BIG : PHYS_SLOT_SMALL;
    const uint8_t *a = (const uint8_t *)ENG_ARENA(p);
    if (p >= NPART)
        return 0;
    if (eng_arena_own[p] != ENGI_PHYS + 1u || phys_lay[p] != big + 1u)
        return 1;
    for (i = 0; i < phys_poly(t); i++)
        if (t->v[i].active && ((const phys_slot_t *)(a + i * sz))->model != md)
            return 1;
    return 0;
}
#if FELUCCA_SLICE
#include "eng_slice.c"
#endif

static const engine_t *const ENGINES[NENGINES] = {&ENG_ANALOG, &ENG_DIGITAL, &ENG_PHASE, &ENG_LOFI, &ENG_SAMPLE,
                                                    &ENG_FORMANT, &ENG_TRIO, &ENG_DRAWBAR,   /* 7: ENGI_DRAWBAR (eng_drawbar.c) */
                                                    &ENG_GRAIN,
                                                    &ENG_FM6,    /* 9 (ENGI_FM6): always; SLICE after it (core.h) */
                                                    &ENG_PHYS, &ENG_NOISE,
#if FELUCCA_SLICE
                                                    &ENG_SLICE,
#endif
};
_Static_assert(ENGI_FM6 == 9u, "ENGINES[ENGI_FM6] is FM6");
_Static_assert(ENGI_GRAIN == 8u && ENGI_PHYS == 10u && ENGI_NOISE == 11u && ENGI_SLICE == 12u, "ENGINES[] order");

/* every factory sound as loud as the others: a level trim per preset, 1/2 dB, measured on a phrase
 * that fits the sound (tools/level_presets.py writes preset_trim.h); a track keeps it in P_ED_FX */
#include "preset_trim.h"
static int16_t preset_trim(uint32_t e, uint32_t pi)
{
    return e < PT_ENGINES && pi < PT_MAX ? PRESET_TRIM[e][pi] : 0;
}
