// history.py carried over (Python's other files import it as `versions`): the library's version history as
// the server keeps it (5d, 2026-12-01).
//
// The editor writes every change to disk at once; git gets one commit per *entry*, never amended. An entry is a
// visit to a slide, or a run of changes to an outline, named by the page. The server owns it: it is committed
// when it closes,
//
// - when the page says so (leaving the slide, Ctrl+S "Save version", the page closing),
// - when the page goes silent (its heartbeat stops for SILENT seconds: a browser killed, a laptop shut),
// - after the idle gap or at the cap (the preferences editor.autosave.idle and .cap, in minutes),
// - when the server stops, and when it starts (what a crash left: the open entries are journaled
//   in .cache/entries-<n>.json, so the next start commits what is on disk).
//
// Single actions (a new slide, a move, a theme saved) are entries that open and close at once.
//
// The history mode is the library's (library.json "history": "automatic" or "manual", mirrored
// in Preferences → History). Automatic asks nothing: it commits only the files the tool wrote
// (`git commit --only`), so nothing else staged or changed is swept in, never amends, squashes,
// rebases or pushes, and marks its commits by their subject (subject() below) and the trailer
// "Slide-Deck: auto". Manual writes to disk only: "Save version…" (or Ctrl+S) commits the changed
// files of slides/, presentations/, themes/ and layouts/ with the user's own message. Switching from
// Manual to Automatic commits what manual mode left as one automatic entry; from Automatic to
// Manual, the open entries are committed first. Nothing is ever rewritten.
//
// (In the browser there is no git: deck.git always answers [false, …], deck.top_of null and deck.record
// deck.NO_GIT, so everything here behaves as on a computer without git. The entries are still kept, journaled,
// swept and closed, and the messages still built: the browser-native history that comes later takes them from
// here. ENTRIES is in memory only: a service worker that is stopped loses it, and the journal file is what the
// next start() recovers, closing what was open.)
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const history = S.history = S.history || {};

  // ---- Python's ways, for this file only ----
  /** " ".join(text.split()) */
  const one_line = (text) => String(text).split(/\s+/).filter(Boolean).join(" ");
  /** list(dict.fromkeys(items)): each once, the first place kept (items compared as JSON: tuples and words). */
  const unique = (items) => { const seen = new Set(), out = []; for (const i of items) { const k = JSON.stringify(i); if (!seen.has(k)) { seen.add(k); out.push(i); } } return out; };
  /** float(x or 0): a number, or a number written as text; ValueError otherwise. */
  const float = (x) => {
    if (typeof x === "number") return x;
    if (!x) return 0;
    if (x === true) return 1;
    const n = typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
    if (Number.isNaN(n)) throw new S.ValueError(`could not convert string to float: '${x}'`);
    return n;
  };
  const W = "\\p{L}\\p{N}_";  // \w, in any language
  const count = (text, pattern) => (text.match(pattern) || []).length;

  history.TRAILER = "Slide-Deck: auto";
  // seconds without a heartbeat before an entry closes (S.env.SLIDE_DECK_SILENT; read where it is used, since
  // the host fills S.env after this file loads)
  Object.defineProperty(history, "SILENT", { get: () => float((S.env || {}).SLIDE_DECK_SILENT || "12"), enumerable: true, configurable: true });
  history.KINDS = ["slide", "pres", "theme", "layout", "lib"];
  history.ACTIONS = ["new", "edit", "delete", "move", "rename", "restore", "reorder"];
  // (LOCK: locks go away.)
  // entry id -> {"paths": [...], "items": [[kind, id, title]], "action", "detail", "began", "last", "beat"}
  // (a Map: an entry's id is the page's word and may look like a number; in memory only, see the top of this file)
  history.ENTRIES = new Map();
  // What stands in for the server's process id in the journal's name: there is one worker, and whatever journal
  // is there when it starts was left by one that is gone.
  history.PID = 0;

  // ---------------------------------------------------------------- the subject of an automatic commit
  history.cut = (text, n = 40) => {
    text = one_line(text === null || text === undefined || text === false || text === 0 ? "" : text);
    const chars = Array.from(text);
    return chars.length <= n ? text : chars.slice(0, n - 1).join("").replace(/\s+$/, "") + "…";
  };

  /** The one place a commit's subject is made (Benjamin's format, 2026-12-01; a change of format
   *  is a change here only): short and machine-like, the readable part in the body (message()).
   *  items: [[kind, id, title]], kind one of KINDS, action one of ACTIONS.
   *
   *      auto slide/quiet-otter: edit
   *      auto pres/brave-lynx: reorder
   *      auto slides: edit ×4
   */
  history.subject = (items, action, detail = "") => {  // eslint-disable-line no-unused-vars
    items = unique(items.map((i) => [...i]));
    if (items.length === 1) {
      const [kind, ident] = items[0];
      return `auto ${kind}/${ident}: ${action}`;
    }
    const kinds = new Set(items.map(([kind]) => kind));
    const kind = kinds.size === 1 ? [...kinds][0] + "s" : "lib";
    return `auto ${kind}: ${action} ×${items.length}`;
  };

  /** The readable part, for a person and for the History panel (its first line is the title shown):
   *  one item: its title, then what changed ("text, +img"); several: a line each, "id  title  (what)". */
  history.body = (items, detail = "") => {
    items = unique(items.map((i) => [...i]));
    if (items.length === 1) return history.cut(items[0][2] || items[0][1], 72) + (detail ? "\n" + detail : "");
    return items.map(([, ident, title], k) => `${ident}  ${history.cut(title || ident, 60)}` + (detail && k === 0 ? `  (${detail})` : "")).join("\n");
  };

  /** The whole message: the subject, the readable body, the trailer. */
  history.message = (items, action, detail = "") => history.subject(items, action) + "\n\n" + history.body(items, detail) + "\n\n" + history.TRAILER;

  /** A layout's label ("Two columns"), from its file; the name when it has none. */
  history.layout_label = async (name) => {
    for (const where of [py.path.join(S.deck.HOME, "layouts"), py.path.join(S.deck.APP, "theme", "layouts")]) {
      try {
        const found = py.json_loads(await fs.read_text(py.path.join(where, name + ".json")));
        return found.label || name;
      } catch (e) {
        if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
        continue;
      }
    }
    return name;
  };

  /** What a person would call the slide (RELAY, 2026-12-01; never generated): its name as every page shows it
   *  (deck.slide_title: its own, data-name, else its first heading, else its first words), else its layout's
   *  label ("Picture slide"), which says more in a history than "Untitled". */
  history.human_title = async (text) => {
    const said = S.deck.name_in(text || "") || S.deck.default_title(text || "");
    if (said) return said;
    const layout = await S.deck.layout_of(text);
    return layout ? (await history.layout_label(layout)) + " slide" : "Plain slide";
  };

  history.TAGS = [["img", "img"], ["video", "video"], ["youtube-video", "video"], ["table", "table"], ["svg", "shape"], ["pre", "code"]];

  /** A short word on what changed, read off the two texts (slides are one element per line):
   *  "text", "+img", "−table", "layout → two-col", "notes", "slide notes". "" when unsure. */
  history.what_changed = async (before, after) => {
    if (before === null || before === undefined || after === null || after === undefined || before === after) return "";
    const said = [];
    const was = await S.deck.layout_of(before), now = await S.deck.layout_of(after);
    if (was !== now) said.push(`layout → ${now || "plain"}`);
    for (const [tag, word] of history.TAGS) {
      const pattern = new RegExp(`<${tag}(?![${W}])`, "giu");
      const a = count(before, pattern), b = count(after, pattern);
      if (b > a) said.push("+" + word);
      else if (b < a) said.push("−" + word);
    }
    const part = (t, cls) => (t.match(new RegExp(`<aside(?![${W}])[^>]*class="[^"]*(?<![${W}-])${cls}(?![${W}-])[^"]*"[^>]*>.*?</aside>`, "gisu")) || []).join("");
    if (part(before, "notes") !== part(after, "notes")) said.push("notes");
    if (part(before, "lecture-notes") !== part(after, "lecture-notes")) said.push("slide notes");
    const strip = (t) => S.deck.plain(t.replace(new RegExp(`<aside(?![${W}]).*?</aside>`, "gisu"), " "));
    if (strip(before) !== strip(after) && !said.length) said.push("text");
    else if (strip(before) !== strip(after)) said.unshift("text");
    return unique(said).join(", ");
  };

  /** [kind, id, title] of a slide, from its key. */
  history.slide_item = async (slide, text = null) => {
    slide = await S.deck.key_of(slide);
    if (text === null || text === undefined) {
      try {
        text = await fs.read_text(await S.deck.slide_path(slide));
      } catch (e) {
        if (!S.is_error(e, [S.OSError, S.DeckError]) || e instanceof S.UnicodeError) throw e;
        text = "";
      }
    }
    return ["slide", (await S.deck.id_of(slide)) || await S.deck.folder_of(slide), text ? await history.human_title(text) : await S.deck.folder_of(slide)];
  };

  /** A file's text as the last commit has it; null when it has none. (No git here: always null.) */
  history.committed_text = async (path) => {
    const top = await S.deck.top_of(await fs.isdir(py.path.dirname(path)) ? py.path.dirname(path) : S.deck.HOME);
    if (!top) return null;
    const relative = py.path.relpath(py.path.normpath(path), py.path.normpath(top));
    const [done, out] = await S.deck.git(top, "show", "HEAD:" + relative);
    return done ? out : null;
  };

  /** What an outline change did, in counts: "3 moved, 1 added, 1 removed" ("" when nothing). */
  history.reorder_detail = (before, after) => {
    const added = after.filter((s) => !before.includes(s)).length;
    const removed = before.filter((s) => !after.includes(s)).length;
    const kept_before = before.filter((s) => after.includes(s));
    const kept_after = after.filter((s) => before.includes(s));
    // Moved: those not on the longest run kept in the same order.
    let best = 0;
    const ends = [];
    const place = new Map(kept_before.map((s, k) => [s, k]));  // (a slide named twice: its last place, as Python's dict)
    for (const s of kept_after) {
      const at = place.get(s);
      let k = 0;
      while (k < ends.length && ends[k] < at) k += 1;  // bisect.bisect_left
      ends.splice(k, 1, at);
      best = Math.max(best, ends.length);
    }
    const moved = kept_after.length - best;
    return [[moved, "moved"], [added, "added"], [removed, "removed"]].filter(([n]) => n).map(([n, word]) => `${n} ${word}`).join(", ");
  };

  /** reorder when only the order or the set of slides changed; edit otherwise (sections, hiding). */
  history.outline_action = (before, after) => JSON.stringify(before) !== JSON.stringify(after) ? "reorder" : "edit";

  /** The history's items for files written: their slides, presentations, themes and layouts. */
  history.items_of = async (paths) => {
    const out = [];
    for (const path of paths) {
      const relative = py.path.relpath(path, S.deck.HOME);
      const parts = relative.split("/");
      if (parts[0] === "slides" && parts.length >= 3) {
        const key = parts.slice(1, 3).join("/") + "/" + S.deck.SLIDE_FILE;
        out.push(await fs.isfile(py.path.join(S.deck.slides_dir(), key)) ? await history.slide_item(key) : ["slide", parts.slice(1, 3).join("/"), parts.slice(1, 3).join("/")]);
      } else if (parts[0] === "presentations" && parts.length >= 3 && relative.endsWith(".json")) {
        out.push(await history.pres_item(parts[1]));  // (presentations/<name>/presentation.json)
      } else if ((parts[0] === "themes" || parts[0] === "layouts") && parts.length >= 2) {
        const name = parts[0] === "layouts" && parts[1].includes(".") ? parts[1].slice(0, parts[1].lastIndexOf(".")) : parts[1];
        out.push([parts[0].slice(0, -1), name, name]);
      }
    }
    const found = unique(out);
    return found.length ? found : [["lib", "library", "files"]];
  };

  /** [kind, id, title] of a presentation: its id (its name before it has one). */
  history.pres_item = async (name) => {
    let title;
    try {
      title = (await S.deck.load(name)).title || name;
    } catch (e) {
      if (!(e instanceof S.DeckError)) throw e;
      title = name;
    }
    return ["pres", await S.deck.presentation_id(name), title];
  };

  // ---------------------------------------------------------------- the mode
  /** "automatic" (the default) or "manual", the library's (library.json "history"). */
  history.mode = async () => {
    const said = (await S.deck.settings()).history;
    return (typeof said === "string" ? said : "").toLowerCase() === "manual" ? "manual" : "automatic";
  };

  /** Switches the library's history mode. Automatic → Manual: the open entries are committed
   *  first. Manual → Automatic: what manual mode left uncommitted is committed as one automatic
   *  entry. Returns {"mode", "history": "" or why nothing was recorded, "committed": [paths]}. */
  history.set_mode = async (wanted) => {
    wanted = wanted === "manual" ? "manual" : "automatic";
    const was = await history.mode();
    const out = { mode: wanted, history: "", committed: [] };
    if (wanted === was) return out;
    if (wanted === "manual") await history.close_all("switched to manual history");
    const written = await S.deck.set_setting("history", wanted);
    if (S.sync && S.sync.as_written) await S.sync.as_written(written);  // ("interval": 5.0 stays as Python wrote it)
    if (wanted === "automatic") {
      const left = await history.uncommitted();
      if (left.length) {
        out.history = await S.deck.record(left, `auto lib: edit\n\nChanges made in manual mode (${left.length} file${left.length !== 1 ? "s" : ""})\n` +
          left.map((p) => py.path.relpath(p, S.deck.HOME)).join("\n") + "\n\n" + history.TRAILER);
        out.committed = left.map((p) => py.path.relpath(p, S.deck.HOME));
      }
    }
    return out;
  };

  /** The library's files the tool keeps that have changes not committed: slides, presentations,
   *  themes, layouts, media.json (never anything else of the repository). (No git here: none.) */
  history.uncommitted = async () => {
    const top = await S.deck.top_of(S.deck.HOME);
    if (!top) return [];
    const places = [];
    for (const p of [S.deck.slides_dir(), S.deck.presentations_dir(), py.path.join(S.deck.HOME, "themes"), py.path.join(S.deck.HOME, "layouts"),
      py.path.join(S.deck.HOME, S.deck.MEDIA)]) if (await fs.exists(p)) places.push(p);
    if (!places.length) return [];
    const [, out] = await S.deck.git(top, "status", "--porcelain", "-z", "--untracked-files=all", "--", ...places);
    const found = [];
    for (const name of S.deck.changed_paths(out)) {
      const p = py.path.join(top, name);
      if (py.path.basename(p) !== S.deck.THUMB_FILE && !(await history.git_ignored(top, p))) found.push(p);
    }
    return found;
  };

  history.git_ignored = async (top, path) => (await S.deck.git(top, "check-ignore", "-q", "--", path))[0];

  /** Manual mode's "Save version…": every changed file the tool keeps, as one commit with the
   *  user's message (no trailer: it is theirs). Returns {"history", "committed"}. */
  history.save_version = async (text) => {
    await history.close_all("a version saved by hand", false);
    const left = await history.uncommitted();
    text = (text || "").trim() || "Saved version";
    if (!left.length) return { history: "", committed: [] };
    const why = await S.deck.record(left, text, true);
    return { history: why, committed: left.map((p) => py.path.relpath(p, S.deck.HOME)) };
  };

  // ---------------------------------------------------------------- the open entries
  /** This server's journal of open entries. Each running server has its own (./slide thumbnails
   *  starts a second one on the same library), and a start recovers only the journals of servers
   *  that are gone. (Here: one worker, named by history.PID; see recover.) */
  history.journal_path = (pid = null) => py.path.join(S.deck.cache_dir(), `entries-${pid === null || pid === undefined ? history.PID : pid}.json`);

  /** Whether the server with that process id still runs. (There are no processes here: a journal on disk was
   *  left by a worker that is gone.) */
  history.alive = (pid) => false;  // eslint-disable-line no-unused-vars

  /** The open entries on disk, so that a crash or kill -9 (here: the browser stopping the worker) loses no
   *  entry; no file while none is open. */
  history.keep_journal = async () => {
    const path = history.journal_path();
    if (!history.ENTRIES.size) {
      try {
        await fs.remove(path);
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
      }
      return;
    }
    // (json.dumps(ENTRIES), written entry by entry: an object would put ids that look like numbers first)
    await S.places.write_atomic(path, "{" + [...history.ENTRIES].map(([entry, made]) => py.json_dumps(entry) + ": " + py.json_dumps(made)).join(", ") + "}");
  };

  /** Files just written for an entry: the entry opens if it is new and its heartbeat restarts.
   *  Nothing is committed now. Returns the entry as the editor's save indicator shows it. */
  history.touch = async (entry, paths, items, action, detail = "") => {
    const now = py.time(), ENTRIES = history.ENTRIES;
    if (!ENTRIES.has(entry)) ENTRIES.set(entry, { paths: [], items: [], action, detail, began: now, last: now, beat: now });
    const made = ENTRIES.get(entry);
    made.paths = [...new Set(made.paths.concat([...paths].filter(Boolean)))];
    made.items = unique(made.items.concat([...items].map((i) => [...i])));
    if (action === "restore" || !["new", "restore"].includes(made.action)) made.action = action;
    if (detail) made.detail = detail;
    made.last = made.beat = now;
    await history.keep_journal();
    return { began: made.began, last: now, open: true, mode: await history.mode() };
  };

  /** The page that edits the entry is still there. */
  history.beat = (entry) => {
    if (history.ENTRIES.has(entry)) {
      history.ENTRIES.get(entry).beat = py.time();
      return true;
    }
    return false;
  };

  /** Commits the entry (in Automatic mode) and forgets it. "" or why nothing was recorded. */
  history.close = async (entry, why = "closed", commit = true) => {  // eslint-disable-line no-unused-vars
    const made = history.ENTRIES.get(entry) || null;
    history.ENTRIES.delete(entry);
    await history.keep_journal();
    if (!made || !commit || await history.mode() === "manual") return "";
    return history.commit_entry(made);
  };

  /** One entry as one commit. Its subject is worked out now, from the files as they are: the
   *  titles as they read now, and for one slide edited, what changed since the last commit. */
  history.commit_entry = async (made) => {
    const paths = made.paths, items = made.items.map((i) => [...i]), action = made.action;
    let detail = "detail" in made ? made.detail : "";
    for (const i of items) {
      if (i[0] !== "slide") continue;
      let where = null;
      for (const p of paths) {
        if (py.path.basename(p) === S.deck.SLIDE_FILE && await S.deck.id_of(await S.deck.key_of(py.path.relpath(p, S.deck.slides_dir()))) === i[1]) { where = p; break; }
      }
      if (where && await fs.isfile(where)) {
        const now = await fs.read_text(where);
        i[2] = await history.human_title(now);
        if (action === "edit" && !detail && items.length === 1) detail = await history.what_changed(await history.committed_text(where), now);
      }
    }
    return S.deck.record(paths, history.message(items, action, detail));
  };

  history.close_all = async (why = "closed", commit = true) => {
    const out = [];
    for (const e of [...history.ENTRIES.keys()]) out.push(await history.close(e, why, commit));
    return out;
  };

  /** A single action (a new slide, a move, a theme saved): an entry that opens and closes at once.
   *  In Manual mode nothing is committed. "" or why nothing was recorded. */
  history.commit_now = async (paths, items, action, detail = "") => {
    if (await history.mode() === "manual") return "";
    return S.deck.record(paths, history.message(items, action, detail));
  };

  /** The idle gap and the cap in force, in seconds (0: none). */
  history.rules = async () => {
    let effective;
    try {
      effective = (await S.prefs.load()).effective;  // (the preferences, as the server has them)
    } catch (e) {  // (Python: except Exception; also when prefs.js is not there)
      effective = {};
    }
    effective = effective || {};
    const idle = float(effective["editor.autosave.idle"] || 0) * 60;
    const cap = float(effective["editor.autosave.cap"] || 0) * 60 || float((await S.deck.settings()).merge_minutes || 0) * 60;
    return [idle, cap];
  };

  /** Closes the entries whose page has gone silent, or that passed the idle gap or the cap. */
  history.sweep = async (now = null) => {
    now = now || py.time();
    const [idle, cap] = await history.rules(), silent = history.SILENT;
    const due = [...history.ENTRIES].filter(([, m]) => now - m.beat > silent || (idle && now - m.last > idle) || (cap && now - m.began > cap)).map(([e]) => e);
    const out = [];
    for (const e of due) out.push(await history.close(e, "due"));
    return out;
  };

  /** At the server's start: what the last run left open (a crash, a kill) is committed as it is on disk.
   *  (Here: every journal there is, this worker's own name too: the worker that wrote it is gone, and this one
   *  has opened no entry yet when start() calls this.) */
  history.recover = async () => {
    const folder = S.deck.cache_dir();
    const found = [];
    for (const name of await fs.isdir(folder) ? py.sorted(await fs.listdir(folder)) : []) {
      const m = /^entries-(\d+)\.json$/.exec(name);
      if (!m || history.alive(Number(m[1]))) continue;
      let left;
      try {
        left = py.json_loads(await fs.read_text(py.path.join(folder, name)));
      } catch (e) {
        if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
        left = {};
      }
      for (const [entry, made] of py.is_dict(left) ? Object.entries(left) : []) {
        if (py.is_dict(made) && Array.isArray(made.paths) && !history.ENTRIES.has(entry)) history.ENTRIES.set(entry, { ...made, beat: 0 });
      }
      found.push(py.path.join(folder, name));
    }
    const done = await history.close_all("left open by the last run");
    for (const path of found) {
      try {
        await fs.remove(path);
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
      }
    }
    return done;
  };

  /** The server's watcher: recover, then sweep every `period` seconds.
   *  (no thread here: recover() is done once, and nothing sweeps by itself. sweep() does one round and stays
   *  callable; routes/history.js calls it when a page's heartbeat comes in, so an entry whose page went silent is
   *  closed the next time any page speaks.) */
  history.start = async (period = 2.0) => {  // eslint-disable-line no-unused-vars
    await history.recover();
  };

  /** For the editor's indicator: whether the entry is open, since when, and the mode. */
  history.state = async (entry = null) => {
    const made = entry ? history.ENTRIES.get(entry) || null : null;
    const [idle, cap] = await history.rules();
    return { mode: await history.mode(), open: !!made, began: made && made.began, last: made && made.last, silent: history.SILENT, idle, cap };
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: LOCK (no threads); the watcher's thread in start() (see there); os.kill in alive() (no
// processes); keep_journal's fsync (a store's write is one step).
