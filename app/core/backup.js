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
  const placeUrl = (library) => "https://github.com/new?" + new URLSearchParams({ name: repoName(library), visibility: "private", description: `My slides (${core.product} library)` });
  /** GitHub's page for a new key: its name, what to do there, 90 days, Contents: Read and write. `repo`: the repository's name, when known. */
  const keyUrl = (repo) => "https://github.com/settings/personal-access-tokens/new?" + new URLSearchParams({
    name: (core.product + (repo ? " " + repo : "")).slice(0, 40),
    description: `For ${core.product}. 1) Under "Repository access" choose "Only select repositories" and pick ${repo || "your slide library"}. 2) Leave "Contents" on "Read and write". 3) Press "Generate token", copy it and paste it into ${core.product}.`,
    expires_in: "90", contents: "write" });
  const KEYS_URL = "https://github.com/settings/personal-access-tokens";
  const repoUrl = (name) => "https://github.com/" + name;

  // ---------------------------------------------------------------- Sign in with GitHub
  const SIGNIN = "github:signin", CHOOSE = "github:choose", FRESH = 15 * 60 * 1000;
  const home = () => location.origin + (window.SLIDE_BASE || "/");  // (the library page: the address GitHub comes back to)
  /** To GitHub's sign-in page. `signin`: what GET /api/github/token said; `then`: what follows when GitHub comes
   *  back ({then: "backup" | "add" | "sync"}), kept in this browser with a word of our own that GitHub hands back. */
  function signIn(signin, then, another = false) {
    const state = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    local.set(SIGNIN, { state, then: then || {}, at: Date.now() });
    // (`another`: an account is connected already, so GitHub is asked to show its account chooser instead of signing
    // in whoever its own session holds: prompt=select_account.)
    location.assign(signin.authorize + "?" + new URLSearchParams({ client_id: signin.client_id, state, redirect_uri: home(), ...(another ? { prompt: "select_account" } : {}) }));
  }
  /** What is said before leaving for GitHub to add one more account. */
  const ANOTHER = "GitHub signs in the account you are using there. To add another one, switch accounts on GitHub when it asks.";
  /** To GitHub's page where a person says which repositories the app may use; it comes back as a sign-in does. */
  function choose(signin, then) {
    local.set(CHOOSE, { then: then || {}, at: Date.now() });
    location.assign(signin.install);
  }
  /** signIn() for a caller that has not asked what the tool may offer. → false when there is no sign-in here. */
  async function signInNow(then) {
    const hub = await get("/api/accounts").catch(() => null);
    if (!hub || !hub.signin) return false;
    signIn(hub.signin, then, !!then && then.another === true);
    return true;
  }
  /** The library page opened with ?code=… : GitHub came back. The address forgets it at once. It is taken only when
   *  it answers a sign-in begun in this browser within the last quarter of an hour (the state is ours), or when
   *  GitHub's repository page was opened from here (it comes back without a state); a code with a state that is
   *  not ours is refused in words, any other is ignored. `say(text, bad)`: the page's passing message; `q`: the
   *  query the page opened with, when the page has rewritten its address since.
   *  → what was to follow ({then, …}) with `account` (the id of the account that signed in) and `already` (it was
   *  connected on this device: nothing was added), or null. */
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
    say(said.already ? `Already connected: ${said.login || said.user}` : `Signed in to GitHub as ${said.user || said.login || "you"}.`);
    return { ...(mine.then || {}), account: said.id || "", already: !!said.already, who: said.user || said.login || "" };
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
  /** The words of an account in a heading: "Ada Lovelace · GitHub", a key with its last four characters. */
  const titled = (account) => [account.name || account.login || "An account", account.label || "GitHub", account.kind === "key" && account.ending ? `key …${account.ending}` : ""].filter(Boolean).join(" · ");
  /** `repos`: what GET /api/github/repos listed for one account ([{name, short, private, empty}], newest first), or null when GitHub
   *  refused the list (or [] when it reaches none): then one address field. `groups`: in place of `repos` and `more`,
   *  the same for several accounts ([{account, repos, more, problem, other}]): with more than one the list is in
   *  parts, each under its account's name, and the chosen repository carries its account. `prefer`: a name that goes first (the library's); `want`: "empty"
   *  (to send a library to: an empty one before the others) or "full" (to get a library from). The first is chosen
   *  already. Over eight, a small filter. "Not in the list?" opens the address field (`typed: false`: no such way
   *  out, a sign-in reaches only what is listed); `other`: {label, tip, run}, one more quiet way out under the list
   *  ("Not listed? Choose repositories on GitHub"; in `groups`, each account's own). `enter()`: Enter was pressed.
   *  `mark`: the first ten that are not empty are asked about, one after another, and one that holds a library says so.
   *  → {el, value(): "owner/name" or what was typed, account(): the chosen one's account id ("" for a typed address), focus()} */
  function chooser({ repos, more = false, groups = null, prefer = "", want = "empty", enter, typed: mayType = true, other = null, mark = false }) {
    core.load("/core/backup.css");  // (the list is also shown outside the dialog: where a library is added)
    const sets = groups && groups.length ? groups : [{ account: null, repos, more, other }], several = sets.length > 1;
    const typed = h("input", { type: "text", placeholder: "owner/repository", spellcheck: false, autocomplete: "off", ariaLabel: "The repository's address on GitHub" });
    const typedRow = h("label", { className: "bk-typed" }, "Repository ", typed);
    const el = h("div", { className: "bk-repos" });
    el.addEventListener("keydown", (event) => { if (event.key === "Enter" && event.target.localName === "input") { event.preventDefault(); if (enter && event.target.type !== "search") enter(); } });
    const lone = !several && sets[0].account ? sets[0].account.id : "";
    if (!sets.some((g) => g.repos && g.repos.length) && !several) {
      el.append(typedRow);
      return { el, value: () => typed.value.trim(), account: () => lone, focus: () => typed.focus() };
    }
    const rank = (r) => (prefer && r.short.toLowerCase() === prefer.toLowerCase() ? 0 : (want === "empty") === !!r.empty ? 1 : 2);
    const group = "bk-repo-" + (serial += 1), total = sets.reduce((n, g) => n + (g.repos || []).length, 0);
    let chosen = null;  // {name, account}
    const rows = [], parts = [];
    for (const g of sets) {
      const id = g.account ? g.account.id : "", sorted = (g.repos || []).map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
      if (several) parts.push(h("div", { className: "bk-group", role: "presentation" }, titled(g.account || {})));
      for (const r of sorted) {
        if (!chosen) chosen = { name: r.name, account: id };
        const radio = h("input", { type: "radio", name: group, value: r.name, checked: chosen.name === r.name && chosen.account === id });
        radio.dataset.account = id;
        radio.addEventListener("change", () => { chosen = { name: r.name, account: id }; typedRow.hidden = true; typed.value = ""; });
        const cut = r.name.lastIndexOf("/");
        // (Two lines: the repository's own name whole, then whose it is and what it is, small.)
        const facts = h("span", { className: "bk-repo-facts" }, [r.name.slice(0, cut), r.private ? "private" : "public", r.empty ? "empty" : "", r.push === false ? "read only" : ""].filter(Boolean).join(" · "));
        const row = h("label", { className: "bk-repo" + (total === 1 ? " only" : "") }, radio,
          h("span", { className: "bk-repo-text" }, h("span", { className: "bk-repo-name" }, r.name.slice(cut + 1)), facts));
        rows.push({ row, r, id, facts });
        parts.push(row);
      }
      if (several && !sorted.length) parts.push(h("p", { className: "bk-group-none" }, g.problem || (g.repos ? "No repository yet." : "GitHub does not let this key list its repositories.")));
      if (several && g.other) parts.push(h("div", { className: "bk-group-more" }, button(g.other.label, g.other.tip || "", g.other.run, "link-button")));
    }
    const list = h("div", { className: "bk-repo-list", role: "radiogroup", ariaLabel: "Repositories on GitHub" }, ...parts);
    // Search (Benjamin, 2026-12-30: "I wanna be able to search my repos here"): from four repositories on, by the
    // repository's or its owner's name, each word anywhere; a line says when nothing matches.
    if (total > 3) {
      const filter = h("input", { type: "search", className: "bk-filter", placeholder: "Search repositories", spellcheck: false, autocomplete: "off", ariaLabel: "Search the repositories" });
      const none = h("p", { className: "bk-group-none bk-no-match", role: "status", hidden: true }, "No repository matches.");
      filter.addEventListener("input", () => {
        const words = filter.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
        let shown = 0;
        rows.forEach((one) => { const name = one.r.name.toLowerCase(); one.row.hidden = !words.every((w) => name.includes(w)); if (!one.row.hidden) shown += 1; });
        none.hidden = shown > 0;
      });
      el.append(filter);
      list.append(none);
    }
    typedRow.hidden = true;
    const out = !several && sets[0].other ? sets[0].other : null;
    el.append(...[list, mayType ? button("Not in the list? Type its address", sets.some((g) => g.more) ? "GitHub listed the newest hundred" : "", () => { typedRow.hidden = false; typed.focus(); }, "link-button bk-other") : null,
      out ? button(out.label, out.tip || "", out.run, "link-button bk-other") : null, typedRow].filter(Boolean));
    // (Which of them hold a library is not in GitHub's list: asked one at a time, after the list shows, never before.)
    if (mark) (async () => {
      for (const one of rows.filter((x) => !x.r.empty).slice(0, 10)) {
        if (!list.isConnected) { await new Promise((done) => setTimeout(done, 400)); if (!list.isConnected) return; }  // (the list was drawn anew: this one asks no more)
        const told = await get("/api/github/repos?library=1&repo=" + encodeURIComponent(one.r.name) + (one.id ? "&account=" + encodeURIComponent(one.id) : "")).catch(() => null);
        if (told && told.library === true) { one.facts.textContent += ` · ${core.product} library`; one.row.classList.add("is-library"); }
      }
    })();
    const typing = () => !typedRow.hidden && typed.value.trim();
    return { el, value: () => typing() || (chosen ? chosen.name : ""), account: () => (typing() || !chosen ? lone : chosen.account),
      focus: () => { const on = rows.find((one) => one.row.firstChild.checked); if (on) on.row.firstChild.focus(); else typed.focus(); } };
  }

  // ---------------------------------------------------------------- the dialog
  // What GitHub said no to, in words with what to do. `r`: an answer holding `problem` and `refused` (the status).
  const NONE = "This key cannot write to any repository. On GitHub, make the key again with Only select repositories → your repository and Contents: Read and write.";
  const OFFLINE = "GitHub could not be reached: this device seems to be offline. Nothing was changed; try again when it is connected.";

  /** The dialog. `name`, `path`: the open library's (asked of the server without them). `done(backed)`: it closed. */
  async function open({ name = "", path = "", done = null, repo: wanted = "", account: wantedAs = "" } = {}) {
    core.load("/core/backup.css");
    if (document.querySelector("dialog.bk-ask")) return;
    if (!path) {
      try { const here = (await get("/api/libraries")).libraries.find((l) => l.open); if (here) { name = here.name; path = here.path; } } catch (error) { /* (asked again by nothing: the words then say "your library") */ }
    }
    // (The accounts connected on this device: with exactly one the dialog is as it was for one access; with several
    // the repositories are listed for all of them, each under its account.)
    const told = await get("/api/accounts").catch(() => ({ accounts: [] }));
    const accounts = told.accounts || [], signin = told.signin || null, only = accounts.length === 1 ? accounts[0] : null;
    const hub = only || { saved: false, ending: "", kind: "", name: "", login: "", signed_out: false };
    const called = name || "your library", repo = repoName(name);
    // Where the person is, kept in this browser per library: steps 1 and 2 are links to GitHub, and the dialog is
    // opened again after coming back from there.
    const slot = "backup:" + (path || "library");
    const kept = () => { const k = local.get(slot, {}); return k && typeof k === "object" ? k : {}; };
    const keep = (changes) => local.set(slot, { ...kept(), ...changes });
    // stage: start (sign in, or a key instead) | have (a key is saved: use it?) | paste | checking | listing | none |
    //        where (signed in, nothing chosen yet) | choose | confirm | sending | done | failed
    // `app`: the access is a sign-in (then no key is asked for); `steps`: the three steps of the key way are shown.
    const byApp = hub.saved && hub.kind === "app", haveKey = hub.saved && !byApp, many = accounts.length > 1;
    const s = { stage: byApp || many ? "listing" : haveKey && !kept().fresh ? "have" : signin && !haveKey && !kept().usekey ? "start" : "paste", app: byApp, signed: byApp ? hub.name || hub.login : "", login: byApp ? hub.login : "", ending: hub.ending,
      said: hub.signed_out && hub.kind === "app" && signin ? "Signed out of GitHub: sign in again." : "", bad: false, list: null, more: false, picked: "", pick: null, progress: "", conflict: false,
      groups: null, account: "", byKey: false };  // (groups: what was listed, by account; account: the chosen repository's; byKey: that account is a key)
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
    const busy = (text) => { const bar = core.workBar(); bar.tell(s.progress); return h("div", { className: "bk-busy", role: "status" }, h("p", {}, text, s.progress ? h("span", { className: "hint" }, " " + s.progress) : null), bar); };
    const bad = (text) => h("p", { className: "bk-bad", role: "alert" }, text);

    // What stands under the steps (or in their place): the stage's own words and buttons.
    function tail() {
      const again = button("Try again", "", () => listed(), "button");
      if (s.stage === "checking") return [busy("Checking the key…")];
      if (s.stage === "listing") return [busy("Asking GitHub which repositories this key can write to…")];
      if (s.stage === "paste") return s.said ? [s.bad ? bad(s.said) : h("p", { className: "hint" }, s.said), s.again ? h("div", { className: "bk-row" }, again) : null] : [];
      if (s.stage === "where") {
        const made = !!kept().place;
        return [h("ol", { className: "bk-steps" },
          step(1, made, "Create a private repository", placeLink("Create on GitHub", !made)),
          step(2, false, "Give this tool access to it", button("Choose on GitHub", "Opens GitHub's page where you say which repositories the tool may use, then comes back here", () => choose(signin, follow), "button" + (made ? " primary" : "")),
            h("p", { className: "hint" }, "Pick Only select repositories, then the one you made."))),
          h("div", { className: "bk-row" }, button("Refresh", "Ask GitHub again which repositories the tool may use", () => listed(), "link-button"))];
      }
      if (s.stage === "none") {
        return [bad(NONE), h("div", { className: "bk-row" }, keyLink(true), placeLink("Create a repository first", false)),
          h("label", { className: "bk-field" }, "Then paste the new key ", field),
          h("div", { className: "bk-row" }, button("Refresh", "If you changed the key on GitHub instead: ask again what it can write to", () => listed(), "link-button"),
            link("Your keys on GitHub", KEYS_URL, "bk-link", "Which repositories a key covers, when it runs out"))];
      }
      if (s.stage === "choose") {
        const go = () => picked(s.pick.value(), s.pick.account());
        const onGitHub = { label: "Not listed? Choose repositories on GitHub", tip: "GitHub's page where you say which repositories the tool may use; it comes back here", run: () => choose(signin, follow) };
        s.pick = chooser({ groups: (s.groups || []).map((g) => ({ ...g, other: g.account.kind === "app" && signin ? onGitHub : null })), prefer: repo, want: "empty", enter: go,
          typed: !s.list || (s.groups || []).some((g) => g.account.kind !== "app") });
        return [h("p", {}, s.list ? "Choose a repository:" : `GitHub does not let ${s.app ? "the tool" : "this key"} list its repositories. Type the address of the one you made (owner/repository):`),
          s.said ? bad(s.said) : null, s.pick.el,
          h("div", { className: "bk-row" }, button("Back up", `Send ${called} to the chosen repository and keep the two in step`, go, "button primary"),
            placeLink("New repository", false), s.list ? button("Refresh", "Ask GitHub again: a repository made just now is in the list then", () => listed(), "link-button") : null)];
      }
      if (s.stage === "confirm") {
        return [h("p", {}, h("b", {}, s.picked), " already has files. Your library will be joined with them: nothing is deleted on either side, and where both hold the same file you are asked which one to keep."),
          h("div", { className: "bk-row" }, button("Join them", `Send ${called} to ${s.picked}, joined with what is there`, () => send(s.picked), "button primary"),
            button("Choose another", "", () => { s.stage = "choose"; s.said = ""; draw(); }, "button"), placeLink("Create an empty one on GitHub", false))];
      }
      if (s.stage === "sending") return [busy("Sending your library…")];
      if (s.stage === "done") {
        return [h("p", { className: "bk-done", role: "status" }, h("span", { className: "bk-mark done", ariaHidden: "true" }, "✓"), " Backed up to ", link(s.picked, repoUrl(s.picked), "bk-link", "Open it on GitHub"), "."),
          h("p", { className: "hint" }, "New versions are sent there automatically.")];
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
          h("div", { className: "bk-row bk-signin" }, button("Continue with GitHub", "Goes to GitHub, which asks you to sign in and which repositories the tool may use, then comes back here", () => signIn(signin, follow, accounts.length > 0), "button primary")),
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
          step(1, first, "Create a private repository", ...(signed ? [] : [placeLink("Create on GitHub", !first)])),
          step(2, second, "Make a key", ...(signed ? [] : [keyLink(first && !second),
            h("p", { className: "hint" }, "Pick Only select repositories, then the one you made. Press Generate token and copy it.")])),
          step(3, signed, "Paste the key", ...(signed ? [h("p", { className: "bk-signed" }, `Signed in as ${s.signed}`)] : [field,
            h("p", { className: "hint" }, "Kept on this device only.")]))));
        // (ways back: the key that is saved already; signing in instead)
        const ways = [haveKey && !signed ? button(`Use the key that is saved (ending …${hub.ending})`, "", () => { keep({ fresh: false }); s.steps = false; listed(); }, "link-button") : null,
          signin && !signed ? button("Continue with GitHub instead", "", () => { keep({ usekey: false }); s.steps = false; s.stage = "start"; s.said = ""; draw(); }, "link-button") : null].filter(Boolean);
        parts.push(...tail(), ways.length ? h("div", { className: "bk-row bk-ways" }, ...ways) : null);
      } else {
        if (s.signed) parts.push(h("p", { className: "bk-signed" }, h("span", { className: "bk-mark done", ariaHidden: "true" }, "✓"), h("span", {}, "Signed in as ", s.login ? link(s.signed, "https://github.com/" + encodeURIComponent(s.login), "", "Opens this account on GitHub") : s.signed)));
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
      // (a key pasted here just before that reached no repository is of no use as an account: the new one is in
      // its place, as a pasted key always was. A key that was on the device before this dialog is never removed.)
      if (s.useless && s.useless !== saved.id) await post("/api/accounts/remove", { id: s.useless }).catch(() => {});
      s.useless = "";
      s.only = saved.id || "";  // (the account this key became: its repositories are the ones meant)
      s.mine = saved.id && !saved.already ? saved.id : "";
      keep({ place: true, key: true });
      await listed();
    }
    // Which repositories the accounts may write to: none (help), one (used), several (the list, by account when
    // there are several accounts), or no list (an address).
    async function listed() {
      s.stage = "listing"; s.said = ""; s.bad = false; s.progress = "";
      draw();
      const r = await get("/api/github/repos" + (s.only ? "?account=" + encodeURIComponent(s.only) : "")).catch((error) => ({ fatal: true, problem: error.message, refused: -1 }));
      if (!r.accounts && !r.account && problem(r)) return;
      const groups = r.accounts || (r.account ? [r] : []);
      if (!groups.length) { s.stage = signin ? "start" : "paste"; s.steps = !signin; draw(); return; }
      if (groups.length === 1 || groups.every((g) => g.fatal)) {
        s.app = groups[0].account.kind === "app";
        if (problem(groups[0])) return;
        s.signed = groups[0].account.name || s.signed || "your GitHub account"; s.login = groups[0].account.login;
      } else { s.app = groups.some((g) => g.account.kind === "app"); s.signed = ""; s.steps = false; }
      // (to send a library: the ones the account may write to)
      s.groups = groups.map((g) => ({ account: g.account, repos: g.fatal ? [] : g.repos && g.repos.filter((one) => one.push !== false), more: !!g.more, problem: g.fatal ? g.problem : "" }));
      s.list = s.groups.some((g) => g.repos) ? s.groups.flatMap((g) => g.repos || []) : null; s.more = s.groups.some((g) => g.more);
      if (s.list && !s.list.length) { s.stage = s.app ? "where" : "none"; if (!s.app && s.mine && s.mine === s.only) s.useless = s.mine; draw(); if (!s.app) field.focus(); return; }
      if (s.list && s.list.length === 1) { const g = s.groups.find((x) => x.repos && x.repos.length); return picked(s.list[0].name, g.account.id); }
      s.stage = "choose";
      draw();
      s.pick.focus();
    }
    // A repository is chosen: looked at first, and one that already has files is said before anything is sent.
    async function picked(named, as = "") {
      if (!named) return s.pick && s.pick.focus();
      s.stage = "listing"; s.said = "";
      draw();
      const r = await get("/api/github/repos?repo=" + encodeURIComponent(named) + (as ? "&account=" + encodeURIComponent(as) : "")).catch((error) => ({ fatal: true, problem: error.message, refused: -1 }));
      const back = (words) => { if (!s.groups) return listed().then(() => { if (s.stage === "choose") { s.said = words; draw(); } }); s.stage = "choose"; s.said = words; draw(); s.pick.focus(); };
      if (r.fatal && (r.refused === 401 || r.refused === 0) && accounts.length < 2) return problem(r);
      if (r.fatal) return back(r.problem);
      const app = r.account ? r.account.kind === "app" : s.app;
      if (!r.repo.push) return back(app ? `GitHub lets you read ${r.repo.name} and not change it. Choose a repository of your own.` : `This key cannot write to ${r.repo.name}. On GitHub, give the key access to that repository with Contents: Read and write, or make another key.`);
      s.picked = r.repo.name;
      s.account = r.account ? r.account.id : as;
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
        await post("/api/sync/upstream", { url: named, ...(s.account ? { account: s.account } : {}) });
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

    if (!s.app && !many) draw();
    const asked = core.ask({ title: `Back up ${called} to GitHub`, className: "bk-ask", notice: true, action: "Close",
      text: [body] });
    dialog = document.querySelector("dialog.bk-ask");
    // Closing is the cross in the corner; the dialog's own button shows only as "Done", when the backup is made.
    if (dialog) dialog.append(h("button", { type: "button", className: "bk-x", title: "Close", ariaLabel: "Close", onclick: () => close() }, "×"));
    close = () => { if (dialog && dialog.open) dialog.querySelector(".core-ask-choices > button[type=submit]").click(); };
    // (`repo`: the repository was chosen already, where the library was made: looked at and sent to at once)
    if (wanted && accounts.some((a) => a.saved)) picked(wanted, wantedAs); else if (s.app || many) listed(); else draw();
    if (s.stage === "have" || s.stage === "start") body.querySelector("button")?.focus();
    else if (kept().place && kept().key) field.focus();
    else (body.querySelector(".bk-step:not(.done) a.button") || field).focus();
    await asked;
    if (done) done(s.stage === "done");
  }

  return { open, chooser, keyField, keyUrl, placeUrl, repoName, keysUrl: KEYS_URL, signIn, signInNow, choose, returned, titled, ANOTHER };
})();
