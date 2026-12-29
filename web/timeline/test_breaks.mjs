/* The companion in Chromium against the firmware's own code (tests/tl_host.c, a native process):
     node web/timeline/test_breaks.mjs [OUTDIR]        needs Playwright and build/host/tl_host (tests/run_timeline.sh) */
import { createRequire } from "node:module"; import { spawn } from "node:child_process"; import fs from "node:fs"; import path from "node:path"; import assert from "node:assert/strict"; import http from "node:http";
const need = createRequire(import.meta.url);
let pw; for (const p of ["playwright", "/opt/npm-tools/node_modules/playwright"]) { try { pw = need(p); break; } catch (e) { /* the next */ } }
if (!pw) { console.log("skipped: no Playwright"); process.exit(0); }
const root = path.resolve(new URL("../..", import.meta.url).pathname), out = process.argv[2] || path.join(root, "build/host");
let host, page, browser, rest = Buffer.alloc(0);
function boot(fresh) {
  const nor = path.join(out, "e2e.nor");
  if (fresh) fs.rmSync(nor, { force: true });
  host = spawn(path.join(root, "build/host/tl_host"), [out, nor], { stdio: ["pipe", "pipe", "inherit"] });
  host.on("exit", (c, s) => { if (c) { console.error("firmware stopped:", c, s); process.exit(1); } });
  rest = Buffer.alloc(0);
  host.stdout.on("data", (d) => { rest = Buffer.concat([rest, d]); while (rest.length >= 2) { const n = rest.readUInt16LE(0); if (rest.length < 2 + n) break; const m = [...rest.subarray(2, 2 + n)]; rest = rest.subarray(2 + n); if (page) page.evaluate((x) => window.__in && window.__in(x), m).catch(() => {}); } });
}
const send = (b) => { const h = Buffer.alloc(2); h.writeUInt16LE(b.length); host.stdin.write(Buffer.concat([h, Buffer.from(b)])); };
const off = () => new Promise((r) => { host.on("exit", r); host.stdin.end(); });
let n = 0; const ok = (w) => { n++; console.log("  ok", w); };
/* what the tests look at, out of the page's own scope */
const HOOK = ["TS", "ST", "TLB", "TH2", "THEME", "tlClips", "tlNW", "tlBarOf", "stSet", "LI", "liMask", "BRP", "BRK", "BRK_LIB", "dev", "$"].map((k) => `if (!Object.getOwnPropertyDescriptor(window, "${k}")) Object.defineProperty(window, "${k}", { get: () => ${k} });`).join("\n");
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
const at = async (t, b, dy = 40) => { await page.evaluate(() => window.scrollTo(0, 0)); const r = await page.locator("#tlcv").boundingBox(), v = await page.evaluate(() => [TS.z, document.getElementById("tlscroll").scrollLeft]); return [r.x + b * v[0] - v[1], r.y + 44 + t * 74 + dy]; };
const drag = async (a, b, o = {}) => { if (o.alt) await page.keyboard.down("Alt"); await page.mouse.move(...a); await page.mouse.down(); await page.mouse.move((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); await page.mouse.move(...b); await page.mouse.up(); if (o.alt) await page.keyboard.up("Alt"); };
const has = (s, c) => s.clips && s.clips.some((x) => x.join() === c.join());
const shot = (f, el) => (el ? page.locator(el) : page).screenshot({ path: path.join(out, f) });
const wav = (sec, bpm) => { const sr = 44100, n = Math.round(sec * sr), b = Buffer.alloc(44 + 2 * n); b.write("RIFF", 0); b.writeUInt32LE(36 + 2 * n, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(sr, 24); b.writeUInt32LE(sr * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(2 * n, 40);
  const st = 60 / bpm / 2 * sr; for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(26000 * Math.exp(-((i % st) / 2500)) * Math.sin(i * (0.02 + 0.01 * (Math.floor(i / st) % 3)))), 44 + 2 * i); return b; };
const say = (re, ms = 40000) => page.waitForFunction((r) => new RegExp(r).test(document.getElementById("bksay").textContent), re, { timeout: ms });
try {
  boot(true); await page.goto(url); await page.click('nav [data-tab="breaks"]'); await page.waitForFunction(() => BRP.x && BRP.marks.length === 16);
  assert.equal(await page.locator("#bklib button").count(), 3); ok("three breaks built in, no more");
  const x = await page.evaluate(() => [0, 1, 2].map((i) => i)); for (const i of x) { await page.locator("#bklib button").nth(i).click(); await page.waitForFunction((k) => BRP.lib === k, i); const m = await page.evaluate(() => ({ m: BRP.marks, e: BRP.end, n: BRP.x.length, b: +$("bkbpm").value })); assert(m.m.every((v, k) => !k || v > m.m[k - 1] + 1000) && m.e <= m.n && Math.abs((m.e - m.m[0]) / 22050 - 480 / m.b) < 0.01); } ok("each opens, cut into 16");
  await page.locator("#bklib button").nth(0).click(); await page.waitForFunction(() => BRP.lib === 0); await shot("web-breaks-off.png"); assert(await page.isDisabled("#bkgo"));
  const bx = await page.locator("#bkcv").boundingBox(), was = await page.evaluate(() => BRP.marks[4]), sx = await page.evaluate(() => { const a = BRP.marks[0], w = BRP.end - a, p = w * 0.02; return (BRP.marks[4] - a + p) / (w + 2 * p); });
  await drag([bx.x + sx * bx.width, bx.y + 80], [bx.x + sx * bx.width + 9, bx.y + 80]); assert((await page.evaluate(() => BRP.marks[4])) > was + 100); ok("a cut dragged"); await page.uncheck("#bksnap"); await page.check("#bksnap"); assert.equal(await page.evaluate(() => BRP.marks[4]), was);
  await page.click("#connect"); await page.waitForFunction(() => !document.getElementById("bkgo").disabled, null, { timeout: 30000 }); assert.equal(await page.inputValue("#bktempo"), "song");
  await page.click("#bkgo"); await say("On the FM-1, track 1, from bar 1"); let s = await until((q) => has(q, [0, 0, 4]), "clip");
  const plain = await page.evaluate(() => [0, 1, 2, 3].flatMap((b) => tlBarOf(0, b).steps ? TLB.notes([tlBarOf(0, b)]).map((n) => n.note) : [])); assert.deepEqual(plain, [...Array(32).keys()].map((i) => 60 + i % 16));
  assert.equal(await page.evaluate(() => dev.names[4][dev.dump.preset]), "BREAK 1"); assert.equal(await page.evaluate(() => dev.dump.g[0]), 140); ok("sent: the sound, the clip of 16 slices, the song's tempo");
  await page.locator("#bkvar button").nth(6).click(); await page.waitForTimeout(500); const c6 = await page.evaluate(() => JSON.stringify([0, 1, 2, 3].map((b) => TLB.notes([tlBarOf(0, b)])))); assert.notEqual(c6, JSON.stringify(plain)); await shot("web-breaks.png"); ok("chopped from here");
  await page.evaluate(() => { const e = document.getElementById("bkc"); e.value = 100; e.dispatchEvent(new Event("input")); e.dispatchEvent(new Event("change")); }); await page.waitForTimeout(500); assert.notEqual(await page.evaluate(() => JSON.stringify([0, 1, 2, 3].map((b) => TLB.notes([tlBarOf(0, b)])))), c6); ok("more of it: made again");
  /* your own */
  await page.setInputFiles("#bkfile", { name: "My loop! 98.wav", mimeType: "audio/wav", buffer: wav(4 * 240 / 98, 98) }); await page.waitForFunction(() => BRP.name === "MY LOOP"); const g = await page.evaluate(() => [+$("bkbars").value, +$("bkbpm").value]); assert(g[0] === 4 && Math.abs(g[1] - 98) < 0.2, String(g)); ok("your own file: its bars and its tempo guessed");
  await page.locator("#bkslots button").nth(1).click(); await page.selectOption("#bktrk", { value: "1" }); await page.selectOption("#bktempo", "break"); await page.click("#bkgo"); await say("On the FM-1, track 2"); await until((q) => has(q, [1, 0, 4]), "clip 2"); assert.equal(await page.evaluate(() => dev.dump.g[0]), 140); assert.equal(await page.evaluate(() => dev.smp.slots[1].name.trim()), "MY LOOP");
  assert.equal(await page.evaluate(() => TLB.notes([tlBarOf(1, 0)]).length), 4); ok("sent to break 2, at the song's tempo, four bars long: a slice a beat");
  await page.setInputFiles("#bkfile", { name: "x.wav", mimeType: "audio/wav", buffer: Buffer.from("nonsense") }); await page.waitForFunction(() => /could not be opened/.test(document.getElementById("bkhint").textContent)); ok("a file that is no sound: said so");
  /* a backup holds them */
  const [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), (async () => { await page.click('nav [data-tab="projects"]'); await page.click("#bk-save"); })()]); const f = path.join(out, "brk-backup.json"); await dl.saveAs(f);
  await off(); boot(true); await page.reload(); await page.click('nav [data-tab="projects"]'); await page.click("#connect"); await page.waitForFunction(() => !!dev && !!dev.dump, null, { timeout: 30000 }); await page.setInputFiles("#bk-file", f); await page.waitForFunction(() => /estored|read again/.test(document.getElementById("status").textContent), null, { timeout: 60000 });
  await page.click('nav [data-tab="breaks"]'); await page.waitForFunction(() => /MY LOOP/.test(document.getElementById("bkslots").textContent), null, { timeout: 20000 }); await page.locator("#bkvar button").nth(3).click(); await page.waitForTimeout(600); await until((q) => has(q, [0, 0, 4]), "restored"); assert.equal(await page.textContent("#bksay"), ""); ok("backed up, restored on a new FM-1, still a break");
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(200); await shot("web-phone-breaks.png"); assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("#p-breaks *")].filter((e) => e.getBoundingClientRect().right > 391).map((e) => e.tagName + "#" + e.id + " " + e.textContent.slice(0, 40))), []); ok("fits a phone");
  assert.deepEqual(errs, []); console.log(`companion breaks: all ok, ${n} checks`);
} catch (x) { console.error("FAIL", x, errs); await shot("web-fail.png").catch(() => {}); process.exitCode = 1; }
await browser.close(); srv.close(); host.kill(); process.exit();
