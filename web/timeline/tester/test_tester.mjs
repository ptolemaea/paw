/* The tester in Chromium against the firmware's own code with notes and sound (tests/tl_host.c, TL_RT=1), played by a robot:
     node web/timeline/tester/test_tester.mjs PAGE.html HOST [OUTDIR]        MINS=1 EAR=0 ONLY=3,4 SONG=x.nor VIEW=1 */
import { createRequire } from "node:module"; import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import http from "node:http";
process.on("unhandledRejection", async (e) => { console.error(e.message); try { console.error(await page.textContent("#say"), errs); await page.screenshot({ path: path.join(out, "fail.png") }); } catch (x) { /* no page */ } process.exit(1); }); process.on("uncaughtException", (e) => { console.error(e); process.exit(1); });
const need = createRequire(import.meta.url);
let pw; for (const p of ["playwright", "/opt/npm-tools/node_modules/playwright"]) { try { pw = need(p); break; } catch (e) { /* the next */ } }
if (!pw) { console.log("skipped: no Playwright"); process.exit(0); }
const [PAGE, HOST, out = "/tmp/tester"] = process.argv.slice(2), EAR = process.env.EAR !== "0", ONLY = process.env.ONLY ? process.env.ONLY.split(",").map(Number) : null;
fs.mkdirSync(out, { recursive: true });
let host = null, page, rest = Buffer.alloc(0), aud = null, midi = [];
const nor = path.join(out, "fm1.nor"); fs.rmSync(nor, { force: true }); if (process.env.SONG) fs.copyFileSync(process.env.SONG, nor);
function boot() {
  host = spawn(HOST, [out, nor], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, TL_RT: "1" } }); rest = Buffer.alloc(0);
  host.stdout.on("data", (d) => {
    rest = Buffer.concat([rest, d]); const send = [];
    while (rest.length >= 2) {
      const n = rest.readUInt16LE(0); if (rest.length < 2 + n) break;
      const m = rest.subarray(2, 2 + n); rest = rest.subarray(2 + n);
      if (m[0] === 2) send.push([m.readDoubleLE(1), [...m.subarray(9, (m[9] & 0xF0) === 0xF0 ? 10 : 12)]]);
      else if (m[0] === 4) { if (aud) aud.write(Buffer.from(m.subarray(9))); }
      else send.push([0, [...m]]);
    }
    if (send.length) midi.push(...send);
  });
}
const flush = setInterval(() => { if (midi.length && page) { const m = midi; midi = []; page.evaluate((x) => window.__in(x), m).catch(() => {}); } }, 4);
const raw = (b) => { if (!host) return; const h = Buffer.alloc(2); h.writeUInt16LE(b.length); host.stdin.write(Buffer.concat([h, b])); };
const ctl = (op, a, b) => raw(Buffer.from([3, op, a, b])), off = () => new Promise((r) => { const h = host; host = null; h.on("exit", r); h.stdin.end(); });
const srv = http.createServer((q, r) => {
  if (q.url === "/audio") { r.setHeader("content-type", "application/octet-stream"); r.setHeader("access-control-allow-origin", "*"); aud = r; r.on("close", () => { if (aud === r) aud = null; }); r.flushHeaders(); return; }
  r.setHeader("content-type", "text/html"); r.end(fs.readFileSync(PAGE)); }).listen(0);
await new Promise((r) => srv.on("listening", r));
const browser = await pw.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] });
const ctx = await browser.newContext({ viewport: { width: 1100, height: 900 }, acceptDownloads: true }); page = await ctx.newPage();
const errs = []; page.on("pageerror", (e) => errs.push(e.message)); page.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") console.log("   [page]", m.text().slice(0, 300)); }); page.on("dialog", (d) => d.accept()); page.on("download", (d) => d.saveAs(path.join(out, d.suggestedFilename().replace(/ \d{4}-.*(\.\w+)$/, "$1"))));
await page.exposeFunction("__out", (at, b) => { if (b[0] === 0xF0) raw(Buffer.from(b)); else { const m = Buffer.alloc(12); m[0] = 2; m.writeDoubleLE(at, 1); m.set(b.slice(0, 3), 9); raw(m); } });
await page.addInitScript((AUDIO) => {
  const acc = { inputs: new Map(), outputs: new Map(), onstatechange: null }; let k = 0, inp = null, o = null;
  window.__plug = (on) => {
    if (on) { k++; inp = { id: "i" + k, name: "Felucca", type: "input", state: "connected", onmidimessage: null, open: async () => inp }; o = { id: "o" + k, name: "Felucca", type: "output", state: "connected", send: (d, t) => { window.__out(performance.timeOrigin + (t || performance.now()), [...d]); } }; acc.inputs = new Map([[inp.id, inp]]); acc.outputs = new Map([[o.id, o]]); }
    else if (inp) { inp.state = o.state = "disconnected"; acc.inputs = new Map(); acc.outputs = new Map(); acc.onstatechange && acc.onstatechange({ port: inp }); }
  };
  window.__plug(true); window.__audio = AUDIO;
  window.__in = (l) => { for (const [at, d] of l) if (inp && inp.onmidimessage) inp.onmidimessage({ data: Uint8Array.from(d), timeStamp: at ? at - performance.timeOrigin : performance.now() }); };
  Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => acc });
  /* its sound: the stream of /audio, played into a MediaStream */
  const md = { enumerateDevices: async () => [{ kind: "audioinput", deviceId: "a", label: "Built-in Microphone" }, { kind: "audioinput", deviceId: "b", label: "Felucca (1209:0001)" }],
    getUserMedia: async (q) => {
      const c = new AudioContext({ sampleRate: 44100 }), dst = c.createMediaStreamDestination(); dst.channelCount = 2;
      if (!q.audio.deviceId) return dst.stream;
      const code = `class P extends AudioWorkletProcessor { constructor() { super(); this.q = []; this.p = 0; this.n = 0; this.go = 0; this.port.onmessage = (e) => { this.q.push(e.data); this.n += e.data.length / 2; if (this.n > 8820) this.go = 1; }; }
        process(_, o) { const l = o[0][0], r = o[0][1]; for (let i = 0; this.go && i < l.length; i++) { if (!this.q.length) break; const b = this.q[0]; l[i] = b[this.p++] / 32768; r[i] = b[this.p++] / 32768; this.n--; if (this.p >= b.length) { this.q.shift(); this.p = 0; } } return true; } } registerProcessor("p", P);`;
      await c.audioWorklet.addModule("data:text/javascript," + encodeURIComponent(code));
      const n = new AudioWorkletNode(c, "p", { numberOfInputs: 0, outputChannelCount: [2] }); n.connect(dst);
      (async () => { const rd = (await fetch(window.__audio)).body.getReader(); let left = new Uint8Array(0); for (;;) { const { value, done } = await rd.read(); if (done) return; const a = new Uint8Array(left.length + value.length); a.set(left); a.set(value, left.length); const m = a.length & ~3; if (m) n.port.postMessage(new Int16Array(a.slice(0, m).buffer)); left = a.slice(m); } })();
      return dst.stream; } };
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: md });
}, `http://127.0.0.1:${srv.address().port}/audio`);
boot(); await page.goto(process.env.DISK ? "file://" + path.resolve(PAGE) : `http://127.0.0.1:${srv.address().port}/`); await page.waitForTimeout(300); await page.screenshot({ path: path.join(out, "1-start.png") });
await page.click("#connect"); for (let k = 0; k < 60 && await page.evaluate(() => document.getElementById("setup").hidden); k++) { if (k % 8 === 7) console.log("   ..", await page.textContent("#say"), errs); if (k === 40) process.exit(2); await page.waitForTimeout(250); } console.log("  ", await page.textContent("#say"));
if (EAR) { await page.click("#ear"); await page.waitForFunction(() => document.getElementById("ear").hidden, null, { timeout: 8000 }); }
await page.screenshot({ path: path.join(out, "2-ready.png"), fullPage: true });
await page.selectOption("#mins", process.env.MINS || "1");
const BT = { HOME: 6, SEQ: 9, OCTDN: 12, OCTUP: 13 }, HANDS = +(process.env.HANDS || 40), btn = async (b, ms) => { ctl(2, b, 1); await page.waitForTimeout(ms); ctl(2, b, 0); await page.waitForTimeout(150); }, turn = async (e, n) => { for (let k = 0; k < Math.abs(n); k++) { ctl(1, e, n > 0 ? 101 : 99); await page.waitForTimeout(110); } };
/* the robot: answers, turns the knobs, switches it off and on */
let seen = "", shots = 0; const robot = setInterval(async () => {
  const q = await page.evaluate(() => { const a = document.querySelector(".ask"); return a && { t: a.querySelector("p").textContent, n: +a.closest("li, ol").dataset.i + 1 || 0, b: [...a.querySelectorAll("button")].map((x) => x.textContent) }; }).catch(() => null);
  if (!q || q.t === seen) { if (!q) seen = ""; return; }
  seen = q.t; await page.waitForTimeout(500); await page.screenshot({ path: path.join(out, `ask-${++shots}.png`) }); raw(Buffer.from([0x53]));
  if (/count-in on/.test(q.t)) { await btn(BT.HOME, 900); await turn(0, 3); raw(Buffer.from([0x53])); await turn(5, 1); await btn(BT.OCTDN, 80); await page.waitForTimeout(300); await page.click('.ask button:has-text("It\'s on")'); }
  else if (/Play four chords/.test(q.t)) await page.click('.ask button:has-text("Start")');
  else if (/^Play now/.test(q.t)) {                    /* four chords by hand: the keys a little apart, off the beat, the old ones up after the new ones */
    const W = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24, 26], CH = [[0, 2, 4], [3, 5, 7], [4, 6, 8], [1, 3, 5]], OFF = [-45, 25, -30, 10], T = await page.evaluate(() => 0) || Date.now() - 500 + +(process.env.COUNT || 2000), at = (t, f) => setTimeout(f, Math.max(0, t - Date.now()));
    CH.forEach((ch, k) => ch.forEach((w, i) => { const on = T + k * 2000 + OFF[k] + i * 12, up = T + (k + 1) * 2000 + (OFF[k + 1] || 0) + (CH[k + 1] && CH[k + 1].includes(w) ? -25 : HANDS); at(on, () => ctl(3, W[w], 1)); at(up, () => ctl(3, W[w], 0)); }));
  }
  else if (/press SEQ/.test(q.t)) { await btn(BT.SEQ, 80); raw(Buffer.from([0x53])); await btn(BT.OCTUP, 700); await turn(3, 5); raw(Buffer.from([0x53])); await turn(3, -2); raw(Buffer.from([0x53])); await turn(4, 2); await page.waitForTimeout(400); raw(Buffer.from([0x53])); }
  else if (/KNOB 2/.test(q.t)) { const g = process.env.SLOWHANDS && shots < 3 ? 2500 : 300; for (const [a, b, w] of [[1, 101, 150], [1, 101, g], [4, 101, 250], [1, 101, 150], [1, 101, 0]]) { ctl(1, +(process.env["E" + a] ?? a), b); await page.waitForTimeout(w); } }
  else if (/Switch the FM-1 off/.test(q.t)) { await off(); await page.evaluate(() => window.__plug(false)); await page.waitForTimeout(2500); await page.screenshot({ path: path.join(out, "off.png") }); boot(); await page.waitForTimeout(800); await page.evaluate(() => window.__plug(true)); }
  else await page.click(`.ask button:has-text("${process.env.SAY || "Yes"}")`).catch(() => {});
}, 200);
if (process.env.CUT) {                               /* the page closed in the middle of a check: opened again, the song goes back */
  await page.click('li[data-i="1"] button.one'); await page.waitForTimeout(6000); await page.reload({ waitUntil: "load" }); seen = "";
  await page.click("#connect"); await page.waitForSelector("#lost:not([hidden])"); await page.screenshot({ path: path.join(out, "lost.png") }); await page.click("#lostback");
  await page.waitForFunction(() => /back on the FM-1/.test(document.getElementById("say").textContent), null, { timeout: 20000 }); console.log("   cut short, then:", await page.textContent("#say"));
  await page.click('li[data-i="1"] button.one'); await page.waitForTimeout(4000); await page.click("#stop"); await page.waitForFunction(() => document.getElementById("stop").hidden, null, { timeout: 20000 }); console.log("   stopped:", await page.textContent("#say"));
}
if (ONLY) for (const i of ONLY) { await page.click(`li[data-i="${i - 1}"] button.one`); await page.waitForFunction(() => !document.getElementById("stop").hidden); await page.waitForFunction(() => document.getElementById("stop").hidden, null, { timeout: 900000 }); }
else { await page.click("#all"); await page.waitForTimeout(3000); await page.screenshot({ path: path.join(out, "3-run.png") }); await page.waitForFunction(() => document.getElementById("stop").hidden, null, { timeout: 1200000 }); }
clearInterval(robot);
console.log(await page.textContent("#report")); console.log("  ", await page.textContent("#say")); console.log("   " + await page.textContent("#endhead"), errs);
await page.waitForTimeout(400); await page.screenshot({ path: path.join(out, "4-end.png"), fullPage: true });
clearInterval(flush); await browser.close(); srv.close(); if (host) await off(); process.exit(errs.length ? 1 : 0);
