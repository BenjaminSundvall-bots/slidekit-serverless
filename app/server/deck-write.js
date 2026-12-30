// deck.py carried over, third part (S.deck): the history's commit (git's, which is not here), writing slides,
// writing presentations, a library of one's own, checking. The first two parts are deck-core.js and deck-read.js.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const deck = S.deck = S.deck || {};

  // ---- what Python did by itself, for this file only ----
  // What str.strip() and str.split() call whitespace (JavaScript's \s differs by a few characters).
  const WS = "\\t\\n\\v\\f\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const EDGES = new RegExp(`^[${WS}]+|[${WS}]+$`, "g"), SPACES = new RegExp(`[${WS}]+`);
  const strip = (text) => String(text).replace(EDGES, "");                          // str.strip()
  const one_spaced = (text) => String(text).split(SPACES).filter(Boolean).join(" ");  // " ".join(text.split())
  /** str.strip(characters), lstrip and rstrip: those characters off the ends, not whitespace. */
  const strip_of = (text, characters, left = true, right = true) => {
    let a = 0, b = text.length;
    while (left && a < b && characters.includes(text[a])) a++;
    while (right && b > a && characters.includes(text[b - 1])) b--;
    return text.slice(a, b);
  };
  const removeprefix = (text, prefix) => text.startsWith(prefix) ? text.slice(prefix.length) : text;
  const removesuffix = (text, suffix) => suffix && text.endsWith(suffix) ? text.slice(0, text.length - suffix.length) : text;
  /** str.partition(sep): [before, sep, after]; [text, "", ""] without it. */
  const partition = (text, sep) => { const i = text.indexOf(sep); return i < 0 ? [text, "", ""] : [text.slice(0, i), sep, text.slice(i + sep.length)]; };
  /** str.rpartition(sep): [before, sep, after]; ["", "", text] without it. */
  const rpartition = (text, sep) => { const i = text.lastIndexOf(sep); return i < 0 ? ["", "", text] : [text.slice(0, i), sep, text.slice(i + sep.length)]; };
  /** str.split(sep, most): at most `most` cuts, the rest whole (JavaScript's limit drops the rest). */
  const split_most = (text, sep, most) => {
    const out = [];
    let at = 0;
    for (let i = text.indexOf(sep); i >= 0 && out.length < most; i = text.indexOf(sep, at)) { out.push(text.slice(at, i)); at = i + sep.length; }
    out.push(text.slice(at));
    return out;
  };
  /** str.splitlines(). */
  const splitlines = (text) => { const out = text.split(/\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/); if (out[out.length - 1] === "") out.pop(); return out; };
  /** text[:n], counting characters as Python does. */
  const first_chars = (text, n) => text.length <= n ? text : Array.from(text).slice(0, n).join("");
  const count = (text, piece) => text.split(piece).length - 1;
  /** str(value) in a message: None for nothing. */
  const str = (v) => typeof v === "string" ? v : v === null || v === undefined ? "None" : v === true ? "True" : v === false ? "False" : String(v);
  /** dict.get(key) on a table another file made (an object or a Map), `key in table`, and its keys. */
  const lookup = (table, key) => table instanceof Map ? table.get(key) : table && Object.hasOwn(table, key) ? table[key] : undefined;
  const has_key = (table, key) => table instanceof Map || table instanceof Set ? table.has(key) : Array.isArray(table) ? table.includes(key) : !!table && Object.hasOwn(table, key);
  const keys_of = (table) => table instanceof Map ? [...table.keys()] : table instanceof Set || Array.isArray(table) ? [...table] : Object.keys(table || {});
  /** A pattern another file made, without the `g` that makes test() and exec() remember where they were. */
  const once = (pattern) => pattern.global || pattern.sticky ? new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, "")) : pattern;
  const every = (pattern) => pattern.global ? pattern : new RegExp(pattern.source, pattern.flags + "g");
  /** filecmp.cmp(a, b, shallow=False) on bytes. */
  const same_bytes = (a, b) => { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
  /** os.walk(folder) as [path of every file]. */
  const files_under = async (folder, prune) => (await fs.walk(folder, prune)).flatMap(([where, , files]) => files.map((f) => py.path.join(where, f)));
  /** `_INDEX["at"] = 0.0`, `_PRES["at"] = 0.0`: look again. (What is kept is made again after any write by itself, by
   *  fs.generation; this is for a table that was made between a write and now.) */
  const stale = (table) => {
    if (!table || typeof table !== "object") return;
    if ("at" in table) table.at = 0;  // (deck-read.js's sign for the index)
    if ("generation" in table) table.generation = -1;
  };
  /** SECTION.match(text): the match, and where its attributes (group 2) begin and end. */
  const section_top = (text) => {
    const top = once(deck.SECTION).exec(text || "");
    return top ? { lead: top[1], attributes: top[2], start: top[0].length - 1 - top[2].length, end: top[0].length - 1 } : null;
  };
  const W = "\\p{L}\\p{N}_";  // \w, in any language
  /** Python's StopIteration, where next() found nothing (chapter_rename). */
  class StopIteration extends S.PyError {}

  /** The history of a slide and of a presentation is git's. This makes one commit that holds
   *  exactly the given files as they are now (a file that is gone is recorded as removed) and
   *  nothing else that may be waiting in the repository (`git commit --only`: what else is staged
   *  or changed stays as it is). Returns "" when done or nothing had changed, otherwise the reason
   *  no commit was made.
   *
   *  Heavy media (see media_sync) are left out of the commit and listed in media.json instead.
   *
   *  Since 2026-12-01 every commit is new: nothing is ever amended, squashed or rebased, and
   *  nothing is pushed. The editor's saves are gathered into entries by history, which
   *  calls this once per entry. In a library whose history is "manual" (library.json), nothing is
   *  committed unless `by_hand` (the user's "Save version…", or a command they ran). */
  deck.record = async (paths, message, by_hand = false) => {
    paths = [...new Set(paths)].filter(Boolean);
    if (!paths.length) return "";
    if (deck._PINNED && deck._PINNED.length) paths = [...new Set(paths.concat(deck._PINNED.splice(0)))];  // (slides save() told their size: pin_sizes)
    if (!by_hand && String((await deck.settings()).history || "").toLowerCase() === "manual") return "";
    let where = py.path.dirname(paths[0]);
    while (!(await fs.isdir(where)) && py.path.dirname(where) !== where) where = py.path.dirname(where);  // the file's folder may be gone with it
    const top = await deck.top_of(where);
    if (!top) return deck.NO_GIT;
    const busy = await deck.git_busy(top);
    if (busy) return busy.split(" Nothing was written.").join("");  // (the server refuses to write at all then; this is for the command line)
    if (await deck.is_library() && py.path.normpath(top) === py.path.normpath(deck.HOME)) paths = paths.concat(await deck.media_sync());
    // What git ignores (the heavy files, the slides' pictures) is not offered to it.
    let offered = [];
    for (const p of paths) if (!(await deck.git(top, "check-ignore", "-q", "--", p))[0]) offered.push(p);
    paths = offered;
    // A file that is gone is recorded as removed when git knew it: in the index, or (after a git mv) only in the last commit.
    const in_head = async (p) => (await deck.git(top, "cat-file", "-e", "HEAD:" + py.path.relpath(py.path.normpath(p), py.path.normpath(top))))[0];
    offered = [];
    for (const p of paths) if (await fs.exists(p) || (await deck.git(top, "ls-files", "--error-unmatch", "--", p))[0] || await in_head(p)) offered.push(p);
    paths = offered;
    if (!paths.length) return "";
    let done = false, why = "";
    for (let attempt = 0; attempt < 6; attempt++) {
      let added;
      [added, why] = await deck.git(top, "add", "-A", "--", ...paths);
      if (added && (await deck.git(top, "diff", "--cached", "--quiet", "--", ...paths))[0]) return "";
      [done, why] = added ? await deck.git(top, "commit", "--quiet", "--only", "-m", message, "--", ...paths) : [false, why];
      // Another git command at the same moment (a status in a terminal, say) holds the index for an instant: try again.
      if (done || !why.includes("index.lock")) break;
      await py.sleep(0.25);
    }
    const lines = splitlines(strip(why));
    return done ? "" : "git did not take the change: " + (lines.length ? lines : ["no reason given"]).slice(-1)[0];
  };

  /** The versions of a slide file, newest first, from git log: every commit that changed it,
   *  through renames and moves (also the move into the library), whoever made the commit. */
  deck.slide_history = async (slide) => {
    const path = await deck.slide_path(slide);
    const [directory, base] = py.path.split(path);
    const top = await deck.top_of(directory);
    if (!top) return { git: false, reason: deck.NO_GIT, versions: [] };
    const [listed, out] = await deck.git(directory, "log", "--follow", "--name-only", "--format=%x1e%H%x1f%aI%x1f%s%x1f%b%x1d", "--", base);
    const versions = [];
    for (const entry of listed ? out.split("\x1e").slice(1) : []) {
      const [head, , names_then] = partition(entry, "\x1d");
      let [commit, date, subject, text] = [...split_most(head, "\x1f", 3), ""].slice(0, 4);
      // The tool's automatic versions say what they did in the subject and the slide's title, and what changed, in the body.
      if (subject.startsWith("auto ") && strip(text)) {
        const lines = splitlines(strip(text)).filter((line) => strip(line) && !line.startsWith("Slide-Deck"));
        subject = subject.includes(": ") ? subject.slice(subject.indexOf(": ") + 2) : subject;
        subject = [subject, ...lines.slice(0, 2)].join(" · ");  // "edit · Why drone swarms? · text, +img"
      }
      versions.push({ id: commit, date, subject, path: splitlines(names_then).find((line) => strip(line)) || "" });  // its name at that time
    }
    return { git: true, top, versions, uncommitted: !!strip((await deck.git(directory, "status", "--porcelain", "--", base))[1]) };
  };

  /** The text a slide file had in one of its versions. */
  deck.slide_version = async (slide, commit) => {
    const history = await deck.slide_history(slide);
    const version = history.versions.find((v) => v.id === commit);
    if (version === undefined) throw new S.DeckError(`${slide} has no version ${first_chars(str(commit), 12)}`);
    const [found, text] = await deck.git(history.top, "show", `${commit}:${version.path}`);
    if (!found) throw new S.DeckError(`git could not read that version: ${strip(text)}`);
    return text;
  };

  // ---------------------------------------------------------------- writing slides

  /** What a new slide in a layout holds: [[area, its lines]], each area's default element (the layout's "default":
   *  a heading, text or a picture) and nothing in an area without one. Without a title (null) the words are grey,
   *  "Click to add title": never presented, typed over (deck.css). `title` goes in the heading's area, else in the
   *  first area with text, else in the first. */
  deck.starter_things = async (layout, title) => {
    // Every thing in its wrapper (format 2.0, SPEC §3): one line for one element.
    const el = (kind, inner) => `<div class="el el-${kind}">${inner}</div>`;
    if (layout === "title") {  // It takes the talk's own title, author, date and event ("meta"), so it suits any talk.
      return [["1", [el("text", '<h1 data-meta="title"></h1>')]],
        ["2", ["author", "date", "event"].map((one) => el("text", `<p data-meta="${one}"></p>`))]];
    }
    const slots = (lookup(await S.areas.load_layouts(deck.HOME), layout) || {}).slots || [];
    const grey = { heading: "<h2 data-placeholder>Click to add title</h2>", text: "<p data-placeholder>Click to add text</p>", picture: '<img data-placeholder alt="">' };
    const kinds = new Map();  // (areas are named by numbers: a Map keeps them in the layout's order)
    for (const s of slots) if (typeof s.default === "string" && Object.hasOwn(grey, s.default)) kinds.set(s.name, s.default);
    let there = slots.length ? slots[0].name : null;
    found: for (const want of ["heading", "text"]) for (const [n, kind] of kinds) if (kind === want) { there = n; break found; }
    if (title !== null && title !== undefined && there) {
      const said = kinds.get(there) === "text" ? "p" : "h2";
      kinds.set(there, "said");
      grey.said = `<${said}>${py.html_escape(title)}</${said}>`;
    }
    return slots.filter((s) => kinds.has(s.name)).map((s) => [s.name, [el(kinds.get(s.name) === "picture" ? "picture" : "text", grey[kinds.get(s.name)])]]);
  };

  /** The text of a new slide in one of the LAYOUTS (starter_things), in the form the editor also writes:
   *  one element per line, two spaces of indentation inside <section>, which carries the slide's
   *  id (a fresh one unless given). It has no speaker notes: an empty notes area is shown as such
   *  where notes are written, never filled with a placeholder. */
  deck.starter = async (layout, title, slide_id = null) => {
    slide_id = slide_id || S.ids.fresh(keys_of((await deck.index()).ids));
    const attributes = ` id="${slide_id}"` + (layout === "plain" ? "" : ` class="${layout}"`);
    return `<section${attributes}>\n` + (await deck.starter_things(layout, title)).flatMap(([, lines]) => lines).map((line) => `  ${line}\n`).join("") + "</section>\n";
  };

  /** The folder a slide is asked for by: "robots/gripper", also written as its key. */
  deck.folder_wanted = (wanted) => {
    wanted = removeprefix(strip_of(strip(wanted || ""), "/"), "slides/");
    return removesuffix(wanted, "/" + deck.SLIDE_FILE);
  };

  /** `first`, or else nth(2), nth(3), …: the first of them that `taken` does not refuse (a name with -2, -3, …).
   *  (`taken` may look at files: it is awaited.) */
  deck.numbered = async (first, nth, taken) => {
    let candidate = first, n = 2;
    while (await taken(candidate)) { candidate = nth(n); n += 1; }
    return candidate;
  };

  /** The topic a new slide is asked for in: "robots" from "robots", "robots/" or "robots/gripper" (the last word
   *  of a path is the words a new slide was asked for by, never its folder: format SPEC §1). */
  deck.topic_wanted = async (wanted) => {
    wanted = deck.folder_wanted(wanted);
    if (!wanted) return "";  // (here: no folder asked for: the slide stands directly in slides/)
    let topic = wanted.includes("/") ? rpartition(wanted, "/")[0] : wanted;
    // Never inside another slide's folder (a page asked for "<topic>/<slide>/<words>"): the folder above it.
    while (topic.includes("/") && await fs.isfile(py.path.join(deck.slides_dir(), topic, deck.SLIDE_FILE))) topic = rpartition(topic, "/")[0];
    return topic;
  };

  /** The key of a slide's folder: slides/<its id>/slide.html, or slides/<folder>/<its id>/slide.html when a folder is
   *  named (format SPEC §1: from 2.0 a slide's folder is its id and never changes). What every new slide, copy and
   *  import is written to. (Python refused an empty `topic`: there every slide is in a topic. Here a new slide is in
   *  no folder unless one is chosen: README "Where the browser version differs".) */
  deck.id_folder = async (topic, slide_id) => {
    topic = removeprefix(strip_of(String(topic || ""), "/"), "slides/");
    const candidate = topic ? `${topic}/${str(slide_id)}` : str(slide_id);
    if (!once(deck.FOLDER).test(candidate) || !S.ids.valid(String(slide_id || ""))) throw new S.DeckError(`'${candidate}' is not a slide's folder (its id, in slides/ or in a folder there)`);
    if (await fs.exists(py.path.join(deck.slides_dir(), candidate))) throw new S.DeckError(`slides/${candidate} is there already`);
    if (topic && await fs.isfile(py.path.join(deck.slides_dir(), topic, deck.SLIDE_FILE))) throw new S.DeckError(`slides/${topic} is a slide; a slide's folder holds only that slide's own files`);
    return candidate + "/" + deck.SLIDE_FILE;
  };

  deck.DEFAULTS = ["heading", "text", "picture"];  // what a layout may put in an area of a new slide ("default" of a slot)

  /** A layout's data with each area ("slots") named by its number in the layout's order, "1" the first: a layout's
   *  file holds no names, a slide says the number (data-area). */
  deck.areas_numbered = (data) => {
    const slots = (data.slots || []).filter((s) => py.is_dict(s)).map((s) => ({ ...s }));
    slots.forEach((s, k) => {
      s.name = String(k + 1);
      if (s.continues) s.continues = str(s.continues);
    });
    return { ...data, slots };
  };

  /** areas_numbered's inverse: the data as a layout's file holds it. */
  deck.areas_unnumbered = (data) => {
    const whole = (value) => {  // int(value): a whole number, or text that is one
      const n = typeof value === "number" ? Math.trunc(value) : /^[+-]?[0-9]+$/.test(strip(value)) ? parseInt(strip(value), 10) : NaN;
      if (Number.isNaN(n)) throw new S.ValueError(`invalid literal for int() with base 10: '${value}'`);
      return n;
    };
    const slots = (data.slots || []).map((s) => {
      const out = Object.fromEntries(Object.entries(s).filter(([k]) => k !== "name" && k !== "continues"));
      if (s.continues) out.continues = whole(s.continues);
      return out;
    });
    return { ...data, slots };
  };

  /** A new slide's text with its layout's areas in it (docs/TEXT-AND-LAYOUT.md §7; areas), as every
   *  new slide has them. A slide that already has them, or cannot have them, comes back as it is. `given`: the area of
   *  each of its things, in order; without it the layout decides. */
  deck.with_areas = async (text, given = null) => {
    const use = given && (Array.isArray(given) ? given.length : true) ? (_name, _data, _things) => [given, null] : null;
    return (await S.areas.rewrite(text, await S.areas.load_layouts(deck.HOME), use))[0];
  };

  deck.write_slide = async (slide, text) => {
    const refused = await deck.format_unknown();  // (a library of a format this tool does not know is not written to: SPEC §1)
    if (refused) throw new S.DeckError(refused);
    const path = await deck.slide_path(slide, false);
    if (typeof text !== "string" || py.utf8(text).length > deck.MAX_SLIDE) throw new S.DeckError("a slide file is text of at most 1 MB");
    text = text.endsWith("\n") ? text : text + "\n";
    await fs.write(path, text);  // (it makes the folders)
    return text;
  };

  /** Write a new slide into the library: a folder of its own, <its id>/ directly in slides/ or <topic>/<its id>/,
   *  with its slide.html and a fresh id. `wanted` is "" (in no folder), its topic, or "<topic>/<words>", the words its
   *  heading when no title is given. Returns the
   *  slide's key. With `placeholder` and no title (the editor's + Slide) the heading is "Click to add title".
   *  `slide_id`: the id to give it (the editor's, from starter_text), when no slide has it yet. */
  deck.new_slide = async (wanted, title = null, layout = null, youtube = null, start = null, placeholder = false, slide_id = null) => {
    wanted = deck.folder_wanted(wanted);
    title = title || (placeholder || !wanted.includes("/") ? null : await deck.humanise(rpartition(wanted, "/")[2]));
    const text = await deck.new_text(title, layout, youtube, start, slide_id);
    const slide = await deck.id_folder(await deck.topic_wanted(wanted), await deck.id_in(text));
    await deck.write_slide(slide, text);
    stale(deck._INDEX);
    return slide;
  };

  /** What the editor's New slide writes in a layout (a placeholder heading) with a fresh id, not yet written:
   *  the editor draws the slide at once from it and sends the id with the outline (new_slide's `slide_id`). */
  deck.starter_text = async (layout = null) => {
    let text = await deck.new_text(null, layout);
    text = text.endsWith("\n") ? text : text + "\n";  // (as write_slide writes it)
    return { text, id: /<section id="([a-z0-9-]+)"/.exec(text)[1], layout: layout || "plain" };
  };

  /** A new slide's text: the layout's starter with `title` (null: the placeholder) and an id (`slide_id` if
   *  no slide has it, else a fresh one). */
  deck.new_text = async (title = null, layout = null, youtube = null, start = null, slide_id = null) => {
    layout = layout || "plain";
    const layouts = [...await deck.layout_names()];
    if (!layouts.includes(layout)) throw new S.DeckError(`'${layout}' is not a layout (there is: ${layouts.join(", ")})`);
    let video = null;
    if (youtube) {
      if (layout === "blank") throw new S.DeckError("a Blank slide has no place for a video (use Plain)");
      if (!(await deck.youtube_id(youtube))) throw new S.DeckError(`'${youtube}' is not a YouTube address or video id`);
      if (start && await deck.seconds(start) === null) throw new S.DeckError(`'${start}' is not a time (use seconds, or 1:15:26)`);
      video = `<youtube-video src="${py.html_escape(youtube)}"` + (start ? ` start="${start}"` : "") + "></youtube-video>";
    }
    const taken = (await deck.index()).ids;
    slide_id = typeof slide_id === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(slide_id) && !has_key(taken, slide_id) ? slide_id : S.ids.fresh(keys_of(taken));
    if (video && typeof title !== "string") throw new TypeError("a slide with a video is given its title");  // (html.escape(None) failed in Python too)
    const text = video
      ? `<section id="${slide_id}"${layout === "plain" ? "" : ` class="${layout}"`}>\n  <div class="el el-text"><h2>${py.html_escape(title)}</h2></div>\n  <div class="el el-video">${video}</div>\n</section>\n`
      : await deck.starter(layout, title, slide_id);
    return deck.with_areas(text, video ? null : (await deck.starter_things(layout, title)).flatMap(([area, lines]) => lines.map(() => area)));
  };

  /** Every file in a slide's folder but its slide.html (paths from the folder), and the folders below it too. */
  deck.own_files = async (folder) => {
    const found = [];
    for (const [where, , files] of await fs.walk(folder, (d) => d.startsWith("."))) {
      for (const f of files) if (!f.startsWith(".") && !(where === py.path.normpath(folder) && f === deck.SLIDE_FILE)) found.push(py.path.relpath(py.path.join(where, f), folder));
    }
    return found;
  };

  /** A copy of a slide: its whole folder (its own files with it) with a fresh id, in the folder of that id, so
   *  that talks naming the original keep showing the original. `wanted` is the copy's topic (or "<topic>/<words>";
   *  default: beside the original, in the folder it is in or directly in slides/ as it is; "/": in no folder); `text` replaces the original's text in the copy. The copy says what it was copied
   *  from (data-copy-of, format SPEC §3), which Used in reads. Returns [the copy's key, files written].
   *  fresh_slide: a new slide made from it (Continue on a new slide), not a copy: no data-copy-of, and none it had. */
  deck.copy_slide = async (slide, wanted = null, text = null, fresh_slide = false) => {
    slide = await deck.key_of(slide);
    const source = await deck.slide_path(slide);
    if (text === null || text === undefined) text = await fs.read_text(source);
    const fresh = S.ids.fresh(keys_of((await deck.index()).ids));
    const made = await deck.id_folder(wanted ? await deck.topic_wanted(wanted) : await deck.topic_of(slide), fresh);  // ("/" is wanted and names no folder)
    // (the copy keeps the size its slide was made for: one from before data-size is told it, when it is not 16:9's)
    if (!deck.size_in(text)) { const made_for = await deck.made_for(slide, text); if (!deck.same_shape(made_for, "16:9")) text = deck.with_size(text, made_for); }
    text = fresh_slide ? deck.without_copy_of(text) : deck.with_copy_of(text, await deck.id_of(slide));
    const written = [];
    for (const relative of await deck.own_files(py.path.dirname(source))) {
      if (relative === deck.THUMB_FILE) continue;  // the copy's own picture is drawn for it
      written.push(await deck.place_file(py.path.join(py.path.dirname(source), relative), py.path.join(deck.slides_dir(), await deck.folder_of(made), relative)));
    }
    text = await deck.write_slide(made, await deck.with_id(text, fresh));
    stale(deck._INDEX);
    return [made, [py.path.join(deck.slides_dir(), made), ...written]];
  };

  // ---------------------------------------------------------------- a slide's size (format/SPEC.md §3, A slide's size)
  // A slide says the size it was made for on its <section>: data-size="4:3" or "1080x1350", a presentation's "size"
  // said the same way. A presentation's page of another shape shows it whole (theme/deck.js fits it), unless its
  // place in the outline says "fit": "adapt". Without it the slide is 16:9's, or, for slides from before the
  // attribute, the size of the presentations that show it when they all have one size that is not 16:9's shape.
  deck.SIZE_ATTR = /\sdata-size\s*=\s*(["'])([^"']*)\1/i;

  /** The size a slide's text says it was made for (a size's name), or null: none said, or one that is no size. */
  deck.size_in = (text) => {
    const top = section_top(text);
    const found = top ? deck.SIZE_ATTR.exec(top.attributes) : null;
    return found && deck.slide_size(found[2])[0] === found[2] ? found[2] : null;
  };

  /** The slide's text saying it was made for the size `name` (null: saying none). */
  deck.with_size = (text, name) => {
    const top = section_top(text);
    if (!top) return text;
    const attributes = top.attributes.replace(every(deck.SIZE_ATTR), "") + (name ? ` data-size="${py.html_escape(name, true)}"` : "");
    return text.slice(0, top.start) + attributes + text.slice(top.end);
  };

  /** Whether two sizes (names) have one shape: drawn 720 high, their widths within 1 % (1920x1080 is 16:9's). */
  deck.same_shape = (a, b) => {
    const wa = deck.slide_size(a)[1], wb = deck.slide_size(b)[1];
    return Math.abs(wa - wb) <= 0.01 * Math.max(wa, wb);
  };

  /** Every presentation's size: {name: its size's name}. */
  deck.talk_sizes = async () => {
    const out = {};
    for (const [name, manifest] of await deck.manifests()) out[name] = deck.slide_size(manifest)[0];
    return out;
  };

  /** The size of a slide that says none, from the sizes (names) of the presentations that show it: 16:9, or their
   *  size when they are all of one shape and it is not 16:9's (SPEC §3: the reader's rule for a slide from before
   *  data-size). */
  deck.unsaid_size = (sizes) => (sizes.length && sizes.every((s) => deck.same_shape(s, sizes[0])) && !deck.same_shape(sizes[0], "16:9") ? sizes[0] : "16:9");

  /** The size a slide was made for (a size's name): what it says (data-size), else unsaid_size of the presentations
   *  that show it. `uses` (references()) and `sizes` (talk_sizes()) when the caller has them. */
  deck.made_for = async (slide, text = null, uses = null, sizes = null) => {
    if (text === null || text === undefined) text = await deck.read_slide(slide);
    const said = deck.size_in(text);
    if (said) return said;
    let users;
    try { users = await deck.users_of(slide, null, uses); } catch (e) { if (!(e instanceof S.DeckError)) throw e; users = []; }
    if (!users.length) return "16:9";
    sizes = sizes || await deck.talk_sizes();
    return deck.unsaid_size(users.map((u) => (Object.hasOwn(sizes, u.talk) ? sizes[u.talk] : "16:9")));
  };

  // Slide files save() wrote a size into (pin_sizes), for the next commit (record takes them along).
  deck._PINNED = [];

  /** Before a presentation is written: a slide that says no size, and whose size by the rule for such slides
   *  (unsaid_size) would be another once this presentation is written (it shows the slide newly, or no longer, or has
   *  another size now), is told the size it had until now (data-size, also 16:9), so that a slide stays as it was made
   *  whatever is done to the presentations around it: a presentation's change of size never lays its slides out anew,
   *  and a slide reused on a page of another shape is whole there. */
  deck.pin_sizes = async (name, manifest) => {
    const size = deck.slide_size(manifest)[0];
    let old = null;
    try { old = await deck.load(name); } catch (e) { if (!(e instanceof S.DeckError || e instanceof S.OSError)) throw e; }
    const keys = async (outline) => { const out = []; for (const e of deck.walk(Array.isArray(outline) ? outline : [])) { try { out.push(await deck.key_of(e.slide)); } catch (x) { if (!(x instanceof S.DeckError)) throw x; } } return out; };
    const had = new Set(old ? await keys(old.outline) : []), has = new Set(await keys(manifest.outline));
    const was = old ? deck.slide_size(old)[0] : size;
    const resized = !deck.same_shape(was, size);
    const asked = [...new Set([...had, ...has])].filter((s) => resized || had.has(s) !== has.has(s));
    if (!asked.length) return [];
    const uses = await deck.references(), sizes = await deck.talk_sizes(), written = [];
    for (const slide of asked) {
      if (await deck.is_missing(slide)) continue;
      const text = await deck.read_slide(slide);
      if (deck.size_in(text)) continue;
      const others = (await deck.users_of(slide, name, uses)).map((u) => (Object.hasOwn(sizes, u.talk) ? sizes[u.talk] : "16:9"));
      const before = deck.unsaid_size(had.has(slide) ? [...others, was] : others), after = deck.unsaid_size(has.has(slide) ? [...others, size] : others);
      if (deck.same_shape(before, after)) continue;
      await deck.write_slide(slide, deck.with_size(text, before));
      written.push(py.path.join(deck.slides_dir(), slide));
    }
    deck._PINNED.push(...written);
    return written;
  };

  /** "Also make this presentation's own slides this size": every slide of a presentation that no other presentation
   *  shows and that was made for a page of another shape is told this presentation's size: it is laid out at it from
   *  now on. Returns [the files written, how many slides other presentations show too and so were left]. */
  deck.resize_slides = async (name) => {
    const manifest = await deck.load(name), size = deck.slide_size(manifest)[0];
    const uses = await deck.references(), sizes = await deck.talk_sizes(), written = [];
    let left = 0;
    const seen = new Set();
    for (const e of deck.walk(manifest.outline)) {
      if (await deck.is_missing(e.slide)) continue;
      const slide = await deck.key_of(e.slide);
      if (seen.has(slide)) continue;
      seen.add(slide);
      const text = await deck.read_slide(slide);
      if (deck.same_shape(await deck.made_for(slide, text, uses, sizes), size)) continue;
      if ((await deck.users_of(slide, name, uses)).length) { left += 1; continue; }
      // (16:9 is said by saying nothing: only this presentation shows the slide, so it is 16:9's without it)
      await deck.write_slide(slide, deck.with_size(text, deck.same_shape(size, "16:9") ? null : size));
      written.push(py.path.join(deck.slides_dir(), slide));
    }
    return [written, left];
  };

  deck.COPY_OF = /(\sdata-copy-of\s*=\s*)(["'])([^"']*)\2/i;
  const COPIES_OF = every(deck.COPY_OF);

  /** The id a slide says it was copied from (data-copy-of on its <section>), "" for none. */
  deck.copy_of = (text) => {
    const top = section_top(text);
    const found = top ? deck.COPY_OF.exec(top.attributes) : null;
    return found ? strip(found[3]) : "";
  };

  /** The slide's text saying it is a copy of the slide `origin` (an id), after its id; a copy of a copy names the
   *  first slide, so the copies of one slide all name it. */
  deck.with_copy_of = (text, origin) => {
    const top = section_top(text);
    if (!top || !origin) return text;
    origin = deck.copy_of(text) || origin;
    let attributes = top.attributes.replace(COPIES_OF, "");
    const at = once(deck.ID_ATTRIBUTE).exec(attributes);
    const written = ` data-copy-of="${py.html_escape(origin, true)}"`;
    attributes = at ? attributes.slice(0, at.index + at[0].length) + written + attributes.slice(at.index + at[0].length) : written + attributes;
    return text.slice(0, top.start) + attributes + text.slice(top.end);
  };

  /** The slide's text saying it is a copy of nothing (no data-copy-of on its <section>). */
  deck.without_copy_of = (text) => {
    const top = section_top(text);
    return top ? text.slice(0, top.start) + top.attributes.replace(COPIES_OF, "") + text.slice(top.end) : text;
  };

  /** Copies files of one slide's folder into another's, for an element pasted from one slide
   *  into the other: {name in the source: name in the target}. The same file there already is
   *  used as it is; another file of that name there makes the copy -2, -3, …; a file that is not
   *  in the source is left out. Returns [that mapping, files written]. */
  deck.copy_files = async (source, target, files) => {
    const source_dir = await deck.slide_dir(source), target_dir = await deck.slide_dir(target);
    const mapping = {}, written = [];
    for (const name of files) {
      const file = await deck.relative_file(name);
      const origin = file ? py.path.join(source_dir, file) : "";
      if (!file || !(await fs.isfile(origin))) continue;
      const [stem, extension] = py.path.splitext(file);
      const there = await deck.numbered(file, (n) => `${stem}-${n}${extension}`,
        async (c) => await fs.exists(py.path.join(target_dir, c)) && !(await fs.isfile(py.path.join(target_dir, c)) && same_bytes(await fs.read(origin), await fs.read(py.path.join(target_dir, c)))));
      if (!(await fs.exists(py.path.join(target_dir, there)))) written.push(await deck.place_file(origin, py.path.join(target_dir, there)));
      mapping[name] = there;
    }
    return [mapping, written];
  };

  /** Moves a folder of slides/ (a slide's or a topic's) to another place in slides/, with
   *  everything in it (also heavy media git does not have). Returns the files touched, both their
   *  old and their new paths, for the one commit (record) that git sees as renames, so the history
   *  follows (`git log --follow`). */
  deck.move_folder = async (source, target) => {
    for (const name of [source, target]) {
      if (!once(deck.FOLDER).test(name || "")) throw new S.DeckError(`'${str(name)}' is not a folder of slides/ (letters, digits, spaces, - and .)`);
    }
    const old = py.path.join(deck.slides_dir(), source), new_ = py.path.join(deck.slides_dir(), target);
    if (!(await fs.isdir(old))) throw new S.DeckError(`there is no folder slides/${source}`);
    if (await fs.exists(new_)) throw new S.DeckError(`slides/${target} is there already`);
    if ((new_ + "/").startsWith(old + "/")) throw new S.DeckError(`slides/${source} cannot be moved into itself`);
    let inside = await fs.isfile(py.path.join(py.path.dirname(new_), deck.SLIDE_FILE));
    const parts = target.split("/");
    for (let k = 1; !inside && k < count(target, "/") + 1; k++) inside = await fs.isfile(py.path.join(deck.slides_dir(), ...parts.slice(0, k), deck.SLIDE_FILE));
    if (inside) throw new S.DeckError(`slides/${target} would be inside a slide's folder; a slide's folder holds only that slide's own files`);
    const before = await files_under(old);
    await fs.makedirs(py.path.dirname(new_));
    // Moved, with everything in it; the commit (record) takes the old paths' removal and the
    // new ones' addition, which git sees as renames, so `git log --follow` goes on through the move.
    await fs.rename(old, new_);
    const after = before.map((p) => py.path.join(new_, py.path.relpath(p, old)));
    stale(deck._INDEX);
    return [...before, ...after];
  };

  /** Moves a slide to another topic, its own files with it; its folder keeps its name, the slide's id (format
   *  SPEC §1). Presentations name it by id, so none of them changes. Returns [the new key, files touched].
   *  (here: `topic` "" or "/" moves it out of every folder, to stand directly in slides/; Python refused that.) */
  deck.move_slide = async (slide, topic) => {
    slide = await deck.key_of(slide);
    await deck.slide_path(slide);
    let target = deck.folder_wanted(topic);
    const slug = await deck.slug_of(slide);
    if (target.endsWith("/" + slug)) target = rpartition(target, "/")[0];  // ("<topic>/<its folder>" says the same)
    if (target === slug) target = "";  // (its own folder alone names no folder)
    if (!target && !["", "/"].includes(strip(str(topic || "")))) throw new S.DeckError(`'${str(topic)}' is not a folder of slides/`);
    const now = target ? `${target}/${slug}` : slug;
    const touched = await deck.move_folder(await deck.folder_of(slide), now);
    return [`${now}/${deck.SLIDE_FILE}`, touched];
  };

  /** A folder's name from a title, as the library page makes a presentation's: "Über die Brücke!" → "uber-die-brucke". */
  deck.name_words = (title) => {
    const words = String(title || "").normalize("NFKD").replace(/[^\x00-\x7f]/g, "").toLowerCase();
    return strip_of(strip_of(words.replace(/[^a-z0-9]+/g, "-"), "-").slice(0, 40), "-", false, true);
  };

  /** A slide's first heading in plain words, "" without one ("Click to add title" is none). */
  deck.heading_of = async (text) => deck.first_heading(await deck._bare(text, true));

  /** Renames or moves a topic, a folder of slides, with every slide in it. Returns the files touched. */
  deck.rename_topic = async (topic, wanted) => {
    topic = removeprefix(strip_of(String(topic || ""), "/"), "slides/");
    wanted = removeprefix(strip_of(String(wanted || ""), "/"), "slides/");
    if (await fs.isfile(py.path.join(deck.slides_dir(), topic, deck.SLIDE_FILE))) throw new S.DeckError(`slides/${topic} is a slide, not a topic; move it as a slide`);
    return deck.move_folder(topic, wanted);
  };

  /** 'used in 2 other presentations: a (slide 4), b (slides 2, 9)', or 'not used anywhere else':
   *  the words of the editor's question (which names talks by title), here by the name a command takes. */
  deck.used_in_words = (users, by = "talk") => {
    const talks = new Map();  // (a talk may be named "2024": a Map keeps the order they came in)
    for (const use of users) {
      if (!talks.has(use[by])) talks.set(use[by], []);
      talks.get(use[by]).push(use.n);
    }
    if (!talks.size) return "not used anywhere else";
    const parts = [...talks].map(([title, ns]) => `${title} (slide${ns.length > 1 ? "s" : ""} ${py.sorted(ns).join(", ")})`);
    return `used in ${talks.size} other presentation${talks.size > 1 ? "s" : ""}: ${parts.join(", ")}`;
  };

  /** Remove slide files from the library, and every reference to them from every presentation,
   *  so that nothing is left naming a file that is gone. A slide that presentations still name is
   *  not removed unless `force`. Returns the files touched, for one commit. */
  deck.delete_slides = async (slides, force = false) => {
    const keys = [];
    for (const slide of slides) keys.push(await deck.key_of(slide));
    slides = keys;
    const paths = [];
    for (const slide of slides) paths.push(await deck.slide_path(slide));
    const uses = await deck.references();
    const users = new Map();
    for (const slide of slides) users.set(slide, await deck.users_of(slide, null, uses));
    const named = slides.filter((slide) => users.get(slide).length);
    if (named.length && !force) {
      throw new S.DeckError(named.map((slide) => `${slide} is ${deck.used_in_words(users.get(slide))}`).join("; ")
        + ". They would lose it. Take it out of them first, or delete with --force, which takes it out of them too; git keeps the file, so it can be restored from the history.");
    }
    const touched = [];
    for (const talk of py.sorted(new Set(named.flatMap((slide) => users.get(slide).map((use) => use.talk))))) {
      const manifest = await deck.load(talk);
      manifest.outline = deck.without(manifest.outline, new Set(slides));
      touched.push(await deck.save(talk, manifest));
    }
    for (const path of paths) {
      // The slide's folder goes, with what git has of it (it can be brought back from the
      // history). A file git does not have (a heavy video) is not deleted: it could not be
      // brought back. It stays in the folder, which is no slide any more without its slide.html.
      const folder = py.path.dirname(path);
      for (const relative of [deck.SLIDE_FILE, ...await deck.own_files(folder)]) {
        const file = py.path.join(folder, relative);
        if (relative === deck.SLIDE_FILE || (await deck.git(folder, "ls-files", "--error-unmatch", "--", file))[0] || (!(await deck.git(folder, "rev-parse", "--git-dir"))[0] && !(await deck.is_heavy(file)))) {
          await fs.remove(file);
          touched.push(file);
        }
      }
      // The slide's own picture is never in git and is drawn again from the slide: it goes too, also one
      // the picture browser wrote while the files above were being removed (its write checks the folder first).
      for (const [where] of py.sorted(await fs.walk(folder), (w) => -w[0].length)) {
        if (where === folder && await fs.isfile(py.path.join(where, deck.THUMB_FILE))) await fs.remove(py.path.join(where, deck.THUMB_FILE));
        if (!(await fs.listdir(where)).length) {
          try { await fs.rmdir(where); }
          catch (e) { if (!(e instanceof S.OSError)) throw e; }  // (a picture written in the moment between: the folder stays, holding only that)
        }
      }
    }
    stale(deck._INDEX);
    return touched;
  };

  /** Remove presentations (their folder with its file, brief and own files; the exported
   *  copies, which can be made again, go too) and, with them, the slide files in `slides`, taken out
   *  of any other presentation that still shows them. Git keeps every file it had, so all of it can
   *  be brought back (bring_back). Returns the files touched, for one commit. */
  deck.delete_talks = async (talks, slides = []) => {
    const named = [];
    for (const t of talks) named.push(await deck.name_of(t));
    talks = named;
    for (const talk of talks) {
      if (!(await deck.names()).includes(talk)) throw new S.DeckError(`no presentation '${talk}'`);
    }
    const versioned = (await deck.git(deck.HOME, "rev-parse", "--git-dir"))[0];
    let touched = [];
    for (const talk of talks) {
      const folder = await deck.presentation_dir(talk);
      for (const path of await files_under(folder, (d) => d === "exports")) {
        // As delete_slides: what git does not have and is heavy stays (it could not be brought back).
        if (!versioned || (await deck.git(folder, "ls-files", "--error-unmatch", "--", path))[0] || !(await deck.is_heavy(path))) {
          await fs.remove(path);
          touched.push(path);
        }
      }
      await fs.rmtree(py.path.join(folder, "exports"));
      for (const [where] of py.sorted(await fs.walk(folder), (w) => -w[0].length)) {
        if (!(await fs.listdir(where)).length) await fs.rmdir(where);
      }
    }
    stale(deck._PRES);
    slides = [...(slides || [])];
    if (slides.length) touched = touched.concat(await deck.delete_slides(slides, true));
    return touched;
  };

  /** Files a deletion removed, as they were in `commit` (the library's last commit before it),
   *  written back; a slide's or presentation's folder is made again. Returns the files written. */
  deck.bring_back = async (commit, paths) => {
    if (!/^[0-9a-f]{4,40}$/.test(commit || "")) throw new S.DeckError("which version? (a commit id)");
    let top = await deck.top_of(deck.HOME);
    if (!top) throw new S.DeckError("this library keeps no versions (git), so nothing can be brought back");
    top = py.path.normpath(top);
    const home = py.path.normpath(deck.HOME);
    const written = [];
    for (const path of paths) {
      const full = py.path.normpath(py.path.join(deck.HOME, path));
      if (!full.startsWith(home + "/") || await fs.exists(full)) continue;
      const relative = py.path.relpath(full, top);
      if ((await deck.git(top, "cat-file", "-e", `${commit}:${relative}`))[0]) {
        await fs.makedirs(py.path.dirname(full));
        if ((await deck.git(top, "checkout", commit, "--", relative))[0]) written.push(full);
      }
    }
    stale(deck._PRES);
    stale(deck._INDEX);
    return written;
  };

  /** Remove one slide file from the library (see delete_slides). Returns the files touched. */
  deck.delete_slide = async (slide, force = false) => deck.delete_slides([slide], force);

  /** Replace a slide file's text and record it in git as one commit of that file (and of the
   *  assets it uses that are new). `was` is the text the editor started from: when the file no
   *  longer holds it, someone else changed the file and nothing is written. A slide that other
   *  presentations than `talk` use too is only written with `everyone`; without it Shared is
   *  raised, naming them. Returns {"text": what was written, "history": "" or why no version
   *  was recorded}. */
  deck.save_slide = async (slide, text, was = null, note = null, everyone = false, talk = null, commit = true) => {
    slide = await deck.key_of(slide);
    const path = await deck.slide_path(slide);
    if (was !== null && was !== undefined) {
      const theirs = await fs.read_text(path);
      if (theirs !== was) throw new deck.Changed(slide, theirs);
    }
    const users = await deck.users_of(slide, talk);
    if (users.length && !everyone) throw new deck.Shared(users);
    // The slide keeps its id whatever the text sent says: a code view that lost it, or an old
    // text, must not leave the talks that name it without their slide.
    const keep = await deck.id_of(slide);
    if (keep && await deck.id_in(text) !== keep) text = await deck.with_id(text, keep);
    // A slide from before data-size that only presentations of one other shape show is that size's (made_for): it
    // is told so when it is next saved (SPEC §3, A slide's size), and nothing else about its size is changed here.
    if (!deck.size_in(text)) { const made_for = await deck.made_for(slide, text); if (!deck.same_shape(made_for, "16:9")) text = deck.with_size(text, made_for); }
    text = await deck.write_slide(slide, text);
    const used = (await deck.files_of(text)).map((relative) => py.path.join(py.path.dirname(path), relative));
    note = first_chars(one_spaced(str(note || "edited in browser")), 80);
    const paths = [path];
    for (const p of used) if (await fs.isfile(p)) paths.push(p);
    if (!commit) return { text, history: "", paths };  // (the server gathers the editor's saves into entries: history)
    const history = await deck.record(paths, `slide: ${slide} ${note}`);
    return { text, history, version: await deck.latest_versions(path) };
  };

  /** The slide file's newest version-history entry (when it began, its last save, how many saves
   *  it holds) and when the one before it was made, as Unix times; {} without git. For the
   *  editor's save indicator. */
  deck.latest_versions = async (path) => {
    const [known, out] = await deck.git(py.path.dirname(path), "log", "-2", "--format=%at%x1f%ct%x1f%B%x1e", "--", py.path.basename(path));
    const entries = known ? out.split("\x1e").filter((e) => strip(e)).map((e) => strip_of(e, "\n")) : [];
    if (!entries.length) return {};
    const [began, last, body] = split_most(entries[0], "\x1f", 2);
    const saves = /^Slide-Deck-Saves: ([0-9]+)$/m.exec(body);
    const found = { began: parseInt(began, 10), last: parseInt(last, 10), saves: saves ? parseInt(saves[1], 10) : 1 };
    if (entries.length > 1) found.previous = parseInt(split_most(entries[1], "\x1f", 2)[1], 10);
    return found;
  };

  /** "Save a copy just for this presentation": the slide is copied to a file of its own,
   *  with `text` when given, and the presentation names the copy in the original's place, at
   *  every place where it shows the slide. Returns [the copy's path, files touched]. */
  deck.own_copy = async (name, slide, text = null) => {
    slide = await deck.key_of(slide);
    const manifest = await deck.load(name);
    const found = [...await deck.walk(manifest.outline)].filter((e) => e.slide === slide);
    if (!found.length) throw new S.DeckError(`${name} does not show ${slide}`);
    const [made, touched] = await deck.copy_slide(slide, null, text);
    for (const entry of found) entry.item.slide = made;
    return [made, [...touched, await deck.save(name, manifest)]];
  };

  /** Store an uploaded picture, video or sound in the slide's own folder under a plain name made
   *  from `wanted`. Returns the reference to write in the slide: the file's name. The same file
   *  uploaded twice is stored once; a different file of the same name gets -2, -3, …
   *  `chunks`: the file's bytes, a Uint8Array or a list of them. (Python wrote them to a temporary file beside the
   *  target first and compared that; here they are compared as they are and written once.) */
  deck.save_asset = async (slide, wanted, chunks, replace = false) => {
    const assets = py.path.dirname(await deck.slide_path(slide));
    const base = py.path.basename(String(wanted || "").replace(/\\/g, "/"));
    let [stem, extension] = py.path.splitext(base);
    extension = extension.toLowerCase();
    if (!deck.ASSET_KINDS.includes(extension)) throw new S.DeckError(`'${base}' is not a picture, video or sound this can store (${deck.ASSET_KINDS.join(" ")})`);
    stem = strip_of(stem.replace(/[^A-Za-z0-9_-]+/g, "-"), "-_").slice(0, 60) || "file";
    let size = 0;
    const parts = [];
    for (const chunk of chunks instanceof Uint8Array || chunks instanceof ArrayBuffer ? [chunks] : chunks || []) {
      const bytes = py.bytes(chunk);
      size += bytes.length;
      if (size > deck.MAX_ASSET) throw new S.DeckError(`the file is larger than ${Math.floor(deck.MAX_ASSET / 1048576)} MB`);
      parts.push(bytes);
    }
    if (!size) throw new S.DeckError("the file is empty");
    const data = parts.length === 1 ? parts[0] : py.concat(parts);
    // (With `replace`, "Shrink picture": the file keeps its name and its new content takes the old one's place.)
    const file = await deck.numbered(stem + extension, (n) => `${stem}-${n}${extension}`,
      async (c) => !replace && await fs.exists(py.path.join(assets, c)) && !(await fs.isfile(py.path.join(assets, c)) && same_bytes(data, await fs.read(py.path.join(assets, c)))));
    await fs.write(py.path.join(assets, file), data);
    return file;
  };

  // ---------------------------------------------------------------- writing presentations

  /** The outline without the references to `slides`; a chapter left empty by that stays, as a place to fill. */
  deck.without = (outline, slides) => {
    const out = [];
    for (const item of outline) {
      if ("chapter" in item) out.push({ ...item, items: deck.without(item.items || [], slides) });
      else if (!has_key(slides, item.slide)) out.push(item);
    }
    return out;
  };

  /** Create presentations/<name>/presentation.json, with a fresh id. Without a source: from templates/presentation.json,
   *  with a title slide of its own directly in slides/ (here: Python made slides/<name>/ for it; no folder is made for a presentation), in `theme` when one is named (the New presentation dialog). From a source: the same settings and the
   *  same outline, so the new talk shows the source's slides (one file each, used by both);
   *  with `copy` every slide is copied beside its original (here: Python copied them to slides/<name>/) and the new talk names the copies.
   *  Returns the files written. */
  deck.new = async (name, source = null, title = null, copy = false, theme = null) => {
    const path = await deck.presentation_path(name);
    if (await fs.exists(path) || (await deck.names()).includes(name)) throw new S.DeckError(`there is a presentation '${name}' already`);
    let written = [];
    if (theme !== null && theme !== undefined) {
      if (![...await S.looks.names("theme")].includes(theme)) throw new S.DeckError(`there is no theme '${theme}'`);
    }
    let manifest, brief;
    if (source === null || source === undefined) {
      let text, first;
      try {
        text = await fs.read_text(py.path.join(deck.TEMPLATES, "presentation.json"));
        first = await fs.read_text(py.path.join(deck.TEMPLATES, "title.html"));
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
        throw new S.DeckError("templates/presentation.json or templates/title.html is missing");
      }
      title = title || await deck.humanise(name);
      manifest = py.json_loads(text.split("{{title}}").join(py.json_dumps(title, { ensure_ascii: false }).slice(1, -1)).split("{{date}}").join(await deck.today()));
      const fresh = S.ids.fresh(keys_of((await deck.index()).ids));
      const slide = await deck.id_folder("", fresh);
      first = first.split("{{title}}").join(py.html_escape(title)).split("{{date}}").join(await deck.today());
      await deck.write_slide(slide, await deck.with_areas(await deck.with_id(first, fresh)));
      stale(deck._INDEX);
      written.push(py.path.join(deck.slides_dir(), slide));
      manifest.outline = [{ slide }];
      if (theme) manifest.theme = { ...(py.is_dict(manifest.theme) ? manifest.theme : {}), name: theme };
      brief = py.path.join(deck.TEMPLATES, "brief.md");
    } else {
      source = await deck.name_of(source);
      manifest = await deck.load(source);
      delete manifest.archived;
      manifest.meta = { ...(py.is_dict(manifest.meta) ? manifest.meta : {}), date: "auto" };  // its date follows its own slides from now on
      delete manifest.date;
      if (title) {
        manifest.title = title;
        delete manifest.meta.title;
      }
      if (copy) {
        for (const entry of [...await deck.walk(manifest.outline)]) {
          if (await deck.is_missing(entry.slide)) continue;
          const [made, files] = await deck.copy_slide(entry.slide, null);
          entry.item.slide = made;
          written = written.concat(files);
        }
      }
      brief = await deck.brief_path(source);
    }
    // Its own id, never the source's: two presentations are never named alike.
    const { id: _id, ...rest } = manifest;
    manifest = { id: S.ids.fresh([...keys_of((await deck.presentation_index()).ids), ...keys_of((await deck.index(false)).ids)]), ...rest };
    written.push(await deck.save(name, manifest));
    stale(deck._PRES);
    if (await fs.isfile(brief) && await fs.getsize(brief)) {
      const words = (await fs.read_text(brief)).replace(/^> UPDATE ME:[^\n]*\n\n?/gm, "").split("{{title}}").join(title || name).split("{{date}}").join(await deck.today());
      const mark = source ? `> UPDATE ME: taken from \`${source}\` on ${await deck.today()}. This brief still describes that presentation; ` +
        "rewrite it for this one, then delete this line.\n\n" : "";
      const target = await deck.brief_path(name);
      await fs.write(target, mark + words);
      written.push(target);
    }
    return written;
  };

  /** Give a presentation another outline (the editor's list sends it whole). `basis` is the stamp
   *  of the file the outline was made from: when the file holds something else now, Changed is
   *  raised and nothing is written. Returns the file written. */
  deck.set_outline = async (name, outline, basis = null) => {
    if (basis && basis !== await deck.file_stamp(name)) throw new deck.Changed(`presentations/${name}.json`);
    const manifest = await deck.load(name);
    const before = new Set([...await deck.walk(manifest.outline)].map((e) => e.slide));
    manifest.outline = await deck.tidy_outline(outline, name);
    for (const entry of [...await deck.walk(manifest.outline)]) {
      if (!before.has(entry.slide)) await deck.slide_path(entry.slide);  // every slide newly named must be there (a missing one the talk had may stay)
    }
    return deck.save(name, manifest);
  };

  /** The list of items a new reference goes into: the outline itself, or the items of the
   *  chapter named by title or by its number among the top-level chapters. */
  deck.find_items = (outline, chapter = null) => {
    if (chapter === null || chapter === undefined || chapter === "") return outline;
    const tops = outline.filter((item) => "chapter" in item);
    for (const [k, item] of tops.entries()) {
      if (item.chapter === chapter || String(k + 1) === str(chapter)) return item.items;
    }
    throw new S.DeckError(`there is no section '${str(chapter)}' (there is: ${tops.map((i) => i.chapter).join(", ") || "none"})`);
  };

  /** Make a presentation show a slide of the library: last, or as its `at`-th slide (1 =
   *  first; it then joins the chapter of the slide that is there), or last in `chapter`. A
   *  slide the talk shows already is shown once more, at the new place. Returns the file written. */
  deck.add_reference = async (name, slide, at = null, chapter = null) => {
    slide = await deck.key_of(slide);
    await deck.slide_path(slide);
    const manifest = await deck.load(name);
    const listed = [...await deck.walk(manifest.outline)];
    if (at !== null && at !== undefined && (chapter === null || chapter === undefined) && 1 <= at && at <= listed.length) {
      const there = listed[at - 1].item;
      const put = (items) => {
        for (const [i, item] of items.entries()) {
          if (item === there) { items.splice(i, 0, { slide }); return true; }
          if ("chapter" in item && put(item.items)) return true;
        }
        return false;
      };
      put(manifest.outline);
    } else {
      deck.find_items(manifest.outline, chapter).push({ slide });
    }
    return deck.save(name, manifest);
  };

  /** '<presentation>/<slide>' -> [presentation, slide path, its place in the outline from 0].
   *  The slide may be its number in the talk (3), its path in slides/, or its name without
   *  topic and ending when that is clear. A slide the talk shows several times is named by number. */
  deck.resolve = async (reference) => {
    const [name, , wanted] = partition(reference, "/");
    const listed = await deck.slide_files(name);
    if (!wanted) throw new S.DeckError(`'${reference}': say which slide, as ${name}/<number or slide>`);
    if (/^[1-9][0-9]*$/.test(wanted)) {
      if (parseInt(wanted, 10) <= listed.length) return [name, listed[parseInt(wanted, 10) - 1], parseInt(wanted, 10) - 1];
      throw new S.DeckError(`${name} has ${listed.length} slides; there is no slide ${wanted}`);
    }
    const key = await deck.key_of(wanted);
    let matches = listed.filter((s) => s === wanted || s === key);
    if (!matches.length) {
      const last = rpartition(deck.folder_wanted(wanted), "/")[2];
      for (const s of listed) if (await deck.slug_of(s) === last) matches.push(s);
    }
    if (new Set(matches).size === 1) {
      const places = listed.map((s, i) => s === matches[0] ? i + 1 : 0).filter(Boolean);
      if (places.length > 1) throw new S.DeckError(`${name} shows ${matches[0]} ${places.length} times, as slides ${places.join(", ")}; say which, as ${name}/<number>`);
      return [name, matches[0], places[0] - 1];
    }
    throw new S.DeckError(!matches.length ? `no slide '${wanted}' in ${name}` : `'${wanted}' matches several slides in ${name}: ${py.sorted(new Set(matches)).join(", ")}`);
  };

  /** The references to `slide` in a presentation's outline: all of them, or only the one at
   *  place `at` (from 0, among every reference of the outline). */
  deck.occurrences = async (manifest, name, slide, at = null) => {
    const listed = [...await deck.walk(manifest.outline)];
    slide = await deck.key_of(slide);
    const all = at === null || at === undefined;
    const found = listed.filter((e, i) => e.slide === slide && (all || i === at));
    if (!found.length) throw new S.DeckError(`${name} does not show ${str(slide)}` + (all ? "" : ` as slide ${at + 1}`));
    return found;
  };

  /** Take a slide out of a presentation: every place where it is shown, or only the one at
   *  place `at` (from 0). The slide's file stays in the library. Returns the file written. */
  deck.remove_reference = async (name, slide, at = null) => {
    const manifest = await deck.load(name);
    const gone = new Set((await deck.occurrences(manifest, name, slide, at)).map((e) => e.item));
    const rest = (items) => items.filter((item) => !gone.has(item)).map((item) => "chapter" in item ? { ...item, items: rest(item.items || []) } : item);
    manifest.outline = rest(manifest.outline);
    return deck.save(name, manifest);
  };

  /** Hide a slide in this talk, or show it again. A hidden slide stays in the outline and in
   *  the editor's list; presenting, the exports and the slide numbers leave it out. It is a
   *  property of the reference, so the same slide can be hidden in one talk and shown in
   *  another, and hidden at one place of a talk and shown at another (`at`, from 0, names the
   *  place; without it every place is meant). Returns the file written. */
  deck.set_hidden = async (name, slide, hidden = true, at = null) => {
    const manifest = await deck.load(name);
    for (const entry of await deck.occurrences(manifest, name, slide, at)) {
      if (hidden) entry.item.hidden = true;
      else delete entry.item.hidden;
    }
    return deck.save(name, manifest);
  };

  /** An archived presentation is left out of the library page's list; its slides stay searchable. */
  deck.set_archived = async (name, archived) => {
    const manifest = await deck.load(name);
    if (archived) manifest.archived = true;
    else delete manifest.archived;
    return deck.save(name, manifest);
  };

  /** A presentation's title, as one changes it in the editor's bar: its file name stays, so
   *  nothing that names the file breaks. Returns the file written. */
  deck.retitle = async (name, title) => {
    title = first_chars(one_spaced(str(title || "")), 200);
    if (!title) throw new S.DeckError("a presentation needs a title");
    const manifest = await deck.load(name);
    manifest.title = title;
    if (py.is_dict(manifest.meta)) delete manifest.meta.title;  // (the title in "meta" would win over it)
    return deck.save(name, manifest);
  };

  /** What names a presentation by its file name, said before the file is renamed:
   *  [{"what", "how"}], how each is handled. */
  deck.talk_pointers = async (name) => {
    name = await deck.name_of(name);
    const own = await deck.presentation_path(name);
    const out = [];
    const brief = await deck.brief_path(name);
    if (await fs.isfile(brief)) out.push({ what: `${py.path.relpath(brief, deck.HOME)}, its brief`, how: "moved with it" });
    let chats = 0;
    try {
      // (what is not an object where one is looked into was an AttributeError in Python: no chats)
      const kept = py.json_loads(await fs.read_text(py.path.join(deck.HOME, ".cache", "chat.json")));
      const talks = py.is_dict(kept) ? kept.talks || {} : null;
      const mine = py.is_dict(talks) ? talks[name] || {} : null;
      const held = py.is_dict(mine) ? mine.chats || [] : null;
      chats = Array.isArray(held) || typeof held === "string" ? held.length : py.is_dict(held) ? Object.keys(held).length : 0;
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
      chats = 0;
    }
    if (chats) out.push({ what: `its ${chats} chat${chats !== 1 ? "s" : ""} with Claude`, how: "moved to the new name" });
    if (await fs.isdir(py.path.join(deck.HOME, ".cache", "proposals", name))) out.push({ what: "Claude's suggestions for it not yet decided", how: "moved to the new name" });
    const exported = py.path.join(await deck.presentation_dir(name), "exports");
    const made = await fs.isdir(exported) ? py.sorted(await fs.listdir(exported)) : [];
    if (made.length) out.push({ what: `its exported copy (${made[0]})`, how: "moved with it, under its old name until the next export" });
    // (Links by id, as the tool writes them since 2026-12-01, do not change; only those by name do.)
    const needles = [`presentations/${name}/`, `talk=${name}`];
    for (const path of await files_under(deck.HOME, (d) => d.startsWith(".") || d === "assets" || d === "exports")) {
      if (!/\.(?:html|json|md)$/.test(path) || path === own) continue;
      let text;
      try { text = await fs.read_text(path); }
      catch (e) { if (!S.is_error(e, [S.OSError, S.UnicodeError])) throw e; continue; }
      if (needles.some((needle) => text.includes(needle))) out.push({ what: `${py.path.relpath(path, deck.HOME)} names it in its text`, how: "not changed: change it by hand" });
    }
    return out;
  };

  /** Gives a presentation another name: its folder renamed (with its brief, its files and its
   *  exports), so that git sees a rename and `git log --follow` goes on through it. Its id stays,
   *  so nothing that names it by id changes. Returns the files touched, for one commit. */
  deck.rename_talk = async (name, new_) => {
    name = await deck.name_of(name);
    if (typeof (new_ || "") !== "string" || !once(deck.NAME).test(new_ || "")) throw new S.DeckError(`'${str(new_)}' is not a presentation name (letters, digits, - and _)`);
    if (!(await deck.names()).includes(name)) throw new S.DeckError(`no presentation '${name}'`);
    if ((await deck.names()).includes(new_) || await fs.exists(py.path.join(deck.presentations_dir(), new_))) throw new S.DeckError(`there is a presentation '${new_}' already`);
    const folder = await deck.presentation_dir(name);
    const target = py.path.join(deck.presentations_dir(), new_);
    const touched = await files_under(folder);
    await fs.rename(folder, target);
    touched.push(...touched.map((p) => py.path.join(target, py.path.relpath(p, folder))));
    for (const cache of [py.path.join(deck.HOME, ".cache", "proposals", name)]) {
      if (await fs.isdir(cache)) await fs.rename(cache, py.path.join(deck.HOME, ".cache", "proposals", new_));
    }
    stale(deck._PRES);
    return touched;
  };

  /** Make a top-level chapter. With `first` and `last` (numbers of slides in the talk) those
   *  slides, which must stand directly in the outline, move into it and the chapter takes their
   *  place. Without, it comes last and is empty. Returns the file written. */
  deck.chapter_add = async (name, title, first = null, last = null) => {
    const manifest = await deck.load(name);
    title = one_spaced(str(title || ""));
    if (!title) throw new S.DeckError("a section needs a title");
    const outline = manifest.outline;
    if (first === null || first === undefined) {
      outline.push({ chapter: title, items: [] });
      return deck.save(name, manifest);
    }
    const listed = [...await deck.walk(outline)];
    last = last === null || last === undefined ? first : last;
    if (!(1 <= first && first <= last && last <= listed.length)) throw new S.DeckError(`${name} has ${listed.length} slides; slides ${first} to ${last} are not all there`);
    const chosen = listed.slice(first - 1, last).map((e) => e.item);
    if (listed.slice(first - 1, last).some((e) => e.keys.length)) throw new S.DeckError("those slides are in a section already; a section inside a section is written in the file by hand or made in the editor");
    const at = outline.findIndex((item) => item === chosen[0]);
    manifest.outline = [...outline.slice(0, at).filter((item) => !chosen.includes(item)), { chapter: title, items: chosen }, ...outline.slice(at).filter((item) => !chosen.includes(item))];
    return deck.save(name, manifest);
  };

  deck.chapter_rename = async (name, chapter, title) => {
    const manifest = await deck.load(name);
    deck.find_items(manifest.outline, chapter);  // fails with a clear message when there is none
    const tops = manifest.outline.filter((item) => "chapter" in item);
    // (find_items gives the outline itself for no chapter at all; Python's next() then stopped with an error, and so does this)
    const item = tops.find((one, k) => one.chapter === chapter || String(k + 1) === str(chapter));
    if (!item) throw new StopIteration("");
    item.chapter = one_spaced(str(title || "")) || item.chapter;
    return deck.save(name, manifest);
  };

  // ---------------------------------------------------------------- a library of one's own

  // The presentations (presentations/<name>/) and topics (slides/<name>/) that come with the tool, the
  // first thing a newcomer sees: the pitch (why slidekit, made with it), then the tutorial.
  deck.EXAMPLES = ["pitch", "tutorial"];

  /** Copy the examples that come with the tool (EXAMPLES: the pitch and the tutorial) into a
   *  library (the open one), each as its own presentation and slides, which can then be changed
   *  like any other. One the library has already (by folder) is left alone. Returns the files
   *  written; nothing when the library has them all or is the tool's own folder. A presentation's
   *  whole folder is copied (its references.bib, say), never its exports, cache or pictures. */
  deck.add_tutorial = async (where = null) => {
    where = where || deck.HOME;
    if (await deck.is_examples(where)) return [];
    let written = [];
    const missing = [];
    for (const name of deck.EXAMPLES) {
      const source_slides = py.path.join(deck.ROOT, "slides", name);
      const source_folder = py.path.join(deck.ROOT, "presentations", name);
      const target_slides = py.path.join(where, "slides", name), target_folder = py.path.join(where, "presentations", name);
      const target_talk = py.path.join(target_folder, deck.PRES_FILE);
      if (!(await fs.isdir(source_slides)) || !(await fs.isfile(py.path.join(source_folder, deck.PRES_FILE)))) {
        missing.push(name);
        continue;
      }
      if (await fs.exists(target_slides) || await fs.exists(target_talk)) continue;
      await deck.copy_tree(source_slides, target_slides, { ignore: [deck.THUMB_FILE, ".cache"] });
      await deck.copy_tree(source_folder, target_folder, { dirs_exist_ok: true, ignore: [deck.THUMB_FILE, ".cache", "exports"] });
      written = written.concat(await files_under(target_folder), await files_under(target_slides));
    }
    if (missing.length === deck.EXAMPLES.length) throw new S.DeckError("the tool's examples are not there (slides/pitch/, slides/tutorial/, presentations/…)");
    if (!written.length) throw new S.DeckError("this library has the examples already (slides/pitch/ and slides/tutorial/)");
    stale(deck._PRES);
    return written;
  };

  /** Make a library: a folder with slides/ and presentations/, its settings (library.json), a
   *  .gitignore for what does not belong in history (the picture cache, exports, heavy media)
   *  and media.json, as a git repository of its own with one first commit; with `tutorial` it starts with a copy
   *  of the tutorial, otherwise empty. Then the tool's settings file names it as the library to open. A folder that
   *  is a library already is only named. Returns what was done, as sentences.
   *  `path`: a library here is a folder under /lib. A plain name ("talks") is /lib/talks; a path under /lib is
   *  itself; any other path (a page may still send one of a disk, "~/slides") is /lib/<its last part>; nothing
   *  is the default library. The check that the folder is outside the tool's own is kept, though no folder under
   *  /lib can be in /tool. */
  deck.library_init = async (path = null, tutorial = false) => {
    path = py.path.normpath(String(path || deck.DEFAULT_LIBRARY).replace(/\\/g, "/"));
    if (!(path.startsWith("/lib/") && path.length > "/lib/".length)) {
      const last = py.path.basename(path);
      if (!last || last === "." || last === ".." || last === "~" || path === "/lib") throw new S.DeckError(`'${path}' does not name a folder for a library`);
      path = py.path.join("/lib", last);
    }
    const inside = path === py.path.normpath(deck.ROOT) || path.startsWith(py.path.normpath(deck.ROOT) + "/");
    if (inside) throw new S.DeckError(`${path} is inside the tool's own folder; a library belongs outside it, so that removing the tool never removes the slides`);
    const said = [];
    const fresh = !(await fs.isfile(py.path.join(path, "library.json")));
    if (fresh) {
      if (await fs.isdir(path) && (await fs.listdir(path)).some((name) => name !== ".git") && !(await fs.isdir(py.path.join(path, "slides")))) {
        throw new S.DeckError(`${path} holds other things already; name an empty or a new folder`);
      }
      for (const folder of ["slides", "presentations"]) await fs.makedirs(py.path.join(path, folder));
      await S.places.write_atomic(py.path.join(path, "library.json"), py.json_dumps({ formatVersion: await deck.format_version(), ...deck.SETTINGS }, { indent: 2 }) + "\n");
      await fs.write(py.path.join(path, ".gitignore"), "# Drawn again when missing: the library page's pictures of slides.\n.cache/\n" + deck.THUMBS_IGNORE + deck.EXPORTS_IGNORE + "# Written by ./slide export; made again from the slides.\nexports/\n");
      await fs.write(py.path.join(path, "README.md"), "# Slide library\n\nSlides (a folder each, `slides/<id>/slide.html` with the slide's own files beside it, in folders of your own if you like) and " +
        "presentations (`presentations/<name>/presentation.json`, naming slides by id) for " + S.PRODUCT + ".\n" +
        "This folder is a git repository of its own: its history is the history of the slides.\n" +
        "The files' format is written down in the tool's `format/SPEC.md`.\n\n" +
        "Videos and other files larger than the limit in `library.json` are NOT in git. `media.json` lists them\n" +
        "(size and sha256), so a missing or changed one is reported by `./slide check`, but they need a backup of their own.\n");
      if (tutorial && (await deck.add_tutorial(path)).length) said.push("copied the examples into it (the pitch and the tutorial)");
      said.unshift(`made the library ${path}`);
    }
    const was = deck.HOME;
    deck.HOME = path;
    try {
      await deck.media_sync();
      const has_git = !!S.git;  // shutil.which("git"): git is app/server/git.js here
      if (fresh && !has_git) {
        said.push("git is not installed, so the library keeps no versions yet; install git and run `git init` in it to start its history");
      } else if (fresh) {
        if (!(await deck.git(path, "rev-parse", "--git-dir"))[0]) {
          const [made, why] = await deck.git(path, "init", "--quiet");
          said.push(made ? "made it a git repository" : `git init did not work (${strip(why)}): the library has no history yet`);
        }
        await deck.git(path, "add", "-A");
        const [made, why] = await deck.git(path, "commit", "--quiet", "-m", "library: created");
        const lines = splitlines(strip(why));
        said.push(made ? "recorded it as the first commit" : "git did not record it: " + (lines.length ? lines : ["no reason given"]).slice(-1)[0]);
      }
    } finally {
      deck.HOME = was;
    }
    await S.places.set_config({ library: path }, deck.CONFIG);
    deck.HOME = path;
    said.push(`the tools now open ${path} (written in ${deck.CONFIG})`);
    return said;
  };

  /** What lies in the tool's own folder besides the demo: [presentation names, topic folders of slides/]. */
  deck.tool_content = async () => {
    const talks = (await deck.presentation_folders(deck.ROOT)).filter((name) => !deck.EXAMPLES.includes(name));
    const there = py.path.join(deck.ROOT, "slides");
    const topics = [];
    for (const name of await fs.isdir(there) ? await fs.listdir(there) : []) {
      if (await fs.isdir(py.path.join(there, name)) && !deck.EXAMPLES.includes(name)) topics.push(name);
    }
    return [talks, py.sorted(topics)];
  };

  /** Move what is not the demo (every presentation but the tutorial, every topic folder but
   *  slides/tutorial) from the tool's folder into the open library, with its history. In Python the
   *  tool's repository was cloned, cut down to these files (git filter-branch) and merged into the library, and the
   *  files then removed from the tool's folder in one commit there.
   *  (None of that can be done here: the tool's folder is no git repository and cannot be written. The checks before
   *  it are kept, and they end where Python's did on a computer without git: "the tool's folder is not a git
   *  repository; copy the files by hand". The hosted tool holds nothing but the demo, so the usual answer is the
   *  sentence saying there is nothing to move.) */
  deck.library_adopt = async (dry = false, keep = false) => {  // eslint-disable-line no-unused-vars
    if (!(await deck.is_library()) || await deck.is_examples()) throw new S.DeckError("there is no library of your own to move things to; make one with ./slide library init");
    const [talks, topics] = await deck.tool_content();
    if (!talks.length && !topics.length) return ["the tool's folder holds nothing but the demo; there is nothing to move"];
    let now = [...talks.map((talk) => `presentations/${talk}`), ...topics.map((topic) => `slides/${topic}`)];
    const there = [], clash = [];
    for (const relative of now) if (await fs.exists(py.path.join(deck.ROOT, relative))) there.push(relative);
    now = there;
    for (const relative of now) if (await fs.exists(py.path.join(deck.HOME, relative))) clash.push(relative);
    if (clash.length) throw new S.DeckError(`the library has ${clash.join(", ")} already; nothing was moved`);
    if (!(await deck.git(deck.ROOT, "rev-parse", "--git-dir"))[0]) throw new S.DeckError("the tool's folder is not a git repository; copy the files by hand");
    const dirty = strip((await deck.git(deck.ROOT, "status", "--porcelain", "--", ...now))[1]);
    if (dirty) throw new S.DeckError("these have changes that are not committed in the tool's repository; commit them first:\n" + dirty);
    const said = [`to move: ${now.join(", ")}`];
    if (dry) return [...said, `into ${deck.HOME}, with their history; nothing was changed (dry run)`];
    // (no process here: `git clone` could not be run, and Python said so in these words)
    throw new S.DeckError("git could not copy the tool's repository: git is not available in the browser");
  };

  // ---------------------------------------------------------------- checking

  /** Things to look at before presenting: a list of sentences, empty when all is in order. */
  deck.check = async (name) => {
    const manifest = await deck.load(name);
    const listed = [...await deck.walk(manifest.outline)];
    const problems = listed.length ? [] : ["its outline names no slides yet"];
    const theme = py.is_dict(manifest.theme) ? (manifest.theme || {}).name : null;
    if (theme && theme !== "neutral") {
      if (![...await S.looks.names("theme")].includes(theme)) problems.push(`its theme '${theme}' is neither the library's (themes/${theme}/) nor the tool's: it is drawn in the ${S.looks.DEFAULT_THEME} theme`);
    }
    const seen = new Set();
    const notes = every(deck.MANUSCRIPT);
    for (const entry of listed) {
      const slide = entry.slide;
      if (seen.has(slide)) continue;  // shown at several places: looked at once
      seen.add(slide);
      if (await deck.is_missing(slide)) {
        problems.push(`it names the slide ${slide}, which is not in the library (the editor offers to link that place to another slide)`);
        continue;
      }
      const path = await deck.slide_path(slide);
      const text = await fs.read_text(path);
      if ((text.match(notes) || []).length > 1) problems.push(`${await deck.folder_of(slide)} has more than one <aside class="lecture-notes">; only the first is used`);
      for (const relative of await deck.files_of(text)) {
        if (!(await fs.isfile(py.path.join(py.path.dirname(path), relative)))) problems.push(`${await deck.folder_of(slide)} uses ${relative}, which is not in its folder slides/${await deck.folder_of(slide)}/`);
      }
    }
    try {
      const written = py.json_loads(await fs.read_text(await deck.presentation_path(name)));
      if (py.is_dict(written)) {  // (anything else was an AttributeError in Python, passed over)
        const by_path = [...await deck.walk(deck.tidy_outline_raw(written.outline))].map((e) => e.slide).filter((slide) => !S.ids.valid(slide));
        if (by_path.length) problems.push(`its file names ${by_path.length} slide(s) by path, not by id (${by_path[0]}…); any change to the outline in the editor writes ids`);
      }
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.ValueError])) throw e;
    }
    return problems;
  };

  /** The outline as the file has it, without looking anything up: for saying how it names its slides. */
  deck.tidy_outline_raw = (outline) => {
    const out = [];
    for (let item of Array.isArray(outline) ? outline : []) {
      item = typeof item === "string" ? { slide: item } : item;
      if (py.is_dict(item) && typeof item.slide === "string") out.push(item);
      else if (py.is_dict(item) && "section" in item) out.push({ ...item, items: deck.tidy_outline_raw(item.items) });
    }
    return out;
  };

  /** format/events.py, a slide's events list read and written: S.events (events.js). */
  deck.eventlist = () => S.events;

  /** The presses a slide's fragments take, as reveal.js counts them: fragments that share a
   *  data-fragment-index are one step; each one without an index is a step of its own.
   *  (An index is written in the digits 0-9: Python's \d took other scripts' digits too.) */
  deck.count_steps = (shown) => {
    const indices = new Set();
    let alone = 0;
    for (const tag of shown.match(/<[a-zA-Z][^>]*>/g) || []) {
      if (!new RegExp(`(?<![${W}])class\\s*=\\s*["'][^"']*(?<![${W}-])fragment(?![${W}-])`, "u").test(tag)) continue;
      const index = new RegExp(`(?<![${W}])data-fragment-index\\s*=\\s*["']?\\s*(-?[0-9]+)`, "u").exec(tag);
      if (index) indices.add(parseInt(index[1], 10));
      else alone += 1;
    }
    return indices.size + alone;
  };

  /** Things wrong with the library as a whole: slides that share an id while git is busy, and
   *  heavy files that media.json lists and that are missing or changed. */
  deck.check_library = async () => {
    await deck.index();
    const problems = (await deck.notices()).map((n) => n.text).filter((text) => text.startsWith("Two slides have the id"));
    await deck.media_sync(false);
    return problems.concat(await deck.media_problems());
  };

  // Not carried over: print_listing, shown, main (the command line: printing, argparse); the part of
  // library_adopt after its checks (git clone, filter-branch, fetch, merge and the removal from the tool's folder:
  // other programs, a temporary folder and a writable tool folder, none of which is here; the function says what
  // Python said when the first of them failed); save_asset's
  // temporary file (.upload-<process id>-…: the bytes are compared and written once).
})(typeof self !== "undefined" ? self : globalThis);
