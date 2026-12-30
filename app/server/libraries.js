// libraries.py carried over: several libraries (0.1, RELAY's brief for Benjamin, 2026-12-01): the libraries one
// knows, the tool's own examples as a read-only built-in library, and moving or copying slides, presentations
// (with their slides), themes and layouts from one library to another.
//
// Everything here works on explicit folders, never on deck.HOME, so a second library is read and
// written without disturbing the one that is open. Each library keeps its own history: a copy is
// one commit in the library it went to; a move is that commit plus one in the library it left
// ("a delete there and an add here").
//
// Ids: a slide keeps its id when the library it goes to has no slide with that id; when it has one
// with the very same slide.html, that slide is used (a presentation copied twice does not double its
// slides); otherwise the copy gets a fresh id. A presentation likewise. A folder, theme or layout
// whose name is taken gets -2, -3, ….
//
// Where a library is: in Python a folder anywhere on the computer, named by its path. Here a library is a folder
// under /lib of the one tree (fs.js): a request names it by that path ("/lib/talks") or by its name alone
// ("talks", which Python read as a folder beside where the server was started). folder_named() below is the one
// place that reading is done.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const libraries = S.libraries = S.libraries || {};

  libraries.BUILTIN = "builtin";  // how the tool's own examples are named in requests (deck.ROOT, read only)
  libraries.TRAILER = "Slide-Deck: auto";

  /** Something that cannot be done, said for the person. */
  libraries.Refused = class Refused extends S.PyError {};
  const Refused = libraries.Refused;

  /** Python's KeyError where a dict had no such key (removable). */
  const item = (table, key) => { if (!table.has(key)) throw new S.KeyError(key); return table.get(key); };
  /** dict.get(key, {}).get("id") */
  const id_at = (table, key) => table.has(key) ? table.get(key).id : undefined;
  /** {s["id"]: k for k, s in slides.items() if s["id"]} */
  const by_ids = (slides) => new Map([...slides].filter(([, s]) => s.id).map(([k, s]) => [s.id, k]));
  /** data.get(key) of what a presentation file holds: Python's AttributeError when it is not an object. */
  const get = (data, key) => { if (!py.is_dict(data)) throw new S.PyError(`a presentation file holds ${Array.isArray(data) ? "a list" : "no object"}, which has no '${key}'`); return Object.hasOwn(data, key) ? data[key] : undefined; };

  /** os.path.abspath(os.path.expanduser(path)): the folder a request's path names. An absolute path is itself;
   *  a name or a relative path is under /lib (Python: under the folder the server was started in). "~" meant the
   *  person's home folder, which is not in the tree: "~/slides" is read as the library "slides". */
  libraries.folder_named = (path) => {
    path = String(path === null || path === undefined ? "" : path).replace(/\\/g, "/").replace(/^~\/?/, "");
    return py.path.normpath(path.startsWith("/") ? path : py.path.join("/lib", path));
  };
  const folder_named = libraries.folder_named;

  // ------------------------------------------------------------------ which libraries

  libraries.builtin_root = () => S.deck.ROOT;

  // (the built-in examples can be changed where the tool is a clone one may write to: never here)
  libraries.builtin_writable = () => S.deck.tool_is_clone();

  /** (here: also a library added from a GitHub repository this device's token may not push to: info() below.
   *  That is read from the config file, so this is async here and its callers await it.) */
  libraries.readonly = async (root_, builtin) => (!!builtin && !libraries.builtin_writable()) || (!builtin && (await libraries.info(root_)).readonly === true);

  // ---- (here only: Shared Libraries, ROADMAP; Benjamin, 2026-12-26) what this device knows of a library that was
  // not made on it. Kept in the config file, never in the library: "shared": {"previous": "/lib/slides", "info":
  // {"/lib/talks": {"from": "acme/talks", "trusted": false, "readonly": true, "checked": 1798300000}}}.
  // A library without an entry was made on this device: it is one's own, trusted, and may be written.
  //   from:     the GitHub repository it was added from (owner/repository)
  //   trusted:  whether its slides' own code may run (asked once when it is added; false until answered)
  //   asked:    whether that question was answered
  //   readonly: GitHub said this device's token may not push to it (asked when it is added and when it is fetched)
  //   mine:     added as one's own library (the welcome's "I already have a library on GitHub"): trusted, no question
  // "previous": the library that was open before the one open now, which "Copy to…" offers first.
  libraries.READONLY_SAID = "This library is read only for you: you can copy from it into your own";
  const shared = async () => { const found = (await S.deck.configured()).shared; return py.is_dict(found) ? found : {}; };
  libraries.shared = shared;
  const infos = async () => { const found = (await shared()).info; return py.is_dict(found) ? found : {}; };
  /** What is known of a library that was added, {} for one made here (or the tool's own). */
  libraries.info = async (path) => {
    const found = (await infos())[py.path.normpath(String(path || S.deck.HOME))];
    return py.is_dict(found) ? found : {};
  };
  /** Sets keys of a library's entry (null: the whole entry goes). */
  libraries.set_info = async (path, changes) => {
    path = py.path.normpath(String(path));
    const all = { ...(await infos()) };
    if (changes === null) delete all[path]; else all[path] = { ...(py.is_dict(all[path]) ? all[path] : {}), ...changes };
    await S.places.set_config({ shared: { ...(await shared()), info: all } }, S.deck.CONFIG);
  };
  /** Whether the open library (or `path`) is read only for this person. */
  libraries.readonly_for_you = async (path = null) => (await libraries.info(path || S.deck.HOME)).readonly === true;
  /** Whether a library's slides may run their own code: one made here, or one the person said they trust. */
  libraries.trusted = async (path = null) => {
    const found = await libraries.info(path || S.deck.HOME);
    return !Object.keys(found).length || found.trusted === true;
  };
  /** The GitHub repository a library syncs with ("owner/repository"), "" for none: what it was added from, else its
   *  remote "origin". */
  libraries.repository = async (path) => {
    const told = (await libraries.info(path)).from;
    if (typeof told === "string" && told) return told;
    if (!S.git || !(await S.git.repo(path))) return "";
    const got = await S.git.exec(path, "remote", "get-url", "origin");
    const at = got.status === 0 ? S.github.parse(got.stdout.trim()) : null;
    return at ? `${at.owner}/${at.repo}` : "";
  };
  /** The quiet word beside a library's name: "" for one's own, else "read only", "not trusted" or "shared". */
  libraries.tag = (found) => !Object.keys(found).length ? "" : found.readonly === true ? (found.trusted === true ? "read only" : "read only, not trusted")
    : found.trusted !== true ? "not trusted" : found.mine === true ? "" : "shared";

  /** A library's name as people read it: the one it says itself (library.json "name": it goes where the library goes,
   *  so it is the same on every device and for everyone who shares it), else its folder's, which for one added from
   *  GitHub is the repository's. (2026-12-30) */
  libraries.NAME_MAX = 80;
  libraries.name_of = async (p) => {
    const folder = py.path.basename(String(p).replace(/\/+$/, "")) || String(p);
    const found = await S.places.read_json(py.path.join(p, "library.json"), {}, true).catch(() => ({}));
    const said = found && typeof found.name === "string" ? found.name.replace(/\s+/g, " ").trim().slice(0, libraries.NAME_MAX) : "";
    return said || folder;
  };

  /** The libraries one knows: the open one, those named in the config file's "libraries", and
   *  the built-in examples last. Each {"path", "name", "open", "builtin", "there"}. */
  libraries.known = async () => {
    const listed = (await S.deck.configured()).libraries || [];
    const paths = [];
    for (let path of [S.deck.HOME, ...(Array.isArray(listed) ? listed : []).filter((p) => typeof p === "string")]) {
      path = folder_named(path);
      if (!S.deck.is_examples(path) && !paths.includes(path)) paths.push(path);
    }
    const out = [];
    // (here: what the switcher shows too: whether it is one's own, where it came from, its tag, whether it was the
    // one open before. One's own come first.)
    const previous = (await shared()).previous;
    // (here: `account`, `as`: the account a backed-up library syncs through, by id and login, "" when none is
    // recorded; `gone`: it names one that is no longer on this device. 2026-12-30)
    const accounts = S.github && S.github.accounts ? await S.github.accounts() : [];
    for (const p of paths) {
      const found = await libraries.info(p);
      // (here: `ahead`, how many versions the library has that its copy on GitHub lacks, as its own git knows it without
      // asking GitHub (0 with none, or without a copy to compare with): each library's tab says how it is backed up, 2026-12-29.)
      const from = await libraries.repository(p).catch(() => "");
      let ahead = 0;
      if (from && S.git) {
        // (The two ends compared first: when they are the same version nothing waits, and the history is not walked.)
        const ends = await S.git.exec(p, "rev-parse", "HEAD", "@{u}").catch(() => null);
        const same = ends && ends.status === 0 && (() => { const o = ends.stdout.trim().split(/\s+/); return o.length === 2 && o[0] === o[1]; })();
        const count = same ? null : await S.git.exec(p, "rev-list", "--count", "@{u}..HEAD").catch(() => null);
        if (count && count.status === 0 && /^\d+$/.test(count.stdout.trim())) ahead = parseInt(count.stdout.trim(), 10);
      }
      const through = from && S.git && await S.git.repo(p) ? await S.github.recorded(p) : "", account = accounts.find((x) => x.id === through) || null;
      out.push({ path: p, name: await libraries.name_of(p), folder: py.path.basename(p.replace(/\/+$/, "")) || p, open: py.path.normpath(p) === py.path.normpath(S.deck.HOME),
        builtin: false, there: await libraries.is_library(p),
        own: !Object.keys(found).length || found.mine === true, previous: p === previous, from, ahead,
        account: account ? account.id : "", as: account ? String(account.login || "") : "", gone: !!through && !account,
        readonly: found.readonly === true, trusted: !Object.keys(found).length || found.trusted === true, asked: !Object.keys(found).length || found.asked === true,
        tag: libraries.tag(found) });
    }
    out.sort((a, b) => b.own - a.own);
    out.push({ path: libraries.BUILTIN, name: "Examples (built in)", open: S.deck.is_examples(), builtin: true, there: true, readonly: !libraries.builtin_writable() });
    return out;
  };

  libraries.is_library = async (path) => await fs.isdir(py.path.join(path, "slides")) && await fs.isdir(py.path.join(path, "presentations"));

  /** Adds a library to the config file's list of known ones. */
  libraries.remember = async (path) => {
    path = folder_named(path);
    if (!(await libraries.is_library(path))) throw new Refused(`${path} is not a library (it has no slides/ and presentations/)`);
    const said = (await S.deck.configured()).libraries;
    const listed = (Array.isArray(said) ? said : []).filter((p) => typeof p === "string");
    if (!listed.includes(path)) listed.push(path);
    await S.places.set_config({ libraries: listed }, S.deck.CONFIG);
    return path;
  };

  /** A library named in a request: "builtin", or a folder that is a library. → [its folder, it is the built-in one] */
  libraries.root_of = async (name) => {
    if (name === libraries.BUILTIN) return [libraries.builtin_root(), true];
    const path = folder_named(name || "");
    if (!name || !(await libraries.is_library(path))) throw new Refused(`${name || "(nothing)"} is not a library`);
    return [path, S.deck.is_examples(path)];
  };

  // ------------------------------------------------------------------ what a library holds

  const _read = async (path) => {
    try {
      return await fs.read_text(path);
    } catch (e) {
      if (!S.is_error(e, [S.OSError, S.UnicodeError])) throw e;
      return "";
    }
  };
  libraries._read = _read;

  /** Map {key: {"id", "title", "path"}} for every slide folder of a library (the built-in one: only
   *  the examples' topics). */
  libraries.slides_of = async (root_, builtin = false) => {
    const out = new Map();
    for (const [key, where] of await S.deck.slide_folders(py.path.join(root_, "slides"), builtin ? S.deck.EXAMPLES : null)) {
      const text = await _read(py.path.join(where, S.deck.SLIDE_FILE));
      // (its first h1 or h2 as the slide shows it: not one in a comment, nor a placeholder's words)
      const title = S.deck.first_heading(S.deck._bare(text), "12");
      out.set(key, { id: S.deck.id_in(text) || "", title: title || py.path.basename(where), path: where });
    }
    return out;
  };

  /** Map {name: {"id", "title", "path", "data"}} (a presentation's folder name: its name). */
  libraries.presentations_of = async (root_, builtin = false) => {
    const out = new Map();
    for (const name of await S.deck.presentation_folders(root_)) {
      if (builtin && !S.deck.EXAMPLES.includes(name)) continue;
      const path = py.path.join(root_, "presentations", name, S.deck.PRES_FILE);
      let data;
      try {
        data = py.json_loads(await _read(path));
      } catch (e) {
        if (!(e instanceof S.ValueError)) throw e;
        continue;
      }
      const id = get(data, "id");
      out.set(name, { id: id === undefined ? "" : id, title: get(data, "title") || name, path, data });
    }
    return out;
  };

  /** [themes, layouts]: the library's own, by name (none for the built-in library: the tool's are everyone's). */
  libraries.looks_of = async (root_, builtin = false) => {
    if (builtin) return [[], []];
    const themes_dir = py.path.join(root_, "themes"), layouts_dir = py.path.join(root_, "layouts");
    const themes = [];
    for (const n of await fs.isdir(themes_dir) ? await fs.listdir(themes_dir) : []) if (await fs.isfile(py.path.join(themes_dir, n, "theme.json"))) themes.push(n);
    const layouts = (await fs.isdir(layouts_dir) ? await fs.listdir(layouts_dir) : []).filter((n) => n.endsWith(".json")).map((n) => n.slice(0, -5));
    return [py.sorted(themes), py.sorted(layouts)];
  };

  /** Every slide item of an outline, sections gone into (a generator in Python: a list here). */
  libraries.walk = (outline) => {
    const out = [];
    for (const it of Array.isArray(outline) ? outline : []) {
      if (typeof it === "string") out.push({ slide: it });
      else if (py.is_dict(it) && typeof it.slide === "string") out.push(it);
      else if (py.is_dict(it)) out.push(...libraries.walk(it.items));
    }
    return out;
  };
  const walk = libraries.walk;

  /** What the library page's side panel shows of a library. */
  libraries.summary = async (name) => {
    const [root_, builtin] = await libraries.root_of(name);
    const slides = await libraries.slides_of(root_, builtin);
    const by_id = by_ids(slides);
    const talks = await libraries.presentations_of(root_, builtin);
    const [themes, layouts] = await libraries.looks_of(root_, builtin);
    return { path: builtin ? name : root_, builtin, readonly: await libraries.readonly(root_, builtin),
      presentations: [...talks].map(([n, t]) => ({ name: n, id: t.id, title: t.title,
        slides: walk(get(t.data, "outline")).filter((i) => by_id.get(i.slide) || slides.has(i.slide)).length })),
      slides: py.sorted([...slides], ([k]) => k).map(([k, s]) => ({ key: k, id: s.id, title: s.title, topic: k.split("/").slice(0, -2).join("/") })),
      themes, layouts };
  };

  // ------------------------------------------------------------------ copying

  /** `relative` under `base`, or with -2, -3, … when that is taken. */
  const _free = (base, relative) => S.deck.numbered(relative, (n) => `${relative}-${n}`, (c) => fs.exists(py.path.join(base, c)));
  libraries._free = _free;

  /** One slide's folder written over another, or as a new one: what was there is gone, but for its picture. */
  libraries.put_slide = async (folder, target) => {
    for (const entry of await fs.isdir(target) ? await fs.scandir(target) : []) {
      if (entry.name !== S.deck.THUMB_FILE) {
        if (entry.is_dir) await fs.rmtree(entry.path); else await fs.remove(entry.path);
      }
    }
    await S.deck.copy_tree(folder, target, { ignore: [S.deck.THUMB_FILE, "__pycache__"], dirs_exist_ok: true });
  };

  /** Copies one slide folder into the other library; returns the id it has there. With
   *  `replace`, a slide there with the same id is written over in place (its folder kept). */
  const _copy_slide = async (src_root, key, dst_root, dst_slides, written, replace = false) => {
    const folder = py.path.dirname(py.path.join(src_root, "slides", key));
    let text = await _read(py.path.join(folder, S.deck.SLIDE_FILE));
    let slide_id = S.deck.id_in(text) || "";
    const there = by_ids(dst_slides);
    if (slide_id && there.has(slide_id) && await _read(py.path.join(dst_root, "slides", there.get(slide_id))) === text) {
      return slide_id;  // the very same slide is there already
    }
    if (replace && slide_id && there.has(slide_id)) {
      const target = py.path.dirname(py.path.join(dst_root, "slides", there.get(slide_id)));
      await libraries.put_slide(folder, target);
      written.push(target);
      return slide_id;
    }
    if (!slide_id || there.has(slide_id)) {
      slide_id = S.ids.fresh(new Set(there.keys()));
      text = S.deck.with_id(text, slide_id);
    }
    // (A slide's folder is its id, format SPEC §1: a copy with a fresh id is in the folder of it.)
    const wanted = py.path.dirname(py.path.dirname(key)) + "/" + slide_id;
    const relative = await _free(py.path.join(dst_root, "slides"), wanted);
    const target = py.path.join(dst_root, "slides", relative);
    await S.deck.copy_tree(folder, target, { ignore: [S.deck.THUMB_FILE, "__pycache__"] });
    await fs.write(py.path.join(target, S.deck.SLIDE_FILE), text);
    dst_slides.set(relative + "/" + S.deck.SLIDE_FILE, { id: slide_id, title: "", path: target });
    written.push(target);
    return slide_id;
  };
  libraries._copy_slide = _copy_slide;

  /** A slide named in an outline (by id, its key or its folder) -> its key in that library, or null. */
  const _resolve = (src_slides, reference) => {
    const by_id = by_ids(src_slides);
    if (by_id.has(reference)) return by_id.get(reference);
    for (const key of [reference, reference + "/" + S.deck.SLIDE_FILE]) if (src_slides.has(key)) return key;
    return null;
  };
  libraries._resolve = _resolve;

  const _remap = (outline, mapping) => {
    const out = [];
    for (let it of Array.isArray(outline) ? outline : []) {
      if (typeof it === "string") it = { slide: it };
      if (py.is_dict(it) && typeof it.slide === "string") out.push({ ...it, slide: mapping.has(it.slide) ? mapping.get(it.slide) : it.slide });
      else if (py.is_dict(it)) out.push({ ...it, items: _remap(it.items, mapping) });
    }
    return out;
  };
  libraries._remap = _remap;

  // What a presentation's folder holds that is not the presentation: made again (exports, pictures, caches).
  libraries.NOT_CARRIED = ["exports", ".cache", "thumbnail.png", "__pycache__"];  // ("thumbnail.png": deck.THUMB_FILE)

  /** The files of a presentation's folder besides presentation.json (its brief, its references.bib, …)
   *  into its copy, never what is made again (NOT_CARRIED) nor a folder that is a link (deck.linked:
   *  nothing is carried or deleted through one). */
  const _copy_beside = async (folder, target) => {
    const top = py.path.normpath(folder);
    const left_out = async (where, names) => {
      const out = [];
      for (const n of names) {
        if (libraries.NOT_CARRIED.includes(n) || (where === top && n === S.deck.PRES_FILE) ||
          (await fs.isdir(py.path.join(where, n)) && S.deck.linked(py.path.join(where, n)))) out.push(n);
      }
      return out;
    };
    await S.deck.copy_tree(folder, target, { ignore: left_out, dirs_exist_ok: true });
  };
  libraries._copy_beside = _copy_beside;

  /** As deck-core.js writes it: one outline item per line. */
  const _write_presentation = async (path, data) => {
    await fs.write(path, S.deck.dumps(data));
  };
  libraries._write_presentation = _write_presentation;

  /** What a copy would meet in `dst` that has the same id (or, for a theme or layout, the same
   *  name) but is not the same: {"presentation": its folder there or "", "slides": [keys there], "look": name or ""}.
   *  Empty lists and strings when nothing clashes: then Replace and Keep both come to the same. */
  libraries.clashes = async (kind, name, src, dst) => {
    const [src_root, src_builtin] = await libraries.root_of(src);
    const [dst_root] = await libraries.root_of(dst);
    const out = { presentation: "", slides: [], look: "" };
    if (kind === "theme" || kind === "layout") {
      const [themes, layouts] = await libraries.looks_of(dst_root);
      out.look = (kind === "theme" ? themes : layouts).includes(name) ? name : "";
      return out;
    }
    const src_slides = await libraries.slides_of(src_root, src_builtin), dst_slides = await libraries.slides_of(dst_root);
    const there = by_ids(dst_slides);
    let keys;
    if (kind === "slide") {
      keys = src_slides.has(name) ? [name] : [];
    } else {
      const talk = (await libraries.presentations_of(src_root, src_builtin)).get(name);
      if (!talk) return out;
      const same = [...await libraries.presentations_of(dst_root)].filter(([, t]) => talk.id && t.id === talk.id).map(([n]) => n);
      out.presentation = same.length ? same[0] : "";
      keys = walk(get(talk.data, "outline")).map((i) => _resolve(src_slides, i.slide)).filter(Boolean);
    }
    for (const key of new Set(keys)) {
      const slide_id = src_slides.get(key).id;
      if (there.has(slide_id) && await _read(py.path.join(dst_root, "slides", there.get(slide_id))) !== await _read(py.path.join(src_root, "slides", key))) {
        out.slides.push(there.get(slide_id));
      }
    }
    return out;
  };

  /** Copies a slide (its key), a presentation with its slides (its folder name), a theme or a
   *  layout from library `src` into library `dst`. Returns [what it is called there, the files and
   *  folders written there]. With `replace` what has the same id there (a theme or layout: the same
   *  name) is written over in place, and a replaced presentation's slides it no longer shows, that
   *  nothing else there shows, are removed; otherwise both are kept, the copy with fresh ids. */
  libraries.copy = async (kind, name, src, dst, replace = false) => {
    const [src_root, src_builtin] = await libraries.root_of(src);
    const [dst_root, dst_builtin] = await libraries.root_of(dst);
    if (await libraries.readonly(dst_root, dst_builtin || S.deck.is_examples(dst_root))) {
      throw new Refused(dst_builtin || S.deck.is_examples(dst_root) ? "the built-in examples cannot be changed in an installed tool; copy into a library of your own" : libraries.READONLY_SAID);
    }
    const unknown = await S.deck.format_unknown(dst_root);
    if (unknown) throw new Refused(unknown);  // (a library of a format this tool does not know takes nothing in: SPEC §1)
    if (py.path.normpath(src_root) === py.path.normpath(dst_root)) throw new Refused("that is the same library");
    const written = [];
    const dst_slides = await libraries.slides_of(dst_root);
    if (kind === "slide") {
      const src_slides = await libraries.slides_of(src_root, src_builtin);
      if (!src_slides.has(name)) throw new Refused(`${name} is not a slide of that library`);
      const new_id = await _copy_slide(src_root, name, dst_root, dst_slides, written, replace);
      const there = [...dst_slides].find(([, s]) => s.id === new_id)[0];
      return [there, written];
    }
    if (kind === "presentation") {
      const talks = await libraries.presentations_of(src_root, src_builtin);
      if (!talks.has(name)) throw new Refused(`${name} is not a presentation of that library`);
      const src_slides = await libraries.slides_of(src_root, src_builtin);
      const data = JSON.parse(JSON.stringify(talks.get(name).data));
      const dst_talks = await libraries.presentations_of(dst_root);
      const replaced = replace ? ([...dst_talks].find(([, t]) => data.id && t.id === data.id) || [""])[0] : "";
      const before = replaced ? walk(get(dst_talks.get(replaced).data, "outline")).map((i) => _resolve(dst_slides, i.slide)) : [];
      const mapping = new Map();
      for (const it of walk(data.outline)) {
        const key = _resolve(src_slides, it.slide);
        if (key && !mapping.has(it.slide)) mapping.set(it.slide, await _copy_slide(src_root, key, dst_root, dst_slides, written, replace));
      }
      data.outline = _remap(data.outline, mapping);
      const taken = new Set([...dst_talks].filter(([n]) => n !== replaced).map(([, t]) => t.id));
      if (!data.id || taken.has(data.id)) data.id = S.ids.fresh(taken);
      const folder = replaced || await _free(py.path.join(dst_root, "presentations"), name);
      const target = py.path.join(dst_root, "presentations", folder);
      if (replaced) {
        // The slides the replaced presentation showed and this one does not, that nothing else there shows: gone.
        const now = new Set(mapping.values());
        for (const key of new Set(before.filter(Boolean))) {
          if (!now.has(id_at(dst_slides, key)) && !(await _users(dst_root, key, dst_slides, replaced)).length) {
            await fs.rmtree(py.path.dirname(py.path.join(dst_root, "slides", key)));
            written.push(py.path.dirname(py.path.join(dst_root, "slides", key)));
          }
        }
      }
      await _write_presentation(py.path.join(target, S.deck.PRES_FILE), data);
      await _copy_beside(py.path.dirname(talks.get(name).path), target);
      written.push(target);
      return [folder, written];
    }
    if (kind === "theme" || kind === "layout") {
      const [themes, layouts] = await libraries.looks_of(src_root, src_builtin);
      if (!(kind === "theme" ? themes : layouts).includes(name)) throw new Refused(`${name} is not a ${kind} of that library`);
      let there;
      if (kind === "theme") {
        there = replace ? name : await _free(py.path.join(dst_root, "themes"), name);
        if (replace) await fs.rmtree(py.path.join(dst_root, "themes", there));
        await S.deck.copy_tree(py.path.join(src_root, "themes", name), py.path.join(dst_root, "themes", there));
        written.push(py.path.join(dst_root, "themes", there));
      } else {
        there = replace ? name : await S.deck.numbered(name, (n) => `${name}-${n}`, (c) => fs.exists(py.path.join(dst_root, "layouts", c + ".json")));
        await fs.makedirs(py.path.join(dst_root, "layouts"));
        await S.deck.copy_file(py.path.join(src_root, "layouts", name + ".json"), py.path.join(dst_root, "layouts", there + ".json"));
        written.push(py.path.join(dst_root, "layouts", there + ".json"));
      }
      return [there, written];
    }
    throw new Refused(`cannot copy a ${kind}`);
  };

  // ------------------------------------------------------------------ moving

  /** The presentations of a library that show a slide (its key). */
  const _users = async (root_, key, slides, but = null) => {
    const slide_id = id_at(slides, key);
    return [...await libraries.presentations_of(root_)].filter(([n, t]) => n !== but &&
      walk(get(t.data, "outline")).some((i) => _resolve(slides, i.slide) === key || i.slide === slide_id)).map(([n]) => n);
  };
  libraries._users = _users;

  /** What a move would take out of the library it leaves: [paths]. Refused when that would leave
   *  a presentation there without its slide. */
  libraries.removable = async (kind, name, src) => {
    const [root_, builtin] = await libraries.root_of(src);
    if (await libraries.readonly(root_, builtin || S.deck.is_examples(root_))) {
      throw new Refused(builtin || S.deck.is_examples(root_) ? "the built-in examples cannot be moved out of an installed tool, only copied" : libraries.READONLY_SAID);
    }
    const unknown = await S.deck.format_unknown(root_);
    if (unknown) throw new Refused(unknown);  // (nor gives anything up: a move out of it is refused, a copy is not)
    const slides = await libraries.slides_of(root_, builtin);
    if (kind === "slide") {
      const users = await _users(root_, name, slides);
      if (users.length) throw new Refused(`${name} is shown by ${users.join(", ")} in that library; copy it, or take it out of them first`);
      return [item(slides, name).path];
    }
    if (kind === "presentation") {
      const talk = item(await libraries.presentations_of(root_), name);
      const gone = [py.path.dirname(talk.path)];
      for (const it of walk(get(talk.data, "outline"))) {
        const key = _resolve(slides, it.slide);
        if (key && !(await _users(root_, key, slides, name)).length && !gone.includes(slides.get(key).path)) gone.push(slides.get(key).path);
      }
      return gone;
    }
    if (kind === "theme") return [py.path.join(root_, "themes", name)];
    if (kind === "layout") return [py.path.join(root_, "layouts", name + ".json")];
    throw new Refused(`cannot move a ${kind}`);
  };

  /** One commit in that library of exactly these paths (added, changed or gone). "" when done or
   *  when the library keeps no history (it is no git repository), else why not.
   *  (Python ran git itself here and read both of its outputs; S.git.exec gives them.) */
  libraries.commit = async (root_, paths, subject, body) => {
    if ((await S.git.exec(root_, "rev-parse", "--git-dir")).status) return "";
    const relative = paths.map((p) => py.path.relpath(p, root_));
    await S.git.exec(root_, "add", "-A", "--", ...relative);
    const done = await S.git.exec(root_, "commit", "-q", "-m", `${subject}\n\n${body}\n\n${libraries.TRAILER}`, "--", ...relative);
    const lines = done.stderr.trim().split(/\r\n|\r|\n/).filter((line, i, all) => line || i < all.length - 1);
    return done.status === 0 || (done.stdout + done.stderr).includes("nothing") ? "" : (done.stderr.trim() ? lines : ["git said no"]).slice(-1)[0];
  };

  /** Copies (or moves) a thing from one library to another, with a commit in each library that
   *  changed. Returns {"name": what it is called there, "said": a sentence}. */
  libraries.transfer = async (kind, name, src, dst, move = false, replace = false) => {
    const gone = move ? await libraries.removable(kind, name, src) : [];
    const [there, written] = await libraries.copy(kind, name, src, dst, replace);
    const [dst_root] = await libraries.root_of(dst);
    const [src_root, src_builtin] = await libraries.root_of(src);
    const where_from = src_builtin ? "the built-in examples" : src_root;
    await libraries.commit(dst_root, written, `auto lib: ${move ? "move" : "copy"} in`, `${kind} ${name} from ${where_from}` + (there !== name ? ` (here ${there})` : "") + (replace ? ", replacing the one here" : ""));
    if (move) {
      for (const path of gone) {
        if (await fs.isdir(path)) await fs.rmtree(path);
        else if (await fs.exists(path)) await fs.remove(path);
      }
      await libraries.commit(src_root, gone, "auto lib: move out", `${kind} ${name} to ${dst_root}`);
    }
    return { name: there, said: `${move ? "Moved" : "Copied"} ${kind} ${name}` + (there !== name ? ` (it is ${there} there)` : "") + "." };
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. commit() ran git itself in Python (subprocess); here it asks deck.git, which says no.
// A path with "~" or a relative one is read by folder_named (above), not by the computer's home and working folder.
