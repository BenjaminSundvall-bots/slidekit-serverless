// routes/history.py carried over: the version history and syncing: a slide's versions, the History panel's commit
// list and actions (app/server/sync.js), Automatic or Manual history and its entries (app/server/history.js, which
// Python's files called `versions`).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py;
  S.routes = S.routes || {};
  const routes = S.routes.history = S.routes.history || {};

  /** The library's history mode, and in Manual what is waiting to be saved as a version. */
  routes.history_mode = async (asked) => {
    const left = await S.history.mode() === "manual" ? await S.history.uncommitted() : [];
    return { ...(await S.history.state(asked.entry)), waiting: left.map((p) => py.path.relpath(p, S.deck.HOME)) };
  };

  /** (here only; Benjamin, 2026-12-27) Who made each version: the commit's own author, as git has it, and nothing
   *  kept beside it. Said only for a library that syncs with a repository: one kept on this device alone has one
   *  person, and its versions say no name. Python's answers have no "author"; a page shows it where it is there. */
  const authored = async (list) => {
    const [remote] = await S.sync.upstream(), top = remote && list.length ? await S.sync.top() : null;
    if (!top) return list;
    for (const one of list) {  // (each id is one git log just gave: the commit is there)
      const name = (await S.git.read_commit(top, one.id)).author.name;
      if (name) one.author = name;
    }
    return list;
  };

  /** The History panel's commit list: all, manual only, one slide's, one presentation's. */
  routes.sync_log = async (asked) => {
    const n = /^[0-9]+$/.test(asked.n || "") ? parseInt(asked.n, 10) : 200;  // (the clock's dropdown asks for a few)
    return { commits: await authored(await S.sync.log("what" in asked ? asked.what : "all", asked.value || "", Math.max(1, Math.min(n, 500)))) };
  };

  /** The editor's History panel: a slide file's versions from git. */
  routes.slide_history = async (asked) => {
    const history = await S.deck.slide_history(asked.file || "");
    return { git: history.git, reason: "reason" in history ? history.reason : "", uncommitted: "uncommitted" in history ? history.uncommitted : false,
      versions: await authored(history.versions.map((v) => ({ id: v.id, date: v.date, subject: v.subject }))) };
  };

  // The History panel: branch, upstream, ahead/behind, last fetch, uncommitted, a merge in progress, syncing.
  // (here: asking is also when the watcher takes its turn, there being no thread: sync.kick.)
  routes.get_sync_status = async (_a) => { S.sync.kick(); return S.sync.status(); };

  // The editor's save status: is there an upstream, how many versions wait, the last push, what is wrong (local git only).
  routes.get_sync_brief = async (_a) => { S.sync.kick(); return S.sync.brief(); };

  // (here only) The accounts connected on this device (app/server/github.js; 2026-12-30): GitHub by a sign-in or a
  // pasted key, several at once. No answer holds a token. What a page may know of one is github.describe():
  // {id, service, host, label, kind ("app" | "key"), login, name, ending (a key's last four), saved, signed_out, can}.
  const signin_of = (app) => (app ? { service: app.service, label: app.label, app: app.app, client_id: app.client_id, authorize: app.authorize, install: app.install, manage: app.manage } : null);
  // GET /api/accounts → {accounts: [describe()…], signin: where "Continue with GitHub" goes (when this copy of the
  // tool may offer it: github.app), services: the services an account can be on}.
  routes.get_accounts = async (_a) => {
    const app = await S.github.app();
    return { accounts: (await S.github.accounts()).map(S.github.describe), ...(app ? { signin: signin_of(app) } : {}),
      services: Object.entries(S.github.SERVICES).map(([service, s]) => ({ service, label: s.label, host: s.host })) };
  };
  // POST /api/accounts/remove {id}: the account leaves this device (nothing changes on GitHub); libraries that synced
  // through it keep their address and say they need connecting again. /use {account, path}: the library (the open
  // one without a path) syncs through that account from now on.
  routes.post_accounts = async (h, { path }) => {
    let told = null;
    try { told = py.json_loads(await h.read_body(4096)); } catch (e) { if (!(e instanceof S.ValueError)) throw e; }
    if (!py.is_dict(told)) return h.send_json({ error: "bad request" }, 400);
    if (path === "/api/accounts/remove") {
      const gone = await S.github.remove(String(told.id || ""));
      S.sync.wake();
      return h.send_json({ removed: gone, accounts: (await S.github.accounts()).map(S.github.describe) });
    }
    if (path === "/api/accounts/use") {
      const account = await S.github.account(String(told.account || "")), folder = typeof told.path === "string" && told.path ? S.libraries.folder_named(told.path) : S.deck.HOME;
      if (!account) return h.send_json({ error: "That account is not on this device any more." }, 400);
      if (!(await S.git.repo(folder)) || !(await S.libraries.repository(folder).catch(() => ""))) return h.send_json({ error: "That library is not backed up yet." }, 400);
      await S.github.record(folder, account.id);
      await S.github.identify(folder, account.id).catch(() => false);
      if (py.path.normpath(folder) === py.path.normpath(S.deck.HOME)) { S.sync.STATE.error = ""; S.sync.wake(); }
      return h.send_json({ account: S.github.describe(account) });
    }
    return h.send_json({ error: "no such action" }, 404);
  };

  // GET /api/github/token: one account as the pages from before accounts read it (the open library's, else the first;
  // ?account=<id> names one): describe() and `busy`, what a fetch or push under way is doing, for a page to show
  // while it waits; `accounts`: how many there are; `signin` as GET /api/accounts. Never a token.
  // With ?repo=owner/repository (a link from another device, core/other-device.js): also `library`, the folder of the
  // library known here that syncs with that repository, or "".
  routes.get_github_token = async (asked) => {
    const app = await S.github.app(), list = await S.github.accounts();
    const one = asked && asked.account ? await S.github.account(asked.account) : await S.github.current();
    const d = S.github.describe(one);
    const said = { ...d, signed_out: !!one && d.signed_out, busy: S.github.progress.text, accounts: list.length, ...(app ? { signin: signin_of(app) } : {}) };
    const want = asked && asked.repo ? S.github.address(asked.repo) : null;
    if (!want) return said;
    let library = "";
    for (const known of await S.libraries.known()) {
      if (known.builtin || !known.there || library) continue;
      const got = await S.git.exec(known.path, "remote", "get-url", "origin").catch(() => null);
      if (got && got.status === 0 && (S.github.address(got.stdout.trim()) || "").toLowerCase() === want.toLowerCase()) library = known.path;
    }
    return { ...said, library };
  };

  // (here only; Back up to GitHub, 2026-12-27; by account 2026-12-30) What the accounts reach.
  //   no parameter:          {accounts: [{account: describe(), repos, more, …}…]}: one group per account, in their order;
  //   ?account=<id>:         one such group alone: {account, repos: [{name, short, private, empty, push, created}], more};
  //   ?repo=owner/name:      that one repository, as ?account (else the account found for it): {account, repo: {name,
  //                          private, push, empty}}; with &library=1 only {library: whether it holds a library}.
  // In a group, when GitHub says no (401: a wrong key, a sign-in that ended) or cannot be reached (0):
  // {repos: null, problem, refused, fatal, signed_out}; {repos: null, refused} when only the list is refused.
  // Never an answer of 400 or more: each of these is something the page says in words.
  routes.get_github_repos = async (asked) => {
    const G = S.github, fresh = async (a) => G.describe((await G.account(a.id)) || a);
    const failed = async (a, e) => { const d = a ? await fresh(a) : G.describe(null); return { account: d, repos: null, problem: e.message, refused: e.status || 0, fatal: true, signed_out: !!a && d.signed_out }; };
    const group = async (a) => {
      try {
        const listed = await G.repos(a.id);
        await G.whoami(a.id).catch(() => null);
        return { account: await fresh(a), ...listed };
      } catch (e) { if (!(e instanceof G.Refused)) throw e; return failed(a, e); }
    };
    const named = asked && asked.account ? await G.account(asked.account) : null;
    if (asked && asked.account && !named) return failed(null, new G.Refused("That account is not on this device any more.", 401));
    if (asked && asked.repo) {
      let a = named;
      try {
        if (!a) a = await G.account((await G.acting(asked.repo, "")).id);
        if (asked.library) return { library: await G.holds_library(asked.repo, a.id) };
        return { account: await fresh(a), repo: await G.look(asked.repo, a.id) };
      } catch (e) { if (!(e instanceof G.Refused)) throw e; return failed(a, e); }
    }
    if (named) return group(named);
    return { accounts: await Promise.all((await G.accounts()).map(group)) };
  };

  routes.post_github_token_reveal = async (h, _c) => {
    // A key itself ({"reveal": true, "account": id} → {"token": "…"}; without an account: the open library's when it
    // is a key, else the first key), for "Use on another device" (core/other-device.js) to show as a code, a link and
    // text: the one answer that holds it, only to a request that asks in these words, never to a GET, and written nowhere.
    let told = null;
    try { told = py.json_loads(await h.read_body(4096)); } catch (e) { if (!(e instanceof S.ValueError)) throw e; }
    if (!py.is_dict(told) || told.reveal !== true) return h.send_json({ error: "bad request" }, 400);
    const list = await S.github.accounts(), now = await S.github.current();
    const one = told.account ? list.find((a) => a.id === told.account) : (now && now.kind !== "app" && now.token ? now : list.find((a) => a.kind !== "app" && a.token)) || now;
    if (one && one.kind === "app") return h.send_json({ error: "A sign-in cannot be taken to another device: sign in with GitHub there." }, 404);
    return one && one.token ? h.send_json({ token: one.token }) : h.send_json({ error: "No GitHub key is saved on this device." }, 404);
  };

  routes.post_github_token = async (h, _c) => {
    // A pasted key becomes an account of this device ({"token": "…"} → describe(), `id`, `already`: this very key
    // was here), or an account is taken off it ({"token": ""}: the one named by "account", else the open library's,
    // else the first). Answered before the gates of a write: an account is no part of a library, and is wanted
    // before there is one to open.
    let told;
    try {
      told = py.json_loads(await h.read_body(4096));
      if (!py.is_dict(told) || typeof told.token !== "string") throw new S.ValueError("expected a token");
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return h.send_json({ error: "bad request" }, 400);
    }
    const legacy = async (a) => { const d = S.github.describe(a); return { ...d, signed_out: !!a && d.signed_out, busy: S.github.progress.text }; };
    if (!told.token.trim()) {
      const one = told.account ? await S.github.account(String(told.account)) : await S.github.current();
      if (one) await S.github.remove(one.id);
      return h.send_json(await legacy(await S.github.current()));
    }
    try {
      // ({"check": true}, Back up to GitHub: a key GitHub does not accept (401), or cannot be asked about, is not
      // kept, and the answer says so in words: {saved: false, problem, refused}.)
      const made = await S.github.add_key(told.token, told.check === true), account = await S.github.account(made.id);
      // ({"use": true}, the History panel's key field: the open library syncs through this key from now on.)
      if (told.use === true && await S.git.repo(S.deck.HOME) && await S.libraries.repository(S.deck.HOME).catch(() => "")) { await S.github.record(S.deck.HOME, made.id); S.sync.STATE.error = ""; }
      // (The libraries' histories are written in their account's name from now on, unless one names someone
      // already: github.identify.)
      for (const known of await S.libraries.known()) if (!known.builtin && known.there) await S.github.identify(known.path).catch(() => false);
      return h.send_json({ ...(await legacy(account)), already: made.already, user: account.name || "" });
    } catch (e) {
      if (!(e instanceof S.github.Refused)) throw e;
      if (told.check === true && (e.status === 401 || e.status === 0)) return h.send_json({ ...(await legacy(await S.github.current())), id: "", saved: false, problem: e.message, refused: e.status });
      return h.send_json({ error: e.message }, 400);
    }
  };

  // (here only; Sign in with GitHub, 2026-12-27) GitHub came back to the page with a code ({"code": "…"}): the
  // backend exchanges it (github.signin_app), asks whose it is and keeps it as that person's account. The answer is
  // describe() with `id`, `already` (that person was signed in here: nothing was added) and `user`; a code GitHub
  // does not take, or no network: {problem, refused}, never 400 or more, never a token.
  routes.post_github_signin = async (h, _c) => {
    let told = null;
    try { told = py.json_loads(await h.read_body(4096)); } catch (e) { if (!(e instanceof S.ValueError)) throw e; }
    if (!py.is_dict(told) || typeof told.code !== "string" || !told.code) return h.send_json({ error: "bad request" }, 400);
    try {
      const made = await S.github.signin_app(told.code), account = await S.github.account(made.id);
      for (const known of await S.libraries.known()) if (!known.builtin && known.there) await S.github.identify(known.path).catch(() => false);
      S.sync.STATE.error = "";
      return h.send_json({ ...S.github.describe(account), already: made.already, user: account.name || account.login });
    } catch (e) {
      if (!(e instanceof S.github.Refused)) throw e;
      return h.send_json({ id: "", saved: false, problem: e.message, refused: e.status || 0 });
    }
  };

  routes.get_version = async (a) => ({ text: await S.deck.slide_version(a.file || "", a.id || "") });

  routes.post_beat = async (h, { path }) => {
    // The editor's entry of the version history (app/server/history.js): "still here" every few
    // seconds, and "done" when the slide is left, Ctrl+S is pressed or the page closes
    // (sent with keepalive or sendBeacon, so it may come as text/plain).
    let entry;
    try {
      const body = await h.read_body(4096);
      const told = py.json_loads(body.length ? body : "{}");
      if (!py.is_dict(told)) throw new S.ValueError("expected an object");  // (Python: AttributeError, caught too)
      entry = told.entry ? String(told.entry) : "";
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return h.send_json({ error: "bad request" }, 400);
    }
    if (path === "/api/beat") {
      const open = S.history.beat(entry);
      // (no thread here: Python's watcher swept every two seconds. A heartbeat is the moment something runs, so the
      // round is done now, after this entry's own beat: entries whose pages went silent close.)
      await S.history.sweep();
      S.sync.kick();  // (and the sync watcher's turn, which was a thread's too)
      return h.send_json({ open, ...(await S.history.state(entry)) });
    }
    const said = await S.history.close(entry, "closed by the page");
    return h.send_json({ history: said, ...(await S.history.state()) });
  };

  routes.post_sync = async (h, { path, request, given, text }) => {
    // The History panel's actions (app/server/sync.js). Pushing goes only to the upstream the user set.
    const interval = request.interval;
    const acts = {
      upstream: () => S.sync.set_upstream(text("url"), text("account")), test: () => S.sync.test(text("url") || null),
      push: () => S.sync.push(), pull: () => S.sync.pull(), now: () => S.sync.now(), continue: () => S.sync.go_on(),
      resolve: () => S.sync.resolve(given("choices", "dict", {})),
      settings: () => S.sync.set_settings(given("auto", "bool", null), typeof interval === "number" ? interval : null),
      restore: () => S.sync.restore(text("commit"), text("kind"), text("id")),
    };
    const name = path.slice("/api/sync/".length);
    const act = Object.hasOwn(acts, name) ? acts[name] : null;
    // (here: one piece of syncing at a time, the watcher's turn included: sync.alone.)
    return act ? h.send_json(await S.sync.alone(act)) : h.send_json({ error: "no such action" }, 404);
  };

  routes.post_history_mode = async (h, { text }) =>
    // Preferences → History: Automatic or Manual, the library's own (library.json).
    h.send_json(await S.history.set_mode(text("mode")));

  routes.post_save_version = async (h, { text }) =>
    // Manual history's "Save version…" (and Ctrl+S there): the changed files, one commit, the user's words.
    h.send_json(await S.history.save_version(text("text")));
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. (post_beat also does one round of history.sweep(), which Python's thread did, and it,
// get_sync_status and get_sync_brief let the sync watcher take its turn. Added here: get_github_token, get_github_repos, post_github_token, post_github_token_reveal, post_github_signin, get_accounts, post_accounts.)
