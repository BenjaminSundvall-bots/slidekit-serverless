// backup.js: "Back up to GitHub" (window.SlideBackup; the browser version; Benjamin, 2026-12-27). A library kept on
// this device only gets a copy in a repository on GitHub in three steps in which nothing is typed and one thing is
// pasted: 1 make a place for it (GitHub's new-repository page, filled in), 2 make a key (GitHub's page for a
// fine-grained token, filled in), 3 paste the key. The rest is done here: the key is saved on this device, GitHub
// says whose it is and which repositories it may write to, the repository is chosen (by itself when there is one),
// and the library is sent (the server's first sync, POST /api/sync/upstream). Opened from the library page's status
// line, the editor's save status and the History panel (core.backUp()); the question is SlideCore.ask's dialog.
// Two pieces are used elsewhere too: chooser() (the repositories a key reaches, by name, with the typed address as
// the way out) and keyField() (a field that takes a pasted key without a Save button): library/shared.js's "from
// GitHub" half. Words: the token is "the key" in everything a person reads; "(GitHub calls it a token)" once.
//
// Sign in with GitHub (Benjamin, 2026-12-27): where the tool may offer it (GET /api/github/token says `signin`:
// app/core/github-app.json names a GitHub App and the tool is served at the app's callback), the dialog's first
// screen is one button, with "Use a key instead" under it. signIn() notes what to do afterwards in this browser and
// goes to GitHub; GitHub comes back to the library page with ?code=…&state=…, where returned() checks the state,
// has the backend finish the sign-in (POST /api/github/signin; no token ever reaches a page) and says what was to
// follow. Signed in with nothing chosen yet, the step is "Choose where to keep it": make a repository, then let
// the app use it on GitHub's own page (choose()), which comes back the same way.
window.SlideBackup = (() => {
  const core = window.SlideCore, { h, button, get, post, local } = core;
  const link = (text, href, className, tip) => h("a", { href, target: "_blank", rel: "noopener noreferrer", className: className || "", ...(tip ? { title: tip } : {}) }, text);

  // ---------------------------------------------------------------- GitHub's pages, filled in
  // (Both sets of parameters are GitHub's own, documented: "Creating a new repository from a URL query" and
  // "Pre-filling fine-grained personal access token details using URL parameters".)
  /** A library's name as a repository's: letters, digits, dots, dashes and underscores. */
  const repoName = (library) => String(library || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^[-.]+|[-.]+$/g, "").slice(0, 100) || "slides";
  const placeUrl = (library) => "https://github.com/new?" + new URLSearchParams({ name: repoName(library), visibility: "private", description: "My slides (slide-deck library)" });
  /** GitHub's page for a new key: its name, what to do there, 90 days, Contents: Read and write. `repo`: the repository's name, when known. */
  const keyUrl = (repo) => "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({
    name: ("slide-deck" + (repo ? " " + repo : "")).slice(0, 40),
    description: `For slide-deck. 1) Under "Repository access" choose "Only select repositories" and pick ${repo || "your slide library"}. 2) Leave "Contents" on "Read and write". 3) Press "Generate token", copy it and paste it into slide-deck.`,
    expires_in: "90", contents: "write" });
  const KEYS_URL = "https://github.com/settings/personal-access-tokens";
  const repoUrl = (name) => "https://github.com/" + name;

  // ---------------------------------------------------------------- Sign in with GitHub
  const SIGNIN = "github:signin", CHOOSE = "github:choose", FRESH = 15 * 60 * 1000;
  const home = () => location.origin + (window.SLIDE_BASE || "/");  // (the library page: the address GitHub comes back to)
  /** To GitHub's sign-in page. `signin`: what GET /api/github/token said; `then`: what follows when GitHub comes
   *  back ({then: "backup" | "add" | "sync"}), kept in this browser with a word of our own that GitHub hands back. */
  function signIn(signin, then) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    local.set(SIGNIN, { state, then: then || {}, at: Date.now() });
    location.assign(signin.authorize + "?" + new URLSearchParams({ client_id: signin.client_id, state, redirect_uri: home() }));
  }
  /** To GitHub's page where a person says which repositories the app may use; it comes back as a sign-in does. */
  function choose(signin, then) {
    local.set(CHOOSE, { then: then || {}, at: Date.now() });
    location.assign(signin.install);
  }
  /** signIn() for a caller that has not asked what the tool may offer. → false when there is no sign-in here. */
  async function signInNow(then) {
    const hub = await get("/api/github/token").catch(() => null);
    if (!hub || !hub.signin) return false;
    signIn(hub.signin, then);
    return true;
  }
  /** The library page opened with ?code=… : GitHub came back. The address forgets it at once. It is taken only when
   *  it answers a sign-in begun in this browser within the last quarter of an hour (the state is ours), or when
   *  GitHub's repository page was opened from here (it comes back without a state); a code with a state that is
   *  not ours is refused in words, any other is ignored. `say(text, bad)`: the page's passing message; `q`: the
   *  query the page opened with, when the page has rewritten its address since.
   *  → what was to follow ({then, …}), or null. */
  async function returned(say, q = new URLSearchParams(location.search)) {
    const code = q.get("code"), state = q.get("state") || "";
    if (!code) return null;
    if (/[?&]code=/.test(location.search)) history.replaceState(null, "", location.pathname + location.hash);
    const fresh = (kept) => (kept && typeof kept === "object" && typeof kept.at === "number" && Date.now() - kept.at < FRESH ? kept : null);
    const begun = fresh(local.get(SIGNIN, null)), sent = fresh(local.get(CHOOSE, null));
    const mine = state && begun && begun.state === state ? begun : q.get("installation_id") && sent ? sent : null;
    if (!mine) { if (state) say("That sign-in did not start here: try again.", true); return null; }
    local.drop(SIGNIN); local.drop(CHOOSE);
    say("Signing in to GitHub…");
    const said = await post("/api/github/signin", { code }).catch((error) => ({ problem: error.message }));
    if (said.problem) { say("Signing in did not work: " + said.problem, true); return null; }
    say(`Signed in to GitHub as ${said.user || said.login || "you"}.`);
    return mine.then || {};
  }

  // ---------------------------------------------------------------- a field that takes a pasted key
  const KEY = /^[\x21-\x7e]{20,400}$/;  // (what app/server/github.js takes for one)
  /** A field for the key. `take(key)` is called when one is pasted (or dropped, or filled in at once) and on Enter:
   *  there is no Save button. `input.forget()` empties it. */
  function keyField(take) {
    const input = h("input", { type: "password", className: "bk-key", placeholder: "Paste the key here (github_pat_…)", autocomplete: "off", spellcheck: false, ariaLabel: "GitHub key" });
    let was = 0;
    const go = () => { const key = input.value.trim(); if (key) take(key); else input.focus(); };
    input.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); go(); } });
    input.addEventListener("input", (event) => {
      const key = input.value.trim(), all = KEY.test(key) && (key.length - was >= 20 || /^insertFrom(Paste|Drop)$/.test(event.inputType || ""));  // (a whole key at once: pasted, never typed)
      was = key.length;
      if (all) go();
    });
    input.forget = () => { input.value = ""; was = 0; };  // (emptied by the page: the next key is a whole one again)
    return input;
  }

  // ---------------------------------------------------------------- the repositories a key reaches, by name
  let serial = 0;
  /** `repos`: what GET /api/github/repos listed ([{name, short, private, empty}], newest first), or null when GitHub
   *  refused the list (or [] when it reaches none): then one address field. `prefer`: a name that goes first (the library's); `want`: "empty"
   *  (to send a library to: an empty one before the others) or "full" (to get a library from). The first is chosen
   *  already. Over eight, a small filter. "Not in the list?" opens the address field (`typed: false`: no such way
   *  out, a sign-in reaches only what is listed); `other`: {label, tip, run}, one more quiet way out under the list
   *  ("Not listed? Choose repositories on GitHub"). `enter()`: Enter was pressed.
   *  → {el, value(): "owner/name" or what was typed, focus()} */
  function chooser({ repos, more = false, prefer = "", want = "empty", enter, typed: mayType = true, other = null }) {
    const typed = h("input", { type: "text", placeholder: "owner/repository", spellcheck: false, autocomplete: "off", ariaLabel: "The repository's address on GitHub" });
    const typedRow = h("label", { className: "bk-typed" }, "Repository ", typed);
    const el = h("div", { className: "bk-repos" });
    el.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.localName === "input") { event.preventDefault(); if (enter && event.target.type !== "search") enter(); } });
    if (!repos || !repos.length) {
      el.append(typedRow);
      return { el, value: () => typed.value.trim(), focus: () => typed.focus() };
    }
    const rank = (r) => (prefer && r.short.toLowerCase() === prefer.toLowerCase() ? 0 : (want === "empty") === !!r.empty ? 1 : 2);
    const sorted = repos.map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
    const group = "bk-repo-" + (serial += 1);
    let chosen = sorted[0].name;
    const rows = sorted.map((r) => {
      const radio = h("input", { type: "radio", name: group, value: r.name, checked: r.name === chosen });
      radio.addEventListener("change", () => { chosen = r.name; typedRow.hidden = true; typed.value = ""; });
      const cut = r.name.lastIndexOf("/");
      return h("label", { className: "bk-repo", title: r.empty ? "Nothing is in it yet" : "" }, radio,
        h("span", { className: "bk-repo-name" }, h("span", { className: "bk-repo-owner" }, r.name.slice(0, cut + 1)), r.name.slice(cut + 1)),
        r.empty ? h("span", { className: "bk-tag" }, "empty") : null, r.push === false ? h("span", { className: "bk-tag" }, "read only") : null, h("span", { className: "bk-tag" }, r.private ? "private" : "public"));
    });
    const list = h("div", { className: "bk-repo-list", role: "radiogroup", ariaLabel: "Repositories on GitHub" }, ...rows);
    if (sorted.length > 8) {
      const filter = h("input", { type: "search", className: "bk-filter", placeholder: "Filter", spellcheck: false, autocomplete: "off", ariaLabel: "Filter the repositories" });
      filter.addEventListener("input", () => { const q = filter.value.trim().toLowerCase(); rows.forEach((row, i) => { row.hidden = !!q && !sorted[i].name.toLowerCase().includes(q); }); });
      el.append(filter);
    }
    typedRow.hidden = true;
    el.append(...[list, mayType ? button("Not in the list? Type its address", more ? "GitHub listed the newest hundred" : "", () => { typedRow.hidden = false; typed.focus(); }, "link-button bk-other") : null,
      other ? button(other.label, other.tip || "", other.run, "link-button bk-other") : null, typedRow].filter(Boolean));
    return { el, value: () => (!typedRow.hidden && typed.value.trim()) || chosen, focus: () => { const on = rows.find((row) => row.firstChild.checked); if (on) on.firstChild.focus(); } };
  }

  // ---------------------------------------------------------------- the dialog
  // What GitHub said no to, in words with what to do. `r`: an answer holding `problem` and `refused` (the status).
  const NONE = "This key cannot write to any repository. On GitHub, make the key again with Only select repositories → your repository and Contents: Read and write.";
  const OFFLINE = "GitHub could not be reached: this device seems to be offline. Nothing was changed; try again when it is connected.";

  /** The dialog. `name`, `path`: the open library's (asked of the server without them). `done(backed)`: it closed. */
  async function open({ name = "", path = "", done = null } = {}) {
    core.load("/core/backup.css");
    if (document.querySelector("dialog.bk-ask")) return;
    if (!path) {
      try { const here = (await get("/api/libraries")).libraries.find((l) => l.open); if (here) { name = here.name; path = here.path; } } catch (error) { /* (asked again by nothing: the words then say "your library") */ }
    }
    const hub = await get("/api/github/token").catch(() => ({ saved: false, ending: "" }));
    const signin = hub.signin || null, app = signin ? signin.app : "the tool";
    const called = name || "your library", repo = repoName(name);
    // Where the person is, kept in this browser per library: steps 1 and 2 are links to GitHub, and the dialog is
    // opened again after coming back from there.
    const slot = "backup:" + (path || "library");
    const kept = () => { const k = local.get(slot, {}); return k && typeof k === "object" ? k : {}; };
    const keep = (changes) => local.set(slot, { ...kept(), ...changes });
    // stage: start (sign in, or a key instead) | have (a key is saved: use it?) | paste | checking | listing | none |
    //        where (signed in, nothing chosen yet) | choose | confirm | sending | done | failed
    // `app`: the access is a sign-in (then no key is asked for); `steps`: the three steps of the key way are shown.
    const byApp = hub.saved && hub.kind === "app", haveKey = hub.saved && !byApp;
    const s = { stage: byApp ? "listing" : haveKey && !kept().fresh ? "have" : signin && !haveKey && !kept().usekey ? "start" : "paste", app: byApp, signed: byApp ? hub.name || hub.login : "", ending: hub.ending,
      said: hub.signed_out && signin ? "Signed out of GitHub: sign in again." : "", bad: false, list: null, more: false, picked: "", pick: null, progress: "", conflict: false };
    s.steps = s.stage === "paste";
    const follow = { then: "backup" };
    const body = h("div", { className: "bk" });
    const field = keyField((key) => take(key));
    let dialog = null, close = null;

    const tick = (on, n) => h("span", { className: "bk-mark" + (on ? " done" : ""), ariaHidden: "true" }, on ? "✓" : String(n));
    const step = (n, on, title, ...inside) => h("li", { className: "bk-step" + (on ? " done" : "") }, tick(on, n),
      h("div", { className: "bk-step-body" }, h("h3", {}, title, on ? h("span", { className: "bk-sr" }, " (done)") : null), ...inside));
    const visit = (what) => () => setTimeout(() => { keep({ [what]: true }); draw(); if (kept().place && kept().key) field.focus(); }, 0);
    const placeLink = (words, main) => { const a = link(words, placeUrl(name), "button" + (main ? " primary" : ""), "Opens GitHub's page for a new repository, filled in: private, named " + repo); a.addEventListener("click", visit("place")); return a; };
    const keyLink = (main) => { const a = link("Make a key on GitHub", keyUrl(repo), "button" + (main ? " primary" : ""), "Opens GitHub's page for a new key, filled in"); a.addEventListener("click", visit("key")); return a; };
    const busy = (text) => h("p", { className: "bk-busy", role: "status" }, text, s.progress ? h("span", { className: "hint" }, " " + s.progress) : null);
    const bad = (text) => h("p", { className: "bk-bad", role: "alert" }, text);

    // What stands under the steps (or in their place): the stage's own words and buttons.
    function tail() {
      const again = button("Try again", "", () => listed(), "button");
      if (s.stage === "checking") return [busy("Checking the key…")];
      if (s.stage === "listing") return [busy("Asking GitHub which repositories this key can write to…")];
      if (s.stage === "paste") return s.said ? [s.bad ? bad(s.said) : h("p", { className: "hint" }, s.said), s.again ? h("div", { className: "bk-row" }, again) : null] : [];
      if (s.stage === "where") {
        const made = !!kept().place;
        return [h("h3", { className: "bk-where" }, "Choose where to keep it"), h("ol", { className: "bk-steps" },
          step(1, made, "Make a place for it", placeLink("Create a repository on GitHub", !made), h("p", { className: "hint" }, "Press Create repository there, then come back.")),
          step(2, false, `Let ${app} use it`, button(`Choose it on GitHub`, "Opens GitHub's page where you say which repositories the tool may use, then comes back here", () => choose(signin, follow), "button" + (made ? " primary" : "")),
            h("p", { className: "hint" }, "On that page choose Only select repositories and pick the one you just made. The tool reaches that repository and nothing else."))),
          h("div", { className: "bk-row" }, button("Look again", "Ask GitHub again which repositories the tool may use", () => listed(), "link-button"))];
      }
      if (s.stage === "none") {
        return [bad(NONE), h("div", { className: "bk-row" }, keyLink(true), placeLink("Create a repository first", false)),
          h("label", { className: "bk-field" }, "Then paste the new key ", field),
          h("div", { className: "bk-row" }, button("Look again", "If you changed the key on GitHub instead: ask again what it can write to", () => listed(), "link-button"),
            link("Your keys on GitHub", KEYS_URL, "bk-link", "Which repositories a key covers, when it runs out"))];
      }
      if (s.stage === "choose") {
        const go = () => picked(s.pick.value());
        s.pick = chooser({ repos: s.list, more: s.more, prefer: repo, want: "empty", enter: go, typed: !(s.app && s.list),
          other: s.app && signin ? { label: "Not listed? Choose repositories on GitHub", tip: "GitHub's page where you say which repositories the tool may use; it comes back here", run: () => choose(signin, follow) } : null });
        return [h("p", {}, s.list ? `Which repository should hold ${called}?` : `GitHub does not let ${s.app ? "the tool" : "this key"} list its repositories. Type the address of the one you made (owner/repository):`),
          s.said ? bad(s.said) : null, s.pick.el,
          h("div", { className: "bk-row" }, button("Back up here", `Send ${called} to the chosen repository and keep the two in step`, go, "button primary"),
            placeLink(s.list ? "Create another on GitHub" : "Create a repository on GitHub", false), s.list ? button("Look again", "Ask GitHub again: a repository made just now is in the list then", () => listed(), "link-button") : null)];
      }
      if (s.stage === "confirm") {
        return [h("p", {}, h("b", {}, s.picked), " already has files. Your library will be joined with them: nothing is deleted on either side, and where both hold the same file you are asked which one to keep."),
          h("div", { className: "bk-row" }, button("Join them", `Send ${called} to ${s.picked}, joined with what is there`, () => send(s.picked), "button primary"),
            button("Choose another", "", () => { s.stage = "choose"; s.said = ""; draw(); }, "button"), placeLink("Create an empty one on GitHub", false))];
      }
      if (s.stage === "sending") return [busy("Sending your library…")];
      if (s.stage === "done") {
        return [h("p", { className: "bk-done", role: "status" }, h("span", { className: "bk-mark done", ariaHidden: "true" }, "✓"), " Backed up to ", link(s.picked, repoUrl(s.picked), "bk-link", "Open it on GitHub"), "."),
          h("p", { className: "hint" }, "From now on every version is sent there by itself. On another device, open slide-deck, choose “I already have a library on GitHub” and " + (s.app ? "sign in." : "paste a key."))];
      }
      if (s.stage === "failed") {
        return [bad(s.said), h("div", { className: "bk-row" },
          s.conflict ? button("Choose in Version history", "Which copy of each file stays", () => { close(); core.openHistory(); }, "button primary") : button("Try again", "", () => send(s.picked), "button primary"),
          button("Choose another repository", "", () => listed(), "button"))];
      }
      return [];
    }
    function draw() {
      const k = kept(), parts = [];
      if (s.stage === "start") {
        parts.push(s.said ? bad(s.said) : null,
          h("div", { className: "bk-row bk-signin" }, button("Sign in with GitHub", "Goes to GitHub, which asks you to sign in and which repositories the tool may use, then comes back here", () => signIn(signin, follow), "button primary")),
          h("p", { className: "hint" }, "GitHub asks which repositories the tool may use. Nothing else is shared."),
          h("hr", { className: "bk-or" }),
          button("Use a key instead", "Without signing in: make a key on GitHub by hand and paste it here (three steps)", () => { keep({ usekey: true }); s.steps = true; s.stage = "paste"; s.said = ""; draw(); (body.querySelector(".bk-step:not(.done) a.button") || field).focus(); }, "link-button"));
      } else if (s.stage === "have") {
        parts.push(h("p", {}, `You already have a key on this device (ending …${s.ending}).`),
          h("div", { className: "bk-row" }, button("Use it", `Back up ${called} with the key that is saved`, () => listed(), "button primary"),
            button("Make another key", "A key for this library alone: the three steps", () => { keep({ fresh: true }); s.steps = true; s.stage = "paste"; draw(); field.focus(); }, "link-button")));
      } else if (s.steps && s.stage !== "none") {
        const signed = !!s.signed && !["paste", "checking", "none"].includes(s.stage);  // (the key is in and good: the three steps are behind)
        const first = signed || !!k.place, second = signed || !!k.key;
        parts.push(h("ol", { className: "bk-steps" },
          step(1, first, "Make a place for it", ...(signed ? [] : [placeLink("Create a repository on GitHub", !first), h("p", { className: "hint" }, "Press Create repository there, then come back.")])),
          step(2, second, "Make a key", ...(signed ? [] : [keyLink(first && !second),
            h("p", { className: "hint" }, "On that page choose Only select repositories and pick the one you just made, press Generate token, and copy the key. The key lets this device reach that repository and nothing else (GitHub calls it a token).")])),
          step(3, signed, "Paste the key", ...(signed ? [h("p", { className: "bk-signed" }, `Signed in as ${s.signed}`)] : [field,
            h("p", { className: "hint" }, "It is kept on this device only, never inside the library.")]))));
        // (ways back: the key that is saved already; signing in instead)
        const ways = [haveKey && !signed ? button(`Use the key that is saved (ending …${hub.ending})`, "", () => { keep({ fresh: false }); s.steps = false; listed(); }, "link-button") : null,
          signin && !signed ? button("Sign in with GitHub instead", "", () => { keep({ usekey: false }); s.steps = false; s.stage = "start"; s.said = ""; draw(); }, "link-button") : null].filter(Boolean);
        parts.push(...tail(), ways.length ? h("div", { className: "bk-row bk-ways" }, ...ways) : null);
      } else {
        if (s.signed) parts.push(h("p", { className: "bk-signed" }, h("span", { className: "bk-mark done", ariaHidden: "true" }, "✓"), ` Signed in as ${s.signed}`));
        parts.push(...tail());
      }
      body.replaceChildren(...parts.filter(Boolean));
      if (dialog) {
        const end = dialog.querySelector(".core-ask-choices > button[type=submit]");
        if (end) { end.textContent = s.stage === "done" ? "Done" : "Close"; end.classList.toggle("primary", s.stage === "done"); }
      }
    }

    // A problem GitHub or the network made, shown where the key is pasted. → true when there was one.
    function problem(r) {
      if (!r || !(r.problem || r.fatal)) return false;
      if (s.app && signin && (r.signed_out || r.refused === 401)) {  // (the sign-in ended: the first screen again, saying so)
        s.app = false; s.steps = false; s.signed = ""; s.stage = "start"; s.said = "Signed out of GitHub: sign in again.";
        draw();
        return true;
      }
      s.steps = true;
      s.signed = "";
      s.stage = "paste";
      s.bad = true;
      s.again = r.refused !== 401;  // (a wrong key is pasted again; anything else may be tried again as it is)
      s.said = r.refused === 401 ? "GitHub did not accept that key: it is wrong, or it has expired. Make a new one (step 2) and paste it here." : r.refused === 0 ? OFFLINE : r.problem;
      if (r.refused === 401) { keep({ key: false }); field.forget(); }
      draw();
      field.focus();
      return true;
    }
    // Step 3: the key was pasted. It is saved (one GitHub does not accept is not), then the rest follows by itself.
    async function take(key) {
      if (s.stage === "checking" || s.stage === "listing" || s.stage === "sending") return;
      s.stage = "checking"; s.said = ""; s.bad = false;
      draw();
      let saved;
      try { saved = await post("/api/github/token", { token: key, check: true }); }
      catch (error) { s.stage = "paste"; s.steps = true; s.said = error.message; s.bad = true; s.again = false; draw(); field.focus(); field.select(); return; }
      if (problem(saved)) return;
      s.app = false;
      field.forget();
      s.ending = saved.ending;
      s.signed = saved.user || "";
      keep({ place: true, key: true });
      await listed();
    }
    // Which repositories the saved key may write to: none (help), one (used), several (the list), or no list (an address).
    async function listed() {
      s.stage = "listing"; s.said = ""; s.bad = false; s.progress = "";
      draw();
      const r = await get("/api/github/repos").catch((error) => ({ fatal: true, problem: error.message, refused: -1 }));
      if (problem(r)) return;
      s.signed = r.user || s.signed || "your GitHub account";
      s.list = r.repos && r.repos.filter((one) => one.push !== false); s.more = !!r.more;  // (to send a library: the ones the key may write to)
      if (s.list && !s.list.length) { s.stage = s.app ? "where" : "none"; draw(); if (!s.app) field.focus(); return; }
      if (s.list && s.list.length === 1) return picked(s.list[0].name);
      s.stage = "choose";
      draw();
      s.pick.focus();
    }
    // A repository is chosen: looked at first, and one that already has files is said before anything is sent.
    async function picked(named) {
      if (!named) return s.pick && s.pick.focus();
      s.stage = "listing"; s.said = "";
      draw();
      const r = await get("/api/github/repos?repo=" + encodeURIComponent(named)).catch((error) => ({ fatal: true, problem: error.message, refused: -1 }));
      const back = (words) => { s.stage = "choose"; s.said = words; draw(); s.pick.focus(); };
      if (r.fatal && (r.refused === 401 || r.refused === 0)) return problem(r);
      if (r.fatal) return back(r.problem);
      if (!r.repo.push) return back(s.app ? `GitHub lets you read ${r.repo.name} and not change it. Choose a repository of your own.` : `This key cannot write to ${r.repo.name}. On GitHub, give the key access to that repository with Contents: Read and write, or make another key.`);
      s.picked = r.repo.name;
      if (!r.repo.empty) { s.stage = "confirm"; return draw(); }
      return send(s.picked);
    }
    // The first sync: the repository becomes the library's other copy and everything is sent.
    async function send(named) {
      s.stage = "sending"; s.said = ""; s.progress = ""; s.conflict = false;
      draw();
      const timer = setInterval(async () => {
        const told = await get("/api/github/token").catch(() => null);
        if (told && s.stage === "sending" && told.busy !== s.progress) { s.progress = told.busy || ""; draw(); }
      }, 700);
      try {
        await post("/api/sync/upstream", { url: named });
        s.stage = "done";
        local.drop(slot);
      } catch (error) {
        s.stage = "failed";
        s.conflict = !!error.conflict;
        s.said = error.conflict ? `${named} holds files that differ from the same files in your library, so nothing was joined yet. Your library is safe on this device; choose which copy of each file stays.` : error.message;
      } finally { clearInterval(timer); }
      draw();
      if (dialog) dialog.querySelector(".core-ask-choices > button[type=submit]")?.focus();
    }

    if (!s.app) draw();
    const asked = core.ask({ title: "Back up to GitHub", className: "bk-ask", notice: true, action: "Close",
      text: [h("p", { className: "bk-lead" }, `A copy of ${called} in a private place of your own on GitHub: safe if this device is lost, and your other devices can get it.`), body] });
    dialog = document.querySelector("dialog.bk-ask");
    close = () => { if (dialog && dialog.open) dialog.querySelector(".core-ask-choices > button[type=submit]").click(); };
    if (s.app) listed(); else draw();
    if (s.stage === "have" || s.stage === "start") body.querySelector("button")?.focus();
    else if (kept().place && kept().key) field.focus();
    else (body.querySelector(".bk-step:not(.done) a.button") || field).focus();
    await asked;
    if (done) done(s.stage === "done");
  }

  return { open, chooser, keyField, keyUrl, placeUrl, repoName, keysUrl: KEYS_URL, signIn, signInNow, choose, returned };
})();
