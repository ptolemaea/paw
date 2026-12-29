/* SPDX-License-Identifier: GPL-3.0-only */
/* ui_timeline.c, for the files before it */
enum { BT_NONE, BT_TAP, BT_HOLD };
static int on_tl_page(void);
static void tl_screen_draw(void);
static uint32_t tl_page_input(uint32_t home);
static void tl_open_clip(void);
static void tl_show(uint32_t b, int page);
static void tl_cursor(int32_t b);
static void tl_layer_key(uint32_t w);
static void tl_layer_knob(uint32_t k, int32_t s);
static void tl_save_now(void);                      /* tl_store.c */
static void open_family(uint32_t fam);
static uint32_t tl_bar_no(uint32_t step);
static uint8_t tl_follow;
static void chop_make(uint32_t v);                  /* chop.c */
static void chop_knob(uint32_t k, int32_t s);
static void chop_say(void);
