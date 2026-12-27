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

  // (here only) The GitHub token of this device (app/server/github.js): whether one is saved and its last four
  // characters, never the token; and what a fetch or push under way is doing, for the panel to show while it waits.
  // With ?repo=owner/repository (a link from another device, core/other-device.js): also `library`, the folder of the
  // library known here that syncs with that repository, or "".
  routes.get_github_token = async (asked) => {
    // (`signin`: where "Sign in with GitHub" goes, when this copy of the tool may offer it: github.app.)
    const app = await S.github.app();
    const said = { ...(await S.github.describe()), ...(app ? { signin: { app: app.app, client_id: app.client_id, authorize: app.authorize, install: app.install, manage: app.manage } } : {}) };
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

  // (here only; Back up to GitHub, 2026-12-27) What the saved key reaches: whose it is and the repositories it may
  // write to (github.repos), for the page to offer by name. {saved: false} without a key; {error, refused} when
  // GitHub says no (401: a wrong key) or cannot be reached (0); {repos: null, refused, error} when only the list is
  // refused. With ?repo=owner/repository: that one repository instead ({repo: {name, private, push, empty}}).
  // Never an answer of 400 or more: each of these is something the page says in words.
  routes.get_github_repos = async (asked) => {
    const said = await S.github.describe(), who = { saved: true, ending: said.ending, kind: said.kind };
    if (!said.saved) return { saved: false, repos: null, signed_out: said.signed_out };
    try {
      if (asked && asked.repo) return { ...who, repo: await S.github.look(asked.repo) };
      const listed = await S.github.repos(), user = await S.github.whoami().catch(() => null);
      return { ...who, user: user ? user.name : "", login: user ? user.login : "", ...listed };
    } catch (e) {
      if (!(e instanceof S.github.Refused)) throw e;
      // (a sign-in that ended while this was asked: said as signed out, which is what the device now is)
      return { ...who, repos: null, problem: e.message, refused: e.status || 0, fatal: true, signed_out: (await S.github.describe()).signed_out };
    }
  };

  routes.post_github_token_reveal = async (h, _c) => {
    // The token itself ({"reveal": true} → {"token": "…"}), for "Use on another device" (core/other-device.js) to
    // show as a code, a link and text: the one answer that holds it, only to a request that asks in these words,
    // never to a GET, and written nowhere.
    let told = null;
    try { told = py.json_loads(await h.read_body(4096)); } catch (e) { if (!(e instanceof S.ValueError)) throw e; }
    if (!py.is_dict(told) || told.reveal !== true) return h.send_json({ error: "bad request" }, 400);
    if ((await S.github.describe()).kind === "app") return h.send_json({ error: "A sign-in cannot be taken to another device: sign in with GitHub there." }, 404);
    const token = await S.github.token();
    return token ? h.send_json({ token }) : h.send_json({ error: "No GitHub key is saved on this device." }, 404);
  };

  routes.post_github_token = async (h, _c) => {
    // Saves the token on this device ({"token": "…"}), or removes it ({"token": ""}). Answered before the gates of
    // a write: the token is no part of a library, and is wanted before there is one to open.
    let told;
    try {
      told = py.json_loads(await h.read_body(4096));
      if (!py.is_dict(told) || typeof told.token !== "string") throw new S.ValueError("expected a token");
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return h.send_json({ error: "bad request" }, 400);
    }
    // ({"keep": true}: a token that differs from the one saved is not put in its place; the answer then says
    // "other": true, for the page to ask first. A link from another device, core/other-device.js.)
    const now_saved = await S.github.token(), before = await S.places.read_json(S.github.token_file(), {}, true);
    const now = told.keep === true ? now_saved : "";
    if (now && told.token.trim() && now !== told.token.trim()) return h.send_json({ ...(await S.github.describe()), other: true });
    try {
      const said = await S.github.set_token(told.token);
      // ({"check": true}, Back up to GitHub: GitHub is asked at once whether it takes the key. One it does not accept
      // (401) is not kept: the key that was saved before stays, and the answer says so in words.)
      if (told.check === true && said.saved) {
        try { await S.github.call(null, "GET", "/user"); }
        catch (e) {
          if (!(e instanceof S.github.Refused)) throw e;
          if (e.status === 401) { if (before.token || before.signed_out) await S.fs.write(S.github.token_file(), py.json_dumps(before, { indent: 2 }) + "\n"); else await S.github.remove_token(); }
          if (e.status === 401 || e.status === 0) return h.send_json({ ...(await S.github.describe()), saved: false, problem: e.message, refused: e.status });
        }
      }
      // (Whose token it is, asked of GitHub once: the libraries' histories are written in that name from now on,
      // unless one names someone already: github.identify.)
      if (said.saved) {
        const user = await S.github.whoami().catch(() => null);
        if (user) { said.user = user.name; for (const known of await S.libraries.known()) if (!known.builtin && known.there) await S.github.identify(known.path).catch(() => false); }
      }
      return h.send_json({ ...said, ...(now ? { same: true } : {}) });
    }
    catch (e) { if (!(e instanceof S.github.Refused)) throw e; return h.send_json({ error: e.message }, 400); }
  };

  // (here only; Sign in with GitHub, 2026-12-27) GitHub came back to the page with a code ({"code": "…"}): the
  // backend exchanges it (github.signin_app), keeps the access on this device and asks whose it is. The answer is
  // describe() and `user`; a code GitHub does not take, or no network: {problem, refused}, never 400 or more, never a token.
  routes.post_github_signin = async (h, _c) => {
    let told = null;
    try { told = py.json_loads(await h.read_body(4096)); } catch (e) { if (!(e instanceof S.ValueError)) throw e; }
    if (!py.is_dict(told) || typeof told.code !== "string" || !told.code) return h.send_json({ error: "bad request" }, 400);
    try {
      const said = await S.github.signin_app(told.code), user = await S.github.whoami().catch(() => null);
      if (user) { said.user = user.name; said.login = user.login; said.name = user.name; for (const known of await S.libraries.known()) if (!known.builtin && known.there) await S.github.identify(known.path).catch(() => false); }
      S.sync.STATE.error = "";
      return h.send_json(said);
    } catch (e) {
      if (!(e instanceof S.github.Refused)) throw e;
      return h.send_json({ ...(await S.github.describe()), problem: e.message, refused: e.status || 0 });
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
      upstream: () => S.sync.set_upstream(text("url")), test: () => S.sync.test(text("url") || null),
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
// get_sync_status and get_sync_brief let the sync watcher take its turn. Added here: get_github_token, get_github_repos, post_github_token, post_github_token_reveal, post_github_signin.)
