// Folders of slides, and what the library page's filters are told of each slide (Benjamin, 2026-12-28). Not carried
// over from Python: its backend has nothing like this file.
//
// A slide's folder is its id; where that folder stands in slides/ means nothing to the tool (format SPEC §1): a
// presentation names its slides by id. So the folders are the person's own: a new slide stands directly in slides/
// (deck-write.js), and from the library page (and the editor's place line) a slide is moved into a folder and out of
// one, a folder is made, renamed and deleted. Each of these is a rename of folders that git sees as one, in one
// version with a plain title ("Moved 3 slides to Diagrams").
//
// A folder is a directory in slides/ that holds slides (at any depth below it: "courses/2026" is one folder, shown
// by that path). One that holds nothing at all is a folder too, on this device only: git keeps no empty directory,
// so "New folder…" makes no version and an empty folder is not sent to GitHub until a slide is in it. That is what a
// file manager and git do with the same folder, and it needs nothing kept beside the files.
//
// A folder's name is the person's own words: letters and digits of any language, spaces, and . - _ inside it, as
// deck.SEGMENT reads a folder of slides/ (the same rule as for a folder made by hand). It is trimmed and its runs of
// spaces made one; anything else is refused in plain words, never changed silently.
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  const folders = S.folders = {};

  const counted = (n) => `${n} slide${n === 1 ? "" : "s"}`;
  const lower = (text) => String(text).toLocaleLowerCase();

  /** A folder's name as it is written: trimmed, runs of spaces one. Refused (DeckError) with what is wrong. */
  folders.named = (name) => {
    const words = String(name == null ? "" : name).replace(/\s+/g, " ").trim();
    if (!words) throw new S.DeckError("Give the folder a name.");
    if (/[/\\:]/.test(words)) throw new S.DeckError("A folder's name cannot have / \\ or : in it.");
    if (/^[._]/.test(words)) throw new S.DeckError("A folder's name cannot start with a dot or an underscore.");
    if (Array.from(words).length > 60) throw new S.DeckError("A folder's name is at most 60 characters.");
    if (!new RegExp(`^${S.deck.SEGMENT}$`, "u").test(words)) throw new S.DeckError("A folder's name is letters, digits and spaces, with . - or _ inside it; it starts with a letter or a digit and does not end with a dot.");
    return words;
  };

  /** A folder as people read it: one that is a presentation's own (named by its id, from before 2026-12-28) by that
   *  presentation's title, as the pages show it (core.js topicNames); any other by its name. */
  folders.label = async (folder) => {
    const talk = (await S.deck.library())[0].find((t) => t.name === folder && t.id === folder);
    return talk && talk.title ? talk.title : folder;
  };

  const slides_in = async (folder) => (await S.deck.library())[1].filter((s) => s.topic === folder || s.topic.startsWith(folder + "/"));
  const top_names = async () => { try { return await fs.listdir(S.deck.slides_dir()); } catch (e) { if (!(e instanceof S.OSError)) throw e; return []; } };
  /** A folder of slides/ that is there and is no slide's own: its path, or DeckError. */
  const existing = async (folder) => {
    folder = String(folder || "").replace(/^\/+|\/+$/g, "").replace(/^slides\//, "");
    const path = py.path.join(S.deck.slides_dir(), folder);
    if (!folder || !S.deck.FOLDER.test(folder) || !(await fs.isdir(path))) throw new S.DeckError(`There is no folder called ${folder || "that"}.`);
    if (await fs.isfile(py.path.join(path, S.deck.SLIDE_FILE))) throw new S.DeckError(`${folder} is a slide, not a folder.`);
    return folder;
  };
  /** Whether a directory holds nothing at all, at any depth (empty directories aside). */
  const hollow = async (path) => {
    for (const [, , files] of await fs.walk(path)) if (files.length) return false;
    return true;
  };
  /** The empty directories of a folder removed, itself too when nothing is left in it. → whether it is gone. */
  const prune = async (path) => {
    if (!(await fs.isdir(path)) || !(await hollow(path))) return false;
    await fs.rmtree(path);
    return true;
  };

  /** After a presentation is deleted: the folder that was its own (named by it, from before 2026-12-28) goes when
   *  nothing is left in it. */
  folders.tidy = async (name) => { if (S.deck.NAME.test(String(name || ""))) await prune(py.path.join(S.deck.slides_dir(), name)); };

  /** Every folder: [{folder, count}] by name, the slides directly in each; a folder that only holds other folders is
   *  not listed by itself, an empty one at the top of slides/ is (count 0). */
  let listed = null;  // {generation, home, list}: made again when a file changed (fs.generation) or another library is open
  folders.list = async () => {
    const top = S.deck.slides_dir();
    if (listed && listed.generation === fs.generation && listed.home === top) return listed.list;
    const generation = fs.generation, counts = new Map(), own = new Set();
    for (const s of (await S.deck.library())[1]) {
      if (s.topic) counts.set(s.topic, (counts.get(s.topic) || 0) + 1);
      else own.add(s.slide.split("/")[0]);  // (a slide's own folder at the top: no folder of the person's, and not looked into)
    }
    const within = new Set([...counts.keys()].map((f) => f.split("/")[0]));
    for (const name of await top_names()) {
      if (name.startsWith(".") || name.startsWith("_") || own.has(name) || within.has(name)) continue;
      const path = py.path.join(top, name);
      if (await fs.isdir(path) && !(await fs.isfile(py.path.join(path, S.deck.SLIDE_FILE))) && await hollow(path)) counts.set(name, 0);
    }
    const list = py.sorted([...counts], ([folder]) => lower(folder)).map(([folder, count]) => ({ folder, count }));
    listed = { generation, home: top, list };
    return list;
  };

  /** A name no folder and no slide at the top of slides/ has, compared without case (a library is also a folder on
   *  a disk that does not tell "Diagrams" from "diagrams"). `but`: the folder being renamed. */
  const free = async (name, but = "") => {
    for (const there of await top_names()) {
      if (lower(there) !== lower(name) || there === but) continue;
      const is_slide = await fs.isfile(py.path.join(S.deck.slides_dir(), there, S.deck.SLIDE_FILE));
      throw new S.DeckError(is_slide ? `${name} is a slide's own folder; choose another name.` : `There is a folder called ${there} already.`);
    }
  };

  /** New folder…: an empty folder at the top of slides/. Nothing for git to keep: no version. → {folder}. */
  folders.make = async (name) => {
    name = folders.named(name);
    await free(name);
    await fs.makedirs(py.path.join(S.deck.slides_dir(), name));
    return { folder: name };
  };

  /** Rename folder…: its last name changes, where it stands does not. → {folder, said, touched}. */
  folders.rename = async (folder, to) => {
    folder = await existing(folder);
    to = folders.named(to);
    const parent = folder.includes("/") ? folder.slice(0, folder.lastIndexOf("/")) : "";
    const target = parent ? `${parent}/${to}` : to;
    if (target === folder) return { folder, said: "", touched: [] };
    if (parent) { if (lower(target) !== lower(folder) && await fs.exists(py.path.join(S.deck.slides_dir(), target))) throw new S.DeckError(`There is a folder called ${to} already.`); }
    else await free(to, folder);
    const was = await folders.label(folder);
    let touched = [];
    if (lower(target) === lower(folder)) {
      // (Only its letters' case changes: by way of a name of its own, for a disk that does not tell the two apart.)
      const between = `${target}-${py.random_hex(3)}`;
      touched = [...await S.deck.move_folder(folder, between), ...await S.deck.move_folder(between, target)];
    } else touched = await S.deck.move_folder(folder, target);
    return { folder: target, said: `Renamed the folder ${was} to ${to}`, touched };
  };

  /** Delete folder: the folder goes, its slides do not: each moves to stand directly in slides/. Files in it that
   *  are no slide's stay where they are, and the folder with them (`left`). → {moved, left, said, touched}. */
  folders.remove = async (folder) => {
    folder = await existing(folder);
    const inside = await slides_in(folder), top = S.deck.slides_dir();
    for (const s of inside) {
      const name = s.folder.slice(s.folder.lastIndexOf("/") + 1);
      if (await fs.exists(py.path.join(top, name))) throw new S.DeckError(`The slide ${s.title} cannot leave the folder: there is a ${name} at the top of slides/ already.`);
    }
    const label = await folders.label(folder);
    let touched = [];
    for (const s of inside) touched = touched.concat(await S.deck.move_folder(s.folder, s.folder.slice(s.folder.lastIndexOf("/") + 1)));
    const gone = await prune(py.path.join(top, folder));
    return { moved: inside.length, left: !gone, touched,
      said: inside.length ? `Deleted the folder ${label}: its ${counted(inside.length)} ${inside.length === 1 ? "is" : "are"} in no folder now` : "" };
  };

  /** Move to folder…: slides (ids or keys) into `to`: "" out of every folder, a folder there is (its path), or a
   *  new one's name, made on the way. One that is there already stays. → {files, folder, moved, said, touched}. */
  folders.move = async (slides, to) => {
    to = String(to == null ? "" : to).replace(/^\/+|\/+$/g, "").replace(/^slides\//, "");
    const top = S.deck.slides_dir();
    if (to && !(S.deck.FOLDER.test(to) && await fs.isdir(py.path.join(top, to)))) { to = folders.named(to); await free(to); }
    if (to && await fs.isfile(py.path.join(top, to, S.deck.SLIDE_FILE))) throw new S.DeckError(`${to} is a slide, not a folder.`);
    const keys = [];
    for (const slide of slides) {
      const key = await S.deck.key_of(slide);
      await S.deck.slide_path(key);
      if (!keys.includes(key)) keys.push(key);
    }
    const plan = [];
    for (const key of keys) {
      const was = await S.deck.folder_of(key), name = was.slice(was.lastIndexOf("/") + 1), now = to ? `${to}/${name}` : name;
      if (now !== was && await fs.exists(py.path.join(top, now))) throw new S.DeckError(`There is a ${name} in ${to || "the top of slides/"} already.`);
      plan.push([key, was, now]);
    }
    let touched = [], moved = 0, title = "";
    const files = [], left = new Set();
    for (const [key, was, now] of plan) {
      files.push(`${now}/${S.deck.SLIDE_FILE}`);
      if (now === was) continue;
      if (!title) title = ((await S.deck.library())[1].find((s) => s.slide === key) || {}).title || "";
      touched = touched.concat(await S.deck.move_folder(was, now));
      moved += 1;
      if (was.includes("/")) left.add(was.slice(0, was.lastIndexOf("/")));
    }
    const what = moved === 1 && title ? `“${S.history ? S.history.cut(title, 40) : title}”` : counted(moved);
    const said = !moved ? "" : to ? `Moved ${what} to ${await folders.label(to)}` : `Moved ${what} out of ${moved === 1 ? "its folder" : "their folders"}`;
    return { files, folder: to, moved, said, touched, emptied: [...left] };
  };

  /** Keep one…: of slides whose content is the same, `keep` stays and the others (`drop`) go: every presentation
   *  that shows one of the others shows `keep` in its place, then the others are deleted. The others must be the
   *  same as `keep` (facts' `same`), so no presentation shows anything else than it did. → {kept, dropped,
   *  switched: the presentations changed, said, touched}. */
  folders.keep_one = async (keep, drop) => {
    keep = await S.deck.key_of(keep);
    await S.deck.slide_path(keep);
    const texts = (await S.deck.index()).texts, same = (await folders.facts(keep, texts[keep])).same, gone = [];
    for (const d of drop) {
      const key = await S.deck.key_of(d);
      await S.deck.slide_path(key);
      if (key === keep || gone.includes(key)) continue;
      if ((await folders.facts(key, texts[key])).same !== same) throw new S.DeckError(`${await S.deck.folder_of(key)} is not the same as the slide to keep, so it is left as it is.`);
      gone.push(key);
    }
    if (!gone.length) throw new S.DeckError("Choose the copies to take away.");
    const title = ((await S.deck.library())[1].find((s) => s.slide === keep) || {}).title || "";
    const uses = await S.deck.references(), talks = new Set();
    for (const key of gone) for (const u of await S.deck.users_of(key, null, uses)) talks.add(u.talk);
    let touched = [];
    for (const talk of py.sorted([...talks])) {
      const manifest = await S.deck.load(talk);
      for (const entry of S.deck.walk(manifest.outline)) if (gone.includes(entry.slide)) entry.item.slide = keep;
      touched.push(await S.deck.save(talk, manifest));
    }
    fs.generation += 1;  // (the presentations are read again: none of them names the others now)
    touched = touched.concat(await S.deck.delete_slides(gone, false));
    return { kept: keep, dropped: gone.length, switched: talks.size, touched,
      said: `Kept one of ${gone.length + 1} copies of “${S.history ? S.history.cut(title, 40) : title}”` };
  };

  // ---------------------------------------------------------------- what the filters are told of a slide
  // Read off the slide's text by the format's own rules (format/rules/slide-html.json, things: a thing is a wrapper
  // <div class="el el-<type>">), once for each text: kept with the text it was read from, so listing a library again
  // after one slide changed reads only that slide's. For 500 slides the first listing reads them in about 40 ms.
  let RULES = null;
  const rules = async () => {
    if (RULES) return RULES;
    let things = {};
    try { things = py.json_loads(await fs.read_text(py.path.join(S.deck.ROOT, "format", "rules", "slide-html.json"))).things || {}; }
    catch (e) { if (!S.is_error(e, [S.OSError, S.ValueError])) throw e; }
    RULES = { prefix: things.prefix || "el-", types: Object.keys(things.types || { picture: 1, table: 1, code: 1, chart: 1, video: 1, audio: 1 }) };
    return RULES;
  };
  // What "Has" may ask for, in the order shown: the name, and the types of thing that make it true.
  folders.HAS = [["picture", ["picture"]], ["table", ["table"]], ["code", ["code"]], ["maths", []], ["chart", ["chart"]], ["media", ["video", "audio"]], ["notes", []]];
  const KEPT = new Map();  // key → {text, facts}

  /** {has: ["picture", "notes", …], layout, same} of a slide's text. `same`: what two slides with the same content
   *  share: the text without its own id, name and "copy of", its spaces made one, hashed. */
  folders.facts = async (key, text) => {
    const kept = KEPT.get(key);
    if (kept && kept.text === text) return kept.facts;
    const { prefix, types } = await rules();
    const body = text.replace(/<!--.*?-->/gs, " ").replace(/<aside\b.*?<\/aside>/gis, " ");
    // A thing of that type that holds more than a placeholder (an empty picture box is no picture).
    const thing = (type) => types.includes(type) && new RegExp(`<div\\b[^>]*\\bclass\\s*=\\s*["'][^"']*(?<![\\w-])${py.re_escape(prefix + type)}(?![\\w-])[^"']*["'][^>]*>\\s*(?!<[a-z0-9-]+\\b[^>]*\\bdata-placeholder\\b)`, "i").test(body);
    const has = [];
    for (const [name, of] of folders.HAS) {
      if (of.length ? of.some(thing) : name === "maths" ? /\\\(|\\\[/.test(body.replace(/<pre\b.*?<\/pre>/gis, " "))
        : (() => { const m = /<aside\b[^>]*\bclass\s*=\s*["'][^"']*(?<![\w-])notes(?![\w-])[^"']*["'][^>]*>(.*?)<\/aside>/is.exec(text); return !!m && !!S.deck.plain_words(S.deck._bare(m[1])); })()) has.push(name);
    }
    const top = S.deck.SECTION.exec(text);
    const bare = top ? text.slice(0, top.index) + "<section" + top[2].replace(/\s(?:id|data-name|data-copy-of)\s*=\s*(["'])[^"']*\1/gi, "") + ">" + text.slice(top.index + top[0].length) : text;
    const facts = { has, layout: await S.deck.layout_of(text) || "plain", same: (await py.sha1(bare.replace(/\s+/g, " ").trim())).slice(0, 12) };
    KEPT.set(key, { text, facts });
    return facts;
  };
  /** The facts of every slide, by key, and the labels of the layouts in use. Slides that are gone are forgotten. */
  folders.all_facts = async () => {
    const texts = (await S.deck.index()).texts || {}, out = {}, layouts = {};
    for (const key of Object.keys(texts)) {
      out[key] = await folders.facts(key, texts[key]);
      const name = out[key].layout;
      if (!(name in layouts)) layouts[name] = S.history && S.history.layout_label ? await S.history.layout_label(name) : name;
    }
    for (const key of [...KEPT.keys()]) if (!(key in texts)) KEPT.delete(key);
    return { facts: out, layouts };
  };
})(typeof self !== "undefined" ? self : globalThis);
