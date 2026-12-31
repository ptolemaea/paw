// SPDX-License-Identifier: GPL-3.0-only
// "Send in your song": emailed to PAW's maker by Web3Forms. KEY stands for the address and is made to be public.
// Without a KEY, make_pages.py leaves the form out of the site.
const KEY = "e7e54394-4801-49bc-803c-533a1f6574be";
const $ = (id) => document.getElementById(id), form = $("sf"), go = $("s-go");

function bad(id, text) {                                   // the message under its field; no text clears it
  const f = $(id), was = $(id + "-er");
  was?.remove(); f.removeAttribute("aria-invalid"); f.removeAttribute("aria-describedby");
  if (!text) return false;
  const e = document.createElement("p");
  e.className = "er"; e.id = id + "-er"; e.textContent = text;
  f.after(e); f.setAttribute("aria-invalid", "true"); f.setAttribute("aria-describedby", e.id);
  return true;
}

function address(t) {                                      // soundcloud.com/me/song is fine too
  t = t.trim();
  try {
    const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(t) ? t : "https://" + t);
    return /^https?:$/.test(u.protocol) && /\.[a-z0-9-]{2,}$/i.test(u.hostname) && !/\s/.test(t) ? u.href : "";
  } catch { return ""; }
}

const fail = (t) => { $("s-er").textContent = t; $("s-er").hidden = !t; };

form.addEventListener("input", (e) => { if (e.target.getAttribute("aria-invalid")) bad(e.target.id); });
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (go.disabled) return;
  const v = (n) => form.elements[n].value.trim(), link = address(v("link"));
  fail("");
  const wrong = [
    bad("s-name", v("name") ? "" : "Add your name or artist name."),
    bad("s-title", v("title") ? "" : "Add the song's title."),
    bad("s-link", link ? "" : v("link") ? "That doesn't look like a web address. Copy the link from the song's page." : "Add a link to the song."),
    bad("s-mail", form.elements.email.validity.valid ? "" : "Check the email address, or leave it empty."),
  ];
  if (wrong.includes(true)) return form.querySelector("[aria-invalid]").focus();
  if (!KEY) return fail("This form isn't switched on yet, so nothing was sent.");
  const data = { access_key: KEY, subject: `PAW song: ${v("title")} by ${v("name")}`, from_name: "PAW website", name: v("name"), "Song title": v("title"), Link: link,
    "How they made it": v("note") || "(left empty)", "May be shared": form.elements.share.checked ? "Yes" : "No" };
  if (v("email")) data.email = v("email");
  if (v("company")) data.botcheck = true;                  // filled in by a robot only
  go.disabled = true; go.textContent = "Sending";
  try {
    const r = await fetch("https://api.web3forms.com/submit", { method: "POST", signal: AbortSignal.timeout(20000),
      headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(data) });
    const a = await r.json().catch(() => ({}));
    if (!r.ok || !a.success) throw r.status;
    $("s-th").textContent = `Thanks, \u201c${v("title")}\u201d is sent`;
    form.reset(); form.hidden = true; $("s-done").hidden = false; $("s-th").focus();
  } catch (x) {
    fail(x === 429 ? "Too many songs came in at once. Wait a few minutes, then send it again."
      : "The song wasn't sent. Check your connection and try again, or post it in the Discord.");
  }
  go.disabled = false; go.textContent = "Send the song";
});
$("s-again").addEventListener("click", () => { $("s-done").hidden = true; form.hidden = false; $("s-name").focus(); });
