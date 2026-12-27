// other-device.js: the GitHub key of this device (GitHub calls it a token), taken to another one
// (window.SlideOtherDevice). GitHub shows a key once, so a second device would need a new one; instead the first shows a link that carries it:
//   <the tool's address>#github-token=<token>&repo=<owner/repository>
// as a code to scan (core/qr.js), as text, and the token by itself. What follows # is never sent to a web server.
// share(): the dialog, from the History panel's token row (core/history.js; styles in core/history.css).
// The other half runs as a page opens with such an address (the library page loads this file): the token is saved
// on that device, the address forgets it at once, and the library it syncs is offered.
window.SlideOtherDevice = (() => {
  const core = window.SlideCore, h = core.h;
  const NAMED = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;
  const TOKEN = /^[\x21-\x7e]{20,400}$/;  // (what app/server/github.js takes for a token)
  const say = (text, bad) => (window.SlideLibraryPage ? window.SlideLibraryPage.toast([text], bad) : core.ask({ title: text, notice: true, action: "OK" }));

  // ---------------------------------------------------------------- this device shows it
  /** The dialog. `address`: the open library's sync address, when it has one. */
  async function share(address) {
    let token;
    try {
      token = (await core.post("/api/github/token/reveal", { reveal: true })).token;
      await core.load("/core/qr.js");
    } catch (error) { return core.ask({ title: "Use on another device", text: "The key could not be read: " + error.message, notice: true, action: "OK" }); }
    const at = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+\/[^/\s#?]+?)(?:\.git)?\/?$/i.exec(String(address || "").trim());
    const repo = at && NAMED.test(at[1]) ? at[1] : "";
    const link = location.origin + (window.SLIDE_BASE || "/") + "#github-token=" + encodeURIComponent(token) + (repo ? "&repo=" + encodeURIComponent(repo) : "");
    const code = window.SlideQR.svg(link);
    if (code) {
      // Dark on light in every scheme, as a camera expects: the darker of the text and its surface is the code's.
      code.setAttribute("aria-label", "A code that holds the link below");
      const box = h("div", { className: "od-code" }, code);
      const light = (colour) => { const [r, g, b] = (colour.match(/[\d.]+/g) || [0, 0, 0]).map(Number); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
      requestAnimationFrame(() => { const made = getComputedStyle(box); if (light(made.color) > light(made.backgroundColor)) box.classList.add("od-swap"); });
      code.remove(); box.append(code);
    }
    // A line of text kept out of sight until asked for, with Copy.
    const row = (label, value, what) => {
      const field = h("input", { type: "password", readOnly: true, value, className: "od-text", spellcheck: false, autocomplete: "off" });
      field.setAttribute("aria-label", label);
      const show = core.button("Show", `Show ${what} here`, () => { const hidden = field.type === "password"; field.type = hidden ? "text" : "password"; show.textContent = hidden ? "Hide" : "Show"; }, "button");
      const copy = core.button("Copy", `Copy ${what}, to paste it on the other device`, async () => {
        try { await navigator.clipboard.writeText(value); copy.textContent = "Copied"; setTimeout(() => { copy.textContent = "Copy"; }, 2000); }
        catch (error) { field.type = "text"; show.textContent = "Hide"; field.focus(); field.select(); }
      }, "button");
      return h("div", { className: "od-row" }, h("span", { className: "od-label" }, label), field, show, copy);
    };
    return core.ask({ title: "Use on another device", className: "od-share", notice: true, action: "Done", text: [
      "Scan this code with the other device's camera, or open the link there. It saves this GitHub key on that device" + (repo ? ` and offers to add the library ${repo}.` : "."),
      code ? code.parentNode : h("p", { className: "hint" }, "The link is too long for a code: copy it instead."),
      row("Link", link, "the link"), row("Key", token, "the key"),
      h("p", { className: "od-warn" }, "Anyone who sees this code or link can change the repositories the key covers. If it gets out, delete the key on GitHub: that cuts off every device that uses it."),
    ] });
  }

  // ---------------------------------------------------------------- the other device takes it
  async function receive(token, repo) {
    try {
      let saved = await core.post("/api/github/token", { token, keep: true });
      if (saved.other) {
        const swap = saved.kind === "app"
          ? await core.ask({ title: "Use the key from your other device?", action: "Use the key", cancel: "Stay signed in", text: `This device is signed in to GitHub${saved.name ? " as " + saved.name : ""}. The link from your other device holds a key, which would take the sign-in's place here.` })
          : await core.ask({ title: "Replace the GitHub key on this device?", action: "Replace it", cancel: "Keep mine",
            text: `This device has a GitHub key already (ending in …${saved.ending}). The link from your other device holds a different one.` });
        if (!swap) return;
        saved = await core.post("/api/github/token", { token });
      }
      const done = saved.same ? "This device has the GitHub key from your other device already." : "The GitHub key from your other device is saved on this device.";
      if (!repo) return say(done);
      const here = (await core.get("/api/github/token?repo=" + encodeURIComponent(repo))).library;
      if (here) return say(`${done} The library ${repo} is on this device too (${here}).`);
      const add = await core.ask({ title: done, action: "Add the library", cancel: "Not now",
        text: `Your other device syncs a library with ${repo} on GitHub. Add it here now? This device gets a copy that stays in step with it, and opens it.` });
      if (!add) return;
      say("Getting the library from GitHub…");
      const added = await core.post("/api/libraries/add", { path: "https://github.com/" + repo, mine: true });
      await core.post("/api/libraries/open", { path: added.path });
      location.reload();
    } catch (error) { say("That did not work: " + error.message, true); }
  }

  // An address that carries a token: forgotten by the address bar and the browser's history before anything else.
  // One that is not a token is ignored. (Also when the link is opened in a tab that shows the tool already: the
  // page is not loaded again then, only its address changes.)
  function arrived() {
    if (!/^#github-token=/.test(location.hash)) return;
    const said = new URLSearchParams(location.hash.slice(1));
    history.replaceState(history.state, "", location.pathname + location.search);
    const token = (said.get("github-token") || "").trim(), repo = (said.get("repo") || "").trim();
    if (!TOKEN.test(token)) return;
    const go = () => receive(token, NAMED.test(repo) ? repo : "");
    if (document.readyState === "complete") go(); else addEventListener("load", go, { once: true });
  }
  addEventListener("hashchange", arrived);
  arrived();

  return { share };
})();
