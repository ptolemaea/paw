/* SPDX-License-Identifier: GPL-3.0-only */
/* PAW's part of the editor protocol (web/EDITOR_PROTOCOL.md "Timeline"), included by editor.c.
 * TL = 78: an op and its arguments (v: a v14, two 7-bit bytes, low first, offset 8192); the reply starts with the op:
 *   0 state     -> flags (1 playing 2 recording 4 armed 8 loop 16 not saved 32 no clip room), cursor v, bar v, 1/16 of the bar,
 *                  end v, change count (3 x 7 bits), track, loop at v, loop bars v, undo steps, redo steps, memory %, zoom,
 *                  clipboard v, block numbers used again (7 bits: a new value, forget the blocks read)
 *   1 a track   t -> t, 200 cells of 2 bytes: block | in a clip << 10 | a clip starts << 11 (7 + 5 bits)
 *   2 a block   h v -> h v, pack7 of its bytes (timeline.c tl_encode)
 *   3 the marks -> 16 x (bar v, name)
 *   4 a key of ARRANGE (0..15, ui_timeline.c tl_layer_key)       5 the cursor: t, bar v
 *   6 a clip: op (1 move 2 length 3 copies), t, bar v, by v       7 the loop: at v, bars v, on
 *   8 a mark: bar v, name (0 none)       9 a bar's notes: t, bar v, session, pack7 of a block (none: silence)
 *  10 play from bar v (playing: on the next bar line)            11 a clip made: t, bar v, bars v
 *  12 a clip to another place: t, bar v, t2, bar2 v, copy         13 the song saved -> rc
 *  14 read the song's image: off (3 x 7) -> rc, off, total, pack7 of up to 252 bytes (13 first)
 *  15 write one: words v -> rc      16 its bytes: off (3 x 7), pack7 -> rc      17 done: the two CRCs (5 x 7 each) -> rc
 *  18 a track more, selected       19 an added one out: t       20 MUTE (0) / SOLO (1) turned over: t, which       (v15; a track
 *     over the wire is its number less one: 3 the drums, 4..7 the added ones; the state's last byte says which there are)
 *  21 the clip under the cursor chopped (v16, chop.c): the way 0..15, how much CHOP, ROLLS, REVERSE (0..100)
 * 4..12 and 18..21 answer with the state. rc: 0 ok, 1 malformed, 2 refused, 3 stop first, 4 flash, 5 samples in USR4
 *  22 the time signature (v17): its row in timeline.c TL_SIGS, 0 2/4 .. 2 4/4 .. 7 9/8; refused while recording. The state's
 *     last byte has it, as the song does: bits 4 to 6, 0 is 4/4
 * THEMES = 79: 0 the bank -> n, the place shown + 1, then n x (used, name)   1 k -> k, used, pack7 (56 bytes)
 *   2 k, pack7: kept (none: removed) -> rc    3 pack7: shown now, kept nowhere -> rc    4 what was shown before 3
 *   5 k: shown (16 + k), or a built-in palette (0..5, 5 PAW) -> rc
 * LEDS = 80 (v14): 0 read   1 the settings (below): shown at once, kept once stopped and quiet   2 as they were made
 *   -> op, rc, not kept yet, the settings: level 0..8, keys 0..7, lit 0..3, glow 0..3, PLAY 0..3, dark after 0..4, notes, flags,
 *   the buttons (2 x 7 bits), my keys (4 x 7) (panel.c led_cfg_t); then what the FM-1 shows now, lit, glowing and backlit:
 *   3 x (the buttons 2 x 7, the keys 4 x 7) */
#define ED_TL 78u
#define ED_THEMES 79u
#define ED_LEDS 80u
UI_SMALL static void ed_mute(uint32_t t, uint32_t solo)          /* a track's MUTE / SOLO turned over */
{
    if (solo)
        song.solo ^= (uint8_t)(1u << t);
    else
        trk[t].p[P_MUTE] = (int16_t)!trk[t].p[P_MUTE];
    ui.force = 1;
}
UI_SMALL static void ed_u21(uint32_t v) { ed_b(v); ed_b(v >> 7); ed_b(v >> 14); }
UI_SMALL static uint32_t ed_r21(const uint8_t *a) { return a[0] | (uint32_t)a[1] << 7 | (uint32_t)a[2] << 14; }
UI_SMALL static uint32_t ed_r32(const uint8_t *a)
{
    uint32_t i, v = 0;
    for (i = 0; i < 5u; i++)
        v |= (uint32_t)a[i] << (7u * i);
    return v;
}
UI_SMALL static uint32_t ed_bar(const uint8_t *a) { return (uint32_t)clamp(ed_rv(a), 0, TL_BARS - 1); }
UI_SMALL static void ed_tl_state(void)
{
    ed_b((song.playing != 0) | (song.rec != 0) << 1 | (rec_wait != 0) << 2 | tl.lp_on << 3 | (tl_gen != tl_saved_gen) << 4 |
         (tl_full != 0) << 5);
    ed_v(tl_cur);
    ed_v(tl_bar);
    ed_b(tl_pos() % tl_spb);
    ed_v(tl_end);
    ed_u21(tl_gen);
    ed_b(TC(song.sel));
    ed_v(tl.lp_a);
    ed_v(tl.lp_n);
    ed_b(tl_hp);
    ed_b((uint32_t)(tl_hn - tl_hp));
    ed_b(tl_top * 100u / TL_HEAPW);
    ed_b(tl_z);
    ed_v((int32_t)tl_cb_n);
    ed_b(tl_epoch & 127u);
    ed_b(tl.add);                                 /* v15: the added tracks there are (bit k: track number 4 + k) */
    ed_v((int32_t)(audio_late & 8191u));          /* (v17) halves of sound that were late, and the longest since asked, us */
    ed_v((int32_t)(audio_worst > 8191u ? 8191u : audio_worst));
    audio_worst = 0;
}
#define TLX_OFF (TLF_META + TL_HEAPW * 4u)          /* where a song image has the added tracks' part (ops 14, 16) */
static uint32_t ed_tl_sess, ed_tl_mark;            /* a drawing session of the companion: one undo step */
UI_SMALL static uint32_t ed_tl_bar(const uint8_t *a, uint32_t na)   /* 9: a bar's notes */
{
    uint32_t t = TW(a[0] % NTRK), b, n, h = 0, words, c;
    static uint32_t one[1u + TL_ENC_MAX / 4u + 1u];
    static tl_song_t *probe;
    if (na < 4u || !trk_has(t))
        return 1;
    (void)probe;
    b = ed_bar(a + 1);
    n = ed_unpack7(a + 4, na - 4u, (uint8_t *)&one[1], TL_ENC_MAX);
    if (n) {                                       /* the block checked as a song of one block would be */
        words = 1u + (n + 3u) / 4u;
        one[0] = 1u | n << 16;
        if (!tl_blocks_ok(one, words))
            return 2;
    }
    if (a[3] != ed_tl_sess || tl_pushes != ed_tl_mark) {
        tl_edit();
        ed_tl_sess = a[3];
        ed_tl_mark = tl_pushes;
    } else {
        tl_sync();
    }
    if (n && !(h = tl_store((const uint8_t *)&one[1], n)))
        return 2;
    c = tl.c[t][b];
    if (!n && !(c & TLC_IN))
        return 0;
    if (!(c & TLC_IN))
        c = TLC_IN | TLC_ST;
    tl_cell(t, b, (c & ~TLC_H) | h);
    tl_reload();
    return 0;
}
UI_SMALL static void ed_tl(const uint8_t *a, uint32_t na)
{
    uint32_t i, rc = 1, op = na ? a[0] : 0u;
    ed_b(op);
    if (!song.playing && op >= 4u)
        tl_service();
    switch (op) {
    case 1:
        i = na > 1u ? a[1] % NTRK : 0u;
        ed_b(i);
        {
            uint32_t b;
            for (b = 0; b < TL_BARS; b++) {
                uint32_t c = tl.c[TW(i)][b], v = (c & TLC_H) | ((c & TLC_IN) != 0) << 10 | ((c & TLC_ST) != 0) << 11;
                ed_b(v);
                ed_b(v >> 7);
            }
        }
        return;
    case 2:
        if (na < 3u)
            break;
        i = (uint32_t)ed_rv(a + 1);
        ed_v((int32_t)i);
        if (tl_h_ok(i))
            ed_pack7(tl_data(i), tl_len(i));
        return;
    case 3:
        for (i = 0; i < TL_MK; i++) {
            ed_v(tl.mk[i].bar);
            ed_b(tl.mk[i].name);
        }
        return;
    case 4:
        if (na > 1u && a[1] < 14u)                 /* (14, 15 were START, END until v14) */
            tl_layer_key(a[1]);
        else if (na > 1u && a[1] < 16u)
            tl_cursor(a[1] == 14u ? 0 : tl_end);
        break;
    case 5:
        if (na < 4u)
            break;
        track_select(TW(a[1] % NTRK));
        tl_cursor((int32_t)ed_bar(a + 2));
        ui.force = 1;
        break;
    case 6:
        if (na < 7u || a[1] < TO_MOVE || a[1] > TO_COPY || song.rec || !ED_TK(a[2]))
            break;
        track_select(TW(a[2]));
        tl_cur = (uint16_t)ed_bar(a + 3);
        tl_op = 0;
        tl_knob(a[1], ed_rv(a + 5));
        tl_op = 0;
        tl_show(tl_cur, 0);
        break;
    case 7:
        if (na >= 6u && !song.rec)
            tl_loop_set(ed_rv(a + 1), ed_rv(a + 3), a[5]);
        break;
    case 8:
        if (na >= 4u)
            tl_mark_set(ed_bar(a + 1), a[3]);
        break;
    case 9:
        rc = song.rec ? 2u : ed_tl_bar(a + 1, na - 1u);
        ed_b(rc);
        break;
    case 10:
        if (na < 3u)
            break;
        i = ed_bar(a + 1);
        if (song.playing) {
            if (!song.rec)
                tl_jump = (int16_t)i;
            tl_follow = 1;
        } else {
            tl_cursor((int32_t)i);
            tl_sync();
            tl_follow = 1;
            transport_req = 1;
        }
        break;
    case 11:
        if (na < 6u || song.rec || !ED_TK(a[1]))
            break;
        i = ed_bar(a + 2);
        {
            static const uint16_t none = 0;
            uint32_t n = (uint32_t)clamp(ed_rv(a + 4), 1, (int32_t)(TL_BARS - i));
            tl_edit();
            fm1_irq_off();
            tl_put(TW(a[1]), i, &none, 1, n);
            fm1_irq_on();
            tl_reload();
        }
        break;
    case 12: {
        uint32_t t, u, b, x, e, k;
        const tl_song_t *h;
        if (na < 8u || song.rec || !ED_TK(a[1]) || !ED_TK(a[4]))
            break;
        t = TW(a[1]), i = ed_bar(a + 2), u = TW(a[4]), x = ed_bar(a + 5);
        if ((t == TRK_DRUM) != (u == TRK_DRUM) || !tl_clip(&tl, t, i, &b, &e))
            break;
        tl_edit();
        h = tl_base();
        k = e - b;
        if (x + k > TL_BARS)
            x = TL_BARS - k;
        fm1_irq_off();
        if (!a[7])
            tl_wipe(t, b, e);
        tl_put(u, x, &h->c[t][b], k, k);
        fm1_irq_on();
        track_select(u);
        tl_cur = (uint16_t)x;
        tl_reload();
        tl_show(tl_cur, 0);
        break;
    }
#if FELUCCA_FLASH
    case 13:
        rc = song.playing || transport_req ? 3u : (uint32_t)-tl_save();
        ed_b(!rc ? 0u : rc == 3u ? 3u : rc == 1u ? 5u : 4u);
        return;
    case 14: {
        uint8_t d[252];
        tl_hdr_t h;
        uint32_t off, total, n;
        if (na < 4u || tl_copy_at < 0 || !tlf_head((uint32_t)tl_copy_at, &h)) {
            ed_b(2);
            return;
        }
        off = ed_r21(a + 1);
        total = TLF_META + h.words * 4u;
        if (off >= TLX_OFF) {                      /* v15: the added tracks' part, at an offset of its own; 2: there is none */
            static tlx_hdr_t x;
            if (off >= TLX_OFF + TLX_META || st_read(TLX_BASE((uint32_t)tl_copy_at), &x, sizeof x) || x.magic != TLX_MAGIC || x.mcrc != h.mcrc) {
                ed_b(2);
                return;
            }
            n = TLX_OFF + TLX_META - off > 252u ? 252u : TLX_OFF + TLX_META - off;
            if (st_read(TLX_BASE((uint32_t)tl_copy_at) + 256u + off - TLX_OFF, d, n)) {
                ed_b(4);
                return;
            }
            ed_b(0);
            ed_u21(off);
            ed_u21(TLX_OFF + TLX_META);
            ed_pack7(d, n);
            return;
        }
        n = off >= total ? 0u : off < TLF_META ? (TLF_META - off > 252u ? 252u : TLF_META - off) : total - off > 252u ? 252u : total - off;
        if (n && st_read(TLF_BASE((uint32_t)tl_copy_at) + (off < TLF_META ? 256u + off : 0x1000u + off - TLF_META), d, n)) {
            ed_b(4);
            return;
        }
        ed_b(0);
        ed_u21(off);
        ed_u21(total);
        ed_pack7(d, n);
        return;
    }
    case 15: {                                     /* v15: a fourth byte: with added tracks. What was there for them goes */
        uint32_t m = 0;
        if (song.playing || transport_req)
            rc = 3;
        else if (!flash_ok)
            rc = 4;
        else if (tl_usr4())
            rc = 5;
        else if (na >= 3u && ed_rv(a + 1) >= 0 && ed_rv(a + 1) <= (int32_t)TL_HEAPW) {
            tl_wr = (int8_t)(tl_copy_at == 0 ? 1 : 0);
            rc = tlf_erase((uint32_t)tl_wr, 1u + ((uint32_t)ed_rv(a + 1) + 1023u) / 1024u) ? 4u : 0u;
            if (!rc && ((na >= 4u && a[3]) || (!st_read(TLX_BASE((uint32_t)tl_wr), &m, 4u) && m == TLX_MAGIC)))
                rc = st_erase(TLX_BASE((uint32_t)tl_wr)) ? 4u : 0u;
            if (rc)
                tl_wr = -1;
        }
        ed_b(rc);
        return;
    }
    case 16: {
        uint8_t d[256] __attribute__((aligned(4)));
        uint32_t off, n;
        if (na >= 5u && tl_wr >= 0) {
            off = ed_r21(a + 1);
            n = ed_unpack7(a + 4, na - 4u, d, sizeof d);
            if (!(off & 255u) && n && off + n <= TLX_OFF + TLX_META && (off >= TLF_META || off + n <= TLF_META))
                rc = tlf_prog(off >= TLX_OFF ? TLX_BASE((uint32_t)tl_wr) + 256u + off - TLX_OFF : TLF_BASE((uint32_t)tl_wr) + (off < TLF_META ? 256u + off : 0x1000u + off - TLF_META), d, n) ? 4u : 0u;
        }
        ed_b(rc);
        return;
    }
    case 17:
        if (song.playing || transport_req) {
            rc = 3;
        } else if (na >= 13u && tl_wr >= 0) {
            uint32_t k = (uint32_t)tl_wr, mc = ed_r32(a + 1), dc = ed_r32(a + 6), w = (uint32_t)ed_rv(a + 11);
            panic_req = (1u << NTRK) - 1u;
            tl_wr = -1;
            if ((na < 18u || !tlx_head(k, mc, ed_r32(a + 13))) && tlf_read(k, w, mc, dc, na >= 18u)) {   /* v15: .. its check */
                rc = tlf_commit(k, w, mc, dc) ? 4u : 0u;
                tl_take_song((const tl_meta_t *)(const void *)&proj_tmp, w, k, mc);
                tl_saved_gen = tl_gen;
                tl_saved_xcrc = tl_ext_crc();
            } else {                               /* not a song: the one that was there again */
                rc = 2;
                if (!tlf_load())
                    tl_blank(), tl_service();
            }
            ui_message(rc ? "NOT A SONG" : "SONG LOADED");
        }
        ed_b(rc);
        return;
#endif
    case 18:                                       /* v15: a track more; one of the added ones out; MUTE / SOLO of any */
        if (!song.rec)
            (void)tl_track_add();
        break;
    case 19:
        if (na > 1u && !song.rec && ED_TK(a[1]))
            (void)tl_track_del(TW(a[1]));
        break;
    case 20:
        if (na > 2u && ED_TK(a[1]))
            ed_mute(TW(a[1]), a[2] & 1u);
        break;
    case 21:
        if (na > 4u && a[1] < 16u && chop_of(TSEL)) {
            for (i = 0; i < 3u; i++)
                chop_k[i] = a[2u + i] > 100u ? 100u : a[2u + i];
            chop_make(a[1]);
        }
        break;
    case 22:
        if (na > 1u && a[1] < TL_NSIG && !song.rec) {
            tl_op = 0;                              /* (a turn of its own: one UNDO each) */
            tl_sig_turn((int32_t)a[1] - (int32_t)tl_sig(tl.add));
        }
        break;
    default:
        break;
    }
    ed_tl_state();
}
UI_SMALL static void ed_themes(const uint8_t *a, uint32_t na)
{
    static theme2_t was, q;
    static uint8_t trying, was_on, was_valid, was_x;
    uint32_t op = na ? a[0] : 0u, k = na > 1u ? a[1] : 0u, i, rc = 1;
    int f;
    ed_b(op);
    switch (op) {
    case 0:
        f = theme_shown() && !trying ? thb_find() : -1;
        ed_b(THB_N);
        ed_b((uint32_t)(f + 1));
        for (i = 0; i < THB_N; i++) {
            ed_b((uint32_t)thb_used(i));
            ed_str(thb.e[i].t.name, 8);
        }
        return;
    case 1:
        ed_b(k);
        ed_b((uint32_t)(k < THB_N && thb_used(k)));
        if (k < THB_N && thb_used(k))
            ed_pack7((const uint8_t *)&thb.e[k], sizeof thb.e[k]);
        return;
    case 2:
    case 3:
        i = op == 2u ? 2u : 1u;
        if (na > i) {
            if (ed_unpack7(a + i, na - i, (uint8_t *)&q, sizeof q) != sizeof q || !th2_ok(&q)) {
                rc = 2;
                break;
            }
        } else if (op == 3u) {
            break;
        }
        if (op == 3u) {
            if (!trying) {
                was.t = theme, was.x = theme_x;
                was_on = theme_on, was_valid = theme_valid, was_x = theme_x_ok;
                trying = 1;
            }
            th2_show(&q);
            rc = 0;
        } else if (k < THB_N) {
            rc = ed_flash_busy() ? 3u : (uint32_t)thb_put(k, na > i ? &q : 0);
        }
        break;
    case 4:
        if (trying) {
            theme = was.t, theme_x = was.x;
            theme_on = was_on, theme_valid = was_valid, theme_x_ok = was_x;
            palette_set(settings.palette);
            ui.force = 1;
        }
        trying = 0;
        rc = 0;
        break;
    case 5:
        trying = 0;
        if (k >= 16u && k < 16u + THB_N && thb_used(k - 16u)) {
            th2_show(&thb.e[k - 16u]);
            rc = 0;
        } else if (k < NPALETTES) {
            theme_on = 0;
            settings.palette = k;
            palette_set(k);
            ui.force = 1;
            rc = 0;
        }
        fav_dirty = 1;                             /* (kept with the settings once quiet) */
        break;
    default:
        break;
    }
    ed_b(rc);
}
UI_SMALL static void ed_bits(uint32_t v, uint32_t n) { while (n--) { ed_b(v); v >>= 7; } }
UI_SMALL static void ed_leds(const uint8_t *a, uint32_t na)
{
    static const led_cfg_t def = LEDC_DEF;
    uint32_t op = na ? a[0] : 0u, i, rc = op ? 1u : 0u;
    led_cfg_t q = ledc;
    if (op == 1u && na >= 15u) {
        q.lvl = a[1], q.keys = a[2], q.lit = a[3], q.glow = a[4], q.play = a[5], q.idle = a[6], q.notes = a[7], q.flags = a[8];
        q.btn = (uint16_t)(a[9] | (uint32_t)a[10] << 7);
        q.mine = a[11] | (uint32_t)a[12] << 7 | (uint32_t)a[13] << 14 | (uint32_t)a[14] << 21;
        rc = ledc_ok(&q) ? 0u : 2u;
    } else if (op == 2u) {
        q = def;
        rc = 0;
    }
    if (op && !rc) {
        ledc = q;
        led_wake = fm1_ms;
        ui_leds();
        fav_dirty = 1;                             /* (SLOOP's own word too, with the settings) */
    }
    ed_b(op);
    ed_b(rc);
    ed_b((uint32_t)ledc_changed());
    ed_b(ledc.lvl), ed_b(ledc.keys), ed_b(ledc.lit), ed_b(ledc.glow), ed_b(ledc.play), ed_b(ledc.idle), ed_b(ledc.notes), ed_b(ledc.flags);
    ed_bits(ledc.btn, 2);
    ed_bits(ledc.mine, 4);
    for (i = 0; i < 3u; i++) {
        ed_bits(led_now.btn[i], 2);
        ed_bits(led_now.keys[i], 4);
    }
}
