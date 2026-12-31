/* ---- PAW tester: fourteen checks of the firmware on a real FM-1, over USB. It plays and records with MIDI notes, reads the song back
   with the editor protocol, times the notes the FM-1 sends (MIDI OUT: SEQ, CLOCK out), and listens to its USB audio.
   The song that was on the FM-1 is kept first (a file, and this browser) and put back after each run. */
const G = /*IDS*/{}, SONGS = /*SONGS*/{}, PICS = /*PICS*/{};
const now = () => performance.now(), nap = (ms) => new Promise((r) => setTimeout(r, ms));
const vv = (a, i) => v14dec(a[i], a[i + 1]);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const med = (a) => { const b = [...a].sort((x, y) => x - y); return b.length ? b[b.length >> 1] : NaN; };
let D = null;                                         /* the FM-1: {link, input, output, info} */
let access = null, running = false, stopped = false, mine = null, dirty = false, EV = [];
class Stopped extends Error {}
const live = () => { if (stopped) throw new Stopped("Stopped."); if (!D) throw new Error("The FM-1 was unplugged or switched off."); };
const until = async (t) => { while (now() < t) { live(); await nap(Math.min(60, Math.max(1, t - now()))); } live(); };
const say = (s, bad) => { $("say").textContent = s; $("say").className = bad ? "bad" : ""; };

/* ---- talking to it */
const rq = (r, o) => { live(); return D.link.request(r, o); };
const tlq = (a, o) => rq([TLP.TL, a], o);
const RC = { 1: "The FM-1 did not understand a request.", 2: "The FM-1 refused the song.", 3: "The song was still playing.", 4: "The FM-1's memory could not be written.",
  5: "The sample slot USR4 holds samples from SLOOP. PAW keeps its song there. Save those samples with the companion, erase USR4, then test again." };
const state = (a) => ({ playing: !!(a[1] & 1), rec: !!(a[1] & 2), armed: !!(a[1] & 4), cur: vv(a, 2), bar: vv(a, 4), pos: a[6], end: vv(a, 7), sel: a[12], undo: a[17], add: a[24] || 0, late: a.length >= 29 ? vv(a, 25) : null, worst: a.length >= 29 ? vv(a, 27) : 0, sig: tlSigOf(a[24] || 0),
  tracks: [0, 1, 2, 3, ...[0, 1, 2, 3].filter((k) => ((a[24] || 0) >> k) & 1).map((k) => k + 4)] });
const tl = async (...a) => { const s = state(await tlq(a)); TLB.S = tlSteps(s.sig); return s; };
const setG = (id, v) => rq([CMD.SET, [1, id, ...v14enc(v)]]);
const getG = async (id) => { const a = await rq([CMD.GET, [1, id]]); return vv(a, 2); };
const load1 = async () => (await rq([CMD.LIVE, [0, 0]]))[14];
const undo = () => rq([CMD.LIVE, [5, 0]]);
async function halt() {
  for (let k = 0; k < 40; k++) {
    const s = await tl(0);
    if (!s.playing && !s.armed) return s;
    if (s.rec || (s.armed && !s.playing)) await rq([CMD.LIVE, [4, 0]]); else await rq([CMD.LIVE, [1, 0]]);
    await nap(60);
  }
  throw new Error("The FM-1 did not stop.");
}
async function cells(t) {
  const a = await tlq([1, t], { timeout: 800 }), o = [];
  for (let b = 0; b < TLP.BARS; b++) { const v = a[2 + 2 * b] | (a[3 + 2 * b] << 7); o.push({ h: v & 1023, in: (v >> 10) & 1, st: (v >> 11) & 1 }); }
  return o;
}
const block = async (h) => (h ? unpack7((await tlq([2, ...v14enc(h)], { timeout: 800 })).slice(3)) : new Uint8Array(0));
/* tracks as they are now: {cells, clips, bars(t, a, n)}: their notes */
async function look(ts) {
  const c = [], m = new Map();
  for (const t of ts) { c[t] = await cells(t); for (const x of c[t]) if (x.in && x.h && !m.has(x.h)) m.set(x.h, await block(x.h)); }
  const bar = (t, b) => TLB.decode(c[t][b] && c[t][b].in ? m.get(c[t][b].h) : null, t === 3);
  return { c, m, bar, clips: (t) => tlClips([c[t]]).map((x) => ({ a: x.a, n: x.n })), notes: (t, a, n) => TLB.notes(Array.from({ length: n }, (_, k) => bar(t, a + k))),
    raw: (t, a, n) => JSON.stringify(Array.from({ length: n }, (_, k) => [c[t][a + k].in, ...(m.get(c[t][a + k].h) || [])])) };
}
async function putBar(t, b, o, sess = 1) {
  const a = await tlq([9, t, ...v14enc(b), sess, ...pack7(Uint8Array.from(TLB.encode(o, t === 3)))]);
  if (a[1]) throw new Error("A bar of notes could not be written.");
}
const clip = (t, b, n) => tl(11, t, ...v14enc(b), ...v14enc(n));
const loop = (a, n) => tl(7, ...v14enc(a), ...v14enc(n), 1);
const cursor = (t, b) => tl(5, t, ...v14enc(b));
const put = (t, a, n, notes) => (async () => { const bars = TLB.write(Array.from({ length: n }, () => TLB.empty(false)), notes.map((x) => ({ lvl: 0, rat: 0, vel: 100, ...x })), false); for (let k = 0; k < n; k++) await putBar(t, a + k, bars[k]); })();
async function kicks(a, n) { for (let b = 0; b < n; b++) { const o = TLB.empty(true); for (let s = 0; s < TLB.S; s += 4) TLB.drum.set(o.steps[s], s % 8 ? 2 : 0, true); await putBar(3, a + b, o); } }
const setLevel0 = async (t) => { await cursor(t, 0); await rq([CMD.SET, [0, G.P_LEVEL, ...v14enc(0)]]); };

/* ---- songs, to and from it */
async function songRead(save = true, prog = () => {}) {
  if (save) { const a = await tlq([13], { timeout: 8000, retries: 0 }); if (a[1]) throw new Error(RC[a[1]] || RC[4]); }
  const out = [], more = [], st = await tl(0);
  let total = 1;
  while (out.length < total) {
    const a = await tlq([14, ...u21(out.length)], { timeout: 1500 }), d = unpack7(a.slice(8));
    if (a[1] || !d.length || r21(a, 2) !== out.length) throw new Error("The song could not be read from the FM-1.");
    total = r21(a, 5); out.push(...d); prog(out.length / total);
  }
  while (st.tracks.length > 4 && more.length < TLP.XMETA) {
    const a = await tlq([14, ...u21(TLP.XOFF + more.length)], { timeout: 1500 }), d = unpack7(a.slice(8));
    if (a[1] || !d.length) throw new Error("The added tracks could not be read from the FM-1.");
    more.push(...d);
  }
  return { img: Uint8Array.from(out), more: more.length ? Uint8Array.from(more) : null, bars: st.end, tracks: st.tracks.length };
}
async function songSend({ img, more }) {
  const words = (img.length - TLP.META) / 4, ok = (a) => { if (a[1]) throw new Error(RC[a[1]] || RC[4]); };
  await halt();
  ok(await tlq([15, ...v14enc(words), ...(more ? [1] : [])], { timeout: 8000, retries: 0 }));
  for (let o = 0; o < img.length; o += 256) ok(await tlq([16, ...u21(o), ...pack7(img.subarray(o, o + 256))], { timeout: 1500 }));
  for (let o = 0; more && o < more.length; o += 256) ok(await tlq([16, ...u21(TLP.XOFF + o), ...pack7(more.subarray(o, o + 256))], { timeout: 1500 }));
  ok(await tlq([17, ...u35(crc32(img.subarray(0, TLP.META))), ...u35(crc32(img.subarray(TLP.META))), ...v14enc(words), ...(more ? u35(crc32(more)) : [])], { timeout: 8000, retries: 0 }));
  await nap(120); await tl(0);
}
const same = (a, b) => !!a === !!b && (!a || (a.length === b.length && a.every((x, i) => x === b[i])));
const KEEP = "paw-tester";
const keep = {                                        /* (a browser that keeps nothing: the file is there) */
  get() { try { const j = JSON.parse(localStorage.getItem(KEEP)); return j && { img: b64dec(j.img), more: j.more ? b64dec(j.more) : null, set: j.set, dirty: j.dirty }; } catch (e) { return null; } },
  put(d) { try { localStorage.setItem(KEEP, JSON.stringify({ img: b64enc(mine.img), more: mine.more ? b64enc(mine.more) : null, set: mine.set, dirty: d })); } catch (e) { /* the file */ } },
};
const SET = ["MIDI", "SYNC", "ROUTE", "CH1", "CH2", "CH3", "DRCH", "OTHER", "FXCH", "RMCH", "CLKOUT"];   /* the FM-1's own settings: the song does not have them */
const WANT = { MIDI: 1, SYNC: 0, ROUTE: 0, CH1: 1, CH2: 2, CH3: 3, DRCH: 10, OTHER: 0, FXCH: 0, RMCH: 0, CLKOUT: 1 };
const stamp = () => new Date().toISOString().slice(0, 16).replace("T", " ").replace(":", ".");
function file(name, data, type = "application/json") {
  const a = document.createElement("a"); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type })); a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
async function backup() {
  await halt();
  const s = await songRead();
  mine = { ...s, set: {} };
  for (const k of SET) mine.set[k] = await getG(G[k]);
  file(`FM-1 song before testing ${stamp()}.paw`, JSON.stringify({ format: "sloop-timeline-song", version: 1, bars: s.bars, crc: crc32(s.img), image: b64enc(s.img), ...(s.more ? { tracks: s.tracks, moreCrc: crc32(s.more), more: b64enc(s.more) } : {}) }));   /* (the companion opens it) */
  keep.put(false);
}
async function testSong(name) {
  if (!dirty) { dirty = true; keep.put(true); }
  for (const k of SET) await setG(G[k], WANT[k]);     /* (each time: it may have been switched off since) */
  const s = SONGS[name]; await songSend({ img: b64dec(s.img), more: s.more ? b64dec(s.more) : null });
}
async function giveBack() {
  if (!mine) return true;
  await halt();
  for (const k of SET) if (WANT[k] !== mine.set[k]) await setG(G[k], mine.set[k]);      /* (first: the FM-1 saves by itself, its settings too) */
  await songSend(mine);
  const s = await songRead(false);
  if (!same(s.img, mine.img) || !same(s.more, mine.more)) { const d = []; for (let i = 0; i < Math.max(s.img.length, mine.img.length); i++) if (s.img[i] !== mine.img[i]) d.push(`${i}: ${mine.img[i]} > ${s.img[i]}`); console.warn(`the song differs (${mine.img.length}, ${s.img.length} bytes): ${d.slice(0, 12).join(", ")}`); return false; }
  dirty = false; keep.put(false);
  return true;
}

/* ---- notes, with their times */
const send = (t, ...b) => { if (D) D.output.send(b, t); };
const hold = (ch, note, from, to, vel = 100) => { send(from, 0x90 | ch, note, vel); send(to, 0x80 | ch, note, 0); };
/* it plays from bar b: the time its first step sounded */
async function play(b = 0) {
  await halt(); EV = [];
  await tl(10, ...v14enc(b));
  for (const t = now(); now() - t < 3000; await nap(5)) { live(); const s = EV.find((e) => e.d[0] === 0xFA); if (s) return s.t; }
  throw new Error("The FM-1 did not send its start over USB.");
}
const ons = (ch, a = 0, b = Infinity) => EV.filter((e) => e.d[0] === (0x90 | ch) && e.d[2] && e.t >= a && e.t < b);
const offOf = (on) => { const i = EV.indexOf(on), ch = on.d[0] & 15; return EV.slice(i + 1).find((e) => e.d[1] === on.d[1] && (e.d[0] === (0x80 | ch) || (e.d[0] === (0x90 | ch) && !e.d[2]))); };
const LATE = 11;                             /* a player hears the loop this late (ms), and plays to it; the FM-1 allows for it (seq.c REC_LAT) */
const stepMs = (bpm) => 15000 / bpm;
/* a take over a loop that already plays, as a player does it: one pass to listen, REC, `passes` passes, REC again.
   notes(p): the notes of pass p, [{at, len, note}] in steps from its start. -> when the pass after the take starts */
async function take(track, bars, passes, notes, st = stepMs(120)) {
  await loop(0, bars); await cursor(track, 0);
  const T = await play(0), P = bars * TLB.S * st;
  for (let p = 0; p < passes; p++) for (const n of notes(p)) hold(track, n.note, T + LATE + (p + 1) * P + n.at * st, T + LATE + (p + 1) * P + (n.at + n.len) * st);
  await until(T + P * 0.6);
  await rq([CMD.LIVE, [4, 0]]);
  if (!(await tl(0)).rec) throw new Error("The FM-1 did not start recording.");
  await until(T + P * (passes + 1) + st * 4);
  await rq([CMD.LIVE, [4, 0]]);
  if ((await tl(0)).rec) throw new Error("The FM-1 did not stop recording.");
  return { T, P, st, next: T + P * (passes + 2) };
}

/* ---- its sound over USB. Late sound shows as a sample held for a millisecond or more (firmware usb.c uac_packet); a hole of exact
   silence is the computer's: its browser missed a buffer (pc) */
class Ear {
  constructor(rate) { this.rate = rate; this.n = 0; this.run = 0; this.e = 0; this.before = 0; this.wait = null; this.gaps = []; this.lastL = 0; this.lastR = 0; this.kept = null; this.room = 0; this.peak = 0; this.sum = 0; this.cnt = 0; }
  start(sec) { this.n = 0; this.run = 0; this.gaps = []; this.wait = null; this.kept = []; this.room = Math.floor(sec * this.rate); this.peak = 0; this.sum = 0; this.cnt = 0; this.t0 = now(); }
  feed(p) {                                           /* left, right, left, .. */
    if (!this.kept) return;
    const k = 1 / (0.01 * this.rate), lo = 0.004;
    for (let i = 0; i < p.length; i += 2) {
      const l = p[i], r = p[i + 1], m = (l + r) / 2, a = Math.abs(m);
      if (Math.abs(l - this.lastL) < 2e-5 && Math.abs(r - this.lastR) < 2e-5) { if (!this.run++) this.before = this.e; }
      else {
        if (this.run >= this.rate * 0.0009 && this.run < this.rate * 0.4 && this.before > lo * lo) this.wait = { pc: Math.abs(this.lastL) < 1e-6 && Math.abs(this.lastR) < 1e-6, at: this.n / this.rate, ms: this.run / this.rate * 1000, till: this.n + Math.floor(0.03 * this.rate) };
        this.run = 0;
      }
      this.e += (m * m - this.e) * k;
      if (this.wait && this.n >= this.wait.till) { if (this.e > lo * lo) this.gaps.push(this.wait); this.wait = null; }   /* (sound before and after: not the end of a note) */
      if (a > this.peak) this.peak = a;
      this.sum += m * m; this.cnt++; this.n++;
      this.lastL = l; this.lastR = r;
    }
    if (this.room > 0) { const q = new Float32Array(p.length / 2); for (let i = 0; i < q.length; i++) q[i] = (p[2 * i] + p[2 * i + 1]) / 2; this.kept.push(q); this.room -= q.length; }
  }
  stop() { const n = this.kept.reduce((s, q) => s + q.length, 0), o = new Float32Array(n); let k = 0; for (const q of this.kept) { o.set(q, k); k += q.length; } this.kept = null; return { x: o, rate: this.rate, gaps: this.gaps.filter((g) => !g.pc), pc: this.gaps.filter((g) => g.pc).length, peak: this.peak, rms: Math.sqrt(this.sum / Math.max(1, this.cnt)), sec: this.n / this.rate }; }
}
/* the clicks of the metronome in x: [{at (s), hz, amp}] */
function beeps(x, rate) {
  const o = [], w = Math.floor(rate * 0.012);
  let top = 0;
  for (const v of x) if (Math.abs(v) > top) top = Math.abs(v);
  if (top < 0.002) return o;
  for (let i = 0; i < x.length - w; i++) {
    if (Math.abs(x[i]) < top * 0.12) continue;
    let z = 0, amp = 0, first = -1, last = -1;
    for (let k = i + 1; k < i + w; k++) { if (x[k - 1] < 0 && x[k] >= 0) { const f = k - x[k] / (x[k] - x[k - 1]); if (first < 0) first = f; last = f; z++; } if (Math.abs(x[k]) > amp) amp = Math.abs(x[k]); }
    if (z > 3) o.push({ at: i / rate, hz: (z - 1) * rate / (last - first), amp });
    i += Math.floor(rate * 0.09);
  }
  return o;
}
/* how loud, 100 times a second (dB) */
const loud = (x, rate) => { const w = rate / 100, n = Math.floor(x.length / w), o = new Float32Array(n); for (let k = 0; k < n; k++) { let s = 0; const a = Math.floor(k * w), b = Math.floor((k + 1) * w); for (let i = a; i < b; i++) s += x[i] * x[i]; o[k] = 10 * Math.log10(s / (b - a) + 1e-7); } return o; };
/* is y (the FM-1) the same music as x (the file)? the best fit of the two loudness curves: r 1 is the same */
function fit(x, y, rx, ry) {
  const a = loud(x, rx), b = loud(y, ry), n = Math.min(b.length - 150, 1500);
  let best = { r: -1, lag: 0 };
  if (n < 300) return best;
  const from = 120;                                   /* (leave the start out: it may have begun late) */
  for (let lag = -from; lag < 400 && lag + from + n < a.length; lag++) {
    let sa = 0, sb = 0, aa = 0, bb = 0, ab = 0;
    for (let k = 0; k < n; k++) { const p = a[from + lag + k], q = b[from + k]; sa += p; sb += q; aa += p * p; bb += q * q; ab += p * q; }
    const r = (ab - sa * sb / n) / Math.sqrt(Math.max(1e-9, (aa - sa * sa / n) * (bb - sb * sb / n)));
    if (r > best.r) best = { r, lag };
  }
  return best;
}
const EAR_NAME = /felucca|sloop|fm-?1|\bpaw\b|1209:0001/i;
const HEAR = { ear: null, name: "", stream: null, ctx: null };
const CAP = `class Cap extends AudioWorkletProcessor { constructor() { super(); this.b = new Float32Array(4096); this.k = 0; }
  process(i) { const l = i[0][0], r = i[0][1] || l; if (l) for (let n = 0; n < l.length; n++) { this.b[this.k++] = l[n]; this.b[this.k++] = r[n]; if (this.k === 4096) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(4096); this.k = 0; } } return true; } }
registerProcessor("cap", Cap);`;
function deaf() { if (HEAR.stream) HEAR.stream.getTracks().forEach((t) => t.stop()); if (HEAR.ctx) HEAR.ctx.close().catch(() => {}); HEAR.ear = HEAR.stream = HEAR.ctx = null; }
async function listen() {
  const M = navigator.mediaDevices;
  if (!M || !M.getUserMedia) throw new Error("This browser can't listen over USB.");
  deaf();
  (await M.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());   /* (the inputs have no names before) */
  const d = (await M.enumerateDevices()).find((x) => x.kind === "audioinput" && EAR_NAME.test(x.label) && !/^(default|communications)$/.test(x.deviceId));
  if (!d) throw new Error("The FM-1 is not in this computer's list of sound inputs.");
  HEAR.stream = await M.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 }, sampleRate: { ideal: 44100 } } });
  HEAR.ctx = new AudioContext({ sampleRate: 44100 }); await HEAR.ctx.resume();
  const quiet = HEAR.ctx.createGain(), ear = new Ear(HEAR.ctx.sampleRate); quiet.gain.value = 0;
  let node;
  try {                                               /* (a data: address: a page opened from disk can't load a blob: there) */
    await HEAR.ctx.audioWorklet.addModule("data:text/javascript," + encodeURIComponent(CAP));
    node = new AudioWorkletNode(HEAR.ctx, "cap", { channelCount: 2, channelCountMode: "explicit" }); node.port.onmessage = (e) => ear.feed(e.data);
  } catch (x) {
    node = HEAR.ctx.createScriptProcessor(4096, 2, 2);
    node.onaudioprocess = (e) => { const l = e.inputBuffer.getChannelData(0), r = e.inputBuffer.getChannelData(1), o = new Float32Array(l.length * 2); for (let i = 0; i < l.length; i++) { o[2 * i] = l[i]; o[2 * i + 1] = r[i]; } ear.feed(o); };
  }
  HEAR.node = node; HEAR.ctx.createMediaStreamSource(HEAR.stream).connect(node).connect(quiet).connect(HEAR.ctx.destination);
  HEAR.stream.getTracks()[0].addEventListener("ended", () => { deaf(); $("earsay").textContent = "The FM-1 stopped sending sound, as it does when it is switched off. Press the button to listen again."; $("ear").hidden = false; });
  HEAR.ear = ear; HEAR.name = d.label;
}

/* ---- the page */
const CHECKS = [];
const check = (name, what, run) => CHECKS.push({ name, what, run, st: "none", got: [] });
const WORD = { none: "Not run yet", run: "Running", pass: "Passed", fail: "Problem", skip: "Skipped", part: "Not measured" };
const el = (tag, o = {}, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) if (k === "text") e.textContent = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v); e.append(...kids); return e; };
function draw() {
  $("list").replaceChildren(...CHECKS.map((c, i) => {
    c.box = el("div", { class: "got" }, ...c.got.map((t) => el("p", { text: t })));
    return el("li", { "data-st": c.st, "data-i": i }, el("span", { class: "no", text: String(i + 1) }), el("div", {}, el("h3", { text: c.name }), el("p", { class: "what", text: c.what })),
      el("div", { class: "end" }, el("span", { class: "st", text: WORD[c.st] }), ...(c.st === "run" ? [] : [el("button", { class: "one", text: c.st === "none" ? "Run" : "Run again", "aria-label": `Run check ${i + 1}: ${c.name}`, onclick: () => go([i]), ...(running ? { disabled: "" } : {}) })])), c.box);
  }));
  $("all").hidden = $("new").hidden = running; $("stop").hidden = !running; $("mins").disabled = running; $("ear").disabled = running;
}
/* a question in the check's own row -> the button pressed */
function ask(c, text, buttons, { img, live: txt, note } = {}) {
  let over; const line = el("p", { class: "live", text: txt || "" });
  const box = el("div", { class: "ask", role: "group", "aria-label": "Question" }, el("p", { text }), ...(img && PICS[img] ? [el("img", { src: PICS[img], alt: "What the FM-1's screen should show" })] : []), ...(txt != null ? [line] : []),
    el("div", { class: "row" }, ...buttons.map((b, k) => el("button", { text: b, ...(k ? {} : { class: "main" }), onclick: () => over(b) }))), ...(note ? [el("p", { class: "dim", text: note })] : []));
  c.box.after(box); box.scrollIntoView({ block: "center", behavior: "smooth" });
  const done = new Promise((r) => { over = (b) => { box.remove(); r(b); }; }), iv = setInterval(() => { if (stopped) { clearInterval(iv); over(""); } }, 100);
  done.then(() => clearInterval(iv));
  return { done, line: (s) => { line.textContent = s; }, close: () => over("") };
}
async function yes(c, text, o) { const a = await ask(c, text, ["Yes", "No", "Skip"], o).done; if (stopped) throw new Stopped("Stopped."); return a === "Yes" ? true : a === "No" ? false : null; }
const note = (c, s) => { c.got.push(s); c.box.append(el("p", { text: s })); };
function bar(c, f, s) {
  if (!c.pr) { c.pr = el("progress", { max: 1 }); c.ps = el("p", {}); c.box.append(c.ps, c.pr); }
  c.pr.value = f; c.ps.textContent = s;
  if (f >= 1) { c.pr.remove(); c.ps.remove(); c.pr = null; }
}
async function go(list) {
  if (running || !D) return;
  running = true; stopped = false;
  for (const i of list) { CHECKS[i].st = "none"; CHECKS[i].got = []; }
  $("end").hidden = true; draw();
  let lock = null; try { lock = await navigator.wakeLock.request("screen"); } catch (e) { /* (the computer may sleep) */ }
  for (const i of list) {
    const c = CHECKS[i];
    if (stopped) break;
    c.st = "run"; c.pr = null; draw(); say("");
    $("list").children[i].scrollIntoView({ block: "center", behavior: "smooth" });
    let st, err = "";
    try { st = await c.run(c); } catch (e) { st = e instanceof Stopped ? "skip" : "fail"; err = e instanceof Stopped ? "Stopped." : /^timeout/.test(e.message) ? "The FM-1 stopped answering." : e.message; if (!(e instanceof Stopped)) console.warn(e); }
    c.st = st || "part"; if (err) c.got.push(err);
    if (err && !stopped && !D && !(await back(c, "Switch the FM-1 on and plug it in. The tester goes on by itself.").catch(() => false))) { draw(); break; }
    draw();
  }
  stopped = false;
  if (dirty && D) {
    say("Putting your song back...");
    try { say(await giveBack() ? "Your song is back on the FM-1, exactly as it was." : "Your song was put back, but it reads differently now. Open the file you saved in the companion.", false); }
    catch (e) { say(`Your song could not be put back: ${e.message} Connect again, or open the file you saved in the companion.`, true); }
  }
  if (lock) lock.release().catch(() => {});
  running = false; draw(); finish();
}
function reportText() {
  const L = [`PAW tester report, ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC`, `Firmware: ${mine ? mine.version : "?"} (protocol ${mine ? mine.proto : "?"})`, `Browser: ${navigator.userAgent}`, `USB audio: ${HEAR.name || "not used"}`, `Song put back: ${dirty ? "NO" : "yes"}`, ""];
  CHECKS.forEach((c, i) => { L.push(`${i + 1}. ${WORD[c.st].toUpperCase()}  ${c.name}`); for (const g of c.got) L.push(`   ${g}`); });
  return L.join("\n");
}
function finish() {
  const n = (s) => CHECKS.filter((c) => c.st === s).length, bad = n("fail"), ran = CHECKS.length - n("none");
  $("endhead").textContent = bad ? `${plural(bad, "check")} found a problem` : n("pass") === CHECKS.length ? "All fourteen checks passed" : `${n("pass")} of ${ran} passed, no problems found`;
  $("endsay").textContent = $("say").textContent; $("report").textContent = reportText(); $("end").hidden = false;
  $("end").scrollIntoView({ block: "nearest", behavior: "smooth" });
}

/* ---- the checks (11 to 14: PAW 1.4.3, recording pads) */
check("The update and your song", "The version on the FM-1, and the song that was already on it.", async (c) => {
  const s = await tl(0), v = await look(s.tracks);
  let clips = 0, notes = 0, first = 999;
  for (const t of s.tracks) for (const k of v.clips(t)) { clips++; first = Math.min(first, k.a); if (t !== 3) notes += v.notes(t, k.a, k.n).length; else for (let b = 0; b < k.n; b++) for (const x of v.bar(3, k.a + b).steps) for (let l = 0; l < 16; l++) notes += TLB.drum.has(x, l); }
  note(c, `${mine.version}. Your song: ${plural(s.end, "bar")}, ${plural(s.tracks.length, "track")}, ${plural(clips, "clip")}, ${plural(notes, "note")}, in ${TLP.SIGS[s.sig].join("/")}.`);
  const right = /PAW 1\.4\.3\b/.test(mine.version);
  if (!right) note(c, "This is not PAW 1.4.3. Install it, then run the checks again.");
  if (!notes) { note(c, "The song on the FM-1 is empty, so there is nothing to compare. Open an older song in the companion and run this check again."); return right ? "part" : "fail"; }
  await tl(10, ...v14enc(first));
  const a = await yes(c, "Your song is playing on the FM-1. Does it sound the way it did before the update?"); await halt();
  if (a != null) note(c, a ? "It sounds as before." : "It sounds different than before.");
  return !right || a === false ? "fail" : a ? "pass" : "part";
});

check("A held note over a bar line", "Records one long note on track 1 while drums loop, and reads it back.", async (c) => {
  await testSong("blank"); await kicks(0, 4);
  await take(0, 4, 1, () => [{ at: 8, len: 32, note: 60 }]);
  await halt();
  const got = (await look([0])).notes(0, 0, 4), n = got[0], ok = got.length === 1 && n.note === 60 && Math.abs(n.at - 8) <= 1 && Math.abs(n.len - 32) <= 2;
  note(c, got.length === 1 ? `Played from step 9 for 32 steps. Recorded from step ${n.at + 1} for ${n.len}.` : `Played one note. The FM-1 has ${got.length}.`);
  await cursor(0, 0);
  const a = await yes(c, "Look at the FM-1. Press HOME if you don't see the timeline. On track 1, is the long note one straight line at the same height all the way?", { img: "held", note: "It should look like this picture. Your colors may differ." });
  if (a != null) note(c, a ? "The line is straight on the screen." : "The line jumps to another height on the screen.");
  return !ok || a === false ? "fail" : a ? "pass" : "part";
});

check("Holding a key past the end of the loop", "Holds a note over the loop point, plays another one right after it, and looks for notes nobody played.", async (c) => {
  await testSong("blank"); await kicks(0, 4);
  const mine2 = [[60, 62], [2, 65]], near = (s, n) => mine2.some(([a, k]) => Math.abs(s - a) <= 1 && (n == null || n === k));
  const q = await take(1, 4, 2, (p) => [{ at: 60, len: 9, note: 62 }, ...(p ? [{ at: 2, len: 2, note: 65 }] : [])]);
  await until(q.next + q.P - 40);
  const heard = ons(1, q.next - q.st * 0.5, q.next + q.P - q.st * 0.5).map((e) => [Math.round((e.t - q.next) / q.st), e.d[1]]);
  await halt();
  const v = await look([1]), got = v.notes(1, 0, 4), odd = new Set([...got.filter((n) => !near(n.at, n.note)).map((n) => n.at), ...heard.filter(([s, n]) => !near(s, n)).map((x) => x[0])]);
  /* the first bar's steps before anything starts there: a held note's end that has no beginning */
  for (let k = 0; k < 64; k++) { const B = v.bar(1, k >> 4).steps[k & 15].b; if (B[5] === TLB.NOTE && B[4] && !((B[6] >> 3) & 15)) break; if (B[5] === TLB.TIE || (B[5] === TLB.NOTE && B[4])) { odd.add(k); if (B[5] === TLB.NOTE) break; } }
  const all = mine2.every(([a, k]) => got.some((n) => n.note === k && Math.abs(n.at - a) <= 1) && heard.some(([s, n]) => n === k && Math.abs(s - a) <= 1));
  note(c, odd.size ? `Something nobody played is at ${[...odd].sort((x, y) => x - y).map((s) => `bar ${(s >> 4) + 1} step ${(s & 15) + 1}`).join(", ")}.` : all ? "The loop has the two notes that were played and nothing else." : "A note that was played is missing.");
  return all && !odd.size ? "pass" : "fail";
});

check("Quick notes", "Records short and long taps, plays them back and times them.", async (c) => {
  const LEN = [90, 110, 140, 170, 220, 260, 340, 400, 100, 130, 160, 205, 240, 290, 360, 470];
  await testSong("blank"); await kicks(0, 4);
  const st = stepMs(120), q = await take(0, 4, 1, () => LEN.map((ms, k) => ({ at: k * 4, len: ms / st, note: 60 + (k % 5) })));
  await until(q.next + q.P + 200);
  const on = ons(0, q.next - st, q.next + q.P - st * 0.5), r = [];
  LEN.forEach((ms, k) => { const e = on.find((x) => Math.abs((x.t - q.next) / st - k * 4) < 1.5 && x.d[1] === 60 + (k % 5)), f = e && offOf(e); if (f) r.push({ ms, got: f.t - e.t, k: (f.t - e.t) / ms }); });
  await halt();
  const cut = r.filter((x) => x.ms <= 130), long = r.filter((x) => x.ms > 200), m = med(cut.map((x) => x.k)), far = Math.max(0, ...long.map((x) => Math.abs(x.got - x.ms)));
  note(c, `${r.length} of ${LEN.length} taps came back. Quick taps of about 110 ms last ${Math.round(med(cut.map((x) => x.got)))} ms. Longer ones are at most ${Math.round(far)} ms off, and half a step is ${st / 2} ms.`);
  if (m < 0.72) note(c, "Quick taps are cut short. This is the blip sound from the Reddit report.");
  return r.length === LEN.length && m >= 0.72 && far <= st / 2 + 12 ? "pass" : "fail";
});

/* a silent track with one note at the start of every bar tells where the bars are */
async function markers(sig, n) {
  await testSong("blank");
  if (sig !== 2) { const s = await tl(22, sig); if (s.sig !== sig) throw new Error("This firmware has no time signatures."); }
  await setLevel0(0);
  for (let b = 0; b < n; b++) await put(0, b, 1, [{ at: 0, len: 1, note: 60 + b }]);
}
check("Time signatures and the click", "Plays 3/4, 7/8 and 5/4 with the click on, and measures the bars.", async (c) => {
  let ok = true, ears = false;
  for (const sig of [1, 6, 3]) {
    const [num, den] = TLP.SIGS[sig], nm = `${num}/${den}`;
    await markers(sig, 2); await setG(G.CLICK, 2); await loop(0, 2);
    const st = stepMs(120), P = TLB.S * st;
    if (HEAR.ear) HEAR.ear.start(12);
    const T = await play(0);
    bar(c, 0.5, `Playing ${nm}`);
    await until(T + P * 5.5);
    const at = ons(0).map((e) => e.t), d = at.slice(1).map((x, k) => x - at[k]), good = d.length >= 4 && d.every((x) => Math.abs(x - P) < 9);
    let line = `${nm}: a bar lasts ${Math.round(med(d))} ms, it should be ${Math.round(P)} ms.`;
    if (HEAR.ear) {
      await halt(); const h = HEAR.ear.stop(), b = beeps(h.x, h.rate), hi = b.map((x) => x.hz > 1300), a1 = hi.indexOf(true);
      if (b.length < 6 || a1 < 0) ears = true;
      else {
        const w = b.slice(a1, a1 + Math.floor((b.length - a1) / num) * num).map((x) => x.hz > 1300), fine = w.length >= num * 2 && w.every((x, k) => x === (k % num === 0));
        line += fine ? ` The click plays ${num} beats with the high one first.` : ` The click has its high beat in the wrong place.`;
        ok = ok && fine;
      }
    }
    if (!HEAR.ear || ears) {
      const T2 = HEAR.ear ? await play(0) : T; void T2;
      const a = await yes(c, `The FM-1 is clicking in ${nm}. Do you count ${num} clicks, with the first one higher than the others?`);
      if (a != null) line += a ? " The click is right by ear." : " The click is wrong by ear."; else line += " The click was not checked.";
      ok = ok && a !== false; c.half = c.half || a == null;
    }
    ok = ok && good; bar(c, 1); note(c, line); await halt();
  }
  const half = c.half; c.half = false;
  return !ok ? "fail" : half ? "part" : "pass";
});

check("Changing the time signature while it plays", "Goes from 4/4 to 3/4 in the middle of a bar, then undoes it.", async (c) => {
  await markers(2, 4);
  const full = [{ at: 0, len: 2, note: 60 }, { at: 6, len: 4, note: 64 }, { at: 13, len: 3, note: 67 }];
  await put(1, 0, 1, full); await put(1, 1, 1, full); await loop(0, 4);
  const before = await look([0, 1, 3]), raw = () => [before.raw(0, 0, 4), before.raw(1, 0, 4)].join(), was = raw();
  const st = stepMs(120), T = await play(0);
  await until(T + st * (16 + 6));
  const s1 = await tl(22, 1);
  if (s1.sig !== 1) throw new Error("This firmware has no time signatures.");
  await until(T + st * (32 + 12 * 4 + 6));
  const at = ons(0).map((e) => (e.t - T) / st), want = [0, 16, 32, 44, 56, 68], d = want.map((w, k) => (k ? Math.abs(at[k] - at[k - 1] - (w - want[k - 1])) : Math.abs(at[0])) < 0.12);
  await halt(); await undo(); await nap(200);
  const s2 = await tl(0), after = await look([0, 1, 3]), backAgain = [after.raw(0, 0, 4), after.raw(1, 0, 4)].join() === was;
  const good = d.every(Boolean);
  note(c, good ? "The bar that was playing ended in 4/4, and every bar after it was 3/4." : `The bars started at steps ${at.map((a) => a.toFixed(1)).join(", ")}. They should start at ${want.join(", ")}.`);
  note(c, s2.sig === 2 && backAgain ? "Undo brought back 4/4 and every note." : "Undo did not bring everything back.");
  return good && s2.sig === 2 && backAgain ? "pass" : "fail";
});

check("Editing one clip only", "Shifts, transposes and erases in one clip, with the same clip right beside it.", async (c) => {
  await testSong("blank");
  const A = [{ at: 0, len: 2, note: 60 }, { at: 5, len: 3, note: 62 }, { at: 12, len: 6, note: 64 }, { at: 24, len: 4, note: 60 }], key = (n) => n.map((x) => [x.at, x.len, x.note].join(":")).sort().join(" ");
  for (const b of [0, 2]) { await clip(0, b, 2); await put(0, b, 2, A); }
  const read = async () => { const v = await look([0]); return { a: v.notes(0, 0, 2), b: key(v.notes(0, 2, 2)) }; };
  const r0 = await read(), out = [];
  if (key(r0.a) !== key(A) || r0.b !== key(A)) throw new Error("The test clips could not be written.");
  const tool = async (name, go1, right) => {
    await cursor(0, 0); await go1(); await nap(120);
    const r = await read(), changed = right(r.a), alone = r.b === r0.b;
    await undo(); await nap(120);
    const u = await read(), un = key(u.a) === key(A) && u.b === r0.b;
    out.push(changed && alone && un); note(c, `${name}: ${!changed ? "the clip did not change as it should" : !alone ? "the clip next to it changed too" : "only the clip under the cursor changed"}${un ? "" : ", and undo did not bring it back"}.`);
  };
  await tool("Shift", () => rq([CMD.LIVE, [8, 0, 0, 1]]), (a) => a.length === A.length && [1, 6, 13, 25].every((s) => a.some((n) => n.at === s)));
  await tool("Transpose", () => rq([CMD.LIVE, [8, 0, 2, 1]]), (a) => a.length === A.length && a.every((n, k) => n.at === A[k].at && n.note === A[k].note + 1));
  await tool("Erase", async () => { await rq([CMD.LIVE, [7, 0, 60, 1]]); await nap(80); await rq([CMD.LIVE, [7, 0, 60, 0]]); }, (a) => a.length === 2 && a.every((n) => n.note !== 60));
  return out.every(Boolean) ? "pass" : "fail";
});

check("Two tracks, one after the other", "You stretch a clip, switch tracks at once and stretch another. This one needs your hands.", async (c) => {
  for (let turn = 0; turn < 4; turn++) {
    await testSong("blank");
    for (const t of [0, 1]) { await clip(t, 0, 2); await put(t, 0, 2, [{ at: 0, len: 4, note: 60 + t * 7 }, { at: 16, len: 4, note: 63 + t * 7 }]); }
    await cursor(0, 0);
    const len = async (t) => { const k = tlClips([await cells(t)])[0]; return k ? k.n : 0; }, txt = (a, b) => `Track 1: ${plural(a, "bar")}   Track 2: ${plural(b, "bar")}`;
    const q = ask(c, (turn ? "Once more, quicker between the two. " : "") + "On the FM-1, press HOME if you don't see the timeline. Turn KNOB 2 two clicks to the right, turn ALGORITHM one click to go to track 2, and turn KNOB 2 two clicks right again. Do it in one quick go, without a pause.", ["Skip"], { live: txt(2, 2), note: "The tester watches and goes on by itself." });
    let skip = false, t1 = 0, t2 = 0, top1 = 2, a = 2, b = 2; q.done.then(() => { skip = true; });
    for (;;) {
      live(); if (skip) return "skip";
      const na = await len(0), nb = await len(1);
      if (na > a) t1 = now();
      if (nb > 2 && !t2) t2 = now();
      a = na; b = nb; top1 = Math.max(top1, a); q.line(txt(a, b));
      if (t2 && now() - t2 > 1500) break;
      await nap(60);
    }
    q.close();
    if (top1 > 2 && a === 2) { note(c, `Track 1 was ${plural(top1, "bar")} and jumped back to 2 when track 2 was stretched.`); return "fail"; }
    if (top1 > 2 && a > 2 && t2 - t1 < 1700) { note(c, `Both kept their new length: ${plural(a, "bar")} on track 1, ${plural(b, "bar")} on track 2, ${((t2 - t1) / 1000).toFixed(1)} s apart.`); return "pass"; }
  }
  note(c, "The two turns were too far apart to tell. Run it again and go quicker.");
  return "part";
});

check("Eight full tracks at once", "A heavy song: eight tracks, an FM6 sound, delay and reverb on everything. Listen along on headphones.", async (c) => {
  await testSong("heavy");
  const mins = +$("mins").value, st = stepMs(124), v = await look([0, 1, 2, 3]), end = 16, P = end * 16 * st;
  const want = [0, 1, 2].map((t) => v.notes(t, 0, end).length); let hits = 0;
  for (let b = 0; b < end; b++) for (const s of v.bar(3, b).steps) for (let l = 0; l < 16; l++) hits += TLB.drum.has(s, l);
  want.push(hits);
  await loop(0, end); await cursor(0, 0);
  if (HEAR.ear) HEAR.ear.start(40);
  const T = await play(0), stop = T + mins * 60000;
  let top = 0, sum = 0, cnt = 0, slow = 0, worst = 0, steps = 0, last = 0;
  const late0 = (await tl(0)).late, at = [];             /* where the song is, against the computer's clock */
  while (now() < stop) {
    const t = now(), cpu = await load1(); slow = Math.max(slow, now() - t);
    const t1 = now(), z = await tl(0), p = z.bar * 16 + z.pos; steps += (p - last + end * 24) % (end * 16) - end * 8; last = p;   /* (on a bar line the bar may be the old one for a moment) */
    at.push([(t1 + now()) / 2 - T, steps]); worst = Math.max(worst, z.worst); top = Math.max(top, cpu); sum += cpu; cnt++;
    const s = Math.floor((now() - T) / 1000); bar(c, Math.min(0.999, s / (mins * 60)), `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} of ${mins}:00. The processor is at ${cpu}%.`);
    await until(Math.min(stop, t + 350));
  }
  const h = HEAR.ear ? HEAR.ear.stop() : null, ev = EV, late1 = (await tl(0)).late; await halt(); bar(c, 1);
  if (h) HEAR.heavy = h;
  /* how fast the song really went: the line through where it was; then its notes counted pass by pass in its own time, and its
     clock, 24 pulses a beat: what is missing there was lost on the way */
  const line = (q) => { const n = q.length, mx = q.reduce((z, x) => z + x[0], 0) / n, my = q.reduce((z, x) => z + x[1], 0) / n, k = q.reduce((z, x) => z + (x[0] - mx) * (x[1] - my), 0) / q.reduce((z, x) => z + (x[0] - mx) ** 2, 0); return { k, m: my - k * mx }; };
  const all = med(at.map(([t, p]) => p - t / st)), rough = line(at.filter(([t, p]) => Math.abs(p - t / st - all) < 8)), good = at.filter(([t, p]) => Math.abs(p - rough.k * t - rough.m) < 2);   /* (without the ones a bar off) */
  const rs = 1 / line(good).k, off = rs / st - 1, RP = end * 16 * rs;
  const pass = Math.floor((stop - T + st / 2) / RP + 0.002), CH = [0, 1, 2, 9], miss = [];
  for (let k = 0; k < pass; k++) CH.forEach((ch, i) => { const g = ev.filter((e) => e.d[0] === (0x90 | ch) && e.d[2] && e.t >= T + k * RP - rs / 2 && e.t < T + (k + 1) * RP - rs / 2).length; if (g !== want[i]) miss.push(`pass ${k + 1}, track ${i + 1}: ${g} of ${want[i]}`); });
  const ck = ev.filter((e) => e.d[0] === 0xF8 && e.t >= T - 1 && e.t <= stop), lost = Math.round((ck[ck.length - 1].t - ck[0].t) / (rs / 6)) - (ck.length - 1);
  let hole = 0; for (let k = 1; k < ck.length; k++) hole = Math.max(hole, ck[k].t - ck[k - 1].t);
  const tempo = Math.abs(off) < 0.0025, late = late0 == null ? null : (late1 - late0 + 8192) % 8192;
  note(c, `Played for ${plural(mins, "minute")}. The processor was at ${Math.round(sum / cnt)}% on average and ${top}% at the most.`);
  note(c, pass ? (miss.length ? `Notes missing or doubled: ${miss.slice(0, 4).join("; ")}.` : `Every note came: ${(want.reduce((a, b) => a + b, 0) * pass).toLocaleString("en")} on tracks 1 to 4.`) : "Too short to count a whole pass.");
  note(c, `${tempo ? "The tempo held" : "The tempo did not hold"}: ${Math.abs(off * 100).toFixed(2)}% ${off < 0 ? "fast" : "slow"}. The longest hole in the clock was ${Math.round(hole)} ms${Math.abs(lost) > 2 ? `, and ${lost} of its ${ck.length + lost} pulses did not arrive` : ""}.`);
  if (late != null) note(c, late ? `${plural(late, "slice")} of sound ran past its time and was made up for. The longest took ${(worst / 1000).toFixed(1)} ms of its 2.9 ms.` : `Every slice of sound was ready in time. The longest took ${(worst / 1000).toFixed(1)} ms of its 2.9 ms.`);
  if (slow > 900) note(c, `It once took ${(slow / 1000).toFixed(1)} s to answer.`);
  let gaps = false;
  if (h && h.rms > 0.002) { gaps = h.gaps.length > 0; note(c, gaps ? `The sound dropped out ${plural(h.gaps.length, "time")}, first at ${h.gaps[0].at.toFixed(1)} s for ${h.gaps[0].ms.toFixed(1)} ms.` : `No dropouts in ${Math.round(h.sec)} s of sound over USB.`); if (h.pc) note(c, `The computer itself missed ${plural(h.pc, "short piece")} of the sound. That is not the FM-1.`); }
  else if (h) note(c, "No sound came over USB. Turn MASTER up on the FM-1 and run this check again.");
  const a = await yes(c, "Did it play cleanly, without clicks, dropouts or a frozen screen?");
  if (a != null) note(c, a ? "It sounded clean." : "You heard or saw something wrong.");
  return miss.length || !tempo || gaps || a === false || slow > 2500 ? "fail" : a == null && !(h && h.rms > 0.002) ? "part" : "pass";
});

/* wait for the FM-1 to go and come back */
async function back(c, text) {
  const q = ask(c, text, ["Skip"], { live: D ? "Waiting for the FM-1 to switch off" : "Waiting for the FM-1 to come back" });
  let skip = false; q.done.then(() => { skip = true; });
  while (D && !skip && !stopped) { await nap(200); if (D && now() - D.seen > 2500) await D.link.request([CMD.INFO, []], { timeout: 700, retries: 1, quiet: true }).then(() => { D && (D.seen = now()); }, () => lose()); }
  q.line("Off. Waiting for the FM-1 to come back");
  while (!D && !skip && !stopped) { await nap(700); await reach().catch(() => {}); }
  q.close();
  if (stopped) throw new Stopped("Stopped.");
  return !!D && !skip;
}
check("Save, switch off and on, and export", "Saves the heavy song, checks it after a restart, and compares the exported file with the FM-1's sound.", async (c) => {
  await testSong("heavy");
  await tl(8, ...v14enc(4), 4);                       /* (a mark: something new to save) */
  const a = await songRead();
  bar(c, 0.02, "Making the WAV file");
  const { x, ask: q } = await expEngine();
  const D1 = D, tq = (r) => q([TLP.TL, r]), ok = (z) => { if (z[1]) throw new Error("The export engine did not take the song."); };
  ok(await tq([15, ...v14enc((a.img.length - TLP.META) / 4), 1]));
  for (let o = 0; o < a.img.length; o += 256) ok(await tq([16, ...u21(o), ...pack7(a.img.subarray(o, o + 256))]));
  for (let o = 0; o < a.more.length; o += 256) ok(await tq([16, ...u21(TLP.XOFF + o), ...pack7(a.more.subarray(o, o + 256))]));
  ok(await tq([17, ...u35(crc32(a.img.subarray(0, TLP.META))), ...u35(crc32(a.img.subarray(TLP.META))), ...v14enc((a.img.length - TLP.META) / 4), ...u35(crc32(a.more))]));
  const out = [], n = await expRender(x, { put: (p) => out.push(p) }, (f) => bar(c, Math.min(0.98, f), "Making the WAV file")); bar(c, 1);
  void D1; live();
  const peak = out.reduce((m, p) => { for (const s of p) if (Math.abs(s) > m) m = Math.abs(s); return m; }, 0);
  file("PAW tester song.wav", expWav(out, n));
  let wav = peak > 300 && n / 44100 > a.bars * 16 * stepMs(124) / 1000 - 1;
  let h = HEAR.heavy;
  if (HEAR.ear && !h) { HEAR.ear.start(24); const T = await play(0); bar(c, 0.5, "Listening to the FM-1 play it"); await until(T + 20000); h = HEAR.ear.stop(); await halt(); bar(c, 1); }
  let half = false;
  if (h && h.rms > 0.002) {
    const mono = new Float32Array(Math.min(n, 44100 * 30)); let k = 0;
    for (const p of out) { for (let i = 0; i < p.length && k < mono.length; i += 2) mono[k++] = (p[i] + p[i + 1]) / 65536; if (k >= mono.length) break; }
    const f = fit(mono, h.x, 44100, h.rate); wav = wav && f.r > 0.75;
    note(c, `The WAV (${Math.round(n / 44100)} s) ${f.r > 0.75 ? "matches" : "does not match"} what the FM-1 played: ${Math.round(Math.max(0, f.r) * 100)}% alike.`);
  } else {
    const y = await yes(c, "The file PAW tester song.wav is in your downloads. Play it. Is it the same song you heard in check 9, without clicks?");
    if (y === false) wav = false; half = y == null;
    note(c, `The WAV is ${Math.round(n / 44100)} s long${y == null ? "." : y ? " and sounds right." : " and sounds wrong."}`);
  }
  if (!(await back(c, "Switch the FM-1 off, wait three seconds, and switch it on again. Leave the USB cable in."))) { note(c, "The restart was skipped."); return wav ? "part" : "fail"; }
  await nap(600);
  const b = await songRead(false), kept = same(a.img, b.img) && same(a.more, b.more);
  note(c, kept ? "After the restart the song is there, every byte the same." : "After the restart the song is not the same.");
  return !wav || !kept ? "fail" : half ? "part" : "pass";
});

/* ---- pads (PAW 1.4.3: a player's report) */
const NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"], nn = (n) => NAMES[n % 12] + (Math.floor(n / 12) - 1);
const PAD = 1;                                        /* the track they are played on: its channel too */
async function padTrack() { await testSong("blank"); await cursor(PAD, 0); await rq([CMD.SET, [0, G.P_VOICE, ...v14enc(0)]]); }
const FOUR = [[57, 60, 64, 67], [53, 58, 62, 65], [48, 52, 55, 59], [50, 54, 57, 61]];      /* no key stays from one to the next */
check("Chords that overlap", "Plays four chords and lets each one go a moment after the next is down, as hands do.", async (c) => {
  let ok = true;
  for (const [ms, how] of [[60, "60 ms"], [150, "150 ms"]]) {
    await padTrack(); await kicks(0, 4);
    const st = stepMs(120), q = await take(PAD, 4, 1, () => FOUR.flatMap((ch, k) => ch.map((note, i) => ({ at: k * 16 + i * 6 / st, len: 16 + ms / st, note }))));
    await until(q.next + q.P - q.st); const heard = ons(PAD, q.next - q.st, q.next + q.P - q.st).length;
    await halt();
    const got = (await look([PAD])).notes(PAD, 0, 4), whole = FOUR.map((ch, k) => ch.every((n) => got.some((g) => g.note === n && g.at === k * 16 && Math.abs(g.len - 16) <= 1)) && got.filter((g) => g.at >= k * 16 && g.at < k * 16 + 16).length === 4);
    const good = whole.every(Boolean) && heard === 16; ok = ok && good;
    note(c, `Old keys up ${how} after the new ones: ${good ? "all four chords are whole and start on their bar" : `chord ${whole.map((w, k) => (w ? 0 : k + 1)).filter(Boolean).join(", ") || "playback"} is not right (${got.length} of 16 notes in the song, ${heard} played back)`}.`);
  }
  return ok ? "pass" : "fail";
});

/* REC, then PLAY: -> { wait: ms from PLAY to the first step, or 0 when the count-in is off }; at(t0): what to send meanwhile */
async function countIn(at = () => {}) {
  await halt(); EV = [];
  await rq([CMD.LIVE, [4, 0]]);
  if (!(await tl(0)).armed) throw new Error("The FM-1 did not get ready to record.");
  const t0 = now(); await rq([CMD.LIVE, [1, 1]]); at(t0);
  for (;;) { await nap(4); live(); const s = EV.find((e) => e.d[0] === 0xFA); if (s) return { T: s.t, wait: s.t - t0 }; if (now() - t0 > 6000) throw new Error("The FM-1 did not start."); }
}
let lead = 0;                                         /* from asking for PLAY to the "one", with a count-in at 120 */
async function countOn(c) {
  for (let k = 0; k < 4; k++) {
    await padTrack(); const q = await countIn(); await halt();
    if (q.wait > 1500) { lead = q.wait; return true; }
    const a = await ask(c, "Turn the count-in on: on the FM-1, hold HOME until the menu opens, turn SELECT to SEQ, and turn KNOB 3 to the right until REC COUNT-IN says ON. Then press OCT- to close the menu.", ["It's on", "Skip"]).done;
    if (stopped) throw new Stopped("Stopped.");
    if (a !== "It's on") return false;
  }
  throw new Error("The count-in is still off.");
}
check("A chord just before the “one”", "Records with the count-in and hits the first chord a little early.", async (c) => {
  if (!(await countOn(c))) return "skip";
  const st = stepMs(120), out = [];
  for (const early of [15, 45, 90]) {
    await padTrack();
    const q = await countIn((t0) => { for (const [i, n] of FOUR[0].entries()) hold(PAD, n, t0 + lead - early + i * 3, t0 + lead + 15 * st); });
    await until(q.T + 18 * st); await halt();
    const got = (await look([PAD])).notes(PAD, 0, 2), good = got.length === 4 && got.every((g) => g.at === 0 && g.len >= 13 && g.len <= 16);
    out.push(good); note(c, `${early} ms early: ${good ? "the whole chord is on the first step" : got.length ? `${plural(got.length, "note")}, from step ${Math.min(...got.map((g) => g.at)) + 1}` : "nothing was recorded"}.`);
  }
  return out.every(Boolean) ? "pass" : "fail";
});

check("Your own chords", "You play four chords after the count-in. The tester compares your keys with the recording.", async (c) => {
  for (let turn = 0; turn < 3; turn++) {
    if (!(await countOn(c))) return "skip";
    const a = await ask(c, "Play four chords on the FM-1's keys, one on each bar, and hold each one until you change to the next. You hear four clicks first, then bar 1 starts.", ["Start", "Skip"], { note: "Two to four keys for each chord. Turn MASTER up so you hear the clicks." }).done;
    if (stopped) throw new Stopped("Stopped."); if (a !== "Start") return "skip";
    await padTrack(); await setG(G.CLICK, 1); await setG(G.MIDI, 0);          /* (it sends your keys only) */
    const st = stepMs(120), P = 16 * st, q0 = ask(c, "Play now: one chord on each bar.", ["Stop"], { live: "Four clicks" }); let skip = false; q0.done.then(() => { skip = true; });
    const q = await countIn((t0) => { [1, 2, 3].forEach((k) => setTimeout(() => q0.line("Clicks: " + "1 2 3 4".slice(0, 2 * k + 1)), k * 500)); void t0; });
    while (now() < q.T + 4 * P + 150 && !skip) { live(); q0.line(`Bar ${Math.min(4, Math.max(1, Math.floor((now() - q.T + 60) / P) + 1))} of 4`); await nap(30); }
    const left = skip; q0.close(); await halt(); await nap(300); const keys = ons(PAD, q.T - P, q.T + 4 * P - st / 2).map((e) => { const f = offOf(e); return { n: e.d[1], t: e.t - q.T, end: f ? f.t - q.T : Infinity }; }).filter((k) => k.t > -st || k.end > 0);
    await setG(G.MIDI, 1);
    if (left) return "skip";
    const got = (await look([PAD])).notes(PAD, 0, 4), chords = [];
    for (const k of keys) { const l = chords[chords.length - 1]; if (l && k.t - l[0].t < 130) l.push(k); else chords.push([k]); }
    if (chords.length < 3 || keys.length < 6) { note(c, `Only ${plural(keys.length, "key")} came over USB. Let's try that again.`); continue; }
    let miss = 0, split = 0, big = 0, moved = 0;
    for (const [i, ch] of chords.entries()) {
      const want = Math.max(0, (ch[0].t - LATE) / st), in4 = ch.slice(0, 4), at = in4.map((k) => { const g = got.filter((x) => x.note === k.n).sort((x, y) => Math.abs(x.at - want) - Math.abs(y.at - want))[0]; return g && Math.abs(g.at - want) <= 1.2 ? g.at : null; });
      if (ch.length > 4) big++;
      const lost = at.filter((x) => x == null).length, steps = new Set(at.filter((x) => x != null)); miss += lost; if (steps.size > 1) split++;
      const s = [...steps][0], bar1 = Math.round(ch[0].t / P), off = Math.round(ch[0].t - LATE - bar1 * P); if (s != null && s !== bar1 * 16) moved++;
      note(c, `Chord ${i + 1} (${in4.map((k) => nn(k.n)).join(" ")}), ${Math.abs(off)} ms ${off < 0 ? "early" : "late"}: ${lost ? `${lost} of ${in4.length} notes missing` : steps.size > 1 ? "its notes are on two steps" : `recorded whole, on bar ${Math.floor(s / 16) + 1} step ${(s % 16) + 1}`}.`);
    }
    if (big) note(c, "A step holds four notes, so a chord's fifth key is heard but not recorded.");
    if (moved && !miss && !split) note(c, "A chord more than 62 ms off the beat goes to the step next to it. That is the grid, not a fault.");
    return miss || split ? "fail" : "pass";
  }
  note(c, "Too few keys to compare."); return "part";
});

check("Slide a chord", "You move a long chord two steps to the right in the note editor.", async (c) => {
  await padTrack();
  const A = FOUR[0].slice(0, 3), B = FOUR[1].slice(0, 3), C3 = FOUR[2].slice(0, 3), put3 = [[0, A], [16, B], [32, C3]];
  await clip(PAD, 0, 3); await put(PAD, 0, 3, put3.flatMap(([at, ch]) => ch.map((note) => ({ at, len: 16, note })))); await cursor(PAD, 1);
  const read = async () => (await look([PAD])).notes(PAD, 0, 3), at = (v) => { const g = v.filter((n) => B.includes(n.note)); return g.length === 3 && g.every((n) => n.at === g[0].at) ? g[0] : null; };
  const q = ask(c, "On the FM-1, press SEQ to see the notes. The chord in bar 2 is picked. Hold OCT+ until a strip shows at the bottom of the screen and let go. Turn KNOB 1 until it says MOVE. Then turn KNOB 2 two clicks to the right.", ["Skip"], { live: "The chord is on bar 2, step 1", note: "The tester watches and goes on by itself." });
  let skip = false, last = 16, since = 0, v; q.done.then(() => { skip = true; });
  for (;;) {
    live(); if (skip) return "skip";
    v = await read(); const g = at(v), s = g ? g.at : last;
    if (s !== last) { last = s; since = now(); } if (g) q.line(`The chord is on bar ${(s >> 4) + 1}, step ${(s & 15) + 1}`);
    if (last !== 16 && now() - since > 1800) break;
    await nap(120);
  }
  q.close();
  const g = at(v), right = g && g.at !== 16, rest = [[0, A], [32, C3]].every(([a, ch]) => ch.every((n) => v.some((x) => x.note === n && x.at === a))) && v.length === 9;
  note(c, right ? `The whole chord moved ${plural(Math.abs(g.at - 16), "step")} to the ${g.at > 16 ? "right" : "left"}.` : "The chord did not move as one.");
  if (!rest) note(c, "The chords beside it changed.");
  return right && rest ? "pass" : "fail";
});

/* ---- connecting */
function lose() { if (!D) return; D.link.close(); D.input.onmidimessage = null; D = null; if (!running) { say("The FM-1 is gone. Plug it in and connect again.", true); $("setup").hidden = $("list").hidden = true; $("connect").hidden = false; $("connect").disabled = false; } }
async function reach() {                              /* the first pair of ports that answers */
  for (const pr of fm1Ports(access)) {
    const l = new Link((d) => pr.output.send(d), { timeout: 500 });
    const d = { link: l, input: pr.input, output: pr.output, seen: now() };
    pr.input.onmidimessage = (e) => { d.seen = now(); if (e.data[0] === 0xF0 || e.data[0] < 0x80 || e.data[0] === 0xF7) l.receive(e.data); else EV.push({ t: e.timeStamp, d: [...e.data] }); };
    if (pr.input.open) await pr.input.open().catch(() => {});
    try { d.info = parse[CMD.INFO](await l.request([CMD.INFO, []], { timeout: 600, retries: 3, quiet: true })); d.info.version = d.info.version.replace(/^FELUCCA /, ""); D = d; return d; }
    catch (e) { l.close(); pr.input.onmidimessage = null; }
  }
  return null;
}
$("connect").addEventListener("click", async () => {
  if (!navigator.requestMIDIAccess) { say("This browser can't talk to the FM-1. Open this page in Chrome or Edge on a computer.", true); return; }
  $("connect").disabled = true; say("Connecting...");
  try {
    if (!access) {
      try { access = await navigator.requestMIDIAccess({ sysex: true }); } catch (e) { say("The browser did not allow MIDI. Allow it for this page and connect again.", true); return; }
      access.onstatechange = (e) => { if (D && e.port && e.port.state === "disconnected" && (e.port.id === D.input.id || e.port.id === D.output.id)) lose(); };
    }
    if (!(await reach())) { say("No FM-1 found. Check that the cable carries data, close other music apps and connect again.", true); return; }
    if (!(D.info.proto >= 13)) { const v = D.info.version; lose(); say(`This FM-1 has ${v}, not PAW. Install PAW first.`, true); return; }
    const old = keep.get();
    if (old && old.dirty) { mine = { ...old, version: D.info.version, proto: D.info.proto }; say(""); $("lost").hidden = false; $("connect").hidden = true; return; }
    await begin();
  } catch (e) { console.warn(e); lose(); say(/^timeout/.test(e.message) ? "The FM-1 stopped answering. Switch it off and on, then connect again." : e.message, true); }
  finally { $("connect").disabled = false; }
});
async function begin() {
  say("Saving your song...");
  await backup(); mine.version = D.info.version; mine.proto = D.info.proto;
  $("connect").hidden = true; $("lost").hidden = true; $("setup").hidden = false; $("list").hidden = false; draw();
  say(`Connected to ${mine.version}. Your song is saved in your downloads.`);
}
$("lostback").addEventListener("click", async () => {
  $("lostback").disabled = true; say("Putting your song back...");
  try { dirty = true; const ok = await giveBack(); await begin(); say(ok ? "Your song is back on the FM-1. A copy is in your downloads too." : "Your song was put back, but it reads differently now.", !ok); } catch (e) { say(e.message, true); }
  $("lostback").disabled = false;
});
$("lostkeep").addEventListener("click", async () => { try { dirty = false; for (const k of SET) if (mine.set && mine.set[k] != null) await setG(G[k], mine.set[k]); await begin(); } catch (e) { say(e.message, true); } });
$("ear").addEventListener("click", async () => {
  $("ear").disabled = true;
  try { await listen(); $("earsay").textContent = `Listening to the FM-1. Keep MASTER on the FM-1 up at least halfway, and wear headphones if you like.`; $("ear").hidden = true; }
  catch (e) { deaf(); $("earsay").textContent = `${/denied|NotAllowed/i.test(e.name + e.message) ? "Listening was not allowed." : e.message} The tester will ask you what you hear instead.`; }
  $("ear").disabled = false;
});
$("all").addEventListener("click", () => go(CHECKS.map((_, i) => i)));
$("new").addEventListener("click", () => go([10, 11, 12, 13]));
$("stop").addEventListener("click", () => { stopped = true; say("Stopping..."); });
$("copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("report").textContent); } catch (e) { const r = document.createRange(); r.selectNodeContents($("report")); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand("copy"); } $("copy").textContent = "Copied"; setTimeout(() => { $("copy").textContent = "Copy the report"; }, 1500); });
$("save").addEventListener("click", () => file(`PAW tester report ${stamp()}.txt`, $("report").textContent, "text/plain"));
addEventListener("beforeunload", (e) => { if (dirty) { e.preventDefault(); e.returnValue = ""; } });
document.addEventListener("visibilitychange", () => { if (document.hidden && running) say("Keep this tab in front while it tests: browsers slow hidden tabs down.", true); });
