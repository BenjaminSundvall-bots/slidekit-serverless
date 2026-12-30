// Borrowing (Shared Libraries, ROADMAP; Benjamin, 2026-12-26): a slide or a whole presentation copied from one
// library into another with a note of where it came from and at which version, and from that note "the original
// has changed": compare, update to the original, keep mine, stop following. Not carried over from Python: the
// Python backend has nothing like this file, and its pages never ask these addresses.
//
// The note is the file origin.json in the copy's folder (format/SPEC.md §3, Where a slide came from), so it travels
// with the library through git and no edit of slide.html can lose it:
//   {"library": "acme/talks",            the GitHub repository it came from (owner/repository), or the library's
//                                        name when it has no repository
//    "slide": "quiet-otter",             the slide's id there
//    "path": "slides/robots/quiet-otter", its folder there, from the library's top
//    "commit": "<40 hex>",               the source library's commit it was taken at ("" without a history)
//    "tree": "<40 hex>",                 the git tree id of the slide's folder in that commit: its version
//    "copy": "<40 hex>",                 the git tree id of this copy's own folder as it was taken (without this
//                                        file): what tells whether the copy was changed here since
//    "at": "2026-12-26T10:00:00Z",       when
//    "updated": "…",                     when it was last brought up to the original (absent until then)
//    "declined": "<40 hex>"}             the original's version that was looked at and not taken ("Keep mine")
// A presentation copied whole says the same of itself in presentation.json, "origin": {"library", "presentation"
// (its id there), "name" (its folder there), "commit", "at"}; its slides each carry their own note.
//
// A version is a git tree id, so comparing costs one tree lookup in the source library's repository per borrowed
// slide; what was found is kept until a file changes (fs.generation). The copy's own state is read from its
// library's last commit with the slide.html of the working folder laid over it (a save is not a commit at once);
// before anything is written over a copy, its folder is hashed file by file, exactly.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const borrow = S.borrow = S.borrow || {};

  borrow.FILE = "origin.json";
  /** Something that cannot be done, said for the person. `status`: 409 where the person must choose first. */
  borrow.Refused = class Refused extends S.PyError { constructor(message, more = {}) { super(message); this.more = more; } };
  const Refused = borrow.Refused;
  const now_iso = () => new Date().toISOString().replace(/\.\d+Z$/, "Z");

  // ---------------------------------------------------------------- versions: git tree ids
  const by_bytes = (a, b) => { const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; };
  const unhex = (text) => { const out = new Uint8Array(20); for (let i = 0; i < 20; i++) out[i] = parseInt(text.substr(i * 2, 2), 16); return out; };
  /** The id git gives a tree of [{mode, name, oid}] (nothing is written). */
  borrow.tree_id = async (entries) => {
    const keyed = entries.map((e) => [py.utf8(e.name + (e.mode === "40000" ? "/" : "")), e]).sort((x, y) => by_bytes(x[0], y[0]));
    const parts = [];
    for (const [, e] of keyed) parts.push(py.utf8(`${e.mode} ${e.name}\0`), unhex(e.oid));
    return S.git.hash_object("tree", py.concat(parts));
  };
  // What is no part of a copy's content: the note itself, and the slide's picture (drawn again; git ignores it).
  const beside = (name) => name === borrow.FILE || name === S.deck.THUMB_FILE;
  /** A folder's tree id from its files as they are now, read one by one: what git would commit (what it ignores
   *  left out), without the note. null for a folder with nothing in it. */
  borrow.working_id = async (top, folder) => {
    const repo = S.git ? await S.git.repo(top) : null;
    const ignored = async (path, dir) => !!repo && (await S.git.exec(repo.top, "check-ignore", "-q", "--", py.path.relpath(path, repo.top) + (dir ? "/" : ""))).status === 0;
    const walk = async (where, first) => {
      const entries = [];
      for (const e of await fs.scandir(where)) {
        if ((first && beside(e.name)) || e.name === ".git" || await ignored(e.path, e.is_dir)) continue;
        if (e.is_dir) { const oid = await walk(e.path, false); if (oid) entries.push({ mode: "40000", name: e.name, oid }); }
        else entries.push({ mode: "100644", name: e.name, oid: await S.git.hash_object("blob", await fs.read(e.path)) });
      }
      return entries.length ? borrow.tree_id(entries) : null;
    };
    return walk(folder, true);
  };
  /** The same id read from the library's last commit, with the working folder's slide.html laid over it; null when
   *  the folder is not in the last commit (or the library keeps no history). */
  borrow.head_id = async (top, folder) => {
    const repo = S.git ? await S.git.repo(top) : null;
    if (!repo) return null;
    const tree = await S.git.resolve(repo, "HEAD:" + py.path.relpath(folder, repo.top)).catch(() => null);
    if (!tree) return null;
    let entries;
    try { entries = (await S.git.read_tree(repo, tree)).filter((e) => !beside(e.name)); } catch (e) { return null; }
    const file = py.path.join(folder, S.deck.SLIDE_FILE);
    if (!(await fs.isfile(file))) return null;
    const mine = await S.git.hash_object("blob", await fs.read(file));
    entries = entries.filter((e) => e.name !== S.deck.SLIDE_FILE).concat([{ mode: "100644", name: S.deck.SLIDE_FILE, oid: mine }]);
    return borrow.tree_id(entries);
  };
  /** A copy's content now: cheaply (the last commit) where that can be, else file by file. */
  borrow.content_id = async (top, folder, exact = false) => (exact ? null : await borrow.head_id(top, folder)) || borrow.working_id(top, folder);
  /** A source slide's version: {commit: the library's last commit ("" without a history), tree: its folder's tree
   *  id there (its files' as they are, where the last commit does not hold the folder)}. */
  borrow.version = async (top, folder) => {
    const repo = S.git ? await S.git.repo(top) : null;
    const head = repo ? (await S.git.head(repo)).oid : null;
    const tree = head ? await S.git.resolve(repo, "HEAD:" + py.path.relpath(folder, repo.top)).catch(() => null) : null;
    return { commit: head || "", tree: tree || await borrow.working_id(top, folder) || "" };
  };

  // ---------------------------------------------------------------- the note
  borrow.read = async (folder) => {
    const found = await S.places.read_json(py.path.join(folder, borrow.FILE), null, true);
    return found && typeof found.library === "string" && typeof found.slide === "string" ? found : null;
  };
  const KEYS = ["library", "slide", "path", "commit", "tree", "copy", "at", "updated", "declined"];
  /** Written with its keys in one order, and any key of another tool's kept after them. */
  borrow.write = async (folder, note) => {
    const out = {};
    for (const key of KEYS) if (note[key] !== undefined && note[key] !== null) out[key] = note[key];
    for (const key of Object.keys(note)) if (!KEYS.includes(key)) out[key] = note[key];
    const path = py.path.join(folder, borrow.FILE);
    await fs.write(path, py.json_dumps(out, { indent: 2, ensure_ascii: false }) + "\n");
    return path;
  };
  /** How a library is named in a note: its GitHub repository, else its folder's name. */
  borrow.named = async (top) => (await S.libraries.repository(top)) || py.path.basename(top);
  /** The library on this device a note names: its folder, or "" (it is not added here, or no longer). */
  borrow.source = async (note, but = null) => {
    const want = String(note.library || "").toLowerCase();
    for (const known of await S.libraries.known()) {
      if (known.builtin || !known.there || (but && py.path.normpath(known.path) === py.path.normpath(but))) continue;
      if ((known.from || known.name).toLowerCase() === want) return known.path;
    }
    return "";
  };
  /** Where the slide a note names is in its library now: its folder, or "" (deleted there). Its folder is its id
   *  (SPEC §1); only its topic may have changed. */
  borrow.there = async (top, note) => {
    const file = S.deck.SLIDE_FILE, named = py.path.join(top, String(note.path || ""));
    const is_it = async (folder) => await fs.isfile(py.path.join(folder, file)) && S.deck.id_in(await S.libraries._read(py.path.join(folder, file))) === note.slide;
    if (note.path && await is_it(named)) return named;
    for (const [key, where] of await S.deck.slide_folders(py.path.join(top, "slides"))) {
      if (key.split("/").slice(-2)[0] === note.slide && await is_it(where)) return where;
    }
    for (const [, s] of await S.libraries.slides_of(top)) if (s.id === note.slide) return s.path;
    return "";
  };

  // ---------------------------------------------------------------- copying in
  const section_classes = (text) => {
    const top = S.deck.SECTION.exec(text || ""), found = top ? /\sclass\s*=\s*(["'])([^"']*)\1/i.exec(top[2]) : null;
    return found ? found[2].split(/\s+/).filter(Boolean) : [];
  };
  /** Whether a slide holds code of its own that would run where it is shown (a script, a handler, a javascript: address). */
  borrow.holds_code = (text) => S.sanitize.clean(text, false)[0] !== S.sanitize.clean(text, true)[0];

  /** One slide's folder into the other library, as a copy with an id of its own and its note. A copy of the same
   *  slide that is there already (its note names this library and slide) is used instead: a presentation taken
   *  twice does not double its slides. → the id there. `state`: {src_root, dst_root, from, ids (a Set of the ids
   *  there), kept (Map: source id → id there), written, code: [titles], layouts: Set} */
  const take_slide = async (state, key) => {
    const { src_root, dst_root } = state;
    const folder = py.path.dirname(py.path.join(src_root, "slides", key));
    let text = await fs.read_text(py.path.join(folder, S.deck.SLIDE_FILE));
    const there = S.deck.id_in(text) || py.path.basename(folder);
    if (state.kept.has(there)) return state.kept.get(there);
    const id = S.ids.fresh(state.ids);
    state.ids.add(id);
    text = S.deck.with_id(text, id);
    // (A copy stands directly in slides/, in no folder: the folders of the library it came from are that library's.)
    const target = py.path.join(dst_root, "slides", id);
    await S.deck.copy_tree(folder, target, { ignore: [S.deck.THUMB_FILE, borrow.FILE, "__pycache__"] });
    await fs.write(py.path.join(target, S.deck.SLIDE_FILE), text);
    const version = await borrow.version(src_root, folder);
    await borrow.write(target, { library: state.from, slide: there, path: py.path.relpath(folder, src_root), commit: version.commit, tree: version.tree,
      copy: await borrow.working_id(dst_root, target), at: state.at });
    state.kept.set(there, id);
    state.written.push(target);
    if (borrow.holds_code(text)) state.code.push(S.deck.first_heading(S.deck._bare(text), "12") || id);
    for (const name of section_classes(text)) state.layouts.add(name);
    for (const ref of S.bibtex.cited(text)) state.cited.add(ref);
    return id;
  };
  /** What the slides need that is the source library's own: its layouts they name, and the references they cite. */
  const take_needs = async (state) => {
    const { src_root, dst_root } = state;
    for (const name of state.layouts) {
      const from = py.path.join(src_root, "layouts", name + ".json"), to = py.path.join(dst_root, "layouts", name + ".json");
      if (await fs.isfile(from) && !(await fs.exists(to))) { await fs.makedirs(py.path.dirname(to)); await S.deck.copy_file(from, to); state.written.push(to); state.brought.push(`the layout ${name}`); }
    }
    const bib = py.path.join(src_root, "references.bib");
    if (state.cited.size && await fs.isfile(bib)) {
      const target = py.path.join(dst_root, "references.bib");
      const [theirs] = await S.bibtex.read(bib).catch(() => [[]]);
      const have = await fs.isfile(target) ? new Set((await S.bibtex.read(target).catch(() => [[]]))[0].map((e) => e.key)) : new Set();
      let added = 0;
      for (const entry of theirs) {
        if (!state.cited.has(entry.key) || have.has(entry.key)) continue;
        try { await S.references.add(entry.source, target); added++; have.add(entry.key); } catch (e) { if (!(e instanceof S.DeckError)) throw e; }
      }
      if (added) { state.written.push(target); state.brought.push(`${added} reference${added === 1 ? "" : "s"}`); }
    }
  };

  /** Copies a slide (its key) or a presentation with its slides (its folder's name) from library `src` into library
   *  `dst`, each slide with its note, as one version there. → {name: what it is called there, library: dst's
   *  folder, said, code: the titles of copied slides that hold code, brought: what came with it}. */
  borrow.take = async (kind, name, src, dst) => {
    const libraries = S.libraries;
    const [src_root, src_builtin] = await libraries.root_of(src);
    const [dst_root, dst_builtin] = await libraries.root_of(dst);
    if (src_builtin) throw new Refused("The tool's own examples are copied without a note of where they came from: use Copy here.");
    if (py.path.normpath(src_root) === py.path.normpath(dst_root)) throw new Refused("That is the same library.");
    if (dst_builtin || await libraries.readonly(dst_root, dst_builtin)) throw new Refused(libraries.READONLY_SAID);
    const unknown = await S.deck.format_unknown(dst_root);
    if (unknown) throw new Refused(unknown);
    const src_slides = await libraries.slides_of(src_root), dst_slides = await libraries.slides_of(dst_root);
    const from = await borrow.named(src_root);
    const state = { src_root, dst_root, from, at: now_iso(), ids: new Set([...dst_slides.values()].map((s) => s.id).filter(Boolean)), kept: new Map(), written: [], code: [],
      layouts: new Set(), cited: new Set(), brought: [] };
    for (const [, s] of dst_slides) {  // (the copies of this library's slides that are there already)
      const note = await borrow.read(s.path);
      if (note && s.id && note.library.toLowerCase() === from.toLowerCase() && !state.kept.has(note.slide)) state.kept.set(note.slide, s.id);
    }
    let there, items, title;
    if (kind === "slide") {
      if (!src_slides.has(name)) throw new Refused(`${name} is not a slide of that library`);
      state.kept.delete(src_slides.get(name).id);  // (a slide asked for by itself is copied again: a second copy is wanted)
      there = await take_slide(state, name);
      title = src_slides.get(name).title;
      items = [["slide", there, title]];
    } else if (kind === "presentation") {
      const talks = await libraries.presentations_of(src_root);
      if (!talks.has(name)) throw new Refused(`${name} is not a presentation of that library`);
      const data = JSON.parse(JSON.stringify(talks.get(name).data));
      const dst_talks = await libraries.presentations_of(dst_root);
      const mapping = new Map();
      for (const it of libraries.walk(data.outline)) {
        const key = libraries._resolve(src_slides, it.slide);
        if (key && !mapping.has(it.slide)) mapping.set(it.slide, await take_slide(state, key));
      }
      data.outline = libraries._remap(data.outline, mapping);
      const was = data.id || "";
      const taken = new Set([...dst_talks.values()].map((t) => t.id));
      if (!data.id || taken.has(data.id)) data.id = S.ids.fresh(taken);
      // (A presentation whose folder is its id keeps that: the copy's folder is the copy's id.)
      const folder = await libraries._free(py.path.join(dst_root, "presentations"), name === was ? data.id : name);
      const target = py.path.join(dst_root, "presentations", folder);
      const head = S.git && await S.git.repo(src_root) ? (await S.git.head(src_root)).oid : null;
      data.origin = { library: from, presentation: was, name, commit: head || "", at: state.at };
      await libraries._write_presentation(py.path.join(target, S.deck.PRES_FILE), data);
      await libraries._copy_beside(py.path.dirname(talks.get(name).path), target);
      state.written.push(target);
      // Its theme, when it is the source library's own and not here yet, with that library's fonts.
      const theme = py.is_dict(data.theme) && typeof data.theme.name === "string" ? data.theme.name : "";
      if (theme && await fs.isdir(py.path.join(src_root, "themes", theme)) && !(await fs.exists(py.path.join(dst_root, "themes", theme)))) {
        await S.deck.copy_tree(py.path.join(src_root, "themes", theme), py.path.join(dst_root, "themes", theme));
        state.written.push(py.path.join(dst_root, "themes", theme));
        state.brought.push(`the theme ${theme}`);
        const fonts = py.path.join(src_root, "fonts");
        for (const f of await fs.isdir(fonts) ? await fs.scandir(fonts) : []) {
          const to = py.path.join(dst_root, "fonts", f.name);
          if (!f.is_dir && !(await fs.exists(to))) { await fs.makedirs(py.path.dirname(to)); await S.deck.copy_file(f.path, to); state.written.push(to); if (!state.brought.includes("its fonts")) state.brought.push("its fonts"); }
        }
      }
      there = folder;
      title = talks.get(name).title;
      items = [["pres", data.id, title]];
    } else throw new Refused(`cannot copy a ${kind} this way`);
    await take_needs(state);
    const why = await borrow.commit(dst_root, state.written, S.history.message(items, "new", `copied from ${from}`));
    forget();
    return { name: there, library: dst_root, title, code: state.code, brought: state.brought, history: why,
      said: `Copied ${kind === "slide" ? "the slide" : "the presentation"} “${title}”` + (state.brought.length ? `, with ${state.brought.join(", ")}` : "") + "." };
  };

  /** What a copy would bring, before it is made: {slides: how many, code: the titles of those that hold code}. */
  borrow.look = async (kind, name, src) => {
    const [src_root] = await S.libraries.root_of(src);
    const slides = await S.libraries.slides_of(src_root);
    let keys = [];
    if (kind === "slide") keys = slides.has(name) ? [name] : [];
    else {
      const talk = (await S.libraries.presentations_of(src_root)).get(name);
      keys = talk ? [...new Set(S.libraries.walk(talk.data.outline).map((i) => S.libraries._resolve(slides, i.slide)).filter(Boolean))] : [];
    }
    const code = [];
    for (const key of keys) if (borrow.holds_code(await S.libraries._read(py.path.join(src_root, "slides", key)))) code.push(slides.get(key).title);
    return { slides: keys.length, code };
  };

  /** One version in that library of exactly these paths. "" when done (or the library keeps no history), else why not. */
  borrow.commit = async (top, paths, message) => {
    if (!S.git || !(await S.git.repo(top))) return "";
    const relative = [...new Set(paths)].map((p) => py.path.relpath(p, top));
    await S.git.exec(top, "add", "-A", "--", ...relative);
    const done = await S.git.exec(top, "commit", "-q", "-m", message, "--", ...relative);
    return done.status === 0 || (done.stdout + done.stderr).includes("nothing") ? "" : (done.stderr.trim().split("\n").slice(-1)[0] || "git said no");
  };
  /** What is kept in memory of the open library is looked at afresh. */
  const forget = () => { S.deck._INDEX.at = 0; S.deck._LIBRARY.at = 0; S.deck._PRES.generation = -1; fs.generation += 1; };

  // ---------------------------------------------------------------- how the borrowed slides of the open library stand
  const KEPT = { generation: -1, home: "", value: null };
  /** One borrowed slide of the open library: {slide (its key), id, title, origin (the note), library (the source on
   *  this device, "" when it is not added), there (the original's folder, "" when it is gone),
   *  state: "same" | "update" | "gone" | "away", changed (the copy was changed here since), version (the
   *  original's now)}. "same" also where the original's change was looked at and not taken (declined). */
  borrow.state_of = async (key, exact = false) => {
    const top = S.deck.HOME, folder = py.path.dirname(py.path.join(S.deck.slides_dir(), key));
    const note = await borrow.read(folder);
    if (!note) return null;
    const text = await S.libraries._read(py.path.join(folder, S.deck.SLIDE_FILE));
    const out = { slide: key, id: S.deck.id_in(text) || "", title: S.deck.slide_title(text, []), origin: note, library: "", there: "", state: "away", changed: false, version: null };
    if (note.copy) out.changed = await borrow.content_id(top, folder, exact) !== note.copy;
    const source = await borrow.source(note, top);
    if (!source) return out;
    out.library = source;
    const there = await borrow.there(source, note);
    if (!there) { out.state = "gone"; return out; }
    out.there = there;
    out.version = await borrow.version(source, there);
    out.state = out.version.tree === note.tree || out.version.tree === note.declined ? "same" : "update";
    return out;
  };
  /** Every borrowed slide of the open library, and per presentation how many of its slides have an update. */
  borrow.states = async () => {
    if (KEPT.value && KEPT.generation === fs.generation && KEPT.home === S.deck.HOME) return KEPT.value;
    const generation = fs.generation, home = S.deck.HOME;
    const slides = [];
    for (const [key, where] of await S.deck.slide_folders(S.deck.slides_dir())) {
      if (!(await fs.isfile(py.path.join(where, borrow.FILE)))) continue;
      const found = await borrow.state_of(key);
      if (found) slides.push(found);
    }
    const updates = new Set(slides.filter((s) => s.state === "update").map((s) => s.id)), presentations = {}, origins = {};
    for (const [name, talk] of await S.libraries.presentations_of(home)) {
      const n = new Set(S.libraries.walk(talk.data.outline).map((i) => i.slide).filter((id) => updates.has(id))).size;
      if (n) presentations[name] = n;
      if (py.is_dict(talk.data.origin) && typeof talk.data.origin.library === "string") origins[name] = talk.data.origin;
    }
    const value = { slides: slides.map(({ there, ...rest }) => rest), presentations, origins };  // eslint-disable-line no-unused-vars
    if (generation === fs.generation) Object.assign(KEPT, { generation, home, value });
    return value;
  };

  /** What the compare dialog shows of one borrowed slide. `theme`: the theme both are drawn in. */
  borrow.compare = async (slide) => {
    const key = await S.deck.key_of(slide);
    await S.deck.slide_path(key);
    const found = await borrow.state_of(key, true);
    if (!found) throw new S.DeckError("That slide was not copied from another library (or no longer says so).");
    const { there, ...rest } = found;
    let theirs = null;
    if (there) {
      const text = await fs.read_text(py.path.join(there, S.deck.SLIDE_FILE));
      theirs = { title: S.deck.slide_title(text, []), code: borrow.holds_code(text), trusted: await S.libraries.trusted(found.library) };
    }
    const theme = await S.deck.thumbnail_theme(key, null).catch(() => "");
    return { ...rest, theirs, theme: theme || "" };
  };
  /** The deck answer (routes/slides.js, /api/deck/_slide?slide=original:<slide>) that shows a borrowed slide's original as it is
   *  now, in the copy's place: the copy's own answer with the original's text, its files read from its library
   *  (serve.js: /slides/~/<library>/…). Never with the slide's code. */
  borrow.original = async (data, slide) => {
    const found = await borrow.state_of(await S.deck.key_of(slide));
    if (!found || !found.there) throw new S.DeckError("The original of that slide is not on this device.");
    const text = S.deck.with_id(await fs.read_text(py.path.join(found.there, S.deck.SLIDE_FILE)), found.id);
    const relative = py.path.relpath(found.there, py.path.join(found.library, "slides"));
    data.slides = [{ ...data.slides[0], text, assets: `~/${py.path.basename(found.library)}/${relative}` }];
    delete data.scripts;
    return data;
  };

  const item_of = async (key) => S.history.slide_item(key);
  /** "Update to the original": the copy's content and files become the original's as it is now; its id, its folder
   *  and its place in presentations stay; the note says the new version. A copy changed here is written over only
   *  with `force`. One version. */
  borrow.update = async (slide, force = false) => {
    const key = await S.deck.key_of(slide);
    const folder = py.path.dirname(await S.deck.slide_path(key));
    const found = await borrow.state_of(key, true);
    if (!found) throw new Refused("That slide was not copied from another library (or no longer says so).");
    if (found.state === "away") throw new Refused(`The library it came from (${found.origin.library}) is not on this device: add it again to update from it.`);
    if (found.state === "gone") throw new Refused(`The original was deleted in ${found.origin.library}: there is nothing to update to.`);
    if (found.changed && !force) throw new Refused("You changed this slide since you copied it: updating replaces your changes with the original.", { mine_changed: true });
    const text = S.deck.with_id(await fs.read_text(py.path.join(found.there, S.deck.SLIDE_FILE)), found.id);
    // (put_slide: what was in the folder goes, but for its picture; then the original's files, without its own note)
    for (const entry of await fs.scandir(folder)) {
      if (entry.name === S.deck.THUMB_FILE) continue;
      if (entry.is_dir) await fs.rmtree(entry.path); else await fs.remove(entry.path);
    }
    await S.deck.copy_tree(found.there, folder, { ignore: [S.deck.THUMB_FILE, borrow.FILE, "__pycache__"], dirs_exist_ok: true });
    await fs.write(py.path.join(folder, S.deck.SLIDE_FILE), text);
    const { declined, ...note } = found.origin;  // eslint-disable-line no-unused-vars
    await borrow.write(folder, { ...note, path: py.path.relpath(found.there, found.library), commit: found.version.commit, tree: found.version.tree,
      copy: await borrow.working_id(S.deck.HOME, folder), updated: now_iso() });
    forget();
    const history = await S.history.commit_now([folder], [await item_of(key)], "edit", `updated to the original in ${found.origin.library}`);
    return { ok: true, slide: key, history, replaced: found.changed };
  };
  /** "Keep mine": the original's version as it is now is remembered as looked at and not taken; the copy stays. */
  borrow.keep = async (slide) => {
    const key = await S.deck.key_of(slide);
    const folder = py.path.dirname(await S.deck.slide_path(key));
    const found = await borrow.state_of(key);
    if (!found) throw new Refused("That slide was not copied from another library (or no longer says so).");
    if (found.state !== "update") return { ok: true, slide: key, history: "" };
    const path = await borrow.write(folder, { ...found.origin, declined: found.version.tree });
    forget();
    return { ok: true, slide: key, history: await S.history.commit_now([path], [await item_of(key)], "edit", `kept as it is; the change of the original in ${found.origin.library} was not taken`) };
  };
  /** "Stop following": the note goes; the slide is one of this library's like any other. */
  borrow.stop = async (slide) => {
    const key = await S.deck.key_of(slide);
    const folder = py.path.dirname(await S.deck.slide_path(key)), path = py.path.join(folder, borrow.FILE);
    const note = await borrow.read(folder);
    if (!(await fs.isfile(path))) return { ok: true, slide: key, history: "" };
    await fs.remove(path);
    forget();
    return { ok: true, slide: key, history: await S.history.commit_now([path], [await item_of(key)], "edit", `no longer follows its original${note ? " in " + note.library : ""}`) };
  };

  // ---------------------------------------------------------------- the added libraries, kept in step
  borrow.STATE = { thread: null, kicked: 0.0, error: "" };
  Object.defineProperty(borrow, "INTERVAL", { get: () => Number((S.env || {}).SLIDE_DECK_ADDED_INTERVAL || "300"), enumerable: true, configurable: true });
  /** One added library fetched from its repository: what GitHub has is brought here and, where the library has no
   *  version of its own that GitHub lacks, its files follow (a fast-forward; never a merge here: the open library
   *  is merged by sync.js). Whether this device may push is asked again. → {ok, error, moved} */
  borrow.refresh = async (path) => {
    const top = py.path.normpath(path), git = S.git;
    const found = await S.libraries.info(top);
    if (!Object.keys(found).length || !(await git.repo(top))) return { ok: false, error: "That library was not added from GitHub." };
    const follows = await git.upstream(top);
    if (!follows) return { ok: false, error: "That library follows no repository." };
    const fetched = await git.exec(top, "fetch", follows.remote);
    if (fetched.status) return { ok: false, error: S.sync.plain_error(fetched.stderr || fetched.stdout) };
    let readonly = found.readonly === true;
    try { const url = (await git.exec(top, "remote", "get-url", follows.remote)).stdout.trim(); readonly = !(await S.github.may_push(url, await S.github.for_library(top, url, follows.remote))); } catch (e) { if (!(e instanceof S.github.Refused)) throw e; }
    await S.libraries.set_info(top, { readonly, checked: Math.floor(py.time()) });
    const head = (await git.head(top)).oid, theirs = await git.resolve_ref(top, follows.ref);
    let moved = false;
    if (theirs && head !== theirs && py.path.normpath(S.deck.HOME) !== top && await git.is_ancestor(top, head, theirs)) {
      const merged = await git.exec(top, "merge", "--no-edit", follows.ref);
      moved = merged.status === 0;
      if (!moved) return { ok: false, error: S.sync.plain_error(merged.stderr || merged.stdout) };
    }
    if (moved) forget();
    return { ok: true, error: "", moved };
  };
  /** Every added library that is not the open one (that one syncs by sync.js), fetched: [{path, ok, error, moved}]. */
  borrow.refresh_all = async () => {
    const out = [];
    for (const known of await S.libraries.known()) {
      if (known.builtin || !known.there || known.open || !Object.keys(await S.libraries.info(known.path)).length) continue;
      let done;
      try { done = await borrow.refresh(known.path); } catch (e) { done = { ok: false, error: String(e && e.message || e) }; }
      out.push({ path: known.path, ...done });
    }
    return out;
  };
  /** The turn of the added libraries, taken quietly when the library page asks how its borrowed slides stand: at
   *  most every INTERVAL seconds, never two at once, one piece of syncing at a time (sync.alone); the asker is not
   *  kept waiting. (No thread here: sync.kick's way.) */
  borrow.kick = () => {
    const STATE = borrow.STATE, now = py.time();
    if (STATE.thread || now - STATE.kicked < borrow.INTERVAL) return STATE.thread;
    STATE.kicked = now;
    STATE.thread = S.sync.alone(() => borrow.refresh_all()).then((done) => { STATE.error = (done.find((d) => !d.ok) || {}).error || ""; }, (e) => { STATE.error = String(e && e.message || e); })
      .then(() => { STATE.thread = null; });
    return STATE.thread;
  };
})(typeof self !== "undefined" ? self : globalThis);
