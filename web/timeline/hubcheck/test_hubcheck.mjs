/* The hub check in Chromium against a simulated FM-1 that asks for every byte of the package, as the real loader does:
     node web/timeline/hubcheck/test_hubcheck.mjs PAGE.html [OUTDIR] */
import { createRequire } from "node:module"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import http from "node:http";
const need = createRequire(import.meta.url); let pw;
for (const p of ["playwright", "/opt/npm-tools/node_modules/playwright"]) { try { pw = need(p); break; } catch (e) { /* the next */ } }
if (!pw) { console.log("skipped: no Playwright"); process.exit(0); }
const [PAGE, out = "/tmp/hubcheck"] = process.argv.slice(2); fs.mkdirSync(out, { recursive: true });
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"] }), errs = [];
/* the device: what it runs, its flash, its MIDI port. __fm.fault: { at, what } breaks the n-th install */
const FAKE = (first) => {
  const HS = [0xF0, 0, 0x32, 0x45, 0, 0, 0, 0x40, 0x7F, 0xF7], UP = [0xF0, 0x22, 0x24, 0x35, 0x7F, 0xF7], eq = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const acc = { inputs: new Map(), outputs: new Map() }, other = { id: "x", name: "Arturia KeyStep", state: "connected", open: async () => {}, send: (d) => { fm.stray += d[0] === 0xF0 ? 1 : 0; } };
  const PORT = { "FM-1_015": "FM-1", "FM-1_900": "Felucca", ota: "Felucca Update" };
  const fm = window.__fm = { id: first, bad: 0, reads: 0, installs: [], stray: 0, fault: null, inp: null, o: null, plugged: true, up(id) { this.id = id; localStorage.setItem("fm", id); this.port(); },
    port() {
      if (this.inp) { this.inp.state = this.o.state = "disconnected"; } acc.inputs.clear(); acc.outputs.clear(); this.job = null;
      acc.inputs.set("x", { ...other, onmidimessage: null }); acc.outputs.set("x", other);
      if (!this.plugged) return;
      const n = Math.random().toString(36).slice(2), name = this.id.startsWith("ota") ? PORT.ota : PORT[this.id] || "Felucca";
      const inp = this.inp = { id: "i" + n, name, state: "connected", onmidimessage: null, open: async () => {} };
      const o = this.o = { id: "o" + n, name, state: "connected", open: async () => {}, send: (d) => { if (o.state !== "connected") throw new Error("InvalidStateError"); const a = Array.from(d); setTimeout(() => o === this.o && o.state === "connected" && this.rx(a), 0); } };
      acc.inputs.set(inp.id, inp); acc.outputs.set(o.id, o); },
    pull() { this.plugged = false; this.port(); }, plug() { this.plugged = true; this.port(); },
    tx(x) { const i = this.inp; setTimeout(() => { if (i.state === "connected" && i.onmidimessage) i.onmidimessage({ data: Uint8Array.from(x) }); }, 0); },
    rx(d) {
      if (eq(d, HS)) { const t = [...new TextEncoder().encode(this.id)]; return this.tx([0xF0, ...pack7([0, 0x59, 0x11, 0, 0, 0, ...t, ...new Array(28 - t.length).fill(0)]), 0xF7]); }
      if (eq(d, UP)) { this.job = { ota: this.id.startsWith("ota"), addr: this.id.startsWith("ota") ? 0 : 0xD000 * 0, got: [], buf: this.flash && this.id.startsWith("ota") ? this.flash : [] }; return this.next(); }
      if (!this.job || !this.want) return;
      const u = unpack7(d.slice(1, -1)), [a, n] = this.want, data = u.slice(14, 14 + n); this.want = null; this.reads++;
      if (a >= 0xE0000000) { if (String.fromCharCode(...data.slice(0, 7)) !== "success") this.bad++; return this.done(a); }
      if (data.length < n || u.slice(7, 11).reduce((s, x, i) => s + x * 2 ** (8 * i), 0) !== a) this.bad++;
      this.job.got.push([a, data]); this.job.addr = a + n; this.next(); },
    next() {
      const j = this.job, end = j.ota ? this.size : 74 * 512;
      if (this.fault && this.fault.ota === j.ota && this.reads >= this.fault.after) { const f = this.fault; this.fault = null; if (f.what === "pull") { this.pull(); setTimeout(() => this.plug(), 2500); } return; }
      const a = j.addr >= end ? (j.ota ? 0xF0000000 : 0xE0000000) : j.addr, n = a >= 0xE0000000 ? 8 : Math.min(512, end - a);
      this.want = [a, n]; const q = [0, 0x59, 0x30, 0, 0, 0, 0, a & 255, a >>> 8 & 255, a >>> 16 & 255, a >>> 24 & 255, n & 255, n >> 8, 0]; let s = 0; for (let i = 6; i < 14; i++) s += q[i]; q.push(~s & 255); this.tx([0xF0, ...pack7(q), 0xF7]); },
    async done(a) {
      const j = this.job; this.reads = 0; let hit = null;                 // which package the bytes were of: every one compared
      for (const k of ["paw", "sloop", "v15"]) { const im = await image(k); if (j.got.every(([at, d]) => d.every((x, i) => x === im[at + i])) && (!j.ota || im.length === this.size)) hit = k; }
      if (!hit) { this.bad++; return; }
      this.size = (await image(hit)).length; localStorage.setItem("fmsize", this.size);
      if (a === 0xE0000000) { this.from = this.id; setTimeout(() => this.up(hit === "v15" ? "ota-FM-1_015" : "ota-FM-1_900"), 250); }
      else { this.installs.push([this.from, PKG[hit].id]); setTimeout(() => this.up(this.lie || PKG[hit].id), 250); } },
  };
  if (localStorage.getItem("fm")) { fm.id = localStorage.getItem("fm"); fm.size = +localStorage.getItem("fmsize"); }
  fm.port(); Object.defineProperty(navigator, "requestMIDIAccess", { configurable: true, value: async () => acc });
};
/* (served: on a page from disk Chromium now and then loses localStorage at a reload when Playwright puts a script in) */
const srv = http.createServer((q, r) => { r.setHeader("content-type", "text/html"); r.end(fs.readFileSync(PAGE)); }).listen(0); await new Promise((r) => srv.on("listening", r)); const URL_ = `http://127.0.0.1:${srv.address().port}/`;
const PAW = "FM-1_7291043", V = { width: 1100, height: 900 };
async function open(first = PAW, o = {}) { const c = await b.newContext({ viewport: V, ...o }), p = await c.newPage(); p.on("pageerror", (e) => errs.push(e.message)); p.on("dialog", (d) => d.accept()); await p.addInitScript(FAKE, first); await p.goto(URL_); return p; }
const st = (p) => p.evaluate(() => [...document.querySelectorAll("#list>li")].map((x) => x.dataset.st).join(" ")), idle = (p) => p.waitForFunction(() => document.getElementById("go").textContent !== "Running", null, { timeout: 240000 });
const cable = async (p, pic) => { await p.waitForFunction(() => /Pull the USB/.test(document.querySelector(".ask:not([hidden])")?.textContent || ""), null, { timeout: 240000 }); assert(!/Leave the cable in/.test(await p.textContent("#list"))); if (pic) await p.screenshot({ path: out + "/cable.png" }); await p.waitForTimeout(700); await p.evaluate(() => __fm.pull());
  await p.waitForFunction(() => /back in/.test(document.querySelector(".ask:not([hidden])")?.textContent || "")); if (pic) await p.screenshot({ path: out + "/plug.png" }); await p.waitForTimeout(2500); await p.evaluate(() => __fm.plug()); };
const only = process.env.ONLY;
if (!only || only === "all") {                                 // the whole run, page closed never
  const p = await open(); await p.screenshot({ path: out + "/start.png", fullPage: true }); assert(await p.isDisabled("#go")); await p.check("#saved"); const t0 = Date.now(); await p.click("#go");
  await p.waitForTimeout(6000); await p.screenshot({ path: out + "/run.png" }); await cable(p, true);
  await p.waitForFunction(() => /hear the notes/.test(document.querySelector(".ask:not([hidden])")?.textContent || ""), null, { timeout: 240000 }); await p.screenshot({ path: out + "/play.png" }); await p.getByRole("button", { name: "Yes" }).click(); await idle(p);
  assert.equal(await st(p), "pass pass pass pass pass pass pass"); const f = await p.evaluate(() => ({ i: __fm.installs, bad: __fm.bad, stray: __fm.stray, id: __fm.id }));
  assert.deepEqual(f.i, [[PAW, "FM-1_900"], ["FM-1_900", PAW], [PAW, "FM-1_015"], ["FM-1_015", PAW], [PAW, PAW]]); assert.equal(f.bad, 0); assert.equal(f.id, PAW);
  await p.screenshot({ path: out + "/end.png", fullPage: true }); const rep = await p.textContent("#report"); fs.writeFileSync(out + "/report.txt", rep); const [head, sec] = [await p.textContent("#endhead"), Math.round((Date.now() - t0) / 1000)]; await p.click("#go"); assert(await p.isVisible("#setup") && await p.isDisabled("#go")); console.log("whole run:", head, sec + " s, SysEx to other gear:", f.stray);
}
if (!only || only === "faults") {
  let p = await open("FM-1_900"); await p.check("#saved"); await p.click("#go");             // it runs SLOOP: PAW first. Then the cable falls out in check 1
  await p.waitForFunction(() => __fm.installs.length === 1, null, { timeout: 120000 }); assert.match(await p.textContent("#list"), /Putting PAW 1.4.3 on first/); await p.evaluate(() => { __fm.fault = { ota: true, after: 300, what: "pull" }; });
  await idle(p); assert.match(await st(p), /^fail wait/); console.log("cut in check 1:", await p.textContent("#say")); await p.screenshot({ path: out + "/fail.png", fullPage: true });
  await p.waitForTimeout(3000); await p.click("#go"); await p.waitForFunction(() => document.querySelector("#list>li").dataset.st === "pass", null, { timeout: 120000 }); console.log("  again:", await p.textContent("#list>li .got"));
  await p.waitForTimeout(3000); await p.reload(); assert.match(await st(p), /^pass fail/); assert.equal(await p.textContent("#go"), "Try again"); await p.click("#back"); await p.waitForFunction(() => document.getElementById("say").textContent === "PAW is on your FM-1.", null, { timeout: 120000 }); console.log("page closed in check 2, PAW put back:", await p.evaluate(() => __fm.id)); assert.equal(await p.evaluate(() => __fm.id), PAW);
  /* cut while V15 is written: V15's own loader, finished with V15 */
  p = await open(); await p.evaluate(() => { S.res = Object.fromEntries(["leave", "custom"].map((k) => [k, { st: "pass", tries: 1, before: [], note: "x" }])); keep(); }); await p.reload(); await p.evaluate(() => { __fm.fault = { ota: true, after: 500, what: "pull" }; }); await p.click("#go"); await idle(p); assert.match(await st(p), /^pass pass fail/); assert.equal(await p.evaluate(() => __fm.id), "ota-FM-1_015");
  await p.waitForTimeout(3000); await p.click("#go"); await p.waitForFunction(() => /^pass pass pass pass/.test([...document.querySelectorAll("#list>li")].map((x) => x.dataset.st).join(" ")), null, { timeout: 200000 }); console.log("cut while V15 is written:", await p.evaluate(() => JSON.stringify(__fm.installs) + " bad " + __fm.bad)); assert.equal(await p.evaluate(() => __fm.bad), 0);
}
if (!only || only === "edges") {
  const upto = (k) => { S.res = Object.fromEntries(["leave", "custom", "official", "stock"].slice(0, k).map((x) => [x, { st: "pass", tries: 1, before: [], note: "x" }])); keep(); };
  let p = await open(); await p.evaluate(upto, 4); await p.reload(); await p.click("#go"); await idle(p); assert.match(await st(p), /fail wait wait$/); console.log("cable never pulled:", await p.textContent("#say"));
  await p.click("#go"); await cable(p); await p.waitForFunction(() => /hear the notes/.test(document.querySelector(".ask:not([hidden])")?.textContent || ""), null, { timeout: 120000 }); await p.getByRole("button", { name: "No" }).click(); await idle(p); assert.match(await st(p), /pass pass fail$/); console.log("answered No:", await p.textContent("#endhead"));
  p = await open(); await p.evaluate(() => { __fm.pull(); }); await p.check("#saved"); await p.click("#go"); await idle(p); console.log("no FM-1:", await p.textContent("#say"));
  p = await open("ota-FM1C_abc"); await p.check("#saved"); await p.click("#go"); await idle(p); console.log("unknown loader:", await p.textContent("#say"));
  p = await open("ota-FM-1_016"); await p.check("#saved"); await p.click("#go"); await idle(p); assert.match(await p.textContent("#say"), /doesn't have/);
  p = await open(); await p.evaluate(() => { __fm.lie = "FM-1_900"; }); await p.evaluate(upto, 1); await p.reload(); await p.evaluate(() => { __fm.lie = "FM-1_904"; }); await p.click("#go"); await idle(p); console.log("another firmware came up:", await p.textContent("#say"));
  p = await open(PAW, { viewport: { width: 390, height: 844 } }); assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390); await p.screenshot({ path: out + "/phone.png", fullPage: true });
}
console.log("errors", errs); assert.equal(errs.length, 0); await b.close(); srv.close();
