/* SPDX-License-Identifier: GPL-3.0-only */
/* the boot screen as a picture: splash.ppm in the folder given (tests/run_timeline.sh) */
#include "timeline_ui.h"
#include "../firmware/src/splash.c"
int main(int argc, char **argv)
{
    uint32_t i, lit = 0;
    outdir = argc > 1 ? argv[1] : "build/host";
    memset(flash, 0xFF, sizeof flash);
    power_on(); sloop_splash(); ppm("tl-splash");
    for (i = 0; i < 240u * 240u; i++) lit += screen[i] != 0;
    printf("splash: %u pixels lit\n", lit);
    ui.menu = 2; ui.force = 1; frames(2); ppm("tl-about");
    return lit < 2000u;
}
