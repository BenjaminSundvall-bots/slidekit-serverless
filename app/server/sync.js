// sync.py carried over, as far as it stands without git: the library's git as the History panel shows it (5e,
// 2026-12-01): status, the upstream, push and pull, the commit list, restoring, and syncing by itself.
//
// Setting an upstream is the opt-in to syncing: with one, and with auto-sync on (library.json
// "sync": {"auto": true, "interval": 5}, the default), the server fetched every `interval` minutes
// and pushed a minute after the last commit. Off, the panel has Push and Pull buttons. The tool pushes only to
// the upstream the user set, and only while auto-sync is on or when Push is pressed.
//
// (There is no git in the browser: deck.top_of answers null and deck.git [false, …]. Every function here is
// Python's, and takes the path Python took in a library that is not a git repository: status() says so, brief()
// says there is no upstream, the buttons answer "No upstream is set", the commit list is empty. Where a function's
// later part could only run with a repository (after "if not remote: return"), that part is left out and named at
// the end of this file. Syncing gets a browser-native home later (GitHub through its web API); nothing of it is
// invented here.)
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const sync = S.sync = S.sync || {};

  /** text.splitlines() */
  const lines = (text) => { const out = String(text).split(/\r\n|\r|\n/); if (out.length && out[out.length - 1] === "") out.pop(); return out; };

  // (In memory only: a worker that is stopped starts again with these. Without git nothing ever sets them but go_on,
  // wake and set_settings, which set what they already are.)
  sync.STATE = { paused: false, conflict: null, error: "", pushed: 0.0, pulled: 0.0, thread: null, after_pull: [], resting: null };
  Object.defineProperty(sync, "PUSH_DELAY", { get: () => Number((S.env || {}).SLIDE_DECK_PUSH_DELAY || "60"), enumerable: true, configurable: true });
  sync.AUTO = "Slide-Deck: auto";

  sync.top = async () => S.deck.top_of(S.deck.HOME);

  /** git in the library; [it worked, its output or its error]. Never asks for a password: a
   *  remote that wants one fails at once, with a plain error.
   *  (Here: [false, deck.NO_GIT], top() being null; were it not, deck.git answers false too.) */
  sync.git = async (...arguments_) => {
    const where = await sync.top();
    if (!where) return [false, S.deck.NO_GIT];
    return S.deck.git(where, ...arguments_);
  };

  /** A git error as a sentence a person can act on. */
  sync.plain_error = (text) => {
    const low = (text || "").toLowerCase();
    const has = (...words) => words.some((w) => low.includes(w));
    if (has("authentication failed", "permission denied", "could not read username", "access denied", "403", "publickey")) {
      return "The upstream refused: you are not signed in to it, or have no right to it (authentication).";
    }
    if (has("not found", "does not appear to be a git repository", "repository not found", "no such file or directory", "404")) {
      return "There is no repository at that address (not found).";
    }
    if (has("could not resolve host", "connection refused", "timed out", "network is unreachable")) {
      return "The upstream could not be reached (no network, or a wrong address).";
    }
    if (low.includes("index.lock") || low.includes("another git process")) return "Another program was using the library's git just then: try again in a moment.";
    if (low.includes("non-fast-forward") || low.includes("fetch first") || low.includes("rejected")) return "The upstream has commits this library has not: pull first.";
    return (text || "").trim() ? lines((text || "git failed").trim()).slice(-1)[0] : "git failed";
  };

  // ---------------------------------------------------------------- settings
  sync.settings = async () => {
    let found = (await S.deck.settings()).sync;
    found = py.is_dict(found) ? found : {};
    const interval = "interval" in found ? found.interval : 5;
    return { auto: ("auto" in found ? found.auto : true) !== false, interval: typeof interval === "number" ? Math.max(1.0, interval) : 5.0 };
  };

  /** library.json's "sync" → "interval" written as Python wrote it. Python held the interval as a float and wrote
   *  "interval": 5.0; a whole number is written "5" by this backend's JSON (server.js), so the ".0" is put back, for
   *  the file to be the same bytes whichever tool wrote it. Called after a write of library.json (here, and in
   *  history.set_mode; deck.set_setting itself, which other files call too, does not). */
  sync.as_written = async (path) => {
    let text;
    try { text = await fs.read_text(path); } catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; return path; }
    const fixed = text.replace(/("sync": \{[^{}]*"interval": -?\d+)(\s*[,}\n])/, (all, before, after) => before + ".0" + after);
    if (fixed !== text) await S.places.write_atomic(path, fixed);
    return path;
  };

  sync.set_settings = async (auto = null, interval = null) => {
    const now = await sync.settings();
    if (auto !== null && auto !== undefined) now.auto = !!auto;
    if (typeof interval === "number" && interval > 0) now.interval = Math.max(1.0, Math.min(1440.0, interval));
    await sync.as_written(await S.deck.set_setting("sync", now));
    sync.wake();
    if (now.auto) sync.STATE.error = "";
    return now;
  };

  // ---------------------------------------------------------------- status
  sync.OWN = "These are the examples that come with the tool, kept in the tool's own folder: the tool never syncs that. A library of your own can be synced.";

  /** The open library is in the tool's own git repository (a clone showing its examples, which is
   *  what opens when no library is set): its upstream is the tool's, where a developer's commits go
   *  by hand. Nothing here ever fetches into it, pulls or pushes it. (No repository here: never.) */
  sync.own = async () => {
    const where = await sync.top(), tool = await S.deck.top_of(S.deck.ROOT);
    return !!(where && tool && py.path.normpath(where) === py.path.normpath(tool));
  };

  /** [remote, branch name on it] of the checked-out branch's upstream, or [null, null]: always
   *  none for the tool's own repository, so that nothing below syncs it. (And always none here.) */
  sync.upstream = async () => {
    if (await sync.own()) return [null, null];
    const [known, out] = await sync.git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
    if (!known || !out.trim().includes("/")) return [null, null];
    const text = out.trim(), cut = text.indexOf("/");
    return [text.slice(0, cut), text.slice(cut + 1)];
  };

  /** A merge, rebase… left half done, in words. */
  sync.busy_explained = async () => {
    const why = await S.deck.git_busy(S.deck.HOME);
    if (!why) return "";
    return why + " Until it is finished (in a terminal: git status says how), the tool saves nothing and does not sync.";
  };

  sync.status = async () => {
    const where = await sync.top();
    if (!where) return { git: false, reason: S.deck.NO_GIT };
    const branch = (await sync.git("rev-parse", "--abbrev-ref", "HEAD"))[1].trim();
    const [remote, theirs] = await sync.upstream();
    const mine = await sync.own();
    const got = await sync.git("remote", "get-url", remote || "origin");
    const url = !mine && got[0] ? got[1].trim() : "";
    let ahead = 0, behind = 0;
    if (remote) {
      const [known, out] = await sync.git("rev-list", "--left-right", "--count", "HEAD...@{u}");
      const counts = out.split(/\s+/).filter(Boolean);
      if (known && counts.length) [ahead, behind] = counts.slice(0, 2).map((n) => parseInt(n, 10));
    }
    const fetched = py.path.join(where, ".git", "FETCH_HEAD");
    const changed = lines((await sync.git("status", "--porcelain"))[1]).filter((line) => line.length > 3).map((line) => line.slice(3));
    const STATE = sync.STATE;
    const state = { ...(await sync.settings()), paused: STATE.paused, conflict: STATE.conflict, error: STATE.error, pushed: STATE.pushed, pulled: STATE.pulled };
    return { git: true, branch, upstream: remote ? `${remote}/${theirs}` : "", remote: remote || "", url,
      ahead, behind, fetched: await fs.isfile(fetched) ? await fs.getmtime(fetched) : 0,
      uncommitted: changed, busy: await sync.busy_explained(), mode: await S.history.mode(), sync: state, library: S.deck.HOME,
      own: mine ? sync.OWN : "" };
  };

  /** What the editor's save status says about the upstream, asked of git here only (never the network): whether
   *  there is one, how many versions it has not got, when this server last sent some (0: not since it started), and
   *  what is wrong ("problem", "" when nothing). The page asks this after a save and while something waits. */
  sync.brief = async () => {
    const [remote] = await sync.upstream();
    if (!remote) return { upstream: false };
    const [known, out] = await sync.git("rev-list", "--count", "@{u}..HEAD");
    const STATE = sync.STATE;
    return { upstream: true, ahead: known && /^\d+$/.test(out.trim()) ? parseInt(out.trim(), 10) : 0, pushed: STATE.pushed,
      problem: STATE.error, paused: STATE.paused, auto: (await sync.settings()).auto };  // (not "error": the page's get() takes that for a failed request)
  };

  /** Sync now, the save status's button: what the upstream has is brought in, then what it lacks is sent. */
  sync.now = async () => {
    const got = await sync.pull();
    if (!got.ok) return { ...got, brief: await sync.brief() };
    const sent = (await sync.unpushed()).length ? await sync.push() : { ok: true, error: "" };
    return { ...sent, brief: await sync.brief() };
  };

  // ---------------------------------------------------------------- upstream
  /** Whether the upstream (or `url`) answers: {"ok", "error"}. */
  sync.test = async (url = null) => {
    if (await sync.own()) return { ok: false, error: sync.OWN };
    const target = url || (await sync.git("remote", "get-url", (await sync.upstream())[0] || "origin"))[1].trim();
    if (!target) return { ok: false, error: "No upstream is set." };
    const [known, out] = await sync.git("ls-remote", "--heads", target);
    return { ok: known, error: known ? "" : sync.plain_error(out) };
  };

  /** The library's upstream, set from the panel: tested first, then the remote "origin" (made or
   *  changed), and the first push with tracking. {"ok", "error", "status"}.
   *  (Here the test never passes: its answer says there is no git repository.) */
  sync.set_upstream = async (url) => {
    url = (url || "").trim();
    sync.wake();
    if (await sync.own()) return { ok: false, error: sync.OWN };
    if (!url) return { ok: false, error: "Say where the upstream is (an address, or a folder on this computer)." };
    const tried = await sync.test(url);
    if (!tried.ok) return tried;
    const has = (await sync.git("remote", "get-url", "origin"))[0];
    let [known, out] = await sync.git("remote", has ? "set-url" : "add", "origin", url);
    if (!known) return { ok: false, error: sync.plain_error(out) };
    await S.history.close_all("before the first push");
    const branch = (await sync.git("rev-parse", "--abbrev-ref", "HEAD"))[1].trim();
    [known, out] = await sync.git("push", "-u", "origin", `HEAD:refs/heads/${branch}`);
    if (!known) return { ok: false, error: sync.plain_error(out), status: await sync.status() };
    await sync.git("fetch", "origin");
    sync.STATE.pushed = py.time();
    sync.STATE.error = "";
    return { ok: true, error: "", status: await sync.status() };
  };

  // ---------------------------------------------------------------- push and pull
  sync.fetch = async () => {
    const [remote] = await sync.upstream();
    if (!remote) return { ok: false, error: "No upstream is set." };
    const [known, out] = await sync.git("fetch", remote);
    return { ok: known, error: known ? "" : sync.plain_error(out) };
  };

  sync.push = async () => {
    sync.wake();
    const [remote] = await sync.upstream();
    if (!remote) return { ok: false, error: "No upstream is set: set one first." };
    if (await S.deck.git_busy(S.deck.HOME)) return { ok: false, error: await sync.busy_explained() };
    await S.history.close_all("before a push");
    const [known, out] = await sync.git("push");
    if (known) { sync.STATE.pushed = py.time(); sync.STATE.error = ""; }
    else sync.STATE.error = sync.plain_error(out);
    return { ok: known, error: known ? "" : sync.plain_error(out) };
  };

  /** The local commits the upstream has not: [[sha, it is the tool's automatic one]]. */
  sync.unpushed = async () => {
    const [known, out] = await sync.git("log", "--format=%H%x1f%(trailers:key=Slide-Deck,valueonly,separator=%x2C)", "@{u}..HEAD");
    return known ? lines(out).filter((line) => line.trim()).map((line) => [line.split("\x1f")[0], (line.split("\x1f").concat([""]))[1].includes("auto")]) : [];
  };

  /** Brings the upstream's commits in (fetch, then rebase or merge: see the top of sync.py).
   *  (Without an upstream, which is always here, it says so; what came after is not carried over.) */
  sync.pull = async () => {
    sync.wake();
    const [remote] = await sync.upstream();
    if (!remote) return { ok: false, error: "No upstream is set." };
    // (not reached without git: the fetch, the look for conflicts, the rebase or merge)
    return { ok: false, error: "Syncing is not in the browser version yet." };
  };

  /** The paused pull, done with the user's choice per file: {"<file>": "mine" | "theirs"}.
   *  (Nothing is ever paused here, so nothing waits; what came after is not carried over.) */
  sync.resolve = async (choices) => {  // eslint-disable-line no-unused-vars
    sync.wake();
    const conflict = sync.STATE.conflict;
    if (!conflict) return { ok: false, error: "Nothing is waiting to be resolved." };
    // (not reached without git: the merge with the choices)
    return { ok: false, error: "Syncing is not in the browser version yet." };
  };

  /** Syncing again after a pause, the conflict left to the next pull. */
  sync.go_on = () => {
    Object.assign(sync.STATE, { paused: false, conflict: null, resting: null });
    return { ok: true };
  };

  // ---------------------------------------------------------------- the commit list
  /** The library's commits, newest first: {"id", "short", "time", "subject", "auto", "pushed",
   *  "items": [{"kind", "id", "path", "file", "title"}]}. what: all, manual, slide (value: a slide's key or id),
   *  presentation (value: its name).
   *  (Here: a slide or a presentation that is not there is refused as in Python, and the list is empty, as
   *  where git log does not answer. Reading git's log into the list is not carried over.) */
  sync.log = async (what = "all", value = "", n = 200) => {
    let paths = [];
    const top = await sync.top();
    if (what === "slide" && value) {
      const key = await S.deck.key_of(value);
      const folder = py.path.dirname(await S.deck.slide_path(key));
      paths = ["--", top ? py.path.relpath(folder, top) : folder];
    } else if (what === "presentation" && value) {
      const file = await S.deck.presentation_path(value);
      paths = ["--", top ? py.path.relpath(file, top) : file];
    }
    const [known] = await sync.git("log", `-${Math.trunc(n)}`, "--name-only", "--format=%x1e%H%x1f%h%x1f%at%x1f%s%x1f%(trailers:key=Slide-Deck,valueonly,separator=%x2C)%x1f%b%x1d", ...paths);
    if (!known) return [];
    return [];  // (not reached without git)
  };

  /** A slide or a presentation as it was in `commit`, written back as a new commit (never a
   *  rewrite). kind: "slide" (ident: its key or id) or "presentation" (ident: its name).
   *  (Here no version can be read: the answer is Python's for a commit that has no such file. Python named the
   *  file from the folder the server was started in when there was no repository; here from the library.) */
  sync.restore = async (commit, kind, ident) => {
    if (!/^[0-9a-f]{4,40}$/.test(commit || "")) return { ok: false, error: "Which version? (a commit id)" };
    let key, path;
    if (kind === "slide") {
      key = await S.deck.key_of(ident);
      path = await S.deck.slide_path(key);
    } else if (kind === "presentation") {
      path = await S.deck.presentation_path(ident);
    } else {
      return { ok: false, error: "Only a slide or a presentation can be restored here." };
    }
    const relative = py.path.relpath(path, (await sync.top()) || S.deck.HOME);
    const [known, text] = await sync.git("show", `${commit}:${relative}`);
    if (!known) return { ok: false, error: `That version has no ${relative} (it was made before the file was there, or under another name).` };
    await S.places.write_atomic(path, text);
    const short = (await sync.git("rev-parse", "--short", commit))[1].trim();
    const items = kind === "slide" ? [await S.history.slide_item(key)] : [await S.history.pres_item(ident)];
    const why = await S.history.commit_now([path], items, "restore", `to ${short}`);
    return { ok: !why, error: why, history: why };
  };

  // ---------------------------------------------------------------- syncing by itself
  /** The watcher tries again at its next turn (a setting changed, or the user pressed a button).
   *  (no thread here: there is no watcher; the mark is kept as Python kept it.) */
  sync.wake = () => {
    sync.STATE.resting = null;
  };

  /** One turn of the watcher. Nothing while paused, without an upstream, with auto-sync off, or while git is busy:
   *  here there is never an upstream, so a turn does nothing. */
  sync.tick = async (now = null) => {  // eslint-disable-line no-unused-vars
    const config = await sync.settings();
    const [remote] = await sync.upstream();
    if (!config.auto || !remote || sync.STATE.paused || await S.deck.git_busy(S.deck.HOME)) return "";
    return "";  // (not reached without git: the fetch, pull and push of a turn)
  };

  /** (no thread here: Python's loop called tick() every `period` seconds; nothing is started.) */
  sync.start = (period = 5.0) => {};  // eslint-disable-line no-unused-vars
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over (all of it git at work, reached only with an upstream; it gets a browser-native home later):
// conflicts, in_the_way, abort, here_now, rest; what pull() did after "No upstream is set" (fetch, the look for
// conflicts, rebase or merge, the after_pull hooks), what resolve() did with a conflict waiting, what log() made of
// git's output, what tick() did with an upstream; the watcher's thread (start); STATE's lock; git()'s timeout and
// its environment (no password asked for).
