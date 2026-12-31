/* SPDX-License-Identifier: GPL-3.0-only */
/* SEQ > NOTES, OCT+ held, MOVE (KNOB 2): pads that fill their bars slide by 1/16 steps, into the notes round them (1.4.3; it
 * said NO ROOM), with the real buttons and knobs; one undo takes it back */
#include "timeline_ui.h"
static void pic(char *o) { uint32_t i, k; char *p = o; for (i = 0; i < 48; i++) { step_t *s = &trk[0].step[i]; if (i && i % 16 == 0) *p++ = '|'; *p++ = s->time == ST_TIE ? '-' : s->time == ST_NOTE && s->n ? (char)('a' + s->note[0] - 60) : '.'; (void)k; } *p = 0; }
int main(void)
{
    uint32_t i, b; char o[80];
    memset(flash, 0xFF, sizeof flash); power_on(); frames(3); song.sel = 0; trk[0].p[P_VOICE] = V_POLY; tl_cur = 0; frames(3);
    for (b = 0; b < 3; b++) for (i = 0; i < 16; i++) { step_t *s = &trk[0].step[b * 16 + i]; memset(s, 0, sizeof *s); s->time = i ? ST_TIE : ST_NOTE; if (!i) { s->n = 2; s->note[0] = (uint8_t)(60 + b); s->note[1] = (uint8_t)(67 + b); s->vel = 100; } }
    trk[0].seq_active = 1; tl_service(); frames(3); pic(o); check(!strcmp(o, "a---------------|b---------------|c---------------"), "three pads, a bar each");
    tap(B_SEQ); frames(6); check(on_notes_page(), "SEQ: the notes"); cursor_set(16); frames(2);
    press(B_OCTUP); frames(40); release(B_OCTUP); frames(3); check(ui.sheet != 0, "OCT+ held: the note's sheet");
    turn(EN_K1, 8); while (ui.sheet > 4) turn(EN_K1, -1); check(ui.sheet == 4, "KNOB 1: MOVE");
    turn(EN_K2, 2); pic(o); printf("   %s\n", o); check(!strcmp(o, "a---------------|..b-------------|c---------------"), "KNOB 2 right, two steps: the pad starts later, its end stays, the next one is whole");
    turn(EN_K2, -4); pic(o); printf("   %s\n", o); check(!strcmp(o, "a-------------b-|------------....|c---------------"), "left, four steps: over the bar line, the pad before gives way");
    check(trk[0].step[14].n == 2 && trk[0].step[14].note[1] == 68, "the whole chord moved");
    turn(EN_K2, -40); pic(o); check(o[0] == 'a' && o[1] == 'b', "all the way left: it stops at the note before"); 
    tap(B_OCTDN); frames(3); check(!ui.sheet, "OCT- closes it");
    tl_service(); frames(3); press(B_EDIT); frames(3); tap(B_OCTDN); frames(2); release(B_EDIT); frames(4); pic(o); printf("   %s\n", o); check(!strcmp(o, "a---------------|b---------------|c---------------"), "EDIT + OCT-: one undo, as it was");
    return fails;
}
