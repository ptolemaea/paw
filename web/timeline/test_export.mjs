/* The companion in Chromium against the firmware's own code (tests/tl_host.c, a native process):
     node web/timeline/test_export.mjs [OUTDIR]        needs Playwright and build/host/tl_host (tests/run_timeline.sh) */
import { createRequire } from "node:module"; import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import http from "node:http"; import { execFileSync } from "node:child_process";
const need = createRequire(import.meta.url);
let pw; for (const p of ["playwright", "/opt/npm-tools/node_modules/playwright"]) { try { pw = need(p); break; } catch (e) { /* the next */ } }
if (!pw) { console.log("skipped: no Playwright"); process.exit(0); }
const root = path.resolve(new URL("../..", import.meta.url).pathname), out = process.argv[2] || path.join(root, "build/host");
let host, page, browser, rest = Buffer.alloc(0);
function boot(fresh) {
  const nor = path.join(out, "export.nor");
  if (fresh) fs.rmSync(nor, { force: true }); if (process.env.SONG) fs.copyFileSync(process.env.SONG, nor);
  host = spawn(path.join(root, "build/host/tl_host"), [out, nor], { stdio: ["pipe", "pipe", "inherit"] });
  host.on("exit", (c, s) => { if (c) { console.error("firmware stopped:", c, s); process.exit(1); } });
  rest = Buffer.alloc(0);
  host.stdout.on("data", (d) => { rest = Buffer.concat([rest, d]); while (rest.length >= 2) { const n = rest.readUInt16LE(0); if (rest.length < 2 + n) break; const m = [...rest.subarray(2, 2 + n)]; rest = rest.subarray(2 + n); if (page) page.evaluate((x) => window.__in && window.__in(x), m).catch(() => {}); } });
}
const send = (b) => { const h = Buffer.alloc(2); h.writeUInt16LE(b.length); host.stdin.write(Buffer.concat([h, Buffer.from(b)])); };
const off = () => new Promise((r) => { host.on("exit", r); host.stdin.end(); });
let n = 0; const ok = (w) => { n++; console.log("  ok", w); };
/* what the tests look at, out of the page's own scope */
const HOOK = ["TS", "ST", "TLB", "TH2", "THEME", "tlClips", "tlNW", "tlBarOf", "stSet", "LI", "liMask", "EXP", "BRP", "BRK", "dev", "$"].map((k) => `if (!Object.getOwnPropertyDescriptor(window, "${k}")) Object.defineProperty(window, "${k}", { get: () => ${k} });`).join("\n");
const srv = http.createServer((q, r) => { if (q.url.length > 1) { r.statusCode = 404; r.end(); return; } r.setHeader("content-type", "text/html"); r.end(fs.readFileSync(path.join(root, "web/editor.html"), "utf8").replace("/*TL-PAGE-END*/", () => HOOK)); }).listen(0);
const url = `http://127.0.0.1:${srv.address().port}/`;
browser = await pw.chromium.launch({ args: ["--no-sandbox"] });
const ctx = await browser.newContext({ viewport: { width: 1320, height: 980 }, acceptDownloads: true });
page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && !/404/.test(m.text())) errs.push(m.text()); }); page.on("dialog", (d) => d.accept());
await page.exposeFunction("__out", (b) => send(b));
await page.addInitScript(() => {
  const inp = { id: "i", name: "FM-1", type: "input", state: "connected", onmidimessage: null, open: async () => inp, close: async () => {} }, o = { id: "o", name: "FM-1", type: "output", state: "connected", send: (d) => window.__out([...d]), open: async () => o, close: async () => {} };
  window.__in = (x) => inp.onmidimessage && inp.onmidimessage({ data: Uint8Array.from(x) });
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => ({ inputs: new Map([["i", inp]]), outputs: new Map([["o", o]]), addEventListener() {}, removeEventListener() {}, onstatechange: null }) });
});
const st = () => page.evaluate(() => ({ ...TS.st, clips: TS.cells && tlClips(TS.cells).map((c) => [c.t, c.a, c.n]), marks: TS.marks }));
const until = async (f, w, ms = 6000) => { const t = Date.now(); for (;;) { const s = await st(); if (f(s)) return s; if (Date.now() - t > ms) throw new Error(w + ": " + JSON.stringify(s) + " " + errs.join("; ")); await page.waitForTimeout(40); } };
const has = (s, c) => s.clips && s.clips.some((x) => x.join() === c.join());
const shot = (f, el) => (el ? page.locator(el) : page).screenshot({ path: path.join(out, f) });
const say = (re, ms = 40000) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("bksay").textContent), re, { timeout: ms });
const save = async (kind) => { const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 120000 }), page.click("#exp" + kind)]); const f = path.join(out, "export." + kind); await dl.saveAs(f); await page.waitForFunction(() => !EXP.on && /saved/.test(document.getElementById("expsay").textContent)); assert(dl.suggestedFilename().endsWith("." + kind)); return fs.readFileSync(f); };
/* a file as the browser hears it, against the WAV: the loudest 20 s, moved to fit -> how much is different (dB) */
const far = (kind) => page.evaluate(async ([a, b]) => { const g = async (u) => { const d = Uint8Array.from(atob(u), (c) => c.charCodeAt(0)); return (await new OfflineAudioContext(2, 1, 44100).decodeAudioData(d.buffer)); }; const A = await g(a), B = await g(b), x = A.getChannelData(0), y = B.getChannelData(0); let best = 1e9, at = 0; const o = 44100, n = Math.min(200000, x.length - 2 * o);
  for (let k = -200; k < 2600; k++) { let e = 0; for (let i = o; i < o + 4000; i++) e += (x[i] - (y[i + k] || 0)) ** 2; if (e < best) { best = e; at = k; } } let e = 0, p = 0; for (let i = o; i < o + n; i++) { e += (x[i] - (y[i + at] || 0)) ** 2; p += x[i] ** 2; } return { db: 10 * Math.log10(e / p), at, sec: [A.duration, B.duration], ch: B.numberOfChannels }; }, [fs.readFileSync(path.join(out, "export.wav")).toString("base64"), fs.readFileSync(path.join(out, "export." + kind)).toString("base64")]);
const wav = (sec, bpm) => { const sr = 44100, n = Math.round(sec * sr), b = Buffer.alloc(44 + 2 * n); b.write("RIFF", 0); b.writeUInt32LE(36 + 2 * n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(2 * n, 40);
  const st = 60 / bpm / 2 * sr; for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(26000 * Math.exp(-((i % st) / 2500)) * Math.sin(i * (0.02 + 0.01 * (Math.floor(i / st) % 3)))), 44 + 2 * i); return b; };
try {
  boot(true); await page.goto(url);
  if (!process.env.SONG) {                                   /* a song: two breaks, one chopped, on a synth track and an added one */
    await page.click('nav [data-tab="breaks"]'); await page.setInputFiles("#bkfile", { name: "Beat.wav", mimeType: "audio/wav", buffer: wav(480 / 140, 140) }); await page.waitForFunction(() => BRP.x && BRP.marks.length === 16); await page.click("#connect"); await page.waitForFunction(() => !document.getElementById("bkgo").disabled, null, { timeout: 30000 });
    await page.click("#bkgo"); await say("On the FM-1, track 1, from bar 1"); await page.locator("#bkvar button").nth(6).click(); await page.waitForTimeout(500); await page.click('nav [data-tab="timeline"]');
  } else await page.click("#connect");
  let s = await until((q) => q.end > 0 && q.clips && q.clips.length, "song", 30000); await page.waitForTimeout(500); const bpm = await page.evaluate(() => dev.dump.g[0]);
  const t = Date.now(), w = await save("wav"), took = Date.now() - t, frames = (w.length - 44) / 4, bars = s.end * 4 * 60 / bpm;
  assert(w.toString("latin1", 0, 4) === "RIFF" && w.readUInt32LE(24) === 44100 && w.readUInt16LE(34) === 16 && w.readUInt32LE(40) === frames * 4 && w.readUInt32LE(4) === w.length - 8); assert(frames / 44100 >= bars - 0.05 && frames / 44100 < bars + 13); ok(`WAV: ${s.end} bars at ${bpm}, ${(frames / 44100).toFixed(1)} s, in ${(took / 1000).toFixed(1)} s`);
  const m = await save("mp3"); assert(m[0] === 0xFF && (m[1] & 0xE0) === 0xE0); const o = await save("ogg"); assert(o.toString("latin1", 0, 4) === "OggS" && o.includes("vorbis"));
  for (const k of ["mp3", "ogg"]) { let q; try { q = await far(k); } catch (e) { console.log("  (this Chromium cannot open", k + ")"); continue; } assert(q.db < -15 && Math.abs(q.sec[0] - q.sec[1]) < 0.1 && q.ch === 2, k + " " + JSON.stringify(q)); ok(`${k.toUpperCase()}: the same song, ${q.db.toFixed(1)} dB apart`); }
  await shot("web-export.png", "#tlexp");
  await page.click("#tlplay"); await until((q) => q.playing, "play"); await page.click("#expwav"); await page.waitForFunction(() => /Stop the song first/.test(document.getElementById("expsay").textContent)); await page.click("#tlplay"); await until((q) => !q.playing, "stop"); ok("while it plays: says to stop it first");
  await page.waitForTimeout(600); await page.click("#expogg"); await page.waitForFunction(() => { const b = document.getElementById("expstop"); if (!EXP.on || b.hidden) return false; b.click(); return true; }, null, { polling: 5 });   /* (at once: the song is short) */ await page.waitForFunction(() => !EXP.on); assert(/stopped|saved/.test(await page.textContent("#expsay"))); ok("stopped half-way");
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(200); await shot("web-phone-export.png", "#tlexp"); assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  /* the same memory played by the same code compiled for this computer: the same samples */
  await off(); execFileSync(path.join(root, "build/host/export_ref"), [path.join(out, "export.nor"), path.join(out, "export.pcm"), String(frames)]); const r = fs.readFileSync(path.join(out, "export.pcm")), b = w.subarray(44); let diff = 0, first = -1, big = 0; for (let i = 0; i < Math.min(r.length, b.length); i += 2) { const d = Math.abs(r.readInt16LE(i) - b.readInt16LE(i)); if (d) { diff++; if (first < 0) first = i / 4; if (d > big) big = d; } }
  console.log("  against the firmware:", diff, "samples differ of", b.length / 2, "first at", first, "by", big, "at most"); assert.equal(diff, 0); ok("every sample as the firmware plays it");
  assert.deepEqual(errs, []); console.log(`companion export: all ok, ${n} checks`);
} catch (x) { console.error("FAIL", x, errs); await shot("web-fail.png").catch(() => {}); process.exitCode = 1; }
await browser.close(); srv.close(); host.kill(); process.exit();
