// GitHub, as the other copy a library is synced with: what `git fetch`, `git push` and `git ls-remote` did over the
// network, done through GitHub's web API (https://api.github.com), which a page of a browser may ask from any
// site. GitHub's git addresses themselves (https://github.com/owner/repo.git) may not be asked from a page, so
// there is no git protocol here. Python had nothing like this file: its git did the talking.
//
// The library's repository stays a real one (app/server/git.js). Everything brought here is written into its
// object store as the git object it is, under the id GitHub names it by, and nothing is stored under an id it does
// not hash to: a commit is put together again from what the API tells of it (tree, parents, who and when, the
// message; for a signed one its signed text and signature) and its SHA-1 is checked; a tree from its listing; a
// file from its bytes. What is sent is made there through the API (files, trees, commits) and every id GitHub
// answers is compared with the one here before the branch is moved, so both copies hold the same history.
//
// What the API does not tell, and how it is found:
//   - a commit's time zone (the API gives the time in UTC): the zones are tried until the commit's id comes out
//     (those of the commits before it first, then every quarter of an hour from -12:00 to +14:00);
//   - whether its message ends with a line break (the API leaves it out): both are tried.
// A commit that still does not come out (an unusual header, a message that is not UTF-8) stops the fetch with
// words; one here that GitHub could not make the same (a signed one, such a header) stops the push before anything
// is moved.
//
// Everything is done as an account (2026-12-30): /config/accounts.json holds the accounts connected on this device
// (a pasted key: a fine-grained personal access token with Contents: Read and write on the repository; or a sign-in
// through the tool's GitHub App), outside every library, so that none is ever committed or synced. Each library
// records which account it syncs through, and every function here that asks GitHub takes that account. No answer to
// a page holds a token (describe() gives a key's last four characters), and none is put in an error or a log. It is
// sent to api.github.com only (S.env.GITHUB_API names another server for the checks; sw.js takes one on localhost
// only).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const github = S.github = S.github || {};

  /** GitHub said no, or could not be reached: the message is for the person. `status`: the HTTP status, 0 without one. */
  class Refused extends S.PyError {
    constructor(message, status = 0) { super(message); this.status = status; }
  }
  github.Refused = Refused;

  github.api = () => String((S.env || {}).GITHUB_API || "https://api.github.com").replace(/\/+$/, "");
  github.NOT_GITHUB = "Only GitHub repositories can be synced for now: give an address like https://github.com/owner/repository.";
  // (2026-12-27: the token is called a key in everything a person reads; "Back up to GitHub" is core/backup.js.)
  github.NO_TOKEN = "This device has no access to GitHub yet: Back up to GitHub… sets it up.";
  // The file an empty repository is started with (GitHub's git addresses of the API refuse an empty repository).
  github.SEED = ".slide-deck-first-sync";

  // What is being done, for a page that asks while it waits (describe().busy).
  github.progress = { text: "" };
  const tell = (text) => { github.progress.text = text; };

  // ---------------------------------------------------------------- the address
  /** {owner, repo} of a GitHub address (https://github.com/owner/repo, with or without .git; git@github.com:owner/repo;
   *  owner/repo), or null. */
  github.parse = (url) => {
    const text = String(url || "").trim();
    const m = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?$/i.exec(text)
      || /^(?:ssh:\/\/)?git@github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i.exec(text)
      || /^([A-Za-z0-9][A-Za-z0-9-]*)\/([A-Za-z0-9._-]+?)(?:\.git)?$/.exec(text);
    return m && m[2] !== "." && m[2] !== ".." ? { owner: m[1], repo: m[2] } : null;
  };
  /** The address as it is kept in .git/config (one real git can use too), or null when it is not GitHub's. */
  github.address = (url) => { const at = github.parse(url); return at ? `https://github.com/${at.owner}/${at.repo}` : null; };
  /** {owner, repo, as: the id of the account to ask as} of an address; a Refused when it is not GitHub's. */
  const need = (url, who = "") => { const at = github.parse(url); if (!at) throw new Refused(github.NOT_GITHUB); return { ...at, as: py.is_dict(who) ? String(who.id || "") : String(who || "") }; };
  const named = (at) => `${at.owner}/${at.repo}`;

  // ---------------------------------------------------------------- the services
  // (2026-12-30) What an account is on: one row per service the tool can sync with through its web API. Everything a
  // person reads names the service from here (label), so that another service is another row and its own connector,
  // not other words everywhere. Only GitHub is here now.
  github.SERVICES = { github: { label: "GitHub", host: "github.com", web: "https://github.com/" } };
  github.service = (name) => github.SERVICES[name] || github.SERVICES.github;

  // ---------------------------------------------------------------- the accounts
  // /config/accounts.json: {"accounts": [...]}, on this device, outside every library (2026-12-30). An account is
  //   {id, service: "github", host: "github.com", kind, login, name, uid, added_at, …what it acts with}
  //   kind "key": {token}: a fine-grained personal access token the person pasted ("key" in every word shown);
  //   kind "app": {token, expires, refresh, refresh_expires}: "Continue with GitHub" through the GitHub App of
  //               app/core/github-app.json. Its access token lasts some hours and is renewed here with the refresh
  //               token (renew below), which is used once and replaced each time.
  // An app account without a token is signed out (its sign-in could not be renewed): the device says so until
  // someone signs in as the same person again. Several accounts may be on one service (two GitHub logins); a sign-in
  // or a key adds one, or renews the one of the same service, host, login and kind, and never takes another's place.
  // Before 2026-12-30 there was one access, in /config/github.json ({token, user} or {kind: "app", …} or
  // {signed_out, user}): it becomes the first account the first time the list is read, and the old file goes.
  github.accounts_file = () => py.path.join(S.places.config_dir(), "accounts.json");
  github.token_file = () => py.path.join(S.places.config_dir(), "github.json");  // (the file of before, for the move)
  const FIRST = "a0000000first";  // (the id of the account that was the one access: the same whoever moves it)
  const new_id = () => "a" + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const SIGNED_OUT = github.SIGNED_OUT = "Signed out of GitHub: sign in again.";
  github.GONE = "The account this library was backed up through is no longer on this device: connect it again (the library's tab, Connect again…).";
  const whose = (user) => (py.is_dict(user) && user.login ? { login: String(user.login), name: String(user.name || user.login), uid: user.id === undefined ? "" : user.id } : {});
  const save = async (list) => fs.write(github.accounts_file(), py.json_dumps({ accounts: list }, { indent: 2 }) + "\n");
  let moving = null;
  const load = async () => {
    const found = await S.places.read_json(github.accounts_file(), null, true);
    if (py.is_dict(found) && Array.isArray(found.accounts)) return found.accounts.filter((a) => py.is_dict(a) && typeof a.id === "string" && a.id);
    if (!moving) moving = (async () => {
      try {
        const old = await S.places.read_json(github.token_file(), {}, true), list = [];
        const token = py.is_dict(old) && typeof old.token === "string" ? old.token : "";
        if (token || (py.is_dict(old) && old.signed_out === true)) {
          const app = old.kind === "app" || (!token && old.signed_out === true);
          list.push({ id: FIRST, service: "github", host: "github.com", kind: app ? "app" : "key", login: "", name: "", uid: "", ...whose(old.user), added_at: Math.floor(py.time()),
            ...(token ? { token } : {}), ...(app && token ? { expires: old.expires, refresh: old.refresh || "", refresh_expires: old.refresh_expires || 0 } : {}) });
        }
        if (list.length || await fs.isfile(github.token_file())) { await save(list); if (await fs.isfile(github.token_file())) await fs.remove(github.token_file()); }
        return list;
      } finally { moving = null; }
    })();
    return moving;
  };
  /** One change to the list at a time: work(list) changes it in place, and it is written. → what work answered */
  let chain = Promise.resolve();
  const change = (work) => {
    const run = chain.then(async () => { const list = await load(), out = await work(list); await save(list); return out; });
    chain = run.catch(() => null);
    return run;
  };
  const id_of = (who) => (py.is_dict(who) ? String(who.id || "") : String(who || ""));
  /** The accounts as they are kept (with what they act with: for this file and the routes' own use, never an answer). */
  github.accounts = load;
  github.account = async (who) => { const id = id_of(who); return id ? (await load()).find((a) => a.id === id) || null : null; };
  /** What a page may know of an account: never a token. `saved`: it can act; `signed_out`: a sign-in that ended;
   *  `ending`: a key's last four characters; `can`: what may be done with it. */
  github.describe = (a) => {
    if (!a) return { id: "", saved: false, ending: "", kind: "", login: "", name: "", signed_out: false };
    const live = typeof a.token === "string" && !!a.token, service = github.service(a.service);
    return { id: a.id, service: a.service || "github", host: a.host || service.host, label: service.label, kind: a.kind === "app" ? "app" : "key", login: String(a.login || ""), name: String(a.name || a.login || ""),
      ending: live && a.kind !== "app" ? a.token.slice(-4) : "", saved: live, signed_out: !live,
      can: { manage: a.kind === "app", choose: a.kind === "app", another_device: live && a.kind !== "app" } };
  };
  /** The account a page that names none means: the open library's (when it has one that is still here), else the first. */
  github.current = async () => {
    const list = await load();
    let id = "";
    try { if (S.deck && S.deck.HOME && S.git && await S.git.repo(S.deck.HOME)) id = await github.recorded(S.deck.HOME); } catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; }
    return list.find((a) => a.id === id) || list[0] || null;
  };
  /** An account's token, or "". (For this file only: no route answers with it, but the one that shows a key for
   *  another device.) A sign-in's token that ends within five minutes is renewed first. */
  github.token = async (who) => {
    let a = await github.account(who);
    if (a && a.kind === "app" && a.token && typeof a.expires === "number" && a.expires - py.time() < 300) {
      // (It ended: "" from now on, and the caller says so. No network: the old one is tried, and that says offline.)
      try { await renew(a.id, a.token); } catch (e) { if (!(e instanceof Refused)) throw e; }
      a = await github.account(a.id);
    }
    return a && typeof a.token === "string" ? a.token : "";
  };
  /** Whose a token is, as GitHub says (GET /user) → {login, name, uid}; a Refused when it does not tell. */
  const asked_who = async (token, kind) => {
    const told = await call({ token, kind }, "GET", "/user");
    if (!py.is_dict(told) || typeof told.login !== "string" || !told.login) throw new Refused("GitHub did not say whose account that is: try again in a moment.", 502);
    return { login: told.login, name: typeof told.name === "string" && told.name.trim() ? told.name.trim() : told.login, uid: told.id === undefined ? "" : told.id };
  };
  const same = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();
  /** A pasted key becomes an account (or is the one that holds this very key already). `check`: one GitHub does not
   *  accept (401), or cannot be asked about (no network), is not kept: a Refused. Another key of the same login is
   *  another account: a fine-grained key covers its own repositories. → {id, already} */
  github.add_key = async (text, check = false) => {
    const token = String(text || "").trim();
    if (!/^[\x21-\x7e]{20,400}$/.test(token)) throw new Refused("That does not look like a GitHub key (one begins with github_pat_ and has no spaces).", 422);
    let user = null;
    try { user = await asked_who(token, "key"); } catch (e) { if (!(e instanceof Refused)) throw e; if (check && (e.status === 401 || e.status === 0)) throw e; }
    return change((list) => {
      let a = list.find((x) => x.kind !== "app" && x.token === token);
      const already = !!a;
      if (!a) { a = { id: new_id(), service: "github", host: "github.com", kind: "key", login: "", name: "", uid: "", added_at: Math.floor(py.time()) }; list.push(a); }
      Object.assign(a, { token }, user || {});
      return { id: a.id, already };
    });
  };

  // ---------------------------------------------------------------- Continue with GitHub (a GitHub App)
  /** The sign-in this tool may offer, or null: app/core/github-app.json ({app, client_id, exchange, callback}) names
   *  a GitHub App and the address that finishes its sign-in (worker/slidekit-login.js: a page cannot, GitHub wants
   *  the app's secret there), and the tool is served at the app's callback address (S.env.TOOL_ADDRESS, from sw.js):
   *  anywhere else GitHub would refuse to come back, so nothing is offered and the key is the way. For the checks,
   *  on this computer only (S.env.GITHUB_SIGNIN with GITHUB_API): GitHub's pages and the exchange are the stand-in's. */
  github.app = async () => {
    const env = S.env || {};
    let conf = null;
    try { conf = py.json_loads(await fs.read_text(py.path.join(S.deck.ROOT, "app", "core", "github-app.json"))); } catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; }
    if (!py.is_dict(conf) || !conf.app || !conf.client_id || !conf.exchange) return null;
    const app = String(conf.app), client_id = String(conf.client_id), label = github.SERVICES.github.label;
    if (env.GITHUB_API && env.GITHUB_SIGNIN) {
      const at = github.api();
      return { service: "github", label, app, client_id, authorize: at + "/login/oauth/authorize", exchange: at + "/login/exchange", install: `${at}/apps/${app}/installations/new`, manage: "https://github.com/settings/installations" };
    }
    if (!conf.callback || String(env.TOOL_ADDRESS || "") !== String(conf.callback)) return null;
    return { service: "github", label, app, client_id, authorize: "https://github.com/login/oauth/authorize", exchange: String(conf.exchange), install: `https://github.com/apps/${app}/installations/new`, manage: "https://github.com/settings/installations" };
  };
  /** One question to the exchange: {code} or {refresh_token} → GitHub's answer ({access_token, expires_in,
   *  refresh_token, refresh_token_expires_in} or {error, error_description}; GitHub says an error with status 200,
   *  so the answer is judged by what it holds). Only Content-Type is sent with it. No network: a Refused, status 0. */
  const exchange = async (body) => {
    const app = await github.app();
    if (!app) throw new Refused("Signing in with GitHub is not set up for this copy of the tool.", 0);
    let answer;
    try { answer = await fetch(app.exchange, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); }
    catch (e) { throw new Refused("The sign-in could not be finished: this device seems to be offline (or something blocks the sign-in service).", 0); }
    let told = null;
    try { told = await answer.json(); } catch (e) { /* no JSON came */ }
    if (!py.is_dict(told)) throw new Refused("The sign-in service gave no answer that can be read: try again in a moment.", answer.status >= 500 ? answer.status : 502);
    return told;
  };
  const pair = (told) => ({ token: String(told.access_token), expires: py.time() + (Number(told.expires_in) || 28800),
    refresh: typeof told.refresh_token === "string" ? told.refresh_token : "", refresh_expires: told.refresh_token_expires_in ? py.time() + Number(told.refresh_token_expires_in) : 0 });
  /** GitHub came back with a code: it is exchanged for the access, GitHub says whose it is, and it is kept as that
   *  person's account: a new one, or the sign-in of the same person renewed (`already`: it was signed in here).
   *  → {id, already}; a code GitHub does not take (used, too old) is a Refused. */
  github.signin_app = async (code) => {
    const told = await exchange({ code: String(code || "") });
    if (typeof told.access_token !== "string" || !told.access_token) throw new Refused("GitHub did not finish the sign-in (the answer was used already, or it took too long): sign in again.", 401);
    const fresh = pair(told), user = await asked_who(fresh.token, "app");
    return change((list) => {
      let a = list.find((x) => x.kind === "app" && (x.service || "github") === "github" && same(x.login, user.login));
      const already = !!a && !!a.token;
      if (!a) { a = { id: new_id(), service: "github", host: "github.com", kind: "app", added_at: Math.floor(py.time()) }; list.push(a); }
      Object.assign(a, fresh, user);
      return { id: a.id, already };
    });
  };
  /** A sign-in's access token renewed with its refresh token. One at a time for an account, whoever asks (a refresh
   *  token works once: two questions with the same one would end the sign-in). `stale`: the token the caller found
   *  too old or refused; when another is kept by now, that one is the answer and nothing is asked. A refresh GitHub
   *  does not take ends that account's sign-in on this device: said, never tried again by itself. */
  const renewing = new Map();
  const renew = (who, stale) => {
    const id = id_of(who);
    if (!renewing.has(id)) renewing.set(id, (async () => {
      try {
        const found = await github.account(id);
        if (!found || found.kind !== "app" || !found.token) return;
        if (stale && found.token !== stale) return;  // (renewed meanwhile)
        const put = (fresh) => change((list) => { const a = list.find((x) => x.id === id); if (!a) return; for (const k of ["token", "expires", "refresh", "refresh_expires"]) delete a[k]; Object.assign(a, fresh || {}); });
        const out = async () => { await put(null); throw new Refused(SIGNED_OUT, 401); };
        if (!found.refresh) return out();
        const told = await exchange({ refresh_token: found.refresh });
        if (typeof told.access_token !== "string" || !told.access_token) return out();
        await put(pair(told));
      } finally { renewing.delete(id); }
    })());
    return renewing.get(id);
  };
  github.renew = renew;
  /** Whose an account is: {login, id, name}, kept with it and asked of GitHub once; null without a token, or when
   *  GitHub does not tell (offline, a key that may not ask). For the name in the libraries' histories (identify). */
  github.whoami = async (who) => {
    const found = await github.account(who);
    if (!found) return null;
    if (found.login) return { login: found.login, id: found.uid, name: found.name || found.login };
    if (!found.token) return null;
    let user;
    try { user = await asked_who(await github.token(found.id), found.kind); } catch (e) { if (!(e instanceof Refused)) throw e; return null; }
    await change((list) => { const a = list.find((x) => x.id === found.id); if (a) Object.assign(a, user); });
    return { login: user.login, id: user.uid, name: user.name };
  };
  /** A library's history is written in its account's name (the account it syncs through, else the first on this
   *  device): user.name its name (or login) and user.email its no-reply address at GitHub, unless the repository
   *  names someone already (the person set it, or it was set here before for the same account). → true when set. */
  github.identify = async (folder, who = null) => {
    if (!S.git || !(await S.git.repo(folder))) return false;
    const list = await load(), kept = who ? "" : await github.recorded(folder);
    const account = who ? await github.account(who) : list.find((a) => a.id === kept) || list.find((a) => a.token) || null;
    const user = account ? await github.whoami(account.id) : null;
    if (!user) return false;
    const email = `${user.id}+${user.login}@users.noreply.github.com`;
    const now = await S.git.exec(folder, "config", "user.name"), mail = await S.git.exec(folder, "config", "user.email");
    const named = now.status === 0 ? now.stdout.trim() : "", mailed = mail.status === 0 ? mail.stdout.trim() : "";
    if (named && mailed !== email && !(who && /@users\.noreply\.github\.com$/.test(mailed))) return false;  // (someone's own name: left; another account's of this device gives way to the one named)
    if (named === user.name && mailed === email) return false;
    await S.git.exec(folder, "config", "user.name", user.name);
    await S.git.exec(folder, "config", "user.email", email);
    return true;
  };

  // ---------------------------------------------------------------- which account a library syncs through
  // Kept where the library's other copy is recorded on this device: its repository's own config, beside the remote's
  // address ([remote "origin"] slidekit-account = <id>). That file is never committed or sent, and it goes with the
  // library when it is taken off the device.
  const KEY_OF = github.account_key = (remote = "origin") => `remote.${remote || "origin"}.slidekit-account`;
  /** The id recorded for a library ("" for none). */
  github.recorded = async (folder, remote = "origin") => {
    const got = await S.git.exec(folder, "config", KEY_OF(remote));
    return got.status === 0 ? got.stdout.trim() : "";
  };
  github.record = async (folder, who, remote = "origin") => { await S.git.exec(folder, "config", KEY_OF(remote), id_of(who)); };
  /** The account to act as for a repository. `recorded`: the id the library names ("" for a library from before
   *  accounts, or an address not yet a library's). With one recorded, that account, or a Refused when it is no
   *  longer on this device (never another in its place). With none: the only account of the service; else the one
   *  account that reaches the repository (GitHub is asked), or the one among them that may write to it; else a
   *  Refused that asks which (`which`: true). → {id, remember: the library should record it} */
  github.acting = async (url, recorded = "") => {
    const list = (await load()).filter((a) => (a.service || "github") === "github");
    if (recorded) {
      if (list.some((a) => a.id === recorded)) return { id: recorded, remember: false };
      const gone = new Refused(github.GONE, 401); gone.gone = true; throw gone;
    }
    if (!list.length) throw new Refused(github.NO_TOKEN, 401);
    if (list.length === 1) return { id: list[0].id, remember: true };
    const at = need(url), reach = [];
    for (const a of list) {
      if (!a.token) continue;
      try {
        const info = await call({ ...at, as: a.id }, "GET", "", { allow: [401, 403, 404] });
        if (!info.refused) reach.push({ id: a.id, push: !!(py.is_dict(info.permissions) && info.permissions.push === true) });
      } catch (e) { if (!(e instanceof Refused)) throw e; }
    }
    const writers = reach.filter((r) => r.push), one = reach.length === 1 ? reach[0] : writers.length === 1 ? writers[0] : null;
    if (one) return { id: one.id, remember: true };
    if (!reach.length) throw new Refused(`None of the accounts on this device reaches ${named(at)} on GitHub: the address is wrong, or the account that may use it is not connected here.`, 404);
    const which = new Refused(`More than one account on this device reaches ${named(at)}: say which one this library is backed up through (the library's tab, Use another account…).`, 409);
    which.which = true;
    throw which;
  };
  /** The account a library on this device syncs through (recorded, or found and then recorded). → its id */
  github.for_library = async (folder, url = "", remote = "origin") => {
    if (!url) { const got = await S.git.exec(folder, "remote", "get-url", remote); url = got.status === 0 ? got.stdout.trim() : ""; }
    const found = await github.acting(url, await github.recorded(folder, remote));
    if (found.remember) await github.record(folder, found.id, remote);
    return found.id;
  };
  /** Whether an account may push to a repository: GitHub's own word (permissions.push of GET /repos/o/r);
   *  a repository that does not say (one read without rights) may not. */
  github.may_push = async (url, who) => {
    const info = await call(need(url, who), "GET", "");
    return !!(py.is_dict(info.permissions) && info.permissions.push === true);
  };
  /** (Back up to GitHub, 2026-12-27) The repositories an account reaches, as GitHub lists them for it
   *  (a key: GET /user/repos, for a fine-grained key the ones it was given; a sign-in: the ones the person let the
   *  app use), newest first: {repos: [{name: "owner/name", short, private, empty, push, created}], more}. `push`:
   *  it may write there (GitHub's permissions.push; one that does not say counts as yes: the first sync asks).
   *  `empty` is a hint only (GitHub's "size" of 0). When GitHub refuses the list (a key that may not ask):
   *  {repos: null, refused: status}, for the page to ask for an address instead. A wrong key, no network and a rate
   *  limit are a Refused, as everywhere. */
  github.repos = async (who) => {
    const as = id_of(who), account = await github.account(as);
    let told;
    if (account && account.kind === "app") {
      // (A sign-in: the repositories the person let the app use, installation by installation.)
      const places = await call({ as }, "GET", "/user/installations?per_page=100", { allow: [403, 404] });
      told = places.refused ? places : [];
      for (const one of (py.is_dict(places) && Array.isArray(places.installations) ? places.installations : [])) {
        const got = await call({ as }, "GET", `/user/installations/${encodeURIComponent(one.id)}/repositories?per_page=100`, { allow: [403, 404] });
        if (py.is_dict(got) && Array.isArray(got.repositories)) told.push(...got.repositories);
      }
      if (Array.isArray(told)) told.sort((a, b) => (String(b.created_at || "") < String(a.created_at || "") ? -1 : 1));
    } else told = await call({ as }, "GET", "/user/repos?per_page=100&sort=created&direction=desc", { allow: [403, 404] });
    if (!Array.isArray(told)) return { repos: null, refused: (told && told.refused) || 0 };  // (no "error": a page takes that for a failed request)
    const repos = told.filter((r) => py.is_dict(r) && typeof r.full_name === "string" && github.parse(r.full_name))
      .map((r) => ({ name: r.full_name, short: String(r.name || r.full_name.split("/")[1]), private: r.private === true, empty: r.size === 0,
        push: !py.is_dict(r.permissions) || r.permissions.push === true, created: typeof r.created_at === "string" ? r.created_at : "" }));
    return { repos, more: told.length >= 100 };
  };
  /** One repository, before a library is first sent to it: {name, private, push (the account may write to it), empty
   *  (it has no commit at all: GitHub answers 409 for its commits)}. */
  github.look = async (url, who) => {
    const at = need(url, who), info = await call(at, "GET", "");
    const first = await call(at, "GET", "/commits?per_page=1", { allow: [409] });
    return { name: typeof info.full_name === "string" && github.parse(info.full_name) ? info.full_name : named(at), private: info.private === true,
      push: !!(py.is_dict(info.permissions) && info.permissions.push === true), empty: !Array.isArray(first) || !first.length };
  };
  /** Whether a repository holds a library (slides/ and presentations/ at its top, or a library.json): one question. */
  github.holds_library = async (url, who) => {
    const top = await call(need(url, who), "GET", "/contents/", { allow: [403, 404, 409] });
    const folders = Array.isArray(top) ? top.filter((e) => py.is_dict(e) && e.type === "dir").map((e) => e.name) : [];
    // (a library that holds nothing yet has neither folder in git, which keeps no empty folder: its library.json says it)
    return (folders.includes("slides") && folders.includes("presentations")) || (Array.isArray(top) && top.some((e) => py.is_dict(e) && e.type === "file" && e.name === "library.json"));
  };
  /** An account taken off this device (nothing changes on GitHub). Libraries that synced through it keep their
   *  address and say that the account must be connected again. → whether it was there */
  github.remove = async (who) => {
    const id = id_of(who);
    return change((list) => { const at = list.findIndex((a) => a.id === id); if (at < 0) return false; list.splice(at, 1); return true; });
  };

  // ---------------------------------------------------------------- one request
  const clock = (seconds) => { const d = new Date(seconds * 1000); return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; };
  /** A status GitHub answered, as a sentence a person can act on. */
  const words = (at, method, status, said, kind) => {
    const name = at && at.owner ? named(at) : "that";
    const app = kind === "app", it = app ? "the tool" : "this key", It = app ? "The tool" : "The key";
    if (status === 401) return app ? SIGNED_OUT : "GitHub did not accept the key: it is wrong, or it has expired. Make a new one on GitHub and paste it in its place.";
    if (status === 403 || status === 404) {
      return method === "GET"
        ? `GitHub shows ${it} no repository ${name}: the address is wrong, or ${app ? "you have not let the tool use it" : "the key does not cover it"}. ${It} needs access to ${name}${app ? " (History, More, Choose repositories on GitHub)" : " with Contents: Read and write"}.`
        : `GitHub did not let ${it} write to ${name}: ${app ? "you may read that repository and not change it, or the tool may not use it (History, More, Choose repositories on GitHub)" : "the key needs access to that repository with Contents: Read and write (edit the key on GitHub, or make another)"}.`;
    }
    if (status === 409) return `GitHub could not do that in ${name} just now (${said || "the repository is busy or empty"}).`;
    if (status === 422) return `GitHub refused what was sent to ${name} (${said || "it did not fit"}).`;
    if (status >= 500) return "GitHub has a problem of its own just now: try again in a moment.";
    return `GitHub answered with an error${said ? ` (${said})` : ""}.`;
  };
  /** One request to the API, as an account. `at`: {owner, repo, as} (the path is then under /repos/owner/repo) or
   *  {as} alone; `as` is the account's id (need() makes it). {token, kind} in place of `as`: a token that is no
   *  account yet (a key just pasted, a sign-in just made). options:
   *  body (sent as JSON), raw (the answer's bytes instead of its JSON), allow ([statuses] answered as
   *  {refused: status, message} instead of thrown). A rate limit of a few seconds is waited out; a longer one, a
   *  refusal and no network are a Refused in plain words. */
  const call = async (at, method, path, options = {}) => {
    const loose = !!(at && at.token), account = loose ? null : await github.account(at && at.as);
    const kind = loose ? at.kind : account ? account.kind : "";
    if (!loose && !account) throw new Refused(at && at.as ? github.GONE : github.NO_TOKEN, 401);
    let token = loose ? at.token : await github.token(account.id), renewed = false;
    if (!token) throw new Refused(kind === "app" ? SIGNED_OUT : github.NO_TOKEN, 401);
    const url = github.api() + (at && at.owner ? `/repos/${encodeURIComponent(at.owner)}/${encodeURIComponent(at.repo)}` : "") + path;
    for (let attempt = 0; ; attempt++) {
      let answer;
      try {
        answer = await fetch(url, {
          method, cache: "no-store",  // (GitHub lets a browser keep an answer a minute: where a branch stands must be asked each time)
          headers: { Accept: options.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", Authorization: "Bearer " + token, "X-GitHub-Api-Version": "2022-11-28",
            ...(options.body === undefined ? {} : { "Content-Type": "application/json" }) },
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
        });
      } catch (e) {
        if (attempt < 1) { await py.sleep(0.5); continue; }
        throw new Refused("GitHub could not be reached: this device seems to be offline (or something blocks api.github.com).", 0);
      }
      if (answer.ok) return options.raw ? new Uint8Array(await answer.arrayBuffer()) : answer.status === 204 ? null : answer.json();
      const status = answer.status;
      let said = "";
      try { said = String((await answer.json()).message || ""); } catch (e) { /* no words came with it */ }
      const wait = Number(answer.headers.get("retry-after") || 0), left = answer.headers.get("x-ratelimit-remaining"), reset = Number(answer.headers.get("x-ratelimit-reset") || 0);
      if (status === 429 || (status === 403 && (wait > 0 || left === "0" || /rate limit|abuse/i.test(said)))) {
        const seconds = wait || (left === "0" && reset ? Math.max(1, Math.ceil(reset - py.time())) : 60);
        if (seconds <= 30 && attempt < 3) { tell(`GitHub asks to wait ${seconds} s…`); await py.sleep(seconds); continue; }
        throw new Refused(`GitHub asks to wait: too many requests were made from this device. Try again ${seconds <= 90 ? "in a minute" : "after " + clock(py.time() + seconds)}; what was done so far is kept.`, status);
      }
      // (A sign-in's token GitHub no longer takes: renewed once, and the request made once more.)
      if (status === 401 && kind === "app" && !loose && !renewed) { renewed = true; await renew(account.id, token); token = await github.token(account.id); if (!token) throw new Refused(SIGNED_OUT, 401); continue; }
      if ((options.allow || []).includes(status)) return { refused: status, message: said };
      if (status >= 500 && attempt < 2) { await py.sleep(1 + attempt); continue; }
      throw new Refused(words(at, method, status, said, kind), status);
    }
  };
  github.call = call;
  /** work(item, index) for every item, at most `n` at once; the first failure stops the rest and is thrown. */
  const pool = async (items, n, work) => {
    let at = 0, failed = null;
    const run = async () => { while (at < items.length && !failed) { const i = at++; try { await work(items[i], i); } catch (e) { failed = failed || e; } } };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
    if (failed) throw failed;
  };
  const ref_path = (branch) => "/git/ref/heads/" + branch.split("/").map(encodeURIComponent).join("/");
  const refs_path = (branch) => "/git/refs/heads/" + branch.split("/").map(encodeURIComponent).join("/");

  // ---------------------------------------------------------------- git objects, from what the API tells
  const two = (n) => String(n).padStart(2, "0");
  const ZONES = (() => { const out = []; for (let m = -720; m <= 840; m += 15) { const a = Math.abs(m); out.push((m < 0 ? "-" : "+") + two(Math.floor(a / 60)) + two(a % 60)); } return out; })();
  const local_zone = () => { const m = -new Date().getTimezoneOffset(), a = Math.abs(m); return (m < 0 ? "-" : "+") + two(Math.floor(a / 60)) + two(a % 60); };
  const seconds_of = (iso) => Math.floor(Date.parse(iso) / 1000);
  /** A commit as the API gives it (one of a list, or one asked by its id), in one shape. */
  const told = (item) => {
    const c = item.commit || item;
    return { sha: item.sha, tree: c.tree.sha, parents: (item.parents || []).map((p) => p.sha), author: c.author, committer: c.committer, message: String(c.message || ""), verification: c.verification || {} };
  };
  /** The commit object's bytes, put together so that they hash to its id; null when no way of writing it does.
   *  `likely`: [[author's zone, committer's zone]] seen in commits before, tried first (and added to). */
  github.rebuild = async (item, likely = []) => {
    const check = async (text) => { const data = py.utf8(text); return await S.git.hash_object("commit", data) === item.sha ? data : null; };
    const v = item.verification;
    if (v && v.payload && v.signature) {
      // A signed commit: the signed text is the commit without its signature, which stands as the last header.
      const cut = v.payload.indexOf("\n\n"), head = cut < 0 ? v.payload.replace(/\n$/, "") : v.payload.slice(0, cut), body = cut < 0 ? "" : v.payload.slice(cut + 2);
      const signature = v.signature.replace(/\n$/, "").split("\n").join("\n ");
      for (const key of ["gpgsig", "gpgsig-sha256"]) { const found = await check(`${head}\n${key} ${signature}\n\n${body}`); if (found) return found; }
    }
    if (!item.author || !item.committer) return null;
    const head = `tree ${item.tree}\n` + item.parents.map((p) => `parent ${p}\n`).join("");
    const line = (who, zone) => `${who.name} <${who.email}> ${seconds_of(who.date)} ${zone}`;
    const attempt = async (za, zc, messages) => {
      for (const message of messages) {
        const found = await check(`${head}author ${line(item.author, za)}\ncommitter ${line(item.committer, zc)}\n\n${message}`);
        if (found) { const at = likely.findIndex(([a, c]) => a === za && c === zc); if (at >= 0) likely.splice(at, 1); likely.unshift([za, zc]); return found; }
      }
      return null;
    };
    const ends = [item.message + "\n", item.message, item.message + "\n\n"];
    for (const [za, zc] of [...likely, [local_zone(), local_zone()], ["+0000", "+0000"]]) { const found = await attempt(za, zc, ends); if (found) return found; }
    for (const z of ZONES) { const found = await attempt(z, z, ends); if (found) return found; }
    for (const za of ZONES) for (const zc of ZONES) { if (za === zc) continue; const found = await attempt(za, zc, ends.slice(0, 2)); if (found) return found; }
    return null;
  };
  /** The order of two names as git orders a tree's (byte by byte in UTF-8, a folder's name ending in "/"). */
  const by_bytes = (a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
  const unhex = (text) => { const out = new Uint8Array(20); for (let i = 0; i < 20; i++) out[i] = parseInt(text.substr(i * 2, 2), 16); return out; };
  /** A tree object's bytes from its entries [{mode ("40000" for a folder), name, oid}]. */
  const tree_bytes = (entries) => {
    const keyed = entries.map((e) => [py.utf8(e.name + (e.mode === "40000" ? "/" : "")), e]).sort((x, y) => by_bytes(x[0], y[0]));
    const parts = [];
    for (const [, e] of keyed) parts.push(py.utf8(`${e.mode} ${e.name}\0`), unhex(e.oid));
    return py.concat(parts);
  };
  const mode_here = (entry) => entry.type === "tree" ? "40000" : String(entry.mode).replace(/^0+/, "");

  // ---------------------------------------------------------------- fetch
  /** Where the branches of a repository stand: [{name, sha}] ([] for an empty repository). For `git ls-remote --heads`. */
  github.heads = async (url, who) => {
    const at = need(url, who);
    let found = await call(at, "GET", "/git/matching-refs/heads", { allow: [404, 409] });
    if (found.refused === 404) { await call(at, "GET", ""); found = []; }  // (the repository is there: it has no branch yet)
    return found.refused ? [] : found.map((ref) => ({ name: ref.ref.replace(/^refs\/heads\//, ""), sha: ref.object.sha }));
  };

  /** Brings the commit `tip` and everything it stands on that this repository lacks into its object store. Files
   *  are written first, then trees from the leaves up, then commits from the oldest: an object that is here has
   *  everything below it, also after a fetch that was cut short. */
  github.bring = async (repo, at, tip) => {
    const git = S.git;
    repo = await git.repo(repo);
    if (await git.has_object(repo, tip)) return { commits: 0, files: 0 };
    // The commits: asked a page at a time from one that is still missing, until every parent is here or listed.
    const got = new Map(), raw = new Map(), likely = [];
    for (let size = 10; ;) {
      let lacking = null;
      const seen = new Set(), todo = [tip];
      while (todo.length && !lacking) {
        const sha = todo.pop();
        if (seen.has(sha)) continue;
        seen.add(sha);
        if (got.has(sha)) todo.push(...got.get(sha).parents);
        else if (!(await git.has_object(repo, sha))) lacking = sha;
      }
      if (!lacking) break;
      tell(`Looking at the versions on GitHub (${got.size} so far)…`);
      const page = await call(at, "GET", `/commits?sha=${lacking}&per_page=${size}`, { allow: [404, 409] });
      const items = page.refused ? [] : page.map(told);
      if (!items.some((item) => item.sha === lacking)) items.push(told(await call(at, "GET", `/git/commits/${lacking}`)));
      for (const item of items) if (!got.has(item.sha)) got.set(item.sha, item);
      size = 100;
    }
    const wanted = [], placed = new Set();
    const place = async (sha) => {  // (parents first; only what the tip stands on)
      for (const stack = [[sha, false]]; stack.length;) {
        const [at_, done] = stack.pop();
        if (done) { wanted.push(got.get(at_)); continue; }
        if (placed.has(at_) || !got.has(at_) || await git.has_object(repo, at_)) continue;
        placed.add(at_);
        stack.push([at_, true]);
        for (const p of got.get(at_).parents) stack.push([p, false]);
      }
    };
    await place(tip);
    for (const item of wanted) {
      const data = await github.rebuild(item, likely);
      if (!data) {
        throw new Refused(`The version ${item.sha.slice(0, 7)} on GitHub (“${item.message.split("\n")[0].slice(0, 60)}”) is written in a way that cannot be put together again from what GitHub's web API tells of it, so it is not brought here and nothing was changed. A copy made with git itself has it.`);
      }
      raw.set(item.sha, data);
    }
    // The trees and files of those commits that are not here.
    const trees = new Map(), blobs = new Set(), asked = new Map();
    const take = async (sha, entries) => {  // one tree's listing: checked, kept until it is written
      const here = entries.map((e) => ({ mode: mode_here(e), name: e.path, oid: e.sha, type: e.type })), data = tree_bytes(here);
      if (await git.hash_object("tree", data) !== sha) throw new Refused(`A folder listing GitHub gave (${sha.slice(0, 7)}) does not match its id: nothing was changed. Try again.`);
      trees.set(sha, { data, kids: here.filter((e) => e.type === "tree").map((e) => e.oid) });
      for (const e of here) if (e.type === "blob" && !blobs.has(e.oid) && !(await git.has_object(repo, e.oid))) blobs.add(e.oid);
      return here;
    };
    const level = (sha) => {  // a tree and what is under it, one listing at a time
      if (!asked.has(sha)) {
        asked.set(sha, (async () => {
          if (trees.has(sha) || await git.has_object(repo, sha)) return;
          const listing = await call(at, "GET", `/git/trees/${sha}`);
          for (const e of await take(sha, listing.tree)) if (e.type === "tree") await level(e.oid);
        })());
      }
      return asked.get(sha);
    };
    const whole = async (sha) => {  // a tree and everything under it in one listing, when GitHub gives it whole
      if (await git.has_object(repo, sha)) return;
      const listing = await call(at, "GET", `/git/trees/${sha}?recursive=1`);
      if (listing.truncated) return level(sha);
      const folders = new Map([["", { sha, entries: [] }]]);
      for (const e of listing.tree) {
        const cut = e.path.lastIndexOf("/"), folder = cut < 0 ? "" : e.path.slice(0, cut);
        if (!folders.has(folder)) return level(sha);  // (a listing out of order: asked level by level instead)
        folders.get(folder).entries.push({ ...e, path: e.path.slice(cut + 1) });
        if (e.type === "tree") folders.set(e.path, { sha: e.sha, entries: [] });
      }
      for (const folder of folders.values()) if (!trees.has(folder.sha)) await take(folder.sha, folder.entries);
    };
    tell("Looking at the files on GitHub…");
    const newest = wanted[wanted.length - 1];
    await whole(newest.tree);
    await pool(wanted.slice(0, -1).reverse(), 6, (item) => level(item.tree));
    // Files, then trees, then commits.
    const files = [...blobs];
    let done = 0;
    await pool(files, 6, async (sha) => {
      const data = await call(at, "GET", `/git/blobs/${sha}`, { raw: true });
      if (await git.hash_object("blob", data) !== sha) throw new Refused(`A file GitHub gave (${sha.slice(0, 7)}) does not match its id: nothing was changed. Try again.`);
      await git.write_object(repo, "blob", data);
      tell(`Getting files from GitHub: ${++done} of ${files.length}`);
    });
    const written = new Set();
    const write = async (sha) => {
      for (const stack = [[sha, false]]; stack.length;) {
        const [at_, ready] = stack.pop(), tree = trees.get(at_);
        if (!tree || written.has(at_)) continue;
        if (ready) { written.add(at_); await git.write_object(repo, "tree", tree.data); continue; }
        stack.push([at_, true]);
        for (const kid of tree.kids) stack.push([kid, false]);
      }
    };
    for (const item of wanted) { await write(item.tree); await git.write_object(repo, "commit", raw.get(item.sha)); }
    tell("");
    return { commits: wanted.length, files: files.length };
  };

  /** `git fetch`, for one branch: {sha: where it stands on GitHub (null: it has no such branch, or nothing at all)}.
   *  Everything that commit stands on is in the object store when this returns. */
  github.fetch = async (repo, url, branch, who) => {
    const at = need(url, who);
    try {
      const ref = await call(at, "GET", ref_path(branch), { allow: [404, 409] });
      if (ref.refused) {
        if (ref.refused === 404) await call(at, "GET", "");  // (no such branch, or no such repository: the second is said)
        return { sha: null, empty: ref.refused === 409 };
      }
      await github.bring(repo, at, ref.object.sha);
      return { sha: ref.object.sha };
    } finally { tell(""); }
  };

  // ---------------------------------------------------------------- push
  const base64 = (bytes) => { let text = ""; for (let i = 0; i < bytes.length; i += 8190) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 8190)); return btoa(text); };
  const iso = (who) => {
    const sign = who.zone[0] === "-" ? -1 : 1, minutes = sign * (parseInt(who.zone.slice(1, 3), 10) * 60 + parseInt(who.zone.slice(3, 5), 10));
    return new Date((who.time + minutes * 60) * 1000).toISOString().slice(0, 19) + who.zone.slice(0, 3) + ":" + who.zone.slice(3);
  };
  const who_json = (who) => ({ name: who.name, email: who.email, date: iso(who) });
  /** A file's bytes as text that can go inside a tree's request (GitHub makes the file from it), or null: only plain
   *  UTF-8 text without anything a text field could change on its way (a NUL, a carriage return, a byte order mark). */
  const inline = (data) => {
    if (data.length > 200000) return null;
    let text;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data); } catch (e) { return null; }
    return /[\0\r\ufeff\u2028\u2029]/.test(text) ? null : text;
  };
  const MAX_FILE = 100 * 1024 * 1024;

  /** `git push` of the commit `tip` to a branch: {sha} when GitHub's branch is at `tip` afterwards, or
   *  {rejected: "fetch first" | "non-fast-forward"} when it has commits this repository lacks or does not stand on.
   *  What GitHub lacks is made there in the order of what stands on what (files, trees, commits), each id it
   *  answers is compared with the one here, and only then is the branch moved, never by force. */
  github.push = async (repo, url, branch, tip, who) => {
    const at = need(url, who), git = S.git;
    repo = await git.repo(repo);
    try {
      const ref = await call(at, "GET", ref_path(branch), { allow: [404, 409] });
      const remote = ref.refused ? null : ref.object.sha;
      if (remote === tip) return { sha: tip };
      if (remote && !(await git.has_object(repo, remote))) return { rejected: "fetch first" };
      if (remote && !(await git.is_ancestor(repo, remote, tip))) return { rejected: "non-fast-forward" };
      const want = await git.missing_objects(repo, [tip], remote ? [remote] : []), commits = [];
      for (const oid of want.commits) {
        const c = await git.read_commit(repo, oid), stored = (await git.read_object(repo, oid)).data;
        const plain = py.utf8([`tree ${c.tree}`, ...c.parents.map((p) => `parent ${p}`), `author ${c.author.name} <${c.author.email}> ${c.author.time} ${c.author.zone}`,
          `committer ${c.committer.name} <${c.committer.email}> ${c.committer.time} ${c.committer.zone}`].join("\n") + "\n\n" + c.message);
        if (plain.length !== stored.length || plain.some((byte, i) => byte !== stored[i])) {
          throw new Refused(`The version ${oid.slice(0, 7)} (“${c.message.split("\n")[0].slice(0, 60)}”) cannot be sent through GitHub's web API as it is (it is signed, or written in a way only git itself keeps): nothing was sent. Send it once with git, from a computer.`);
        }
        commits.push(c);
      }
      let seed = null;
      if (ref.refused === 409) seed = await github.start_empty(at, branch);
      const state = { at, repo, there: new Set(), files: new Set(), sent: 0, total: commits.length };
      const fresh = new Set(want.commits);
      for (const c of commits) for (const p of c.parents) if (!fresh.has(p)) state.there.add((await git.read_commit(repo, p)).tree);
      const send = async () => {
        for (const c of commits) {
          tell(`Sending to GitHub: version ${state.sent + 1} of ${state.total}`);
          if (!state.there.has(c.tree)) await send_tree(state, c);
          const made = await call(at, "POST", "/git/commits", { body: { message: c.message, tree: c.tree, parents: c.parents, author: who_json(c.author), committer: who_json(c.committer) } });
          if (made.sha !== c.oid) throw new Refused(await differs(c, made));
          state.there.add(c.tree);
          state.sent++;
        }
      };
      try { await send(); } catch (e) {
        // (An empty repository that answered "no such branch" rather than "empty": it is started, and all is sent again.)
        if (!(e instanceof Refused) || e.status !== 409 || seed || remote) throw e;
        seed = await github.start_empty(at, branch);
        state.sent = 0;
        await send();
      }
      tell("Sending to GitHub: moving the branch");
      if (seed) {
        // The file the repository was started with made a branch of one commit: ours takes its place. Only then, and
        // only while that branch is still exactly that one commit of ours, is a branch moved by force.
        const now = await call(at, "GET", ref_path(branch), { allow: [404, 409] });
        if (now.refused) { if ((await call(at, "POST", "/git/refs", { body: { ref: `refs/heads/${branch}`, sha: tip }, allow: [422] })).refused) return { rejected: "fetch first" }; }
        else if (now.object.sha !== seed) return { rejected: "fetch first" };
        else await call(at, "PATCH", refs_path(branch), { body: { sha: tip, force: true } });
      } else if (remote) {
        if ((await call(at, "PATCH", refs_path(branch), { body: { sha: tip, force: false }, allow: [422] })).refused) return { rejected: "fetch first" };
      } else if ((await call(at, "POST", "/git/refs", { body: { ref: `refs/heads/${branch}`, sha: tip }, allow: [422] })).refused) return { rejected: "fetch first" };
      return { sha: tip };
    } finally { tell(""); }
  };

  /** An empty repository is given a first commit of one small file (GitHub's "contents" address is the only one
   *  that works on an empty repository), which the library's own history replaces at the end of the push. → that commit */
  github.start_empty = async (at, branch) => {
    tell("Starting the empty repository on GitHub…");
    const made = await call(at, "PUT", `/contents/${github.SEED}`, { allow: [403, 404, 409, 422],
      body: { message: "Start the repository for " + S.PRODUCT + "\n\nThis commit is replaced by the library's own history at once.", content: btoa(S.PRODUCT + ": the first sync is under way.\n"), branch } });
    if (made.refused || !made.commit || !made.commit.sha) {
      throw new Refused(`The repository ${named(at)} on GitHub is empty, and it could not be started from here${made.refused === 403 || made.refused === 404 ? (((await github.account(at.as)) || {}).kind === "app" ? " (GitHub does not let the tool write to it)" : " (the key may not write to it: it needs Contents: Read and write)") : ""}. `
        + "On GitHub, open the repository, choose “creating a new file” (or “Add a README”) and commit it. Then press Start syncing again: this library's history is joined with it.", made.refused || 0);
    }
    return made.commit.sha;
  };

  /** Makes a commit's tree on GitHub: the files that differ from the parent's tree, on top of that tree, in one
   *  request (text files inside it, other files sent one by one before). If GitHub's tree does not come out with
   *  this one's id, every folder is sent as it is, from the leaves up. */
  const send_tree = async (state, c) => {
    const { at, repo } = state, git = S.git;
    let base = null;
    for (const p of c.parents) { const tree = (await git.read_commit(repo, p)).tree; if (state.there.has(tree)) { base = tree; break; } }
    const before = base ? await git.flatten(repo, base) : new Map(), after = await git.flatten(repo, c.tree);
    for (const f of before.values()) state.files.add(f.oid);
    const entries = [], inside = [];
    for (const [path, f] of after) {
      const was = before.get(path);
      if (!was || was.oid !== f.oid || was.mode !== f.mode) entries.push({ path, mode: f.mode, type: f.mode === "160000" ? "commit" : "blob", sha: f.oid });
    }
    for (const path of before.keys()) if (!after.has(path)) entries.push({ path, mode: "100644", type: "blob", sha: null });
    const lone = [], texts = new Map();
    for (const e of entries) {
      if (e.type !== "blob" || !e.sha || state.files.has(e.sha) || lone.includes(e.sha)) continue;
      if (!texts.has(e.sha)) texts.set(e.sha, inline((await git.read_object(repo, e.sha)).data));
      if (texts.get(e.sha) === null) lone.push(e.sha); else { if (!inside.includes(e.sha)) inside.push(e.sha); e.content = texts.get(e.sha); }
    }
    await send_files(state, lone);
    const rows = entries.map((e) => (e.content !== undefined && !state.files.has(e.sha) ? { path: e.path, mode: e.mode, type: e.type, content: e.content } : { path: e.path, mode: e.mode, type: e.type, sha: e.sha }));
    let made = base, size = 0, chunk = [];
    const flush = async () => {
      if (!chunk.length || made === false) return;
      const answer = await call(at, "POST", "/git/trees", { body: { ...(made ? { base_tree: made } : {}), tree: chunk }, allow: [422] });
      made = answer.refused ? false : answer.sha;
      chunk = []; size = 0;
    };
    for (const row of rows) {
      chunk.push(row); size += (row.content || "").length + 200;
      if (chunk.length >= 300 || size > 2000000) await flush();
    }
    await flush();
    if (made === c.tree) { for (const sha of inside) state.files.add(sha); return; }
    // (GitHub's way of putting the tree together gave another tree: folder by folder, exactly as it is here.)
    await send_files(state, inside.filter((sha) => !state.files.has(sha)));
    const known = new Set();
    const mark = async (tree) => { if (known.has(tree)) return; known.add(tree); for (const e of await git.read_tree(repo, tree)) if (e.mode === "40000") await mark(e.oid); };
    if (base) await mark(base);
    const folder = async (tree) => {
      if (known.has(tree)) return;
      const listing = await git.read_tree(repo, tree);
      for (const e of listing) if (e.mode === "40000") await folder(e.oid);
      await send_files(state, listing.filter((e) => e.mode !== "40000" && e.mode !== "160000" && !state.files.has(e.oid)).map((e) => e.oid));
      const body = { tree: listing.map((e) => ({ path: e.name, mode: e.mode === "40000" ? "040000" : e.mode, type: e.mode === "40000" ? "tree" : e.mode === "160000" ? "commit" : "blob", sha: e.oid })) };
      const sha = (await call(at, "POST", "/git/trees", { body })).sha;
      if (sha !== tree) throw new Refused(`GitHub made a different folder (${String(sha).slice(0, 7)}) from the same files (${tree.slice(0, 7)} here), so the version cannot be sent as it is: nothing was moved on GitHub.`);
      known.add(tree);
    };
    await folder(c.tree);
  };
  /** Sends files (by their ids here) one by one, a few at once; each id GitHub answers must be the one here. */
  const send_files = async (state, ids) => {
    const { at, repo } = state;
    await pool([...new Set(ids)], 4, async (oid) => {
      const data = (await S.git.read_object(repo, oid)).data;
      if (data.length > MAX_FILE) throw new Refused(`A file of ${Math.round(data.length / 1048576)} MB is larger than GitHub takes through its web API (100 MB): nothing was moved on GitHub. Keep it out of the history (library.json, "media").`);
      const made = await call(at, "POST", "/git/blobs", { body: { content: base64(data), encoding: "base64" } });
      if (made.sha !== oid) throw new Refused(`GitHub stored a file differently (${String(made.sha).slice(0, 7)} for ${oid.slice(0, 7)}): nothing was moved on GitHub.`);
      state.files.add(oid);
    });
  };
  /** Why the commit GitHub made is not the one here, in words. */
  const differs = async (c, made) => {
    let what = "";
    try {
      const data = await github.rebuild(told(made)), theirs = data ? py.text(data) : "";
      const zone = (key) => { const m = new RegExp(`^${key} .* ([+-]\\d{4})$`, "m").exec(theirs); return m ? m[1] : ""; };
      if (theirs && (zone("author") !== c.author.zone || zone("committer") !== c.committer.zone)) what = ` (it wrote the time zone as ${zone("committer")} where this library has ${c.committer.zone})`;
      else if (theirs && !theirs.endsWith("\n\n" + c.message)) what = " (it changed the end of the message)";
    } catch (e) { what = ""; }
    return `GitHub made a different version (${String(made.sha).slice(0, 7)}) from the same content as ${c.oid.slice(0, 7)} here${what}, so the two histories would not be the same: nothing was moved on GitHub. This is a limit of sending through GitHub's web API; send once with git, from a computer.`;
  };

  // ---------------------------------------------------------------- a library from a repository
  /** `git clone`, as an account: a new folder with the repository's default branch checked out, following it. → {folder, branch, sha} */
  github.clone = async (url, folder, who) => {
    const at = need(url, who), git = S.git;
    const info = await call(at, "GET", "");
    const branch = String(info.default_branch || "main");
    if (await fs.exists(folder)) throw new Refused(`There is a folder ${folder} already.`);
    const run = async (...args) => {
      const done = await git.exec(folder, ...args);
      if (done.status) throw new Refused(String(done.stderr || done.stdout).trim().replace(/^fatal: (GitHub: )?/, ""));
    };
    await fs.makedirs(folder);
    try {
      await run("init", "--quiet", `--initial-branch=${branch}`);
      await run("remote", "add", "origin", github.address(url));
      await run("config", KEY_OF("origin"), at.as);  // (the account it is got as, and syncs through from now on)
      await run("fetch", "origin");
      const sha = await git.resolve_ref(folder, `refs/remotes/origin/${branch}`);
      if (!sha) throw new Refused(`${named(at)} is empty on GitHub: there is nothing to make a library from.`);
      await git.update_ref(folder, `refs/heads/${branch}`, sha);
      await run("checkout", sha, "--", ".");
      await run("config", `branch.${branch}.remote`, "origin");
      await run("config", `branch.${branch}.merge`, `refs/heads/${branch}`);
      return { folder, branch, sha, push: !!(py.is_dict(info.permissions) && info.permissions.push === true) };
    } catch (e) { await fs.rmtree(folder); throw e; }
  };
})(typeof self !== "undefined" ? self : globalThis);
