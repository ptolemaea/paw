/* ---- the Breaks page (firmware chop.c): a loop cut into 16 slices, sent to a USR slot with the same slices backwards */
const BRP = { x: null, nov: null, name: "", lib: -1, marks: [], end: 0, moved: false, drag: -1, on: -1, slot: 0, ctx: null, src: [], loop: 0, dev: null, v: 0 };
const brOk = () => tlOk() && dev.info.proto >= 16;
const brSay = (s) => { $("bksay").textContent = s; };
const brFail = (s) => { $("bkhint").textContent = s; };
const brLen = () => Math.round(+$("bkbars").value * 240 / (+$("bkbpm").value || 120) * SMP.RATE);
function brCut() {                                          /* the 16 cuts, on the grid or on the hits near it */
  if (!BRP.x) return;
  const at = Math.round((+$("bkat").value || 0) * SMP.RATE);
  ({ marks: BRP.marks, end: BRP.end } = BRK.cut(BRP.x, $("bksnap").checked ? BRP.nov : null, at, brLen()));
  BRP.moved = false; brStop(); brPaint();
}
function brTake(x, name, bpm, bars, lib) {
  brStop();
  Object.assign(BRP, { x, name, lib, nov: chopNovelty(x) });
  const g = bpm ? { bpm, bars } : BRK.guess(x.length / SMP.RATE);
  $("bkbars").value = g.bars; $("bkbpm").value = +g.bpm.toFixed(2); $("bkat").value = 0;
  brFail(lib >= 0 ? "Your own: any drum loop, in any format your browser plays. You can also drop it here." : `${name}: taken for ${g.bars} ${g.bars > 1 ? "bars" : "bar"} at ${g.bpm.toFixed(1)} BPM. Set the bars and the tempo if that is not it.`);
  brCut(); brRender();
}
async function brLib(i) {
  const b = BRK_LIB[i];
  try { brTake(Float64Array.from(await chopDecode(b64dec(b.data).buffer)), b.name, b.bpm, b.bars, i); } catch (e) { brFail(`This browser could not read the break: ${e.message}`); }
}
async function brOpen(f) {
  if (!f) return;
  try {
    const x = Float64Array.from(await chopDecode(await f.arrayBuffer()));
    if (x.length < SMP.RATE / 4) throw new Error("it is too short");
    if (x.length > SMP.RATE * 600) throw new Error("it is longer than ten minutes");
    brTake(x, f.name.replace(/\.[^.]*$/, "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").trim().slice(0, 8).trim() || "BREAK", 0, 0, -1);
  } catch (e) { brFail(`That file could not be opened: ${e.message}.`); }
}
/* ---- to hear it here */
function brStop() { BRP.src.forEach((s) => { try { s.stop(); } catch (e) { /* over */ } }); BRP.src = []; clearTimeout(BRP.loop); BRP.loop = 0; BRP.on = -1; $("bkplay").textContent = "play"; }
function brSound(a, b, when) {
  BRP.ctx = BRP.ctx || new (window.AudioContext || window.webkitAudioContext)();
  const n = Math.max(2, b - a), buf = BRP.ctx.createBuffer(1, n, SMP.RATE), d = buf.getChannelData(0), s = BRP.ctx.createBufferSource();
  for (let i = 0; i < n; i++) d[i] = (BRP.x[a + i] || 0) * Math.min(1, i / 22, (n - i) / 88);
  s.buffer = buf; s.connect(BRP.ctx.destination); s.start(when); BRP.src.push(s);
}
const brSpan = (i) => [BRP.marks[i], i < 15 ? BRP.marks[i + 1] : BRP.end];
function brOne(i) { brStop(); brSound(...brSpan(i), 0); BRP.on = i; brPaint(); BRP.loop = setTimeout(() => { BRP.on = -1; BRP.loop = 0; brPaint(); }, (brSpan(i)[1] - brSpan(i)[0]) / SMP.RATE * 1000); }
function brPlay() {
  if (BRP.loop && BRP.on < 0) { brStop(); brPaint(); return; }
  brStop();
  const len = (BRP.end - BRP.marks[0]) / SMP.RATE, go = (t0) => {
    brSound(BRP.marks[0], BRP.end, t0); if (BRP.src.length > 3) BRP.src.shift();
    BRP.loop = setTimeout(() => go(t0 + len), Math.max(0, (t0 + len - BRP.ctx.currentTime) * 1000 - 150));
  };
  BRP.ctx = BRP.ctx || new (window.AudioContext || window.webkitAudioContext)(); BRP.ctx.resume();
  go(BRP.ctx.currentTime + 0.05); $("bkplay").textContent = "stop";
}
/* ---- the wave: a little before the first cut, a little after the end */
const brView = () => { const w = BRP.end - BRP.marks[0], p = w * 0.02; return [BRP.marks[0] - p, BRP.end + p]; };
function brPaint() {
  const cv = $("bkcv"), W = cv.clientWidth, H = 150, r = window.devicePixelRatio || 1;
  if (!W || !BRP.x) return;
  cv.width = W * r; cv.height = H * r;
  const g = cv.getContext("2d"), [a, b] = brView(), X = (s) => (s - a) / (b - a) * W, col = cssv("--trk") || cssv("--t1") || "#287cff";
  g.scale(r, r); g.fillStyle = cssv("--s1") || "#0b0b0d"; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 16; i++) {
    const [p, q] = brSpan(i);
    g.fillStyle = BRP.on === i ? cssv("--s3") : i & 1 ? cssv("--s2") : cssv("--s1"); g.fillRect(X(p), 0, X(q) - X(p), H);
  }
  g.fillStyle = col;
  for (let x = 0; x < W; x++) {
    const p = Math.floor(a + x / W * (b - a)), q = Math.max(p + 1, Math.floor(a + (x + 1) / W * (b - a))), st = Math.max(1, (q - p) >> 6);
    let lo = 0, hi = 0;
    for (let i = Math.max(0, p); i < Math.min(q, BRP.x.length); i += st) { const v = BRP.x[i]; if (v < lo) lo = v; if (v > hi) hi = v; }
    g.globalAlpha = p < BRP.marks[0] || p >= BRP.end ? 0.3 : 1; g.fillRect(x, 75 - hi * 62, 1, Math.max(1, (hi - lo) * 62));
  }
  g.globalAlpha = 1; g.fillStyle = cssv("--fg"); g.font = '16px "SLOOP Terminus", ui-monospace, monospace'; g.textBaseline = "top";
  BRP.marks.forEach((m, i) => { g.fillRect(Math.round(X(m)), 0, 1, H); if (X(brSpan(i)[1]) - X(m) > 22) g.fillText(String(i + 1), X(m) + 4, 2); });
}
const brAtX = (e) => { const r = $("bkcv").getBoundingClientRect(), [a, b] = brView(); return { s: a + (e.clientX - r.left) / r.width * (b - a), u: (b - a) / r.width }; };
$("bkcv").addEventListener("pointerdown", (e) => {
  if (!BRP.x) return;
  const { s, u } = brAtX(e); let k = -1;
  BRP.marks.forEach((m, i) => { if (Math.abs(m - s) < 7 * u && (k < 0 || Math.abs(m - s) < Math.abs(BRP.marks[k] - s))) k = i; });
  if (k > 0) { BRP.drag = k; $("bkcv").setPointerCapture(e.pointerId); return; }
  for (let i = 0; i < 16; i++) if (s >= brSpan(i)[0] && s < brSpan(i)[1]) { brOne(i); return; }
});
$("bkcv").addEventListener("pointermove", (e) => {
  if (!BRP.x) return;
  const { s, u } = brAtX(e), k = BRP.drag;
  if (k < 0) { $("bkcv").style.cursor = BRP.marks.some((m, i) => i && Math.abs(m - s) < 7 * u) ? "ew-resize" : "pointer"; return; }
  BRP.marks[k] = Math.round(Math.max(BRP.marks[k - 1] + 200, Math.min((k < 15 ? BRP.marks[k + 1] : BRP.end) - 200, s))); BRP.moved = true; brPaint();
});
["pointerup", "pointercancel"].forEach((n) => $("bkcv").addEventListener(n, () => { if (BRP.drag >= 0) { const k = BRP.drag; BRP.drag = -1; brOne(k); } }));
/* ---- on the FM-1 */
const brTracks = () => (dev && TS.st ? TS.st.tr : [0, 1, 2]).filter((k) => k !== 3);
function brRender() {
  const on = !!dev && !!dev.dump, ok = on && brOk();
  $("bklib").querySelectorAll("button").forEach((b, i) => b.setAttribute("aria-pressed", String(i === BRP.lib)));
  $("bkold").hidden = !on || ok; $("bksend").hidden = $("bkchop").hidden = on && !ok;
  $("bkslots").replaceChildren(...[0, 1, 2].map((k) => { const s = ok && dev.smp && dev.smp.slots && dev.smp.slots[k]; return el("button", { type: "button", "aria-pressed": String(k === BRP.slot), text: `break ${k + 1}${s && s.zones ? `: ${s.name.trim()}` : ok ? ": empty" : ""}`, onclick: () => { BRP.slot = k; brRender(); } }); }));
  const t = $("bktrk"), keep = t.value; t.replaceChildren(...brTracks().map((k) => el("option", { value: k, text: String((TS.st ? tlRow(k) : k) + 1) })));
  if ([...t.options].some((o) => o.value === keep)) t.value = keep;
  $("bkgo").disabled = !ok || !BRP.x || smpBusy;
  $("bkvar").querySelectorAll("button").forEach((b, i) => { b.disabled = !ok; b.setAttribute("aria-pressed", String(i === BRP.v)); });
  $("bkwhere").textContent = !on ? "Connect the FM-1 to chop on it." : TS.st ? `On track ${tlRow(TS.st.sel) + 1}, the clip at bar ${TS.st.cur + 1}. Undo takes it back.` : "";
}
$("bkgo").addEventListener("click", () => op(async () => {
  while (TS.busy) await sleep(5);
  TS.busy = true; brStop();
  try {
    const t = +$("bktrk").value, k = BRP.slot, song = dev.dump.g[0], bpm = +$("bkbpm").value, how = $("bktempo").value;
    const f = how === "break" ? bpm / song : 1, { hdr, data } = BRK.slot(BRP.name, BRP.x, BRP.marks, BRP.end, +$("bkbars").value, f);
    if (dev.smp && dev.smp.slots[k].zones && !confirm(`Replace ${dev.smp.slots[k].name.trim()} in slot ${k + 1}?`)) return;
    brSay("Sending."); $("bkprog").hidden = false;
    if (!await smpUpload(k, $("bkprog"), false, null, { hdr, data })) { brSay("It did not arrive. Stop the FM-1 and send again."); return; }
    await tlTake(tlState(await tlrq([0])), true);
    await tlDo(5, t, ...v14(TS.st.cur));
    const p = (dev.names[4] || []).indexOf(`BREAK ${k + 1}`);
    if (p < 0) throw new Error("this firmware has no BREAK sounds");
    selfLoad(); parse[CMD.PRESET](await rq(req.preset(4, p)));
    if (how === "song") { await rq(req.set(1, 0, Math.max(40, Math.min(240, Math.round(bpm))))); }
    await afterSoundChange();
    const has = tlClipAt(t, TS.st.cur);
    if (!has) { await sleep(120); await brMake(0); }
    brSay(has ? `On the FM-1, track ${tlRow(t) + 1}. The clip at the cursor was left as it is.` : `On the FM-1, track ${tlRow(t) + 1}, from bar ${TS.st.cur + 1}.`);
  } catch (e) { brSay(e.message === "closed" ? "The connection was closed." : `It did not work: ${e.message}`); } finally { TS.busy = false; $("bkprog").hidden = true; brRender(); }
}));
async function brMake(v) { await tlDo(21, v, +$("bkc").value, +$("bkr").value, +$("bkx").value); BRP.v = v; }
const brChop = (v) => tlAct(async () => {
  const s = tlState(await tlrq([0])); await tlTake(s, true);
  if (!/^BREAK /.test((dev.names[dev.dump.engine] || [])[dev.dump.preset] || "") && s.sel === dev.sel && dev.dump.engine !== 4) { brSay(""); $("bkwhere").textContent = "The track selected plays no break. Send one first, or pick its track on the Timeline page."; return; }
  await brMake(v); brRender();
});
$("bkvar").append(...Array.from({ length: 16 }, (_, i) => el("button", { type: "button", text: i ? String(i) : "as it is", onclick: () => brChop(i) })));
["bkc", "bkr", "bkx"].forEach((id) => { const e = $(id), o = e.parentNode.querySelector("output"); o.textContent = e.value; e.addEventListener("input", () => { o.textContent = e.value; }); e.addEventListener("change", () => { if (BRP.v && brOk()) brChop(BRP.v); }); });
$("bklib").append(...BRK_LIB.map((b, i) => el("button", { type: "button", text: `${b.name.toLowerCase()}, ${Math.round(b.bpm)} bpm`, onclick: () => brLib(i) })));
$("bkopen").addEventListener("click", () => $("bkfile").click());
$("bkfile").addEventListener("change", () => { const f = $("bkfile").files[0]; $("bkfile").value = ""; brOpen(f); });
$("bkplay").addEventListener("click", () => { if (BRP.x) brPlay(); });
["bkbars", "bkbpm", "bkat", "bksnap"].forEach((id) => $(id).addEventListener("change", (e) => {
  if (id === "bkbars" && BRP.lib < 0 && BRP.x) { const d = BRP.x.length / SMP.RATE - (+$("bkat").value || 0), b = +$("bkbars").value * 240 / d; if (Math.abs(+$("bkbpm").value * d / 240 - Math.round(+$("bkbpm").value * d / 240)) < 0.02 && b >= 60 && b <= 240) $("bkbpm").value = +b.toFixed(2); }
  brCut();
}));
{ const p = $("p-breaks");
  p.addEventListener("dragover", (e) => { e.preventDefault(); }); p.addEventListener("drop", (e) => { e.preventDefault(); brOpen(e.dataTransfer.files[0]); }); }
window.addEventListener("resize", () => { if (tab === "breaks") brPaint(); });
function brShow() {
  if (tab !== "breaks") { if (BRP.loop) brStop(); return; }
  if (!BRP.x) brLib(0);
  brRender(); requestAnimationFrame(brPaint);
  if (brOk() && dev.dump && BRP.dev !== dev) { BRP.dev = dev; tlAct(async () => { if (!dev.smp) await smpInfo(); await tlTake(tlState(await tlrq([0])), true); $("bktrk").value = String(TS.st.sel === 3 ? 0 : TS.st.sel); $("bktempo").value = TS.st.end ? "break" : "song"; brRender(); }); }
  else if (brOk() && dev.dump) tlAct(async () => { await tlTake(tlState(await tlrq([0])), true); brRender(); });
}
