/* The companion in Chromium against the firmware's own code (tests/tl_host.c, a native process):
     node web/timeline/test_e2e.mjs [OUTDIR]        needs Playwright and build/host/tl_host (tests/run_timeline.sh) */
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
const HOOK = ["TS", "ST", "TLB", "TH2", "THEME", "tlClips", "tlNW", "tlBarOf", "stSet", "LI", "liMask"].map((k) => `if (!Object.getOwnPropertyDescriptor(window, "${k}")) Object.defineProperty(window, "${k}", { get: () => ${k} });`).join("\n");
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
try {
  boot(true);
  await page.goto(url);
  await shot("web-start.png");
  await page.click("#connect");
  await until((s) => s.clips, "connect", 30000); ok("connects and opens on the timeline");
  await page.mouse.dblclick(...await at(0, 0.5)); await until((s) => has(s, [0, 0, 4]), "new clip"); ok("double-click makes a clip");
  /* notes: click three into the piano roll */
  const nb = async (s, note) => { await page.evaluate((x) => { document.getElementById("tlnwrap").scrollTop = (108 - x) * 14 - 100; }, note); const r = await page.locator("#tlncv").boundingBox(), u = await page.evaluate(() => tlNW()); return [r.x + 74 + (s + 0.4) * u, r.y + (108 - note) * 14 + 7]; };
  for (const [s, p] of [[0, 60], [4, 63], [8, 67], [16, 58], [24, 65], [32, 60], [40, 63], [48, 56], [56, 62]]) { await page.mouse.click(...await nb(s, p)); await page.waitForTimeout(90); }
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => TS.nt.notes.length), 9);
  const a = await nb(0, 60), u = await page.evaluate(() => tlNW()); await drag([a[0] + u * 0.4, a[1]], [a[0] + u * 3.3, a[1]]);
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => TLB.notes([0, 1, 2, 3].map((b) => tlBarOf(0, b))).find((q) => q.at === 0).len), 4, "note length on the FM-1"); ok("notes drawn, stretched, read back from the FM-1");
  await page.keyboard.press("Control+z"); await until(() => true, ""); await page.waitForTimeout(300);
  assert.notEqual(await page.evaluate(() => { const q = TLB.notes([0, 1, 2, 3].map((b) => tlBarOf(0, b))).find((x) => x.at === 0); return q && q.len; }), 4); await page.keyboard.press("Control+Shift+z"); ok("undo, redo a note edit");
  await page.mouse.dblclick(...await at(3, 0.5)); await until((s) => has(s, [3, 0, 4]), "drum clip");
  const db = async (s, l) => { const r = await page.locator("#tlncv").boundingBox(), w = await page.evaluate(() => tlNW()); await page.evaluate(() => { document.getElementById("tlnwrap").scrollTop = 0; }); return [r.x + 74 + (s + 0.5) * w, r.y + l * 20 + 10]; };
  await page.evaluate(() => { document.getElementById("tlnwrap").scrollTop = 0; });
  for (let s = 0; s < 64; s += 4) await page.mouse.click(...await db(s, s % 8 ? 1 : 0)); await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => { let c = 0; for (let b = 0; b < 4; b++) tlBarOf(3, b).steps.forEach((x) => { for (let l = 0; l < 16; l++) c += TLB.drum.has(x, l) ? 1 : 0; }); return c; }), 16); ok("sixteen drum hits");
  const e = await at(3, 4); await drag([e[0] - 4, e[1]], [e[0] - 4 + 34 * 12, e[1]]); await until((s) => has(s, [3, 0, 16]), "stretch"); ok("drag the edge: the clip repeats to 16 bars");
  await page.mouse.click(...await at(0, 1.5)); await page.keyboard.press("Control+d"); await until((s) => has(s, [0, 4, 4]), "dup"); ok("Ctrl + D");
  await drag(await at(0, 5.5), await at(1, 9.5)); await until((s) => has(s, [1, 8, 4]) && !has(s, [0, 4, 4]), "move"); ok("drag to another track, another bar");
  await drag(await at(0, 1.5), await at(2, 5.5), { alt: true }); await until((s) => has(s, [2, 4, 4]) && has(s, [0, 0, 4]), "copy"); ok("Alt + drag copies");
  await page.mouse.click(...await at(0, 0.5)); await page.keyboard.press("Control+d"); await page.waitForTimeout(150); await page.keyboard.press("Control+d"); await until((s) => has(s, [0, 8, 4]), "dup2");
  await page.mouse.click(...await at(3, 6.5)); await page.keyboard.press("Control+e"); await until((s) => has(s, [3, 0, 6]) && has(s, [3, 6, 10]), "split"); ok("split at the cursor"); await page.keyboard.press("Control+z"); await until((s) => has(s, [3, 0, 16]), "undo split");
  for (const [b, v] of [[0, 1], [4, 2], [8, 3], [12, 5]]) { await page.mouse.click(...await at(-1, b + 0.5, 42)); await until((s) => s.cur === b, "cursor"); await page.selectOption("#tlmark", String(v)); await until((s) => s.marks.some((m) => m.bar === b && m.name === v), "mark"); } ok("sections named");
  await page.mouse.click(...await at(1, 9.5)); await page.keyboard.press("l"); await until((s) => s.loop && s.la === 8 && s.ln === 4, "loop"); ok("loop the clip"); await page.click("#tlloop"); await until((s) => !s.loop, "loop off");
  await page.fill("#tlbpm", "174"); await page.keyboard.press("Tab"); await page.mouse.click(...await at(-1, 0.5, 42));
  await page.locator("#tlscroll").focus(); await page.keyboard.press("Space"); await until((s) => s.playing && s.bar >= 2, "play", 9000); await shot("web-timeline.png"); ok("plays, the play head moves"); await page.keyboard.press("Space"); await until((s) => !s.playing, "stop");
  /* files */
  const before = (await st()).clips; let [dl] = await Promise.all([page.waitForEvent("download"), page.click("#tlsave")]); const song = path.join(out, "e2e.slooptimeline"); await dl.saveAs(song);
  [dl] = await Promise.all([page.waitForEvent("download"), page.click("#tlmidi")]); await dl.saveAs(path.join(out, "e2e.mid")); ok("song file, MIDI file");
  await page.mouse.click(...await at(3, 2.5)); await page.keyboard.press("Delete"); await until((s) => !s.clips.some((c) => c[0] === 3), "delete");
  await page.setInputFiles("#tlfile", song); await until((s) => JSON.stringify(s.clips) === JSON.stringify(before) && s.marks.length === 4, "open song", 15000); ok("deleted a track, opened the file: all back");
  const raw = JSON.parse(fs.readFileSync(song)), im = Buffer.from(raw.image, "base64"); im[300] ^= 1; fs.writeFileSync(path.join(out, "bad.slooptimeline"), JSON.stringify({ ...raw, image: im.toString("base64") })); await page.setInputFiles("#tlfile", path.join(out, "bad.slooptimeline")); await page.waitForTimeout(300); assert.match(await page.textContent("#tlsay"), /damaged/); ok("a damaged file is refused");
  await page.click("#tlkeep"); await page.waitForTimeout(600);
  /* the studio */
  await page.click('nav [data-tab="theme"]'); await page.waitForTimeout(500); await shot("web-theme.png");
  assert.equal(await page.locator(".tsslot").count(), 8);
  await page.locator("#tsgrp button").nth(1).click(); await page.locator("#tsgal button").first().click(); await page.waitForTimeout(100); await shot("web-theme-light.png");
  for (const g of [0, 1, 2, 3]) { await page.locator("#tsgrp button").nth(g).click(); assert(await page.locator("#tsgal button").count() >= 3); }
  await page.locator("#tsgrp button").nth(2).click(); await page.locator("#tsgal button").nth(1).click();
  await page.check("#tslive"); await page.waitForTimeout(300); send([0x53]); await page.waitForTimeout(200); ok("tried live on the FM-1");
  await page.fill('.tsc[data-k="trk0"] input[type=text]', "#12e0ff"); await page.keyboard.press("Enter"); assert.equal(await page.evaluate(() => THEME.hex(ST.t.trk[0])), "#12e0ff"); await page.click("#tsundo"); assert.notEqual(await page.evaluate(() => THEME.hex(ST.t.trk[0])), "#12e0ff"); await page.click("#tsredo"); ok("a colour typed, undo, redo");
  await page.locator('#tstune input[data-k="hue"]').fill("60"); await page.locator('#tstune input[data-k="hue"]').fill("0"); assert.equal(await page.evaluate(() => THEME.hex(ST.t.trk[0])), "#12e0ff"); ok("hue there and back leaves it as it was");
  await page.fill("#tsname", "MINE"); await page.locator(".tsslot button").first().click(); await page.waitForFunction(() => ST.slots && ST.slots[0].used && ST.slots[0].name === "MINE", null, { timeout: 5000 }); await page.waitForTimeout(200); send([0x53]); ok("kept in place 1 of the FM-1");
  const code = await page.inputValue("#tscode"); await page.click("#tsrnd"); assert.notEqual(await page.inputValue("#tscode"), code); await page.fill("#tscode", code); assert.equal(await page.evaluate(() => TH2.code(ST.t)), code); ok("a theme line pasted");
  await page.click("#tskeep"); await page.fill('.tsc[data-k="c4"] input[type=text]', "#202020"); await page.keyboard.press("Enter"); await page.evaluate(() => { const t = TH2.copy(ST.t); t.bg = [10, 10, 10]; t.c = t.c.map(() => [30, 30, 30]); stSet(t); }); assert(await page.isVisible("#tsfix")); await page.click("#tsfix"); assert(!(await page.evaluate(() => TH2.issues(ST.t).some((x) => x.key === "text")))); ok("an unreadable theme is caught and fixed");
  await page.locator("#tsgrp button").nth(1).click(); await page.locator("#tsgal button").nth(1).click(); await page.check("#tsskin"); for (const [i, v] of ["song", "play", "rec", "arrange", "mixer", "sound"].entries()) { await page.locator("#tsscr button").nth(i).click(); await shot(`web-scr-${v}.png`, "#tscv"); }
  await shot("web-skin.png"); await page.click('nav [data-tab="timeline"]'); await page.waitForTimeout(300); await shot("web-timeline-light.png"); await page.click('nav [data-tab="theme"]'); await page.uncheck("#tsskin"); ok("the editor dressed in the theme");
  /* the lights */
  await page.click('nav [data-tab="lights"]'); await page.waitForFunction(() => LI.c && LI.now); await shot("web-lights-0.png");
  const li = () => page.evaluate(() => ({ c: LI.c, now: LI.now, saved: LI.saved, wait: LI.wait })), lit = async (f, w) => { const t = Date.now(); for (;;) { const s = await li(); if (!s.wait && f(s)) return s; if (Date.now() - t > 5000) throw new Error(w + ": " + JSON.stringify(s)); await page.waitForTimeout(50); } };
  await lit((s) => s.c.lvl === 0 && s.c.btn === 0x3FFF && !s.now[2].btn, "as made");
  await page.click('#lipre button:has-text("dark room")'); await lit((s) => s.c.lvl === 6 && s.now[2].btn && s.now[2].keys === ((1 << 7) | (1 << 19)), "dark room"); ok("lights: a ready-made setting, on the FM-1 at once");
  await page.click('#likeys button[data-i="0"]'); await lit((s) => s.c.keys === 7 && s.now[2].keys === ((1 << 7) | (1 << 19) | 1), "a key"); await page.click('#libtns button[data-i="0"]'); await lit((s) => !(s.c.btn & 1) && !(s.now[2].btn & 1), "a button"); ok("lights: a key and a button picked on the drawing");
  await page.selectOption("#likmode", "2"); await lit((s) => s.c.keys === 2, "white"); await page.click('.seg[data-f="lit"] button:nth-child(3)'); await page.click('.seg[data-f="play"] button:nth-child(3)'); await page.uncheck("#lipage"); await page.uncheck("#lihits"); await page.selectOption("#liidle", "3"); await lit((s) => s.c.lit === 2 && s.c.play === 2 && s.c.flags === 4 && s.c.idle === 3, "the rest"); ok("lights: brightness, PLAY, page button, drum hits, lights out");
  await page.click("#liundo"); await lit((s) => s.c.idle === 0, "undo"); for (const v of ["1", "3", "5", "8", "7"]) await page.locator("#lilvl").fill(v); await lit((s) => s.c.lvl === 7, "slider"); await shot("web-lights.png");
  await page.locator("#liidle").scrollIntoViewIfNeeded(); await shot("web-lights-2.png"); await page.selectOption("#likmode", "7"); await page.locator('#lipre button').nth(2).click(); await page.waitForTimeout(400); await shot("web-lights-3.png"); await page.click("#liundo"); await page.click("#liundo"); await lit((s) => s.c.lvl === 7 && s.c.keys === 2, "undo twice"); await lit((s) => s.saved, "saved by itself"); ok("lights: undo, the slider, kept by themselves"); const lights = (await li()).c;
  /* a backup holds the song, the themes, the lights; restored on an FM-1 as new */
  await page.click('nav [data-tab="projects"]'); [dl] = await Promise.all([page.waitForEvent("download", { timeout: 60000 }), page.click("#bk-save")]); const bkf = path.join(out, "e2e-backup.json"); await dl.saveAs(bkf); { const b = JSON.parse(fs.readFileSync(bkf)); assert(b.timeline.song && b.timeline.themes[0] && b.timeline.lights.lvl === 7); }
  await page.click('nav [data-tab="lights"]'); await page.click("#lireset"); await lit((s) => s.c.lvl === 0, "reset"); await page.click('nav [data-tab="theme"]'); await page.locator(".tsslot button.warn").first().click(); await page.waitForFunction(() => ST.slots && !ST.slots[0].used); await page.click('nav [data-tab="timeline"]'); await page.mouse.click(...await at(3, 2.5)); await page.keyboard.press("Delete"); await until((s) => !s.clips.some((c) => c[0] === 3), "delete");
  await page.click('nav [data-tab="projects"]'); await page.setInputFiles("#bk-file", bkf); await page.waitForFunction(() => /estored/.test(document.getElementById("status").textContent), null, { timeout: 60000 }); await page.click('nav [data-tab="timeline"]'); await until((s) => JSON.stringify(s.clips) === JSON.stringify(before), "song restored", 15000); await page.click('nav [data-tab="lights"]'); await lit((s) => JSON.stringify(s.c) === JSON.stringify(lights), "lights restored"); await page.click('nav [data-tab="theme"]'); await page.waitForFunction(() => ST.slots && ST.slots[0].name === "MINE"); ok("a backup brings back the song, the themes and the lights");
  for (const tb of ["live", "sound", "tracks", "mod", "system"]) { const b = page.locator(`nav [data-tab="${tb}"]`); if (await b.count() && await b.isVisible()) { await b.click(); await page.waitForTimeout(250); await shot(`web-tab-${tb}.png`); } } ok("the other pages open");
  /* the power goes: all is there again */
  await off(); boot(false); await page.reload(); await page.click('nav [data-tab="timeline"]'); await page.click("#connect"); await until((s) => JSON.stringify(s.clips) === JSON.stringify(before) && s.marks.length === 4, "after power-off", 30000); await page.click('nav [data-tab="theme"]'); await page.waitForFunction(() => ST.slots && ST.slots[0].name === "MINE"); await page.click('nav [data-tab="lights"]'); await lit((s) => JSON.stringify(s.c) === JSON.stringify(lights), "lights after power-off"); ok("switched off and on: the song, the theme and the lights are there");
  await page.setViewportSize({ width: 390, height: 800 }); await page.waitForTimeout(200); await shot("web-phone-theme.png"); await page.click('nav [data-tab="timeline"]'); await page.waitForTimeout(300); await shot("web-phone-timeline.png"); await page.click('nav [data-tab="lights"]'); await page.waitForTimeout(300); await shot("web-phone-lights.png");
  assert.deepEqual(errs, []); await off();
  console.log("companion end to end: all ok,", n, "checks");
} catch (x) { await shot("web-fail.png").catch(() => {}); console.error(x, errs); process.exitCode = 1; }
await browser.close(); srv.close(); host.kill(); process.exit();
