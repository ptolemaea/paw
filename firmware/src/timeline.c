/* SPDX-License-Identifier: GPL-3.0-only */
/* PAW: the song as a linear arrangement, four to eight tracks x TL_BARS bars of 4/4, as in a DAW.
 *
 * The map. Every track has one cell a bar: is it in a clip, does a clip start there, and which block of notes it
 * plays. A clip is a run of cells; two clips next to each other are told apart by the start flag.
 *
 * The blocks. A bar of notes (16 steps with their nudges, conditions and parameter locks) is packed into 5 to ~290
 * bytes in one heap. A block never changes once written: an edited bar becomes a new block. So copies of a clip cost
 * nothing until one of them is edited (then only that one changes, as in a DAW), and undo is only the map as it was.
 * Blocks nobody refers to any more are collected when the heap is full (tl_gc).
 *
 * The window. The sequencer (seq.c) plays a track's pattern of 64 steps round and round and knows nothing of all
 * this: here that pattern is a ring of four bars that slides along the song. While bar q plays, bar q + 2 is unpacked
 * into the ring by the audio interrupt, and the main loop packs what was played, recorded or edited back into the map
 * (tl_service). Recording, overdub, ties over the bar line, ratchets, nudges and the editors all work on the ring as
 * they always did. A loop of one to four bars is the ring itself.
 *
 * Who writes what: the map and the heap are written by the main loop only (interrupts off around each change); the
 * audio interrupt reads them, writes the ring, and may add an undo step (undo_mark, when a take starts). */
#define TL_BARS 200u                     /* 200 bars: 6:40 at 120 BPM */
#define TL_SPB 16u                       /* 1/16 steps a bar of 4/4; the song's own bar: tl_spb (core.h) */
#define TL_SPBX 20u                      /* .. at most (5/4) */
#define TL_NONE 0xFFFFu
#define TL_HEAPW 8192u                   /* the heap, in words (32 KiB) */
#define TL_HND 640u                      /* blocks at most */
#define TL_HIST 6u                       /* undo steps */
#define TL_MK 16u                        /* section markers */
#define TLC_ST 0x8000u                   /* a cell: a clip starts here */
#define TLC_IN 0x4000u                   /* .. it belongs to a clip */
#define TLC_TK 0x2000u                   /* .. added by the take that runs (trimmed at its end) */
#define TLC_H 0x03FFu                    /* .. its block, 0 = silence */
#define TL_ENC_MAX 352u
typedef struct { uint8_t bar, name; } tl_mark_t;   /* name 0: a free place, else TL_MKN[name - 1] */
typedef struct {
    uint16_t c[NTRK][TL_BARS];
    tl_mark_t mk[TL_MK];
    uint8_t lp_on, lp_a, lp_n;           /* the loop: on, its first bar, its bars */
    uint8_t add;                         /* the added tracks: bit k = part 3 + k, track 5 + k (undo has them too); from bit
                                          * TL_SIG0 on the time signature (TL_SIGS; 0 is 4/4, as every song before 1.4) */
} tl_song_t;
#define TL_NADD (NTRK - 4u)
#define TL_ADD(x) ((x) & ((1u << TL_NADD) - 1u))
#define TL_SIG0 4u
#define TL_NSIG 8u
static const uint8_t TL_SIGS[TL_NSIG][2] = {{2, 4}, {3, 4}, {4, 4}, {5, 4}, {5, 8}, {6, 8}, {7, 8}, {9, 8}};
static uint32_t tl_sig(uint32_t add) { return (add >> TL_SIG0) + 2u & 7u; }   /* a song's `add` -> its row of TL_SIGS */
#define TL_MKNAMES 10u
static const char *const TL_MKN[TL_MKNAMES] = {"INTRO", "VERSE", "PRE", "CHORUS", "BRIDGE", "BREAK", "BUILD", "DROP", "SOLO", "OUTRO"};

static tl_song_t tl __attribute__((section(".pool")));                   /* the song */
#define TL_HIST_A 4u                     /* (where there is room: some here, some there) */
static tl_song_t tl_hist_a[TL_HIST_A] __attribute__((section(".noinit")));   /* undo: the map before each edit */
static tl_song_t tl_hist_b[TL_HIST - TL_HIST_A] __attribute__((section(".pool")));
static uint16_t tl_cb[TL_BARS] __attribute__((section(".noinit")));      /* the clipboard: a clip */
static uint16_t tl_off[TL_HND] __attribute__((section(".noinit")));      /* block -> its word in the heap, 0xFFFF free */
static uint32_t tl_heap[TL_HEAPW];
static uint32_t tl_top;                                 /* words used, collected blocks included */
static uint8_t tl_hx[TL_HIST];                          /* the undo steps in order (indexes into tl_hist) */
static volatile uint8_t tl_hn, tl_hp;                   /* steps kept, steps behind us (the rest: redo) */
static volatile uint8_t tl_lock;                        /* the main loop changes the undo list: the ISR adds nothing */
static uint32_t tl_hnext = 1;                           /* the next block number to try: a number comes back late */
static uint8_t tl_epoch, tl_hround;                     /* bumped when a number is used again (the companion's cache) */
static uint32_t tl_gen;                                 /* bumped at every change of the song (redraw, autosave) */
static uint32_t tl_cb_n;                                /* the clipboard: bars, 0 = empty; */
static uint8_t tl_cb_drum;                              /* .. of the drum track */
static uint8_t tl_full;                                 /* no room for a bar (the UI says so) */

static volatile uint16_t tl_win[4] = {TL_NONE, TL_NONE, TL_NONE, TL_NONE};   /* the song bar in each quarter of the ring */
static volatile int32_t tl_wq[4];                       /* .. and the played bar it is there for */
static volatile uint8_t tl_ok;                          /* bit per quarter: played and packed, it may be overwritten */
static volatile uint8_t tl_r = 4;                       /* bars in the ring */
static volatile uint8_t tl_short;                       /* the ring is the loop (1..4 bars) */
static volatile int32_t tl_q;                           /* bars played (clk_beat / 4) */
static volatile uint16_t tl_bar;                        /* the song bar playing */
static volatile int16_t tl_jump = -1;                   /* asked for: play from this bar at the next bar line */
static volatile uint8_t tl_remap;                       /* asked for: the loop changed, lay the ring out again there */
static volatile uint32_t tl_take = 1;                   /* a recording pass (one undo step each) */
static uint16_t tl_end;                                 /* the bar after the last clip */
static uint16_t tl_cur;                                 /* the cursor: where PLAY and REC start */
static struct { uint8_t on; uint16_t a, last, hi; } tl_tk[NTRK];   /* the takes: first, last bar with notes, last bar */

static uint8_t sync_reload;                             /* (ui.c: the editor reads everything again) */
static tl_song_t *tl_step(uint32_t i) { i = tl_hx[i]; return i < TL_HIST_A ? &tl_hist_a[i] : &tl_hist_b[i - TL_HIST_A]; }   /* undo step i */
static void tl_wcpy(void *d, const void *s, uint32_t n)  /* n bytes, a multiple of 4 */
{
    uint32_t *p = d;
    const uint32_t *q = s;
    for (n /= 4u; n; n--)
        *p++ = *q++;
}
static uint32_t tl_len(uint32_t h) { return tl_heap[tl_off[h]] >> 16; }
static const uint8_t *tl_data(uint32_t h) { return (const uint8_t *)&tl_heap[tl_off[h] + 1u]; }
static int tl_h_ok(uint32_t h) { return h && h < TL_HND && tl_off[h] != 0xFFFFu; }

static track_t tl_tmp __attribute__((section(".pool")));   /* bars unpacked beside the ring (tl_clip_op): track tl_tmp_of's */
static uint8_t tl_tmp_of;
static int tl_dr(const track_t *t) { return is_drum(t) || (t == &tl_tmp && tl_tmp_of == TRK_DRUM); }
/* ------------------------------------------------------- a bar, packed --- */
/* 16 x 2 bits: 0 a rest, 1 a tie, 2 a step that follows; the number of locks (+ 128: one byte more, the 2 bits of steps 16 to
 * 19); then each step: 16 bits (which of its 10 bytes are not 0, bit 10 a nudge, bit 11 a condition), those bytes; then the
 * locks, 4 bytes each */
UI_SMALL static uint32_t tl_encode(const track_t *t, uint32_t base, uint8_t *o)
{
    uint32_t i, k, n = 5, nl = 0, drum = (uint32_t)tl_dr(t), spb = tl_spb, any = 0;
    uint8_t cd[5] = {0, 0, 0, 0, 0};
    for (i = 0; i < spb; i++) {
        const uint8_t *s = (const uint8_t *)&t->step[base + i];
        uint32_t f = step_fill(t, base + i), m = 0, at = n;
        if (f == 3u)
            f = 0;
        for (k = 0; k < 10u; k++)
            if (s[k])
                m |= 1u << k;
        if (t->micro[base + i])
            m |= 1u << 10;
        if (f)
            m |= 1u << 11;
        if (drum ? !m : (m == 1u << 5 && s[5] == ST_REST))
            continue;
        any = 1;
        if (!drum && m == 1u << 5 && s[5] == ST_TIE) {
            cd[i >> 2] |= (uint8_t)(1u << (2u * (i & 3u)));
            continue;
        }
        cd[i >> 2] |= (uint8_t)(2u << (2u * (i & 3u)));
        n += 2u;
        o[at] = (uint8_t)m;
        o[at + 1u] = (uint8_t)(m >> 8);
        for (k = 0; k < 10u; k++)
            if (s[k])
                o[n++] = s[k];
        if (t->micro[base + i])
            o[n++] = (uint8_t)t->micro[base + i];
        if (f)
            o[n++] = (uint8_t)f;
    }
    for (i = base; i < base + spb; i++)
        for (k = 0; k < NLOCK && nl < TL_SPB; k++)
            if (t->lock[k].step == i) {
                o[n++] = (uint8_t)(i - base);
                o[n++] = t->lock[k].param;
                o[n++] = (uint8_t)t->lock[k].val;
                o[n++] = (uint8_t)((uint16_t)t->lock[k].val >> 8);
                nl++;
            }
    memcpy(o, cd, 4);
    o[4] = (uint8_t)nl;
    if (cd[4]) {
        for (i = n++; i > 5u; i--)
            o[i] = o[i - 1u];
        o[5] = cd[4];
        o[4] |= 128u;
    }
    return any || nl ? n : 0u;
}
static uint32_t tl_code(const uint8_t *b, uint32_t i)      /* step i of a packed bar: 0 a rest, 1 a tie, 2 a step that follows */
{
    return ((i < 16u ? b[i >> 2] : b[4] & 128u ? b[5] : 0u) >> (2u * (i & 3u))) & 3u;
}
static const uint8_t *tl_body(const uint8_t *b) { return b + 5u + (b[4] >> 7); }   /* its steps */
static uint32_t tl_skip(const uint8_t *p)                  /* the bytes of the packed step at p */
{
    uint32_t m = p[0] | (uint32_t)p[1] << 8, n = 2;
    for (m &= 0xFFFu; m; m >>= 1)
        n += m & 1u;
    return n;
}
/* the notes sounding in a step of a packed bar, for the screens: o[] pitches or lanes, + 128 the ones that start there (not
 * the ones held into it); returns how many; *b walks on */
UI_SMALL static uint32_t tl_peek(const uint8_t **b, int drum, uint8_t *o)
{
    const uint8_t *p = *b;
    uint32_t m = p[0] | (uint32_t)p[1] << 8, k, n = 0, v[10];
    p += 2;
    for (k = 0; k < 12u; k++) {
        uint32_t x = (m >> k) & 1u ? *p++ : 0u;
        if (k < 10u)
            v[k] = x;
    }
    *b = p;
    if (drum) {
        for (k = 0; k < 16u; k++)
            if (((v[0] | v[1] << 8) >> k) & 1u)
                o[n++] = (uint8_t)(k | 128u);
    } else if (v[5] == ST_NOTE) {
        for (; n < v[4] && n < 4u; n++)
            o[n] = (uint8_t)((v[n] & 127u) | (v[6] & SF_CONT(n) ? 0u : 128u));
    }
    return n;
}
UI_SMALL static void tl_decode(track_t *t, uint32_t base, uint32_t h)   /* block h (0: silence) into a bar of the ring */
{
    static const uint8_t none[5];
    const uint8_t *b = tl_h_ok(h) ? tl_data(h) : none, *p = tl_body(b);
    uint32_t i, k, nl = b[4] & 127u, drum = (uint32_t)tl_dr(t), spb = tl_spb;
    for (i = 0; i < TL_SPBX; i++) {
        uint8_t *s = (uint8_t *)&t->step[i < spb ? base + i : base];
        uint32_t c = tl_code(b, i), m = 0, f = 0;
        int8_t mu = 0;
        if (i >= spb) {                         /* (past the bar's end: a bar of a longer signature, not played) */
            p += c == 2u ? tl_skip(p) : 0u;
            continue;
        }
        if (c == 2u) {
            m = p[0] | (uint32_t)p[1] << 8;
            p += 2;
        }
        for (k = 0; k < 10u; k++)
            s[k] = (m >> k) & 1u ? *p++ : 0u;
        if ((m >> 10) & 1u)
            mu = (int8_t)*p++;
        if ((m >> 11) & 1u)
            f = *p++;
        if (c < 2u && !drum)
            s[5] = c ? ST_TIE : ST_REST;
        if (!drum) {                            /* (a song from a file: nothing out of range reaches the engines) */
            for (k = 0; k < 4u; k++)
                s[k] &= 127u;
            if (s[4] > 4u)
                s[4] = 4;
            if (s[5] > ST_REST)
                s[5] = ST_REST;
            s[7] &= 127u;
        }
        t->micro[base + i] = (int8_t)clamp(mu, MICRO_MIN, MICRO_MAX);
        step_fill_set(t, base + i, f);
    }
    for (k = 0; k < NLOCK; k++)
        if (t->lock[k].step >= base && t->lock[k].step < base + spb)
            t->lock[k].step = LOCK_FREE;
    for (k = 0; nl; nl--, p += 4) {
        if (p[0] >= spb || p[1] >= P_COUNT || !p_lockable(p[1]))
            continue;
        while (k < NLOCK && t->lock[k].step != LOCK_FREE)
            k++;
        if (k < NLOCK) {
            const param_desc_t *d = lock_desc(t, p[1]);
            t->lock[k].param = p[1];
            t->lock[k].val = (int16_t)clamp((int16_t)(p[2] | (uint32_t)p[3] << 8), d->min, d->max);
            t->lock[k].step = (uint8_t)(base + p[0]);
        }
    }
}

/* ------------------------------------------------------------ the heap --- */
static void tl_mark(uint32_t *m, const uint16_t *c, uint32_t n)
{
    for (; n; n--) {
        uint32_t h = *c++ & TLC_H;
        m[h >> 5] |= 1u << (h & 31u);
    }
}
UI_SMALL static uint32_t tl_gc(void)            /* main loop: the blocks still used, packed together; returns the words used */
{
    uint32_t m[TL_HND / 32u], i, r = 0, w = 0, n;
    memset(m, 0, sizeof m);
    tl_mark(m, tl.c[0], NTRK * TL_BARS);
    for (i = 0; i < tl_hn; i++)
        tl_mark(m, tl_step(i)->c[0], NTRK * TL_BARS);
    tl_mark(m, tl_cb, tl_cb_n);
    fm1_irq_off();                              /* (32 KiB moved at most: a fraction of an audio block's time) */
    while (r < tl_top) {
        uint32_t h = tl_heap[r] & 0xFFFFu, len = tl_heap[r] >> 16;
        n = 1u + (len + 3u) / 4u;
        if (h < TL_HND && (m[h >> 5] >> (h & 31u)) & 1u) {
            if (w != r)
                for (i = 0; i < n; i++)
                    tl_heap[w + i] = tl_heap[r + i];
            tl_off[h] = (uint16_t)w;
            w += n;
        } else if (h < TL_HND) {
            tl_off[h] = 0xFFFFu;
        }
        r += n;
    }
    tl_top = w;
    fm1_irq_on();
    return w;
}
/* a packed bar into the heap: its block (one with the same notes is shared), 0 = no room. The oldest undo steps go
 * first when it is full */
UI_SMALL static uint32_t tl_store(const uint8_t *e, uint32_t n)
{
    uint32_t r, w = 1u + (n + 3u) / 4u, h, tries = 0;
    for (r = 0; r < tl_top; r += 1u + ((tl_heap[r] >> 16) + 3u) / 4u)
        if ((tl_heap[r] >> 16) == n && !memcmp(&tl_heap[r + 1u], e, n))
            return tl_heap[r] & 0xFFFFu;
    for (;;) {
        for (r = 1; r < TL_HND && tl_off[tl_hnext] != 0xFFFFu; r++)
            if (++tl_hnext >= TL_HND)
                tl_hnext = 1, tl_hround = 1;
        h = tl_hnext;
        if (tl_off[h] == 0xFFFFu && tl_top + w <= TL_HEAPW)
            break;
        if (tries++) {
            if (!tl_hn)
                return 0;
            tl_lock = 1;
            for (r = 0, h = tl_hx[0]; r + 1u < tl_hn; r++)
                tl_hx[r] = tl_hx[r + 1u];
            tl_hx[r] = (uint8_t)h;
            tl_hn--;
            if (tl_hp)
                tl_hp--;
            tl_lock = 0;
        }
        tl_gc();
    }
    if (++tl_hnext >= TL_HND)
        tl_hnext = 1, tl_hround = 1;
    if (tl_hround)
        tl_epoch++;
    tl_heap[tl_top + w - 1u] = 0;
    memcpy(&tl_heap[tl_top + 1u], e, n);
    tl_heap[tl_top] = h | n << 16;
    tl_off[h] = (uint16_t)tl_top;
    tl_top += w;
    return h;
}

/* ------------------------------------------------------------ the undo --- */
static volatile uint32_t tl_pushes;
UI_SMALL static void tl_push(void)                       /* the map now is an undo step (what was undone is forgotten) */
{
    uint32_t i, x;
    if (tl_hp >= TL_HIST) {
        x = tl_hx[0];
        for (i = 0; i + 1u < TL_HIST; i++)
            tl_hx[i] = tl_hx[i + 1u];
        tl_hx[TL_HIST - 1u] = (uint8_t)x;
        tl_hp = TL_HIST - 1u;
    }
    tl_wcpy(tl_step(tl_hp), &tl, sizeof tl);
    tl_hp++;
    tl_hn = tl_hp;
    tl_pushes++;
}
/* seq.c and the editors before they change notes: one step a session (sess) */
UI_SMALL static void undo_mark(const track_t *t, uint32_t sess)
{
    (void)t;
    if (undo.valid && !undo.undone && undo.sess == sess)
        return;
    if (tl_lock)
        return;                                 /* (the ISR, in the middle of the main loop's own) */
    tl_lock = 1;
    tl_push();
    undo.sess = sess;
    undo.valid = 1;
    undo.undone = 0;
    tl_lock = 0;
}

/* ------------------------------------------------------------ the ring --- */
static uint8_t tl_nb = 4;                       /* beats a bar */
static uint8_t tl_rm = 4;                       /* bars the ring has room for: 4, or 3 of more than 16 steps */
static uint8_t tl_sig_on = 0;                   /* the signature they are for, as tl.add has it */
static void tl_sig_take(void)                   /* the song's time signature: only where the whole ring is laid out again */
{
    const uint8_t *g = TL_SIGS[tl_sig(tl.add)];
    tl_sig_on = tl.add >> TL_SIG0;
    tl_nb = g[0];
    tl_bt = (uint8_t)(16u / g[1]);
    tl_spb = (uint8_t)(tl_nb * tl_bt);
    tl_pg = (uint8_t)(tl_spb > 16u ? tl_spb / 2u : tl_spb);
    tl_rm = tl_spb > 16u ? 3u : 4u;
}
static uint32_t tl_pos(void) { return clk_beat * 4u + clk_pos / (BEAT_U / 4u); }   /* the clock, in 1/16 */
static void tl_clock(uint32_t s16)              /* the clock to that 1/16, as far into it as it is */
{
    clk_beat = s16 / 4u;
    clk_pos = (s16 & 3u) * (BEAT_U / 4u) + clk_pos % (BEAT_U / 4u);
}
static void tl_ring_len(uint32_t bars)
{
    uint32_t i;
    tl_r = (uint8_t)bars;
    for (i = 0; i < NTRK; i++) {
        trk[i].p[P_SLEN] = (int16_t)(bars * tl_spb);
        trk[i].p[P_SDIV] = 2;                   /* 1/16 */
    }
}
UI_SMALL static void tl_load(uint32_t slot, uint32_t b, int32_t q)
{
    uint32_t i;
    for (i = 0; i < NTRK; i++)
        if (trk_has(i)) {                       /* (one the song does not have: its steps stay empty) */
            tl_decode(&trk[i], slot * tl_spb, b < TL_BARS ? tl.c[i][b] & TLC_H : 0u);
            trk[i].seq_active = 1;
        }
    tl_win[slot] = (uint16_t)(b < TL_BARS ? b : TL_NONE);
    tl_wq[slot] = q;
    tl_ok &= (uint8_t)~(1u << slot);
    for (i = 0; i < NTRK; i++)                  /* no tail of a note from before the clip */
        if (trk_has(i) && !is_drum(&trk[i]) && b < TL_BARS && (tl.c[i][b] & TLC_H)) {
            uint32_t at = slot * tl_spb, k, head = !b || (tl.c[i][b] & TLC_ST) || !(tl.c[i][b - 1u] & TLC_IN);
            carry_t c;
            if (!head && tl_seam(at))
                continue;                       /* (the bar before is not in the ring) */
            c.n = head ? 0u : (uint8_t)chain_notes(&trk[i], at, c.on);
            for (k = 0; k < tl_spb; k++)
                step_tidy(&trk[i].step[at + k], &c);
        }
}
static int tl_in_loop(uint32_t b) { return tl.lp_on && b >= tl.lp_a && b < (uint32_t)tl.lp_a + tl.lp_n; }
static uint32_t tl_next(uint32_t b)             /* the bar after b as it plays */
{
    if (b >= TL_BARS)
        return TL_NONE;
    if (tl.lp_on && b + 1u == (uint32_t)tl.lp_a + tl.lp_n)
        return tl.lp_a;
    return b + 1u < TL_BARS ? b + 1u : TL_NONE;
}
/* lay the ring out so that bar b plays now; returns its place in it: the clock goes there (that many bars) */
UI_SMALL static uint32_t tl_layout(uint32_t b)
{
    uint32_t i, s0;
    tl_sig_take();
    if (tl_in_loop(b) && tl.lp_n <= tl_rm) {
        tl_short = 1;
        tl_ring_len(tl.lp_n);
        s0 = b - tl.lp_a;
        for (i = 0; i < tl_r; i++)
            tl_load(i, tl.lp_a + i, 0);
    } else {
        uint32_t x = b, r = tl_rm;
        tl_short = 0;
        tl_ring_len(r);
        s0 = b % r;
        for (i = 0; i + 1u < r; i++, x = tl_next(x))
            tl_load((s0 + i) % r, x, (int32_t)(s0 + i));
        if (b)
            tl_load((s0 + i) % r, b - 1u, (int32_t)s0 - 1);     /* (the bar before: it may be on the screen) */
        else
            tl_load((s0 + i) % r, x, (int32_t)(s0 + i));
    }
    tl_q = (int32_t)s0;
    tl_bar = (uint16_t)b;
    tl_jump = -1;
    tl_remap = 0;
    return s0;
}
static void seq_stop(void);
UI_SMALL static void tl_goto(uint32_t b)                 /* (ISR, on a bar line) go on from bar b, notes held go on */
{
    uint32_t i, s0 = tl_layout(b);
    rk_reset();                                 /* (a key held over it: its note ends with the bar before) */
    tl_clock(s0 * tl_spb);
    for (i = 0; i < NTRK; i++)
        trk[i].seq_abs = s0 * tl_spb - 1u;      /* (its first step is next; 0 - 1 is SEQ_NONE: the same) */
}
static int tl_loaded(void) { return tl_win[0] != TL_NONE || tl_win[1] != TL_NONE; }
/* step j of the ring starts a bar that does not follow the one before it in the ring: the loop goes round there. No note is
 * held over it into the map: in the song another bar comes before that one */
UI_SMALL static int tl_seam(uint32_t j)
{
    uint32_t k = j / tl_spb;
    return !(j % tl_spb) && tl_win[k % tl_r] != tl_win[(k + tl_r - 1u) % tl_r] + 1u;
}
/* audio ISR, once a block while playing, before the steps: the bar lines and the bars ahead */
UI_SMALL static void tl_block(void)
{
    int32_t q = (int32_t)(tl_pos() / tl_spb), far = tl_rm - 2;   /* (far: the bars laid out ahead) */
    uint32_t b, slot;
    if (q != tl_q) {                            /* a new bar */
        uint32_t was = tl_bar;
        b = tl_jump >= 0 ? (uint32_t)tl_jump : tl_next(was);
        if (tl_jump < 0 && !song.rec && (b == TL_NONE || (b == was + 1u && b == tl_end))) {
            seq_stop();                         /* the end of the song */
            return;
        }
        if (b == TL_NONE) {
            song.rec = 0;
            seq_stop();
            return;
        }
        if (b <= was && song.rec)
            tl_take++;                          /* (each pass of a loop: its own undo step) */
        if (tl_jump >= 0 || tl_remap || (!tl_short && tl_in_loop(b) && tl.lp_n <= tl_rm)) {
            tl_goto(b);
            return;
        }
        slot = (uint32_t)q % tl_r;
        if (tl_win[slot] != b || (!tl_short && tl_wq[slot] != q))
            tl_load(slot, b, q);                /* (the main loop was held up for a whole bar) */
        tl_q = q;
        tl_bar = (uint16_t)b;
    }
    if (tl_short)
        return;
    slot = (uint32_t)(q + far) % tl_r;
    if (tl_wq[slot] != q + far && ((tl_ok >> slot) & 1u)) {
        b = tl_next(tl_bar);
        tl_load(slot, far > 1 ? tl_next(b) : b, q + far);
    }
}

/* ---- main loop: the ring back into the map */
static uint8_t tl_enc[TL_ENC_MAX];
UI_SMALL static void tl_cell(uint32_t t, uint32_t b, uint32_t v)
{
    if (tl.c[t][b] == v)
        return;
    fm1_irq_off();
    tl.c[t][b] = (uint16_t)v;
    fm1_irq_on();
    tl_gen++;
}
UI_SMALL static void tl_sync1(uint32_t slot, uint32_t t)
{
    uint32_t b, n, c, h;
    if (tl_sig_on != tl.add >> TL_SIG0)
        return;                                 /* (the ring has the bars of the signature before: not the song's) */
    fm1_irq_off();
    b = tl_win[slot];
    n = b < TL_BARS && trk_has(t) ? tl_encode(&trk[t], slot * tl_spb, tl_enc) : 0u;
    fm1_irq_on();
    if (b >= TL_BARS)
        return;
    c = tl.c[t][b];
    h = c & TLC_H;
    if (!n ? !h : tl_h_ok(h) && tl_len(h) == n && !memcmp(tl_data(h), tl_enc, n))
        return;                                 /* as the map has it */
    if (!n) {
        tl_cell(t, b, c & ~TLC_H);
        return;
    }
    h = tl_store(tl_enc, n);
    if (!h) {
        tl_full = 1;
        return;
    }
    if (!(c & TLC_IN)) {                        /* notes where there was no clip: a new one, or the take's */
        uint32_t tk = (song.rec >> t) & 1u;
        c = TLC_IN | (tk ? TLC_TK : 0u) | (tk && tl_tk[t].on && b && b > tl_tk[t].a && (tl.c[t][b - 1u] & TLC_TK) ? 0u : TLC_ST);
    }
    if ((song.rec >> t) & 1u) {
        if (!tl_tk[t].on || b < tl_tk[t].a)
            tl_tk[t].on = 1, tl_tk[t].a = (uint16_t)b, tl_tk[t].last = (uint16_t)b, tl_tk[t].hi = (uint16_t)b;
        if (b > tl_tk[t].last)
            tl_tk[t].last = (uint16_t)b;
    }
    tl_cell(t, b, (c & ~TLC_H) | h);
}
UI_SMALL static void tl_sync(void)              /* all of the ring */
{
    uint32_t s, t;
    for (s = 0; s < tl_r; s++)
        for (t = 0; t < NTRK; t++)
            tl_sync1(s, t);
}
/* which tracks there are, from the song's map: after an undo, a load, a track added or taken out */
static void tl_def_sound(uint32_t k);                   /* ui.c: part k its default sound */
UI_SMALL static void tl_tracks(void)
{
    uint32_t on = TRK_BASE | (tl.add & ((1u << TL_NADD) - 1u)) << 3, k;
    for (k = 3; k < NPART; k++) {
        if (((trk_on >> k) & 1u) && !((on >> k) & 1u)) {   /* gone: what it plays ends, its steps are empty for the next one */
            fm1_irq_off();
            steps_clear(&trk[k]);
            trk_on &= (uint8_t)~(1u << k);
            song.solo &= (uint8_t)~(1u << k);
            song.rec &= (uint8_t)~(1u << k);
            panic_req |= (uint8_t)(1u << k);
            fm1_irq_on();
        } else if (!((trk_on >> k) & 1u) && ((on >> k) & 1u)) {
            if (!eng_fits(&trk[k], trk[k].eng_req))        /* (its engine's room went to another track meanwhile) */
                tl_def_sound(k);
            trk[k].seq_abs = SEQ_NONE;
            trk_on |= (uint8_t)(1u << k);
        }
    }
    if (!trk_has(song.sel))
        song.sel = TRK_DRUM;
}
UI_SMALL static void tl_calc_end(void)
{
    uint32_t t, b, e = 0, on = song.rec;
    for (t = 0; t < NTRK; t++)
        on |= tl_tk[t].on;
    for (t = 0; !on && t < NTRK; t++)           /* (a take undone or edited half-way: its marks, no take runs) */
        for (b = 0; b < TL_BARS; b++)
            tl.c[t][b] &= (uint16_t)~TLC_TK;
    for (t = 0; t < NTRK; t++)
        for (b = TL_BARS; b > e; b--)
            if (tl.c[t][b - 1u] & TLC_IN) {
                e = b;
                break;
            }
    tl_end = (uint16_t)e;
}
UI_SMALL static void tl_reload(void)            /* the map changed under the ring */
{
    uint32_t s;
    tl_tracks();
    fm1_irq_off();
    if (tl_loaded())
        for (s = 0; s < tl_r; s++) {
            uint32_t ok = tl_ok;
            tl_load(s, tl_win[s], tl_wq[s]);
            tl_ok = (uint8_t)ok;
        }
    fm1_irq_on();
    tl_calc_end();
    tl_gen++;
}
UI_SMALL static void tl_window(void)            /* stopped: the bars round the cursor in the ring */
{
    uint32_t r = tl_rm, g = tl_cur - tl_cur % r, s, same = !tl_short && tl_r == r && tl_sig_on == tl.add >> TL_SIG0;
    for (s = 0; s < r; s++)
        same &= tl_win[s] == (g + s < TL_BARS ? g + s : TL_NONE);
    if (song.playing || transport_req || same)
        return;
    tl_sync();
    fm1_irq_off();
    if (!song.playing) {
        tl_short = 0;
        tl_sig_take();
        r = tl_rm;
        g = tl_cur - tl_cur % r;
        tl_ring_len(r);
        for (s = 0; s < r; s++)
            tl_load(s, g + s, 0);
    }
    fm1_irq_on();
}
UI_SMALL static void tl_takes(void)             /* the takes: a clip from their first note on, growing with the play head */
{
    uint32_t t, b;
    for (t = 0; t < NTRK; t++) {
        if (!tl_tk[t].on)
            continue;
        if (song.playing && ((song.rec >> t) & 1u)) {
            uint32_t p = tl_bar;
            if (p < tl_tk[t].a)
                continue;                       /* (looped round) */
            for (b = tl_tk[t].a; b <= p; b++)
                if (!(tl.c[t][b] & TLC_IN))
                    tl_cell(t, b, TLC_IN | TLC_TK | (b == tl_tk[t].a ? TLC_ST : 0u));
            if (p > tl_tk[t].hi)
                tl_tk[t].hi = (uint16_t)p;
            continue;
        }
        fm1_irq_off();
        rec_tidy(&trk[t]);
        fm1_irq_on();
        tl_tk[t].on = 0;                        /* over: silent bars it added at the end go, its marks too */
        for (b = tl_tk[t].hi; b > tl_tk[t].last && b < TL_BARS; b--)
            if ((tl.c[t][b] & TLC_TK) && !(tl.c[t][b] & TLC_H))
                tl_cell(t, b, 0);
        for (b = 0; b < TL_BARS; b++)
            if (tl.c[t][b] & TLC_TK)
                tl_cell(t, b, tl.c[t][b] & ~TLC_TK);
    }
}
static volatile uint8_t tl_er;                  /* EDIT + a key, stopped: what to take out of the clip (seq.c erase_now) */
static uint32_t tl_er_n[4];
static uint16_t tl_er_l;
enum { TO_MOVE = 1, TO_LEN, TO_COPY, TO_SIG, TO_SHIFT, TO_TRANS, TO_ERASE };
static int tl_clip_op(uint32_t t, uint32_t op, int32_t s);
UI_SMALL static void tl_service(void)           /* once a frame */
{
    static uint32_t end_gen = 0xFFFFFFFFu;
    static uint8_t rr;
    uint32_t s, t;
    if (tl_loaded()) {
        for (s = 0; s < tl_r; s++) {
            tl_sync1(s, song.sel);              /* the selected track: at once */
            tl_sync1(s, rr % NTRK);
        }
        rr++;
    }
    if (song.playing && !tl_short)
        for (s = 0; s < tl_r; s++) {            /* a bar played (a beat ago: a note let go late may still change it) */
            int32_t d = tl_q - tl_wq[s];
            if (!((tl_ok >> s) & 1u) && (d >= 2 || (d == 1 && tl_pos() % tl_spb >= 4u))) {
                int32_t q = tl_wq[s];
                for (t = 0; t < NTRK; t++)
                    tl_sync1(s, t);
                fm1_irq_off();
                if (tl_wq[s] == q)
                    tl_ok |= (uint8_t)(1u << s);
                fm1_irq_on();
            }
        }
    if (tl_er) {
        tl_er = 0;
        (void)tl_clip_op(er_trk % NTRK, TO_ERASE, 0);
        fm1_irq_off();
        memset(tl_er_n, 0, sizeof tl_er_n), tl_er_l = 0;
        fm1_irq_on();
    }
    tl_takes();
    if (!song.playing)
        tl_window();
    if (tl_gen != end_gen) {
        end_gen = tl_gen;
        tl_calc_end();
    }
}

/* ---- undo / redo: the maps change places */
UI_SMALL static int undo_swap(int redo)
{
    tl_song_t *h;
    uint32_t i, *a, *b;
    tl_sync();
    if (redo ? tl_hp >= tl_hn : !tl_hp)
        return 0;
    tl_lock = 1;
    if (!redo)
        tl_hp--;
    h = tl_step(tl_hp);
    a = (uint32_t *)(void *)&tl;
    b = (uint32_t *)(void *)h;
    fm1_irq_off();
    for (i = 0; i < sizeof tl / 4u; i++) {
        uint32_t x = a[i];
        a[i] = b[i];
        b[i] = x;
    }
    fm1_irq_on();
    if (redo)
        tl_hp++;
    undo.valid = tl_hn != 0;
    undo.undone = tl_hp < tl_hn;
    undo.sess = 0;
    tl_lock = 0;
    for (i = 0; i < NTRK; i++)
        tl_tk[i].on = 0;
    if (song.playing)
        tl_remap = 1;                           /* (the loop may have changed with it) */
    tl_reload();
    sync_reload = 1;
    return 1;
}

/* ------------------------------------------------------------ editing --- */
/* a clip op of the UI or the companion; amounts are counted from where a turn of the knob started, on the map as it was
 * then (tl_base): a clip dragged over others puts them back as it goes on */
static uint8_t tl_op;                           /* the op a turn is in, 0 none */
static uint32_t tl_op_ms;
static int32_t tl_op_n;                         /* its amount so far */
static uint16_t tl_op_b;                        /* the cursor when it started */
static uint8_t tl_op_t;                         /* .. and the track: another one's clip is another turn */
static volatile uint32_t tl_pushes;             /* undo steps ever added */
static uint32_t tl_op_push;                     /* .. when it started: its own is the last one */
UI_SMALL static const tl_song_t *tl_base(void) { return tl_step(tl_hp - 1u); }
UI_SMALL static void tl_edit(void)              /* an edit starts: what is in the ring packed, one undo step */
{
    tl_sync();
    tl_op = 0;
    undo_mark(TSEL, (undo_sess += 4u) | 3u);
}
UI_SMALL static int32_t tl_turn(uint32_t op, int32_t s)   /* a knob's op goes on (within 1.5 s) or starts */
{
    if (tl_op != op || tl_op_t != song.sel || fm1_ms - tl_op_ms > 1500u || !tl_hp || undo.undone || tl_op_push != tl_pushes) {
        tl_edit();
        tl_op = (uint8_t)op;
        tl_op_t = song.sel;
        tl_op_n = 0;
        tl_op_b = tl_cur;
        tl_op_push = tl_pushes;
    } else {
        fm1_irq_off();
        tl_wcpy(&tl, tl_base(), sizeof tl);
        fm1_irq_on();
    }
    tl_op_ms = fm1_ms;
    return tl_op_n + s;
}
static int tl_clip(const tl_song_t *s, uint32_t t, uint32_t b, uint32_t *a, uint32_t *e)   /* the clip at bar b: a .. e - 1 */
{
    uint32_t x = b;
    if (b >= TL_BARS || !(s->c[t][b] & TLC_IN))
        return 0;
    while (x && !(s->c[t][x] & TLC_ST) && (s->c[t][x - 1u] & TLC_IN))
        x--;
    *a = x;
    for (x = b + 1u; x < TL_BARS && (s->c[t][x] & (TLC_IN | TLC_ST)) == TLC_IN; x++)
        ;
    *e = x;
    return 1;
}
UI_SMALL static void tl_cut(uint32_t t, uint32_t b)          /* a clip that runs over bar b: two */
{
    if (b < TL_BARS && (tl.c[t][b] & TLC_IN))
        tl.c[t][b] |= TLC_ST;
}
UI_SMALL static void tl_put(uint32_t t, uint32_t x, const uint16_t *src, uint32_t sn, uint32_t n)   /* a clip of n bars, src round */
{
    uint32_t i;
    tl_cut(t, x + n);
    for (i = 0; i < n && x + i < TL_BARS; i++)
        tl.c[t][x + i] = (uint16_t)((src[i % sn] & TLC_H) | TLC_IN | (i ? 0u : TLC_ST));
}
UI_SMALL static void tl_wipe(uint32_t t, uint32_t a, uint32_t e)
{
    tl_cut(t, e);
    for (; a < e && a < TL_BARS; a++)
        tl.c[t][a] = 0;
}
UI_SMALL static int tl_knob(uint32_t op, int32_t s)          /* the cursor's clip: MOVE, LENGTH, COPIES. 0: no clip there */
{
    uint32_t t = song.sel, a, e, n;
    int32_t v;
    const tl_song_t *h;
    if (!tl_clip(&tl, t, tl_cur, &a, &e) && tl_op != op)
        return 0;
    v = tl_turn(op, s);
    h = tl_base();
    if (!tl_clip(h, t, tl_op_b, &a, &e))
        return 0;
    n = e - a;
    fm1_irq_off();
    if (op == TO_MOVE) {
        v = clamp(v, -(int32_t)a, (int32_t)(TL_BARS - e));
        tl_wipe(t, a, e);
        tl_put(t, (uint32_t)((int32_t)a + v), &h->c[t][a], n, n);
        tl_cur = (uint16_t)((int32_t)tl_op_b + v);
    } else if (op == TO_LEN) {
        v = clamp(v, 1 - (int32_t)n, (int32_t)(TL_BARS - e));
        if (v < 0)
            tl_wipe(t, (uint32_t)((int32_t)e + v), e);
        else
            tl_put(t, a, &h->c[t][a], n, n + (uint32_t)v);
        if (tl_op_b >= a + n + (uint32_t)v)
            tl_cur = (uint16_t)(a + n + (uint32_t)v - 1u);
        else
            tl_cur = tl_op_b;
    } else {
        int32_t k;
        v = clamp(v, 0, (int32_t)((TL_BARS - e) / n));
        for (k = 1; k <= v; k++)
            tl_put(t, a + n * (uint32_t)k, &h->c[t][a], n, n);
    }
    tl_op_n = v;
    fm1_irq_on();
    tl_reload();
    return 1;
}
/* block h without its steps from n on, packed again into tl_enc: its length, 0 silence. *more: it had some */
UI_SMALL static uint32_t tl_shorten(uint32_t h, uint32_t n, uint32_t *more)
{
    const uint8_t *b = tl_data(h), *p = tl_body(b), *from = p;
    uint32_t i, k, nl = b[4] & 127u, x5 = n > 16u ? b[4] >> 7 : 0u, at = 5u + x5, any = 0;
    memset(tl_enc, 0, 6);
    for (i = 0, *more = 0; i < TL_SPBX; i++) {
        uint32_t c = tl_code(b, i);
        if (i == n)
            from = p;
        p += c == 2u ? tl_skip(p) : 0u;
        if (i >= n) {
            *more |= c;
        } else if (c) {
            tl_enc[i < 16u ? i >> 2 : 5u] |= (uint8_t)(c << (2u * (i & 3u)));
            any = 1;
        }
    }
    if (n >= TL_SPBX)
        from = p;
    k = (uint32_t)(from - tl_body(b));
    memcpy(&tl_enc[at], tl_body(b), k);
    at += k;
    for (i = 0; i < nl; i++, p += 4) {
        if (p[0] >= n) {
            *more = 1;
            continue;
        }
        memcpy(&tl_enc[at], p, 4);
        at += 4u;
        tl_enc[4]++;
        any = 1;
    }
    tl_enc[4] |= (uint8_t)(x5 << 7);
    return any ? at : 0u;
}
/* another time signature, s rows on in TL_SIGS: the bars stay where they are, each with more or fewer steps. What does not
 * fit in a shorter bar goes (UNDO has it). Playing: from the next bar line */
UI_SMALL static void tl_sig_turn(int32_t s)
{
    uint32_t h, t, b, n, more, g;
    int32_t v, was = (int32_t)tl_sig(tl.add);
    if (!s || was + s < 0 || was + s >= (int32_t)TL_NSIG)
        return;
    v = tl_turn(TO_SIG, s), was = (int32_t)tl_sig(tl_base()->add);
    v = clamp(was + v, 0, (int32_t)TL_NSIG - 1) - was;
    tl_op_n = v;
    g = (uint32_t)(was + v);
    n = TL_SIGS[g][0] * 16u / TL_SIGS[g][1];
    for (h = 1; h < TL_HND; h++) {
        uint32_t to = 0, len, any = 0;
        for (t = 0; t < NTRK; t++)
            for (b = 0; b < TL_BARS; b++)
                any |= (tl.c[t][b] & TLC_H) == h;
        if (!any || !tl_h_ok(h))
            continue;
        len = tl_shorten(h, n, &more);
        if (!more || (len && !(to = tl_store(tl_enc, len))))
            continue;                               /* (no room: it stays whole, the ring plays what fits) */
        for (t = 0; t < NTRK; t++)
            for (b = 0; b < TL_BARS; b++)
                if ((tl.c[t][b] & TLC_H) == h)
                    tl_cell(t, b, (tl.c[t][b] & ~TLC_H) | to);
    }
    fm1_irq_off();
    tl.add = (uint8_t)(TL_ADD(tl.add) | ((g + TL_NSIG - 2u) & 7u) << TL_SIG0);
    if (song.playing)
        tl_remap = 1;
    fm1_irq_on();
    tl_reload();
}
static uint32_t tl_sig_spb(void) { const uint8_t *g = TL_SIGS[tl_sig(tl.add)]; return g[0] * 16u / g[1]; }   /* the song's (the ring's may be the one before) */
UI_SMALL static void tl_sig_str(char *b)            /* "4/4" */
{
    const uint8_t *g = TL_SIGS[tl_sig(tl.add)];
    b[0] = (char)('0' + g[0]), b[1] = '/', b[2] = (char)('0' + g[1]), b[3] = 0;
}
UI_SMALL static void tl_tmp_free(void)
{
    uint32_t k;
    for (k = 0; k < NLOCK; k++)
        tl_tmp.lock[k].step = LOCK_FREE;
}
/* track t's clip under the cursor, all of its bars and nothing else: its notes s steps later, round in the clip (TO_SHIFT); s
 * semitones up (TO_TRANS); the notes tl_er_n / hits tl_er_l out (TO_ERASE). 0: no clip there */
UI_SMALL static int tl_clip_op(uint32_t t, uint32_t op, int32_t s)
{
    uint32_t a, e, n, i, j, k, spb = tl_spb;
    int32_t v = 0;
    const tl_song_t *h = &tl;
    if (!tl_clip(&tl, t, tl_cur, &a, &e))
        return 0;
    if (tl_sig_on != tl.add >> TL_SIG0 || (op == TO_TRANS && t == TRK_DRUM))
        return 1;
    if (op == TO_ERASE) {
        tl_sync();                                  /* (its undo step: undo_erase_sess) */
    } else {
        v = tl_turn(op, s);
        tl_op_n = v;
        h = tl_base();
    }
    n = e - a;
    tl_tmp_of = (uint8_t)t;
    tl_tmp.engine = trk[t].engine, tl_tmp.eng_req = trk[t].eng_req;
    for (i = 0; i < n; i++) {
        uint32_t base = 0, len, to = 0;
        tl_tmp_free();
        if (op == TO_SHIFT) {                       /* (the two bars it comes from, side by side) */
            int32_t all = (int32_t)(n * spb), p = ((int32_t)(i * spb) - v) % all;
            p += p < 0 ? all : 0;
            base = (uint32_t)p % spb;
            tl_decode(&tl_tmp, 0, h->c[t][a + (uint32_t)p / spb] & TLC_H);
            tl_decode(&tl_tmp, spb, h->c[t][a + ((uint32_t)p / spb + 1u) % n] & TLC_H);
        } else {
            tl_decode(&tl_tmp, 0, h->c[t][a + i] & TLC_H);
        }
        for (j = 0; op == TO_TRANS && j < spb; j++)
            for (k = 0; k < tl_tmp.step[j].n && k < 4u; k++)
                tl_tmp.step[j].note[k] = (uint8_t)clamp(tl_tmp.step[j].note[k] + v, 0, 127);
        if (op == TO_ERASE) {
            uint32_t was[4];
            uint16_t wl;
            fm1_irq_off();
            memcpy(was, er_notes, sizeof was), wl = er_lanes;
            memcpy(er_notes, tl_er_n, sizeof was), er_lanes = tl_er_l;
            for (j = 0; j < spb; j++)
                erase_step(&tl_tmp, j);
            memcpy(er_notes, was, sizeof was), er_lanes = wl;
            fm1_irq_on();
        }
        len = tl_encode(&tl_tmp, base, tl_enc);
        if (len && !(to = tl_store(tl_enc, len))) {
            tl_full = 1;
            continue;
        }
        tl_cell(t, a + i, (tl.c[t][a + i] & ~TLC_H) | to);
    }
    tl_reload();
    return 1;
}
UI_SMALL static int tl_copy(void)
{
    uint32_t t = song.sel, a, e, i;
    tl_sync();
    if (!tl_clip(&tl, t, tl_cur, &a, &e))
        return 0;
    for (i = a; i < e; i++)
        tl_cb[i - a] = tl.c[t][i];
    tl_cb_n = e - a;
    tl_cb_drum = t == TRK_DRUM;
    return 1;
}
UI_SMALL static int tl_paste(void)              /* at the cursor, over what is there; the cursor goes on after it. -1: not this track */
{
    uint32_t t = song.sel;
    if (!tl_cb_n)
        return 0;
    if (tl_cb_drum != (t == TRK_DRUM))
        return -1;
    tl_edit();
    fm1_irq_off();
    tl_put(t, tl_cur, tl_cb, tl_cb_n, tl_cb_n);
    fm1_irq_on();
    tl_cur = (uint16_t)clamp((int32_t)(tl_cur + tl_cb_n), 0, TL_BARS - 1);
    tl_reload();
    return 1;
}
UI_SMALL static int tl_dup(void)                /* the clip again right after itself; the cursor goes to it */
{
    uint32_t t = song.sel, a, e;
    if (!tl_clip(&tl, t, tl_cur, &a, &e) || e >= TL_BARS)
        return 0;
    tl_edit();
    fm1_irq_off();
    tl_put(t, e, &tl_base()->c[t][a], e - a, e - a);
    fm1_irq_on();
    tl_cur = (uint16_t)e;
    tl_reload();
    return 1;
}
UI_SMALL static int tl_split(void)
{
    uint32_t t = song.sel;
    if (!(tl.c[t][tl_cur] & TLC_IN) || (tl.c[t][tl_cur] & TLC_ST))
        return 0;
    tl_edit();
    tl_cell(t, tl_cur, tl.c[t][tl_cur] | TLC_ST);
    return 1;
}
UI_SMALL static int tl_del(void)
{
    uint32_t t = song.sel, a, e;
    if (!tl_clip(&tl, t, tl_cur, &a, &e))
        return 0;
    tl_edit();
    fm1_irq_off();
    tl_wipe(t, a, e);
    fm1_irq_on();
    tl_reload();
    return 1;
}
UI_SMALL static void tl_clear_track(uint32_t t)
{
    tl_edit();
    fm1_irq_off();
    tl_wipe(t, 0, TL_BARS);
    fm1_irq_on();
    tl_reload();
}
UI_SMALL static void tl_new_clip(void)          /* an empty clip at the cursor: a bar (EDIT on an empty place) */
{
    uint32_t t = song.sel;
    static const uint16_t none = 0;
    if (tl.c[t][tl_cur] & TLC_IN)
        return;
    tl_edit();
    fm1_irq_off();
    tl_put(t, tl_cur, &none, 1, 1);
    fm1_irq_on();
    tl_gen++;
}

/* ---- the whole song at once: the loop's bars on every track */
UI_SMALL static void tl_marks_shift(uint32_t from, int32_t by)
{
    uint32_t k;
    for (k = 0; k < TL_MK; k++)
        if (tl.mk[k].name && tl.mk[k].bar >= from) {
            int32_t b = tl.mk[k].bar + by;
            if (by < 0 && tl.mk[k].bar < from - (uint32_t)by)
                tl.mk[k].name = 0;              /* (in the bars taken out) */
            else if (b >= (int32_t)TL_BARS)
                tl.mk[k].name = 0;
            else
                tl.mk[k].bar = (uint8_t)b;
        }
}
UI_SMALL static void tl_open(uint32_t x, uint32_t n)         /* n empty bars at x, the rest later */
{
    uint32_t t, b;
    for (t = 0; t < NTRK; t++) {
        tl_cut(t, x);
        for (b = TL_BARS; b > x + n; b--)
            tl.c[t][b - 1u] = tl.c[t][b - 1u - n];
        for (b = x; b < x + n; b++)
            tl.c[t][b] = 0;
    }
    tl_marks_shift(x, (int32_t)n);
}
UI_SMALL static int tl_insert(void)             /* as many empty bars as the loop is long, at the cursor. 0: no room */
{
    if (tl_cur >= tl_end || tl_end + tl.lp_n > TL_BARS)
        return 0;
    tl_edit();
    fm1_irq_off();
    tl_open(tl_cur, tl.lp_n);
    fm1_irq_on();
    tl_reload();
    return 1;
}
UI_SMALL static int tl_dup_time(void)           /* the loop's bars again right after them, the rest later; the loop goes there */
{
    uint32_t t, i, x = (uint32_t)tl.lp_a + tl.lp_n, n = tl.lp_n;
    if ((uint32_t)(tl_end > x ? tl_end : x) + n > TL_BARS)
        return 0;
    tl_edit();
    fm1_irq_off();
    tl_open(x, n);
    for (t = 0; t < NTRK; t++) {
        for (i = 0; i < n; i++)
            tl.c[t][x + i] = tl.c[t][tl.lp_a + i];
        tl_cut(t, x);
    }
    tl.lp_a = (uint8_t)x;
    fm1_irq_on();
    tl_cur = (uint16_t)x;
    tl_reload();
    if (song.playing)
        tl_remap = 1;
    return 1;
}
UI_SMALL static int tl_del_time(void)           /* the loop's bars out, on every track; what follows moves up */
{
    uint32_t t, b, a = tl.lp_a, n = tl.lp_n;
    if (a >= tl_end)
        return 0;
    tl_edit();
    fm1_irq_off();
    for (t = 0; t < NTRK; t++) {
        tl_cut(t, a + n);
        for (b = a; b < TL_BARS; b++)
            tl.c[t][b] = (uint16_t)(b + n < TL_BARS ? tl.c[t][b + n] : 0u);
    }
    tl_marks_shift(a, -(int32_t)n);
    fm1_irq_on();
    tl_cur = (uint16_t)a;
    tl_reload();
    return 1;
}
UI_SMALL static void tl_loop_set(int32_t a, int32_t n, uint32_t on)   /* the loop (not an undo step: it holds no notes) */
{
    n = clamp(n, 1, TL_BARS);
    a = clamp(a, 0, (int32_t)TL_BARS - n);
    if (tl.lp_a == a && tl.lp_n == n && tl.lp_on == (on != 0u))
        return;
    fm1_irq_off();
    tl.lp_a = (uint8_t)a;
    tl.lp_n = (uint8_t)n;
    tl.lp_on = on != 0u;
    if (song.playing)
        tl_remap = 1;
    fm1_irq_on();
    tl_gen++;
}
UI_SMALL static uint32_t tl_mark_at(uint32_t b)              /* the marker at bar b: its name + 1, 0 none */
{
    uint32_t k;
    for (k = 0; k < TL_MK; k++)
        if (tl.mk[k].name && tl.mk[k].bar == b)
            return tl.mk[k].name;
    return 0;
}
UI_SMALL static int tl_mark_set(uint32_t b, uint32_t name)   /* name 0: none. 0: sixteen already */
{
    uint32_t k, fr = TL_MK;
    for (k = 0; k < TL_MK; k++) {
        if (tl.mk[k].name && tl.mk[k].bar == b)
            break;
        if (!tl.mk[k].name && fr == TL_MK)
            fr = k;
    }
    if (k == TL_MK)
        k = fr;
    if (k == TL_MK)
        return name == 0u;
    tl.mk[k].bar = (uint8_t)b;
    tl.mk[k].name = (uint8_t)(name <= TL_MKNAMES ? name : 0u);
    tl_gen++;
    return 1;
}
UI_SMALL static uint32_t tl_mark_step(uint32_t b, int32_t dir)   /* the marker after / before b; else the end / the start */
{
    uint32_t k, r = dir > 0 ? tl_end : 0u;
    for (k = 0; k < TL_MK; k++)
        if (tl.mk[k].name) {
            uint32_t x = tl.mk[k].bar;
            if (dir > 0 ? x > b && x < r : x < b && x > r)
                r = x;
        }
    return r < TL_BARS ? r : TL_BARS - 1u;
}

UI_SMALL static void tl_blank(void)             /* an empty song, no undo (power-on, before a load) */
{
    uint32_t i;
    fm1_irq_off();
    memset(&tl, 0, sizeof tl);
    trk_on = (uint8_t)TRK_BASE;
    if (!trk_has(song.sel))
        song.sel = 0;
    for (i = 3; i < NPART; i++)
        steps_clear(&trk[i]);
    memset(tl_off, 0xFF, sizeof tl_off);
    tl.lp_n = 4;
    tl_hnext = 1, tl_hround = 1;                /* (numbers used before come back: the cache starts again) */
    tl_epoch++;
    tl_top = 0;
    tl_hn = tl_hp = 0;
    tl_cb_n = 0;
    tl_op = 0;
    for (i = 0; i < TL_HIST; i++)
        tl_hx[i] = (uint8_t)i;
    for (i = 0; i < NTRK; i++)
        tl_tk[i].on = 0;
    undo.valid = undo.undone = 0;
    for (i = 0; i < 4u; i++)
        tl_win[i] = TL_NONE;
    tl_sig_take();
    tl_ring_len(tl_rm);
    fm1_irq_on();
    tl_cur = 0;
    tl_end = 0;
    tl_gen++;
}
static uint32_t tl_seen[TL_HND / 32u];
UI_SMALL static int tl_blocks_ok(const uint32_t *hp, uint32_t words)   /* every block whole, every step inside its block */
{
    uint32_t r = 0;
    memset(tl_seen, 0, sizeof tl_seen);
    while (r < words) {
        uint32_t h = hp[r] & 0xFFFFu, n = hp[r] >> 16;
        const uint8_t *p = (const uint8_t *)&hp[r + 1u];
        uint32_t i, at;
        if (!h || h >= TL_HND || (tl_seen[h >> 5] >> (h & 31u)) & 1u || n < 5u || n > TL_ENC_MAX || r + 1u + (n + 3u) / 4u > words)
            return 0;
        tl_seen[h >> 5] |= 1u << (h & 31u);
        at = 5u + (p[4] >> 7);
        for (i = 0; i < TL_SPBX; i++) {
            uint32_t c = at > n ? 3u : tl_code(p, i);
            if (c == 3u || (c == 2u && at + 2u > n))
                return 0;
            if (c == 2u)
                at += tl_skip(p + at);
        }
        if ((p[4] & 127u) > TL_SPB || at + 4u * (p[4] & 127u) != n)
            return 0;
        r += 1u + (n + 3u) / 4u;
    }
    return r == words;
}
static int tl_cells_ok(const uint16_t *c, uint32_t n)  /* .. (after tl_blocks_ok) every cell's block there */
{
    for (; n; n--) {
        uint32_t h = *c++ & TLC_H;
        if (h && (h >= TL_HND || !((tl_seen[h >> 5] >> (h & 31u)) & 1u)))
            return 0;
    }
    return 1;
}
UI_SMALL static void tl_index(uint32_t words)   /* the heap was filled: where each block is */
{
    uint32_t r;
    memset(tl_off, 0xFF, sizeof tl_off);
    for (r = 0; r < words; r += 1u + ((tl_heap[r] >> 16) + 3u) / 4u)
        tl_off[tl_heap[r] & 0xFFFFu] = (uint16_t)r;
    tl_top = words;
    tl_epoch++;
    tl_calc_end();
    tl_gen++;
}
