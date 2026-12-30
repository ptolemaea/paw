/* ---- PAW (firmware protocol v13 on: editor_tl.c): the codec of a bar, songs, MIDI, themes. No page in here: the
   tests run it in Node (web/timeline/test_core.mjs) */
const TLP = { TL: 78, THEMES: 79, BARS: 200, SPB: 16, META: 2560, XOFF: 2560 + 32768, XMETA: 2304,
  MARKS: ["", "INTRO", "VERSE", "PRE", "CHORUS", "BRIDGE", "BREAK", "BUILD", "DROP", "SOLO", "OUTRO"],
  SIGS: [[2, 4], [3, 4], [4, 4], [5, 4], [5, 8], [6, 8], [7, 8], [9, 8]] };   /* the time signatures (timeline.c TL_SIGS); a song's: bits 4 .. 6 of `add`, 0 is 4/4 */
const tlSigOf = (add) => (((add >> 4) & 7) + 2) & 7;
const tlSteps = (k) => TLP.SIGS[k][0] * 16 / TLP.SIGS[k][1];
const u21 = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127];
const u35 = (v) => [0, 1, 2, 3, 4].map((k) => Math.floor(v / 2 ** (7 * k)) & 127);
const r21 = (a, i) => a[i] | (a[i + 1] << 7) | (a[i + 2] << 14);
/* a bar as the FM-1 packs it (timeline.c tl_encode) <-> {steps: S x {b: 10 bytes, micro, fill}, locks: [{step, param, val}]}; S: the 1/16 steps
   of a bar of the song's time signature (page.js sets it; steps past it, of a bar made in a longer one, are not shown) */
const TLB = {
  S: 16,
  REST: 2, TIE: 1, NOTE: 0, ACC: 1, SLIDE: 2, CONT: 8, LEG: 128,
  empty: (drum) => ({ steps: Array.from({ length: TLB.S }, () => ({ b: drum ? new Array(10).fill(0) : [0, 0, 0, 0, 0, 2, 0, 0, 0, 0], micro: 0, fill: 0 })), locks: [] }),
  decode(d, drum) {
    const o = TLB.empty(drum);
    if (!d || !d.length) return o;
    const x5 = d[4] >> 7;
    let i = 5 + x5;
    for (let s = 0; s < 20; s++) {
      const c = ((s < 16 ? d[s >> 2] : x5 ? d[5] : 0) >> (2 * (s & 3))) & 3, st = o.steps[s] || { b: [] };
      if (c === 1) st.b[5] = TLB.TIE;
      if (c !== 2) continue;
      const m = d[i] | (d[i + 1] << 8);
      i += 2;
      for (let k = 0; k < 10; k++) st.b[k] = (m >> k) & 1 ? d[i++] : 0;
      if ((m >> 10) & 1) st.micro = (d[i++] << 24) >> 24;
      if ((m >> 11) & 1) st.fill = d[i++];
    }
    for (let n = d[4] & 127; n > 0; n--, i += 4) if (d[i] < TLB.S) o.locks.push({ step: d[i], param: d[i + 1], val: ((d[i + 2] | (d[i + 3] << 8)) << 16) >> 16 });
    return o;
  },
  encode(o, drum) {
    const out = [0, 0, 0, 0, 0], cd = [0, 0, 0, 0, 0];
    o.steps.forEach((st, s) => {
      let m = 0;
      st.b.forEach((x, k) => { if (x) m |= 1 << k; });
      if (st.micro) m |= 1 << 10;
      if (st.fill) m |= 1 << 11;
      if (drum ? !m : m === 32 && st.b[5] === TLB.REST) return;
      if (!drum && m === 32 && st.b[5] === TLB.TIE) { cd[s >> 2] |= 1 << (2 * (s & 3)); return; }
      cd[s >> 2] |= 2 << (2 * (s & 3));
      out.push(m & 255, m >> 8, ...st.b.filter((x) => x));
      if (st.micro) out.push(st.micro & 255);
      if (st.fill) out.push(st.fill);
    });
    const lk = o.locks.slice(0, 16).sort((a, b) => a.step - b.step);
    lk.forEach((l) => out.push(l.step, l.param, l.val & 255, (l.val >> 8) & 255));
    for (let k = 0; k < 4; k++) out[k] = cd[k];
    out[4] = lk.length;
    if (cd[4]) { out[4] |= 128; out.splice(5, 0, cd[4]); }
    return cd.some((x) => x) || lk.length ? out : [];
  },
  /* the notes over several bars: [{at, len, note, lvl, rat, vel, acc, slide, leg}] (steps from the first bar's start) */
  notes(bars) {
    const out = [];
    let on = [];
    bars.forEach((o, b) => o.steps.forEach((st, s) => {
      const at = b * TLB.S + s, B = st.b;
      if (B[5] === TLB.TIE) { on.forEach((n) => { n.len = at - n.at + 1; }); return; }
      if (B[5] !== TLB.NOTE || !B[4]) { on = []; return; }
      const next = [];
      for (let k = 0; k < Math.min(4, B[4]); k++) {
        const held = (B[6] >> (3 + k)) & 1 ? on.find((n) => n.note === B[k] && !next.includes(n)) : null;
        if (held) { held.len = at - held.at + 1; next.push(held); continue; }
        if ((B[6] >> (3 + k)) & 1) continue;           /* (the tail of a note from before the clip: not heard) */
        const n = { at, len: 1, note: B[k], lvl: (B[8] >> (2 * k)) & 3, rat: (B[9] >> (2 * k)) & 3, vel: B[7], acc: B[6] & 1, slide: (B[6] >> 1) & 1, leg: B[6] >> 7 };
        out.push(n);
        next.push(n);
      }
      on = next;
    }));
    return out;
  },
  /* and back: the steps of `bars` rewritten from the notes (their nudges, conditions and locks stay); mono: one at a time */
  write(bars, notes, mono) {
    const N = bars.length * TLB.S, starts = Array.from({ length: N }, () => []);
    const all = notes.filter((n) => n.at >= 0 && n.at < N);
    (mono ? all.reverse() : all.sort((a, b) => a.at - b.at || a.note - b.note)).forEach((n) => starts[n.at].push(n));   /* (mono: the one drawn last) */
    let on = [];
    for (let i = 0; i < N; i++) {
      const st = bars[Math.floor(i / TLB.S)].steps[i % TLB.S], was = on;
      const go = starts[i].slice(0, mono ? 1 : 4);
      on = mono && go.length ? [] : was.filter((n) => n.at + n.len > i && !go.some((g) => g.note === n.note)).slice(0, 4 - go.length);
      if (!go.length && !on.length) st.b = [0, 0, 0, 0, 0, TLB.REST, 0, 0, 0, 0];
      else if (!go.length && on.length === was.length) st.b = [0, 0, 0, 0, 0, TLB.TIE, 0, 0, 0, 0];
      else {
        const all = [...on, ...go], b = [0, 0, 0, 0, all.length, TLB.NOTE, 0, 0, 0, 0];
        all.forEach((n, k) => {
          b[k] = n.note & 127;
          if (k < on.length) { b[6] |= TLB.CONT << k; return; }
          b[8] |= (n.lvl & 3) << (2 * k);
          b[9] |= (n.rat & 3) << (2 * k);
          b[7] = Math.max(b[7], n.vel || 0);
          if (n.acc) b[6] |= TLB.ACC;
          if (n.slide) b[6] |= TLB.SLIDE;
          if (n.leg) b[6] |= TLB.LEG;
        });
        st.b = b;
      }
      on = [...on, ...go];
    }
    return bars;
  },
  drum: {
    has: (st, l) => (st.b[l >> 3] >> (l & 7)) & 1,
    lvl: (st, l) => (st.b[2 + (l >> 2)] >> (2 * (l & 3))) & 3,
    rat: (st, l) => (st.b[6 + (l >> 2)] >> (2 * (l & 3))) & 3,
    set(st, l, on, lvl = 0, rat = 0) {
      const p = 2 * (l & 3), a = 2 + (l >> 2), r = 6 + (l >> 2);
      st.b[l >> 3] = on ? st.b[l >> 3] | (1 << (l & 7)) : st.b[l >> 3] & ~(1 << (l & 7));
      st.b[a] = (st.b[a] & ~(3 << p)) | ((on ? lvl : 0) << p);
      st.b[r] = (st.b[r] & ~(3 << p)) | ((on ? rat : 0) << p);
    },
  },
};
/* the colours of tracks 5 to 8: the FM-1's own, or a theme's four, each halfway to the next (gfx.c palette_set) */
const TLADD = ["#a064ff", "#28ccd8", "#e864c4", "#aad632"];
const tlMore = (trk) => trk.map((c, k) => c.map((x, j) => (x + trk[(k + 1) & 3][j]) >> 1));
/* the song's cells -> clips: [{t, a, n}] */
function tlClips(cells) {
  const out = [];
  cells.forEach((c, t) => {
    let cl = null;
    c.forEach((x, b) => {
      if (!x.in) { cl = null; return; }
      if (!cl || x.st) out.push(cl = { t, a: b, n: 0 });
      cl.n++;
    });
  });
  return out;
}
/* the whole song as a standard MIDI file (type 1): the tempo and the sections, then a track each */
function tlMidi(song) {
  const TPQ = 96, SP = TPQ / 4, bytes = (s) => [...s].map((c) => c.charCodeAt(0));
  const vl = (v) => { const o = [v & 127]; while ((v >>= 7)) o.unshift((v & 127) | 128); return o; };
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
  const chunk = (ev) => {
    ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let at = 0;
    const d = [];
    ev.forEach(([tk, , ...m]) => { d.push(...vl(tk - at), ...m); at = tk; });
    d.push(0, 0xFF, 0x2F, 0);
    return [...bytes("MTrk"), ...u32(d.length), ...d];
  };
  const sig = song.sig || [4, 4], us = Math.round(60000000 / song.bpm), head = [[0, 0, 0xFF, 0x51, 3, (us >> 16) & 255, (us >> 8) & 255, us & 255], [0, 0, 0xFF, 0x58, 4, sig[0], sig[1] === 8 ? 3 : 2, 96 / sig[1], 8]];
  song.marks.forEach((m) => { const s = bytes(TLP.MARKS[m.name]); head.push([m.bar * TLB.S * SP, 0, 0xFF, 6, s.length, ...s]); });
  const LV = [96, 40, 68, 122], tracks = [chunk(head)];
  const HIT = song.drumNotes || [36, 35, 38, 39, 42, 46, 44, 37, 40, 43, 48, 49, 51, 70, 63, 56];
  song.tracks.forEach((tr, t) => {
    if (tr.off) return;                          /* (a track the song does not have) */
    const ev = [], nm = bytes(tr.name || "TRACK " + (t + 1)), ch = t === 3 ? 9 : t;                   /* (tracks 1, 2, 3, drums, 5 .. 8: channels 1, 2, 3, 10, 5 .. 8) */
    ev.push([0, 0, 0xFF, 3, nm.length, ...nm]);
    const put = (at, len, note, vel, rat, mi) => {
      const n = rat + 1, u = (SP * (rat ? 1 : len)) / n;
      for (let k = 0; k < n; k++) {
        const s = Math.max(0, Math.round(at * SP + (mi / 64) * SP + k * u));
        ev.push([s, 2, 0x90 | ch, note, vel], [s + Math.max(1, Math.round(rat ? u * 0.8 : u - 1)), 1, 0x80 | ch, note, 0]);
      }
    };
    if (t === 3) tr.bars.forEach((o, b) => o && o.steps.forEach((st, s) => { for (let l = 0; l < 16; l++) if (TLB.drum.has(st, l)) put(b * TLB.S + s, 1, HIT[l], [100, 45, 72, 124][TLB.drum.lvl(st, l)], TLB.drum.rat(st, l), st.micro); }));
    else {
      const full = tr.bars.map((o) => o || TLB.empty(false));
      TLB.notes(full).forEach((n) => put(n.at, n.len, n.note, n.acc ? 127 : Math.max(1, Math.min(127, n.lvl ? Math.round((n.vel || 96) * LV[n.lvl] / 96) : n.vel || 96)), n.rat, full[Math.floor(n.at / TLB.S)].steps[n.at % TLB.S].micro));
    }
    tracks.push(chunk(ev));
  });
  return Uint8Array.from([...bytes("MThd"), 0, 0, 0, 6, 0, 1, 0, tracks.length, 0, TPQ, ...tracks.flat()]);
}
/* ---- a theme (themes.c theme2_t): THEME's, then the timeline's: play head, record, cursor, grid, clips, lines, notes */
const TH2 = {
  SIZE: 56, PREFIX: "SLOOP-THEME-2:",
  CLIPS: ["solid", "tint", "outline"], LINES: ["none", "every 4 bars", "every bar"],
  /* the timeline's colours when a theme says nothing of them (gfx.c palette_set) */
  full(t) {
    const bg = t.bg || [0, 0, 0], hi = THEME.hiOf(t), gray = THEME.light(bg) ? bg.map((x) => Math.round(x * 0.88)) : bg.map((x) => Math.round(x + (255 - x) * 0.11));
    return { ...t, bg, hi, play: t.play || hi, rec: t.rec || [255, 44, 52], cur: t.cur || hi, grid: t.grid || gray, clip: t.clip || 0, lines: t.lines ?? 2, notes: t.notes ?? 1 };
  },
  copy: (t) => JSON.parse(JSON.stringify(t)),
  encode(t0) {
    const t = TH2.full(t0), d = new Uint8Array(TH2.SIZE), w = new DataView(d.buffer);
    d.set(THEME.encode(t));
    [t.play, t.rec, t.cur, t.grid].forEach((c, k) => w.setUint16(40 + 2 * k, THEME.to565(c), true));
    d[48] = t.clip; d[49] = t.lines; d[50] = t.notes ? 1 : 0;
    w.setUint32(52, crc32(d.subarray(0, 52)), true);
    return d;
  },
  decode(d) {
    if (!d || d.length !== TH2.SIZE) return null;
    const w = new DataView(d.buffer, d.byteOffset, d.length), t = THEME.decode(d.slice(0, 40));
    if (!t || w.getUint32(52, true) !== crc32(d.subarray(0, 52)) || d[48] > 2 || d[49] > 3 || d[50] > 1) return null;
    const c = [0, 1, 2, 3].map((k) => THEME.from565(w.getUint16(40 + 2 * k, true)));
    return { ...t, play: c[0], rec: c[1], cur: c[2], grid: c[3], clip: d[48], lines: Math.min(2, d[49]), notes: d[50] };
  },
  code: (t) => TH2.PREFIX + b64enc(TH2.encode(t)),
  /* a theme line of either kind (SLOOP 2.7's has no timeline) */
  fromCode(s) {
    const m = /SLOOP-THEME-2:([A-Za-z0-9+/=]+)/.exec(String(s || ""));
    if (m) { try { return TH2.decode(b64dec(m[1])); } catch (e) { return null; } }
    const v1 = THEME.fromCode(s);
    return v1 && TH2.full(v1);
  },
  /* ---- colour: hue 0..360, the rest 0..1 */
  hsl([r, g, b]) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!d) return [0, 0, l];
    const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
  },
  rgb([h, s, l]) {
    const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
    return [f(0), f(8), f(4)];
  },
  lum(c) { const [r, g, b] = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; },
  contrast(a, b) { const x = TH2.lum(a), y = TH2.lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); },
  mix: (a, b, f) => a.map((x, k) => Math.round(x + (b[k] - x) * f)),
  /* c moved toward black or white, whichever is away from bg, until it reads at `want` : 1 */
  reach(c, bg, want) {
    const to = TH2.lum(bg) > 0.18 ? [0, 0, 0] : [255, 255, 255];
    for (let f = 0; f <= 1.0001; f += 0.04) { const y = TH2.mix(c, to, f); if (TH2.contrast(y, bg) >= want) return y; }
    return to;
  },
  /* the screen's five steps from the text's colour, faint to strong, over bg */
  ramp: (text, bg) => [0.16, 0.34, 0.56, 0.8, 1].map((f) => TH2.mix(bg, text, f)),
  /* what cannot be read: [{key, now, want}] */
  issues(t0) {
    const t = TH2.full(t0), o = [], ck = (key, c, want) => { const now = TH2.contrast(THEME.shown(c), THEME.shown(t.bg)); if (now < want) o.push({ key, now, want }); };
    ck("text", t.c[4], 7); ck("labels", t.c[2], 3); ck("accent", t.hi, 4.5); ck("play", t.play, 3); ck("rec", t.rec, 3); ck("cur", t.cur, 3);
    t.trk.forEach((c, k) => ck("trk" + k, c, 3));
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
      const d = Math.hypot(...t.trk[i].map((x, k) => (x - t.trk[j][k]) * [0.55, 0.77, 0.33][k]));
      if (d < 34) o.push({ key: "near", i, j, now: d, want: 34 });
    }
    return o;
  },
  fix(t0) {
    const t = TH2.copy(TH2.full(t0)), bg = t.bg;
    t.c[4] = TH2.reach(t.c[4], bg, 7.2);
    t.c[2] = TH2.reach(t.c[2], bg, 3.2);
    if (TH2.contrast(t.c[3], bg) < TH2.contrast(t.c[2], bg)) t.c[3] = TH2.mix(t.c[2], t.c[4], 0.5);
    t.hi = TH2.reach(t.hi, bg, 4.6);
    ["play", "rec", "cur"].forEach((k) => { t[k] = TH2.reach(t[k], bg, 3.2); });
    t.trk = t.trk.map((c) => TH2.reach(c, bg, 3.2));
    for (let g = 0; g < 40; g++) {               /* two tracks that look the same: the second one's hue goes on */
      const n = TH2.issues(t).find((x) => x.key === "near");
      if (!n) break;
      const h = TH2.hsl(t.trk[n.j]);
      t.trk[n.j] = TH2.reach(TH2.rgb([(h[0] + 23) % 360, Math.max(0.55, h[1]), Math.min(0.62, Math.max(0.4, h[2]))]), bg, 3.2);
    }
    return THEME.fix(t);
  },
  /* a whole theme from one colour. mode: dark / light; spread: the tracks' hues apart (degrees) */
  from(rgb, mode = "dark", spread = 90) {
    const [h, s0] = TH2.hsl(rgb), s = Math.max(0.12, s0), light = mode === "light";
    const bg = TH2.rgb([h, Math.min(0.5, s * 0.55), light ? 0.96 : 0.055]), text = TH2.rgb([h, Math.min(0.35, s * 0.4), light ? 0.1 : 0.93]);
    const trk = [0, 1, 2, 3].map((k) => TH2.rgb([(h + spread * k + 360) % 360, Math.min(0.95, Math.max(0.6, s)), light ? 0.45 : 0.6]));
    return TH2.fix({ name: "MY THEME", bg, c: TH2.ramp(text, bg), trk, hi: text, play: TH2.rgb([(h + 180) % 360, 0.85, light ? 0.42 : 0.66]), rec: light ? [212, 32, 40] : [255, 64, 72], cur: text,
      grid: TH2.mix(bg, text, light ? 0.12 : 0.13), clip: 0, lines: 2, notes: 1 });
  },
  /* the main colours of a picture (RGBA bytes): [[r, g, b], share], the biggest first */
  colours(px, k = 8) {
    const box = new Map();
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const q = (px[i] >> 4) << 8 | (px[i + 1] >> 4) << 4 | px[i + 2] >> 4, e = box.get(q) || [0, 0, 0, 0];
      e[0] += px[i]; e[1] += px[i + 1]; e[2] += px[i + 2]; e[3]++;
      box.set(q, e);
    }
    const all = [...box.values()].map((e) => [[e[0] / e[3], e[1] / e[3], e[2] / e[3]], e[3]]).sort((a, b) => b[1] - a[1]);
    const total = all.reduce((s, e) => s + e[1], 0) || 1, out = [];
    for (const [c, n] of all) {
      const near = out.find((o) => Math.hypot(...o[0].map((x, j) => x - c[j])) < 46);
      if (near) near[1] += n / total; else if (out.length < 24) out.push([c.map(Math.round), n / total]);
    }
    return out.sort((a, b) => b[1] - a[1]).slice(0, k);
  },
  fromPicture(px) {
    const cs = TH2.colours(px, 12);
    if (!cs.length) return null;
    const byL = cs.map((x) => x[0]).sort((a, b) => TH2.lum(a) - TH2.lum(b)), avg = cs.reduce((s, [c, n]) => s + TH2.lum(c) * n, 0);
    const light = avg > 0.4, bg0 = light ? byL[byL.length - 1] : byL[0], hb = TH2.hsl(bg0);
    const bg = TH2.rgb([hb[0], hb[1] * 0.7, light ? Math.max(0.92, hb[2]) : Math.min(0.09, hb[2])]);
    const text = TH2.rgb([hb[0], Math.min(0.3, hb[1]), light ? 0.09 : 0.94]);
    const vivid = cs.map(([c, n]) => ({ c, v: TH2.hsl(c)[1] * (1 - Math.abs(TH2.hsl(c)[2] - 0.5)) * (0.3 + Math.min(0.2, n)) })).sort((a, b) => b.v - a.v).map((x) => x.c);
    const trk = [];
    for (const c of vivid) if (trk.length < 4 && !trk.some((x) => Math.hypot(...x.map((y, k) => y - c[k])) < 70)) trk.push(c);
    while (trk.length < 4) { const h = TH2.hsl(trk[trk.length - 1] || [200, 90, 60]); trk.push(TH2.rgb([(h[0] + 70) % 360, Math.max(0.55, h[1]), 0.55])); }
    return TH2.fix({ name: "PICTURE", bg, c: TH2.ramp(text, bg), trk, hi: text, play: trk[0], rec: [235, 52, 60], cur: text, grid: TH2.mix(bg, text, 0.13), clip: 0, lines: 2, notes: 1 });
  },
  flip(t0) {
    const t = TH2.full(t0), h = TH2.hsl(t.bg), light = TH2.lum(t.bg) > 0.18, ht = TH2.hsl(t.c[4]);
    const bg = TH2.rgb([h[0], h[1], light ? 0.06 : 0.955]), text = TH2.rgb([ht[0], ht[1] * 0.5, light ? 0.93 : 0.1]);
    return TH2.fix({ ...t, bg, c: TH2.ramp(text, bg), hi: text, cur: text, play: TH2.contrast(t.play, bg) < 3 ? text : t.play, grid: TH2.mix(bg, text, 0.13) });
  },
  /* every colour turned (hue), more or less vivid, the background deeper or lighter */
  tune(t0, { hue = 0, sat = 0, depth = 0 }) {
    const t = TH2.copy(TH2.full(t0)), f = (c, bgd) => { const [h, s, l] = TH2.hsl(c); return TH2.rgb([(h + hue + 360) % 360, Math.max(0, Math.min(1, s * (1 + sat))), Math.max(0, Math.min(1, bgd ? l + depth * 0.18 : l))]); };
    t.bg = f(t.bg, true); t.c = t.c.map((c) => f(c)); t.trk = t.trk.map((c) => f(c)); ["hi", "play", "rec", "cur", "grid"].forEach((k) => { t[k] = f(t[k]); });
    return t;
  },
  /* as someone with a colour vision deficiency sees it (Machado et al. 2009, full severity) */
  CVD: { protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
    deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
    tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039] },
  see(c, kind) {
    const m = TH2.CVD[kind];
    if (!m) return c;
    const L = c.map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return [0, 1, 2].map((r) => { const y = Math.max(0, Math.min(1, m[3 * r] * L[0] + m[3 * r + 1] * L[1] + m[3 * r + 2] * L[2])); return Math.round(255 * (y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055)); });
  },
};
/* ready-made themes: [name, group, bg, text, [4 tracks], extra] */
const TH2_GALLERY = [
  ["PAW", "dark", "#000000", "#ffdeec", ["#ff2484", "#ffa3cb", "#c4488c", "#c85cff"], { hi: "#ff2484", play: "#ffffff", cur: "#ffffff", grid: "#1a1a1e", mono: 1 }],
  ["SLOOP", "dark", "#000000", "#e2e2e2", ["#287cff", "#1ecc70", "#ffc618", "#ff621a"], { hi: "#ffffff", grid: "#1a1a1e" }],
  ["MIDNIGHT", "dark", "#0a0e1a", "#d6def5", ["#6ea8fe", "#63e6be", "#ffd43b", "#ff8787"], { play: "#ffffff" }],
  ["EMBER", "dark", "#140a07", "#ffe3d3", ["#ff6b35", "#ffb627", "#e8505b", "#c77dff"], { play: "#ffd166" }],
  ["FOREST", "dark", "#08120c", "#dcefe0", ["#74c69d", "#d8b04c", "#4fa3a5", "#e07a5f"], { clip: 1 }],
  ["DEEP SEA", "dark", "#03121c", "#cfeefb", ["#1fb6d9", "#4be3c1", "#8aa9ff", "#ffb55a"], { play: "#ffffff" }],
  ["PLUM", "dark", "#150a1a", "#f3e1fa", ["#c77dff", "#ff7ab6", "#7aa2ff", "#ffc857"], {}],
  ["GRAPHITE", "dark", "#1c1d20", "#e8e8ea", ["#8ab4d8", "#9ccc9c", "#e0c37a", "#d98c7a"], { grid: "#33353a", clip: 1 }],
  ["COFFEE", "dark", "#17110d", "#f0e2d2", ["#d9a066", "#8fb174", "#c96f4a", "#e6cf8b"], {}],
  ["STUDIO", "light", "#d9d9d6", "#1b1b1d", ["#2f6fc4", "#2e8b57", "#b7791f", "#c0392b"], { grid: "#c3c3bf", play: "#111111" }],
  ["PAPER", "light", "#ffffff", "#141414", ["#e65a3c", "#2e9e77", "#c98a12", "#4a63d6"], { play: "#d92b2b", grid: "#e6e6ea", clip: 1 }],
  ["LINEN", "light", "#f3ede2", "#2b241b", ["#a8553a", "#5c7f4f", "#b58a2a", "#3f6f8f"], { clip: 1 }],
  ["MINT", "light", "#e6f5ee", "#12312a", ["#0f8f72", "#d1603d", "#4767c9", "#a8790c"], { clip: 1 }],
  ["BLUSH", "light", "#fdeef0", "#3a1820", ["#d6456b", "#7a5ccf", "#c97a16", "#23857f"], { clip: 1 }],
  ["HOT PINK", "light", "#ffffff", "#2a0a19", ["#ff2484", "#7d1247", "#c85c93", "#a81fb0"], { hi: "#d9106a", play: "#2a0a19", grid: "#fbdce9", mono: 1 }],
  ["SKY", "light", "#e8f2fb", "#10263c", ["#1f74c9", "#c2542d", "#2f8f5b", "#8a55c8"], { clip: 1 }],
  ["NEON", "color", "#06010f", "#f4eaff", ["#ff2bd6", "#00f0ff", "#f9f002", "#7bff3a"], { play: "#ffffff", clip: 2, grid: "#26103f" }],
  ["PHOSPHOR", "color", "#000a03", "#9dffb0", ["#33ff66", "#16c94c", "#a8ffbe", "#6be38a"], { mono: 1, grid: "#06300f" }],
  ["AMBER", "color", "#0c0500", "#ffc266", ["#ff9d1f", "#b86000", "#ffe0a8", "#ffc93c"], { mono: 1, grid: "#331a00" }],
  ["BLUEPRNT", "color", "#0b3a75", "#eaf3ff", ["#ffffff", "#9fd0ff", "#ffe08a", "#ffb0a0"], { clip: 2, grid: "#1f5396" }],
  ["CANDY", "color", "#2a1040", "#ffe9fb", ["#ff8fd2", "#8fe3ff", "#ffe27a", "#a6f58f"], {}],
  ["SUNSET", "color", "#1f0d2b", "#ffe6d9", ["#ff5e7e", "#ff9a56", "#ffd166", "#9d6bff"], { play: "#ffffff" }],
  ["ACID", "color", "#101400", "#f3ffce", ["#c6ff00", "#ffea00", "#00e5a0", "#ff6d00"], { play: "#ffffff" }],
  ["CLEAR", "access", "#000000", "#ffffff", ["#56b4e9", "#f0e442", "#e69f00", "#ff7ac0"], { play: "#ffffff", grid: "#333333" }],
  ["CLEAR DAY", "access", "#ffffff", "#000000", ["#0072b2", "#a84300", "#006b4f", "#8a2f6c"], { play: "#000000", grid: "#d0d0d0", clip: 1 }],
  ["LOW LIGHT", "access", "#000000", "#cf9a68", ["#d0581a", "#7e6a4a", "#e0a04a", "#98404e"], { hi: "#e0a878", play: "#e0a878", rec: "#e03c2c", mono: 1, grid: "#1a100a" }],
].map(([name, group, bg0, text0, trk0, x]) => {
  const u = THEME.unhex, bg = u(bg0), text = u(text0), T = { name: name.slice(0, 8), bg, c: TH2.ramp(text, bg), trk: trk0.map(u), hi: u(x.hi || text0), play: u(x.play || x.hi || text0), rec: u(x.rec || (TH2.lum(bg) > 0.18 ? "#d42028" : "#ff2c34")),
    cur: u(x.cur || x.hi || text0), grid: x.grid ? u(x.grid) : TH2.mix(bg, text, 0.13), clip: x.clip || 0, lines: 2, notes: 1 };
  return { name, group, mono: !!x.mono, t: x.mono ? THEME.fix(T) : TH2.fix(T) };
});
/* ---- a break (firmware chop.c): a loop cut into 16 slices, and the USR slot that holds it: each slice a zone, then all of
 * them backwards in the second half of the data; the header's byte 7 its bars */
const BRK = {
  N: 16,
  guess(sec) {                                              /* a loop of whole bars: how many, how fast */
    for (const bars of [2, 1, 4]) { const bpm = bars * 240 / sec; if (bpm >= 85 && bpm <= 190) return { bars, bpm }; }
    let b = 4, bpm = 960 / sec;                             /* (longer: its first two bars, the whole a power of two) */
    while (bpm < 85) { b *= 2; bpm *= 2; }
    return bpm <= 190 ? { bars: 2, bpm } : { bars: 1, bpm: Math.min(300, 240 / sec) };
  },
  /* 16 cuts from at, over len samples; nov: each moved to the hit next to it (within a third of a slice) */
  cut(x, nov, at, len) {
    at = Math.max(0, Math.min(at, Math.max(0, x.length - 3200)));
    len = Math.max(3200, Math.min(len, x.length - at));
    const marks = [], w = len / 16;
    for (let j = 0; j < 16; j++) {
      let p = Math.round(at + j * w);
      if (j && nov) p = Math.max(Math.round(at + (j - 0.3) * w), Math.min(Math.round(at + (j + 0.3) * w), chopSnap(x, nov, p, Math.min(0.03, w * 0.3 / SMP.RATE))));
      marks.push(p);
    }
    return { marks, end: at + len };
  },
  /* n samples of x from a on, at `step` samples of x each, the ends faded, gain k */
  take(x, a, b, step, k) {
    const n = Math.max(8, Math.floor((b - a) / step)), s = new Int16Array(n), av = Math.max(1, Math.round(step)), fo = Math.min(88, n >> 2);
    for (let i = 0; i < n; i++) {
      const p = a + i * step, q = Math.floor(p), f = p - q; let v = 0;
      for (let j = 0; j < av; j++) v += (x[q + j] || 0) * (1 - f) + (x[q + j + 1] || 0) * f;
      s[i] = Math.max(-32768, Math.min(32767, Math.round(v / av * k * Math.min(1, (i + 1) / 16, (n - i) / fo))));
    }
    return s;
  },
  /* longer: how much longer it lasts than it was recorded (its pitch falls by as much) */
  slot(name, x, marks, end, bars, longer = 1) {
    const span = (i) => [marks[i], i < marks.length - 1 ? marks[i + 1] : end], total = (end - marks[0]) * longer;
    const rate = Math.min(SMP.RATE, Math.floor(SMP.RATE * (SMP.MAX_DATA - 64) / total)), step = SMP.RATE / rate / longer;
    let pk = 1e-6;
    for (let i = marks[0]; i < end; i++) pk = Math.max(pk, Math.abs(x[i] || 0));
    const pcm = marks.map((_, i) => BRK.take(x, ...span(i), step, 30000 / pk)), half = pcm.reduce((a, s) => a + ((s.length + 1) >> 1), 0);
    if (half * 2 > SMP.MAX_DATA) throw new Error("too long for a slot");
    const data = new Uint8Array(half * 2), hdr = new Uint8Array(SMP.HDR_LEN), v = new DataView(hdr.buffer);
    v.setUint32(0, 0x504D5346, true); v.setUint16(4, 1, true); hdr[6] = pcm.length; hdr[7] = bars;
    for (let i = 0; i < 8; i++) hdr[8 + i] = i < name.length ? name.charCodeAt(i) & 127 : 0;
    let o = 0;
    pcm.forEach((s, j) => {
      data.set(imaEncode(s).data, o); data.set(imaEncode(s.slice().reverse()).data, half + o);
      const b = 32 + j * 28;
      [o, s.length, 0, s.length - 1, Math.round(rate / 44100 * 65536)].forEach((q, i) => v.setUint32(b + 4 * i, q, true));
      v.setInt16(b + 20, (60 + j) * 16, true); hdr[b + 25] = hdr[b + 26] = 60 + j;
      o += (s.length + 1) >> 1;
    });
    v.setUint32(16, data.length, true); v.setUint32(20, crc32(data), true);
    return { hdr, data, rate, pcm };
  },
};
/*BRK-LIB*/
