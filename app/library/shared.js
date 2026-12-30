(() => {
  // shared.js: several libraries on the library page of the browser version (Shared Libraries, ROADMAP; Benjamin,
  // 2026-12-26). The libraries on this device are a row of tabs above the list (2026-12-29): the open one marked, each
  // with how it is backed up, an added one with a quiet mark (read only, not trusted), "+" for Add a library…, and the
  // open one's menu (its backup, trust, another library beside it, remove). One component adds a
  // library (adder): a new one kept on this device, by its name, or one that is on GitHub, picked by name among the
  // repositories the pasted key reaches (core/backup.js's chooser; its address typed is the way out). A first
  // visit shows it as the welcome (welcome), the tabs' + shows the same in a dialog (add). A library that was not
  // made on this device is asked about once (Trust this library?). "Copy to…" copies a slide or a presentation into
  // another library by name, with a note of where it came from; a slide with such a note says so on the Slides tab,
  // with "Update available" when its original has changed (the comparison is core/borrowed.js, the editor's too).
  // The server's part: app/server/libraries.js, borrow.js. The Python server answers none of this: every entry
  // here is reached only where window.SLIDE_BASE says the page is the browser version.
  const core = window.SlideCore, { get, post, h, button, local } = core;
  const page = () => window.SlideLibraryPage;
  const say = (parts, bad, ms) => page().toast([].concat(parts), bad, ms);
  const again = () => location.reload();
  // What /api/libraries said last, kept in this browser too ("library:known"), so that the page knows its other
  // libraries from its first paint and "Copy to…" is in a ⋯ menu before the answer of this visit is in. Which one is
  // open is what the page itself was told (at(), from /api/presentations): the kept list may be from before a switch.
  let known = (() => { const kept = local.get("library:known", []); return Array.isArray(kept) ? kept.filter((l) => l && typeof l.path === "string") : []; })();
  let here = "";         // the open library's folder, once the page knows it
  let borrowed = null;   // what /api/borrowed said last: {slides, presentations, origins}

  const libraries = async () => {
    known = (await get("/api/libraries")).libraries.filter((l) => !l.builtin && l.there);
    here = (known.find((l) => l.open) || { path: here }).path;
    local.set("library:known", known.map((l) => ({ path: l.path, name: l.name, open: l.open, own: l.own, previous: l.previous, from: l.from, readonly: l.readonly, tag: l.tag, ahead: l.ahead, as: l.as, gone: l.gone })));
    return known;
  };
  const isOpen = (l) => (here ? l.path === here : !!l.open);
  const at = (where) => { if (where && where.path) here = where.path; };

  // ---------------------------------------------------------------- one component to add a library
  // Its two halves: a new library kept on this device (a name, and "Back up to GitHub" with the repository chosen),
  // and one that is on GitHub, picked by name among the repositories the connected accounts reach (all of them, each
  // under its account when there are several; core/backup.js's chooser). `first`: a first visit (2026-12-30), where
  // it is one card in steps: how to begin (Continue with GitHub, Start on this device only, a key), then, signed in,
  // "Open a library from GitHub" or "New library"; the library from GitHub is then one's own (trusted, never asked
  // about). `done()`: the library is there and open. → {el, focus, github, synced, …}
  const GO_TIP = "Goes to GitHub, which asks you to sign in and which repositories the tool may use, then comes back here";
  function adder({ first = false, done, names = [], close = null }) {
    const fail = (error) => say("That did not work: " + error.message, true);
    const name = h("input", { type: "text", value: first ? "slides" : core.freeName("slides", names), spellcheck: false, autocomplete: "off", ariaLabel: "The library's name" });
    // The accounts connected on this device, and whether the tool may offer the sign-in: asked once, and again after a change.
    let hub = null;
    const asked = () => get("/api/accounts").then((a) => (hub = a), () => (hub = { accounts: [] }));
    let ready = asked();
    const onGitHub = (follow) => ({ label: "Not listed? Choose repositories on GitHub", tip: "GitHub's page where you say which repositories the tool may use; it comes back here",
      run: async () => { follow.name = name.value.trim(); (await core.backupModule()).choose(hub.signin, follow); } });
    // What GET /api/github/repos said, as the chooser's groups. `write`: only the repositories the account may write to.
    const sets = (groups, follow, write) => groups.map((g) => ({ account: g.account, repos: g.fatal ? (groups.length > 1 ? [] : null) : g.repos && (write ? g.repos.filter((one) => one.push !== false) : g.repos),
      more: !!g.more, problem: g.fatal ? g.problem : "", other: g.account.kind === "app" && hub.signin ? onGitHub(follow) : null }));
    // (not on the first visit's card, which says who is signed in at its top)
    const signedAs = (groups) => (!(first && stage === "signed") && groups.length === 1 && groups[0].account.name ? `Signed in as ${groups[0].account.name}. ` : "");
    // A key pasted where no account is connected: checked, kept as an account, then `then()`.
    const keyRow = (kit, said, then) => {
      const token = kit.keyField(async (key) => {
        said.textContent = "Checking the key…";
        try {
          const kept = await post("/api/github/token", { token: key, check: true });
          if (kept.problem) { said.textContent = kept.refused === 401 ? "GitHub did not accept that key: it is wrong, or it has expired." : kept.problem; token.select(); return; }
          token.forget();
          await (ready = asked());
          then();
        } catch (error) { said.textContent = error.message; }
      });
      return token;
    };

    // ---- a new library
    const create = button("Create library", "A library of your own, kept in this browser", async () => {
      if (!name.value.trim()) return name.focus();
      // Backed up to GitHub from the start: the repository is chosen first (below), the library made, then sent.
      const named = sync.checked ? (syncPick ? syncPick.value() : "") : "", as = named ? syncPick.account() : "";
      if (sync.checked && !named) { const to = syncBox.querySelector("button, input:not([type=checkbox]), a"); if (to) to.focus(); return say(syncPick ? "Choose the repository to back up to, or untick Back up to GitHub." : "Sign in to GitHub first, or untick Back up to GitHub.", true); }
      create.disabled = true; create.textContent = "Creating…"; create.setAttribute("aria-busy", "true");
      try {
        if (first) await post("/api/library/init", { path: name.value.trim(), examples: false });
        else await post("/api/libraries/new", { name: name.value.trim() });
        if (!named) return done();
        if (close) close();
        (await core.backupModule()).open({ repo: named, account: as, done: () => done() });
      } catch (error) { create.disabled = false; create.textContent = "Create library"; create.removeAttribute("aria-busy"); fail(error); }
    }, "button primary");
    // "Back up to GitHub": ticked, what the backup needs shows under it: the sign-in (or a key, where the tool
    // offers no sign-in), then the repository. The parts are the Back up dialog's own (core/backup.js).
    const sync = h("input", { type: "checkbox" }), syncBox = h("div", { className: "add-sync", hidden: true });
    let syncPick = null;
    const syncFields = async () => {
      syncPick = null;
      syncBox.hidden = !sync.checked;
      if (!sync.checked) return;
      const said = h("p", { className: "hint", role: "status" }, "Checking GitHub…");
      syncBox.replaceChildren(said);
      const seen = () => syncBox.scrollIntoView({ block: "nearest", behavior: "smooth" });
      seen();
      try {
        const kit = await core.backupModule();
        await (ready = asked());
        const signin = hub.signin || null, follow = { then: "new", name: name.value.trim(), first };
        if (!sync.checked) return;
        if (!hub.accounts.length) {
          if (signin) {
            said.textContent = "Sign in to GitHub, then choose the repository here. Your library's name is kept.";
            syncBox.append(h("div", { className: "first-run-row" }, button("Continue with GitHub", GO_TIP, () => { follow.name = name.value.trim(); kit.signIn(signin, follow); }, "button")));
          } else {
            said.replaceChildren("GitHub lets this page reach the repository with a key (GitHub calls it a token). ", h("a", { href: kit.keyUrl(kit.repoName(name.value)), target: "_blank", rel: "noopener noreferrer" }, "Make a key on GitHub"), " and paste it here.");
            syncBox.append(h("div", { className: "first-run-row" }, h("label", {}, "Key ", keyRow(kit, said, syncFields))));
          }
          return seen();
        }
        said.textContent = "Asking GitHub for your repositories…";
        const r = await get("/api/github/repos").catch((error) => ({ accounts: [], problem: error.message }));
        if (!sync.checked) return;
        const groups = sets(r.accounts || [], follow, true), one = groups.length === 1 ? groups[0] : null, app = !!one && one.account.kind === "app" && signin;
        const fresh = h("a", { href: kit.placeUrl(name.value), target: "_blank", rel: "noopener noreferrer" }, "New repository");
        const again_ = button("Refresh", "Ask GitHub again, after making a repository or choosing more", () => syncFields(), "link-button");
        const more = h("p", { className: "hint add-sync-more" }, fresh, " on GitHub (opens in a new tab) · ", again_);
        if (app && one.repos && !one.repos.length) {
          said.textContent = `${signedAs(groups)}The tool may not use a repository of yours yet:`;
          syncBox.append(h("div", { className: "first-run-row" }, button("Choose repositories on GitHub", one.other.tip, one.other.run, "button")), more);
          return seen();
        }
        syncPick = kit.chooser({ groups, want: "empty", prefer: kit.repoName(name.value), enter: () => create.click(), typed: groups.some((g) => g.account.kind !== "app" || !g.repos) });
        said.textContent = !groups.length ? (r.problem || "GitHub could not be asked.") + " Type the repository's address (owner/repository):"
          : one && one.problem ? one.problem + " Or type the repository's address (owner/repository):"
            : one && !one.repos ? "Type the address of the repository to back up to (owner/repository):"
              : signedAs(groups) + "Choose a repository:";
        syncBox.append(syncPick.el, more);
        seen();
      } catch (error) { said.textContent = "GitHub could not be asked: " + error.message; }
    };
    sync.addEventListener("change", syncFields);
    name.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); create.click(); } });
    const newPart = () => [h("div", { className: "first-run-row" }, h("label", {}, "Name ", name)),
      h("label", { className: "add-sync-tick" }, sync, " Back up to GitHub"), syncBox,
      h("div", { className: "first-run-row" }, create)];

    // ---- a library that is on GitHub: what `form` holds
    const form = h("div", { className: "first-run-hub", hidden: !first });
    const fill = async () => {
      // Something to see at once: a line saying what it waits for; what the half holds replaces it when GitHub's parts have come.
      form.replaceChildren(h("p", { className: "hint first-run-wait", role: "status" }, "Opening GitHub…"));
      // (core/backup.js: the field that takes a pasted key and the list of repositories an account reaches, both the
      // "Back up to GitHub" dialog's own.)
      const kit = await core.backupModule();
      await (ready = asked());
      const said = h("p", { className: "hint", role: "status" }), place = h("div", { className: "first-run-pick" });
      let pick = null;
      const follow = { then: first ? "first" : "add" }, signin = hub.signin || null, have = hub.accounts.length > 0;
      const fetchIt = button(first ? "Open library" : "Add library", "", async () => {
        const named = pick ? pick.value() : "";
        if (!named) return pick ? pick.focus() : token.focus();
        // Seen at once, in the card or dialog itself (a passing message would lie behind it): the button and the line beside it.
        const label = fetchIt.textContent;
        fetchIt.disabled = true; fetchIt.textContent = first ? "Opening…" : "Adding…"; fetchIt.setAttribute("aria-busy", "true");
        // (That it is working, not frozen: a bar under the line, filled to "12 of 240" when the backend says so, and the
        // line itself follows what is being done: Looking at the versions, Getting files 12 of 240.)
        const words = `Getting ${named} from GitHub…`, bar = core.workBar(), line = h("span", {}, words + " A large library takes a moment.");
        busy.replaceChildren(line, bar);
        const timer = setInterval(async () => {
          const told = await get("/api/github/token").catch(() => null);
          if (!told || !fetchIt.disabled) return;
          line.textContent = told.busy || words;
          bar.tell(told.busy);
        }, 500);
        const back = () => { clearInterval(timer); fetchIt.disabled = false; fetchIt.textContent = label; fetchIt.removeAttribute("aria-busy"); busy.textContent = ""; };
        try {
          const answer = await post("/api/libraries/add", { path: named, ...(pick.account() ? { account: pick.account() } : {}), ...(first ? { mine: true } : {}) });
          clearInterval(timer);
          if (close) close();
          if (!(await trustAsked(answer.path, answer.shared, named))) return;
          await post("/api/libraries/open", { path: answer.path });
          done();
        } catch (error) { back(); busy.textContent = "That did not work: " + error.message; if (!first) fail(error); }
      }, "button primary");
      const busy = h("span", { className: "hint add-busy", role: "status" });  // (beside the button: what it is doing)
      // The repositories the accounts reach, to pick by name (one: chosen already); the typed address where
      // GitHub gives no list, and behind "Not in the list?" for a key.
      const list = async () => {
        said.textContent = "Asking GitHub for your repositories…";
        const r = await get("/api/github/repos").catch((error) => ({ accounts: [], problem: error.message }));
        const groups = sets(r.accounts || [], follow, false), one = groups.length === 1 ? groups[0] : null, app = !!one && one.account.kind === "app" && signin;
        if (one && one.problem && (r.accounts[0].refused === 401) && one.account.kind !== "app") { said.textContent = "GitHub did not accept the key: it is wrong, or it has expired. Paste another."; tokenRow.hidden = false; token.focus(); return; }
        if (app && one.repos && !one.repos.length) {  // (signed in, and the tool may use nothing yet)
          pick = null;
          said.textContent = `${signedAs(groups)}You have not let the tool use a repository yet:`;
          place.replaceChildren(h("div", { className: "first-run-row" }, button("Choose repositories on GitHub", one.other.tip, one.other.run, "button primary")));
          return;
        }
        pick = kit.chooser({ groups, want: "full", mark: true, enter: () => fetchIt.click(), typed: groups.some((g) => g.account.kind !== "app" || !g.repos) });
        const total = groups.reduce((n, g) => n + (g.repos || []).length, 0);
        said.textContent = !groups.length ? (r.problem || "GitHub could not be asked.") + " Type the repository's address (owner/repository):"
          : one && one.problem ? one.problem + " Or type the repository's address (owner/repository):"
            : one && !one.repos ? "GitHub does not let this key list its repositories. Type the address of the library's repository (owner/repository):"
              : one && !one.repos.length ? "This key reaches no repository yet. Type the address of the library's repository (owner/repository), or give the key access to it on GitHub:"
                : signedAs(groups) + (total === 1 ? (app ? "The tool may use one repository:" : one ? "This key reaches one repository:" : "Choose a repository:") : "Which repository is the library?");
        place.replaceChildren(pick.el, h("div", { className: "first-run-row" }, fetchIt, busy));
        if (!first || matchMedia("(pointer: fine)").matches) pick.focus();
      };
      const token = keyRow(kit, said, () => { tokenRow.hidden = true; return list(); });
      // Where the tool may offer it: Continue with GitHub first, the key under it as the other way.
      const tokenRow = h("div", { className: "first-run-row", hidden: have || !!signin }, h("label", {}, "Key ", token));
      const keyHelp = h("p", { className: "hint", hidden: !!signin || have }, "GitHub lets this page reach the repository with a key (GitHub calls it a token). ",
        h("a", { href: kit.keyUrl(""), target: "_blank", rel: "noopener noreferrer" }, "Make a key on GitHub"),
        " and paste it here, or on a device that has one: History, More, Use on another device, and scan its code here.");
      const useKey = button("Use a key instead", "Without signing in: paste a key made on GitHub by hand", () => { useKey.hidden = true; keyHelp.hidden = false; tokenRow.hidden = false; token.focus(); }, "link-button");
      const one = hub.accounts.length === 1 ? hub.accounts[0] : null;
      form.replaceChildren(...(have
        ? [one && one.kind === "key" && !first ? h("p", { className: "hint" }, `A GitHub key ending in …${one.ending} is saved on this device.`) : null].filter(Boolean)
        : signin ? [h("div", { className: "first-run-row" }, button("Continue with GitHub", GO_TIP, () => kit.signIn(signin, follow), "button primary")),
          h("p", { className: "hint" }, useKey), keyHelp]
          : [keyHelp]), tokenRow, said, place);
      if (have) await list(); else if (!signin && (!first || matchMedia("(pointer: fine)").matches)) token.focus();
      return { token, tokenRow, keyHelp };
    };

    if (!first) {
      // The dialog: a new library, and under a line the way to one that is on GitHub.
      const more = button("Add a library from GitHub", "A library that is on GitHub, yours or someone else's", async () => {
        if (!form.hidden) { form.hidden = true; more.setAttribute("aria-expanded", "false"); return; }
        form.hidden = false;
        more.setAttribute("aria-expanded", "true");
        more.disabled = true;
        const seen = () => form.scrollIntoView({ block: "nearest", behavior: "smooth" });
        try { const filled = fill(); seen(); await filled; more.disabled = false; seen(); }
        catch (error) { more.disabled = false; form.hidden = true; more.setAttribute("aria-expanded", "false"); fail(error); }
      }, "link-button");
      const el = h("div", { className: "add-library" }, h("h3", { className: "add-library-part" }, "New library"), ...newPart(), h("div", { className: "first-run-more" }, more), form);
      return { el, focus: () => { name.focus(); name.select(); }, github: () => { if (form.hidden) more.click(); },
        synced: (called) => { if (called) name.value = called; sync.checked = true; syncFields(); } };
    }

    // ---- a first visit: one card, in steps
    const el = h("div", { className: "add-library first-card" });
    const status = h("p", { className: "hint first-status", role: "status" });
    const tell = (text, bad) => { status.textContent = text || ""; status.classList.toggle("bad", !!bad); status.hidden = !text; };
    const fine = () => matchMedia("(pointer: fine)").matches;  // (not on a phone: its keyboard would cover the card)
    const back = (to) => button("Back", "", () => show(to), "link-button first-back");
    let stage = "", panel = "open";
    function show(to, more = {}) {
      stage = to;
      el.dataset.stage = to;
      if (!("keep" in more)) tell("");
      if (to === "wait") return el.replaceChildren(status);
      if (to === "choose") {
        const offered = !hub || !!hub.signin;  // (not known yet: offered, and looked at when it is pressed)
        const go = button("Continue with GitHub", GO_TIP, async () => {
          go.disabled = true; go.textContent = "Opening GitHub…"; go.setAttribute("aria-busy", "true");
          await ready;
          if (!hub.signin) { show("key"); return tell("Signing in with GitHub is not set up for this copy of the tool: use a key."); }
          (await core.backupModule()).signIn(hub.signin, { then: "first" }, hub.accounts.length > 0);
        }, "button primary first-big");
        const alone = button("Start on this device only", "A library kept in this browser. You can back it up to GitHub later", () => show("local"), "button first-big" + (offered ? "" : " primary"));
        const key = button(offered ? "Use a key instead" : "Use a GitHub key", "Without signing in: paste a key made on GitHub by hand", () => show("key"), "link-button");
        el.replaceChildren(h("div", { className: "first-ways" }, ...(offered ? [go] : []), alone), h("p", { className: "hint first-key" }, key), status);
        if (fine()) (offered ? go : alone).focus();
        return null;
      }
      if (to === "local") {
        if (!more.synced) { sync.checked = false; syncBox.hidden = true; }
        el.replaceChildren(h("div", { className: "first-head" }, h("h3", { className: "add-library-part" }, "New library, on this device"), back(hub && hub.accounts.length ? "signed" : "choose")), ...newPart(), status);
        if (fine()) { name.focus(); name.select(); }
        return null;
      }
      if (to === "key") {
        const said = h("p", { className: "hint", role: "status" });
        el.replaceChildren(h("div", { className: "first-head" }, h("h3", { className: "add-library-part" }, "Use a key"), back("choose")), said, status);
        return core.backupModule().then((kit) => {
          if (stage !== "key") return;
          const token = keyRow(kit, said, () => show("signed"));
          said.before(h("p", { className: "hint" }, "A key lets this page reach your repositories without signing in (GitHub calls it a token). ",
            h("a", { href: kit.keyUrl(""), target: "_blank", rel: "noopener noreferrer" }, "Make a key on GitHub"),
            " and paste it here, or on a device that has one: History, More, Use on another device, and scan its code here."),
          h("div", { className: "first-run-row" }, h("label", {}, "Key ", token)));
          if (fine()) token.focus();
        });
      }
      // "signed": an account is connected. Who, then the two things to do, one shown at a time.
      if (more.panel) panel = more.panel;
      const who = h("p", { className: "first-signed" });
      const tab = (id, words) => { const b = button(words, "", () => { if (panel !== id) show("signed", { panel: id, keep: true }); }, "first-tab" + (panel === id ? " on" : "")); b.setAttribute("role", "tab"); b.setAttribute("aria-selected", String(panel === id)); return b; };
      const body = h("div", { className: "first-panel", role: "tabpanel" });
      const others = h("p", { className: "hint first-others" },
        button("Add another account", "Another GitHub account, or a key", () => addAccount({ then: "first" }, () => show("signed", { keep: true })), "link-button"), " · ",
        button("Start on this device only", "A library kept in this browser, without GitHub", () => show("local"), "link-button"));
      el.replaceChildren(who, h("div", { className: "first-tabs", role: "tablist", ariaLabel: "What to do" }, tab("open", "Open a library from GitHub"), tab("new", "New library")), status, body, others);
      const named = () => { const list = (hub && hub.accounts) || []; who.replaceChildren(h("span", { className: "bk-mark done", ariaHidden: "true" }, "✓"), " ", list.length === 1 ? `Signed in as ${list[0].name || list[0].login || "you"}` + (list[0].kind === "key" ? ` (a key ending in …${list[0].ending})` : "") : `Connected: ${list.map((a) => a.name || a.login).join(" · ")}`); };
      named();
      core.load("/core/backup.css");
      if (panel === "new") {
        body.append(...newPart());
        if (!sync.checked || more.synced !== false) { sync.checked = true; syncFields(); }
      } else { body.append(form); fill().then(named).catch(fail); }
      return null;
    }
    // (GitHub is coming back to this page: nothing to choose until the sign-in is finished.)
    const returning = () => { show("wait"); tell("Signing in to GitHub…"); };
    // The sign-in is finished (follow: what was to be done next, null when it failed; `text`: what was said last).
    const returned = async (follow, text, bad) => {
      await (ready = asked());
      if (hub.accounts.length) show("signed", follow && follow.then === "new" ? { panel: "new" } : {}); else show("choose");
      if (follow && follow.then === "new" && follow.name) name.value = follow.name;
      if (text && (bad || (follow && follow.already))) tell(text, bad);
    };
    show("choose");
    // (An account is on this device already, and nothing was chosen meanwhile: the signed-in card.)
    ready.then(() => { if (stage === "choose" && (hub.accounts.length || !hub.signin)) show(hub.accounts.length ? "signed" : "choose"); });
    return { el, focus: () => null, said: (text, bad) => { tell(text, bad); return true; }, returning, returned,
      github: () => returned({ then: "first" }), synced: (called) => returned({ then: "new", name: called }), refresh: () => returned(null) };
  }

  // A first visit: the component alone on the page, under the mark and one line of welcome.
  let welcomed = null;  // (the welcome's own component, while it shows)
  const welcoming = () => !!(welcomed && document.querySelector(".first-run"));
  function welcome(mark, before) {
    const made = welcomed = adder({ first: true, done: () => { local.set("library:made", true); location.href = location.pathname; } });
    document.body.classList.add("first-visit");  // (nothing else of the page shows behind the welcome: library.css)
    before.before(h("section", { className: "first-run", ariaLabel: "Start" }, mark, h("h2", {}, `Welcome to ${core.product}`),
      h("p", { className: "first-lead" }, "Make slides in your browser."), made.el));
  }

  // ---------------------------------------------------------------- one more account
  // "Add an account…" (the accounts menu, the first card): Continue with GitHub, or a key pasted here. With an
  // account connected already, the line says how GitHub chooses who signs in. `follow`: what the sign-in comes back
  // to; `done(id)`: a key was saved as an account.
  async function addAccount(follow = { then: "account" }, done = null) {
    const kit = await core.backupModule(), hub = await get("/api/accounts").catch(() => ({ accounts: [] }));
    const dialog = h("dialog", { className: "other-ask library-ask add-account-ask" });
    const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
    const said = h("p", { className: "hint", role: "status" });
    const token = kit.keyField(async (key) => {
      said.textContent = "Checking the key…";
      try {
        const kept = await post("/api/github/token", { token: key, check: true });
        if (kept.problem) { said.textContent = kept.refused === 401 ? "GitHub did not accept that key: it is wrong, or it has expired." : kept.problem; token.select(); return; }
        close();
        say(kept.already ? "That key is on this device already." : `The key is saved on this device${kept.user ? ": " + kept.user : ""}.`);
        window.dispatchEvent(new Event("slidekit:accounts"));
        if (done) done(kept.id);
      } catch (error) { said.textContent = error.message; }
    });
    const keyPart = h("div", { hidden: !!hub.signin },
      h("p", { className: "hint" }, "A key lets this page reach your repositories without signing in (GitHub calls it a token). ", h("a", { href: kit.keyUrl(""), target: "_blank", rel: "noopener noreferrer" }, "Make a key on GitHub"), " and paste it here."),
      h("div", { className: "first-run-row" }, h("label", {}, "Key ", token)));
    const go = hub.signin ? button("Continue with GitHub", GO_TIP, () => {
      go.disabled = true; go.textContent = "Opening GitHub…"; go.setAttribute("aria-busy", "true");
      kit.signIn(hub.signin, { ...follow, another: hub.accounts.length > 0 }, hub.accounts.length > 0);
    }, "button primary first-big") : null;
    const useKey = button("Use a key instead", "Without signing in: paste a key made on GitHub by hand", () => { useKey.hidden = true; keyPart.hidden = false; token.focus(); }, "link-button");
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.append(h("h2", {}, "Add an account"), h("h3", { className: "add-library-part" }, "GitHub"),
      hub.signin && hub.accounts.some((a) => a.service === "github") ? h("p", { className: "hint add-account-another" }, kit.ANOTHER) : null,
      go ? h("div", { className: "first-ways" }, go) : null, go ? h("p", { className: "hint first-key" }, useKey) : null, keyPart, said,
      h("div", { className: "other-ask-buttons" }, button("Cancel", "", close, "button")));
    document.body.append(dialog);
    dialog.showModal();
    (go || token).focus();
  }

  // "Use another account…" (a library's tab; also "Connect again…" when its account left the device): the accounts on
  // this device to choose among, or one more. `now`: the account it uses; `after()`: it was changed.
  async function useAccount(now = "", after = null) {
    const use = async (id) => {
      try { await post("/api/accounts/use", { account: id }); await post("/api/sync/now", {}).catch(() => null); if (after) after(); }
      catch (error) { say("That did not work: " + error.message, true); }
    };
    const kit = await core.backupModule(), hub = await get("/api/accounts").catch(() => ({ accounts: [] }));
    const others = (hub.accounts || []).filter((a) => a.id !== now);
    if (!others.length) return addAccount({ then: "use" }, use);
    const key = await core.ask({ title: "Back up through which account?", text: "The library keeps its place on GitHub; from now on it is sent and fetched as the account you choose. That account must be able to write to the repository.",
      choices: [...others.map((a) => ({ key: a.id, label: kit.titled(a), tip: a.host + (a.signed_out ? " · sign in again" : "") })), { key: "+", label: "Add an account…", tip: "Continue with GitHub, or use a key" }] });
    if (!key) return null;
    return key === "+" ? addAccount({ then: "use" }, use) : use(key);
  }

  // From the tabs' + (and the open library's menu): the same component in a dialog.
  async function add() {
    const names = (await libraries().catch(() => [])).map((l) => l.name);
    const dialog = h("dialog", { className: "other-ask library-ask add-library-ask" });
    const close = () => { if (dialog.open) dialog.close(); dialog.remove(); };
    const made = adder({ names, close, done: () => { close(); again(); } });
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.append(h("h2", {}, "Add a library"), made.el, h("div", { className: "other-ask-buttons" }, button("Cancel", "", close, "button")));
    document.body.append(dialog);
    dialog.showModal();
    made.focus();
    return made;
  }
  // GitHub came back from a sign-in begun in the "from GitHub" half: that half again, now with the repositories.
  async function fromGitHub() { (await add()).github(); }

  // GitHub came back from a sign-in begun under "Back up to GitHub" of a new library: the component again, with the
  // name that was typed and the box ticked, now with the repositories.
  async function newSynced(follow) { (await add()).synced(follow && follow.name); }

  // ---------------------------------------------------------------- trust, asked once
  // A library that was not made on this device: whether its slides' code may run. → false when the person cancelled
  // (the library is then taken off the device again).
  async function trustAsked(path, shared, named) {
    if (!shared || shared.own || shared.asked) return true;
    const answer = await trustQuestion(named || shared.from || path);
    if (!answer) { await post("/api/libraries/remove", { path, force: true }).catch(() => null); return false; }
    await post("/api/libraries/trust", { path, trusted: answer === "trust" });
    return true;
  }
  const trustQuestion = (named) => core.ask({ title: "Trust this library?", className: "trust-ask",
    text: `Slides can run code. ${named} was not made on this device, and code from a library you do not trust could read your other libraries and your GitHub key. Trust it only if you know who writes its slides. You can change this later from the library's tab.`,
    choices: [{ key: "trust", label: "Trust it", tip: "Its slides' code runs where they are shown, as your own slides' code does" },
      { key: "no", label: "Add it without running its code", safe: true, tip: "Its slides are shown without their code; everything else works" }] });

  // ---------------------------------------------------------------- opening and removing a library
  async function open(library) {
    try {
      if (!(await trustAsked(library.path, library, library.from))) return again();
      await post("/api/libraries/open", { path: library.path });
      // (The page stays: its tabs are marked at once and its lists are read again, with no reload in between.)
      const p = page();
      if (!p || !p.switched) return again();
      here = library.path; backup = null; drawTabs();
      await p.switched(library.path);
    } catch (error) { say("Could not open it: " + error.message, true); }
  }
  // Rename… (Benjamin, 2026-12-30): the name is the library's own word (library.json), not its repository's, which may
  // not hold spaces or å ä ö, needs an owner's rights to change, and need not be one's own.
  async function rename(library) {
    const got = await core.ask({ title: "Rename library", action: "Rename",
      text: library.from ? `The name goes with the library: everyone who uses it sees it. The repository stays ${library.from}.` : "The name goes with the library, to every device it is on.",
      fields: [{ name: "name", label: "Name", value: library.name, placeholder: library.folder || "" }] });
    if (!got) return;
    try { await post("/api/libraries/rename", { path: library.path, name: got.name }); again(); } catch (error) { say(error.message, true); }
  }

  // The library's menu, from its tab: first how its backup stands and what to do about it (the page's words and
  // actions, library.js backUp), then what is known of an added one, the other library beside it, and the ways to add
  // and remove libraries.
  async function menu(anchor) {
    let list;
    try { list = await libraries(); } catch (error) { return say(error.message, true); }
    const here = list.find((l) => l.open), s = (whereNow && whereNow.shared) || {};
    const removable = list.filter((l) => !l.open), beside = !document.getElementById("other").hidden;
    window.SlideMenu.open(anchor, [
      ...(backup ? [{ heading: backup.words }, ...backup.entries, "-"] : []),
      ...(here && !s.own ? [{ heading: (s.from ? `From github.com/${s.from}` : "Added to this device") + (s.tag ? ` · ${s.tag}` : "") },
        { label: s.trusted ? "Stop running this library's code" : "Trust this library…", tip: s.trusted ? "Its slides are shown without their code from now on" : "Let its slides' code run where they are shown",
          run: async () => {
            const answer = s.trusted ? "no" : await trustQuestion(s.from || here.name);
            if (!answer) return;
            try { await post("/api/libraries/trust", { path: here.path, trusted: answer === "trust" }); again(); } catch (error) { say(error.message, true); }
          } }, "-"] : []),
      ...(here && !here.builtin && !here.readonly ? [{ label: "Rename…", tip: "The library's name, here and wherever it is shared. Its repository keeps its own name", run: () => rename(here) }, "-"] : []),
      { label: beside ? "Hide the library beside this one" : "Show another library beside this one…", tip: "Two libraries side by side, to copy and move between them", run: () => page().button.click() },
      "-",
      ...(here && moves(here.path).length ? [...moves(here.path), "-"] : []),
      { label: "Add a library…", tip: "A new library on this device, or one that is on GitHub", run: add },
      ...(removable.length ? [{ label: "Remove from this device", tip: "Take a library off this device. One that is on GitHub stays there; one that is only here is asked about twice",
        sub: removable.map((l) => ({ label: l.name, aside: l.tag || (l.from ? "" : "only here"), run: () => remove(l) })) }] : []),
    ], { gap: 4, label: `The library ${here ? here.name : ""}`, focus: true });
    drawTabs();
  }
  async function remove(library, force = false) {
    // One that is only on this device: its name typed, since nothing else has a copy.
    if (!force && !library.from) {
      const typed = await core.ask({ title: `Delete ${library.name} for good?`, action: "Delete it for good", danger: true,
        text: [`${library.name} is only on this device. Nothing else has a copy, so its presentations and slides cannot be brought back.`, "To keep them, open it and choose Back up to GitHub first."],
        fields: [{ name: "name", label: `Type ${library.name} to delete it`, placeholder: library.name }],
        check: (v) => (v.name === library.name ? "" : `Type ${library.name} exactly, or Cancel.`) });
      if (!typed) return;
      return remove(library, true);
    }
    if (!force && !(await core.ask({ title: `Remove ${library.name} from this device?`, action: "Remove it", danger: true,
      text: `The copy of ${library.from || library.name} on this device goes. Its repository on GitHub is not touched, and it can be added again. Slides you copied from it stay in your libraries.` }))) return;
    try { await post("/api/libraries/remove", { path: library.path, force }); say(`${library.name} is no longer on this device.`); load(); }
    catch (error) {
      if (error.unsent && await core.ask({ title: "It has versions that are not on GitHub", text: error.message + " Remove it all the same?", action: "Remove it and lose them", danger: true })) return remove(library, true);
      say("Could not remove it: " + error.message, true);
    }
  }
  // ---------------------------------------------------------------- the libraries as tabs
  // Every library of this device is a tab above the list (Benjamin, 2026-12-29), the open one marked; a click on
  // another opens it, a click on the open one opens its menu, and "+" at the end adds a library. Each tab carries how
  // its library is backed up, since it is the library that is backed up: the open one's full state (the page's
  // backUp, from /api/sync/brief), another one's from what /api/libraries says without asking GitHub (`from`: its
  // repository; `ahead`: versions not sent yet). The words are in the tab's tooltip and its name for a screen reader.
  let whereNow = null;  // what the page was told of the open library (/api/presentations)
  let backup = null;    // the open library's backup, from the page: { mark, words, attention, entries }
  const icon = (name, className) => { const el = h("span", { className: "ic" + (className ? " " + className : ""), ariaHidden: "true" }); el.innerHTML = window.SlideIcons.svg(name, 16); return el; };
  const kept = (l) => (isOpen(l) && backup ? backup
    : l.from && l.gone ? { mark: "cloud-warn", attention: true, words: `Needs connecting again (${l.from})`, tip: `the account it is backed up through is no longer on this device: the backup to ${l.from} waits` }
    : l.from ? (l.ahead > 0 ? { mark: "cloud-up", words: `On GitHub (${l.from}); ${l.ahead} version${l.ahead === 1 ? "" : "s"} not sent yet`, tip: `backed up to ${l.from} on GitHub · ${l.ahead} version${l.ahead === 1 ? "" : "s"} not sent yet` }
      : { mark: "cloud-ok", words: `Backed up to ${l.from}` + (l.as ? ` · as ${l.as}` : ""), tip: `backed up to ${l.from} on GitHub` })
      : { mark: "device", words: "On this device only", tip: "on this device only" });
  const TAGS = { "read only": "You can read, present and copy from this library, not change it: GitHub does not let your key write to its repository",
    "not trusted": "Its slides are shown without their code. The library's menu has Trust this library…", shared: "A library you added from GitHub and may change" };
  // The tabs keep the order the person gave them (this browser remembers it): opening a library does not move its
  // tab, and a new one goes last. A tab is dragged to another place, or moved from its menu (touch, keyboard).
  const orderKept = () => { const o = local.get("library:tabs", []); return Array.isArray(o) ? o.filter((p) => typeof p === "string") : []; };
  function ordered(list) {
    const order = orderKept(), paths = list.map((l) => l.path);
    const full = [...order.filter((p) => paths.includes(p)), ...paths.filter((p) => !order.includes(p))];
    if (full.join("\n") !== order.join("\n")) local.set("library:tabs", full);
    return [...list].sort((a, b) => full.indexOf(a.path) - full.indexOf(b.path));
  }
  function moveTab(path, to) { // `to`: its new place among the tabs
    const order = orderKept(), from = order.indexOf(path);
    if (from < 0 || to < 0 || to >= order.length || to === from) return;
    order.splice(to, 0, order.splice(from, 1)[0]);
    local.set("library:tabs", order);
    drawTabs();
  }
  const moves = (path) => { const order = orderKept(), k = order.indexOf(path);
    return order.length < 2 || k < 0 ? [] : [{ label: "Move tab left", enabled: k > 0, run: () => moveTab(path, k - 1) }, { label: "Move tab right", enabled: k < order.length - 1, run: () => moveTab(path, k + 1) }]; };
  function drawTabs() {
    const host = document.getElementById("lib-tabs");
    if (!host || !whereNow) return;
    const list = ordered(known.some(isOpen) ? known : [{ path: here, name: whereNow.name, own: true, from: "", tag: (whereNow.shared || {}).tag || "" }, ...known.filter((l) => l.path !== here)]);
    const focused = host.contains(document.activeElement) ? document.activeElement.dataset.path : null;
    const strip = h("div", { className: "lib-tablist", role: "tablist", ariaLabel: "Libraries on this device" }, ...list.map((l) => {
      const on = isOpen(l), state = kept(l), tag = l.tag || "";
      // (The whole of it under the pointer and for a screen reader: "slides — backed up to ada/slides on GitHub · 5 min ago".)
      const said = `${l.name} — ${state.tip || state.words}` + (tag ? ` · ${tag}` : "");
      const b = h("button", { type: "button", role: "tab", className: "lib-tab" + (on ? " on library-switch" : ""), ariaSelected: String(on), tabIndex: on ? 0 : -1,
        title: said + (on ? "\nThis library's menu: its backup, another library beside it, add or remove a library" : "\nOpen this library")
          + (tag ? "\n" + tag.split(", ").map((t) => TAGS[t] || "").filter(Boolean).join("\n") : ""), ariaLabel: said + (on ? ", open" : "") },
        icon(state.mark, "lib-state"), h("span", { className: "library-name" }, l.name),
        tag ? icon(/read only/.test(tag) ? "lock" : "shield", "lib-tag") : null,
        on ? h("span", { className: "library-caret", ariaHidden: "true" }, "▾") : null);
      b.dataset.path = l.path;
      b.draggable = true;
      b.addEventListener("dragstart", (event) => { event.dataTransfer.setData("text/x-library-tab", l.path); event.dataTransfer.effectAllowed = "move"; });
      b.addEventListener("dragover", (event) => { if ([...event.dataTransfer.types].includes("text/x-library-tab")) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } });
      b.addEventListener("drop", (event) => { const moved = event.dataTransfer.getData("text/x-library-tab"); if (!moved) return; event.preventDefault(); moveTab(moved, orderKept().indexOf(l.path)); });
      b.dataset.state = state.attention ? "attention" : state.mark;
      if (on) { b.setAttribute("aria-haspopup", "menu"); b.addEventListener("click", () => menu(b)); }
      else {
        b.addEventListener("click", () => open(l));
        // (A right-click, or a long press with a finger: this library's own short menu.)
        b.addEventListener("contextmenu", (event) => {
          event.preventDefault();
          window.SlideMenu.open(null, [{ heading: state.words + (tag ? ` · ${tag}` : "") }, { label: "Open", run: () => open(l) }, ...moves(l.path), "-",
            { label: "Remove from this device…", tip: "Take it off this device. One that is on GitHub stays there; one that is only here is asked about twice", run: () => remove(l) }],
          { at: { x: event.clientX, y: event.clientY }, gap: 4, label: `The library ${l.name}`, focus: true });
        });
      }
      return b;
    }));
    // (← and → move along the tabs, as in any row of tabs.)
    strip.addEventListener("keydown", (event) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      const all = [...strip.querySelectorAll(".lib-tab")], k = all.indexOf(document.activeElement);
      if (k < 0) return;
      event.preventDefault();
      all[(k + (event.key === "ArrowRight" ? 1 : all.length - 1)) % all.length].focus();
    });
    const plus = h("button", { type: "button", className: "lib-add", title: "Add a library: a new one on this device, or one that is on GitHub", ariaLabel: "Add a library…" }, icon("plus"));
    plus.addEventListener("click", add);
    const scrolled = (host.firstChild || {}).scrollLeft || 0;
    host.replaceChildren(strip, plus);
    strip.scrollLeft = scrolled;
    const now = strip.querySelector(".lib-tab.on");
    if (now && (now.offsetLeft < strip.scrollLeft || now.offsetLeft + now.offsetWidth > strip.scrollLeft + strip.clientWidth)) strip.scrollLeft = Math.max(0, now.offsetLeft - 16);
    if (focused) [...strip.querySelectorAll(".lib-tab")].find((b) => b.dataset.path === focused)?.focus({ preventScroll: true });
  }
  // The page knows which library is open (and what is known of an added one): the tabs are drawn.
  function tabs(where) { whereNow = where; if (where && where.path) here = where.path; drawTabs(); }
  // The page says how the open library's backup stands (null: not known).
  function setBackup(state) { backup = state; drawTabs(); }

  // ---------------------------------------------------------------- Copy to…
  const targets = () => known.filter((l) => !isOpen(l) && !l.readonly);
  // The words of the menu entry: the library by name where there is one to copy to, never "my library".
  const copyLabel = () => (targets().length === 1 ? `Copy to ${targets()[0].name}` : "Copy to…");
  // A ⋯ menu's entry for a slide (its key) or a presentation (its name), or nothing where there is no other library to copy to.
  function copyEntry(kind, name, title) {
    if (!targets().length) return [];
    return [{ label: copyLabel(), hint: `A copy in another of your libraries, which remembers where it came from${kind === "presentation" ? ": the presentation with its slides" : ""}`, run: () => copyTo(kind, name, title) }];
  }
  // The same for several selected slides, as the bar's action ({ label, hint, run }), or null where there is nowhere to copy to.
  function copySlides(slides) {
    if (!targets().length || !slides.length) return null;
    return { label: copyLabel(), hint: "Copies in another of your libraries, which remember where they came from",
      run: () => (slides.length === 1 ? copyTo("slide", slides[0].slide, slides[0].title) : copyTo("slide", slides.map((s) => s.slide), `${slides.length} slides`)) };
  }
  // (`name`: a slide's key, a presentation's name, or several slides' keys, copied one after another to one library.)
  async function copyTo(kind, name, title) {
    if (Array.isArray(name)) return copyMany(name, title);
    try {
      const all = await libraries(), here = all.find((l) => l.open), list = targets();
      if (!list.length) return say("There is no other library of yours to copy to. Add one with the + beside the libraries' tabs.");
      const look = await post("/api/libraries/borrow", { kind, name, from: here.path, look: true });
      const first = list.find((l) => l.previous) || list[0];
      // A slide that holds code runs it in the library it goes to: said in one line, before it is copied.
      const warning = look.code.length ? (kind === "slide" ? "This slide contains code; it will run in the library you copy it to." : `${look.code.length} of its slides contain${look.code.length === 1 ? "s" : ""} code; it will run in the library you copy them to.`) : "";
      let to = first;
      if (list.length > 1) {
        const key = await core.ask({ title: `Copy “${title}” to…`, text: (kind === "presentation" ? `The presentation and its ${look.slides} slide${look.slides === 1 ? "" : "s"} are copied. ` : "") + "The copy remembers where it came from. " + warning,
          choices: [...list.filter((l) => l !== first), first].map((l) => ({ key: l.path, label: l.name, safe: l === first, tip: l.from ? `github.com/${l.from}` : "On this device only" })) });
        if (!key) return;
        to = list.find((l) => l.path === key);
      } else if (warning && !(await core.ask({ title: `Copy “${title}” to ${to.name}?`, text: warning.replace("the library you copy it to", to.name).replace("the library you copy them to", to.name), action: "Copy it" }))) return;
      const answer = await post("/api/libraries/borrow", { kind, name, from: here.path, to: to.path });
      say([`Copied to ${to.name}` + (answer.brought.length ? `, with ${answer.brought.join(", ")}` : "") + ". ",
        button(`Open ${to.name}`, "", () => open(to), "button small")], false, 20000);
    } catch (error) { say("Could not copy it: " + error.message, true); }
  }

  async function copyMany(names, title) {
    try {
      const all = await libraries(), here = all.find((l) => l.open), list = targets();
      if (!list.length) return say("There is no other library of yours to copy to. Add one with the + beside the libraries' tabs.");
      let code = 0;
      for (const name of names) code += (await post("/api/libraries/borrow", { kind: "slide", name, from: here.path, look: true })).code.length;
      const first = list.find((l) => l.previous) || list[0];
      const warning = code ? `${code} of them contain${code === 1 ? "s" : ""} code; it will run in the library you copy them to.` : "";
      let to = first;
      if (list.length > 1) {
        const key = await core.ask({ title: `Copy ${title} to…`, text: "The copies remember where they came from. " + warning,
          choices: [...list.filter((l) => l !== first), first].map((l) => ({ key: l.path, label: l.name, safe: l === first, tip: l.from ? `github.com/${l.from}` : "On this device only" })) });
        if (!key) return;
        to = list.find((l) => l.path === key);
      } else if (warning && !(await core.ask({ title: `Copy ${title} to ${to.name}?`, text: warning.replace("the library you copy them to", to.name), action: "Copy them" }))) return;
      for (const name of names) await post("/api/libraries/borrow", { kind: "slide", name, from: here.path, to: to.path });
      say([`Copied ${title} to ${to.name}. `, button(`Open ${to.name}`, "", () => open(to), "button small")], false, 20000);
    } catch (error) { say("Could not copy them: " + error.message, true); }
  }

  // ---------------------------------------------------------------- borrowed slides on the Slides tab
  const stateOf = (slide) => borrowed && borrowed.slides.find((s) => s.slide === slide);
  const WORDS = { same: "up to date", update: "update available", gone: "original gone", away: "" };
  const words = (s) => [s.state === "update" ? "" : WORDS[s.state], s.changed ? "changed here" : ""].filter(Boolean).join(", ");
  const compare = async (slide) => {
    await core.load("/core/borrowed.js");
    window.SlideBorrowed.compare(slide, { toast: (text, bad) => say(text, bad), done: () => page().reload() });
  };
  // Beside a slide's title: where it came from, how it stands, and "Update available" (a button to the comparison).
  function badge(slide) {
    const s = stateOf(slide);
    if (!s) return null;
    const from = h("button", { type: "button", className: "borrowed-from", title: `Copied from ${s.origin.library}` + (s.origin.at ? ` on ${new Date(s.origin.at).toLocaleDateString()}` : "") + ". Click to compare it with the original, update it or stop following it" },
      `from ${s.origin.library}` + (words(s) ? ` · ${words(s)}` : ""));
    const update = s.state === "update" ? h("button", { type: "button", className: "badge borrowed-update", title: "The original has changed since you copied it: compare the two, then update or keep yours" }, "Update available") : null;
    for (const b of [from, update]) if (b) b.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); compare(slide); });
    return h("span", { className: "borrowed" }, from, update);
  }
  // A ⋯ menu's entry for a borrowed slide.
  const compareEntry = (slide) => (stateOf(slide) ? [{ label: "Compare with the original…", hint: "This slide was copied from another library: see both, update it or stop following", run: () => compare(slide) }] : []);
  // On a presentation's card: how many of its slides have an update, and where it came from.
  function talkBadge(name) {
    if (!borrowed) return null;
    const n = borrowed.presentations[name], origin = borrowed.origins[name];
    if (!n && !origin) return null;
    const b = n ? h("button", { type: "button", className: "badge borrowed-update", title: `${n} of its slides ${n === 1 ? "has" : "have"} changed where ${n === 1 ? "it was" : "they were"} copied from: see them on the Slides tab` }, "Update available") : null;
    if (b) b.addEventListener("click", (event) => { event.preventDefault(); event.stopPropagation(); page().showSlides({ from: "update" }); });
    return h("span", { className: "borrowed" }, origin ? h("span", { className: "borrowed-from", title: `Copied from ${origin.library}` }, `from ${origin.library}`) : null, b);
  }
  // Check now, beside the Slides tab's "From another library" filter while it is on: the added libraries fetched, the
  // copies compared again. Nothing where no library was added from GitHub.
  function checker() {
    if (!known.some((l) => !l.own)) return null;
    const check = button("Check now", "Fetch the libraries you added from GitHub and look for changed originals", async () => {
      check.disabled = true;
      try { const done = await post("/api/libraries/fetch", {}); const bad = done.fetched.find((f) => !f.ok); if (bad) say("Could not fetch: " + bad.error, true); await load(); } catch (error) { say(error.message, true); }
    }, "link-button");
    return check;
  }

  // What the page needs from the server, read with its lists (library.js, load): the libraries, the borrowed slides.
  // The added libraries are fetched quietly while the page is open (the server throttles it): asked again when done.
  let timer = 0;
  async function load() {
    try {
      await libraries();
      drawTabs();
      const answer = await get("/api/borrowed");
      const was = JSON.stringify(borrowed);
      borrowed = answer;
      if (JSON.stringify(borrowed) !== was) page().redraw();
      clearTimeout(timer);
      if (answer.busy) timer = setTimeout(load, 4000);
    } catch (error) { borrowed = borrowed || null; }
  }

  window.SlideShared = { welcome, welcoming, card: () => welcomed, add, addAccount, useAccount, fromGitHub, newSynced, at, tabs, backup: setBackup, copyEntry, copySlides, compareEntry, stateOf, checker, badge, talkBadge, load, readonly: () => !!(known.find(isOpen) || {}).readonly };
})();
