/* ---- "Export as": the song to WAV, MP3 or OGG. The FM-1's own code runs here (web/timeline/export/engine.c, WebAssembly): the song,
   the samples and the banks are copied into it as into an FM-1, it plays them, and what it plays is written to the file. */
const EXP = { on: false, stop: false, objs: new Map(), bytes: new Map(), RATE: 44100, PASSES: 32, TAIL: 12 };
const expSay = (s) => { $("expsay").textContent = s; };
const expBar = (f) => { $("expprog").hidden = f == null; if (f != null) $("expprog").value = f; };
async function expLoad(id) {                                /* a module kept in the page: base64 of its gzip */
  if (!EXP.bytes.has(id)) {
    const z = Uint8Array.from(atob($(id).textContent.trim()), (c) => c.charCodeAt(0));
    EXP.bytes.set(id, new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()));
  }
  return EXP.bytes.get(id);
}
async function expEngine() {
  let x = null;
  const wasi = { environ_get: () => 0, environ_sizes_get: (n, z) => { const d = new DataView(x.memory.buffer); d.setUint32(n, 0, true); d.setUint32(z, 0, true); return 0; }, proc_exit: (c) => { throw new Error("The sound engine stopped (" + c + ")."); } };
  x = (await WebAssembly.instantiate(await expLoad("x-engine"), { wasi_snapshot_preview1: wasi })).instance.exports;
  x._initialize(); x.paw_boot();
  const ask = async ([cmd, args]) => {                      /* a request to it, as to the FM-1 (rq) */
    const f = frame(cmd, args);
    new Uint8Array(x.memory.buffer, x.paw_msg(), f.length).set(f);
    for (let k = 0, n = x.paw_in(f.length); k < 40; k++, n = x.paw_in(0)) {
      const out = new Uint8Array(x.memory.buffer, x.paw_out(), n).slice();
      for (let a = 0, b; (b = out.indexOf(0xF7, a)) >= 0; a = b + 1) { const u = unframe(out.subarray(a, b + 1)); if (u && u.cmd === cmd && !PUSH.has(u.cmd) && replyMatches(cmd, args, u.a)) return u.a; }
    }
    throw new Error("The sound engine did not answer (" + cmd + ").");
  };
  return { x, ask };
}
/* out of the FM-1: the settings, the FM6 and SYN banks and the samples (those that have not changed since the last export are kept) */
async function expObjects(prog) {
  const L = parse[CMD.BK_LIST](await rq(req.bkList(), { timeout: 5000, retries: 0 }));
  if (L.rc) throw new Error(L.rc === 3 ? "Stop the song first." : "The FM-1's memory could not be read.");
  const it = L.items.filter((o) => [1, 8, 9, 32, 33, 34].includes(o.id)), all = it.reduce((s, o) => s + o.len, 0) || 1, out = [];
  let done = 0;
  for (const o of it) {
    let k = EXP.objs.get(o.id);
    if (!k || k.crc !== o.crc || k.data.length !== o.len) { k = { crc: o.crc, data: o.len ? await bkReadObj(rq, o) : new Uint8Array(0) }; EXP.objs.set(o.id, k); }
    out.push({ id: o.id, len: o.len, crc: o.crc, data: b64enc(k.data) });
    prog((done += o.len) / all);
    if (EXP.stop) throw new Error("");
  }
  return out;
}
function expWav(chunks, frames) {
  const h = new DataView(new ArrayBuffer(44)), s = (o, t) => [...t].forEach((c, k) => h.setUint8(o + k, c.charCodeAt(0))), n = frames * 4;
  s(0, "RIFF"); h.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 2, true); h.setUint32(24, EXP.RATE, true);
  h.setUint32(28, EXP.RATE * 4, true); h.setUint16(32, 4, true); h.setUint16(34, 16, true); s(36, "data"); h.setUint32(40, n, true);
  return new Blob([h.buffer, ...chunks], { type: "audio/wav" });
}
const EXPF = {
  wav: async () => { const c = []; return { put: (p) => c.push(p), end: (n) => expWav(c, n) }; },
  mp3: () => expEnc("audio/mpeg", "x-mp3", { bitrate: 320 }),
  ogg: () => expEnc("audio/ogg", "x-ogg", { vbrQuality: 8 }),
};
async function expEnc(type, id, o) {
  const e = await WasmMediaEncoder.createEncoder(type, (await expLoad(id)).buffer), c = [];
  e.configure({ sampleRate: EXP.RATE, channels: 2, ...o });
  return {
    put(p) { const n = p.length / 2, l = new Float32Array(n), r = new Float32Array(n); for (let k = 0; k < n; k++) { l[k] = p[2 * k] / 32768; r[k] = p[2 * k + 1] / 32768; } c.push(e.encode([l, r]).slice()); },
    end() { c.push(e.finalize().slice()); return new Blob(c, { type }); },
  };
}
const expYield = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });   /* (not a timer: those are slowed down in a tab that is not in front) */
/* the engine plays the song from bar 1; the end: when what still sounds has died away, TAIL seconds at most (then faded) */
async function expRender(x, to, prog) {
  x.paw_play();
  const bars = x.paw_bars() || 1;
  let frames = 0, tail = 0, still = 0, was = Date.now();
  for (;;) {
    const n = x.paw_render(EXP.PASSES), p = new Int16Array(x.memory.buffer, x.paw_pcm(), n * 2).slice();
    if (!x.paw_playing()) {
      let top = 0;
      for (const v of p) if (v > top || -v > top) top = Math.abs(v);
      tail += n; still = top < 4 ? still + 1 : 0;           /* (4 of 32768: -78 dB) */
      if (tail >= EXP.TAIL * EXP.RATE) { for (let k = 0; k < p.length; k++) p[k] = p[k] * (1 - k / p.length); still = 1; }
    }
    to.put(p); frames += n;
    if (still) return frames;
    if (frames > EXP.RATE * 3600) throw new Error("The song does not end.");
    if (Date.now() - was > 40) { prog(x.paw_playing() ? x.paw_bar() / bars : 1); await expYield(); was = Date.now(); }
    if (EXP.stop) throw new Error("");
  }
}
const expTime = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
function expBusy(on) {
  EXP.on = on; EXP.stop = false;
  for (const b of $("expbtns").querySelectorAll("button")) b.disabled = on;
  $("expstop").hidden = !on;
  if (!on) expBar(null);
}
async function expSong(kind) {
  if (EXP.on) return;
  if (!TS.st || !TS.st.end) { expSay("The song is empty."); return; }
  expBusy(true);
  let from = null, err = null;
  try {
    expSay("Copying the song from the FM-1..."); expBar(0);
    await tlAct(async () => {                               /* (tlAct: nothing else is asked meanwhile) */
      try {
        if (TS.st.playing || TS.st.rec) throw new Error("Stop the song first, then export it.");
        from = { ...(await tlImage()), name: `Song ${tlStamp()}` };
        from.objects = await expObjects(expBar);
      } catch (e) { err = e; } finally { tlProg(null); }
    });
    if (err) throw err;
    if (!from) throw new Error("The FM-1 did not answer. Try again.");
    expSay("Loading the sound engine..."); await expYield();
    const { x, ask } = await expEngine();
    await backupRestore(ask, { format: BK.FORMAT, version: BK.VERSION, firmware: dev ? dev.info.version : "PAW", objects: from.objects, timeline: {} });
    await tlSend(from.img, from.more, (a, o) => ask([TLP.TL, a], o), expBar);
    if (EXP.stop) throw new Error("");
    const to = await EXPF[kind]();
    expSay(`Writing the ${kind.toUpperCase()}...`);
    const frames = await expRender(x, to, expBar), blob = to.end(frames);
    downloadBytes(`${from.name}.${kind}`, blob);
    expSay(`${from.name}.${kind} saved: ${expTime(frames / EXP.RATE)}, ${(blob.size / 1048576).toFixed(1)} MB.`);
  } catch (e) {
    expSay(EXP.stop ? "Export stopped." : e.message || "The export did not work. Try again.");
    if (!EXP.stop) console.warn(e);
  } finally { expBusy(false); }
}
for (const k of ["wav", "mp3", "ogg"]) $("exp" + k).addEventListener("click", () => expSong(k));
$("expstop").addEventListener("click", () => { EXP.stop = true; });
