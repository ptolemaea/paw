/* SPDX-License-Identifier: GPL-3.0-only */
/* THE TIMELINE, the home screen: the song from left to right, a lane a track, clips as blocks with their notes in them,
 * a ruler with the bars, the sections and the loop.
 *   SELECT      the cursor along the bars (PLAY and REC start there)      ALGORITHM  the track     PRESETS  its sound
 *   KNOB 1..4   MOVE  LENGTH  COPIES of the clip under the cursor, ZOOM
 *   PLAY REC    as on any recorder; SEQ opens the clip's notes; HOME the mixer and back
 *   SAVE held   ARRANGE: every edit on the white keys, named on the screen (tl_layer_*); SAVE tapped saves the song */
#define TLX 16                                      /* the lanes' heads, then the time */
#define TLW 224
#define TL_RY 34                                    /* the ruler */
#define TL_LY 50                                    /* the lanes */
#define TL_LA 116                                   /* .. all of them: four of 29 pixels, eight of 14 */
static int32_t tl_lh = 29;                          /* a lane's height now */
#define TL_LH tl_lh
#define TL_TOP (tl_lh < 19 ? 2 : 4)                 /* a clip's title bar */
static const uint8_t TL_ZOOM[5] = {4, 8, 16, 32, 64};
#define TL_NZ 6u                                    /* .. and the whole song */
static uint8_t tl_z = 2;
static uint16_t tl_view;                            /* the first bar shown */
static uint8_t tl_follow = 1;                       /* the view goes with the play head */
UI_SMALL static int on_tl_page(void) { return !ui.home && cur_page()->scope == SC_SONG; }
UI_SMALL static uint32_t tl_span(void)              /* the bars across the screen */
{
    uint32_t n;
    if (tl_z < 5u)
        return TL_ZOOM[tl_z];
    n = (uint32_t)(tl_end > tl_cur + 1u ? tl_end : tl_cur + 1u);
    return n <= 16u ? 16u : (n + 7u) & ~7u;
}
UI_SMALL static int32_t tl_x(int32_t s, uint32_t span)   /* a step of the song -> x on the screen */
{
    return TLX + (s - (int32_t)(tl_view * tl_spb)) * TLW / (int32_t)(span * tl_spb);
}
UI_SMALL static void tl_show(uint32_t b, int page)  /* bar b in view: scrolled just enough, or by the page */
{
    uint32_t n = tl_span();
    if (tl_z >= 5u) {
        tl_view = 0;
        return;
    }
    if (b < tl_view || b >= tl_view + n)
        tl_view = (uint16_t)(page ? b / n * n : b < tl_view ? b : b + 1u - n);
    if (tl_view + n > TL_BARS)
        tl_view = (uint16_t)(TL_BARS - n);
}
UI_SMALL static void tl_bar_str(char *b, uint32_t bar)
{
    fmt_int(b, (int32_t)bar + 1);
}

/* ---------------------------------------------------------------- drawing --- */
UI_SMALL static void tl_head(uint32_t *cache)
{
    char b[16], r[16];
    uint32_t beat = tl_pos() % tl_spb / tl_bt, playing = song.playing, blink = (fm1_ms / 250u) & 1u, k;
    uint16_t rc = TE_G3;
    if (playing) {
        tl_bar_str(b, tl_bar);
    } else {
        tl_bar_str(b, tl_cur);
        beat = 0;
    }
    k = str_len(b);
    b[k] = '.';
    b[k + 1u] = (char)('1' + beat);
    b[k + 2u] = 0;
    if (ci_on) {
        str_cpy(r, "COUNT ", sizeof r);
        fmt_int(r + 6, (int32_t)tl_nb - (int32_t)ci_beat);
        rc = thx.rec;
    } else if (song.rec) {
        str_cpy(r, "RECORDING", sizeof r);
        rc = thx.rec;
    } else if (rec_wait) {
        str_cpy(r, rec_count ? "PRESS PLAY" : "PLAY A NOTE", sizeof r);
        rc = blink ? thx.rec : TE_G4;
    } else if (tl.lp_on) {
        str_cpy(r, "LOOP ", sizeof r);
        tl_bar_str(r + 5, tl.lp_a);
        str_cpy(r + str_len(r), "-", 2);
        fmt_int(r + str_len(r), tl.lp_a + tl.lp_n);
        rc = C_WHITE;
    } else {
        str_cpy(r, playing ? "PLAYING" : tl_end ? "OF " : "EMPTY SONG", sizeof r);
        if (!playing && tl_end) {
            fmt_int(r + 3, tl_end);
            str_cpy(r + str_len(r), tl_end == 1u ? " BAR" : " BARS", 6);
        }
    }
    {
        uint32_t sig = studio_hash(studio_hash((uint32_t)song.g[G_BPM] * 7u + playing + (ui.bpm_t != 0) * 3u + rc * 11u + song.rec * 5u, b), r);
        if (!ui.force && sig == *cache)
            return;
        *cache = sig;
    }
    cv_begin(240, TL_RY, C_BLACK);
    cv_text(4, 1, &FONT_L, b, song.rec ? thx.rec : C_WHITE);
    if (song.rec)
        te_disc(98, 11, 6, thx.rec);
    else
        te_play_icon(92, 4, (int)playing);
    for (k = 0; k < tl_nb; k++)
        cv_rect(92 + (int32_t)k * 5, 24, 4, 4, playing && beat == k ? (k ? C_WHITE : thx.play) : TE_G2);
    fmt_int(b, song.g[G_BPM]);
    str_cpy(b + str_len(b), " BPM", 5);
    cv_text(236 - text_w(&FONT_S, b), 1, &FONT_S, b, ui.bpm_t ? C_WHITE : TE_G4);
    cv_text(236 - text_w(&FONT_S, r), 17, &FONT_S, r, rc);
    cv_blit(0, 0);
}
UI_SMALL static void tl_ruler(void)
{
    uint32_t span = tl_span(), b, every = span <= 8u ? 1u : span <= 24u ? 4u : span <= 48u ? 8u : span <= 128u ? 16u : 32u;
    int32_t free_x = 0;
    cv_begin(240, TL_LY - TL_RY, C_BLACK);
    if (tl.lp_on || ui.layer == LY_SONG) {          /* the loop: a brace under the numbers */
        int32_t a = tl_x(tl.lp_a * tl_spb, span), e = tl_x((tl.lp_a + tl.lp_n) * tl_spb, span);
        if (a < TLX)
            a = TLX;
        if (e > a)
            cv_rect(a, 13, e - a, 3, C_WHITE);
    }
    for (b = tl_view; b < tl_view + span && b < TL_BARS; b++) {
        int32_t x = tl_x((int32_t)b * tl_spb, span);
        uint32_t m = tl_mark_at(b);
        char t[8];
        if (m) {                                    /* a section starts: its name on a flag */
            uint32_t nx = b + 1u, q;
            int32_t w, room;
            while (nx < tl_view + span && nx < TL_BARS && !tl_mark_at(nx))
                nx++;                               /* (up to the next one) */
            room = (nx < TL_BARS ? tl_x((int32_t)nx * tl_spb, span) : 240) - x - 1;
            str_cpy(t, TL_MKN[m - 1u], sizeof t);
            for (q = str_len(t); q > 1u && text_w(&FONT_S, t) + 4 > room; )
                t[--q] = 0;
            w = text_w(&FONT_S, t) + 4;
            if (w > room)
                w = room < 3 ? 3 : room;
            cv_rect(x, 0, w, 13, TE_COL[m & 3u]);
            cv_text(x + 2, -1, &FONT_S, t, C_BLACK);
            free_x = x + w + 2;
        } else if (b % every == 0u) {
            tl_bar_str(t, b);
            uint32_t q, m1 = 0;
            for (q = b + 1u; q < TL_BARS && tl_x((int32_t)q * tl_spb, span) < x + 4 + text_w(&FONT_S, t); q++)
                m1 |= tl_mark_at(q);                /* (no number under a flag) */
            if (!m1 && x + 2 >= free_x && x + 2 + text_w(&FONT_S, t) <= 240)
                cv_text(x + 2, -2, &FONT_S, t, TE_G3);
            cv_rect(x, 6, 1, 7, TE_G2);
        }
    }
    cv_blit(0, TL_RY);
}
typedef struct { uint8_t lo, hi; } tl_rng_t;
/* the notes sounding, hd (how many, then they), on to the packed step at *p. A note that goes on from nothing (a clip that starts
 * in the middle of it) is not heard: it is not there */
UI_SMALL static void tl_step_on(const uint8_t **p, int drum, uint8_t *hd)
{
    uint8_t o[16];
    uint32_t n = tl_peek(p, drum, o), i, j, k = 0, was = hd[0];
    for (i = 0; i < n; i++) {
        for (j = 1; j <= was && (hd[j] & 127u) != o[i]; j++)
            ;
        if (o[i] > 127u || j <= was)
            o[k++] = o[i];
    }
    memcpy(hd + 1, o, k);
    hd[0] = (uint8_t)k;
}
/* what a packed bar holds as marks: x a step, y its pitch in the lane's range. hd: the notes sounding, how many first; they
 * go on into the next bar's ties */
UI_SMALL static void tl_bar_notes(uint32_t t, uint32_t b, uint32_t h, int32_t x0, int32_t y, uint32_t span, const tl_rng_t *r, uint16_t c,
                                  uint8_t *hd)
{
    const uint8_t *p = tl_data(h);
    const uint8_t *q = p;
    uint32_t i, j, drum = t == TRK_DRUM, rg = (uint32_t)(r->hi - r->lo) + 1u;
    int32_t hgt = TL_LH - 7 - TL_TOP;
    p = tl_body(p);
    for (i = 0; i < tl_spb; i++) {
        int32_t x = tl_x((int32_t)(b * tl_spb + i), span) - x0, w = tl_x((int32_t)(b * tl_spb + i) + 1, span) - x0 - x;
        uint32_t codes = tl_code(q, i);
        if (codes & 2u)
            tl_step_on(&p, (int)drum, hd);
        else if (drum || !(codes & 1u))
            hd[0] = 0;
        for (j = 1; j <= hd[0]; j++) {
            uint32_t n = hd[j] & 127u, gap = hd[j] > 127u && w > 2 && !drum && span <= 8u;   /* (a note's start is seen: a gap) */
            hd[j] = (uint8_t)n;
            n = (uint32_t)clamp((int32_t)n, r->lo, r->hi) - r->lo;
            cv_rect(x + (int32_t)gap, y + hgt - (int32_t)(n * (uint32_t)hgt / rg), drum && w > 3 ? w - 1 : w < 1 ? 1 : w - (int32_t)gap, 2, c);
        }
    }
}
static int tl_ties(const uint8_t *b)            /* a packed bar of ties only */
{
    uint32_t i;
    for (i = 0; i < tl_spb && tl_code(b, i) == 1u; i++)
        ;
    return i == tl_spb;
}
/* the notes held into bar b of a clip from the bars before it */
UI_SMALL static void tl_carry(uint32_t t, uint32_t b, uint32_t span, uint8_t *hd)
{
    static const tl_rng_t any = {0, 127};
    uint32_t h;
    hd[0] = 0;
    while (t != TRK_DRUM && b && (tl.c[t][b] & (TLC_IN | TLC_ST)) == TLC_IN && tl_h_ok(h = tl.c[t][--b] & TLC_H))
        if (!tl_ties(tl_data(h))) {                     /* (a bar of ties: the one before it knows) */
            tl_bar_notes(t, b, h, 0x4000, 0, span, &any, 0, hd);   /* (drawn out of sight) */
            return;
        }
}
UI_SMALL static void tl_range(uint32_t t, uint32_t span, tl_rng_t *r)   /* the pitches the lane shows */
{
    uint32_t b, i, j, lo = 127, hi = 0;
    uint8_t hd[17];
    if (t == TRK_DRUM) {
        r->lo = 0;
        r->hi = 15;
        return;
    }
    tl_carry(t, tl_view, span, hd);
    for (b = tl_view; b < tl_view + span && b < TL_BARS; b++) {
        uint32_t h = tl.c[t][b] & TLC_H;
        const uint8_t *p, *q;
        if ((tl.c[t][b] & (TLC_IN | TLC_ST)) != TLC_IN)
            hd[0] = 0;                              /* (another clip) */
        if (!tl_h_ok(h)) {
            hd[0] = 0;
            continue;
        }
        p = tl_body(q = tl_data(h));
        for (i = 0; i < tl_spb; i++) {
            uint32_t c = tl_code(q, i);
            if (c == 2u)
                tl_step_on(&p, 0, hd);
            else if (!c)
                hd[0] = 0;
            for (j = 1; j <= hd[0]; j++) {
                uint32_t n = hd[j] & 127u;
                if (n < lo) lo = n;
                if (n > hi) hi = n;
            }
        }
    }
    if (hi < lo)
        lo = hi = 60;
    while (hi - lo < 11u) {                         /* an octave at least: a flat line stays flat */
        if (lo) lo--;
        if (hi < 127u) hi++;
    }
    r->lo = (uint8_t)lo;
    r->hi = (uint8_t)hi;
}
/* the lanes from screen x0, w pixels wide (all of them, or a strip where the play head was and is) */
UI_SMALL static void tl_lanes(int32_t x0, int32_t w, const tl_rng_t *rg, int32_t px)
{
    uint32_t t, b, span = tl_span(), ca = 0, ce = 0, row, rows = trk_count(), has = (uint32_t)tl_clip(&tl, song.sel, tl_cur, &ca, &ce);
    int32_t cx = tl_x(tl_cur * tl_spb, span) - x0, cw = tl_x((tl_cur + 1) * tl_spb, span) - x0 - cx;
    cv_begin((uint32_t)w, TL_LA, C_BLACK);
    for (row = 0; row < rows; row++) {
        int32_t y = (int32_t)row * TL_LH;
        uint32_t sel = (t = trk_at(row)) == song.sel, off = (uint32_t)trk_silent(&trk[t]), arm = ((song.rec >> t) & 1u) || (rec_wait && sel);
        uint16_t col = off ? TE_G3 : TE_COL[TC(t)], mid = off ? TE_G2 : TE_MID[TC(t)], dim = off ? TE_G1 : TE_DIM[TC(t)];
        uint8_t held[17], first = 1;
        held[0] = 0;
        if (sel && thx.lines != 3u)
            cv_rect(TLX - x0, y, TLW, TL_LH - 1, !pal_bg && pal_hi == PAW_TRK[0] ? RGB(24, 8, 16) : te_gray(RGB(14, 14, 17)));   /* (pink on black: a pink shade) */
        if (thx.lines)                              /* the grid */
            for (b = tl_view; b <= tl_view + span; b++) {
                uint32_t step = span <= 16u ? 1u : span <= 32u ? 4u : 16u;
                if (b % step == 0u && (thx.lines == 2u || b % 4u == 0u))
                    cv_rect(tl_x((int32_t)b * tl_spb, span) - x0, y, 1, TL_LH - 1, thx.grid);
            }
        cv_rect(0, y + TL_LH - 1, w, 1, thx.grid);
        for (b = tl_view; b < tl_view + span && b < TL_BARS; b++) {
            uint32_t c = tl.c[t][b], h = c & TLC_H, mine = has && sel && b >= ca && b < ce;
            int32_t x = tl_x((int32_t)b * tl_spb, span) - x0, e = tl_x((int32_t)(b + 1u) * tl_spb, span) - x0, a = x;
            uint16_t top = mine ? C_WHITE : col, body = sel ? mid : dim, ink = sel ? C_BLACK : col;
            uint32_t last = b + 1u >= TL_BARS || (tl.c[t][b + 1u] & (TLC_IN | TLC_ST)) != TLC_IN;
            if (!(c & TLC_IN) || e <= 0 || x >= w) {
                held[0] = 0;
                continue;
            }
            if (((song.rec >> t) & 1u) && (c & TLC_TK))
                top = thx.rec;
            if (thx.clip == 1u)                     /* TINT: a dark body, bright notes */
                body = dim, ink = sel ? C_HI : col;
            if (thx.clip == 2u)                     /* OUTLINE: only the frame */
                body = C_BLACK, ink = col;
            if (c & TLC_ST)
                a++, held[0] = 0;                   /* (a gap between two clips) */
            else if (first)
                tl_carry(t, b, span, held);
            first = 0;
            cv_rect(a, y + 1, e - a, TL_LH - 3, body);
            if (thx.clip == 2u) {
                cv_rect(a, y + TL_LH - 3, e - a, 1, col);
                if (c & TLC_ST)
                    cv_rect(a, y + 1, 1, TL_LH - 3, col);
                if (last)
                    cv_rect(e - 1, y + 1, 1, TL_LH - 3, col);
            }
            cv_rect(a, y + 1, e - a, TL_TOP, top);  /* its title bar */
            if (h && thx.notes && tl_h_ok(h))
                tl_bar_notes(t, b, h, x0, y + 2 + TL_TOP, span, &rg[t], ink, held);
            else
                held[0] = 0;
        }
        if (sel && !song.playing) {                 /* the cursor */
            cv_rect(cx, y, cw < 3 ? 3 : cw, 1, thx.cur);
            cv_rect(cx, y + TL_LH - 2, cw < 3 ? 3 : cw, 1, thx.cur);
            cv_rect(cx, y, 1, TL_LH - 1, thx.cur);
            cv_rect(cx + (cw < 3 ? 3 : cw) - 1, y, 1, TL_LH - 1, thx.cur);
        } else if (sel) {
            cv_rect(cx, y, 1, TL_LH - 1, thx.cur);
        }
        if (x0 < TLX) {                             /* the head: the track's number */
            char n[2] = {(char)('1' + row), 0};
            cv_rect(-x0, y, TLX - 2, TL_LH - 2, arm ? thx.rec : sel ? col : dim);
            cv_text(3 - x0, y + (TL_LH - 17) / 2, &FONT_S, n, arm || sel ? C_BLACK : col);
        }
    }
    if (!tl_end && w == 240 && rec_wait && !song.playing) {     /* an empty song, armed: how the take starts */
        te_text_c(128, 36, rec_count ? "PLAY: A BAR OF CLICKS," : "PLAY: THE TAKE STARTS", TE_G4);
        te_text_c(128, 65, rec_count ? "THEN IT RECORDS" : "WITH YOUR FIRST NOTE", TE_G3);
    }
    if (px >= 0)
        cv_rect(px - x0, 0, 2, (int32_t)rows * TL_LH, song.rec ? thx.rec : thx.play);
    cv_blit((uint32_t)x0, TL_LY);
}
UI_SMALL static void tl_info(uint32_t *cache)       /* the track's sound, the clip under the cursor */
{
    char n[20], c[24];
    uint32_t a, e, t = song.sel;
    if (is_drum(TSEL))
        str_cpy(n, DRUM_KIT_NAMES[drum_kit()], sizeof n);
    else
        trk_short_name(t, n);
    n[14] = 0;
    if (tl_clip(&tl, t, tl_cur, &a, &e)) {
        str_cpy(c, e - a == 1u ? "BAR " : "BARS ", sizeof c);
        tl_bar_str(c + str_len(c), a);
        if (e - a > 1u) {
            str_cpy(c + str_len(c), "-", 2);
            fmt_int(c + str_len(c), (int32_t)e);
        }
    } else {
        str_cpy(c, "NO CLIP", sizeof c);
    }
    {
        uint32_t sig = studio_hash(studio_hash(t * 7u + trk[t].p[P_MUTE] * 3u, n), c);
        if (!ui.force && sig == *cache)
            return;
        *cache = sig;
    }
    cv_begin(240, 18, C_BLACK);
    cv_text(4, 1, &FONT_S, n, TE_COL[TC(t)]);
    cv_text(236 - text_w(&FONT_S, c), 1, &FONT_S, c, TE_G3);
    cv_blit(0, TL_LY + TL_LA);
}
UI_SMALL static void tl_screen_draw(void)
{
    static uint32_t head, info, foot, sig_was;
    static int32_t px_was = -1;
    static tl_rng_t rg[NTRK];
    uint32_t span, sig, t;
    int32_t px = -1;
    if (tl_full) {
        tl_full = 0;
        ui_message("SONG MEMORY FULL");
    }
    if (song.playing && tl_follow && !ui.hot_t)
        tl_show(tl_bar, 1);
    if (tl_z >= 5u)
        tl_view = 0;
    span = tl_span();
    tl_lh = TL_LA / (int32_t)trk_count();
    if (song.playing) {
        px = tl_x((int32_t)(tl_bar * tl_spb + tl_pos() % tl_spb), span);
        if (px < TLX || px > 238)
            px = -1;
    }
    sig = tl_gen * 31u + tl_view * 7u + tl_z * 101u + tl_cur * 1009u + song.sel * 5u + song.rec * 257u + (rec_wait != 0) * 65537u +
          (song.playing != 0) * 17u + tl_end * 13u + song.solo * 1021u + trk_on * 100003u;
    for (t = 0; t < NTRK; t++)
        sig = sig * 31u + (uint32_t)trk_silent(&trk[t]);
    if (ui.force || sig != sig_was) {
        sig_was = sig;
        for (t = 0; t < NTRK; t++)
            tl_range(t, span, &rg[t]);
        tl_ruler();
        tl_lanes(0, 240, rg, px);
        px_was = px;
    } else if (px != px_was) {                      /* only the play head moved: two narrow strips */
        if (px_was >= 0)
            tl_lanes(px_was, 2, rg, px);
        if (px >= 0)
            tl_lanes(px, 2, rg, px);
        px_was = px;
    }
    tl_head(&head);
    tl_info(&info);
    {
        static const char *const lab[4] = {"move", "length", "copies", "zoom"};
        static char v[4][8];
        const char *val[4] = {v[0], v[1], v[2], v[3]};
        int32_t ratio[4] = {-1, -1, -1, -1};
        uint32_t a, e;
        int turn = tl_op && fm1_ms - tl_op_ms < 1500u;
        for (t = 0; t < 3u; t++)
            str_cpy(v[t], "-", 8);
        if (tl_clip(&tl, song.sel, tl_cur, &a, &e)) {
            str_cpy(v[0], "BAR ", 8);
            tl_bar_str(v[0] + (a < 99u ? 4 : 3), a);
            fmt_int(v[1], (int32_t)(e - a));
            fmt_int(v[2], turn && tl_op == TO_COPY ? tl_op_n : 0);
            ratio[0] = (int32_t)a * 1000 / (int32_t)TL_BARS;
            ratio[1] = (int32_t)clamp((int32_t)(e - a), 0, 32) * 1000 / 32;
            ratio[2] = turn && tl_op == TO_COPY ? clamp(tl_op_n, 0, 16) * 1000 / 16 : 0;
        }
        if (tl_z < 5u)
            fmt_int(v[3], TL_ZOOM[tl_z]);
        else
            str_cpy(v[3], "ALL", 8);
        ratio[3] = (int32_t)tl_z * 1000 / ((int32_t)TL_NZ - 1);
        te_dials(184, lab, val, ratio, 0x71E1u, &foot);
    }
}

/* ------------------------------------------------------------------ input --- */
UI_SMALL static void tl_cursor(int32_t b)
{
    tl_cur = (uint16_t)clamp(b, 0, TL_BARS - 1);
    tl_op = 0;
    if (song.playing)
        tl_follow = 0;                              /* (looking round while it plays: until PLAY, or HOME) */
    tl_show(tl_cur, 0);
}
UI_SMALL static void tl_no_clip(void) { ui_message("NO CLIP HERE"); }
/* before the page's own: the knobs of the timeline. HOME: the mixer (playing and looking elsewhere: back to the head) */
UI_SMALL static uint32_t tl_page_input(uint32_t home)
{
    int32_t s;
    uint32_t k;
    if (home == BT_TAP) {
        if (song.playing && !tl_follow) {
            tl_follow = 1;
            ui.force = 1;
        } else {
            studio_open(SC_TRK);
        }
        return BT_NONE;
    }
    if ((s = panel_enc(EN_SELECT)) != 0)
        tl_cursor((int32_t)tl_cur + accel(EN_SELECT, s, 100));
    for (k = 0; k < 4u; k++) {
        if ((s = panel_enc(EN_K1 + k)) == 0)
            continue;
        ui.hot_col = (uint8_t)k;
        ui.hot_t = 40;
        if (k == 3u) {
            tl_z = (uint8_t)clamp((int32_t)tl_z + (s > 0 ? 1 : -1), 0, TL_NZ - 1);
            tl_show(tl_cur, 1);
        } else if (!tl_knob(TO_MOVE + k, s)) {
            tl_no_clip();
        } else {
            tl_show(tl_cur, 0);
        }
    }
    return home;
}
/* SEQ: the notes of the bar under the cursor (an empty clip made for them when there is none) */
UI_SMALL static void tl_open_clip(void)
{
    uint32_t s, at = tl_cur % tl_rm;
    if (song.playing) {                             /* playing: the ring's bars; the cursor's, or the one that plays */
        at = (uint32_t)tl_q % tl_r;
        for (s = 0; s < tl_r; s++)
            if (tl_win[s] == tl_cur)
                at = s;
    } else {
        tl_new_clip();
        tl_service();
    }
    if (is_drum(TSEL)) {
        drum_cursor = (uint8_t)(at * tl_spb);
        drum_page = 0;
        studio_open(SC_DRUM);
    } else {
        ui.fam_last[FAM_SEQ] = (uint8_t)page_first(FAM_SEQ);
        open_family(FAM_SEQ);
        cursor_set((int32_t)(at * tl_spb));
    }
}
/* a note editor's cursor went past the ring's end (dir 1) or start (-1): stopped, the four bars after / before. 1: gone */
static int tl_walk(int32_t dir)
{
    int32_t g = (int32_t)(tl_cur - tl_cur % tl_rm) + tl_rm * dir;
    if (song.playing || g < 0 || g >= (int32_t)TL_BARS)
        return 0;
    tl_cur = (uint16_t)(dir > 0 ? g : g + tl_rm - 1);
    tl_service();
    return 1;
}
UI_SMALL static void tl_track_cursor(uint32_t step) /* the editors move the song's cursor with theirs */
{
    uint32_t b = tl_win[step / tl_spb % 4u];
    if (!song.playing && b < TL_BARS)
        tl_cur = (uint16_t)b;
}
UI_SMALL static uint32_t tl_bar_no(uint32_t step) { uint32_t b = tl_win[step / tl_spb % 4u]; return b < TL_BARS ? b + 1u : 0u; }

/* ------------------------------------------------- SAVE held: ARRANGE --- */
/*   COPY    PASTE   DUPE    DELETE      the clip under the cursor
 *   SPLIT   MARK    < MARK  MARK >      two clips of one; the sections: name one here, go to the one before / after
 *   LOOP    REPEAT  INSERT  REMOVE      the loop; its bars on every track: again after them, empty bars here, out
 *   UNDO    REDO    + TRACK - TRACK     tracks 5 to 8: a new one below, the selected one out (1 to 4 are in every song).
 *                                       The song's start and end: < MARK and MARK > go there too */
static void tl_save_now(void);                      /* project.c */
/* a track more, below the others, with a sound of its own to start from: its number, 0 when there are eight. (One taken out
 * keeps its sound here for UNDO: another place is used while there is one) */
UI_SMALL static uint32_t tl_track_add(void)
{
    uint32_t k, i;
    for (k = TL_NADD; k && !((tl.add >> (k - 1u)) & 1u); k--)
        ;
    if (k == TL_NADD)
        for (k = 0; k < TL_NADD && ((tl.add >> k) & 1u); k++)
            ;
    if (k == TL_NADD)
        return 0;
    tl_edit();
    i = 3u + k;
    track_defaults(&trk[i]);
    trk[i].p[P_SLEN] = NSTEP, trk[i].p[P_SDIV] = 2;     /* (the ring) */
    tl_def_sound(i);
    trk[i].p[P_ROOT] = trk[0].p[P_ROOT];                /* (the key is the song's) */
    trk[i].p[P_SCALE] = trk[0].p[P_SCALE];
    trk[i].p[P_QUANT] = trk[0].p[P_QUANT];
    tl.add |= (uint8_t)(1u << k);
    tl_reload();
    tl_ring_len(tl_r);
    track_select(i);
    sync_reload = 1;
    ui.force = 1;
    return trk_pos(i) + 1u;
}
UI_SMALL static int tl_track_del(uint32_t t)            /* an added track out, its clips too: 0, not one of those */
{
    uint32_t p = trk_pos(t);
    if (t < 3u || t >= NPART || !trk_has(t))
        return 0;
    tl_edit();
    fm1_irq_off();
    tl_wipe(t, 0, TL_BARS);
    fm1_irq_on();
    tl.add &= (uint8_t)~(1u << (t - 3u));
    if (song.sel == t)
        track_select(trk_at(p - 1u));
    tl_reload();
    sync_reload = 1;
    ui.force = 1;
    return 1;
}
UI_SMALL static void tl_layer_key(uint32_t w)
{
    uint32_t a, e, t = song.sel;
    int r = 1;
    if (song.rec && w != 5u) {
        ui_message("STOP REC FIRST");
        return;
    }
    switch (w) {
    case 0: r = tl_copy(); if (r) ui_message("COPIED"); break;
    case 1:
        r = tl_paste();
        ui_message(r > 0 ? "PASTED" : r < 0 ? (tl_cb_drum ? "DRUM CLIP" : "SYNTH CLIP") : "NOTHING COPIED");
        r = 1;
        break;
    case 2: r = tl_dup(); if (r) ui_message("DUPLICATED"); break;
    case 3: r = tl_del(); if (r) ui_message("DELETED"); break;
    case 4:
        ui_message(tl_split() ? "SPLIT" : "CURSOR INSIDE A CLIP");
        break;
    case 5: {                                       /* a marker: INTRO, again VERSE, PRE, CHORUS .. none */
        uint32_t b = song.playing ? tl_bar : tl_cur, m = (tl_mark_at(b) + 1u) % (TL_MKNAMES + 1u);
        if (!tl_mark_set(b, m))
            ui_message("16 MARKS AT MOST");
        else
            ui_message(m ? TL_MKN[m - 1u] : "NO MARK");
        break;
    }
    case 6: tl_cursor((int32_t)tl_mark_step(tl_cur, -1)); break;
    case 7: tl_cursor((int32_t)tl_mark_step(tl_cur, 1)); break;
    case 8:                                         /* on: round the clip under the cursor, unless the cursor is in the loop */
        if (!tl.lp_on && !(tl_cur >= tl.lp_a && tl_cur < tl.lp_a + tl.lp_n)) {
            if (!tl_clip(&tl, t, tl_cur, &a, &e))
                a = tl_cur & ~3u, e = a + 4u;
            tl_loop_set((int32_t)a, (int32_t)(e - a), 1);
        } else {
            tl_loop_set(tl.lp_a, tl.lp_n, !tl.lp_on);
        }
        ui_message(tl.lp_on ? "LOOP ON" : "LOOP OFF");
        break;
    case 9: ui_message(tl_dup_time() ? "LOOP REPEATED" : "NO ROOM"); break;
    case 10: ui_message(tl_insert() ? "BARS INSERTED" : tl_cur >= tl_end ? "AFTER THE END" : "NO ROOM"); break;
    case 11: ui_message(tl_del_time() ? "BARS REMOVED" : "NOTHING THERE"); break;
    case 12: ui_message(undo_swap(0) ? "UNDO" : "NOTHING TO UNDO"); break;
    case 13: ui_message(undo_swap(1) ? "REDO" : "NOTHING TO REDO"); break;
    case 14:
        a = tl_track_add();
        if (a) {
            char b[2] = {(char)('0' + a), 0};
            ui_say("NEW TRACK ", b);
        } else {
            ui_message("8 TRACKS AT MOST");
        }
        break;
    default: ui_message(tl_track_del(t) ? "TRACK REMOVED" : "1-4 ALWAYS STAY"); break;
    }
    if (!r)
        tl_no_clip();
    ui.force = 1;
}
UI_SMALL static void tl_layer_knob(uint32_t k, int32_t s)
{
    if (k == 3u) {
        song.g[G_BPM] = (int16_t)clamp(song.g[G_BPM] + accel(EN_K4, s, 200), GP[G_BPM].min, GP[G_BPM].max);
        ui.bpm_t = 40;
    } else if (song.rec) {
        ui_message("STOP REC FIRST");
    } else if (k == 2u) {                           /* the time signature */
        tl_sig_turn(s > 0 ? 1 : -1);
    } else {
        s = accel(EN_K1 + k, s, 100);
        tl_loop_set(tl.lp_a + (k == 0u ? s : 0), tl.lp_n + (k == 1u ? s : 0), tl.lp_on);
    }
}
UI_SMALL static void tl_layer_tiles(tile_t *tl_t, char *sub, const char **lab, char (*v)[10], int32_t *ratio)
{
    static const char *const L[16] = {"copy", "paste", "dupe", "delete", "split", "mark", "< mark", "mark >",
                                      "loop", "repeat", "insert", "remove", "undo", "redo", "+track", "-track"};
    uint32_t i, a, e, clip = (uint32_t)tl_clip(&tl, song.sel, tl_cur, &a, &e);
    for (i = 0; i < 16u; i++) {
        uint32_t can = i == 0u || i == 2u || i == 3u || i == 4u ? clip : i == 1u ? tl_cb_n != 0 : i == 12u ? tl_hp != 0 :
                       i == 13u ? tl_hp < tl_hn : i == 14u ? trk_count() < NTRK : i == 15u ? TC(song.sel) > 3u : 1u;
        str_cpy(tl_t[i].lab, L[i], 8);
        tl_t[i].top = TE_DIM[i / 4u];
        tl_t[i].fg = can ? TE_COL[i / 4u] : TE_G2;
    }
    if (tl.lp_on)
        tl_t[8].bg = C_WHITE, tl_t[8].fg = C_BLACK, tl_t[8].top = 0;
    str_cpy(sub, "BAR ", 24);
    tl_bar_str(sub + 4, tl_cur);
    lab[0] = "loop at", lab[1] = "bars", lab[2] = "time", lab[3] = "bpm";
    tl_bar_str(v[0], tl.lp_a);
    fmt_int(v[1], tl.lp_n);
    tl_sig_str(v[2]);
    fmt_int(v[3], song.g[G_BPM]);
    ratio[0] = tl.lp_a * 1000 / (int32_t)TL_BARS;
    ratio[1] = clamp(tl.lp_n, 0, 32) * 1000 / 32;
    ratio[2] = (int32_t)tl_sig(tl.add) * 1000 / ((int32_t)TL_NSIG - 1);
    ratio[3] = (song.g[G_BPM] - GP[G_BPM].min) * 1000 / (GP[G_BPM].max - GP[G_BPM].min);
}
#define CHOP_UI
#include "chop.c"
