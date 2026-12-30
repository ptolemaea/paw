/* ---- the Timeline page (firmware editor_tl.c) */
const tlOk = () => !!dev && !!dev.info && dev.info.proto >= 13;
const tlHas8 = () => tlOk() && dev.info.proto >= 15;      /* PAW 1.3: tracks added and taken out */
const TLPK = ["#e0116b", "#8a1650", "#bb4784", "#a31fab"].map(THEME.unhex);   /* the companion's own pinks (:root --t1 .. --t4), then tracks 5 to 8 */
const TLBASE = [...TLPK, ...tlMore(TLPK)].map(THEME.hex), TLC = [...TLBASE];
/* a track is known by its number less one: 0..2 synths, 3 the drums, 4..7 the added ones; TS.tr lists those there are, row by row */
const tlRow = (t) => TS.tr.indexOf(t);
const TS = { st: null, cells: null, marks: [], blocks: new Map(), epoch: -1, gen: -1, sel: null, z: 34, busy: false, timer: 0, drag: null, over: null, sess: 1, nsel: null, dirty: true, follow: true, bars: null, dev: null, copyA: null, mix: null, tr: [0, 1, 2, 3], mixAt: 0 };
const tlAsk = (args, o) => rq([TLP.TL, args], { timeout: 700, retries: 2, ...o });
const tlrq = tlAsk;
const thrq = (args, o) => rq([TLP.THEMES, args], { timeout: 700, retries: 2, ...o });
const v14 = (v) => v14enc(v);
function tlState(a) {
  const r = new Reader(a);
  r.b();
  const f = r.b(), o = { playing: f & 1, rec: (f >> 1) & 1, armed: (f >> 2) & 1, loop: (f >> 3) & 1, unsaved: (f >> 4) & 1, full: (f >> 5) & 1, cur: r.v(), bar: r.v(), s16: r.b(), end: r.v() };
  o.gen = r.b() | (r.b() << 7) | (r.b() << 14);
  Object.assign(o, { sel: r.b(), la: r.v(), ln: r.v(), undo: r.b(), redo: r.b(), mem: r.b(), zoom: r.b(), clip: r.v(), epoch: r.b() });
  o.add = r.i < a.length ? r.b() : 0;                     /* v15: the added tracks there are */
  o.sig = tlSigOf(o.add); o.add &= 15;                    /* v17: and the time signature */
  o.tr = [0, 1, 2, 3, 4, 5, 6, 7].filter((k) => k < 4 || (o.add >> (k - 4)) & 1);
  return o;
}
async function tlDo(...args) { const s = tlState(await tlrq(args)); await tlTake(s, true); return s; }
async function tlRead() {
  const cells = [];
  for (let k = 0; k < 8; k++) {
    if (!TS.st.tr.includes(k)) { cells.push(Array.from({ length: TLP.BARS }, () => ({ h: 0, in: 0, st: 0 }))); continue; }
    const a = await tlrq([1, k]), c = [];
    for (let b = 0; b < TLP.BARS; b++) { const v = a[2 + 2 * b] | (a[3 + 2 * b] << 7); c.push({ h: v & 1023, in: (v >> 10) & 1, st: (v >> 11) & 1 }); }
    cells.push(c);
  }
  const need = new Set();
  cells.forEach((c, k) => c.forEach((x) => { if (x.h && !TS.blocks.has(x.h)) need.add(x.h); }));
  for (const h of need) TS.blocks.set(h, Uint8Array.from(unpack7((await tlrq([2, ...v14(h)])).slice(3))));
  const m = new Reader(await tlrq([3])), marks = [];
  m.b();
  for (let k = 0; k < 16; k++) { const bar = m.v(), name = m.b(); if (name) marks.push({ bar, name }); }
  TS.cells = cells; TS.marks = marks.sort((a, b) => a.bar - b.bar);
}
async function tlTake(s, now) {
  const old = TS.st, S = tlSteps(s.sig);
  TS.st = s;
  if (S !== TLB.S) { TLB.S = S; TS.nc = null; TS.gen = -1; }     /* the bars have another length */
  const more = s.tr.join() !== TS.tr.join();
  if (more) { TS.tr = s.tr; TS.gen = -1; if (TS.sel && !s.tr.includes(TS.sel.t)) TS.sel = null; }
  if (s.epoch !== TS.epoch) { TS.blocks.clear(); TS.epoch = s.epoch; TS.gen = -1; }
  if (s.gen !== TS.gen && (now || !s.rec || Date.now() - (TS.readAt || 0) > 500)) {
    await tlRead();
    TS.gen = s.gen; TS.readAt = Date.now(); TS.dirty = true;
    if (!TS.ndrag && !TS.pend) tlLoadNotes();
  }
  if (more) await tlReadMix();
  else if (!old || old.sel !== s.sel) { TS.dirty = true; tlHeads(); }
  tlPaint();
}
async function tlPoll() {
  clearTimeout(TS.timer);
  if (tab !== "timeline" || !tlOk() || !dev.dump) return;
  if (!TS.busy && !document.hidden) {
    TS.busy = true;
    try {
      await tlTake(tlState(await tlrq([0], { quiet: true, key: "tl" })));
      if (Date.now() - TS.mixAt > 1500 && !$("tlheads").matches(":active")) await tlReadMix();   /* what is turned on the FM-1 */
    } catch (e) { if (!/closed|timeout/.test(e.message)) console.error(e); } finally { TS.busy = false; }
  }
  TS.timer = setTimeout(tlPoll, TS.st && TS.st.playing ? 90 : 260);
}
const tlAct = (fn) => op(async () => { while (TS.busy) await sleep(5); TS.busy = true; try { await fn(); } finally { TS.busy = false; } });
const tlBeat = () => 16 / TLP.SIGS[TS.st ? TS.st.sig : 2][1];      /* the steps of a beat */
const tlSay = (s) => { $("tlsay").textContent = s; clearTimeout(tlSay.t); tlSay.t = setTimeout(() => { $("tlsay").textContent = ""; }, 4000); };
const tlClipAt = (t, b) => tlClips(TS.cells || []).find((c) => c.t === t && b >= c.a && b < c.a + c.n) || null;
const tlBarOf = (t, b) => { const x = TS.cells[t][b]; return x.h ? TLB.decode(TS.blocks.get(x.h) || [], t === 3) : TLB.empty(t === 3); };

/* the track heads: the sound, mute, solo, level */
async function tlMix() {
  if (!dev.info.ntrk) return;
  await readMixer();
  tlHeads();
}
function tlHeads() {
  const box = $("tlheads"), m = (typeof mixer !== "undefined" && mixer) || null;
  box.replaceChildren(el("div", { class: "corner", id: "tlend", text: TS.st ? `${TS.st.end} bars` : "" }));
  TS.tr.forEach((k, row) => {
    const d = TS.mix && TS.mix[k], more = k > 3 && tlHas8(), hd = el("div", { class: "hd", "aria-selected": String(TS.st && TS.st.sel === k), style: `--c:${TLC[k]}`, "data-k": String(k) },
      el("b", {}, el("span", { text: `${row + 1}  ${d ? d.name : k === 3 ? "DRUMS" : ""}` }), more ? el("button", { class: "x", text: "x", title: `Remove track ${row + 1}`, "aria-label": `Remove track ${row + 1}`, "data-a": "x" }) : ""),
      el("div", { class: "row" }, el("button", { text: "m", title: "Mute", "data-a": "m", "aria-pressed": String(!!(d && d.mute)) }), el("button", { text: "s", title: "Solo", "data-a": "s", "aria-pressed": String(!!(d && d.solo)) }),
        el("input", { type: "range", min: "0", max: "127", value: String(d ? d.level : 100), "aria-label": `Track ${row + 1} level` })));
    box.append(hd);
  });
  $("tladd").hidden = !tlHas8(); $("tladd").disabled = TS.tr.length > 7;
}
/* the bar of tracks at the top of every page: the added ones too */
const tlBarIds = (n) => (n && dev && dev.tks && tlHas8() ? dev.tks.map((x, k) => (x.on ? k : -1)).filter((k) => k >= 0) : Array.from({ length: n }, (_, i) => i));
const tlBarCol = (i) => (i < 4 ? TCOL[i] : TLC[i]);
async function tlReadMix() {
  const d = dev, a = await rq(req.track()), tr = parse[CMD.TRACK](a);
  if (d !== dev) return;
  const nm = (x, k) => (k === 3 ? ((dev.kitNames || [])[((dev.mix && dev.mix.tracks[3]) || x).e0] || "DRUMS") : (dev.names[x.engine] || [])[x.preset] || "SOUND");
  const mix = tr.tracks.map((x, k) => ({ level: x.level, mute: !!x.mute, solo: !!((tr.solo >> k) & 1), name: nm(x, k) }));
  if (tlHas8()) {                                         /* v15: after the four, those added (editor.c ED_TRACK) */
    const r = new Reader(a);
    r.i = 2 + 6 * tr.ntrk + 1;
    const add = r.b();
    dev.tks = tr.tracks.map((x) => ({ ...x, on: 1 }));
    for (let k = 4; k < 8; k++) { const x = { engine: r.b(), preset: r.b(), level: r.v(), mute: r.b(), armed: r.b() }; mix.push({ level: x.level, mute: !!x.mute, solo: !!(x.armed >> 1), name: nm(x, k) }); dev.tks.push({ ...x, on: (add >> (k - 4)) & 1 }); }
    if (JSON.stringify(dev.tks.map((x) => [x.on, x.engine, x.preset])) !== dev.tksWas) { dev.tksWas = JSON.stringify(dev.tks.map((x) => [x.on, x.engine, x.preset])); renderTrackbar(); }
  }
  TS.mixAt = Date.now();
  if (JSON.stringify(mix) !== JSON.stringify(TS.mix) || $("tlheads").children.length !== TS.tr.length + 1) { TS.mix = mix; tlHeads(); }
}
$("tlheads").addEventListener("click", (e) => {
  const hd = e.target.closest(".hd"), b = e.target.closest("button");
  if (!hd) return;
  const k = +hd.dataset.k;
  if (b && b.dataset.a === "x") { TS.sel = null; tlAct(async () => { const row = tlRow(k) + 1; await tlDo(19, k); tlLoadNotes(); tlSay(`Track ${row} removed. Undo brings it back.`); }); }
  else if (b) tlAct(async () => { const solo = b.dataset.a === "s"; if (tlHas8()) await tlDo(20, k, solo ? 1 : 0); else await rq(req.live(2, 6, k + (solo ? 4 : 0), 1)); await tlReadMix(); });
  else if (e.target.tagName !== "INPUT") tlAct(() => tlDo(5, k, ...v14(TS.st.cur)));
});
$("tlheads").addEventListener("input", (e) => {
  const hd = e.target.closest(".hd");
  if (!hd || e.target.type !== "range") return;
  const k = +hd.dataset.k, v = +e.target.value;
  if (TS.mix) TS.mix[k].level = v;
  rq(req.trackMix(k, v, TS.mix && TS.mix[k].mute ? 1 : 0), { key: "tlmix" + k, quiet: true }).catch(() => {});
});

$("tladd").addEventListener("click", () => tlAct(async () => { const n = TS.tr.length; await tlDo(18); tlSay(TS.tr.length > n ? `Track ${TS.tr.length} added, with a sound to start from. Turn PRESETS on the FM-1, or open Sound here, to change it.` : "Stop recording first."); }));

/* ---- the timeline itself, one canvas as wide as the view, scrolled by the box round it */
const RH = 44, LH = 74;
function tlSize() {
  const sc = $("tlscroll"), cv = $("tlcv"), w = sc.clientWidth, h = RH + TS.tr.length * LH, dpr = window.devicePixelRatio || 1;
  $("tlwide").style.cssText = `width:${TLP.BARS * TS.z + 60}px;height:1px;margin-top:-1px`;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + "px"; cv.style.height = h + "px"; }
  return { w, h, dpr, x0: sc.scrollLeft };
}
const cssv = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
function tlPaint() {
  if (!TS.st || !TS.cells || $("p-timeline").hidden) return;
  const s = TS.st, sc = $("tlscroll");
  if (s.playing && $("tlfol").checked && !TS.drag) {
    const px = (s.bar + s.s16 / TLB.S) * TS.z;
    if (px < sc.scrollLeft || px > sc.scrollLeft + sc.clientWidth - 30) sc.scrollLeft = Math.max(0, px - 40);
  }
  const { w, h, dpr, x0 } = tlSize(), g = $("tlcv").getContext("2d"), Z = TS.z;
  const C = { bg: cssv("--s1"), line: cssv("--line"), s2: cssv("--s2"), dim: cssv("--dim"), fg: cssv("--fg"), red: cssv("--red") };
  const X = (b) => b * Z - x0;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
  g.font = "16px 'SLOOP Terminus', monospace"; g.textBaseline = "top";
  g.fillStyle = C.s2; g.fillRect(0, RH + tlRow(s.sel) * LH, w, LH);
  const first = Math.max(0, Math.floor(x0 / Z)), last = Math.min(TLP.BARS, Math.ceil((x0 + w) / Z)), ev = Z >= 26 ? 1 : Z >= 13 ? 4 : 8;
  for (let b = first; b <= last; b++) {
    const major = b % 4 === 0;
    if (Z >= 13 || major) { g.fillStyle = major ? C.dim : C.line; g.globalAlpha = major ? 0.45 : 1; g.fillRect(Math.round(X(b)), RH, 1, h - RH); g.globalAlpha = 1; }
    if (b % ev === 0 && b < TLP.BARS) { g.fillStyle = C.dim; g.fillText(String(b + 1), X(b) + 4, 24); g.fillRect(Math.round(X(b)), 26, 1, 18); }
  }
  g.fillStyle = C.line;
  for (let k = 0; k <= TS.tr.length; k++) g.fillRect(0, RH + k * LH - 1, w, 1);
  /* the loop */
  g.globalAlpha = s.loop ? 1 : 0.35; g.fillStyle = C.fg; g.fillRect(X(s.la), 38, s.ln * Z, 6); g.globalAlpha = 1;
  if (s.loop) { g.globalAlpha = 0.05; g.fillRect(X(s.la), RH, s.ln * Z, h - RH); g.globalAlpha = 1; }
  /* the sections */
  TS.marks.forEach((m, i) => {
    const nx = TS.marks[i + 1], wd = Math.min(((nx ? nx.bar : TLP.BARS) - m.bar) * Z - 2, g.measureText(TLP.MARKS[m.name]).width + 14);
    g.fillStyle = TLC[m.name & 3]; g.fillRect(X(m.bar), 0, wd, 20);
    g.save(); g.beginPath(); g.rect(X(m.bar), 0, wd, 20); g.clip(); g.fillStyle = TH2.lum(THEME.unhex(TLC[m.name & 3])) > 0.179 ? "#000" : "#fff"; g.fillText(TLP.MARKS[m.name], X(m.bar) + 7, 2); g.restore();
    g.fillStyle = TLC[m.name & 3]; g.fillRect(Math.round(X(m.bar)), 20, 1, h - 20);
  });
  /* the clips */
  const drag = TS.drag, gone = drag && drag.moved && !drag.copy ? drag.clip : null;
  const clip = (c, a, n, t, ghost) => {
    const x = X(a) + 1, y = RH + tlRow(t) * LH + 3, cw = n * Z - 2, ch = LH - 8, on = TS.sel && TS.sel.t === c.t && TS.sel.a === c.a && !ghost;
    if (x > w || x + cw < 0) return;
    const mute = TS.mix && TS.mix[t] && TS.mix[t].mute, col = mute ? "#77777f" : TLC[t];
    g.globalAlpha = ghost ? 0.75 : 1;
    g.fillStyle = C.bg; g.fillRect(x, y, cw, ch);
    g.globalAlpha *= 0.34; g.fillStyle = col; g.fillRect(x, y, cw, ch); g.globalAlpha = ghost ? 0.75 : 1;
    g.fillStyle = on ? C.fg : col; g.fillRect(x, y, cw, 9);
    if (on) { g.strokeStyle = C.fg; g.lineWidth = 2; g.strokeRect(x + 1, y + 1, cw - 2, ch - 2); }
    tlClipNotes(g, c, x, y + 13, cw, ch - 17, col, n);
    g.globalAlpha = 1;
  };
  for (const c of tlClips(TS.cells)) { if (gone && c.t === gone.t && c.a === gone.a) { g.globalAlpha = 0.25; g.strokeStyle = TLC[c.t]; g.strokeRect(X(c.a) + 1.5, RH + tlRow(c.t) * LH + 3.5, c.n * Z - 3, LH - 9); g.globalAlpha = 1; continue; } clip(c, c.a, c.n, c.t, false); }
  if (drag && drag.moved && drag.clip) clip(drag.clip, drag.a, drag.n, drag.t, true);
  /* the cursor, the play head */
  g.fillStyle = C.fg;
  if (!s.playing) { g.globalAlpha = 0.9; g.fillRect(Math.round(X(s.cur)), RH, 2, h - RH); g.beginPath(); g.moveTo(X(s.cur) - 5, 30); g.lineTo(X(s.cur) + 7, 30); g.lineTo(X(s.cur) + 1, 38); g.fill(); g.globalAlpha = 1; } else {
    g.globalAlpha = 0.4; g.fillRect(Math.round(X(s.cur)), RH, 1, h - RH); g.globalAlpha = 1;
    g.fillStyle = s.rec ? C.red : C.fg; g.fillRect(Math.round(X(s.bar + s.s16 / TLB.S)), 20, 2, h - 20);
  }
  $("tlpos").textContent = s.playing ? `${s.bar + 1}.${Math.floor(s.s16 / tlBeat()) + 1}` : `${s.cur + 1}.1`;
  const B = (id, on, txt) => { const b = $(id); b.setAttribute("aria-pressed", String(!!on)); if (txt) b.textContent = txt; };
  B("tlplay", s.playing, s.playing ? "stop" : "play"); B("tlrec", s.rec || s.armed, s.armed && !s.rec ? "play a note" : "rec"); B("tlloop", s.loop);
  $("tlundo").disabled = !s.undo; $("tlredo").disabled = !s.redo; $("tlpaste").disabled = !s.clip;
  $("tlmem").textContent = `memory ${s.mem} %${s.unsaved ? ", not saved on the FM-1 yet" : ""}`;
  $("tlsigl").hidden = dev.info.proto < 17;
  if (document.activeElement !== $("tlsig")) $("tlsig").value = String(s.sig);
  if ($("tlend")) $("tlend").textContent = `${s.end} bar${s.end === 1 ? "" : "s"}`;
  const mk = TS.marks.find((m) => m.bar === s.cur);
  if (document.activeElement !== $("tlmark")) $("tlmark").value = String(mk ? mk.name : 0);
  if (dev.dump && document.activeElement !== $("tlbpm")) $("tlbpm").value = String(dev.dump.g[0]);
  tlNotesPaint();
}
function tlClipNotes(g, c, x, y, w, h, col, n) {
  const drum = c.t === 3, bars = Array.from({ length: c.n }, (_, k) => TS.cells[c.t][c.a + k].h), key = bars.join() + "|" + TS.epoch;
  if (!TS.nc) TS.nc = new Map();
  let ns = TS.nc.get(key);
  if (!ns) {
    const bs = bars.map((bh) => TLB.decode(bh ? TS.blocks.get(bh) || [] : [], drum));
    if (drum) { ns = []; bs.forEach((o, b) => o.steps.forEach((st, s) => { for (let l = 0; l < 16; l++) if (TLB.drum.has(st, l)) ns.push([b * TLB.S + s, 1, l]); })); } else ns = TLB.notes(bs).map((q) => [q.at, q.len, q.note]);
    if (TS.nc.size > 600) TS.nc.clear();
    TS.nc.set(key, ns);
  }
  let lo = 127, hi = 0;
  ns.forEach((q) => { lo = Math.min(lo, q[2]); hi = Math.max(hi, q[2]); });
  if (drum) { lo = 0; hi = 15; } else while (hi - lo < 11) { lo--; hi++; }
  const u = w / (n * TLB.S), r = h / (hi - lo + 1);
  g.fillStyle = col;
  for (let rep = 0; rep * c.n < n; rep++) for (const q of ns) {
    const a = q[0] + rep * c.n * TLB.S;
    if (a >= n * TLB.S) continue;
    g.fillRect(x + a * u, y + h - (q[2] - lo + 1) * r, Math.max(1.5, Math.min(q[1], n * TLB.S - a) * u - (u > 3 ? 1 : 0)), Math.max(2, Math.min(5, r - 0.5)));
  }
}

/* ---- the mouse, a finger */
function tlHit(e) {
  const r = $("tlcv").getBoundingClientRect(), x = e.clientX - r.left + $("tlscroll").scrollLeft, y = e.clientY - r.top, b = x / TS.z, k = Math.floor((y - RH) / LH);
  const bar = Math.max(0, Math.min(TLP.BARS - 1, Math.floor(b)));
  if (y < 20) return { zone: "marks", b, bar };
  if (y < RH) return { zone: "ruler", b, bar, loop: y >= 34 && TS.st && b >= TS.st.la - 0.2 && b <= TS.st.la + TS.st.ln + 0.2 };
  if (k < 0 || k >= TS.tr.length || !TS.cells) return { zone: "" };
  const t = TS.tr[k], c = tlClipAt(t, bar);
  return { zone: "lane", t, b, bar, clip: c, edge: !!c && c.a + c.n - b < Math.min(0.3, 9 / TS.z + 0.02) };
}
$("tlcv").addEventListener("pointerdown", (e) => {
  if (!TS.st || !TS.cells || e.button) return;
  const h = tlHit(e);
  $("tlscroll").focus({ preventScroll: true });
  $("tlcv").setPointerCapture(e.pointerId);
  if (h.zone === "marks" || (h.zone === "ruler" && !h.loop)) {
    if (TS.st.playing) tlAct(() => tlDo(10, ...v14(h.bar))); else tlAct(() => tlDo(5, TS.st.sel, ...v14(h.bar)));
    TS.drag = { zone: "cur", from: h.bar };
  } else if (h.zone === "ruler") {
    const d = Math.abs(h.b - TS.st.la) < 0.35 ? "a" : Math.abs(h.b - TS.st.la - TS.st.ln) < 0.35 ? "e" : "m";
    TS.drag = { zone: "loop", d, from: h.b, a: TS.st.la, n: TS.st.ln };
  } else if (h.zone === "lane") {
    if (h.clip) { TS.sel = { t: h.t, a: h.clip.a }; TS.drag = { zone: h.edge ? "len" : "move", clip: h.clip, from: h.b, t: h.t, a: h.clip.a, n: h.clip.n, copy: e.altKey }; } else { TS.sel = null; TS.drag = { zone: "pan", x: e.clientX, l: $("tlscroll").scrollLeft }; }
    tlAct(() => tlDo(5, h.t, ...v14(h.bar)));
    tlLoadNotes();
  }
  tlPaint();
});
$("tlcv").addEventListener("pointermove", (e) => {
  if (!TS.cells) return;
  const h = tlHit(e), d = TS.drag, r = $("tlcv").getBoundingClientRect(), b = (e.clientX - r.left + $("tlscroll").scrollLeft) / TS.z;
  if (!d) { $("tlcv").style.cursor = h.edge ? "ew-resize" : h.clip ? "grab" : h.loop ? "ew-resize" : "default"; return; }
  if (d.zone === "pan") { $("tlscroll").scrollLeft = d.l + d.x - e.clientX; return; }
  if (d.zone === "move") {
    const k = Math.floor((e.clientY - r.top - RH) / LH), a = Math.max(0, Math.min(TLP.BARS - d.n, d.clip.a + Math.round(b - d.from)));
    d.copy = e.altKey;
    d.a = a;
    const over = TS.tr[Math.max(0, Math.min(TS.tr.length - 1, k))];
    if (d.clip.t !== 3 && over !== 3) d.t = over;           /* (a synth clip stays off the drums, theirs on them) */
    d.moved = d.moved || a !== d.clip.a || d.t !== d.clip.t;
    $("tlcv").style.cursor = d.copy ? "copy" : "grabbing";
  } else if (d.zone === "len") {
    d.n = Math.max(1, Math.min(TLP.BARS - d.a, d.clip.n + Math.round(b - d.from)));
    d.moved = d.n !== d.clip.n;
  } else if (d.zone === "loop") {
    const by = Math.round(b - d.from);
    let a = d.a, n = d.n;
    if (d.d === "m") a = Math.max(0, Math.min(TLP.BARS - n, a + by));
    else if (d.d === "e") n = Math.max(1, Math.min(TLP.BARS - a, n + by));
    else { const x = Math.max(0, Math.min(a + n - 1, a + by)); n += a - x; a = x; }
    if (a !== TS.st.la || n !== TS.st.ln) { d.moved = true; TS.st.la = a; TS.st.ln = n; }
  }
  tlPaint();
});
$("tlcv").addEventListener("pointerup", () => {
  const d = TS.drag;
  if (!d) return;
  if (d.zone === "move" && d.moved) {
    TS.sel = { t: d.t, a: d.a };
    tlAct(async () => { await tlDo(12, d.clip.t, ...v14(d.clip.a), d.t, ...v14(d.a), d.copy ? 1 : 0); TS.drag = null; tlPaint(); });
    return;
  }
  if (d.zone === "len" && d.moved) { tlAct(async () => { await tlDo(6, 2, d.clip.t, ...v14(d.clip.a), ...v14(d.n - d.clip.n)); TS.drag = null; tlPaint(); }); return; }
  if (d.zone === "loop") tlAct(() => tlDo(7, ...v14(TS.st.la), ...v14(TS.st.ln), d.moved ? 1 : TS.st.loop ? 0 : 1));
  TS.drag = null;
  tlPaint();
});
$("tlcv").addEventListener("dblclick", (e) => {
  const h = tlHit(e);
  if (h.zone === "lane" && !h.clip) {
    const end = TS.cells[h.t].findIndex((x, b) => b > h.bar && x.in), n = Math.min(4 - (h.bar & 3), (end < 0 ? TLP.BARS : end) - h.bar);
    TS.sel = { t: h.t, a: h.bar };
    tlAct(() => tlDo(11, h.t, ...v14(h.bar), ...v14(Math.max(1, n))));
  } else if (h.zone === "lane") $("tlnotes").scrollIntoView({ behavior: "smooth", block: "nearest" });
});
$("tlscroll").addEventListener("scroll", () => tlPaint());
window.addEventListener("resize", () => tlPaint());
$("tlscroll").addEventListener("wheel", (e) => {
  if (!e.ctrlKey && !e.metaKey) return;
  e.preventDefault();
  tlZoom(TS.z * (e.deltaY < 0 ? 1.12 : 0.89), e.clientX);
}, { passive: false });
function tlZoom(z, cx) {
  const sc = $("tlscroll"), r = sc.getBoundingClientRect(), px = cx ? cx - r.left : sc.clientWidth / 2, at = (sc.scrollLeft + px) / TS.z;
  TS.z = Math.max(8, Math.min(120, z));
  $("tlzoom").value = String(Math.round(TS.z));
  tlSize();
  sc.scrollLeft = at * TS.z - px;
  tlPaint();
}
$("tlzoom").addEventListener("input", () => tlZoom(+$("tlzoom").value));

/* ---- buttons and keys */
const tlKey = (w) => tlAct(() => tlDo(4, w));
const tlSelCur = () => { if (TS.sel && TS.st && (TS.st.sel !== TS.sel.t || !(tlClipAt(TS.sel.t, TS.st.cur) || {}).n || tlClipAt(TS.sel.t, TS.st.cur).a !== TS.sel.a)) return tlDo(5, TS.sel.t, ...v14(TS.sel.a)); };
const tlOnClip = (w, after) => tlAct(async () => {
  const c = TS.sel && tlClipAt(TS.sel.t, TS.sel.a);
  if (!c) { tlSay("Select a clip first."); return; }
  if (w !== 4) await tlSelCur();
  await tlDo(4, w);
  if (after) after(c);
  tlLoadNotes(); tlPaint();
});
const TLA = {
  play: () => tlAct(async () => { await rq(req.live(1, 2)); await sleep(30); await tlDo(0); }),
  rec: () => tlAct(async () => { await rq(req.live(4, 0)); await sleep(30); await tlDo(0); }),
  loop: () => tlAct(() => tlDo(7, ...v14(TS.st.la), ...v14(TS.st.ln), TS.st.loop ? 0 : 1)),
  loopsel: () => { const c = TS.sel && tlClipAt(TS.sel.t, TS.sel.a); if (c) tlAct(() => tlDo(7, ...v14(c.a), ...v14(c.n), 1)); else tlSay("Select a clip first."); },
  undo: () => tlKey(12), redo: () => tlKey(13),
  dup: () => tlOnClip(2, (c) => { TS.sel = { t: c.t, a: c.a + c.n }; }),
  split: () => tlOnClip(4), del: () => tlOnClip(3, () => { TS.sel = null; }), copy: () => tlOnClip(0, () => tlSay("Copied.")),
  paste: () => tlAct(async () => { const at = TS.st.cur; await tlDo(4, 1); if (tlClipAt(TS.st.sel, at)) TS.sel = { t: TS.st.sel, a: at }; tlLoadNotes(); tlPaint(); }),
  rep: () => tlKey(9), ins: () => tlKey(10), rem: () => tlKey(11),
};
Object.entries({ tlplay: "play", tlrec: "rec", tlloop: "loop", tlloopsel: "loopsel", tlundo: "undo", tlredo: "redo", tldup: "dup", tlsplit: "split", tldel: "del", tlcopy: "copy", tlpaste: "paste", tlrep: "rep", tlins: "ins", tlrem: "rem" })
  .forEach(([id, a]) => $(id).addEventListener("click", TLA[a]));
$("tlmark").append(...TLP.MARKS.map((n, i) => el("option", { value: String(i), text: n || "none" })));
$("tlmark").addEventListener("change", () => { const v = +$("tlmark").value; tlAct(() => tlDo(8, ...v14(TS.st.cur), v)); $("tlmark").blur(); });
$("tlsig").append(...TLP.SIGS.map((g, i) => el("option", { value: String(i), text: g.join("/") })));
$("tlsig").addEventListener("change", () => { const v = +$("tlsig").value; tlAct(async () => { await tlDo(22, v); tlLoadNotes(); tlSay(TS.st.sig !== v ? "Stop recording first." : TS.st.playing ? `${TLP.SIGS[v].join("/")} from the next bar.` : `The song is in ${TLP.SIGS[v].join("/")}. Undo brings the old bars back.`); }); $("tlsig").blur(); });
$("tlbpm").addEventListener("change", () => { const v = Math.max(40, Math.min(240, +$("tlbpm").value || 120)); tlAct(async () => { await rq(req.set(1, 0, v)); if (dev.dump) dev.dump.g[0] = v; }); });
const TLK = [["Space", "play or stop"], ["R", "record"], ["Arrows", "move the cursor"], ["Double-click", "new clip"], ["Drag", "move a clip"], ["Alt + drag", "copy a clip"], ["Drag its right edge", "longer, repeating, or shorter"],
  ["Ctrl or Cmd + D", "duplicate"], ["Ctrl or Cmd + E", "split at the cursor"], ["Ctrl or Cmd + C, V", "copy, paste at the cursor"], ["Delete", "delete"], ["Ctrl or Cmd + Z", "undo"], ["L", "loop the clip"], ["M", "next section name"], ["+ and -", "zoom"], ["Ctrl + wheel", "zoom"]];
$("tlkeys").append(...TLK.map(([k, d]) => el("div", {}, el("kbd", { text: k }), el("span", { class: "dim", text: d }))));
document.addEventListener("keydown", (e) => {
  if (tab !== "timeline" || !TS.st || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && e.target.type !== "range" && e.target.type !== "checkbox") return;
  const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), go = (f) => { e.preventDefault(); e.stopPropagation(); f(); };
  if (c && k === "z") return go(e.shiftKey ? TLA.redo : TLA.undo);
  if (c && k === "y") return go(TLA.redo);
  if (c && k === "d") return go(TLA.dup);
  if (c && k === "e") return go(TLA.split);
  if (c && k === "c") return go(TLA.copy);
  if (c && k === "v") return go(TLA.paste);
  if (c || e.altKey) return;
  if (e.key === " ") return go(TLA.play);
  if ((e.key === "Delete" || e.key === "Backspace") && TS.nsel) return go(tlNoteDel);
  if (e.key === "Delete" || e.key === "Backspace") return go(TLA.del);
  if (k === "r") return go(TLA.rec);
  if (k === "l") return go(TLA.loopsel);
  if (k === "m") return go(() => tlKey(5));
  if (k === "+" || k === "=") return go(() => tlZoom(TS.z * 1.25));
  if (k === "-") return go(() => tlZoom(TS.z / 1.25));
  const mv = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (mv) go(() => tlAct(async () => {
    const b = Math.max(0, Math.min(TLP.BARS - 1, TS.st.cur + mv[0] * (e.shiftKey ? 4 : 1))), t = TS.tr[Math.max(0, Math.min(TS.tr.length - 1, tlRow(TS.st.sel) + mv[1]))];
    await tlDo(5, t, ...v14(b));
    const cl = tlClipAt(t, b);
    TS.sel = cl ? { t, a: cl.a } : null;
    const sc = $("tlscroll"), px = b * TS.z;
    if (px < sc.scrollLeft || px + TS.z > sc.scrollLeft + sc.clientWidth) sc.scrollLeft = px - sc.clientWidth / 3;
    tlLoadNotes(); tlPaint();
  }));
}, true);

/* ---- the notes of the selected clip */
const NH = 14, DH = 20, NK = 74;
function tlLoadNotes() {
  const c = TS.sel && TS.cells && tlClipAt(TS.sel.t, TS.sel.a);
  $("tlempty").hidden = !!c; $("tlnwrap").hidden = !c; $("tlnlvl").hidden = !c;
  if (!c) { TS.nt = null; $("tlnhead").textContent = "Notes"; $("tlnhint").textContent = ""; return; }
  const drum = c.t === 3, bars = Array.from({ length: c.n }, (_, k) => tlBarOf(c.t, c.a + k)), was = TS.nt;
  TS.nt = { c, drum, bars, raw: bars.map((b) => TLB.encode(b, drum).join()), notes: drum ? null : TLB.notes(bars) };
  $("tlnhead").textContent = `Track ${tlRow(c.t) + 1}, bars ${c.a + 1}${c.n > 1 ? " to " + (c.a + c.n) : ""}`;
  $("tlnhint").textContent = drum ? "Click to add or remove a hit." : "Click to add a note, drag it to move it, drag its end for its length, double-click to remove it.";
  if (!was || was.c.t !== c.t || was.c.a !== c.a) { TS.nsel = null; requestAnimationFrame(() => { if (!drum && TS.nt && TS.nt.notes.length) { const m = TS.nt.notes.reduce((s, n) => s + n.note, 0) / TS.nt.notes.length; $("tlnwrap").scrollTop = (108 - m) * NH - 180; } else if (!drum) $("tlnwrap").scrollTop = (108 - 60) * NH - 180; }); }
}
const tlNW = () => Math.max(TS.nt.c.n * TLB.S * 14, $("tlnwrap").clientWidth - NK - 4) / (TS.nt.c.n * TLB.S);
const NN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
function tlNotesPaint() {
  const nt = TS.nt;
  if (!nt || $("tlnwrap").hidden) return;
  const cv = $("tlncv"), dpr = window.devicePixelRatio || 1, u = tlNW(), steps = nt.c.n * TLB.S, bt = tlBeat(), w = NK + steps * u, h = nt.drum ? 16 * DH : 97 * NH, s = TS.st;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + "px"; cv.style.height = h + "px"; }
  const g = cv.getContext("2d"), C = { bg: cssv("--s1"), s2: cssv("--s2"), line: cssv("--line"), dim: cssv("--dim"), fg: cssv("--fg") }, col = TLC[nt.c.t];
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.font = "16px 'SLOOP Terminus', monospace"; g.textBaseline = "middle";
  g.fillStyle = C.bg; g.fillRect(0, 0, w, h);
  if (nt.drum) for (let l = 0; l < 16; l++) { if (l & 1) { g.fillStyle = C.s2; g.fillRect(NK, l * DH, w, DH); } g.fillStyle = C.dim; g.fillText(DRUM_LANES[l][1].slice(0, 8), 6, l * DH + DH / 2 + 1); }
  else for (let n = 108; n >= 12; n--) {
    const y = (108 - n) * NH, blk = [1, 3, 6, 8, 10].includes(n % 12);
    if (blk) { g.fillStyle = C.s2; g.fillRect(NK, y, w, NH); }
    if (n % 12 === 0) { g.fillStyle = C.line; g.fillRect(0, y + NH - 1, w, 1); g.fillStyle = C.dim; g.fillText("C" + (n / 12 - 1), 6, y + NH / 2 + 1); }
  }
  for (let i = 0; i <= steps; i++) { const k = i % TLB.S; g.fillStyle = k % bt ? C.line : C.dim; g.globalAlpha = k === 0 ? 0.9 : k % bt === 0 ? 0.35 : 1; g.fillRect(Math.round(NK + i * u), 0, 1, h); }
  g.globalAlpha = 1;
  const AL = [1, 0.4, 0.65, 1];
  if (nt.drum) nt.bars.forEach((o, b) => o.steps.forEach((st, i) => { for (let l = 0; l < 16; l++) if (TLB.drum.has(st, l)) { const v = TLB.drum.lvl(st, l); g.globalAlpha = AL[v]; g.fillStyle = v === 3 ? C.fg : col; const r = TLB.drum.rat(st, l) + 1, cw = (u - 3) / r; for (let k = 0; k < r; k++) g.fillRect(NK + (b * TLB.S + i) * u + 2 + k * cw, l * DH + 3, cw - (r > 1 ? 1 : 0), DH - 6); } }));
  else nt.notes.forEach((n) => { g.globalAlpha = AL[n.lvl]; g.fillStyle = n === TS.nsel ? C.fg : n.lvl === 3 ? C.fg : col; g.fillRect(NK + n.at * u + 1, (108 - n.note) * NH + 1, n.len * u - 2, NH - 2); if (n === TS.nsel && u * n.len > 30) { g.globalAlpha = 1; g.fillStyle = "#000"; g.fillText(NN[n.note % 12] + (Math.floor(n.note / 12) - 1), NK + n.at * u + 5, (108 - n.note) * NH + NH / 2 + 1); } });
  g.globalAlpha = 1;
  if (s && s.playing && s.bar >= nt.c.a && s.bar < nt.c.a + nt.c.n) { g.fillStyle = s.rec ? cssv("--red") : C.fg; g.fillRect(NK + ((s.bar - nt.c.a) * TLB.S + s.s16) * u, 0, 2, h); }
}
const tlNHit = (e) => { const r = $("tlncv").getBoundingClientRect(), x = e.clientX - r.left - NK, y = e.clientY - r.top, u = tlNW(), at = x / u; return { at, s: Math.floor(at), row: Math.floor(y / (TS.nt.drum ? DH : NH)), key: x < 0 }; };
/* quick edits queue up: the FM-1's own version is shown again after the last one */
function tlEdit() {
  const s = TS.sess;
  TS.pend = (TS.pend || 0) + 1;
  tlAct(async () => { try { await tlPutNotes(s); } finally { if (!--TS.pend && !TS.ndrag) { tlLoadNotes(); tlNotesPaint(); } } });
}
async function tlPutNotes(sess) {
  const nt = TS.nt;
  if (!nt) return;
  const mono = !nt.drum && dev.dump && TS.st.sel === nt.c.t && dev.dump.p[37] !== 0;
  if (!nt.drum) TLB.write(nt.bars, nt.notes, mono);
  for (let k = 0; k < nt.bars.length; k++) {
    const d = TLB.encode(nt.bars[k], nt.drum), s = d.join();
    if (s === nt.raw[k]) continue;
    const a = await tlrq([9, nt.c.t, ...v14(nt.c.a + k), sess & 127, ...pack7(d)]);
    if (a[1]) { tlSay(a[1] === 2 ? "No room for more notes: the song's memory is full." : "The FM-1 did not take the notes."); break; }
    nt.raw[k] = s;
  }
  await tlDo(0);
}
$("tlncv").addEventListener("pointerdown", (e) => {
  const nt = TS.nt;
  if (!nt || e.button) return;
  const h = tlNHit(e), lvl = +$("tlnlvl").querySelector("select").value;
  if (h.key || h.s < 0 || h.s >= nt.c.n * TLB.S) return;
  TS.sess = (TS.sess + 1) & 127;
  $("tlncv").setPointerCapture(e.pointerId);
  if (nt.drum) {
    const st = nt.bars[Math.floor(h.s / TLB.S)].steps[h.s % TLB.S], on = !TLB.drum.has(st, h.row);
    TS.ndrag = { drum: true, on, lvl };
    TLB.drum.set(st, h.row, on, lvl);
  } else {
    const note = 108 - h.row;
    let n = nt.notes.find((q) => q.note === note && h.at >= q.at && h.at < q.at + q.len);
    if (n) TS.ndrag = { n, len: n.at + n.len - h.at < Math.min(0.5, n.len * 0.4), from: h.at, at: n.at, l: n.len, p: note };
    else { n = { at: h.s, len: 1, note, lvl, rat: 0, vel: 0, acc: 0, slide: 0, leg: 0 }; nt.notes.push(n); TS.ndrag = { n, len: true, from: h.s + 1, at: h.s, l: 1, p: note, fresh: true }; }
    TS.nsel = n;
  }
  tlNotesPaint();
});
$("tlncv").addEventListener("pointermove", (e) => {
  const nt = TS.nt, d = TS.ndrag;
  if (!nt || !d) return;
  const h = tlNHit(e), N = nt.c.n * TLB.S;
  if (d.drum) { if (h.s >= 0 && h.s < N && h.row >= 0 && h.row < 16) TLB.drum.set(nt.bars[Math.floor(h.s / TLB.S)].steps[h.s % TLB.S], h.row, d.on, d.lvl); } else if (d.len) d.n.len = Math.max(1, Math.min(N - d.n.at, d.fresh ? Math.ceil(h.at) - d.at : Math.round(d.l + h.at - d.from)));
  else { d.n.at = Math.max(0, Math.min(N - d.n.len, d.at + Math.round(h.at - d.from))); d.n.note = Math.max(12, Math.min(108, 108 - h.row)); }
  tlNotesPaint();
});
$("tlncv").addEventListener("pointerup", () => { if (!TS.ndrag) return; TS.ndrag = null; tlEdit(); });
$("tlncv").addEventListener("dblclick", (e) => { const nt = TS.nt; if (!nt || nt.drum) return; const h = tlNHit(e), n = nt.notes.find((q) => q.note === 108 - h.row && h.at >= q.at && h.at < q.at + q.len); if (n) { TS.nsel = n; tlNoteDel(); } });
$("tlnlvl").querySelector("select").addEventListener("change", (e) => { if (TS.nsel) { TS.nsel.lvl = +e.target.value; TS.sess = (TS.sess + 1) & 127; tlEdit(); } });
function tlNoteDel() { if (!TS.nt || !TS.nsel) return; TS.nt.notes = TS.nt.notes.filter((q) => q !== TS.nsel); TS.nsel = null; TS.sess = (TS.sess + 1) & 127; tlEdit(); }

/* ---- songs as files, MIDI */
const TLRC = { 2: "That is not a song this FM-1 can play.", 3: "Stop the song first.", 4: "The FM-1 could not write its memory.", 5: "The FM-1 has samples in USR4, where the song goes. Press SAVE twice on the FM-1 to replace them (back them up first on the Backup page)." };
const tlShown = (f) => { $("tlprog").hidden = f == null; if (f != null) $("tlprog").value = f; };
const tlProg = tlShown;
async function tlImage() {
  let a = await tlrq([13], { timeout: 6000, retries: 0 });
  if (a[1]) throw new Error(TLRC[a[1]] || "The song could not be saved.");
  const out = [];
  let total = 1;
  while (out.length < total) {
    a = await tlrq([14, ...u21(out.length)], { timeout: 1500 });
    if (a[1]) throw new Error(TLRC[4]);
    total = r21(a, 5);
    const d = unpack7(a.slice(8));
    if (!d.length || r21(a, 2) !== out.length) throw new Error("The song came in pieces that do not fit.");
    out.push(...d);
    tlProg(out.length / total);
  }
  const x = [];
  while (tlHas8() && TS.st.add && x.length < TLP.XMETA) {  /* the added tracks */
    a = await tlrq([14, ...u21(TLP.XOFF + x.length)], { timeout: 1500 });
    if (a[1]) throw new Error("The added tracks did not come with the song. Try again.");
    x.push(...unpack7(a.slice(8)));
  }
  return { img: Uint8Array.from(out), more: x.length ? Uint8Array.from(x) : null };
}
async function tlSend(img, more, tlrq = tlAsk, tlProg = tlShown) {   /* (also into the engine of Export as: export.js) */
  const words = (img.length - TLP.META) / 4;
  if (img.length < TLP.META || !Number.isInteger(words) || words > 8191) throw new Error(TLRC[2]);
  if (more && more.length !== TLP.XMETA) throw new Error(TLRC[2]);
  if (!tlHas8()) more = null;                              /* (before 1.3: the first four tracks) */
  let a = await tlrq([15, ...v14(words), ...(more ? [1] : [])], { timeout: 6000, retries: 0 });
  if (a[1]) throw new Error(TLRC[a[1]] || TLRC[4]);
  for (let o = 0; o < img.length; o += 256) {
    a = await tlrq([16, ...u21(o), ...pack7(img.subarray(o, o + 256))], { timeout: 1500 });
    if (a[1]) throw new Error(TLRC[4]);
    tlProg(o / img.length);
  }
  for (let o = 0; more && o < more.length; o += 256) {
    a = await tlrq([16, ...u21(TLP.XOFF + o), ...pack7(more.subarray(o, o + 256))], { timeout: 1500 });
    if (a[1]) throw new Error(TLRC[4]);
  }
  a = await tlrq([17, ...u35(crc32(img.subarray(0, TLP.META))), ...u35(crc32(img.subarray(TLP.META))), ...v14(words), ...(more ? u35(crc32(more)) : [])], { timeout: 6000, retries: 0 });
  if (a[1]) throw new Error(TLRC[a[1]] || TLRC[2]);
}
const tlStamp = () => new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
const tlFile = (fn) => tlAct(async () => { try { await fn(); } catch (e) { tlSay(e.message); sayK("ready"); } finally { tlProg(null); } });
$("tlsave").addEventListener("click", () => tlFile(async () => {
  const { img, more } = await tlImage();                    /* (the format's name is as SLOOP TIMELINE 1.0 made it: it opens these) */
  download(`Song ${tlStamp()}.paw`, { format: "sloop-timeline-song", version: 1, bars: TS.st.end, bpm: dev.dump.g[0], crc: crc32(img), image: b64enc(img), ...(more ? { tracks: TS.tr.length, moreCrc: crc32(more), more: b64enc(more) } : {}) });
  tlSay("Saved to a file."); await tlDo(0);
}));
$("tlkeep").addEventListener("click", () => tlFile(async () => { const a = await tlrq([13], { timeout: 6000, retries: 0 }); tlSay(a[1] ? TLRC[a[1]] : "Saved on the FM-1."); await tlDo(0); }));
$("tlopen").addEventListener("click", () => $("tlfile").click());
$("tlfile").addEventListener("change", async () => {
  const f = $("tlfile").files[0];
  $("tlfile").value = "";
  if (!f) return;
  let img = null, more = null;
  try { const o = JSON.parse(await f.text()); if (o.format === "sloop-timeline-song") { img = b64dec(o.image); if (crc32(img) !== o.crc) img = null; if (o.more) { more = b64dec(o.more); if (crc32(more) !== o.moreCrc) img = null; } } } catch (e) { img = null; }
  if (!img) { tlSay("That file is not a PAW song, or it is damaged."); return; }
  if (TS.st.end && !confirm(`Open "${f.name}"? The song on the FM-1 is replaced. Save it to a file first if you want to keep it.`)) return;
  tlFile(async () => { await tlSend(img, more); TS.sel = null; TS.gen = -1; tlSay("Song opened."); needReload = true; await tlDo(0); await tlReadMix(); });
});
$("tlmidi").addEventListener("click", () => tlFile(async () => {
  if (!TS.st.end) { tlSay("The song is empty."); return; }
  const tracks = TS.cells.map((c, t) => ({ off: !TS.tr.includes(t), name: TS.mix ? TS.mix[t].name : "", bars: c.slice(0, TS.st.end).map((x) => (x.h ? TLB.decode(TS.blocks.get(x.h) || [], t === 3) : null)) }));
  downloadBytes(`Song ${tlStamp()}.mid`, tlMidi({ bpm: dev.dump.g[0], sig: TLP.SIGS[TS.st.sig], marks: TS.marks, tracks }));
  tlSay(`MIDI exported: ${TS.tr.length} tracks, the tempo and the sections.`);
}));
function tlShow() {
  document.body.classList.toggle("tl", tlOk());
  const pt = $("tabs").querySelector('[data-tab="projects"]'), pk = tlOk() ? "tabBackup" : "projects";
  if (pt.dataset.t !== pk) { pt.dataset.t = pk; setLabel(pt, t(pk)); if (tab === "projects") $("pagetitle").textContent = t(pk); }
  const bh = $("bkgroup").querySelector("p"), bk = tlOk() ? "tlBkHelp" : "bkHelp";
  if (bh.dataset.t !== bk) { bh.dataset.t = bk; bh.textContent = t(bk); }
  document.body.classList.toggle("tlold", !!dev && !!dev.dump && !tlOk());
  if (tlOk() && dev.dump && (tab === "song" || tab === "sequencer")) { showTab("timeline"); return; }
  if (tab !== "timeline" || !tlOk() || !dev.dump) return;
  if (TS.dev !== dev) { Object.assign(TS, { dev, st: null, cells: null, gen: -1, epoch: -1, sel: null, nt: null, mix: null, tr: [0, 1, 2, 3] }); TS.blocks.clear(); tlHeads(); tlLoadNotes(); tlAct(tlReadMix); }
  tlPoll();
}
