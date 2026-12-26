// Themes and layouts (looks.js): the lists, one theme or layout for its editor, their CSS
// (/theme/looks/…), the editors' unsaved drafts, and the changes, each one commit in the library's themes/ or layouts/.
// app/backend/routes/looks.py, carried over. `typefaces` is S.fonts, `versions` is S.history (not there yet: where
// Python called versions.commit_now, commit_now below asks it when it is, and says "" until then).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.looks = S.routes.looks || {};
  const has = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);
  const truthy = (v) => Array.isArray(v) ? v.length > 0 : py.is_dict(v) ? Object.keys(v).length > 0 : !!v;
  /** dict.get(key, fallback) of an object or a Map (what another file's answer may be). */
  const get = (found, key, fallback = null) => found instanceof Map ? (found.has(key) ? found.get(key) : fallback) : has(found, key) ? found[key] : fallback;
  /** versions.commit_now(paths, items, action, detail): "" or why nothing was recorded. */
  const commit_now = async (paths, items, action, detail = "") => S.history && S.history.commit_now ? await S.history.commit_now(paths, items, action, detail) : "";

  // The theme and layout editors' unsaved drafts, by a token the preview's address names: shown, never written.
  const DRAFTS = routes.DRAFTS = new Map();

  /** [kind, id, title] of a theme or layout, for the history: its label where it has one. */
  routes.look_item = async (kind, name) => {
    let label;
    try { label = ((await S.looks.resolve(kind, name))[0] || {}).label || name; }
    catch (e) { label = name; }  // (a look just deleted)
    return [kind, name, label];
  };

  /** Slides of the library with a code block, for the theme editor's preview of its code colours. */
  routes.code_samples = async (limit = 2) => {
    const texts = (await S.deck.index()).texts;
    const slides = texts instanceof Map ? [...texts.keys()] : Object.keys(texts);
    return py.sorted(slides).filter((slide) => get(texts, slide, "").includes("<pre")).slice(0, limit);
  };

  /** The library page's Themes and Layouts tabs, the editor's theme picker and layout gallery. */
  routes.looks_listing = async (_asked) => {
    const looks = S.looks;
    const layouts = await looks.listing("layout");
    let talks = (await S.deck.library())[0].filter((t) => !truthy(t.archived)).map((t) => t.name);
    if (!talks.length) talks = await S.deck.names();
    // Real slides to preview a theme or layout on: a few that use each layout, drawn in a talk of the library.
    return { themes: await looks.listing("theme"), layouts, editable: (await looks.library_dir("theme")) !== null,
      fonts: await S.routes.fonts.fonts(), version: await looks.tool_version(), default_theme: looks.DEFAULT_THEME,
      talk: talks.length ? talks[0] : "", samples: { ...Object.fromEntries(layouts.map((l) => [l.name, l.used.slice(0, 3)])), code: await routes.code_samples() },
      code_styles: Object.fromEntries(Object.keys(looks.CODE_STYLES).map((k) => [k, looks.complete_code(looks.CODE_STYLES[k])])), code_roles: looks.CODE_ROLES };
  };

  /** What uses a look, as the delete warning lists it (core/delete.js): a theme's presentations with their titles,
   *  a layout's slides with their names and ids. [{"key", "title", "id"}], in `used`'s order. */
  routes.users_of = async (kind, used) => {
    if (kind === "theme") {
      const titles = {};
      for (const [name, manifest] of await S.deck.manifests()) if (used.includes(name)) titles[name] = truthy(manifest.title) ? manifest.title : name;
      return used.map((name) => ({ key: name, title: get(titles, name, name), id: name }));
    }
    const found = await S.deck.index(), uses = await S.deck.references();
    const out = [];
    for (const slide of used) out.push({ key: slide, title: await S.deck.slide_title(get(found.texts, slide, ""), get(uses, slide, undefined)), id: get(found.of, slide, "") });
    return out;
  };

  /** One theme or layout, for its editor. */
  routes.look_data = async (asked) => {
    const looks = S.looks;
    const kind = looks.check_kind(get(asked, "kind", "")), name = get(asked, "name", "");
    let [data, where, source] = await looks.resolve(kind, name);
    let own = "";
    if (kind === "theme") {
      // The editor shows a theme as it draws: what it extends filled in (saving writes only what differs).
      data = { ...await looks.effective(name), ...(truthy(data.based_on) ? { based_on: data.based_on } : {}) };
      data.scheme = looks.scheme_of(data);
      data.palette = looks.palette_of(data);
      data.code = looks.code_of(data);
      delete data.dark;
      if (!truthy(data.extends)) delete data.extends;
      try { own = await fs.read_text(py.path.join(where, "theme.css")); }
      catch (e) { if (!(e instanceof S.OSError)) throw e; own = ""; }
    }
    const used = await looks.usage(kind, truthy(data.name) ? data.name : name);
    return { data, css: own, source, used, users: await routes.users_of(kind, used),
      fonts: kind === "theme" ? (await looks.fonts_of(name)).map(([family]) => family) : [],
      builtin: (await looks.resolve(kind, name))[2] !== "library" };
  };

  // (Handler.send_looks in Python, a method of the server's handler: here a function, the handler first)
  /** /theme/looks/…: the layouts and a theme as CSS, made from their files (looks.js),
   *  the library's where it has its own; the files in a theme's folder (logos, fonts); the library's own fonts. */
  routes.send_looks = async (h, path, asked) => {
    const looks = S.looks;
    const draft = DRAFTS.get(get(asked, "draft", "")) || null;
    try {
      let m = /^\/theme\/looks\/fonts\/([^/]+)$/.exec(path);
      if (m) {  // (a font file of the library's fonts/ folder, else of the tool's, as a theme names it: fonts.js)
        const file = py.unquote(m[1]);
        const found = await S.fonts.file_path(file);
        if (!found) return h.send_error(404);
        return h.send_bytes(await fs.read(found), get(looks.FONT_TYPES, py.path.splitext(file)[1].toLowerCase(), "application/octet-stream"));
      }
      if (path === "/theme/looks/fonts.css") {  // (the fonts a presentation's slides name themselves: theme/deck.js)
        const names = get(asked, "names", "").split("|").filter((n) => n.trim());
        return h.send_bytes((await looks.slide_font_faces(names)).join("\n"), "text/css; charset=utf-8");
      }
      if (path === "/theme/looks/layouts.css") {
        return h.send_bytes(await looks.layouts_css(draft && draft.kind === "layout" ? draft : null), "text/css; charset=utf-8");
      }
      m = /^\/theme\/looks\/theme\/([a-z0-9-]+)\.css$/.exec(path);
      if (m) {
        const mine = draft && draft.kind === "theme" && draft.name === get(looks.ALIASES, m[1], m[1]) ? draft : null;
        return h.send_bytes(await looks.theme_css(m[1], false, mine), "text/css; charset=utf-8");
      }
      m = /^\/theme\/looks\/theme\/([a-z0-9-]+)\/((?:fonts\/)?[A-Za-z0-9][A-Za-z0-9._-]*)$/.exec(path);
      if (m) {
        const [, where] = await looks.resolve("theme", m[1]);
        const file = py.path.join(where, m[2]);
        if (!(await fs.isfile(file)) || m[2].endsWith(".json") || m[2].endsWith(".css")) return h.send_error(404);
        return h.send_bytes(await fs.read(file), py.guess_type(file) || "application/octet-stream");
      }
    } catch (e) {
      if (!S.is_error(e, [S.DeckError, S.OSError])) throw e;
      return h.send_error(404, e.message);
    }
    return h.send_error(404);
  };

  routes.get_looks_files = async (h, { path, asked }) => routes.send_looks(h, path, asked);

  routes.post_look_upload = async (h, { query, length }) => {
    // The theme editor's logo per background, or a font dropped into the theme's folder: the file is the body; one commit.
    const looks = S.looks;
    const asked = Object.fromEntries(Object.entries(py.parse_qs(query)).map(([k, v]) => [k, v[0]]));
    if (length > 5 * 1024 * 1024) return h.send_json({ error: "a logo or font is at most 5 MB" }, 413);
    const role = get(asked, "role", "");
    const written = await looks.save_file(looks.check_name(get(asked, "name", "")), role, get(asked, "file", ""), await h.read_body(5 * 1024 * 1024));
    return h.send_json({ file: py.path.basename(role === "light" || role === "dark" ? written[written.length - 2] : written[written.length - 1]),
      history: await commit_now(written, [["theme", get(asked, "name"), get(asked, "name")]], "edit", role === "font" ? "font" : role + " logo") });
  };

  routes.post_look_draft = async (h, { given, text }) => {
    // The theme or layout editor's unsaved state, to be shown in its preview: kept in memory only.
    const looks = S.looks;
    const kind = looks.check_kind(text("kind")), look = looks.check_name(text("name"));
    const data = given("data", "dict", {});
    const tidy = kind === "theme" ? looks.tidy_theme(data, look) : looks.tidy_layout(data, look);
    const token = py.random_hex(6);
    DRAFTS.set(token, { kind, name: look, data: tidy, css: given("css", "str", null) });
    while (DRAFTS.size > 200) DRAFTS.delete(DRAFTS.keys().next().value);
    return h.send_json({ draft: token, css: kind === "layout" ? await looks.layout_css({ ...tidy, name: look }) : "" });
  };

  // --- themes and layouts (looks.js): each change in the library's themes/ or layouts/ is one commit.
  routes.post_look = async (h, { path, request, given, text }) => {
    const looks = S.looks;
    const action = path.slice("/api/look/".length), kind = looks.check_kind(text("kind")), look = looks.check_name(text("name"));
    if (action === "save") {
      const written = await looks.save(kind, look, given("data", "dict", {}), given("css", "str", null));
      return h.send_json({ history: await commit_now(written, [await routes.look_item(kind, look)], "edit") });
    }
    if (action === "footer" && kind === "theme") {
      // The editor's "Use for the theme…": one slot of the theme's footer (editor/footer.js).
      const written = await looks.set_footer(look, text("slot"), text("text"));
      return h.send_json({ history: await commit_now(written, [await routes.look_item(kind, look)], "edit", "footer " + text("slot")) });
    }
    if (action === "reset") {
      return h.send_json({ history: await commit_now(await looks.reset(kind, look), [await routes.look_item(kind, look)], "restore", "the built-in") });
    }
    if (action === "duplicate") {
      const to = looks.check_name(text("to"));
      return h.send_json({ name: to, history: await commit_now(await looks.duplicate(kind, look, to, text("label")), [await routes.look_item(kind, to)], "new", `from ${look}`) });
    }
    if (action === "duplicate-dark" && kind === "theme") {
      // "Duplicate as dark": a theme of the library's own extending this one, with a dark palette made from its own.
      const to = looks.check_name(text("to") || `${look}-dark`);
      return h.send_json({ name: to, history: await commit_now(await looks.duplicate_dark(look, to, text("label")), [await routes.look_item("theme", to)], "new", `${look} as dark`) });
    }
    if (action === "rename") {
      // Only the name people see: the file's name, which the slides hold, stays.
      const was = (await routes.look_item(kind, look))[2];
      const written = await looks.rename(kind, look, text("label"));
      return h.send_json({ history: await commit_now(written, [await routes.look_item(kind, look)], "edit", `renamed from ${was}`) });
    }
    if (action === "delete") {
      return h.send_json({ history: await commit_now(await looks.delete(kind, look, request.force === true), [await routes.look_item(kind, look)], "delete") });
    }
    if (action === "apply" && kind === "layout") {
      // The Layout panel's "Apply to all slides using it…": first the list (dry), then the slides chosen, one commit.
      if (request.dry === true) return h.send_json({ slides: await looks.apply_layout(look, null, true) });
      const files = (truthy(request.files) && Array.isArray(request.files) ? request.files : []).filter((f) => typeof f === "string");
      const [written, texts] = await looks.apply_layout(look, files);
      const said = `applied the layout ${look} to ${written.length} slide${written.length !== 1 ? "s" : ""}`;
      return h.send_json({ texts, history: written.length ? await commit_now(written, [await routes.look_item(kind, look)], "edit", said) : "" });
    }
    return h.send_json({ error: "no such action" }, 404);
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing. Changed in kind: send_looks was a method of the server's handler (self.send_looks) and is
// a function here, the handler first; a draft's token comes from py.random_hex (Python: uuid4), twelve hex digits.
