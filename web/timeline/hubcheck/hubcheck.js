// SPDX-License-Identifier: GPL-3.0-only
// The Firmware Hub's checks before a listing (thefirmwarehub.com/kb/#listed), run on a real FM-1: Felucca's update code
// (web/fm1ota.js) with the released PAW, SLOOP and the official V15 in the page.
const PKG = /*PKG*/{};                       // paw, sloop, v15: { name, id, sha, file }
const STEPS = [
  { id: "leave", from: "paw", to: "sloop", t: "Leave PAW for another firmware", w: "Installs SLOOP while PAW is running." },
  { id: "custom", from: "sloop", to: "paw", t: "Install PAW over another firmware", w: "Installs PAW while SLOOP is running." },
  { id: "official", from: "paw", to: "v15", t: "Leave PAW for the official firmware", w: "Installs the official V15 while PAW is running." },
  { id: "stock", from: "v15", to: "paw", t: "Install PAW over the official firmware", w: "Installs PAW while V15 is running." },
  { id: "cut", from: "paw", to: "paw", t: "Finish an update after the cable is pulled", w: "You pull the cable while PAW is being written." },
  { id: "usb", t: "Answer over USB with PAW's own number", w: "Reads the MIDI port's name and the identity." },
  { id: "play", t: "Play notes at the end", w: "You press a few keys and listen." },
];
const $ = (id) => document.getElementById(id), el = (t, o = {}, ...k) => { const e = Object.assign(document.createElement(t), o); e.append(...k); return e; };
const ANY = () => true, KEY = "paw-hubcheck-" + PKG.paw.id;
const oops = (code, msg) => Object.assign(new Error(msg || code), { code });

let S = { res: {}, log: [], pending: null, ports: [] }, midi = null, busy = false, wake = null;
try { const o = JSON.parse(localStorage.getItem(KEY)); if (o && o.res) S = o; } catch (e) { /* a page that can't keep anything */ }
const keep = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* the same */ } };
const log = (t) => { S.log.push(new Date().toTimeString().slice(0, 8) + " " + t); if (S.log.length > 400) S.log.shift(); keep(); };

const TEXT = {
  nomidi: "The browser blocked MIDI. Allow MIDI devices in the site settings next to the address bar, then try again.",
  notfound: "The FM-1 wasn't found. Check that it is on and that the cable carries data, and close other apps and tabs that use MIDI.",
  model: "The connected device isn't an FM-1.",
  lost: "The connection dropped. Plug the cable back in and try again.",
  stopped: "The FM-1 stopped asking for data. Unplug the cable, plug it back in and try again.",
  noloader: "The FM-1 didn't come back in update mode. Unplug the cable, plug it back in and try again.",
  noreturn: "The firmware is written, but the FM-1 didn't restart by itself. Switch it off and on, then try again.",
  mismatch: "The FM-1 started a different firmware from the one that was written.",
  foreign: "The FM-1 is in the update mode of a firmware this page doesn't have. Finish that update with its own installer first.",
  badreq: "The FM-1 asked for data outside the firmware file.",
  notpulled: "The update finished before the cable came out, so this check has to run again.",
  early: "The cable came out before PAW was being written, so nothing was tested. Wait for the pink box next time.",
  notloader: "The FM-1 came back without its update mode, so the update couldn't be finished.",
  port: "The FM-1 answers, but not as PAW, or its MIDI port has a name the hub may not know.",
  no: "You answered No.",
};

/* ------------------------------------------------ the firmware files --- */
const images = {};
async function image(k) {
  if (images[k]) return images[k];
  const z = Uint8Array.from(atob($("p-" + k).textContent.trim()), (c) => c.charCodeAt(0));
  const b = new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer());
  if (productOf(b) !== PKG[k].id || (self.crypto && crypto.subtle && await sha256hex(b) !== PKG[k].sha)) throw new Error(`the ${PKG[k].name} file in this page is damaged`);
  return images[k] = logicalImage(b);
}

/* ------------------------------------------------ the update, watched --- */
class Watched extends Updater {
  constructor(access) { super(access, log); this.onread = null; this.cut = null; this.reads = 0; }
  async serve(link, img, end, idle, cb) {
    const writing = end === 0xF0000000; let last = Date.now(), stop = false;
    const main = super.serve(link, img, end, idle, (n, a) => { last = Date.now(); this.reads = n; if (this.onread) this.onread(writing, n, Math.min(99, n * 512 / img.length * 100)); if (cb) cb(n, a); });
    if (!writing || !this.cut) return main;
    // a pulled cable: the port goes, or the questions stop and then the port goes
    const gone = (async () => { while (!stop) { await sleep(200); if (link.lost || (this.cut.asked && Date.now() - last > 8000)) return { served: this.reads, finished: false, lost: true, link }; } })();
    main.catch(() => {});
    const r = await Promise.race([main, gone]); stop = true;
    if (r.lost) { const t = Date.now(); while (!link.lost && Date.now() - t < 10000) await sleep(200); if (!link.lost) throw oops("stopped"); }
    return r;
  }
}
const nameOf = (id) => Object.keys(PKG).find((k) => PKG[k].id === id) || null;
const known = (id) => { const k = nameOf(id); return k ? PKG[k].name : id; };

async function look(up, ms = 15000) {           // what the FM-1 is now: { ota, text, name }
  const d = await up.waitFor(ANY, ms, true);
  if (!d) throw oops("notfound", "no FM-1" + up.seen());
  d.link.close();
  log(`found ${d.id.text} on "${d.name}"`);
  return { ota: IS_OTA(d.id), ours: OUR_LOADER(d.id), text: d.id.text, name: d.name };
}

const phase = (say, bar) => (k, a) => {
  if (k !== "verify" && k !== "write") log(k + (a ? " " + a : ""));
  if (k === "verify") say("Checking the file.");
  if (k === "loader") { say("The FM-1 is switching to update mode."); bar(8); }
  if (k === "write") say("Writing. Leave the cable in.");
  if (k === "reboot") { say("The FM-1 is restarting."); bar(99); }
};

async function put(up, k, on) {
  const img = await image(k);
  S.pending = k; keep(); log(`install ${PKG[k].name}`);
  await up.install(img, PKG[k].id, on);
  S.pending = null; keep();
}

async function finish(up, now, on, say) {       // an update that was cut off, whichever it was
  const k = now.ours ? (S.pending && S.pending !== "v15" ? S.pending : "paw") : /^ota-FM-1_015$/i.test(now.text) ? "v15" : null;
  if (!k) throw oops("foreign", now.text);
  say(`Finishing the update to ${PKG[k].name}.`); log(`resume ${PKG[k].name}`);
  if (!await up.resume(await image(k), on, { product: PKG[k].id })) throw oops("lost", `the update stopped after ${up.reads} reads`);
  S.pending = null; keep();
  return k;
}

/* ------------------------------------------------ the checks --- */
async function installStep(s, ui) {
  const up = new Watched(midi), on = phase(ui.say, ui.bar), r = S.res[s.id];
  up.onread = (w, n, pc) => ui.bar(w ? 8 + pc * .91 : Math.min(8, n / 10));
  ui.say("Looking for the FM-1.");
  let now = await look(up);
  if (now.ota) {
    const k = await finish(up, now, on, ui.say);
    if (k === s.to && r.started && s.id !== "cut") { r.from = PKG[s.from].id; r.to = PKG[k].id; r.note = "Finished on a second try, after the update was cut off."; return; }
    now = { text: PKG[k].id };
  }
  if (now.text !== PKG[s.from].id) {
    log(`the FM-1 runs ${now.text}, this check starts from ${PKG[s.from].name}`);
    const say = ui.say; ui.head(`Putting ${PKG[s.from].name} on first`);
    await put(up, s.from, on); say(""); ui.head("");
  }
  r.started = true; keep();
  const t0 = Date.now();
  if (s.id === "cut") await cutStep(up, s, ui, on, r); else await put(up, s.to, on);
  r.from = PKG[s.from].id; r.to = PKG[s.to].id; r.reads = up.reads; r.sec = Math.round((Date.now() - t0) / 1000);
}

async function cutStep(up, s, ui, on, r) {
  let writing = false;
  up.cut = { asked: false };
  up.onread = (w, n, pc) => {
    writing = w; ui.bar(w ? 8 + pc * .91 : Math.min(8, n / 10));
    if (w && pc >= 12 && !up.cut.asked) { up.cut.asked = true; log("asked for the cable at " + Math.round(pc) + " %"); ui.tell("Pull the USB cable out of the FM-1 now", "Leave the FM-1 switched on."); }
  };
  try { await put(up, s.to, (k, a) => { on(k, a); if (k === "write") ui.say(up.cut.asked ? "Writing PAW." : "Writing PAW. A box here will tell you when to pull the cable."); }); } catch (e) {
    if (e.code !== "lost") throw e;
    if (!writing) throw oops("early");
    r.cutAt = Math.round(up.reads * 512 / (await image("paw")).length * 100); log(`cable out at ${r.cutAt} %`);
    if (!up.cut.asked) log("(before it was asked for)");
    up.cut = null; up.onread = (w, n, pc) => { ui.bar(8 + pc * .91); };
    ui.tell("Plug the cable back in", "If the FM-1's screen is dark, switch it on. The update carries on by itself.");
    ui.say("Waiting for the FM-1."); await sleep(1500);
    let now = null; const end = Date.now() + 300000;
    while (!now && Date.now() < end) now = await look(up, 5000).catch((x) => { if (x.code !== "notfound") throw x; return null; });
    ui.tell(null);
    if (!now) throw oops("noloader");
    if (!now.ota) throw oops("notloader", now.text);
    await finish(up, now, on, ui.say);
    r.note = `Cable pulled at ${r.cutAt} %. The update finished after it was plugged back in.`;
    return;
  }
  up.cut = null; ui.tell(null);
  throw oops("notpulled");
}

async function usbStep(s, ui) {
  ui.say("Reading the FM-1's identity.");
  const now = await look(new Watched(midi)), r = S.res.usb;
  r.port = now.name; r.to = now.text;
  r.note = `${now.text} on the MIDI port "${now.name}".`;
  if (now.text !== PKG.paw.id || !/fm-1|felucca/i.test(now.name || "")) throw oops("port", r.note);
}

async function playStep(s, ui) {
  if (!await ui.ask("Do you see the PAW timeline and hear the notes?", "Press a few keys on the FM-1.")) throw oops("no");
  S.res.play.note = "The timeline shows and the keys play.";
}

/* ------------------------------------------------ the page --- */
const STATE = { wait: "Not run", run: "Running", pass: "Passed", fail: "Failed" };
const rows = {};
for (const [i, s] of STEPS.entries()) {
  const got = el("div", { className: "got" }), st = el("span", { className: "st" });
  const li = el("li", {}, el("span", { className: "no", textContent: i + 1 }), el("div", {}, el("h3", { textContent: s.t }), el("p", { className: "what", textContent: s.w })), st, got);
  $("list").append(li); rows[s.id] = { li, st, got };
}
function paint(id) {
  const r = S.res[id], q = rows[id], st = r ? r.st : "wait";
  q.li.dataset.st = st; q.st.textContent = STATE[st];
  if (st !== "run") q.got.replaceChildren(...(r && (r.why || r.note) ? [el("p", { textContent: r.st === "fail" ? r.why : r.note + (r.tries > 1 && !/second try/.test(r.note) ? ` Passed on try ${r.tries}.` : "") })] : []));
}
function panel(id) {                            // what a running check shows
  const head = el("p", { hidden: true }), line = el("p"), bar = el("progress", { max: 100, value: 0 }), box = el("div", { className: "ask", hidden: true });
  bar.setAttribute("aria-label", "Progress"); box.setAttribute("role", "alert");
  rows[id].got.replaceChildren(head, line, bar, box);
  const fill = (a, b, ...k) => { box.replaceChildren(el("p", { textContent: a }), el("p", { textContent: b }), ...k); box.hidden = false; box.scrollIntoView({ block: "center" }); };
  return {
    head: (t) => { head.textContent = t; head.hidden = !t; }, say: (t) => { if (line.textContent !== t) line.textContent = t; }, bar: (v) => { bar.value = v; },
    tell: (a, b) => { if (!a) { box.hidden = true; return; } fill(a, b); beep(); },
    ask: (a, b) => new Promise((r) => { bar.hidden = true; line.textContent = ""; const yes = el("button", { className: "main", textContent: "Yes", onclick: () => r(true) }); fill(a, b, el("div", { className: "row" }, yes, el("button", { textContent: "No", onclick: () => r(false) }))); yes.focus({ preventScroll: true }); beep(); }),
  };
}
let ac = null;
function beep() { try { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 660; g.gain.setValueAtTime(.15, ac.currentTime); g.gain.exponentialRampToValueAtTime(.001, ac.currentTime + .5); o.connect(g).connect(ac.destination); o.start(); o.stop(ac.currentTime + .5); } catch (e) { /* no sound */ } }

const say = (t, bad) => { $("say").textContent = t; $("say").className = bad ? "bad" : ""; };
const passed = () => STEPS.filter((s) => S.res[s.id] && S.res[s.id].st === "pass").length;
function buttons() {
  const n = passed(), any = STEPS.some((s) => S.res[s.id]), failed = STEPS.find((s) => S.res[s.id] && S.res[s.id].st === "fail");
  $("go").textContent = busy ? "Running" : n === STEPS.length ? "Run them all again" : failed ? "Try again" : any ? "Carry on" : "Start the checks";
  $("go").disabled = busy || (!$("saved").checked && !any);
  $("over").hidden = busy || !any || n === STEPS.length; $("back").hidden = busy || !failed;
  $("setup").hidden = any;
}

function report() {
  const L = ["PAW Hub Check, " + new Date().toLocaleString(), `Firmware: ${PKG.paw.name}, ${PKG.paw.file}, identity ${PKG.paw.id}`, "SHA-256: " + PKG.paw.sha, "Browser: " + navigator.userAgent, ""];
  STEPS.forEach((s, i) => {
    const r = S.res[s.id];
    L.push(`${i + 1}. ${s.t}: ${r ? STATE[r.st].toUpperCase() : "NOT RUN"}`);
    if (!r) return;
    if (r.st === "pass" && s.from) L.push(`   ${known(r.from)} (${r.from}) to ${known(r.to)} (${r.to})` + (r.sec ? `, ${r.sec} s` : ""));
    if (r.note && r.st === "pass" && !/ seconds\.$/.test(r.note)) L.push("   " + r.note);
    if (r.st === "fail") L.push("   " + r.why + " [" + r.code + "]");
    if (r.tries > 1) L.push(`   Tries: ${r.tries}. Earlier: ${r.before.join("; ")}`);
  });
  return L.concat("", "Log:", ...S.log).join("\n");
}
function end() {
  const n = passed(), all = n === STEPS.length;
  $("end").hidden = !STEPS.some((s) => S.res[s.id] && S.res[s.id].st !== "run");
  $("endhead").textContent = all ? "All seven checks passed" : `${n} of ${STEPS.length} checks passed`;
  $("endsay").textContent = all ? "PAW is on your FM-1. Open the companion to restore your backup. Keep the report: you can send it to the hub if they ask how you tested."
    : "Copy the report and paste it to Claude if a check keeps failing.";
  $("report").textContent = report();
  return all;
}

async function access() {
  if (!midi) try { midi = await navigator.requestMIDIAccess({ sysex: true }); } catch (e) { log(String(e)); throw oops("nomidi"); }
}
async function awake(on) { try { if (on) wake = await navigator.wakeLock.request("screen"); else if (wake) { await wake.release(); wake = null; } } catch (e) { /* no matter */ } }

async function run() {
  if (busy) return;
  if (passed() === STEPS.length) { fresh(); return; }       // a new run asks for a backup again
  try { ac = ac || new AudioContext(); } catch (e) { /* no sound */ }
  busy = true; $("end").hidden = true; say("Keep this tab in front until the checks end."); STEPS.forEach((s) => paint(s.id)); buttons(); await awake(true);
  for (const s of STEPS) {
    const old = S.res[s.id]; if (old && old.st === "pass") continue;
    const r = S.res[s.id] = { st: "run", tries: (old ? old.tries : 0) + 1, before: old ? old.before : [], started: !!(old && old.started) };
    keep(); paint(s.id); buttons(); const ui = panel(s.id); log(`check: ${s.t}, try ${r.tries}`);
    rows[s.id].li.scrollIntoView({ block: "center" });
    try {
      await access();
      await (s.id === "usb" ? usbStep : s.id === "play" ? playStep : installStep)(s, ui);
      r.st = "pass"; r.note = r.note || `${PKG[s.from].name} to ${PKG[s.to].name} in ${r.sec} seconds.`; log("passed");
    } catch (e) {
      r.st = "fail"; r.code = e.code || "error"; r.why = TEXT[r.code] || "Something went wrong: " + e.message; r.before = [...r.before, r.code]; log(`failed: ${r.code} ${e.message} ${e.detail || ""}`);
    }
    keep(); paint(s.id);
    if (r.st === "fail") break;
  }
  busy = false; await awake(false);
  const all = end(); buttons();
  const bad = STEPS.find((s) => S.res[s.id] && S.res[s.id].st === "fail");
  say(bad ? `Check ${STEPS.indexOf(bad) + 1} didn't pass. ${S.res[bad.id].why}` : "", !!bad);
  if (all) { $("endhead").focus({ preventScroll: true }); $("end").scrollIntoView({ block: "start" }); }
}

async function putBack() {                      // PAW on again after a check that failed
  if (busy) return;
  busy = true; buttons(); $("back").hidden = false; $("back").disabled = true; await awake(true);
  let pc = 0, t = "";
  const line = () => say(t + (pc ? ` ${Math.round(pc)} %` : ""));
  try {
    await access(); const up = new Watched(midi), on = phase((x) => { t = x; line(); }, () => {});
    up.onread = (w, n, p) => { pc = w ? p : 0; line(); };
    t = "Looking for the FM-1."; line();
    const now = await look(up); let k = nameOf(now.text);
    if (now.ota) k = await finish(up, now, on, (x) => { t = x; line(); });
    if (k !== "paw") await put(up, "paw", on);
    say("PAW is on your FM-1.");
  } catch (e) { log(`put back failed: ${e.code} ${e.message}`); say(TEXT[e.code] || e.message, true); }
  busy = false; $("back").disabled = false; await awake(false); end(); buttons();
}

$("saved").addEventListener("change", buttons);
$("go").addEventListener("click", run);
$("back").addEventListener("click", putBack);
function fresh() { S = { res: {}, log: [], pending: S.pending, ports: [] }; keep(); $("saved").checked = false; $("end").hidden = true; say(""); STEPS.forEach((s) => paint(s.id)); buttons(); }
$("over").addEventListener("click", fresh);
$("copy").addEventListener("click", async () => { try { await navigator.clipboard.writeText($("report").textContent); $("copy").textContent = "Copied"; } catch (e) { getSelection().selectAllChildren($("report")); $("copy").textContent = "Press Cmd or Ctrl + C"; } setTimeout(() => { $("copy").textContent = "Copy the report"; }, 2500); });
$("save").addEventListener("click", () => { const a = el("a", { href: URL.createObjectURL(new Blob([$("report").textContent], { type: "text/plain" })), download: "PAW Hub Check.txt" }); a.click(); });
addEventListener("beforeunload", (e) => { if (busy) e.preventDefault(); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && busy) awake(true); });

for (const s of STEPS) { const r = S.res[s.id]; if (r && r.st === "run") { r.st = "fail"; r.code = "closed"; r.why = "The page was closed during this check."; r.before = [...r.before, "closed"]; } paint(s.id); }
if (!navigator.requestMIDIAccess || !self.DecompressionStream) { say("Open this page in Chrome or Edge on a computer. This browser has no USB MIDI.", true); $("saved").disabled = true; } else { end(); buttons(); }
