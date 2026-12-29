/* SPDX-License-Identifier: GPL-3.0-only */
/* FABLETON (SLOOP TIMELINE until 1.1): the theme bank. Eight themes made in the companion's Theme studio live on the FM-1; MENU > COLOR walks
 * through them after the built-in ones. A theme is SLOOP 2.7's (gfx.c theme_t: the screen's five steps, the four tracks,
 * the background, the accent, a name) and what the timeline adds (thx_t). The one shown is also SLOOP's own "your theme",
 * in the settings: SLOOP 2.8.5 shows it too. One sector at 0xFB000, free in SLOOP; damaged, the bank is empty and the
 * theme shown stays. */
#define THB_N 8u
#define THB_OFF 0xFB000u
#define THB_MAGIC 0x31424854u                      /* "THB1" */
typedef struct { theme_t t; thx_t x; uint32_t crc; } theme2_t;
_Static_assert(sizeof(theme2_t) == 56u, "a theme as the companion writes it");
static struct { uint32_t magic; theme2_t e[THB_N]; uint32_t crc; } thb;
/* the light settings (panel.c ledc) after the bank, in the same sector: the two are written together */
#define LEDC_OFF (THB_OFF + 512u)
_Static_assert(sizeof thb <= 512u, "the bank, then the light settings");
static led_cfg_t ledc_saved;
static int audio_quiet(void);                      /* project.c */
static int th2_ok(theme2_t *q)
{
    return q->crc == st_crc32(q, sizeof *q - 4u) && theme_check(&q->t) && q->x.clip < 3u && q->x.lines < 4u && q->x.notes < 2u;
}
UI_SMALL static int thb_used(uint32_t k) { return thb.e[k % THB_N].t.magic == THEME_MAGIC; }
UI_SMALL static int thb_find(void)                 /* the bank's place of the theme shown, -1 none */
{
    uint32_t k;
    for (k = 0; theme_valid && k < THB_N; k++)
        if (thb_used(k) && thb.e[k].t.crc == theme.crc && (!theme_x_ok || !memcmp(&thb.e[k].x, &theme_x, sizeof theme_x)))
            return (int)k;
    return -1;
}
UI_SMALL static void th2_show(const theme2_t *q)
{
    theme = q->t;
    theme_x = q->x;
    theme_x_ok = theme_valid = theme_on = 1;
    palette_set(settings.palette);
    ui.force = 1;
}
UI_SMALL static void thb_boot(void)
{
    uint32_t k;
    int i;
#if FELUCCA_FLASH
    if (!flash_ok || st_read(THB_OFF, &thb, sizeof thb) || thb.magic != THB_MAGIC || thb.crc != st_crc32(&thb, sizeof thb - 4u))
#endif
        memset(&thb, 0, sizeof thb);
    for (k = 0; k < THB_N; k++)
        if (!th2_ok(&thb.e[k]))
            memset(&thb.e[k], 0, sizeof thb.e[k]);
    {
        led_cfg_t q;
        ledc_saved = ledc;                         /* (none kept yet: as the settings had them) */
#if FELUCCA_FLASH
        if (flash_ok && !st_read(LEDC_OFF, &q, sizeof q) && q.crc == st_crc32(&q, sizeof q - 4u) && ledc_ok(&q))
            ledc = ledc_saved = q;
#endif
        (void)q;
    }
    if ((i = thb_find()) >= 0) {
        theme_x = thb.e[i].x;
        theme_x_ok = 1;
    }
}
UI_SMALL static int thb_write(void)                 /* the sector: the bank and the lights. stopped */
{
#if FELUCCA_FLASH
    led_cfg_t q = ledc;
    q.crc = st_crc32(&q, sizeof q - 4u);
    thb.magic = THB_MAGIC;
    thb.crc = st_crc32(&thb, sizeof thb - 4u);
    if (!flash_ok || st_erase(THB_OFF) || st_prog(THB_OFF, &thb, 256u) || st_prog(THB_OFF + 256u, (const uint8_t *)&thb + 256u, sizeof thb - 256u) ||
        st_prog(LEDC_OFF, &q, sizeof q))
        return 4;
    ledc_saved = ledc = q;
#endif
    return 0;
}
UI_SMALL static int ledc_changed(void) { return memcmp(&ledc, &ledc_saved, sizeof ledc - 4u) != 0; }
UI_SMALL static void ledc_tick(void)                /* main loop: kept once the hands are off, as the settings are */
{
#if FELUCCA_FLASH
    static led_cfg_t seen;
    static uint32_t since;
    if (memcmp(&seen, &ledc, sizeof seen)) {
        seen = ledc;
        since = fm1_ms;
    }
    if (!ledc_changed() || !flash_ok || song.playing || transport_req || rec_wait || !audio_quiet() || fm1_ms - since < 2000u || fm1_ms - ui_input_ms < 1500u)
        return;
    since = fm1_ms;                                /* (a failed write: again in 2 s) */
    thb_write();
#endif
}
UI_SMALL static int thb_put(uint32_t k, const theme2_t *q)   /* stopped; q 0: the place empty */
{
    if (q)
        thb.e[k % THB_N] = *q;
    else
        memset(&thb.e[k % THB_N], 0, sizeof *q);
    return thb_write();
}
/* MENU > COLOR: the built-in palettes, the bank, then a theme that is in neither (SLOOP's own) */
UI_SMALL static void theme_step(int32_t s)
{
    uint32_t list[NPALETTES + THB_N + 1u], n = 0, k, at = 0;
    int f = thb_find();
    for (k = 0; k < NPALETTES; k++)
        list[n++] = k;
    for (k = 0; k < THB_N; k++)
        if (thb_used(k))
            list[n++] = 16u + k;
    if (theme_valid && f < 0)
        list[n++] = 32u;
    for (k = 0; k < n; k++)
        if (theme_shown() ? list[k] == (f >= 0 ? 16u + (uint32_t)f : 32u) : list[k] == settings.palette % NPALETTES)
            at = k;
    at = list[(at + (s < 0 ? n - 1u : 1u)) % n];
    if (at >= 16u && at < 32u) {
        th2_show(&thb.e[at - 16u]);
    } else {
        theme_on = at == 32u;
        if (at < 16u)
            settings.palette = at;
        palette_set(settings.palette);
    }
    fav_dirty = 1;                                 /* (the settings: written though only the theme changed) */
    ui.force = 1;
}
