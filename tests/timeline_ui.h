/* SPDX-License-Identifier: GPL-3.0-only */
/* The whole firmware but the drivers on the host: the real screens on a framebuffer, the real buttons and knobs, the real
 * storage on a simulated flash (NOR: programming only clears bits), the audio running between frames as on the device */
#define SLOOP_TIMELINE 1
#define FELUCCA_ARRANGER 1
#define FELUCCA_FLASH 1
#define main hostsim_main
static unsigned char flash[0x100000] __attribute__((aligned(8)));
#define ST_XIP_PTR(off) ((const uint8_t *)flash + (off))
#define FM6_BANK_XIP(copy) ST_XIP_PTR(st_sector(OBJ_FM6BANK, copy) + ST_PAYLOAD_OFF)
#define SMP_USER_XIP(k) ST_XIP_PTR(SMP_USER_OFF((uint32_t)(k)))
#include "hostsim.c"
#undef main
#include <assert.h>
static uint16_t screen[240*240];
static void lcd_sync(void) {}
static void lcd_blit(uint32_t x, uint32_t y, uint32_t w, uint32_t h, const uint16_t *p)
{ uint32_t i,j; assert(x+w<=240 && y+h<=240); for(j=0;j<h;j++) for(i=0;i<w;i++) screen[(y+j)*240+x+i]=p[j*w+i]; }
#include "../firmware/src/gfx.c"
static void lcd_fill(uint32_t x,uint32_t y,uint32_t w,uint32_t h,uint16_t c)
{ uint32_t i,j; assert(x+w<=240&&y+h<=240); for(j=0;j<h;j++)for(i=0;i<w;i++)screen[(y+j)*240+x+i]=swap16(c); }
static int32_t encs[7];
static uint32_t fm1_ticks(void) { return fm1_ms * 1000u * 24u; }
#define FM1_TICKS_PER_US 24u
static int32_t fm1_enc_take(uint32_t e) { int32_t s = encs[e]; encs[e] = 0; return s; }
static uint8_t fm1_led[16], fm1_led_dim[16], fm1_led_bg[16];
static volatile uint16_t fm1_led_bg_ns, fm1_led_dim_t;
static volatile uint8_t fm1_led_div;
#define FM1_NCOL 16u
static const int8_t FM1_KEYMAP[5][16];
static void fm1_led_key(uint32_t id, int on) { (void)id; (void)on; }
static uint32_t edges_btn, notes_seen;
static uint32_t fm1_input_edges(int x) { uint32_t e = edges_btn; (void)x; edges_btn = 0; return e; }
static uint32_t fm1_input_note_edges(void) { uint32_t e = fm1_in.notes & ~notes_seen; notes_seen = fm1_in.notes; return e; }
static void fm1_wdt_feed(void) {}
static int32_t fm1_adc_read(int c) { (void)c; return -1; }
static struct { uint32_t magic, stage, page, home, ui_frames; } felucca_dbg;
#define FELUCCA_ICONS 1
#define SCOPE_N 512u
static int16_t scope_buf[SCOPE_N], scope_bufr[SCOPE_N];
static uint32_t scope_w;
#include "../firmware/src/panel.c"
#include "../firmware/src/ui.c"
#include "../firmware/src/ui_song.c"
#include "../firmware/src/ui_studio.c"
#include "../firmware/src/icons.c"
#include "../firmware/src/ui_tl_fwd.h"
#include "../firmware/src/ui_draw.c"
#include "../firmware/src/ui_layers.c"
#include "../firmware/src/ui_timeline.c"
#include "../firmware/src/ui_menu.c"
#include "../firmware/src/ui_input.c"
static uint32_t fl_erases, fl_fail_at, fl_ops;
static uint8_t flash_ok;
static int fl_cut(void) { return fl_fail_at && ++fl_ops >= fl_fail_at; }   /* the power goes: nothing more is written */
static int fl_in(uint32_t off, uint32_t n) { return (off >= 0x97000u && off + n <= 0xE0000u) || (off >= 0xE5000u && off + n <= 0xFF000u); }
static int st_read(uint32_t off, void *dst, uint32_t n) { assert(off + n <= sizeof flash); memcpy(dst, flash + off, n); return 0; }
static int st_erase(uint32_t off) { assert(!(off & 4095u) && fl_in(off, 4096)); if (fl_cut()) return -1; fl_erases++; memset(flash + off, 0xFF, 4096); return 0; }
static int st_prog(uint32_t off, const void *src, uint32_t n)
{ uint32_t i; assert(n <= 256u && fl_in(off, n) && off / 256u == (off + n - 1u) / 256u); if (fl_cut()) return -1; for (i = 0; i < n; i++) flash[off + i] &= ((const uint8_t *)src)[i]; return 0; }
static uint32_t irq_save(void) { return 0; }
static void irq_restore(uint32_t f) { (void)f; }
#define FL_JEDEC_OK(x) 1
#define FL_FAR(f) f
static uint32_t fl_jedec_ram(void) { return 0x856014u; }
static void fl_plain_window_init(void) {}
#include "../firmware/src/storage.c"
#include "../firmware/src/themes.c"
#include "../firmware/src/upreset.c"
#include "../firmware/src/project.c"
static const char *outdir;
static void ppm(const char *name) {
    char path[512]; snprintf(path,sizeof path,"%s/%s.ppm",outdir,name);
    FILE *f=fopen(path,"wb"); assert(f); fprintf(f,"P6\n240 240\n255\n");
    for(unsigned i=0;i<240*240;i++) { uint16_t p=swap16(screen[i]); uint8_t rgb[3]={(p>>11)*255/31,((p>>5)&63)*255/63,(p&31)*255/31}; fwrite(rgb,1,3,f); }
    fclose(f);
}
static void frame(void)
{
    uint32_t q;
    static int32_t o[CTL * 2];
    for (q = 0; q < 22u; q++) mix_block(o, CTL);
    ui_input(); ui_leds(); ui_draw(); autosave_tick(); sections_flush(); fm1_ms += 16;
}
static void frames(uint32_t n) { while (n--) frame(); }
static uint32_t BT(uint32_t b) { return 1u << panel.btn[b]; }
static void press(uint32_t b) { edges_btn |= BT(b); fm1_in.buttons |= BT(b); frame(); }
static void release(uint32_t b) { fm1_in.buttons &= ~BT(b); frame(); }
static void tap(uint32_t b) { press(b); release(b); }
static void key(uint32_t k) { fm1_in.notes |= 1u << k; frame(); fm1_in.notes &= ~(1u << k); frame(); }
static void turn(uint32_t e, int32_t s) { while (s) { encs[panel.enc[e]] = s > 0 ? 1 : -1; s -= s > 0 ? 1 : -1; frame(); frames(6); } }
static void arrange(uint32_t w) { press(B_SAVE); frames(30); key(key_of_white(w)); release(B_SAVE); frames(2); }
static int fails;
static void check(int ok, const char *what) { printf("timeline ui: %-74s %s\n", what, ok ? "ok" : "FAIL"); fails += !ok; }
static void power_on(void)                      /* as main.c felucca_init */
{
    uint32_t i;
    ledc = (led_cfg_t)LEDC_DEF; memset(&settings, 0, sizeof settings); memset(&panel, 0, sizeof panel);
    persist_boot(); settings_init(); panel_init();
    host_tracks_init();
    for (i = 0; i < G_COUNT; i++) song.g[i] = GP[i].def;
    for (i = 0; i < NTRK; i++) {
        track_defaults(&trk[i]);
        if (i < NPART) { set_engine_of(&trk[i], TRK_DEF[i][0]); apply_preset_to(&trk[i], TRK_DEF[i][1]); trk[i].engine = trk[i].eng_req; }
        track_defaults_steps(&trk[i]);
    }
    TDRUM->p[P_E0] = DRUM_DEFAULT_KIT; song.sel = 0; song.master_q12 = 2048; song.playing = 0;
    autosave_resume();
    layers_init(); go_home(); ui.force = 1; ui.msg_t = 0;
}
