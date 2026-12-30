// routes/slides.py carried over (S.routes.slides). Presentations and slides: a presentation for the viewer and the
// editor (/api/deck/<name>), a slide, the editor's recent steps kept across reloads (.cache/undo/), comments,
// references, and every change to a presentation or a slide, each one commit.
//
// What a handler is given is said in table.js. Python's `versions` is S.history, `own_later` S.pictures.own_later,
// `chat` S.chat and `proposals` S.proposals: each is called when it is there (see `versions` and the notes at the
// calls), so that these handlers answer before those files are carried over.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.slides = S.routes.slides || {};

  // ---- what Python did by itself, for this file only ----
  /** str(value) for what a request may hold: text as it is, None, True, False, a number (a list or dict as JSON). */
  const str = (v) => typeof v === "string" ? v : v == null ? "None" : v === true ? "True" : v === false ? "False" : typeof v === "number" ? String(v) : py.json_dumps(v);
  /** int(value): a number cut to a whole one, True as 1, text that is a whole number; ValueError otherwise. */
  const int = (v) => {
    if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
    if (typeof v === "boolean") return +v;
    if (typeof v === "string" && /^\s*[+-]?[0-9]+(_[0-9]+)*\s*$/.test(v)) return parseInt(v.replace(/_/g, ""), 10);
    throw new S.ValueError(`invalid literal for int() with base 10: ${py.json_dumps(v)}`);
  };
  /** text.splitlines(keepends=True) */
  const splitlines = (text) => text.match(/[^\n\r\x0b\f\x1c-\x1e\x85\u2028\u2029]*(?:\r\n|[\n\r\x0b\f\x1c-\x1e\x85\u2028\u2029])|[^\n\r\x0b\f\x1c-\x1e\x85\u2028\u2029]+$/g) || [];
  /** list(dict.fromkeys(items)) */
  const unique = (items) => [...new Set(items)];
  /** {k: v for k, v in item.items() if k not in keys} */
  const without = (item, keys) => Object.fromEntries(Object.entries(item).filter(([k]) => !keys.includes(k)));
  /** os.path.relpath(path, deck.HOME), with "/" */
  const in_library = (path) => py.path.relpath(path, S.deck.HOME);
  // gzip.open(path, "rt" | "wt"): the browser's own streams. (Where it has none, the text is kept as it is.)
  const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const gzip = async (text) => typeof CompressionStream === "undefined" ? py.utf8(text) : through(py.utf8(text), new CompressionStream("gzip"));
  const gunzip = async (bytes) => py.text(bytes[0] === 0x1f && bytes[1] === 0x8b ? await through(bytes, new DecompressionStream("gzip")) : bytes);

  // history.py (Python's `versions`) is carried over apart. Each of its functions is called when S.history has it;
  // until then what stands in is what Python answered in a library without git, as far as an answer shows it:
  // nothing is recorded, and no entry is kept open.
  const mode = async () => String((await S.deck.settings()).history || "").toLowerCase() === "manual" ? "manual" : "automatic";
  const TOUCHED = new Map();  // the entries the stand-in was told of: entry → {began, last} (in memory only)
  const STAND_IN = {
    // "" or why nothing was recorded (deck.record; nothing in Manual mode).
    commit_now: async (paths, _items, action, detail = "") => await mode() === "manual" ? "" : S.deck.record(paths, `${action} ${detail}`),
    // [kind, id, title] of a slide, from its key (the title is its folder: history.human_title is not here).
    slide_item: async (slide, text = null) => {
      slide = await S.deck.key_of(slide);
      if (text === null) {
        try { text = await fs.read_text(await S.deck.slide_path(slide)); }
        catch (e) { if (!S.is_error(e, [S.OSError, S.DeckError])) throw e; text = ""; }
      }
      return ["slide", await S.deck.id_of(slide) || await S.deck.folder_of(slide), text ? "" : await S.deck.folder_of(slide)];
    },
    pres_item: async (name) => {
      let title;
      try { title = (await S.deck.load(name)).title || name; }
      catch (e) { if (!(e instanceof S.DeckError)) throw e; title = name; }
      return ["pres", await S.deck.presentation_id(name), title];
    },
    items_of: async (_paths) => [["lib", "library", "files"]],
    outline_action: (before, after) => before.length !== after.length || before.some((s, i) => s !== after[i]) ? "reorder" : "edit",
    reorder_detail: (_before, _after) => "",
    // An entry as the editor's save indicator shows it (nothing closes it later, and nothing is committed for it).
    touch: async (entry, _paths, _items, _action, _detail = "") => {
      const now = py.time();
      if (!TOUCHED.has(entry)) TOUCHED.set(entry, { began: now, last: now });
      TOUCHED.get(entry).last = now;
      return { began: TOUCHED.get(entry).began, last: now, open: true, mode: await mode() };
    },
    state: async (entry = null) => {
      const made = entry ? TOUCHED.get(entry) : null;
      let effective = {};
      try { effective = (await S.prefs.load()).effective || {}; } catch (e) { effective = {}; }
      const idle = Number(effective["editor.autosave.idle"] || 0) * 60;
      const cap = Number(effective["editor.autosave.cap"] || 0) * 60 || Number((await S.deck.settings()).merge_minutes || 0) * 60;
      return { mode: await mode(), open: !!made, began: made ? made.began : null, last: made ? made.last : null, silent: Number((S.env || {}).SLIDE_DECK_SILENT || 12), idle, cap };
    },
  };
  const versions = Object.fromEntries(Object.keys(STAND_IN).map((name) => [name, async (...given) => S.history && S.history[name] ? S.history[name](...given) : STAND_IN[name](...given)]));
  routes.versions = versions;

  // ---------------------------------------------------------------- recent steps, across reloads
  // Each slide's undo history, as the editor last had it: .cache/undo/<id>.json.gz in the library
  // (never in git), its last 100 steps kept for good (Benjamin, 2026-12-01). The first step is kept
  // whole and every other as the lines that changed from the one before (difflib), so a slide's 100
  // steps are a few kB. A safety cap of UNDO_MB for the whole library: past it, at the server's
  // start, the oldest steps of the slides edited least recently go first.
  // (The steps are in files, so they outlive the worker being stopped, as they outlived Python's server.)
  routes.UNDO_MB = () => Number((S.env || {}).SLIDE_DECK_UNDO_MB) || 256;  // (read when used: the host fills S.env)

  routes.undo_path = async (slide) => {
    const key = str(slide || "");
    const name = S.ids.valid(key) ? key : (await py.sha256(key)).slice(0, 24);
    return py.path.join(await S.deck.examples_readonly() ? S.places.data_dir() : py.path.join(S.deck.HOME, ".cache"), "undo", name + ".json.gz");
  };

  /** [text, …] as {"base": the first, "diffs": [[[i1, i2, [lines]], …] per later step]}. */
  routes.steps_packed = (steps) => {
    const out = { base: steps[0], diffs: [] };
    let before = splitlines(steps[0]);
    for (const text of steps.slice(1)) {
      const after = splitlines(text);
      const ops = new S.uses.SequenceMatcher(before, after).get_opcodes().filter(([tag]) => tag !== "equal").map(([, i1, i2, j1, j2]) => [i1, i2, after.slice(j1, j2)]);
      out.diffs.push(ops);
      before = after;
    }
    return out;
  };

  routes.steps_unpacked = (packed) => {
    if (!("base" in packed)) throw new S.KeyError("base");
    let lines = splitlines(packed.base);
    const steps = [packed.base];
    for (const ops of packed.diffs) {
      for (const [i1, i2, fresh] of [...ops].reverse()) lines = lines.slice(0, i1).concat(fresh, lines.slice(i2));  // (from the end, so the earlier places stay where they were)
      steps.push(lines.join(""));
    }
    return steps;
  };

  // What undo_read and undo_prune took for a file that cannot be read: (OSError, ValueError, EOFError, KeyError,
  // TypeError). A file cut short or not gzip is the stream's TypeError here, as a wrong shape inside is.
  const unreadable = (e) => S.is_error(e, [S.OSError, S.ValueError, S.KeyError]) || e instanceof TypeError;

  routes.undo_read = async (slide) => {
    const path = await routes.undo_path(slide);
    try {
      const kept = py.json_loads(await gunzip(await fs.read(path)));
      const steps = "base" in kept ? routes.steps_unpacked(kept) : (kept.steps || []);
      return { steps, at: int(kept.at || 0), bytes: await fs.getsize(path) };
    } catch (e) {
      if (!unreadable(e)) throw e;
      return { steps: [], at: 0, bytes: 0 };
    }
  };

  routes.undo_write = async (told) => {
    if (!py.is_dict(told)) throw new TypeError("the recent steps are sent as an object");  // (Python: AttributeError, a 500)
    const path = await routes.undo_path(told.slide);
    if (told.forget) {
      try { await fs.remove(path); } catch (e) { if (!(e instanceof S.OSError)) throw e; }
      return { ok: true, bytes: 0 };
    }
    // (`told.get("steps") or []`, gone through as Python goes through it: a text letter by letter, a dict by its keys)
    const sent = Array.isArray(told.steps) ? told.steps : typeof told.steps === "string" ? Array.from(told.steps) : py.is_dict(told.steps) ? Object.keys(told.steps) : [];
    const steps = sent.filter((s) => typeof s === "string").slice(-100);
    const at = Math.max(0, Math.min(steps.length - 1, int(told.at || 0)));
    if (!steps.length) return { ok: false };
    await fs.write(path, await gzip(py.json_dumps({ ...routes.steps_packed(steps), at, when: py.time() })));
    return { ok: true, bytes: await fs.getsize(path) };
  };

  /** The safety cap: past UNDO_MB in all, the slides edited least recently lose their oldest steps
   *  first (halved, then gone), until the library is under it. */
  routes.undo_prune = async () => {
    const folder = py.path.dirname(await routes.undo_path("x"));
    if (!(await fs.isdir(folder))) return;
    const found = [];
    for (const n of await fs.listdir(folder)) if (n.endsWith(".json.gz")) found.push([await fs.getmtime(py.path.join(folder, n)), py.path.join(folder, n)]);
    const files = py.sorted(found);
    let total = 0;
    for (const [, p] of files) total += await fs.getsize(p);
    for (const [, path] of files) {
      if (total <= routes.UNDO_MB() * 1048576) return;
      const size = await fs.getsize(path);
      try {
        const kept = py.json_loads(await gunzip(await fs.read(path)));
        const steps = routes.steps_unpacked(kept);
        const keep = steps.length > 2 ? steps.slice(Math.floor(steps.length / 2)) : [];
        if (keep.length) {
          // (Python gave the file its old date back, os.utime; a store here has no way to: it counts as edited now.)
          await fs.write(path, await gzip(py.json_dumps({ ...routes.steps_packed(keep), at: Math.max(0, int(kept.at || 0) - (steps.length - keep.length)), when: kept.when === undefined ? null : kept.when })));
        } else await fs.remove(path);
      } catch (e) {
        if (!unreadable(e)) throw e;
        await fs.remove(path);
      }
      total -= size - (await fs.exists(path) ? await fs.getsize(path) : 0);
    }
  };

  /** value when it is a list of strings (not empty, unless `empty`); else DeckError(said). */
  routes.strings = (value, said, empty = true) => {
    if (!Array.isArray(value) || !(value.length || empty) || !value.every((s) => typeof s === "string")) throw new S.DeckError(said);
    return value;
  };
  const strings = routes.strings;

  /** A slide's comments (comments.js; editor/comments.js), or with ?slides=a,b,… how many are open on each. */
  routes.comments_of = async (asked) => {
    if (asked.slides) return { open: await S.comments.open_count(asked.slides.split(",").filter(Boolean)) };
    return { comments: await S.comments.read(asked.slide || "") };
  };

  /** Every reference a presentation can cite (?deck=…; the library's alone without), for the editor's search (editor/cite.js). */
  routes.references_of = async (asked) => S.references.listing(await S.deck.name_of(asked.deck || "") || null, asked.uses === "1");  // (uses: Manage references)

  /** proposals.staged_bundle, while proposals.py is not carried over: nothing is staged (Claude's suggestions are
   *  the chat's), so it is deck.bundle, or with `slide` that one slide in the talk's theme. */
  const staged_bundle = async (talk, only = null, slide = null, staged = true) => {
    if (S.proposals && S.proposals.staged_bundle) return S.proposals.staged_bundle(talk, only, slide, staged);
    slide = slide ? await S.deck.key_of(slide) : slide;
    const data = await S.deck.bundle(talk, only ? only : slide ? 1 : null);
    if (!slide) return data;
    data.slides = [{ file: slide, id: await S.deck.id_of(slide), chapter: "", sub: [], text: await S.deck.read_slide(slide), assets: await S.deck.folder_of(slide) }];
    return data;
  };

  /** /api/deck/<name>: one answer holds the whole presentation, so a deck costs one request, not one per slide. */
  routes.deck_answer = async (name, asked, query) => {
    const thumb = /(?:^|&)thumb=([0-9]+)/.exec(query);
    if (name === "_slide") {
      // One slide alone, in the theme asked for: what a slide's own picture is drawn from.
      // (here: ?slide=original:<slide>: a borrowed slide's original as it is now, in the copy's place: borrow.js's
      // comparison. Said in the slide's name, which is what the viewer's ?thumb page passes on.)
      const original = (asked.slide || "").startsWith("original:"), which = original ? asked.slide.slice("original:".length) : asked.slide || "";
      const data = await S.deck.lone(which);
      if (original) await S.borrow.original(data, which);
      if (/^[a-z0-9-]+$/.test(asked.theme || "")) data.theme = { name: asked.theme };
      // Nothing of any talk on it: no number, date or title in the footer (the theme's logo stays).
      data.footer = { center: "", right: "" };
      return data;
    }
    // The editor asks with ?edit=1 and gets the hidden slides too, marked as such. The
    // handout page asks with ?read=1 and gets the talk as its audience may have it:
    // without the speaker notes and the slides that are the presenter's only.
    if (asked.staged === "1" || asked.slide || asked.theme) {
      // A picture of Claude's suggestion, or of one slide in the talk's theme (./slide shot),
      // or in another theme (the theme editor's preview).
      const data = await staged_bundle(name, thumb ? int(thumb[1]) : null, asked.slide || null, asked.staged === "1");
      // Only the theme's own choices: the talk's colour belongs to its own theme.
      if (/^[a-z0-9-]+$/.test(asked.theme || "")) data.theme = { name: asked.theme };
      return data;
    }
    // The editor (?editor=1) changes real slides only: it gets no References slides (generated).
    const data = await S.deck.bundle(name, thumb ? int(thumb[1]) : null, asked.edit === "1", asked.editor !== "1");
    if (asked.read === "1") await S.deck.for_readers(data);
    // The slides' own code runs where they are shown (the preference slides.scripts; theme/deck.js reads this). Not in
    // routes/slides.py: the Python server never says it, and its pages run no slide's code.
    // Never for a library that was added and is not trusted (libraries.trusted), whatever the preference says.
    if ((await S.prefs.load()).effective["slides.scripts"] === true && await S.libraries.trusted()) data.scripts = true;
    data.notices = await S.deck.notices();  // what the id index repaired lately (a copied folder, a merge)
    data.readonly_said = await S.deck.format_unknown();
    if (!data.readonly_said && await S.libraries.readonly_for_you()) data.readonly_said = S.libraries.READONLY_SAID;  // (here: Shared Libraries)  // (a library of a format this tool does not know: the editor says it once)
    return data;
  };

  // A slide's recent steps, kept across reloads (editor.js, keepSteps).
  routes.get_undo = async (a) => routes.undo_read(a.slide || "");

  // What names a presentation by its file name: said before "Rename the file too".
  routes.get_talk_pointers = async (a) => ({ pointers: await S.deck.talk_pointers(a.deck || "") });

  // One slide of the library as a presentation of its own: the editor opened on a slide and on no talk.
  routes.get_slide = async (a) => S.deck.lone(a.slide || "");

  // A new slide's text in a layout with a fresh id, not written (editor/outline.js draws New slide from it at once).
  // (`talk`: the presentation it is for; a page of another shape than 16:9's is said on the slide, data-size)
  routes.get_starter = async (a) => {
    const got = await S.deck.starter_text(a.layout || null);
    if (a.talk) {
      let page = "16:9";
      try { page = S.deck.slide_size(await S.deck.load(a.talk))[0]; } catch (e) { if (!(e instanceof S.DeckError)) throw e; }
      if (!S.deck.same_shape(page, "16:9")) got.text = S.deck.with_size(got.text, page);
    }
    return got;
  };

  routes.get_deck = async (h, { asked, query, m }) => h.send_answer(() => routes.deck_answer(py.unquote(m[1]), asked, query), S.routes.NOT_THERE, 404);

  routes.post_undo = async (h, { length }) => {
    // The editor's recent steps of a slide: {slide, steps, at} kept, or {slide, forget: true}.
    if (length > 64 * 1024 * 1024) return h.send_json({ error: "too many steps" }, 413);
    let told;
    try {
      const body = await h.read_body(64 * 1024 * 1024);
      told = py.json_loads(body.length ? body : "{}");
    } catch (e) {
      if (!(e instanceof S.ValueError)) throw e;
      return h.send_json({ error: "bad request" }, 400);
    }
    return h.send_json(await routes.undo_write(told));
  };

  routes.post_upload_asset = async (h, { query, length }) => {
    // The editor's pictures and videos: the file itself is the body.
    if (length > S.deck.MAX_ASSET) return h.send_json({ error: `the file is larger than ${Math.floor(S.deck.MAX_ASSET / 1048576)} MB` }, 413);
    const asked = py.parse_qs(query);
    // Into the folder of the slide it is for (?slide=<key>); the answer is the name to write in the slide.
    const slide = (asked.slide || [""])[0], wanted = (asked.name || [""])[0];
    if ((asked.replace || [""])[0] === "1") {
      // "Shrink picture": the slide's own file, replaced in place (the name stays, so the slide's text does not change); a version of its own.
      if (py.path.basename(wanted) !== wanted || !(await fs.isfile(py.path.join(py.path.dirname(await S.deck.slide_path(slide)), wanted)))) {
        return h.send_json({ error: "only a file of this slide can be replaced" }, 400);
      }
      const file = await S.deck.save_asset(slide, wanted, await h.read_body(S.deck.MAX_ASSET), true);
      const where = py.path.join(py.path.dirname(await S.deck.slide_path(slide)), file);
      return h.send_json({ path: file, history: await versions.commit_now([where], [await versions.slide_item(slide)], "edit", "picture shrunk") });
    }
    return h.send_json({ path: await S.deck.save_asset(slide, wanted, await h.read_body(S.deck.MAX_ASSET)) });
  };

  // --- presentations: each change writes presentations/<name>.json and is one commit.
  routes.post_new = async (h, { request, text }) => {
    // (Not Python's: {"fresh": true} without a name makes the presentation's folder its id, two words as a slide's,
    // and its title, "Untitled presentation" until one is typed, is the name people see.)
    const keys = (table) => Object.keys(table || {});
    const fresh = request.fresh === true && !text("name");
    const name = fresh ? S.ids.fresh([...keys((await S.deck.presentation_index()).ids), ...keys((await S.deck.index(false)).ids), ...await S.deck.names()]) : text("name");
    const written = await S.deck.new(name, text("from") || null, text("title") || (fresh ? "Untitled presentation" : null), request.copy === true, text("theme") || null);
    if (fresh) {
      const manifest = await S.deck.load(name);
      manifest.id = name;
      await S.deck.save(name, manifest);
    }
    // (Not Python's: {"slides": [ids or keys]}: the new presentation shows these slides of the library too, after its
    // title slide, the same files: the library page's "New presentation from these".)
    for (const s of Array.isArray(request.slides) ? request.slides : []) {
      if (typeof s !== "string" || !s) continue;
      const key = await S.deck.key_of(s);
      await S.deck.slide_path(key);
      if (!(await S.deck.slide_files(name)).includes(key)) written.push(await S.deck.add_reference(name, key));
    }
    return h.send_json({ name, history: await versions.commit_now(written, [await versions.pres_item(name)], "new") });
  };

  routes.post_retitle = async (h, { text, name }) => {
    // The editor's bar: the title, changed in place; the file name stays. Quick changes merge as quick saves do.
    const written = await S.deck.retitle(name, text("title"));
    const title = (await S.deck.load(name)).title;
    return h.send_json({ title: title === undefined ? null : title, history: await versions.commit_now([written], [await versions.pres_item(name)], "rename") });
  };

  routes.post_rename_talk = async (h, { text, name }) => {
    // "Rename the file too": presentations/<name>.json through git, its brief, its chats and Claude's suggestions with it.
    const new_ = text("to");
    await S.deck.presentation_path(new_);
    if (S.chat && S.chat.rename_talk) await S.chat.rename_talk(name, new_);  // (without chat.js: there are no chats to take along)
    const touched = await S.deck.rename_talk(name, new_);
    if (S.opened && S.opened.renamed) await S.opened.renamed(name, new_);
    if (text("title")) touched.push(await S.deck.retitle(new_, text("title")));
    return h.send_json({ name: new_, history: await versions.commit_now(touched, [await versions.pres_item(new_)], "rename", `was ${name}`) });
  };

  routes.post_archive = async (h, { request, given, name }) => {
    const archived = request.archived !== false;
    // One presentation ("deck"), or several ("decks", the library page's selection) as one commit.
    const decks = strings(given("decks", "list", [name]), "decks: a list of presentation names", false);
    const written = [], items = [];
    for (const d of decks) written.push(await S.deck.set_archived(d, archived));
    for (const d of decks) items.push(await versions.pres_item(d));
    return h.send_json({ archived, history: await versions.commit_now(written, items, "edit", archived ? "archived" : "back in the list") });
  };

  routes.post_settings = async (h, { request, given, name }) => {
    // Anything of the talk but its outline: {"set": {"meta": {…}, "theme": {…}, "transition": "fade", "header": null}}; null takes a key away.
    const manifest = await S.deck.load(name);
    for (const [key, value] of Object.entries(given("set", "dict", {}))) {
      if (key === "size" && value !== null && (await S.deck.slide_size(value))[0] !== value) {
        throw new S.DeckError(`${str(value)} is not a slide size: 16:9, 4:3, 16:10, a4, or a width and height such as 1080x1920 ` +
          `(each ${S.deck.CUSTOM.least} to ${S.deck.CUSTOM.most} px, the longer at most ${S.deck.CUSTOM.ratio} times the shorter)`);
      }
      if (key !== "outline") {
        if (value === null) delete manifest[key];
        else manifest[key] = value;
      }
    }
    // {"meta_merge": {"preflight": "…"}}: single keys of "meta", the others kept as written (null takes one away).
    if (py.is_dict(request.meta_merge)) {
      const meta = py.is_dict(manifest.meta) ? { ...manifest.meta } : {};
      for (const [key, value] of Object.entries(request.meta_merge)) {
        if (value === null) delete meta[key];
        else meta[key] = str(value);
      }
      manifest.meta = meta;
    }
    const carried = "theme" in given("set", "dict", {}) ? await S.looks.carry_talk_fonts(manifest.theme === undefined ? null : manifest.theme) : [];
    return h.send_json({ history: await versions.commit_now([await S.deck.save(name, manifest), ...carried], [await versions.pres_item(name)], "edit", "settings") });
  };

  // "Make all slides this size": the presentation's slides made for a page of another shape are told its size
  // (deck.resize_slides); those another presentation shows too are left, and counted.
  routes.post_slides_size = async (h, { name }) => {
    const [written, left] = await S.deck.resize_slides(name);
    return h.send_json({ changed: written.length, left, history: written.length ? await versions.commit_now(written, [await versions.pres_item(name)], "edit", "slide size") : "" });
  };

  routes.post_outline = async (h, { request, text, name, where }) => {
    // The editor's list sends the whole outline, and says what it did. An item may ask for a
    // slide to be made on the way: {"new": "<topic>", "title": …, "layout": …} a new slide,
    // {"copy": "<slide>"} a copy of one (with "text", the copy's own text; with "fresh": true a new slide made from it,
    // which says it is no copy: Continue on a new slide).
    // Everything written is one commit.
    const made = [], written = [];
    const page = S.deck.slide_size(await S.deck.load(name))[0];

    const settle = async (items) => {
      const out = [];
      for (let item of Array.isArray(items) ? items : []) {
        if (py.is_dict(item) && typeof item.new === "string") {
          // Without a title of its own, the heading is a placeholder ("Click to add title"), as in PowerPoint.
          // (here: a slide made in the editor stands directly in slides/, in no folder, whatever topic the page names:
          // Python made it in that topic. README "Where the browser version differs".)
          const slide = await S.deck.new_slide("", item.title || null, item.layout || null, null, null, true,
            typeof item.id === "string" ? item.id : null);
          // (made for this presentation's page: said on the slide when the page is not 16:9's shape, SPEC §3)
          if (!S.deck.same_shape(page, "16:9")) await S.deck.write_slide(slide, S.deck.with_size(await S.deck.read_slide(slide), page));
          written.push(where + slide);
          made.push(slide);
          item = { slide, ...without(item, ["new", "name", "title", "layout", "id"]) };
        } else if (py.is_dict(item) && typeof item.copy === "string") {
          const [slide, files] = await S.deck.copy_slide(item.copy, typeof item.to === "string" ? item.to : null,
            typeof item.text === "string" ? item.text : null, item.fresh === true);
          written.push(...files);
          made.push(slide);
          item = { slide, ...without(item, ["copy", "to", "text", "fresh"]) };
        } else if (py.is_dict(item) && "chapter" in item) {
          item = { ...item, items: await settle(item.items) };
        }
        out.push(item);
      }
      return out;
    };
    if (text("basis") && text("basis") !== await S.deck.file_stamp(name)) throw new S.deck.Changed(`presentations/${name}.json`);  // before any slide is made on the way
    const before = await S.deck.slide_files(name);
    // Slide files deleted with the change (a section removed with its slides, its tickbox "Also delete the
    // slides no other presentation uses"): only those no presentation names once the outline is written;
    // one commit now, and `before` and `paths` for Bring back (the editor's Ctrl+Z).
    const doomed = [];
    for (const s of Array.isArray(request.delete) ? request.delete : []) if (typeof s === "string" && s) doomed.push(await S.deck.key_of(s));
    let known = false, head = "", doomed_items = [];
    if (doomed.length) {
      const uses = await S.deck.references();
      const still = [];
      for (const s of doomed) if ((await S.deck.users_of(s, null, uses)).some((u) => u.talk !== name)) still.push(s);
      if (still.length) throw new S.DeckError(`${still.join(", ")}: another presentation uses it, so it is not deleted`);
      [known, head] = await S.deck.git(S.deck.HOME, "rev-parse", "HEAD");
      for (const s of doomed) doomed_items.push(await versions.slide_item(s));
    }
    const settled = await settle(request.outline);
    written.push(await S.deck.set_outline(name, settled, text("basis") || null));
    if (doomed.length) {
      const gone = await S.deck.delete_slides(doomed, true);
      const after = await S.deck.slide_files(name);
      return h.send_json({ history: await versions.commit_now([...written, ...gone], [await versions.pres_item(name), ...doomed_items], "delete"), made, files: after,
        before: known ? head.trim() : "", paths: gone.map(in_library) });
    }
    const after = await S.deck.slide_files(name);
    const items = [await versions.pres_item(name)];
    for (const s of made) items.push(await versions.slide_item(s));
    const action = !made.length ? await versions.outline_action(before, after) : "reorder";
    const detail = await versions.reorder_detail(before, after) || (action === "edit" ? "sections" : "");
    // An outline's changes in one visit to the editor are one entry (the editor names it); else one commit now.
    let said;
    if (text("entry")) { await versions.touch(text("entry"), written, items, action, detail); said = ""; }
    else said = await versions.commit_now(written, items, action, detail);
    // The new slides' text as written, and the file's new stamp: the editor drew a new slide before this
    // answer came (outline.js quickNew) and only takes its name and id from it.
    const texts = {};
    for (const s of made) texts[s] = await S.deck.read_slide(s);
    return h.send_json({ history: said, made, files: after, stamp: await S.deck.file_stamp(name), texts });
  };

  routes.post_add_reference = async (h, { given, text, name }) => {
    // Another talk shows slides too: {"slides": [paths]}. Those it shows already are left as they are; one commit.
    const wanted = [];
    for (const s of given("slides", "list", [text("slide")])) if (typeof s === "string" && s) wanted.push(await S.deck.key_of(s));
    const shows = await S.deck.slide_files(name);
    const there = wanted.filter((s) => shows.includes(s));
    const added = unique(wanted).filter((s) => !there.includes(s));
    const written = [];
    for (const slide of added) written.push(await S.deck.add_reference(name, slide));
    return h.send_json({ added, there, history: added.length ? await versions.commit_now(written, [await versions.pres_item(name)], "reorder", `${added.length} added`) : "" });
  };

  // --- slides: one file each, in the library.
  // The editor writes a slide file, which also records a version in git. A slide that other
  // presentations than the one being edited ("deck") show is written only with "all": true.
  routes.post_save_slide = async (h, { request, given, text, name }) => {
    const was = given("was", "str", null);
    // The file is written at once. The editor's saves of one visit to the slide
    // are one entry of the history, committed when it closes (history.js); a version
    // brought back, or a save without an entry, is a commit of its own now.
    const restoring = text("note").startsWith("restored");
    const done = await S.deck.save_slide(text("file"), request.text === undefined ? null : request.text, was, text("note") || null,
      request.all === true, name || null, false);
    const item = await versions.slide_item(text("file"), done.text);
    const paths = done.paths;
    delete done.paths;
    if (text("entry") && !restoring) done.version = await versions.touch(text("entry"), paths, [item], "edit");
    else done.history = await versions.commit_now(paths, [item], restoring ? "restore" : "edit");
    done.rule = await versions.state(text("entry"));
    done.file = await S.deck.key_of(text("file"));
    // Its own picture is drawn again a moment later, in this talk's theme, never while saving.
    // (Without pictures.js nothing draws it: the picture stays as it was.)
    if (S.pictures && S.pictures.own_later) await S.pictures.own_later(await S.deck.key_of(text("file")), name || null, h.base);
    return h.send_json(done);
  };

  // "Save a copy just for this presentation": the slide is copied, with the new text, and this talk names the copy.
  routes.post_detach_slide = async (h, { given, text, name }) => {
    const [own, touched] = await S.deck.own_copy(name, text("file"), given("text", "str", null));
    return h.send_json({ file: own, history: await versions.commit_now(touched, [await versions.slide_item(own), await versions.pres_item(name)], "new", "own copy") });
  };

  routes.post_use_instead = async (h, { text }) => {
    // The "Used in N" panel's "Show this slide there instead": the presentations showing a copy show the slide itself (one commit).
    const [changed, written] = await S.uses.use_instead(text("copy"), text("slide"));
    let said = "";
    if (written.length) {
      const items = [];
      for (const n of changed) items.push(await versions.pres_item(n));
      said = await versions.commit_now(written, items, "edit", `${await S.deck.folder_of(await S.deck.key_of(text("slide")))} instead of ${await S.deck.folder_of(await S.deck.key_of(text("copy")))}`);
    }
    return h.send_json({ changed, history: said });
  };

  routes.post_comments = async (h, { request, text }) => {
    // A slide's comments changed (editor/comments.js): {"slide", "do": "add" | "change" | "delete", …}; one commit each.
    const comments = S.comments;
    const slide = await S.deck.key_of(text("slide")), do_ = text("do");
    let made, written, what;
    if (do_ === "add") {
      [made, written] = await comments.add(slide, text("text"), text("on"), text("kind") || "note", null, request.marks === undefined ? null : request.marks, request.area === undefined ? null : request.area);
      what = "comment added";
    } else if (do_ === "change") {
      const fields = {};
      for (const k of ["text", "kind", "on", "resolved", "answer", "marks", "area"]) if (k in request) fields[k] = request[k];
      [made, written] = await comments.change(slide, text("id"), fields);
      const resolved = fields.resolved;
      what = "resolved" in fields ? ((Array.isArray(resolved) ? resolved.length : py.is_dict(resolved) ? Object.keys(resolved).length : resolved) ? "comment resolved" : "comment reopened") : "comment changed";
    } else if (do_ === "delete") {
      made = null; written = await comments.delete(slide, text("id"));
      what = text("id") === "resolved" ? "resolved comments deleted" : "comment deleted";
    } else {
      throw new S.DeckError("do: add, change or delete");
    }
    return h.send_json({ comment: made, comments: await comments.read(slide),
      history: await versions.commit_now([written], [await versions.slide_item(slide)], "edit", what) });
  };

  routes.post_fetch_picture = async (h, { text }) => {
    // Smart paste (editor/smartpaste.js): a picture's web address fetched once into the slide's folder.
    return h.send_json({ path: await S.smartpaste.fetch_picture(text("slide"), text("url")) });
  };

  routes.post_references = async (h, { path, text }) => {
    // The editor's Insert → Reference… (editor/cite.js): BibTeX added to the library's references.bib
    // (deduplicated by key and DOI), an entry changed, or a DOI or web page looked up (online only).
    const references = S.references;
    if (path.endsWith("lookup")) return h.send_json(await references.look_up(text("given")));
    let done;
    if (path.endsWith("delete")) done = await references.delete(text("key"));  // (Manage references: the entry goes, the slides that cite it are left as they are)
    else done = path.endsWith("add") ? await references.add(text("bibtex")) : await references.update(text("key"), text("bibtex"));
    const written = !("added" in done) || done.added.length ? [references.library_file()] : [];
    return h.send_json({ ...done, history: written.length ? await versions.commit_now(written, [["lib", "references", "references.bib"]], "edit") : "" });
  };

  routes.post_new_slide = async (h, { text, where }) => {
    const slide = await S.deck.new_slide(text("slide"), text("title") || null, text("layout") || null);
    return h.send_json({ file: slide, history: await versions.commit_now([where + slide], [await versions.slide_item(slide)], "new") });
  };

  routes.post_copy_slide = async (h, { text }) => {
    const [slide, written] = await S.deck.copy_slide(text("slide"), text("to") || null);
    return h.send_json({ file: slide, history: await versions.commit_now(written, [await versions.slide_item(slide)], "new", "copy of " + (await S.deck.id_of(await S.deck.key_of(text("slide"))) || text("slide"))) });
  };

  routes.post_move_slide = async (h, { text }) => {
    // Move to folder…: the slide's folder (its id) moves to another folder ("to": "" out of every folder); talks name it by id, so none changes.
    const was = await S.deck.folder_of(text("slide"));
    const [slide, touched] = await S.deck.move_slide(text("slide"), text("to"));
    return h.send_json({ file: slide, id: await S.deck.id_of(slide), history: await versions.commit_now(touched, [await versions.slide_item(slide)], "move", `${was} → ${await S.deck.folder_of(slide)}`) });
  };

  routes.post_name_slide = async (h, { request, text }) => {
    // A slide's name (format SPEC §3): {"slide": its id or key, "name": the words, "" to clear it}. Its file
    // changes only in its <section>'s data-name; nothing moves. One commit; the answer is deck.set_name's.
    if (typeof request.name !== "string") throw new S.DeckError("name: the slide's name, or \"\" to clear it");
    const named = await S.deck.set_name(text("slide"), request.name);
    const said = named.file ? await versions.commit_now([named.file], [await versions.slide_item(named.slide)], "rename", named.title) : "";
    return h.send_json({ ...named, id: await S.deck.id_of(named.slide), history: said });
  };

  routes.post_move_topic = async (h, { text }) => {
    const touched = await S.deck.rename_topic(text("topic"), text("to"));
    return h.send_json({ topic: text("to"), history: await versions.commit_now(touched, [["lib", text("topic"), text("topic") + " → " + text("to")]], "move") });
  };

  routes.post_copy_files = async (h, { given, text }) => {
    // An element pasted from one slide into another brings the files it names: copied into
    // the target slide's folder, renamed where another file has that name there. The
    // answer maps each name to what the pasted element must say; the slide's save records them.
    const [mapping] = await S.deck.copy_files(text("from"), text("to"), given("files", "list", []).filter((f) => typeof f === "string"));
    return h.send_json({ files: mapping });
  };

  routes.post_delete_slides = async (h, { request }) => {
    // Several files, and every reference to them in every presentation, in one commit.
    const slides = strings(request.slides, "slides: a list of slide paths", false);
    const items = [];
    for (const s of slides) items.push(await versions.slide_item(s));
    const touched = await S.deck.delete_slides(slides, request.force === true);
    return h.send_json({ history: await versions.commit_now(touched, items, "delete") });
  };

  routes.post_delete_presentations = async (h, { request }) => {
    // Presentations, and the slides chosen with them (the library page's Delete dialog), in
    // one commit. `before` is the library's last commit before it, which Bring back restores from.
    const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
    const decks = strings(request.decks, "decks: a list of presentation names", false);
    let slides = strings(truthy(request.slides) ? request.slides : [], "slides: a list of slide paths");
    // (here, not Python's: a presentation's deletion never takes a slide another presentation shows. "unused": true
    // adds the slides only these presentations show; a slide named in "slides" that another one shows stays, and is
    // said in "kept". README "Where the browser version differs".)
    const going = new Set();
    for (const d of decks) going.add(await S.deck.name_of(d));
    const uses = await S.deck.references(), kept = [], chosen = [];
    const elsewhere = async (key) => (await S.deck.users_of(key, null, uses)).some((u) => !going.has(u.talk));
    if (request.unused === true) {
      for (const name of going) for (const key of await S.deck.slide_files(name)) if (!(await S.deck.is_missing(key)) && !slides.includes(key)) slides.push(key);
    }
    for (const s of slides) {
      const key = await S.deck.key_of(s);
      if (await elsewhere(key)) kept.push(key); else if (!chosen.includes(key)) chosen.push(key);
    }
    slides = chosen;
    const [known, before] = await S.deck.git(S.deck.HOME, "rev-parse", "HEAD");
    const items = [];
    for (const d of decks) items.push(await versions.pres_item(d));
    for (const s of slides) items.push(await versions.slide_item(s));
    const touched = await S.deck.delete_talks(decks, slides);
    for (const name of going) await S.folders.tidy(name);
    return h.send_json({ history: await versions.commit_now(touched, items, "delete"),
      before: known ? before.trim() : "",
      paths: touched.map(in_library), slides: slides.length, kept });
  };

  routes.post_bring_back = async (h, { request, text }) => {
    // What a deletion removed, written back from the commit before it, as one new commit.
    const written = await S.deck.bring_back(text("before"), strings(request.paths, "paths: a list of files"));
    return h.send_json({ written: written.length, history: written.length ? await versions.commit_now(written, await versions.items_of(written), "restore", "brought back") : "" });
  };
})(typeof self !== "undefined" ? self : globalThis);
// Added: deck_answer's `scripts` (the preference slides.scripts: the pages run the slides' own code where shown).
// Not carried over: the locks and `import` lines; os.utime in undo_prune (a store keeps no date it can be given);
// gzip's and difflib's own modules (the browser's CompressionStream; S.uses.SequenceMatcher).
