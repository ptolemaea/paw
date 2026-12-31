// SPDX-License-Identifier: GPL-3.0-only
// The screen at the top: PAW's own firmware in the browser (paw.wasm is the release's .rfm1, a WebAssembly module: the format is
// https://github.com/Quixotic7/remotefm1format), started from a flash image that holds the demo song. Loaded on the first press.
const $ = (id) => document.getElementById(id), RATE = 44100, BLK = 128, PLAY = 10, SONG = 28 * 4 * 60 / 112;
const lcd = $("lcd"), g = lcd.getContext("2d"), pix = g.createImageData(240, 240), btn = $("play"), note = $("note"), keysEl = $("keys");
let x = null, P = 0, L = null, ctx = null, at = 0, ms = 0, blocks = 0, buf = 0, timer = 0, held = 0, tapEnd = 0, playEnd = 0, drawn = -1, starting = null;

async function bytes(url, say) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const out = []; let n = 0;
  for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; out.push(value); n += value.length; if (say) say(n); }
  const b = new Uint8Array(n); n = 0; for (const c of out) { b.set(c, n); n += c.length; } return b;
}
const u32 = (o, v) => { const d = new DataView(x.memory.buffer); if (v === undefined) return d.getUint32(o, true); d.setUint32(o, v, true); };

async function boot() {
  const [mod, song] = await Promise.all([bytes("paw.wasm", (n) => { btn.textContent = `Loading, ${(n / 1048576).toFixed(1)} MB`; }), bytes("assets/demo.bin")]);
  const none = () => 8;
  const wasi = { fd_write: (f, io, n, r) => { let k = 0; for (let i = 0; i < n; i++) k += u32(io + 8 * i + 4); u32(r, k); return 0; }, fd_read: none, fd_close: none, fd_seek: none, clock_time_get: () => 8, proc_exit: () => { throw new Error("stopped"); } };
  x = (await WebAssembly.instantiate(mod, { wasi_snapshot_preview1: wasi })).instance.exports;
  if (x._initialize) x._initialize();
  L = Array.from({ length: 34 }, (_, i) => x.rfm1_layout(i));
  const core = x.rfm1_get(6), put = (b) => { const q = x.rfm1_alloc(b.length); new Uint8Array(x.memory.buffer).set(b, q); return q; };
  const flash = new Uint8Array(1048576).fill(255), v = new DataView(song.buffer);
  for (let i = 0; i < song.length; i += 4100) flash.set(song.subarray(i + 4, i + 4100), v.getUint32(i, true));
  x.rfm1_flash_stage(put(flash), flash.length);
  x.rfm1_options(put(new TextEncoder().encode("fm1core:staged\0")), 0, 0, 1);
  x.rfm1_boot_options(-1, 0, -1);
  P = u32(core + L[30]); u32(P + L[16], 2);
  x.rfm1_init(0);
  buf = x.rfm1_alloc(BLK * 4);
  while (ms < 1800) tick();                       // past the logo
}
/* one ms of the FM-1: its keys and PLAY button in, its loop, the sound that has fallen due */
function tick(out, from) {
  u32(P + L[1], held);
  u32(P + L[2], ms < tapEnd ? 1 << new Uint8Array(x.memory.buffer)[P + L[13] + PLAY] : 0);
  x.rfm1_tick(ms);
  if (ms % 15) x.rfm1_idle(); else x.rfm1_frame();
  ms++;
  while (blocks * BLK * 1000 < ms * RATE) {
    x.rfm1_audio(buf, BLK);
    if (out) { const s = new Int16Array(x.memory.buffer, buf, BLK * 2), o = blocks * BLK - from; for (let i = 0; i < BLK; i++) { out[0][o + i] = s[2 * i] / 32768; out[1][o + i] = s[2 * i + 1] / 32768; } }
    blocks++;
  }
}
function pump() {                                  // the sound a little ahead of the clock, a chunk at a time
  if (at < ctx.currentTime) at = ctx.currentTime + 0.03;
  while (at < ctx.currentTime + 0.09) {
    const n = 8 * BLK, b = ctx.createBuffer(2, n, RATE), c = [b.getChannelData(0), b.getChannelData(1)], from = blocks * BLK;
    while (blocks * BLK < from + n) tick(c, from);
    const s = ctx.createBufferSource(); s.buffer = b; s.connect(ctx.destination); s.start(at); at += n / RATE;
  }
  draw();
  if (playEnd && ms > playEnd) { playEnd = 0; btn.textContent = "Play the demo"; }   // (the song stops by itself at its end)
}
function draw() {
  const w = u32(P + L[12]); if (w === drawn) return; drawn = w;
  const m = new Uint8Array(x.memory.buffer, P + L[11], 115200), d = pix.data;
  for (let i = 0, j = 0; i < 115200; i += 2, j += 4) { const c = m[i] << 8 | m[i + 1]; d[j] = (c >> 11) * 255 / 31; d[j + 1] = (c >> 5 & 63) * 255 / 63; d[j + 2] = (c & 31) * 255 / 31; d[j + 3] = 255; }
  g.putImageData(pix, 0, 0);
}
function on() {                                    // from a press, so the browser lets it sound
  if (starting) { if (ctx.state === "suspended") ctx.resume(); return starting; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ sampleRate: RATE }); ctx.resume();
  btn.setAttribute("aria-busy", "true");
  starting = boot().then(() => { btn.removeAttribute("aria-busy"); btn.textContent = "Play the demo"; at = ctx.currentTime + 0.05; timer = setInterval(pump, 20); });
  starting.catch((e) => { console.error(e); starting = null; x = null; ctx.close(); btn.removeAttribute("aria-busy"); btn.textContent = "Try again"; note.textContent = "The demo didn't load. Check your connection, or go straight to Install PAW."; });
  return starting;
}
function toggle() {
  tapEnd = ms + 60;
  playEnd = playEnd ? 0 : ms + SONG * 1000;
  btn.textContent = playEnd ? "Stop" : "Play the demo";
}
btn.addEventListener("click", async () => { if (btn.getAttribute("aria-busy")) return; try { await on(); toggle(); } catch (e) { /* said in on() */ } });
document.addEventListener("visibilitychange", () => {
  if (!timer) return;
  clearInterval(timer);
  if (document.hidden) ctx.suspend(); else { ctx.resume(); timer = setInterval(pump, 20); }
});

/* the 27 keys, F to G two octaves up: the sound of the track the song has selected */
{
  const white = [0, 2, 4, 6, 7, 9, 11, 12, 14, 16, 18, 19, 21, 23, 24, 26], el = [];
  for (let k = 0, w = 0; k < 27; k++) {
    const isW = white.includes(k), e = document.createElement(isW ? "i" : "b");
    if (isW) w++; else e.style.left = `calc(${w / 16 * 100}% + ${(w / 16 - 0.5) * 3}px)`;
    e.dataset.k = k; el[k] = e; keysEl.append(e);
  }
  const by = new Map();
  const set = () => { held = 0; for (const k of by.values()) if (k >= 0) held |= 1 << k; el.forEach((e, k) => e.classList.toggle("on", !!(held >> k & 1))); };
  const key = (e) => { const t = document.elementFromPoint(e.clientX, e.clientY); return t && t.dataset.k !== undefined ? +t.dataset.k : -1; };
  keysEl.addEventListener("pointerdown", (e) => { e.preventDefault(); by.set(e.pointerId, key(e)); set(); on().catch(() => {}); });
  addEventListener("pointermove", (e) => { if (by.has(e.pointerId)) { const k = key(e); if (k !== by.get(e.pointerId)) { by.set(e.pointerId, k); set(); } } });
  for (const n of ["pointerup", "pointercancel"]) addEventListener(n, (e) => { if (by.delete(e.pointerId)) set(); });
}
