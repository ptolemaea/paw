/* SPDX-License-Identifier: GPL-3.0-only */
/* a take played by hand over a loop that plays on other tracks: the map holds what was played, where it was played, and no note
 * that nobody played (a held note's tail cut off from it, or carried round the loop's end); the other tracks as they were.
 *   rec_loop_test [takes [from]]   (tests/run_timeline.sh) */
#include "timeline_ui.h"
static void bar(uint32_t t, uint32_t b, const char *pat, int drum)
{   /* synth: "C4---.E4-..." 16 cells of note / - tie / . rest ; drum: lanes given by letters per step, space separated */
    uint32_t i = 0, base; track_t *tr = &trk[t];
    song.sel = (uint8_t)t; tl_cur = (uint16_t)b; tl_service(); base = (b & 3u) * 16u;
    while (*pat && i < 16) {
        if (drum) { memset(&tr->dstep[base + i], 0, 10); while (*pat && *pat != ' ') { if (*pat != '.') dstep_set(&tr->dstep[base + i], *pat >= 'a' ? *pat - 'a' : *pat - 'A', *pat >= 'a' ? LV_NORM : LV_GHOST, 0); pat++; } if (*pat) pat++; }
        else { step_t *s = &tr->step[base + i]; memset(s, 0, 10); if (*pat == '.') s->time = ST_REST; else if (*pat == '-') s->time = ST_TIE; else { s->time = ST_NOTE; s->n = 1; s->note[0] = (uint8_t)(36 + (*pat >= 'a' ? *pat - 'a' + 12 : *pat - 'A')); s->vel = 100; } pat++; }
        i++;
    }
    tl_service();
}
static uint8_t E1[TL_BARS*20][128], G1[TL_BARS*20][128], Gc[TL_BARS*20][128];
static void got(uint32_t t){ uint32_t b,i,k; static track_t x; memset(G1,0,sizeof G1); memset(Gc,0,sizeof Gc);
 for(b=0;b<TL_BARS;b++){ if(!(tl.c[t][b]&TLC_H)) continue; memset(&x,0,sizeof x); for(i=0;i<NLOCK;i++)x.lock[i].step=LOCK_FREE; if(is_drum(&trk[t])) continue; x.eng_req=trk[t].eng_req; x.engine=trk[t].engine;
  tl_decode(&x,0,tl.c[t][b]&TLC_H); for(i=0;i<tl_spb;i++) if(x.step[i].time==ST_NOTE) for(k=0;k<x.step[i].n;k++) if(x.step[i].flags&SF_CONT(k)) Gc[b*tl_spb+i][x.step[i].note[k]]=1; else G1[b*tl_spb+i][x.step[i].note[k]]=1; } }
static uint32_t orphans(uint32_t t,uint32_t a,uint32_t e,int v){ uint32_t b,i,k,j,n=0,bad=0; uint8_t on[4]; static track_t x; for(b=a;b<e;b++){ memset(&x,0,sizeof x); for(i=0;i<NLOCK;i++)x.lock[i].step=LOCK_FREE; tl_decode(&x,0,tl.c[t][b]&TLC_H); for(i=0;i<tl_spb;i++){ step_t*s=&x.step[i]; if(s->time==ST_TIE){ if(!n){bad++; if(v)printf("  ORPHAN TIE %u.%u\n",b+1,i);} } else if(s->time!=ST_NOTE||!s->n) n=0; else { for(k=0;k<s->n;k++) if(s->flags&SF_CONT(k)){ for(j=0;j<n&&on[j]!=s->note[k];j++); if(j==n){bad++; if(v)printf("  STRAY HELD NOTE %u at %u.%u\n",s->note[k],b+1,i);} } n=s->n; memcpy(on,s->note,4);} } } return bad; }
static void dump(uint32_t t,uint32_t a,uint32_t e){ uint32_t b,i,k; static track_t x; for(b=a;b<e;b++){ memset(&x,0,sizeof x); for(i=0;i<NLOCK;i++)x.lock[i].step=LOCK_FREE; tl_decode(&x,0,tl.c[t][b]&TLC_H); printf("  bar %u:",b+1); for(i=0;i<tl_spb;i++){ if(x.step[i].time==ST_TIE) printf(" -"); else if(x.step[i].time!=ST_NOTE||!x.step[i].n) printf(" ."); else { printf(" "); for(k=0;k<x.step[i].n;k++) printf("%s%u%s",k?"+":"",x.step[i].note[k],x.step[i].flags&SF_CONT(k)?"c":""); } } printf("%s\n",tl.c[t][b]&TLC_IN?"":"  (no clip)"); } }
static uint32_t rs=1; static uint32_t R(uint32_t n){ rs=rs*1103515245u+12345u; return (rs>>16)%n; }
static int CAP=2; static int verbose; static uint32_t tot_o,tot_e,tot_m,tot_t,tot_n;
int main(int c,char**v){ uint32_t run, bad=0; if(getenv("CAP"))CAP=atoi(getenv("CAP")); uint32_t runs=c>1?atoi(v[1]):150; verbose=c>2;
 for(run=c>2?atoi(v[2]):0;run<runs;run++){ uint32_t t,b,i,lp=1+R(8),la=R(3)*4+R(2),rt=R(3),src=(rt+1)%3,passes=1+R(3),mode=R(3),f,k,miss=0,extra=0,near=0,oth=0; static uint16_t before[NTRK][TL_BARS]; uint32_t held[27]={0}; 
  rs=run*7919+3; lp=1+R(8);la=R(3)*4+R(2);rt=R(3);src=(rt+1)%3;passes=1+R(3);mode=R(3);
  memset(flash,0xFF,sizeof flash); power_on(); frames(3); memset(E1,0,sizeof E1);
  for(b=la;b<la+lp;b++) { bar(src,b,"A...D...F...H...",0); }
  tl_reload(); song.g[G_BPM]=90+R(80); trk[rt].p[P_VOICE]=V_POLY; song.sel=src; frames(3); { int32_t want=run%8, now; while((now=(int32_t)tl_sig(tl.add))!=want) tl_sig_turn(want>now?1:-1); } frames(3); tl_loop_set(la,lp,1); tl_cur=la; frames(3);
  memcpy(before,tl.c,sizeof before);
  tap(B_PLAY); frames(10+R(60)); while(song.sel!=rt) { track_select(rt); frames(2);} tap(B_REC); frames(2);
  { uint32_t nf=(uint32_t)(passes*lp*(tl_spb/4.0)*60.0/song.g[G_BPM]*44100/704); 
   for(f=0;f<nf;f++){ for(k=0;k<27;k++) if(held[k]&&!--held[k]) { fm1_in.notes&=~(1u<<k); if(verbose) { uint32_t in,sl,ab=trk_grid(&trk[rt],&in,&sl); printf("  up   %d at bar %u step %.2f\n",kb_map(&trk[rt],k),tl_bar+1,(ab%16)+(double)in/sl);} }
     if(R(mode==0?16:7)==0){ uint32_t w=key_of_white(R(16)); if(!held[w]&&(mode==2?__builtin_popcount(fm1_in.notes)<(CAP):!fm1_in.notes)){ uint32_t into,slen,abs=trk_grid(&trk[rt],&into,&slen); held[w]=2+R(mode?14+(run%3)*20:5); fm1_in.notes|=1u<<w;
        { uint32_t lat=REC_LAT*song.g[G_BPM];  double fr=(double)into/slen; uint32_t st=tl_bar*tl_spb+(abs%tl_spb); if(abs/tl_spb!=(uint32_t)tl_q) st=tl_next(tl_bar)*tl_spb+(abs%tl_spb); int32_t q=(int32_t)st+(fr-(double)lat/slen>0.5); if(q>=(int32_t)(la+lp)*tl_spb) q=la*tl_spb; int n=kb_map(&trk[rt],w); if(verbose) printf("  play %d at bar %u step %.2f -> %d.%d\n",n,tl_bar+1,(abs%tl_spb)+fr,q/tl_spb+1,q%tl_spb); E1[q][n]=1; tot_n++; }
     }}
     frame(); }
   fm1_in.notes=0; frames(3); }
  tap(B_REC); frames(6); tap(B_PLAY); frames(10); got(rt);
  for(t=0;t<NTRK;t++) if(t!=rt) for(b=0;b<TL_BARS;b++) if((before[t][b]&TLC_H)!=(tl.c[t][b]&TLC_H)) oth++;
  for(b=0;b<TL_BARS*tl_spb;b++) for(i=0;i<128;i++){ if(G1[b][i]&&!E1[b][i]){ if((b&&E1[b-1][i])||E1[b+1][i]) near++; else {extra++; if(verbose)printf("  EXTRA %u at %u.%u\n",i,b/tl_spb+1,b%tl_spb);} } if(E1[b][i]&&!G1[b][i]&&!(b&&G1[b-1][i])&&!G1[b+1][i]) {miss++; if(verbose)printf("  MISSING %u at %u.%u cont %d\n",i,b/tl_spb+1,b%tl_spb,Gc[b][i]);} }
  { if(verbose) dump(rt,la,la+lp); uint32_t o=orphans(rt,la,la+lp,verbose); tot_o+=o; tot_e+=extra; tot_t+=oth; if(mode==0&&passes==1) tot_m+=miss; bad+=o!=0; if(o&&!verbose) printf("stray %u: ",o); else if(!verbose) continue; } printf("run %u loop %u+%u in %u/%u track %u passes %u mode %u bpm %d: extra %u missing %u near %u other tracks changed %u\n",run,la+1,lp,TL_SIGS[tl_sig(tl.add)][0],TL_SIGS[tl_sig(tl.add)][1],rt+1,passes,mode,song.g[G_BPM],extra,miss,near,oth);
 }
 printf("rec over a loop: %s, %u takes, %u notes; stray held notes %u, notes never played %u, played alone but not there %u, other tracks changed %u\n", tot_o|tot_e|tot_m|tot_t ? "FAILED" : "all ok",runs,tot_n,tot_o,tot_e,tot_m,tot_t); return (tot_o|tot_e|tot_m|tot_t)!=0; }
