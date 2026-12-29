/* SPDX-License-Identifier: GPL-3.0-only */
/* SLOOP TIMELINE: the song in flash (included by project.c). Two copies, A / B, 9 sectors each, in the place of the user
 * sample slot USR4 (0xE7000..0xF8FFF): a sector with a header and the sounds, the map, the sections; then the heap. The
 * header goes last: a save cut short leaves the other copy in charge. SLOOP's own objects (its sections A..D, its autosave)
 * are read once, to make the first song, and never written: with SLOOP 2.8.5 back on the FM-1 they are as they were.
 * Samples in USR4 are never overwritten unasked: until SAVE is pressed twice nothing is kept (tl_save_now). */
#define TLF_MAGIC 0x31474E53u                      /* "SNG1" */
#define TLF_BASE(k) (0xE7000u + (k) * 0x9000u)
#define TLF_META 2560u                             /* the meta part of a song image (tl_meta_t, padded) */
typedef struct { uint32_t magic, seq, words, mcrc, dcrc, crc; } tl_hdr_t;
typedef struct {
    int16_t p[PROJ_NC6], e[8];
    uint8_t x[PROJ_NX6], engine, preset;
} tl_snd_t;
_Static_assert(sizeof(tl_snd_t) == __builtin_offsetof(proj_trk_t, step), "a stored track without its steps");
typedef struct {
    uint32_t ver;                                  /* 1 */
    int16_t g[PROJ_NG];
    uint8_t sel, drdly, rsv[2];
    tl_snd_t t[NTRK];
    tl_song_t s;
} tl_meta_t;
_Static_assert(sizeof(tl_meta_t) <= TLF_META && TLF_META <= sizeof proj_tmp && TLF_META <= ST_PAYLOAD_MAX, "a song's meta part");
static uint32_t tl_seq, tl_saved_gen, tl_saved_mcrc;   /* the copy in charge; the song as flash has it */
static int8_t tl_copy_at = -1;                     /* which copy, -1 none */
static int8_t tl_wr = -1;                          /* a song from the companion on its way into this copy */

UI_SMALL static int tl_usr4(void) { return usr_nz[3] != 0; }     /* samples in USR4: they are in the way */
UI_SMALL static void tl_meta_fill(tl_meta_t *m)
{
    uint32_t i;
    project_t *p = &autosave_buf;
    proj_capture(p);
    memset(m, 0, TLF_META);
    m->ver = 1;
    memcpy(m->g, p->g, sizeof m->g);
    m->sel = p->sel, m->drdly = p->drdly, m->rsv[0] = p->rsv[0], m->rsv[1] = p->rsv[1];
    for (i = 0; i < NTRK; i++) {
        memcpy(&m->t[i], &p->t[i], sizeof m->t[i]);
        m->t[i].p[P_SLEN] = NSTEP;                 /* (the ring's own length is no part of the song) */
    }
    m->s = tl;
}
UI_SMALL static void proj_blank_steps(proj_trk_t *d, int drum)
{
    uint32_t k;
    memset(d->step, 0, sizeof d->step);
    if (!drum)
        for (k = 0; k < NSTEP; k++)
            d->step[k].time = ST_REST;
    memset(d->mf, 0, sizeof d->mf);
    memset(d->lock, 0, sizeof d->lock);
    for (k = 0; k < NLOCK_P; k++)
        d->lock[k].step = LOCK_FREE;
}
/* the sounds, the mix, the map of *m (its heap is in tl_heap, checked): the song is this now */
UI_SMALL static void tl_take_song(const tl_meta_t *m, uint32_t words)
{
    uint32_t i;
    project_t *p = &autosave_buf;
    memset(p, 0, sizeof *p);
    p->magic = PROJ_MAGIC, p->size = sizeof *p;
    memcpy(p->g, m->g, sizeof p->g);
    p->sel = m->sel, p->drdly = m->drdly, p->rsv[0] = m->rsv[0], p->rsv[1] = m->rsv[1];
    for (i = 0; i < NTRK; i++) {
        memcpy(&p->t[i], &m->t[i], sizeof m->t[i]);
        proj_blank_steps(&p->t[i], i == TRK_DRUM);
    }
    fm1_irq_off();
    proj_apply(p, 1);
    song.sel = (uint8_t)(p->sel < NTRK ? p->sel : 0u);
    tl = m->s;
    fm1_irq_on();
    tl_index(words);
    for (i = 0; i < NPART; i++)
        if (p->t[i].preset != 0xFFu && p->t[i].engine >= NENGINES) {   /* (an engine this firmware does not have) */
            set_engine_of(&trk[i], TRK_DEF[i][0]);
            apply_preset_to(&trk[i], TRK_DEF[i][1]);
        }
    tl_ring_len(4);
    tl_service();
    sync_reload = 1;
    ui.force = 1;
}
#if FELUCCA_FLASH
UI_SMALL static int tlf_head(uint32_t k, tl_hdr_t *h)
{
    return !st_read(TLF_BASE(k), h, sizeof *h) && h->magic == TLF_MAGIC && h->crc == st_crc32(h, sizeof *h - 4u) &&
           h->words <= TL_HEAPW;
}
/* a copy's image into proj_tmp and tl_heap, checked. The song in RAM is gone after this: 0 and it is empty */
UI_SMALL static int tlf_read(uint32_t k, uint32_t words, uint32_t mcrc, uint32_t dcrc)
{
    tl_meta_t *m = (tl_meta_t *)(void *)&proj_tmp;
    tl_blank();
    if (words > TL_HEAPW || st_read(TLF_BASE(k) + 256u, m, TLF_META) || st_crc32(m, TLF_META) != mcrc || m->ver != 1u)
        return 0;
    if (words && st_read(TLF_BASE(k) + 0x1000u, tl_heap, words * 4u))
        return 0;
    return st_crc32(tl_heap, words * 4u) == dcrc && tl_song_ok(&m->s, tl_heap, words);
}
UI_SMALL static int tlf_load(void)                 /* the newest good copy: the song is it. 0: none */
{
    tl_hdr_t h[2];
    int ok[2], i, k;
    for (i = 0; i < 2; i++)
        ok[i] = tlf_head((uint32_t)i, &h[i]);
    k = ok[1] && (!ok[0] || h[1].seq > h[0].seq);
    for (i = 0; i < 2; i++, k ^= 1)
        if (ok[k] && tlf_read((uint32_t)k, h[k].words, h[k].mcrc, h[k].dcrc)) {
            tl_take_song((const tl_meta_t *)(const void *)&proj_tmp, h[k].words);
            tl_seq = h[k].seq;
            tl_copy_at = (int8_t)k;
            tl_saved_gen = tl_gen;
            tl_saved_mcrc = h[k].mcrc;
            return 1;
        }
    return 0;
}
UI_SMALL static int tlf_erase(uint32_t k, uint32_t n)
{
    uint32_t i;
    int rc = 0;
    for (i = 0; i < n && !rc; i++) {
        rc = st_erase(TLF_BASE(k) + i * 0x1000u);
        fm1_wdt_feed();
    }
    return rc;
}
UI_SMALL static int tlf_prog(uint32_t off, const void *src, uint32_t n)
{
    int rc = 0;
    const uint8_t *s = src;
    while (n && !rc) {
        uint32_t c = n > 256u ? 256u : n;
        rc = st_prog(off, s, c);
        off += c, s += c, n -= c;
    }
    return rc;
}
UI_SMALL static int tlf_commit(uint32_t k, uint32_t words, uint32_t mcrc, uint32_t dcrc)
{
    tl_hdr_t h = {TLF_MAGIC, tl_seq + 1u, words, mcrc, dcrc, 0}, c;
    h.crc = st_crc32(&h, sizeof h - 4u);
    if (st_prog(TLF_BASE(k), &h, sizeof h) || !tlf_head(k, &c) || memcmp(&c, &h, sizeof h))
        return -7;
    tl_seq = h.seq;
    tl_copy_at = (int8_t)k;
    tl_saved_gen = tl_gen;
    tl_saved_mcrc = mcrc;
    return 0;
}
UI_SMALL static int tl_save(void)                  /* main loop, stopped. 0 kept; -1 samples in the way, else the flash */
{
    tl_meta_t *m = (tl_meta_t *)(void *)&proj_tmp;
    uint32_t k = tl_copy_at == 0 ? 1u : 0u, words;
    int rc;
    if (!flash_ok)
        return -2;
    if (tl_usr4())
        return -1;
    tl_wr = -1;
    tl_sync();
    words = tl_gc();
    tl_meta_fill(m);
    if ((rc = tlf_erase(k, 1u + (words + 1023u) / 1024u)) != 0 || (rc = tlf_prog(TLF_BASE(k) + 256u, m, TLF_META)) != 0 ||
        (rc = tlf_prog(TLF_BASE(k) + 0x1000u, tl_heap, words * 4u)) != 0)
        return rc;
    return tlf_commit(k, words, st_crc32(m, TLF_META), st_crc32(tl_heap, words * 4u));
}
UI_SMALL static int tl_changed(void)
{
    tl_meta_t *m = (tl_meta_t *)(void *)&proj_tmp;
    if (tl_gen != tl_saved_gen)
        return 1;
    tl_meta_fill(m);
    return st_crc32(m, TLF_META) != tl_saved_mcrc;
}

/* ---- the first song: what SLOOP 2.8.5 had on this FM-1. Its sections A..D in the order of its song, else its loop */
UI_SMALL static void tl_unroll(const project_t *p, uint32_t at, uint32_t bars)   /* p's patterns over the bars at .. */
{
    uint32_t k, b, i;
    for (k = 0; k < NTRK; k++) {
        const proj_trk_t *s = &p->t[k];
        track_t *t = &trk[k];
        uint32_t len = (uint32_t)clamp(s->p[P_SLEN], 1, NSTEP), u = div_units((uint32_t)s->p[P_SDIV] % NDIV_STEP), u16 = div_units(2);
        for (b = 0; b < bars && at + b < TL_BARS; b++) {
            uint32_t n;
            for (i = 0; i < TL_SPB; i++) {         /* the step of the pattern that starts in this 1/16 (or goes on) */
                uint64_t from = (uint64_t)(b * TL_SPB + i) * u16;
                uint32_t g = (uint32_t)((from + u - 1u) / u), here = (uint64_t)g * u < from + u16, x = (here ? g : g ? g - 1u : 0u) % len;
                const step_t *st = &s->step[x];
                memset(&t->step[i], 0, sizeof(step_t));
                t->micro[i] = 0;
                step_fill_set(t, i, 0);
                if (here) {
                    t->step[i] = *st;
                    t->micro[i] = (int8_t)clamp(pt_micro(s, x), MICRO_MIN, MICRO_MAX);
                    step_fill_set(t, i, pt_fill(s, x) == 3u ? 0u : pt_fill(s, x));
                } else if (k != TRK_DRUM) {
                    t->step[i].time = st->time == ST_REST ? ST_REST : ST_TIE;
                }
            }
            for (i = 0; i < NLOCK; i++)
                t->lock[i].step = LOCK_FREE;
            if (u == u16)                          /* its locks (on a 1/16 pattern) */
                for (i = 0, n = 0; i < NLOCK_P; i++) {
                    uint32_t q, l = s->lock[i].step;
                    if (l >= len)
                        continue;
                    for (q = 0; q < TL_SPB && n < TL_SPB; q++)
                        if ((b * TL_SPB + q) % len == l) {
                            t->lock[n] = s->lock[i];
                            t->lock[n++].step = (uint8_t)q;
                        }
                }
            n = tl_encode(t, 0, tl_enc);
            n = n ? tl_store(tl_enc, n) : 0u;
            tl.c[k][at + b] = (uint16_t)(n | TLC_IN | (b ? 0u : TLC_ST));
        }
        steps_clear(t);
    }
}
UI_SMALL static void tl_trim(void)                 /* clips with no note at all: none */
{
    uint32_t t, b, a, e;
    for (t = 0; t < NTRK; t++)
        for (b = 0; b < TL_BARS; b = e)
            if (!tl_clip(&tl, t, b, &a, &e)) {
                e = b + 1u;
            } else {
                for (a = b; a < e && !(tl.c[t][a] & TLC_H); a++)
                    ;
                if (a == e)
                    for (a = b; a < e; a++)
                        tl.c[t][a] = 0;
            }
}
UI_SMALL static int tl_import(void)
{
    project_t *q = &autosave_buf;
    uint32_t i, at = 0, first = 1;
    tl_blank();
    for (i = 0; i < arrangement.count && i < ARR_STEPS && at < TL_BARS; i++) {
        uint32_t sc = arrangement.entry[i].scene & 3u, n = arrangement.entry[i].bars;
        if (!proj_import(q, &proj_tmp, st_load(OBJ_PROJECT0 + sc, &proj_tmp, sizeof proj_tmp)))
            continue;                              /* (no such section) */
        if (first)
            proj_apply(q, 1);                      /* the sounds: the first section's */
        first = 0;
        tl_unroll(q, at, n);
        tl_mark_set(at, 0);
        at += n;
    }
    if (first) {                                   /* no song: the loop as it was left, once round its longest track */
        if (!proj_import(q, &proj_tmp, st_load(OBJ_AUTOSAVE, &proj_tmp, sizeof proj_tmp)))
            return 0;
        proj_apply(q, 1);
        for (i = 0, at = 1; i < NTRK; i++) {
            uint32_t n = (uint32_t)(((uint64_t)clamp(q->t[i].p[P_SLEN], 1, NSTEP) * div_units((uint32_t)q->t[i].p[P_SDIV] % NDIV_STEP) +
                                     4u * BEAT_U - 1u) / (4u * BEAT_U));
            if (n > at)
                at = n;
        }
        tl_unroll(q, 0, at > 16u ? 16u : at);
    }
    song.sel = (uint8_t)(q->sel < NTRK ? q->sel : 0u);
    tl_trim();
    tl_ring_len(4);
    tl_reload();
    return tl_end != 0;
}
#endif

UI_SMALL static void autosave_resume(void)         /* power-on */
{
    uint32_t i;
    tl_blank();
#if FELUCCA_FLASH
    if (flash_ok && !tlf_load()) {
        tl_import();
        tl_saved_gen = tl_gen - 1u;
    }
#endif
    for (i = 0; i < NPART; i++)
        trk[i].engine = trk[i].eng_req;            /* (nothing sounds yet: no fade) */
    tl_ring_len(4);
    tl_service();
}
static uint32_t autosave_ms, autosave_checked;
static uint8_t tl_warned;                          /* the samples in the way were said once */
UI_SMALL static void autosave_tick(void)           /* main loop: the song kept when it changed, stopped, quiet, untouched */
{
#if FELUCCA_FLASH
    uint32_t now = fm1_ms;
    ledc_tick();
    if (!flash_ok || song.playing || transport_req || rec_wait || ui.menu || tl_wr >= 0 || now - ui_input_ms < AUTOSAVE_IDLE ||
        now - autosave_ms < AUTOSAVE_GAP || now - autosave_checked < 1000u)
        return;
    autosave_checked = now;
    if (!audio_quiet() || !tl_changed())
        return;
    if (tl_usr4()) {
        if (!tl_warned)
            ui_message("PRESS SAVE TO KEEP");
        tl_warned = 1;
        return;
    }
    tl_save();
    autosave_ms = fm1_ms;
#endif
}
/* SAVE tapped on the timeline */
static void tl_save_now(void)
{
#if FELUCCA_FLASH
    static uint32_t asked;
    int rc;
    if (song.playing || transport_req) {
        ui_message("STOP TO SAVE");
        return;
    }
    if (flash_ok && tl_usr4()) {                   /* asked first: the samples in USR4 go */
        if (!asked || fm1_ms - asked > 4000u) {
            asked = fm1_ms | 1u;
            ui_message("ERASE USR4? SAVE");
            return;
        }
        asked = 0;
        fm1_irq_off();
        usr_nz[3] = 0;
        for (rc = 0; rc < 16; rc++)
            usr_zone[3][rc].n = 0;                 /* (a sounding voice ends instead of reading 0xFF) */
        fm1_irq_on();
    }
    rc = tl_save();
    autosave_ms = fm1_ms;
    ui_message(rc ? "SAVE ERROR" : "SONG SAVED");
#else
    ui_message("SONG IN RAM ONLY");
#endif
}
UI_SMALL static void persist_flush_now(void)       /* before an intentional reset */
{
    settings_save();
#if FELUCCA_FLASH
    if (flash_ok && !song.playing && !tl_usr4() && tl_changed())
        tl_save();
#endif
}
