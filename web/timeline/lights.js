/* ---- the Lights page (firmware panel.c led_cfg_t, editor_tl.c LEDS) */
const liOk = () => !!dev && !!dev.info && dev.info.proto >= 14;
const lirq = (args, o) => rq([80, args], { timeout: 700, retries: 2, ...o });
const LI = { c: null, now: null, saved: true, past: [], timer: 0, wait: 0, dev: null };
const LIB = ["FX", "SEL", "ENV", "LFO", "EDIT", "GLO", "HOME", "SAVE", "ARP", "SEQ", "PLAY", "REC", "OCT-", "OCT+"];   /* the bits, panel.c B_* */
const LIB_AT = [0, 1, 2, 3, 4, 5, 12, 6, 7, 8, 9, 10, 11, 13];                      /* drawn: the top row, then the rest; OCT at the end of each */
const LI_ALL = 0x3FFF, LI_PR = (1 << 10) | (1 << 11);
const LI_DEF = { lvl: 0, keys: 0, lit: 0, glow: 3, play: 0, idle: 0, notes: 0, flags: 7, btn: LI_ALL, mine: 0 };
const LI_PRE = [
  ["dark room", { lvl: 6, keys: 1, notes: 1 }],
  ["stage", { lvl: 3, keys: 0, notes: 1, play: 1 }],
  ["learn a scale", { lvl: 7, keys: 5, notes: 1 }],
  ["everything", { lvl: 8, keys: 3, notes: 1 }],
  ["low", { lvl: 1, keys: 0, lit: 3, glow: 1, idle: 2 }],
  ["nearly none", { lvl: 0, lit: 3, glow: 0, play: 3, flags: 0, idle: 1 }],
];
const LI_NS = [0, 250, 500, 750, 1000, 1500, 2000, 3000, 4000];
const LI_KEYS = ["none", "the C keys", "white keys", "all keys", "black keys", "the song's scale", "the scale's root", "the ones I pick"];
const LI_SEG = { lit: ["full", "1/2", "1/4", "1/8"], play: ["every beat", "every bar", "stays lit", "dark"], glow: ["off", "faint", "soft", "clear"] };
/* how bright it looks: the eye goes by ratios (a lit LED is on 95 us a frame) */
const liEye = (ns) => (ns <= 0 ? 0 : Math.max(0, Math.min(1, Math.log(ns / 120) / Math.log(95000 / 120))));
const liBits = (r, n) => { let v = 0; for (let i = 0; i < n; i++) v |= r.b() << (7 * i); return v; };
function liState(a) {
  const r = new Reader(a);
  r.b();
  const rc = r.b(), dirty = r.b(), c = {};
  for (const k of ["lvl", "keys", "lit", "glow", "play", "idle", "notes", "flags"]) c[k] = r.b();
  c.btn = liBits(r, 2); c.mine = liBits(r, 4);
  return { rc, dirty, c, now: [0, 1, 2].map(() => ({ btn: liBits(r, 2), keys: liBits(r, 4) })) };
}
const liArgs = (c) => [1, c.lvl, c.keys, c.lit, c.glow, c.play, c.idle, c.notes, c.flags, c.btn & 127, (c.btn >> 7) & 127, c.mine & 127, (c.mine >> 7) & 127, (c.mine >> 14) & 127, (c.mine >> 21) & 127];
function liTake(s, all) {
  LI.now = s.now; LI.saved = !s.dirty;
  if (all || !LI.wait) { const was = JSON.stringify(LI.c); LI.c = s.c; if (JSON.stringify(s.c) !== was) liRender(); }
  liPaint();
}
function liSet(d, merge = "") {
  if (!LI.c) return;
  if (!merge || LI.merge !== merge) { LI.past.push({ ...LI.c }); if (LI.past.length > 60) LI.past.shift(); }
  LI.merge = merge;
  LI.c = { ...LI.c, ...d };
  liRender(); liSend();
}
function liSend() {
  LI.wait++;
  lirq(liArgs(LI.c), { key: "lights", quiet: true }).then((a) => { LI.wait--; liTake(liState(a)); }).catch((e) => { LI.wait--; if (!/superseded|closed/.test(e.message)) $("lisay").textContent = "The FM-1 did not answer."; });
}
async function liPoll() {
  clearTimeout(LI.timer);
  if (tab !== "lights" || !liOk() || !dev.dump) return;
  if (!document.hidden && !LI.wait) { try { const s = liState(await lirq([0], { quiet: true, key: "lipoll" })); if (!LI.wait) liTake(s); } catch (e) { if (!/closed|timeout/.test(e.message)) console.error(e); } }
  LI.timer = setTimeout(liPoll, 90);
}
/* the drawing: the lights as the FM-1 has them now */
function liPaint() {
  const c = LI.c, n = LI.now;
  if (!c || !n) return;
  const full = liEye(95000 / (1 << c.lit)), mark = liEye([0, 1000, 2000, 4000][c.glow] || 4000), back = liEye(LI_NS[c.lvl]);
  const one = (b, f, bit) => { const on = (n[0][f] >> bit) & 1, l = on ? full : 0.8 * ((n[1][f] >> bit) & 1 ? mark : (n[2][f] >> bit) & 1 ? back : 0); b.classList.toggle("lit", l > 0.46); b.classList.toggle("mid", l > 0 && l <= 0.46); b.style.setProperty("--l", l.toFixed(2)); };
  $("libtns").querySelectorAll("button").forEach((b) => one(b, "btn", +b.dataset.i));
  $("likeys").querySelectorAll("button").forEach((b) => one(b, "keys", +b.dataset.i));
  if (c.keys === 5 || c.keys === 6) { const m = liMask(); $("likeys").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(!!((m >> +b.dataset.i) & 1)))); }
  $("lisay").textContent = LI.saved ? "" : "Kept on the FM-1 once it is stopped and quiet.";
}
const liWhite = (k) => ![1, 3, 6, 8, 10].includes((53 + k) % 12);
/* the keys that glow, as a mask: what "the ones I pick" starts from. The scale: as the FM-1 has it now */
function liMask() {
  const c = LI.c, w = (f) => { let m = 0; for (let k = 0; k < 27; k++) if (f(k)) m |= 1 << k; return m; };
  return c.keys === 7 ? c.mine : c.keys === 1 ? w((k) => (53 + k) % 12 === 0) : c.keys === 2 ? w(liWhite) : c.keys === 3 ? w(() => true) : c.keys === 4 ? w((k) => !liWhite(k)) : c.keys >= 5 && LI.now ? LI.now[2].keys | LI.now[1].keys : 0;
}
function liRender() {
  const c = LI.c;
  if (!c) return;
  $("lilvl").value = String(c.lvl); $("lilvlv").textContent = c.lvl ? `${c.lvl} of 8` : "off";
  $("likmode").value = String(c.keys); $("liidle").value = String(c.idle);
  $("liknote").textContent = c.keys && !c.lvl ? "Turn the brightness up to see them." : c.keys === 5 || c.keys === 6 ? "As set with SEL on the FM-1; with no scale set, every key." : "";
  $("linew").querySelectorAll(".seg[data-f]").forEach((g) => g.querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(c[g.dataset.f] === i))));
  $("linotes").checked = !!c.notes;
  $("linew").querySelectorAll("[data-bit]").forEach((x) => { x.checked = !!(c.flags & +x.dataset.bit); });
  const m = liMask();
  $("libtns").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(!!((c.btn >> +b.dataset.i) & 1))));
  $("likeys").querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(!!((m >> +b.dataset.i) & 1))));
  $("liundo").disabled = !LI.past.length;
  liPaint();
}
{
  const NN = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"], W = 100 / 16;
  $("libtns").append(...LIB_AT.map((i) => el("button", { type: "button", "data-i": String(i), title: "Glow or not" }, el("span", { text: LIB[i] }))));
  let w = 0;
  const wh = [], bl = [];
  for (let k = 0; k < 27; k++) {
    const nm = NN[(53 + k) % 12] + Math.floor((53 + k) / 12 - 1), white = liWhite(k), b = el("button", { type: "button", class: white ? "" : "b", "data-i": String(k), "aria-label": nm, style: white ? `left:${w * W}%;width:${W}%` : `left:${w * W - W * 0.3}%;width:${W * 0.6}%` }, el("span", { text: white ? nm : "" }));
    if (white) { w++; wh.push(b); } else bl.push(b);
  }
  $("likeys").append(...wh, ...bl);
  $("lipre").append(...LI_PRE.map(([n, d]) => { const b = el("button", { type: "button", text: n }); b.addEventListener("click", () => liSet({ ...LI_DEF, mine: LI.c ? LI.c.mine : 0, ...d })); return b; }));
  $("likmode").append(...LI_KEYS.map((n, i) => el("option", { value: String(i), text: n })));
  $("liidle").append(...["ever", "1 minute", "5 minutes", "15 minutes", "30 minutes"].map((n, i) => el("option", { value: String(i), text: i ? n : "off" })));
  $("linew").querySelectorAll(".seg[data-f]").forEach((g) => g.append(...LI_SEG[g.dataset.f].map((n, i) => { const b = el("button", { type: "button", text: n }); b.addEventListener("click", () => liSet({ [g.dataset.f]: i })); return b; })));
}
/* a key or a button chosen on a dark panel: the glow comes on, or nothing would show */
const liSeen = () => (LI.c.lvl ? {} : { lvl: 4 });
$("libtns").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && LI.c) { const btn = LI.c.btn ^ (1 << +b.dataset.i); liSet(LI.c.lvl ? { btn } : { btn: 1 << +b.dataset.i, lvl: 4 }); } });
$("likeys").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && LI.c) liSet({ mine: liMask() ^ (1 << +b.dataset.i), keys: 7, ...liSeen() }); });
$("lilvl").addEventListener("input", () => liSet({ lvl: +$("lilvl").value }, "lvl"));
$("lilvl").addEventListener("change", () => { LI.merge = ""; });
$("likmode").addEventListener("change", () => { const k = +$("likmode").value; liSet({ keys: k, ...(k === 7 && !LI.c.mine ? { mine: liMask() } : {}), ...(k ? liSeen() : {}) }); });
$("liidle").addEventListener("change", () => liSet({ idle: +$("liidle").value }));
$("linotes").addEventListener("change", () => liSet({ notes: $("linotes").checked ? 1 : 0 }));
$("linew").querySelectorAll("[data-bit]").forEach((x) => x.addEventListener("change", () => liSet({ flags: x.checked ? LI.c.flags | +x.dataset.bit : LI.c.flags & ~+x.dataset.bit })));
$("linew").querySelectorAll("[data-b]").forEach((b) => b.addEventListener("click", () => liSet({ btn: { all: LI_ALL, play: LI_PR, none: 0 }[b.dataset.b], ...(b.dataset.b === "none" ? {} : liSeen()) })));
$("lireset").addEventListener("click", () => liSet({ ...LI_DEF }));
$("liundo").addEventListener("click", () => { const c = LI.past.pop(); if (!c) return; LI.merge = ""; LI.c = c; liRender(); liSend(); });
function liShow() {
  document.body.classList.toggle("liold", !!dev && !!dev.dump && !liOk());
  if (tab !== "lights" || !liOk() || !dev.dump) return;
  if (LI.dev !== dev) Object.assign(LI, { dev, c: null, now: null, past: [], wait: 0, merge: "" });
  liPoll();
}

/* ---- the backup: the song, the themes and the lights go in the same file (SLOOP's own editor reads the rest) */
async function tlBackup(arc) {
  if (!tlOk()) return arc;
  const o = { version: 1, song: null, themes: [], lights: null };
  try { const { img, more } = await tlImage(); o.song = { crc: crc32(img), image: b64enc(img), ...(more ? { moreCrc: crc32(more), more: b64enc(more) } : {}) }; } catch (e) { if (e.message !== TLRC[5]) throw e; o.nosong = true; } finally { tlProg(null); }
  const r = new Reader(await thrq([0]));
  r.b();
  const n = r.b();
  r.b();
  for (let k = 0; k < n; k++) { const used = r.b(); r.s(); o.themes.push(used ? k : null); }
  for (let k = 0; k < n; k++) if (o.themes[k] !== null) o.themes[k] = b64enc(Uint8Array.from(unpack7((await thrq([1, k])).slice(3))));
  if (liOk()) o.lights = liState(await lirq([0])).c;
  arc.timeline = o;
  return arc;
}
function tlBackupCheck(file) {
  const o = file.timeline;
  if (o && o.song) { const img = b64dec(o.song.image || ""); if (crc32(img) !== o.song.crc || (o.song.more && crc32(b64dec(o.song.more)) !== o.song.moreCrc)) throw new BackupError("bkBad", "the song is damaged"); }
}
async function tlRestore(file) {
  const o = file.timeline;
  if (!tlOk() || !o) return;
  /* the lights first: a theme written writes them too (themes.c thb_write), so they are kept when this ends */
  if (o.lights && liOk()) { const s = liState(await lirq(liArgs(o.lights))); if (s.rc) throw new BackupError("bkWrite", `lights rc ${s.rc}`); }
  for (let k = 0; k < (o.themes || []).length; k++) {
    const a = await thrq([2, k, ...(o.themes[k] ? pack7(b64dec(o.themes[k])) : [])], { timeout: 2500, retries: 0 });
    if (a[1]) throw new BackupError("bkWrite", `theme ${k + 1} rc ${a[1]}`);
  }
  if (o.song) { try { await tlSend(b64dec(o.song.image), o.song.more ? b64dec(o.song.more) : null); } finally { tlProg(null); } }
  TS.dev = null; ST.dev = null; LI.dev = null;      /* (read again) */
}
