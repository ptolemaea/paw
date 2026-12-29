/* SPDX-License-Identifier: GPL-3.0-only */
/* What an FM-1 with this memory plays (a flash image of tests/tl_host.c), by the engine of "Export as" compiled for this computer:
 *   export_ref FLASH OUT.pcm      16 bit, left and right, as long as OUT.pcm says in argv[3] samples (web/timeline/test_export.mjs) */
#include "../web/timeline/export/engine.c"
int main(int argc, char **argv)
{
    FILE *f = fopen(argv[1], "rb");
    uint32_t n = (uint32_t)atoi(argv[3]), i;
    (void)argc;
    memset(flash, 0xFF, sizeof flash);
    fread(flash, 1, sizeof flash, f);
    fclose(f);
    outdir = "";
    power_on();
    usb.config = 1;
    for (i = 0; i < 4u; i++)
        pass(0);
    paw_play();
    f = fopen(argv[2], "wb");
    for (i = 0; i < n; i += PASS) {
        paw_render(1);
        fwrite(pcm, 4, PASS, f);
    }
    fclose(f);
    return 0;
}
