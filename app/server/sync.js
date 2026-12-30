// sync.py carried over: the library's git as the History panel shows it (5e, 2026-12-01): status, the upstream, push
// and pull, the commit list, restoring, and syncing by itself.
//
// Setting an upstream is the opt-in to syncing: with one, and with auto-sync on (library.json
// "sync": {"auto": true, "interval": 5}, the default), the tool fetches every `interval` minutes
// and pushes a minute after the last commit (SLIDE_DECK_PUSH_DELAY seconds, batched: several commits
// in that minute are one push). Off, the panel has Push and Pull buttons. The tool pushes only to
// the upstream the user set, and only while auto-sync is on or when Push is pressed.
//
// Pulling brings the upstream's commits in. When every local commit not yet pushed is one of the
// tool's automatic ones (trailer "Slide-Deck: auto"), they are rebased onto the upstream, so the
// history stays a line and nobody's own commit is ever rewritten. When any is the user's own, it is
// a merge, which rewrites nothing. A pull that would conflict is never resolved silently: it is
// tried first without touching anything (git merge-tree), and if it conflicts, syncing pauses, the
// local work stays committed as it is, and the panel lists the files with "keep mine" or "take
// theirs" for each.
//
// (Here git is app/server/git.js and the other copy is a repository on GitHub, reached through its web API
// (app/server/github.js): the only kind of upstream a browser can talk to. Every function is Python's and runs the
// git commands Python ran. What differs is marked "(here: …)": GitHub's words are said as they are; an address may
// be written owner/repository; a repository that already has commits of its own is joined with the library instead
// of being refused; and there is no thread, so the watcher's turn (tick) is taken when a page asks how syncing
// stands (kick), one piece of syncing at a time (alone).)
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const sync = S.sync = S.sync || {};

  /** text.splitlines() */
  const lines = (text) => { const out = String(text).split(/\r\n|\r|\n/); if (out.length && out[out.length - 1] === "") out.pop(); return out; };

  // (In memory only: a worker that the browser stops starts again with these, as a server started again did. A
  // conflict that was waiting is found again by the next pull. `thread`: the watcher's turn under way; `kicked`: when it was last begun.)
  sync.STATE = { paused: false, conflict: null, error: "", pushed: 0.0, pulled: 0.0, thread: null, after_pull: [], resting: null, kicked: 0.0 };
  Object.defineProperty(sync, "PUSH_DELAY", { get: () => Number((S.env || {}).SLIDE_DECK_PUSH_DELAY || "60"), enumerable: true, configurable: true });
  sync.AUTO = "Slide-Deck: auto";

  sync.top = async () => S.deck.top_of(S.deck.HOME);

  /** git in the library; [it worked, its output or its error]. Never asks for a password: a
   *  remote that wants one fails at once, with a plain error.
   *  (Python's deck.git(…, either=True): when git fails, its error, or with none, what it printed.) */
  sync.git = async (...arguments_) => {
    const where = await sync.top();
    if (!where) return [false, S.deck.NO_GIT];
    const done = await S.git.exec(where, ...arguments_);
    return [done.status === 0, (done.status === 0 ? done.stdout : done.stderr || done.stdout).replace(/\r\n?/g, "\n")];
  };

  /** A git error as a sentence a person can act on. */
  sync.plain_error = (text) => {
    // (here: what GitHub's web API refused is a sentence already (github.js): it is said as it is.)
    const told = /(?:^|\n)fatal: GitHub: ([^\n]+)/.exec(text || "");
    if (told) return told[1];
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
   *  by hand. Nothing here ever fetches into it, pulls or pushes it. (The hosted tool's folder is no repository: never.) */
  sync.own = async () => {
    const where = await sync.top(), tool = await S.deck.top_of(S.deck.ROOT);
    return !!(where && tool && py.path.normpath(where) === py.path.normpath(tool));
  };

  /** [remote, branch name on it] of the checked-out branch's upstream, or [null, null]: always
   *  none for the tool's own repository, so that nothing below syncs it. */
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
    // (here: `signed_out`, a sign-in with GitHub that ended on this device; `repo`, the repository on GitHub by name (owner/name), and `synced`, when the two were last seen in
    // step: the last push, or since this worker started without one, when GitHub was last looked at (git's own
    // FETCH_HEAD). For the library page's "Backed up to owner/name · when" (Back up to GitHub, 2026-12-27).)
    const got = await sync.git("remote", "get-url", remote), at = got[0] ? S.github.parse(got[1].trim()) : null;
    const fetched = py.path.join(await sync.top(), ".git", "FETCH_HEAD");
    // (here: `due`, in how many seconds the watcher sends what waits: a minute after the last version (0: at its next turn);
    // `busy`, a turn is under way. For "sent in under a minute" beside the count, 2026-12-28.)
    const count = known && /^\d+$/.test(out.trim()) ? parseInt(out.trim(), 10) : 0;
    const newest = count ? parseInt((await sync.git("log", "-1", "--format=%ct"))[1].trim() || "0", 10) || 0 : 0;
    return { upstream: true, ahead: count, pushed: STATE.pushed, due: count ? Math.max(0, Math.ceil(newest + sync.PUSH_DELAY - py.time())) : 0, busy: !!STATE.thread,
      problem: STATE.error, paused: STATE.paused, auto: (await sync.settings()).auto,
      ...(await sync.through(remote)), repo: at ? `${at.owner}/${at.repo}` : "", synced: STATE.pushed || (await fs.isfile(fetched) ? await fs.getmtime(fetched) : 0) };  // (not "error": the page's get() takes that for a failed request)
  };

  /** (here only, 2026-12-30) The account the open library syncs through, for the pages: {account: its id ("" when
   *  none is recorded yet), as: its login, kind, signed_out: its sign-in ended, gone: the recorded account is no
   *  longer on this device, accounts: how many accounts of the service are}. Never asks the network. */
  sync.through = async (remote) => {
    const id = await S.github.recorded(await sync.top(), remote || "origin"), list = await S.github.accounts();
    const found = list.find((a) => a.id === id) || (!id && list.length === 1 ? list[0] : null), said = S.github.describe(found);
    return { account: found ? found.id : "", as: said.login, as_name: said.name, kind: said.kind, signed_out: !!found && said.signed_out, gone: !!id && !found, accounts: list.length };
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
   *  (here: owner/repository is taken for https://github.com/owner/repository. And a repository that has commits
   *  this library has not (one made on GitHub with a README, or another device's library) made Python's first push
   *  fail with "pull first", though nothing could be pulled without an upstream: here the upstream is set all the
   *  same, the two are joined by a pull (a merge, or the conflict to choose in), and then the push is made.) */
  sync.set_upstream = async (url, account = "") => {
    url = (url || "").trim();
    sync.wake();
    if (await sync.own()) return { ok: false, error: sync.OWN };
    if (!url) return { ok: false, error: "Say where the upstream is (an address, or a folder on this computer)." };
    url = S.github.address(url) || url;
    // (here: `account`, the account the page chose the repository as: recorded for the library before anything is
    // asked, so that it is asked as that account; what was recorded before comes back when the address does not answer.)
    const top = await sync.top(), before = account && top ? await S.github.recorded(top) : "";
    if (account && top) {
      if (!(await S.github.account(account))) return { ok: false, error: "That account is not on this device any more." };
      await S.github.record(top, account);
    }
    const tried = await sync.test(url);
    if (!tried.ok) { if (account && top && before && before !== account) await S.github.record(top, before); return tried; }
    if (top) await S.github.identify(top, account || null).catch(() => false);
    const has = (await sync.git("remote", "get-url", "origin"))[0];
    let [known, out] = await sync.git("remote", has ? "set-url" : "add", "origin", url);
    if (!known) return { ok: false, error: sync.plain_error(out) };
    await S.history.close_all("before the first push");
    const branch = (await sync.git("rev-parse", "--abbrev-ref", "HEAD"))[1].trim();
    [known, out] = await sync.git("push", "-u", "origin", `HEAD:refs/heads/${branch}`);
    if (!known && /\[rejected\]/.test(out)) {
      await sync.git("config", `branch.${branch}.remote`, "origin");
      await sync.git("config", `branch.${branch}.merge`, `refs/heads/${branch}`);
      [known, out] = await sync.git("fetch", "origin");
      if (!known) return { ok: false, error: sync.plain_error(out), status: await sync.status() };
      const got = await sync.pull();
      if (!got.ok) return { ...got, status: await sync.status() };
      const sent = await sync.push();
      return { ...sent, status: await sync.status() };
    }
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
    // (here: a library that is read only for this person only fetches: libraries.readonly_for_you.)
    if (await S.libraries.readonly_for_you()) return { ok: false, error: S.libraries.READONLY_SAID + "." };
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

  /** The files a merge of the upstream would conflict in, found without touching anything ([] when none).
   *  (here: --allow-unrelated-histories, so that a repository begun on GitHub can be joined; see set_upstream.) */
  sync.conflicts = async () => {
    const [known, out] = await sync.git("merge-tree", "--write-tree", "--name-only", "--no-messages", "--allow-unrelated-histories", "HEAD", "@{u}");
    if (known) return [];
    const found = lines(out).slice(1).map((line) => line.trim()).filter(Boolean);
    return found.length ? found : ["(the upstream's history and this one cannot be joined)"];
  };

  /** Why a pull or a resolve must not start, or "": changes not yet a version (Manual history keeps
   *  them so; a file edited by hand) in files the upstream changed too. Those would have to be put
   *  aside and back, and putting back can fail and leave them in git's stash. Changes elsewhere are
   *  never touched: a merge leaves them in place, and a rebase puts them back cleanly (2026-12-05). */
  sync.in_the_way = async (again) => {
    let [known, theirs] = await sync.git("diff", "--name-only", "--no-renames", "HEAD...@{u}");
    // (here: two histories with nothing in common have no point where they parted: every file of the upstream is one it "changed".)
    if (!known && !(await sync.git("merge-base", "HEAD", "@{u}"))[0]) [known, theirs] = await sync.git("ls-tree", "-r", "--name-only", "@{u}");
    const [seen, mine] = await sync.git("diff", "--name-only", "--no-renames", "HEAD");
    const [listed, fresh] = await sync.git("ls-files", "--others", "--exclude-standard");
    const marked = await sync.git("diff", "--cached", "--name-only", "--no-renames", "HEAD");
    if (!(known && seen && listed && marked[0])) return sync.plain_error(!known ? theirs : !seen ? mine : !listed ? fresh : marked[1]);
    if (marked[1].trim()) {  // (git add by hand: a merge would refuse, and a rebase would unmark them)
      return `Some changes here are marked for a commit but not committed (${marked[1].split(/\s+/).filter(Boolean).join(", ")}): nothing was changed.`
        + ` Commit them in a terminal first (or unmark them), then ${again}.`;
    }
    const here = new Set(mine.split("\n").concat(fresh.split("\n")));
    const both = py.sorted([...new Set(theirs.split("\n"))].filter((name) => name && here.has(name)));
    if (!both.length) return "";
    return `Some changes here are not yet a version, in files the upstream changed too (${both.join(", ")}): nothing was changed.`
      + ` Make them a version first (Save version, or commit them in a terminal), then ${again}.`;
  };

  /** A merge or rebase given up: `git <what> --abort`, tried again for a few seconds while another git
   *  holds the library a moment, so that it is not left half done (a rebase's put-aside changes with it).
   *  "" when given up, else what is left half done, in words. */
  sync.abort = async (what) => {
    for (let i = 0; i < 15; i++) {
      await sync.git(what, "--abort");
      if (!(await S.deck.git_busy(S.deck.HOME))) return "";
      await py.sleep(0.2);
    }
    return sync.busy_explained();
  };

  /** The hooks of a pull that brought something in. (Python's caches of the library are kept by fs.generation here,
   *  which every written file changes: nothing to forget.) */
  const after_pull = async () => {
    for (const hook of sync.STATE.after_pull) {
      try { await hook(); } catch (e) { /* (a hook never stops a pull) */ }
    }
  };

  /** Brings the upstream's commits in (fetch, then rebase or merge: see the top of this file).
   *  A conflict pauses syncing and is said, never resolved here. Changes not yet a version stay in the
   *  working tree as they are: in files the upstream changed too, nothing is pulled (in_the_way). */
  sync.pull = async () => {
    sync.wake();
    const STATE = sync.STATE;
    const [remote] = await sync.upstream();
    if (!remote) return { ok: false, error: "No upstream is set." };
    if (await S.deck.git_busy(S.deck.HOME)) return { ok: false, error: await sync.busy_explained() };
    await S.history.close_all("before a pull");
    const fetched = await sync.fetch();
    if (!fetched.ok) return fetched;
    const behind = parseInt((await sync.git("rev-list", "--count", "HEAD..@{u}"))[1].trim() || "0", 10) || 0;
    if (!behind) return { ok: true, error: "", how: "nothing to bring in" };
    const clash = await sync.conflicts();
    if (clash.length) {
      STATE.paused = true;
      STATE.conflict = { files: clash, upstream: (await sync.git("rev-parse", "--short", "@{u}"))[1].trim(), at: py.time() };
      return { ok: false, error: "The upstream changed the same lines as this library: syncing is paused until you choose, file by file.", conflict: STATE.conflict };
    }
    const why = await sync.in_the_way("pull again");
    if (why) {
      STATE.error = why;
      return { ok: false, error: why };
    }
    const mine = await sync.unpushed();
    let how, known, out;
    if (mine.length && mine.every(([, auto]) => auto)) {
      how = "rebase";  // (a rebase wants no changes about: the others are put aside and back, cleanly, as none is in a file it changes)
      [known, out] = await sync.git("rebase", "--autostash", "@{u}");
    } else {
      how = "merge";  // (no --autostash: a merge leaves changes in other files where they are)
      [known, out] = await sync.git("merge", "--no-edit", "--allow-unrelated-histories", "-m", `Merge the upstream into this library (sync)\n\n${sync.AUTO}`, "@{u}");
    }
    const error = known ? "" : await sync.abort(how) || sync.plain_error(out);
    if (known) STATE.pulled = py.time();
    STATE.error = error;
    if (known) await after_pull();
    return { ok: known, error, how };
  };

  /** The paused pull, done with the user's choice per file: {"<file>": "mine" | "theirs"}. One
   *  merge commit that says what was kept; syncing goes on. */
  sync.resolve = async (choices) => {
    sync.wake();
    const STATE = sync.STATE, conflict = STATE.conflict;
    if (!conflict) return { ok: false, error: "Nothing is waiting to be resolved." };
    const files = conflict.files;
    const missing = files.filter((f) => !["mine", "theirs"].includes(choices[f]));
    if (missing.length) return { ok: false, error: "Choose mine or theirs for: " + missing.join(", ") };
    await S.history.close_all("before resolving");
    const why = await sync.in_the_way("choose again");
    if (why) return { ok: false, error: why };
    // Every step's answer is looked at: a step that failed (another git at work in the library a moment)
    // must not end in a commit of the file with git's conflict marks in it, nor in "nothing to commit".
    // No --autostash: changes not yet a version are in other files (in_the_way), and stay where they are.
    let [known, out] = await sync.git("merge", "--no-commit", "--no-ff", "--allow-unrelated-histories", "@{u}");
    if (!(await sync.git("rev-parse", "-q", "--verify", "MERGE_HEAD"))[0]) {  // (a merge that conflicts fails too, but has begun)
      return { ok: false, error: sync.plain_error(out) };
    }
    for (const file of files) {
      // The side chosen has the file: it is taken; it has none (that side deleted it): it goes.
      if ((await sync.git("cat-file", "-e", `${choices[file] === "mine" ? "HEAD" : "MERGE_HEAD"}:${file}`))[0]) {
        [known, out] = await sync.git("checkout", choices[file] === "mine" ? "--ours" : "--theirs", "--", file);
        if (known) [known, out] = await sync.git("add", "--", file);
      } else {
        [known, out] = await sync.git("rm", "-q", "--ignore-unmatch", "--", file);
      }
      if (!known) return { ok: false, error: await sync.abort("merge") || sync.plain_error(out) };
    }
    const said = files.map((f) => `${f}: ${choices[f] === "mine" ? "mine" : "theirs"}`).join(", ");
    [known, out] = await sync.git("commit", "--no-edit", "-m", `Merge the upstream into this library, choosing per file\n\n${said}\n\n${sync.AUTO}`);
    if (!known) return { ok: false, error: await sync.abort("merge") || sync.plain_error(out) };
    STATE.paused = false;
    STATE.conflict = null;
    STATE.pulled = py.time();
    await after_pull();
    return { ok: true, error: "", status: await sync.status() };
  };

  /** Syncing again after a pause, the conflict left to the next pull. */
  sync.go_on = () => {
    Object.assign(sync.STATE, { paused: false, conflict: null, resting: null });
    return { ok: true };
  };

  // ---------------------------------------------------------------- the commit list
  /** The library's commits, newest first: {"id", "short", "time", "subject", "auto", "pushed",
   *  "items": [{"kind", "id", "path", "file", "title"}]}. what: all, manual, slide (value: a slide's key or id),
   *  presentation (value: its name). */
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
    const [known, out] = await sync.git("log", `-${Math.trunc(n)}`, "--name-only", "--format=%x1e%H%x1f%h%x1f%at%x1f%s%x1f%(trailers:key=Slide-Deck,valueonly,separator=%x2C)%x1f%b%x1d", ...paths);
    if (!known) return [];
    const [remote] = await sync.upstream();
    const waiting = new Set(remote ? (await sync.unpushed()).map(([sha]) => sha) : []);
    const by_folder = new Map();
    for (const s of await S.deck.all_slides()) by_folder.set(await S.deck.folder_of(s), s);
    const named = new Map();
    /** What the panel shows for a slide or a presentation: its title, never its id (cohesion audit 8). */
    const title_of = async (kind, key) => {
      const k = kind + "\0" + key;
      if (!named.has(k)) {
        try {
          named.set(k, kind === "slide" ? await S.deck.slide_title(await S.deck.read_slide(key), await S.deck.users_of(key)) : ((await S.deck.load(key)).title || ""));
        } catch (e) {  // (a file gone since: the id stands in. Python: except Exception)
          if (!(e instanceof S.PyError)) throw e;
          named.set(k, "");
        }
      }
      return named.get(k);
    };
    const out_list = [];
    for (const block of out.split("\x1e").slice(1)) {
      const cut = block.indexOf("\x1d"), head = cut < 0 ? block : block.slice(0, cut), names = cut < 0 ? "" : block.slice(cut + 1);
      const fields = [];
      let rest = head;
      for (let i = 0; i < 5 && rest.includes("\x1f"); i++) { fields.push(rest.slice(0, rest.indexOf("\x1f"))); rest = rest.slice(rest.indexOf("\x1f") + 1); }  // head.split("\x1f", 5)
      fields.push(rest);
      const [sha, short, at, subject, trailer, text] = fields.concat(["", "", "", "", "", ""]).slice(0, 6);
      // The readable part is the body's first line (the tool's own: the title; one's own: what one wrote, often nothing).
      const first = lines(text).find((line) => line.trim() && !line.startsWith("Slide-Deck"));
      const title = first === undefined ? "" : first.trim();
      const auto = trailer.includes("auto");
      if (what === "manual" && auto) continue;
      const items = [];
      for (const name of lines(names).map((line) => line.trim()).filter(Boolean)) {
        const parts = name.split("/");
        if (parts[0] === "slides" && parts.length >= 4) {
          const folder = parts.slice(1, 3).join("/");
          const slide = by_folder.has(folder) ? by_folder.get(folder) : null;
          items.push({ kind: "slide", id: slide ? await S.deck.id_of(slide) : folder, path: slide || "", file: name, title: slide ? await title_of("slide", slide) : "" });
        } else if (parts[0] === "presentations" && name.endsWith(".json")) {
          const talk = parts.length >= 3 ? parts[1] : parts[parts.length - 1].slice(0, -5);
          items.push({ kind: "presentation", id: await S.deck.presentation_id(talk), path: talk, file: name, title: await title_of("presentation", talk) });
        }
      }
      const seen = new Set(), unique = [];
      for (const item of items) {
        const k = item.kind + "\0" + item.id;
        if (!seen.has(k)) { seen.add(k); unique.push(item); }
      }
      out_list.push({ id: sha, short, time: parseInt(at || "0", 10), subject, title: auto ? title : "", auto, pushed: !!remote && !waiting.has(sha), items: unique });
    }
    return out_list;
  };

  /** A slide or a presentation as it was in `commit`, written back as a new commit (never a
   *  rewrite). kind: "slide" (ident: its key or id) or "presentation" (ident: its name).
   *  (Python named the file from the folder the server was started in when there was no repository; here from
   *  the library.) */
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
  /** What a refused or failed pull could depend on here, found without the network: the last version
   *  and the changes not yet one. */
  sync.here_now = async () => [(await sync.git("rev-parse", "HEAD"))[1].trim(), (await sync.git("status", "--porcelain"))[1]];

  /** The watcher tries again at its next turn (a setting changed, or the user pressed a button). */
  sync.wake = () => {
    sync.STATE.resting = null;
  };

  /** The watcher rests from `now` after a fetch, pull or push that failed, the error shown (`said`). → the error */
  sync.rest = async (now, error, said = true) => {
    if (said) sync.STATE.error = error;
    sync.STATE.resting = { at: now, here: await sync.here_now(), error };
    return error;
  };

  /** One turn of the watcher: fetch every `interval` minutes, pull what came, and push a minute
   *  after the last commit. Nothing while paused, without an upstream, with auto-sync off, or while
   *  git is busy. After a fetch, pull or push that was refused or failed it rests (nothing by itself)
   *  until a new version or change here, a setting, a button, or `interval` minutes, the error still said. */
  sync.tick = async (now = null) => {
    now = now || py.time();
    const STATE = sync.STATE, config = await sync.settings();
    const [remote] = await sync.upstream();
    const paused = STATE.paused, resting = STATE.resting;
    if (!config.auto || !remote || paused || await S.deck.git_busy(S.deck.HOME)) return "";
    if (resting && now - resting.at < config.interval * 60 && py.cmp(resting.here, await sync.here_now()) === 0) return STATE.error;
    const where = await sync.top();
    const fetched = py.path.join(where, ".git", "FETCH_HEAD");
    const last_fetch = await fs.isfile(fetched) ? await fs.getmtime(fetched) : 0;
    const counted = async () => {
      const [known, counts] = await sync.git("rev-list", "--left-right", "--count", "HEAD...@{u}");
      const found = counts.split(/\s+/).filter(Boolean);
      return known && found.length ? found.slice(0, 2).map((n) => parseInt(n, 10)) : [0, 0];
    };
    let [ahead, behind] = await counted();
    const last_commit = parseInt((await sync.git("log", "-1", "--format=%ct"))[1].trim() || "0", 10) || 0;
    if (now - last_fetch > config.interval * 60 || (ahead && now - last_commit > sync.PUSH_DELAY)) {
      let done = await sync.fetch();
      if (!done.ok) return sync.rest(now, done.error);
      await sync.rights();  // (here: whether this device may still push to it, asked with the fetch)  // (no network: a failed fetch leaves FETCH_HEAD's time, so every turn would try again)
      // (reached again: what the rest said, when it was that, is over)
      if (resting && STATE.error === resting.error) STATE.error = "";
      STATE.resting = null;
      [ahead, behind] = await counted();
      if (behind) {
        done = await sync.pull();
        if (!done.ok) return sync.rest(now, done.error, !done.conflict);  // (a conflict pauses instead, and the panel says it its own way)
      }
    }
    if (ahead && now - last_commit > sync.PUSH_DELAY && !(await S.libraries.readonly_for_you())) {
      const done = await sync.push();
      return done.ok ? "" : sync.rest(now, done.error);
    }
    return "";
  };

  /** (here only) An added library's right to push, asked of GitHub again (libraries.info "readonly"): with a fetch,
   *  never with every request. A library made on this device is not asked about. */
  sync.rights = async () => {
    const found = await S.libraries.info(S.deck.HOME);
    if (!Object.keys(found).length) return;
    const got = await sync.git("remote", "get-url", (await sync.upstream())[0] || "origin");
    if (!got[0]) return;
    try { await S.libraries.set_info(S.deck.HOME, { readonly: !(await S.github.may_push(got[1].trim(), await S.github.for_library(await sync.top(), got[1].trim()))), checked: Math.floor(py.time()) }); }
    catch (e) { if (!(e instanceof S.github.Refused)) throw e; }
  };

  /** (no thread here: Python's loop called tick() every `period` seconds. Nothing runs in a browser while no page
   *  asks, so the turn is taken when one does: see kick.) */
  sync.start = (period = 5.0) => {};  // eslint-disable-line no-unused-vars

  // ---- (here only) what stands in for the thread and its lock
  let turn = Promise.resolve();
  /** One piece of syncing at a time: a turn of the watcher and a button pressed in a page never run into each
   *  other's merge. → what `work` returns */
  sync.alone = (work) => {
    const mine = turn.then(work, work);
    turn = mine.catch(() => {});
    return mine;
  };
  /** The watcher's turn, taken when a page asks how syncing stands (the editor's save status: /api/sync/brief, a few
   *  seconds after a save and every 20 s while versions wait; its heartbeat: /api/beat; the History panel:
   *  /api/sync/status), at most every `period` seconds and never two at once. The asker is not kept waiting: the
   *  answer it gets is what is known now. → the turn under way (for the worker to stay awake until it ends), or null. */
  sync.kick = (period = 5.0) => {
    const STATE = sync.STATE, now = py.time();
    if (STATE.thread || now - STATE.kicked < period) return STATE.thread;
    STATE.kicked = now;
    STATE.thread = sync.alone(() => sync.tick()).catch((e) => { STATE.error = String(e && e.message || e); })  // (the watcher never dies; the panel shows the error)
      .then(() => { STATE.thread = null; });
    return STATE.thread;
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: the watcher's thread (start: see kick), STATE's lock (see alone), git()'s timeout and its
// environment (no password is ever asked for here: the token is on the device or it is not).
