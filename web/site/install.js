// SPDX-License-Identifier: GPL-3.0-only
// The Install button: PAW's package over WebMIDI, with the installer's own code (fm1ota.js, fm1pkg.js, beside this file).
import { Updater, OUR_LOADER } from "./fm1ota.js";
import { productOf, logicalImage } from "./fm1pkg.js";

const $ = (id) => document.getElementById(id);
const dlg = $("dlg"), READS = 74 + 1179;          // the package's reads: the check, then the write
let meta = null, image = null, busy = false, run = null;

const p = (t) => { const e = document.createElement("p"); e.textContent = t; return e; };
const list = (a) => { const e = document.createElement("ul"); e.append(...a.map((t) => { const l = document.createElement("li"); l.textContent = t; return l; })); return e; };
const log = (t) => { $("dl").textContent += t + "\n"; };

function show(title, body, { go, does, link, tip = false, bar = false, close = "Close", details = false } = {}) {
  $("dt").textContent = title;
  $("db").replaceChildren(...body);
  $("do").hidden = !go; $("do").textContent = go || ""; run = does || null;
  $("da").hidden = !link; if (link) { $("da").textContent = link[0]; $("da").href = link[1]; }
  $("tip").hidden = !tip;
  $("dp").hidden = !bar; $("dx").hidden = busy; $("dx").textContent = close; $("dd").hidden = !details;
}

const PROBLEMS = {
  notfound: ["The FM-1 wasn't found", "Check that it is switched on and that the USB cable carries data. Close other music apps and browser tabs that use MIDI, then try again."],
  model: ["That isn't an FM-1", "The connected device answered as something else. Unplug it, connect the FM-1 and try again."],
  lost: ["The connection dropped", "Plug the cable back in and try again. The FM-1 waits in update mode until it is finished."],
  stopped: ["The install stopped early", "Unplug the cable, plug it back in and try again. It carries on where it stopped."],
  noloader: ["The FM-1 didn't come back in update mode", "Unplug the cable, plug it back in and try again. The FM-1 waits in update mode until it is finished."],
  noreturn: ["PAW is written, but the FM-1 didn't restart", "Switch the FM-1 off and on again."],
  mismatch: ["The FM-1 reports another version", "The write finished, but the FM-1 runs something else. Try the install once more."],
  foreign: ["The FM-1 is waiting for another update", "It is in the update mode of a different firmware. Finish that update with its own installer, then come back."],
};

function start() {
  show("Install PAW " + meta.version, [p("This replaces the firmware on your FM-1. It takes about a minute."),
    list(["You saved a backup of anything you want to keep.", "The FM-1 is on and connected by USB.", "Other music apps and MIDI tabs are closed, the companion too."])],
    { go: "Install now", does: install, link: ["Back up first", "companion/"], close: "Cancel" });
}

function step(k, a) {
  log(`${k} ${a ?? ""}`);
  const bar = $("dp"), say = (t) => { const e = $("db").firstChild; if (e.textContent !== t) e.textContent = t; };
  if (k === "verify") { say("Checking the firmware."); bar.value = Math.min(100, a / READS * 100); }
  if (k === "loader") say("The FM-1 is switching to update mode.");
  if (k === "write") { say("Writing PAW to the FM-1."); bar.value = Math.min(99, (74 + a) / READS * 100); }
  if (k === "reboot") say("The FM-1 is restarting.");
}

async function install() {
  let midi;
  $("dl").textContent = "";
  try { midi = await navigator.requestMIDIAccess({ sysex: true }); } catch (e) {
    log(String(e));
    show("The browser blocked MIDI", [p("Open the site settings next to the address bar, allow MIDI devices, and try again.")], { go: "Try again", does: install });
    return;
  }
  busy = true;
  show("Installing PAW", [p("Looking for the FM-1."), p("Leave the cable in and keep this page open.")], { bar: true });
  $("dp").value = 0; $("dt").focus();
  let bad = null;
  try {
    const up = new Updater(midi, log), waiting = await up.find((id) => /^ota-/i.test(id.model), true);
    if (waiting) {                                  // an install that was cut off: carried on, if it is of this family
      waiting.link.close();
      if (!OUR_LOADER(waiting.id)) throw Object.assign(new Error(waiting.id.text), { code: "foreign" });
      if (!await up.resume(image, step, { product: meta.product })) throw Object.assign(new Error("the write did not finish"), { code: "stopped" });
    } else await up.install(image, meta.product, step);
  } catch (e) { bad = e; log(String(e && e.stack || e)); }
  busy = false;
  if (!bad) {
    show("Done. PAW is on your FM-1", [p("You should see an empty timeline. Press REC and play to start a song, or open the companion to work on the big screen."), p("PAW is free. If you like it, you can leave a tip.")],
      { tip: true, link: ["Read the guide", "PAW-User-Guide.pdf"] });
  } else {
    const [t, m] = PROBLEMS[bad.code] || ["Something went wrong", "Unplug the cable, plug it back in and try again."];
    show(t, [p(m)], { go: "Try again", does: install, details: true });
  }
  $("dt").focus();
}

async function load() {                             // the package beside this page, its SHA-256 checked before it is offered
  if (image) return;
  meta = meta || await (await fetch("firmware.json", { cache: "no-cache" })).json();
  const sha = async (b) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
  for (const cache of ["no-cache", "reload"]) {
    const r = await fetch(meta.file, { cache });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const b = new Uint8Array(await r.arrayBuffer());
    if (await sha(b) === meta.sha256 && productOf(b) === meta.product) { image = logicalImage(b); return; }
  }
  throw new Error("the firmware file does not match its checksum");
}

async function open() {
  if (!navigator.requestMIDIAccess || !self.crypto || !crypto.subtle) {
    const phone = matchMedia("(pointer: coarse)").matches;
    show(phone ? "Open this page on a computer" : "Open this page in Chrome or Edge",
      [p(phone ? "Installing uses USB MIDI, which this browser doesn't have. Connect the FM-1 to a computer and open this page there in Chrome or Edge." : "Installing uses USB MIDI, which this browser doesn't have."), p(location.href.split("#")[0])],
      { go: "Copy the address", does: async () => { try { await navigator.clipboard.writeText(location.href.split("#")[0]); $("do").textContent = "Copied"; } catch (e) { $("do").textContent = "Copy it from above"; } } });
    dlg.showModal(); return;
  }
  show("Install PAW", [p("Loading the firmware.")]);
  dlg.showModal();
  try { await load(); start(); } catch (e) {
    log(String(e));
    show("The firmware didn't load", [p("Check your internet connection and try again.")], { go: "Try again", does: async () => { dlg.close(); await open(); }, details: true });
  }
}

document.querySelectorAll("[data-install]").forEach((b) => b.addEventListener("click", open));
$("do").addEventListener("click", () => { if (run && !busy) run(); });
$("dx").addEventListener("click", () => { if (!busy) dlg.close(); });
dlg.addEventListener("cancel", (e) => { if (busy) e.preventDefault(); });
dlg.addEventListener("click", (e) => { if (e.target === dlg && !busy && !$("do").hidden) dlg.close(); });
addEventListener("beforeunload", (e) => { if (busy) { e.preventDefault(); e.returnValue = ""; } });
