/* node web/timeline/test_core.mjs: the timeline's bar format, the whole-song MIDI file, the themes */
import fs from "node:fs"; import vm from "node:vm"; import assert from "node:assert/strict";
const html = fs.readFileSync(new URL("../editor.html", import.meta.url), "utf8");
const code = html.slice(html.indexOf("/*PROTO-BEGIN*/"), html.indexOf("/*PROTO-END*/"));
const box = { console, TextEncoder, TextDecoder, atob, btoa, Uint8Array, Math };
vm.createContext(box);
vm.runInContext(code + "\n;globalThis.X={TLP,TLB,tlClips,tlMidi,TH2,TH2_GALLERY,THEME,crc32,b64enc,b64dec};", box);
const X = box.X, J = (x) => JSON.parse(JSON.stringify(x));
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
for (const drum of [false, true]) for (let i = 0; i < 1500; i++) {
  const o = X.TLB.empty(drum);
  if (drum) { for (let k = rnd(30); k--;) X.TLB.drum.set(o.steps[rnd(16)], rnd(16), true, rnd(4)); }
  const e = X.TLB.encode(o, drum), d = X.TLB.decode(e, drum);
  assert.deepEqual([...X.TLB.encode(d, drum)], [...e]);
}
/* notes in, notes out, over four bars */
for (let i = 0; i < 800; i++) {
  const n = 1 + rnd(4), bars = Array.from({ length: n }, () => X.TLB.empty(false)), notes = [];
  for (let k = 1 + rnd(8); k--;) { const at = rnd(n * 16), len = 1 + rnd(Math.min(12, n * 16 - at)); if (!notes.some((q) => q.note === 40 + k) ) notes.push({ at, len, note: 40 + k, lvl: 0, rat: 0, vel: 0, acc: 0, slide: 0, leg: 0 }); }
  X.TLB.write(bars, notes, false);
  const back = X.TLB.notes(bars.map((b) => X.TLB.decode(X.TLB.encode(b, false), false)));
  const on = (l) => { const s = new Set(); l.forEach((q) => s.add(q.at + ":" + q.note)); return s; }, A = on(notes), B = on(back);
  for (const x of B) assert(A.has(x), "a note from nowhere " + x);
  if (notes.length <= 4) assert.equal(B.size, A.size);
}
const ok = [];
for (const g of X.TH2_GALLERY) {
  const c = X.TH2.code(g.t), t = X.TH2.fromCode(c), b = X.TH2.encode(g.t);
  assert.equal(b.length, 56); assert.equal(X.TH2.code(t), c, g.name);
  assert.deepEqual([...X.TH2.encode(X.TH2.decode(b))], [...b], g.name);
  const is = X.TH2.issues(g.t); if (is.length) ok.push(g.name + ": " + is.map((x) => x.key + (x.i ?? "")).join(","));
}
assert.deepEqual(ok, [], "gallery themes hard to read");
for (let i = 0; i < 300; i++) { const t = X.TH2.from([rnd(256), rnd(256), rnd(256)], i & 1 ? "light" : "dark"); assert.equal(X.TH2.issues(X.TH2.fix(t)).filter((x) => x.key !== "near").length, 0); }
for (const s of ["", "SLOOP-THEME-2:", "x", "SLOOP-THEME-1:zz"]) assert.equal(X.TH2.fromCode(s), null);
const bars = Array.from({ length: 2 }, () => X.TLB.empty(false)); X.TLB.write(bars, [{ at: 0, len: 20, note: 60, lvl: 0, rat: 0, vel: 0, acc: 0, slide: 0, leg: 0 }], false);
const dr = X.TLB.empty(true); X.TLB.drum.set(dr.steps[0], 0, true, 0);
fs.writeFileSync("/tmp/tl.mid", X.tlMidi({ bpm: 120, marks: [{ bar: 0, name: 1 }], tracks: [{ name: "A", bars }, { name: "B", bars: [null, null] }, { name: "C", bars: [] }, { name: "D", bars: [dr, null] }] }));
console.log("timeline core: ok,", X.TH2_GALLERY.length, "themes");
