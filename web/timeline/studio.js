/* ---- the Theme studio (firmware themes.c, editor_tl.c THEMES): it replaces SLOOP's Theme page, reads its theme lines, and works
   without an FM-1 */
const ST = { t: TH2.copy(TH2_GALLERY[0].t), from: "PAW", scr: "song", grp: "dark", past: [], next: [], base: null, tune: { hue: 0, sat: 0, depth: 0 }, slots: null, shown: 0, dev: null, live: false, sent: "", tm: 0, mine: [], seed: 1 };
const STC = [["bg", "Background"], ["c4", "Text"], ["hi", "Accent"], ["c2", "Labels"], ["trk0", "Track 1"], ["trk1", "Track 2"], ["trk2", "Track 3"], ["trk3", "Drums"], ["play", "Play head"], ["rec", "Recording"], ["cur", "Cursor"], ["grid", "Grid lines"]];
const stGet = (t, k) => (k[0] === "c" && k.length === 2 ? t.c[+k[1]] : k.startsWith("trk") ? t.trk[+k[3]] : t[k]);
const stPut = (t, k, v) => { if (k[0] === "c" && k.length === 2) t.c[+k[1]] = v; else if (k.startsWith("trk")) t.trk[+k[3]] = v; else t[k] = v; };
const stStore = { get(k, d) { try { return JSON.parse(localStorage.getItem("sloop-tl-" + k)) ?? d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem("sloop-tl-" + k, JSON.stringify(v)); } catch (e) { /* no storage: this visit only */ } } };
ST.mine = stStore.get("themes", []).map((c) => TH2.fromCode(c)).filter(Boolean);
{ const t = TH2.fromCode(stStore.get("theme", "")); if (t) { ST.t = t; ST.from = ""; } }

/* the FM-1's screens (ui_timeline.c, ui_studio.c, ui_layers.c), drawn as it draws them, through RGB565. sim: a colour vision */
function stScreen(g, t0, scr, sim) {
  const T = TH2.full(t0), sh = (c) => THEME.hex(TH2.see(THEME.shown(c), sim)), bgc = T.bg, light = THEME.light(bgc), over = (c, a) => bgc.map((b, k) => b + (c[k] - b) * a);
  const gray = (v) => (bgc.some((x) => x > 7) ? bgc.map((b) => (light ? b - b * (v / 255) : b + (255 - b) * (v / 255))) : [v, v, v]);
  const BG = sh(bgc), HI = sh(T.hi), G1 = sh(gray(27)), G2 = sh(gray(56)), G3 = sh(gray(120)), G4 = sh(gray(198)), col = T.trk.map(sh), mid = T.trk.map((c) => sh(over(c, 2 / 3))), dim = T.trk.map((c) => sh(over(c, 1 / 3)));
  const R = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(Math.round(x), Math.round(y), Math.max(0, Math.round(w)), Math.round(h)); };
  const tx = (s, x, y, c, big, al) => { g.font = `bold ${big ? 32 : 16}px "SLOOP Terminus", ui-monospace, monospace`; g.textBaseline = "top"; g.fillStyle = c; const w = s.length * (big ? 16 : 8); g.fillText(s, al === 1 ? x - w / 2 : al === 2 ? x - w : x, y); };
  const dial = (cx, cy, v, k) => { g.lineWidth = 3; g.lineCap = "butt"; const a0 = Math.PI * 0.75, a = a0 + Math.PI * 1.5 * v; g.strokeStyle = dim[k]; g.beginPath(); g.arc(cx, cy, 9.5, a0, a0 + Math.PI * 1.5); g.stroke(); g.strokeStyle = col[k]; g.beginPath(); g.arc(cx, cy, 9.5, a0, a); g.stroke(); g.lineWidth = 1; g.strokeStyle = HI; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + 7 * Math.cos(a), cy + 7 * Math.sin(a)); g.stroke(); R(HI, cx - 1, cy - 1, 3, 3); };
  const dials = (l, v, r) => l.forEach((s, k) => { dial(30 + 60 * k, 196, r[k], k); tx(s, 30 + 60 * k, 208, G3, false, 1); tx(v[k], 30 + 60 * k, 224, G4, false, 1); });
  R(BG, 0, 0, 240, 240);
  if (scr === "arrange") {
    tx("ARRANGE", 4, 2, col[2], true); tx("BAR 14", 126, 18, G3); R(G1, 0, 38, 240, 1);
    ["COPY", "PASTE", "DUPE", "DELETE", "SPLIT", "MARK", "< MARK", "MARK >", "LOOP", "REPEAT", "INSERT", "REMOVE", "UNDO", "REDO", "START", "END"].forEach((s, i) => {
      const x = 2 + (i % 4) * 60, y = 42 + (i >> 2) * 36, on = i === 8;
      R(on ? HI : G1, x, y, 56, 32); if (!on) R(dim[i >> 2], x, y, 56, 3); tx(s, x + 28, y + 9, on ? BG : i === 13 ? G2 : col[i >> 2], false, 1);
    });
    dials(["LOOP AT", "BARS", "SWING", "BPM"], ["13", "8", "12", "112"], [0.06, 0.25, 0.12, 0.36]);
    return;
  }
  if (scr === "mixer") {
    tx("112", 4, 4, G4, true); tx("BPM", 56, 20, G3); R(G3, 104, 7, 12, 12); tx("STOP", 122, 5, G3); [0, 1, 2, 3].forEach((k) => R(G2, 104 + k * 9, 26, 7, 7)); tx("MIXER", 236, 5, G3, false, 2); R(G1, 0, 39, 240, 1);
    [["808 BOOM", "ANALOG", 0.8], ["RHODES", "DIGITAL", 0.7], ["LOFI FLUTE", "SAMPLE", 0.6], ["808", "DRUMS", 0.75]].forEach(([a, b, l], k) => {
      const y = 40 + k * 36, sel = k === 2;
      R(sel ? col[k] : dim[k], 2, y + 3, 26, 30); tx(String(k + 1), 11, y + 10, sel ? BG : col[k]); tx(a, 34, y + 1, sel ? HI : G4); if (a.length < 11) tx(b, 40 + a.length * 8, y + 1, sel ? col[k] : G3);
      for (let j = 0; j < 16; j++) { const on = (j * 7 + k * 5) % 11 < 6; R(on ? (sel ? col[k] : dim[k]) : G1, 34 + j * 10, y + 21, 8, 9); if (on && !sel) R(col[k], 34 + j * 10, y + 21, 8, 2); }
      R(G1, 198, y + 23, 38, 5); R(sel ? col[k] : G3, 198, y + 23, 38 * l, 5);
    });
    dials(["SWING", "LEVEL", "FILTER", "PAN"], ["12", "61", "OFF", "0"], [0.12, 0.61, 0.5, 0.5]);
    return;
  }
  if (scr === "sound") {
    const P = T.c.map(sh);
    R(HI, 4, 4, 9, 9); tx("112", 46, 2, HI); R(col[0], 170, 1, 12, 17); tx("1", 172, 2, BG); R(P[0], 0, 20, 240, 1);
    [["CUT", "64", ""], ["RES", "31", "%"], ["ENV", "+12", ""], ["DRV", "8", ""]].forEach(([l, v, u], c) => { const x = c * 60 + 4; if (c) R(P[0], c * 60, 26, 1, 42); tx(l, x, 26, P[2]); tx(v, x, 44, c === 1 ? HI : col[c]); tx(u, x + 6 + v.length * 8, 44, P[1]); });
    for (let y = 92; y <= 180; y += 22) R(P[0], 4, y, 232, 1);
    g.strokeStyle = col[0]; g.lineWidth = 2; g.beginPath();
    for (let x = 4; x <= 236; x++) { const f = (x - 4) / 232, y = 180 - 78 / (1 + (f / 0.55) ** 6) - 24 * Math.exp(-(((f - 0.55) / 0.05) ** 2)); if (x === 4) g.moveTo(x, y); else g.lineTo(x, y); }
    g.stroke(); R(P[0], 0, 201, 240, 1);
    for (let i = 0; i < 16; i++) R([0, 3, 6, 8, 11, 14].includes(i) ? col[0] : P[1], 6 + i * 14 + (i >> 2) * 4, [0, 3, 6, 8, 11, 14].includes(i) ? 204 : 212, 2, [0, 3, 6, 8, 11, 14].includes(i) ? 9 : 1);
    tx("ANALOG", 18, 222, P[4]); tx("808 BOOM", 76, 222, P[3]); tx("EDIT 1/4", 236, 222, P[2], false, 2);
    return;
  }
  const rec = scr === "rec", play = scr !== "song", px = 16 + 7.6 * 14;
  tx(play ? "8.3" : "10.1", 4, 1, rec ? sh(T.rec) : HI, true);
  if (rec) { g.fillStyle = sh(T.rec); g.beginPath(); g.arc(98, 11, 6, 0, 7); g.fill(); } else if (play) { g.fillStyle = HI; g.beginPath(); g.moveTo(92, 4); g.lineTo(104, 11); g.lineTo(92, 18); g.fill(); } else R(G3, 92, 5, 12, 12);
  [0, 1, 2, 3].forEach((k) => R(play && k === 2 ? HI : G2, 92 + k * 5, 24, 4, 4));
  tx("112 BPM", 236, 1, G4, false, 2); tx(rec ? "RECORDING" : play ? "PLAYING" : "OF 28 BARS", 236, 17, rec ? sh(T.rec) : G3, false, 2);
  const X = (b) => 16 + b * 14, flag = (b, s, k) => { R(col[k], X(b), 34, s.length * 8 + 4, 13); tx(s, X(b) + 2, 33, BG); };
  flag(0, "INTRO", 1); flag(4, "VERSE", 2); flag(12, "DROP", 3); tx("9", X(8) + 2, 32, G3); R(G2, X(8), 40, 1, 7);
  R(HI, X(4), 47, 112, 3);
  const CL = [[[4, 4], [8, 4], [12, 4]], [[0, 8], [12, 4]], [[8, 4], [12, 4]], [[4, 4], [8, 4], [12, 4]]], sel = rec ? 2 : 2;
  const seed = (n) => { let x = Math.sin(n * 12.9898) * 43758.5453; x -= Math.floor(x); return x; };
  for (let k = 0; k < 4; k++) {
    const y = 50 + k * 29, on = k === sel;
    if (on) R(sh(!THEME.to565(T.bg) && THEME.to565(T.hi) === 0xF930 ? [24, 8, 16] : gray(15)), 16, y, 224, 28);
    if (T.lines) for (let b = 0; b <= 16; b++) if (T.lines === 2 || b % 4 === 0) R(sh(T.grid), X(b), y, 1, 28);
    R(sh(T.grid), 0, y + 28, 240, 1);
    for (const [a, n0] of CL[k]) {
      if (rec && k === 2 && a >= 8) continue;
      const mine = on && a === 8 && !play, n = n0, body = T.clip === 2 ? BG : T.clip === 1 ? dim[k] : on ? mid[k] : dim[k], ink = T.clip === 2 ? col[k] : T.clip === 1 ? (on ? sh(T.c[4]) : col[k]) : on ? BG : col[k];
      R(body, X(a) + 1, y + 1, n * 14 - 1, 26);
      if (T.clip === 2) { R(col[k], X(a) + 1, y + 26, n * 14 - 1, 1); R(col[k], X(a) + 1, y + 1, 1, 26); R(col[k], X(a + n) - 1, y + 1, 1, 26); }
      R(mine ? HI : col[k], X(a) + 1, y + 1, n * 14 - 1, 4);
      if (!T.notes) continue;
      for (let s = 0; s < n * 8; s++) {
        const r = seed((a % 4) * 8 + (s % 32) + k * 100 + 7);
        if (k === 3) { if (s % 2 === 0) R(ink, X(a) + 1 + s * 1.75, y + 15, 2, 2); if (r > 0.6) R(ink, X(a) + 1 + s * 1.75, y + 23 - Math.round(r * 9) % 3 * 3, 2, 2); } else if (k === 1) { if (s % 8 === 0) R(ink, X(a) + 1 + s * 1.75, y + 21 - ((s / 8) * 5) % 13, 13, 2); } else if (r > 0.42) R(ink, X(a) + 1 + s * 1.75, y + 23 - Math.round(r * 24 - 8), r > 0.8 ? 5 : 2, 2);
      }
    }
    if (rec && k === 2) { R(mid[2], X(4) + 1, y + 1, px - X(4), 26); R(sh(T.rec), X(4) + 1, y + 1, px - X(4), 4); for (let s = 0; s < 26; s++) { const r = seed(s + 55); if (r > 0.4) R(BG, X(4) + 2 + s * 1.75, y + 23 - Math.round(r * 22 - 6), 3, 2); } }
    if (on && !play) { const c = sh(T.cur), x = X(9); R(c, x, y, 14, 1); R(c, x, y + 27, 14, 1); R(c, x, y, 1, 28); R(c, x + 13, y, 1, 28); }
    R(rec && on ? sh(T.rec) : on ? col[k] : dim[k], 0, y, 14, 27); tx(String(k + 1), 3, y + 6, on ? BG : col[k]);
  }
  if (play) R(sh(rec ? T.rec : T.play), px, 50, 2, 116);
  tx("LOFI FLUTE", 4, 167, col[2]); tx(rec ? "BARS 5-8" : "BARS 9-12", 236, 167, G3, false, 2);
  dials(["MOVE", "LENGTH", "COPIES", "ZOOM"], [rec ? "BAR 5" : "BAR 9", "4", "0", "16"], [0.05, 0.13, 0, 0.4]);
}
/* a theme in a glance: its background, a few clips in its tracks' colours */
function stChip(cv, t0) {
  cv.width = 112; cv.height = 62;
  const g = cv.getContext("2d"), T = TH2.full(t0), sh = (c) => THEME.hex(THEME.shown(c)), over = (c, a) => sh(T.bg.map((b, k) => b + (c[k] - b) * a));
  g.fillStyle = sh(T.bg); g.fillRect(0, 0, 112, 62);
  [[[8, 40], [50, 54]], [[24, 62]], [[8, 26], [62, 42]], [[36, 68]]].forEach((cl, k) => cl.forEach(([x, w]) => {
    const y = 9 + k * 12;
    if (T.clip === 2) { g.strokeStyle = sh(T.trk[k]); g.strokeRect(x + 0.5, y + 0.5, w - 1, 8); } else { g.fillStyle = over(T.trk[k], T.clip === 1 ? 0.33 : 0.6); g.fillRect(x, y, w, 9); }
    g.fillStyle = sh(T.trk[k]); g.fillRect(x, y, w, 3);
  }));
  g.fillStyle = sh(T.play); g.fillRect(74, 4, 2, 54);
}

/* ---- the edits: each a step back */
function stSet(t, from = "", merge = "") {
  if (!merge || ST.merge !== merge) { ST.past.push([TH2.copy(ST.t), ST.from]); if (ST.past.length > 60) ST.past.shift(); }
  ST.merge = merge; ST.next = [];
  ST.t = TH2.full(TH2.copy(t)); ST.from = from;
  if (merge !== "tune") stTune0();
  stRender();
}
function stTune0() { ST.base = null; ST.tune = { hue: 0, sat: 0, depth: 0 }; $("tstune").querySelectorAll("input").forEach((i) => { i.value = 0; }); }
function stStep(a, b) { const x = a.pop(); if (!x) return; b.push([TH2.copy(ST.t), ST.from]); [ST.t, ST.from] = x; ST.merge = ""; stTune0(); stRender(); }
function stGal(box, list, pick, cur) {
  box.replaceChildren(...list.map((x, i) => {
    const cv = el("canvas"), b = el("button", { type: "button", "aria-pressed": String(!!cur(x, i)), title: x.name }, cv, el("span", { text: x.name || "NO NAME" }));
    stChip(cv, x.t); b.addEventListener("click", () => pick(x, i)); return b;
  }));
}
const STI = { text: "Text", labels: "Labels", accent: "Accent", play: "Play head", rec: "Recording", cur: "Cursor", trk0: "Track 1", trk1: "Track 2", trk2: "Track 3", trk3: "Drums" };
function stRender() {
  const t = ST.t, g = $("tscv").getContext("2d"), sim = $("tssee").value;
  g.imageSmoothingEnabled = false;
  stScreen(g, t, ST.scr, sim);
  $("tsscr").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === ST.scr)));
  $("tsgrp").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.v === ST.grp)));
  stGal($("tsgal"), TH2_GALLERY.filter((x) => x.group === ST.grp), (x) => stSet(x.t, x.name), (x) => ST.from === x.name);
  stGal($("tsmine"), ST.mine.map((m) => ({ name: m.name, t: m })), (x) => stSet(x.t, "mine:" + TH2.code(x.t)), (x) => TH2.code(x.t) === TH2.code(t));
  if (!ST.mine.length) $("tsmine").append(el("p", { class: "dim", text: "None yet." }));
  $("tscols").querySelectorAll(".tsc").forEach((d) => {
    const v = THEME.hex(stGet(t, d.dataset.k)), [c, x] = d.querySelectorAll("input");
    if (document.activeElement !== c) c.value = v; if (document.activeElement !== x) x.value = v;
  });
  const is = TH2.issues(t), low = new Set(is.map((x) => ({ text: "c4", labels: "c2", accent: "hi" }[x.key] || x.key)));
  $("tscols").querySelectorAll(".tsc").forEach((d) => d.classList.toggle("low", low.has(d.dataset.k)));
  $("tsread").replaceChildren(...(is.length ? is.slice(0, 5).map((x) => el("li", { text: x.key === "near" ? `${STI["trk" + x.i]} and ${STI["trk" + x.j]} look alike.` : `${STI[x.key]} is hard to read: ${x.now.toFixed(1)} to 1, it needs ${x.want}.` })) : [el("li", { class: "ok", text: "Everything is easy to read." })]));
  $("tsfix").hidden = !is.length;
  const seg = (id, v) => $(id).querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.v === v)));
  seg("tsclip", t.clip); seg("tslines", t.lines); $("tsnotes").checked = !!t.notes;
  if (document.activeElement !== $("tsname")) $("tsname").value = t.name || "";
  if (document.activeElement !== $("tscode")) $("tscode").value = TH2.code(t);
  $("tsundo").disabled = !ST.past.length; $("tsredo").disabled = !ST.next.length;
  stStore.set("theme", TH2.code(t));
  stSkin(); stSlots(); stTry();
}
/* this editor in the theme's colours */
function stSkin() {
  const on = $("tsskin").checked, r = document.documentElement.style, T = TH2.full(ST.t), t = T.c[4], m = (f) => THEME.hex(TH2.mix(T.bg, t, f));
  const V = { "--bg": THEME.hex(T.bg), "--s1": m(0.045), "--s2": m(0.11), "--s3": m(0.24), "--line": m(0.15), "--dim": THEME.hex(TH2.reach(TH2.mix(T.bg, t, 0.5), T.bg, 4.5)), "--fg2": m(0.8), "--fg": THEME.hex(t), "--red": THEME.hex(TH2.reach(T.rec, T.bg, 3.5)), "--t1": THEME.hex(T.trk[0]), "--t2": THEME.hex(T.trk[1]), "--t3": THEME.hex(T.trk[2]), "--t4": THEME.hex(T.trk[3]),
    "--on": Math.min(...T.trk.map((c) => TH2.contrast(c, [255, 255, 255]))) > Math.min(...T.trk.map((c) => TH2.contrast(c, [0, 0, 0]))) ? "#fff" : "#000" };   /* text on a track's colour */
  for (const k of Object.keys(V)) if (on) r.setProperty(k, V[k]); else r.removeProperty(k);
  document.body.classList.toggle("skin", on); document.body.classList.toggle("skindark", on && !THEME.light(T.bg));
  r.setProperty("color-scheme", on && !THEME.light(T.bg) ? "dark" : "light");
  T.trk.forEach((c, k) => { TLC[k] = on ? THEME.hex(c) : TLBASE[k]; });
  tlMore(T.trk).forEach((c, k) => { TLC[4 + k] = on ? THEME.hex(c) : TLBASE[4 + k]; });   /* tracks 5 to 8 */
  stStore.set("skin", on);
}

/* ---- the FM-1: tried as it is edited, kept in one of eight places */
function stTry() {
  if (!ST.live || !tlOk()) return;
  clearTimeout(ST.tm);
  ST.tm = setTimeout(() => { const c = TH2.code(ST.t); if (c === ST.sent || !tlOk()) return; ST.sent = c; thrq([3, ...pack7(TH2.encode(ST.t))], { key: "try", quiet: true }).then((a) => { if (a[1]) ST.sent = ""; }).catch(() => { ST.sent = ""; }); }, 60);
}
async function stReadSlots() {
  const r = new Reader(await thrq([0])), out = [];
  r.b();
  const n = r.b();
  ST.shown = r.b();
  for (let k = 0; k < n; k++) out.push({ used: r.b(), name: r.s(), t: null });
  for (let k = 0; k < n; k++) if (out[k].used) { const a = await thrq([1, k]); out[k].t = TH2.decode(Uint8Array.from(unpack7(a.slice(3)))); }
  ST.slots = out;
  stSlots();
}
function stSlots() {
  const ok = tlOk(), box = $("tsslots");
  $("tsdev").textContent = ok ? "Eight places on the FM-1. HOME held, COLOR walks through them." : dev && dev.info ? "This FM-1 runs SLOOP. Install PAW to keep themes on it." : "Connect the FM-1 to keep up to eight themes on it. You can make and share themes without it.";
  $("tslive").disabled = !ok;
  if (!ok || !ST.slots) { box.replaceChildren(); return; }
  box.replaceChildren(...ST.slots.map((s, k) => {
    const cv = el("canvas"), d = el("div", { class: "tsslot" + (ST.shown === k + 1 ? " on" : "") }, cv, el("b", { text: `${k + 1}  ${s.used ? s.name || "NO NAME" : "empty"}` }));
    if (s.t) stChip(cv, s.t); else { cv.width = 112; cv.height = 62; }
    const B = (x, fn, cls) => { const b = el("button", { type: "button", text: x, class: cls || "" }); b.addEventListener("click", fn); return b; };
    d.append(el("div", { class: "row" }, B(s.used ? "replace" : "put here", () => stKeep(k), s.used ? "" : "pri"), ...(s.used ? [B("show", () => stShow(16 + k)), B("edit", () => stSet(s.t, "")), B("x", () => stDrop(k), "warn")] : [])));
    return d;
  }));
}
const STRC = { 2: "The FM-1 refused it: make it readable first.", 3: "Stop the song first, then try again.", 4: "The FM-1 could not write its memory." };
const stSay = (s) => { lastKey = null; $("status").textContent = s; $("status").classList.remove("err"); };
function stKeep(k) {
  if (TH2.issues(ST.t).some((x) => x.key === "text" || x.key === "accent") && !THEME.readable(ST.t)) { stSay(STRC[2]); return; }
  op(async () => { const a = await thrq([2, k, ...pack7(TH2.encode(ST.t))], { timeout: 2500, retries: 0 }); if (!a[1]) await thrq([5, 16 + k]); stSay(a[1] ? STRC[a[1]] || STRC[2] : `Theme ${ST.t.name || k + 1} is on the FM-1.`); ST.live = false; $("tslive").checked = false; await stReadSlots(); });
}
const stShow = (v) => op(async () => { await thrq([5, v]); await stReadSlots(); });
const stDrop = (k) => op(async () => { const a = await thrq([2, k], { timeout: 2500, retries: 0 }); if (a[1]) stSay(STRC[a[1]]); await stReadSlots(); });

/* ---- the controls */
$("tsscr").append(...[["song", "timeline"], ["play", "playing"], ["rec", "recording"], ["arrange", "arrange"], ["mixer", "mixer"], ["sound", "sound"]].map(([v, x]) => el("button", { type: "button", "data-v": v, text: x })));
$("tsgrp").append(...[["dark", "dark"], ["light", "light"], ["color", "bold"], ["access", "easy to see"]].map(([v, x]) => el("button", { type: "button", "data-v": v, text: x })));
$("tsscr").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { ST.scr = b.dataset.v; stRender(); } });
$("tsgrp").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { ST.grp = b.dataset.v; stRender(); } });
$("tscols").append(...STC.map(([k, n]) => {
  const c = el("input", { type: "color", "aria-label": n }), x = el("input", { type: "text", maxlength: "7", spellcheck: "false", "aria-label": n + " as a hex code" }), d = el("div", { class: "tsc", "data-k": k }, c, el("span", { text: n }), x);
  const put = (v) => { const t = TH2.copy(ST.t); stPut(t, k, v); if (k === "bg" || k === "c4") t.c = TH2.ramp(t.c[4], t.bg); stSet(t, "", "col" + k); };
  c.addEventListener("input", () => put(THEME.unhex(c.value)));
  c.addEventListener("change", () => { ST.merge = ""; });
  x.addEventListener("change", () => { const v = THEME.unhex(x.value); if (v) put(v); ST.merge = ""; x.blur(); stRender(); });
  return d;
}));
$("tstune").querySelectorAll("input").forEach((i) => {
  i.addEventListener("input", () => { if (!ST.base) ST.base = TH2.copy(ST.t); ST.tune[i.dataset.k] = i.dataset.k === "hue" ? +i.value : +i.value / 100; const b = ST.base, tn = ST.tune; stSet(TH2.tune(b, tn), "", "tune"); ST.base = b; ST.tune = tn; });
});
let stMode = "dark";
$("tsmode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; stMode = b.dataset.v; $("tsmode").querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b))); });
$("tsbuild").addEventListener("click", () => stSet({ ...TH2.from(THEME.unhex($("tsone").value), stMode), name: ST.t.name }));
$("tsrnd").addEventListener("click", () => { const h = Math.random() * 360, sp = [30, 60, 90, 110, 140][Math.floor(Math.random() * 5)], t = TH2.from(TH2.rgb([h, 0.55 + Math.random() * 0.4, 0.55]), Math.random() < 0.7 ? "dark" : "light", sp); t.clip = Math.floor(Math.random() * 3); t.name = "SURPRISE"; stSet(t); });
$("tsflip").addEventListener("click", () => stSet(TH2.flip(ST.t)));
$("tsramp").addEventListener("click", () => { const t = TH2.copy(ST.t); t.c = TH2.ramp(t.c[4], t.bg); stSet(t); });
$("tsswap").addEventListener("click", () => { const t = TH2.copy(ST.t); t.trk = [t.trk[3], t.trk[0], t.trk[1], t.trk[2]]; if (Math.random() < 0.5) [t.trk[1], t.trk[2]] = [t.trk[2], t.trk[1]]; stSet(t); });
$("tsharm").addEventListener("change", () => { const v = $("tsharm").value; $("tsharm").value = ""; if (v === "") return; const t = TH2.copy(ST.t), [h, s, l] = TH2.hsl(t.trk[0]); t.trk = [0, 1, 2, 3].map((k) => (+v ? TH2.rgb([(h + +v * k) % 360, s, l]) : TH2.rgb([h, s * [1, 0.7, 0.9, 0.5][k], Math.max(0.2, Math.min(0.85, l + [0, 0.17, -0.14, 0.26][k]))]))); stSet(t); });
$("tsfix").addEventListener("click", () => stSet(TH2.fix(ST.t)));
$("tsclip").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) stSet({ ...ST.t, clip: +b.dataset.v }); });
$("tslines").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) stSet({ ...ST.t, lines: +b.dataset.v }); });
$("tsnotes").addEventListener("change", () => stSet({ ...ST.t, notes: $("tsnotes").checked ? 1 : 0 }));
$("tssee").addEventListener("change", stRender);
$("tsundo").addEventListener("click", () => stStep(ST.past, ST.next));
$("tsredo").addEventListener("click", () => stStep(ST.next, ST.past));
$("tsname").addEventListener("input", () => { ST.t.name = THEME.cleanName($("tsname").value); $("tscode").value = TH2.code(ST.t); stStore.set("theme", TH2.code(ST.t)); });
$("tsname").addEventListener("change", () => { $("tsname").value = ST.t.name; });
$("tsskin").checked = !!stStore.get("skin", false);
$("tsskin").addEventListener("change", () => { stSkin(); if (TS.st) { tlHeads(); tlPaint(); } });
$("tslive").addEventListener("change", () => { ST.live = $("tslive").checked; ST.sent = ""; if (ST.live) stTry(); else if (tlOk()) thrq([4]).catch(() => {}); });
const stMineSave = () => stStore.set("themes", ST.mine.map((m) => TH2.code(m)));
$("tskeep").addEventListener("click", () => { const c = TH2.code(ST.t), i = ST.mine.findIndex((m) => m.name && m.name === ST.t.name); if (i >= 0) ST.mine[i] = TH2.copy(ST.t); else ST.mine.unshift(TH2.copy(ST.t)); ST.from = "mine:" + c; stMineSave(); stRender(); });
$("tsmine").addEventListener("contextmenu", (e) => { const b = e.target.closest("button"); if (!b) return; e.preventDefault(); ST.mine.splice([...$("tsmine").children].indexOf(b), 1); stMineSave(); stRender(); });
$("tsmine").addEventListener("keydown", (e) => { const b = e.target.closest("button"); if (b && e.key === "Delete") { ST.mine.splice([...$("tsmine").children].indexOf(b), 1); stMineSave(); stRender(); } });
$("tscopy").addEventListener("click", async () => { const s = TH2.code(ST.t); try { await navigator.clipboard.writeText(s); } catch (e) { $("tscode").value = s; $("tscode").select(); document.execCommand && document.execCommand("copy"); } stSay("Theme line copied."); });
$("tscode").addEventListener("focus", () => $("tscode").select());
$("tscode").addEventListener("input", () => { const t = TH2.fromCode($("tscode").value); if (t) { stSet(t); stSay("Theme read."); } });
$("tsfile").addEventListener("click", () => downloadBytes(`${ST.t.name || "THEME"}.slooptheme`, new TextEncoder().encode(TH2.code(ST.t) + "\n")));
$("tsload").addEventListener("click", () => $("tsloadf").click());
$("tsloadf").addEventListener("change", async () => { const f = $("tsloadf").files[0]; $("tsloadf").value = ""; const t = f && TH2.fromCode(await f.text()); if (t) stSet(t); else stSay("That file holds no theme."); });
async function stPicture(f) {
  try {
    const b = await createImageBitmap(f), k = 96 / Math.max(b.width, b.height), c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(b.width * k)); c.height = Math.max(1, Math.round(b.height * k));
    const g = c.getContext("2d", { willReadFrequently: true });
    g.drawImage(b, 0, 0, c.width, c.height);
    const t = TH2.fromPicture(g.getImageData(0, 0, c.width, c.height).data);
    if (t) stSet(t); else stSay("No colours found in that picture.");
  } catch (e) { stSay("That picture could not be read."); }
}
$("tspic").addEventListener("click", () => $("tspicf").click());
$("tspicf").addEventListener("change", () => { const f = $("tspicf").files[0]; $("tspicf").value = ""; if (f) stPicture(f); });
["dragover", "dragleave", "drop"].forEach((n) => $("tsdrop").addEventListener(n, (e) => { e.preventDefault(); $("tsdrop").classList.toggle("over", n === "dragover"); if (n === "drop" && e.dataTransfer.files[0]) stPicture(e.dataTransfer.files[0]); }));
function renderTheme() {
  if (tlOk() && dev.dump && ST.dev !== dev) { ST.dev = dev; ST.slots = null; op(stReadSlots); }
  stRender();
}
document.fonts && document.fonts.load('bold 16px "SLOOP Terminus"').then(() => { if (tab === "theme") stRender(); }, () => {});
stSkin();
