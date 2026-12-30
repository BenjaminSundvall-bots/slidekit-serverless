// routes/library.py carried over: the library: its presentations and slides for the library page, search, who
// shows a slide, several libraries (app/server/libraries.js), the first run's library, the examples, and the
// system's save dialog and file manager (neither is there in a browser: the answers say so, as Python's did on a
// computer without them).
(function (root) {
  "use strict";
  const S = root.SlideServer, py = S.py, fs = S.fs;
  S.routes = S.routes || {};
  const routes = S.routes.library = S.routes.library || {};

  /** (here) What the pages show of a library beside its name: {shared: {own, from, readonly, trusted, asked, tag}}. */
  routes.shared_of = async (path) => {
    const found = await S.libraries.info(path);
    const own = !Object.keys(found).length || found.mine === true;
    return { shared: { own, from: await S.libraries.repository(path).catch(() => ""), readonly: found.readonly === true, trusted: !Object.keys(found).length || found.trusted === true,
      asked: !Object.keys(found).length || found.asked === true, tag: S.libraries.tag(found) } };
  };

  /** What is kept in memory of the library is looked at afresh (Python: deck._INDEX["at"] = deck._PRES["at"] =
   *  deck._LIBRARY["at"] = 0.0). */
  const forget = () => {
    S.deck._INDEX.at = 0;
    S.deck._LIBRARY.at = 0;
    S.deck._PRES.generation = -1;
    fs.generation += 1;
  };
  /** text[:n], by characters as Python counts them. */
  const first = (text, n) => /[\ud800-\udfff]/.test(text) ? Array.from(text).slice(0, n).join("") : text.slice(0, n);

  /** The system's save dialog (tkinter, in a process of its own); {"path"}, {"cancelled": true} or {"unavailable": why}.
   *  (No dialog can be opened from here: the answer is the one Python gave without tkinter or a display, and the
   *  page asks for a name in a field instead. S.env.SLIDE_DECK_CHOOSE still answers for the dialog, for checks.) */
  routes.choose_file = async (folder, name, title) => {  // eslint-disable-line no-unused-vars
    const given = (S.env || {}).SLIDE_DECK_CHOOSE;
    if (given) return given === "unavailable" ? { unavailable: "no dialog here (check)" } : { path: given, cancelled: false };
    return { unavailable: "the browser version has no save dialog of the system's" };
  };

  /** Opens the folder that holds `path` in the system's file manager (the file chosen, where it can).
   *  (There is no file manager for the browser's own files: a file that is there is answered as where none could
   *  be opened. `path` is a path in the tree, "/lib/slides/presentations/pitch/exports/pitch.html".) */
  routes.reveal = async (path) => {
    path = py.path.normpath("/" + String(path || "").replace(/^~\/?/, ""));
    if (path === "/" || !(await fs.exists(path))) return { error: "that file is not there any more" };
    return { error: "no file manager could be opened: the library is kept in the browser" };
  };

  /** The library page's list: one line per talk, no slides. A talk's slides are asked for when it is opened.
   *  "opened": when it was last opened on this computer (seconds), for Last opened; none for one never opened here. */
  routes.presentations = async (_asked) => {
    const times = await S.opened.all_times();
    const listed = (await S.deck.library())[0].map((t) => ({ ...t, ...(Object.hasOwn(times, t.name) ? { opened: times[t.name] } : {}) }));
    return { presentations: listed, pictures: S.pictures.said(), ...(S.pictures.RENDER.possible === false && S.pictures.RENDER.page ? { pictures_by: "page" } : {}), notices: S.deck.notices(),
      // Which library is open: its folder, and whether it is one of its own or the demo that comes with the tool.
      // (Python wrote the person's home folder as "~"; a path in the tree has none.)
      library: { path: S.deck.HOME, own: await S.deck.is_library(),
        examples: S.deck.is_examples(), readonly: S.deck.examples_readonly(),
        // (here: its name, and what this device knows of a library that was added: Shared Libraries, libraries.js)
        name: py.path.basename(S.deck.HOME), ...(await routes.shared_of(S.deck.HOME)),
        // (a format this tool does not know: the page says so in its one line; "" otherwise)
        format: await S.deck.format_unknown(),
        // (why, for the badge: "older" or "unsaid", which ./slide migrate brings up, or "newer")
        formatAge: (await S.deck.format_age())[0],
        // (whether a deletion can be brought back: the library is in git)
        versioned: (await S.deck.git(S.deck.HOME, "rev-parse", "--git-dir"))[0], ...(await S.pictures.first_run()) } };
  };

  /** What the open presentation is on disk, in short: its file and every slide it shows (time and
   *  size). The editor asks every few seconds; when it changed (Claude, a git pull, a terminal),
   *  it reads the presentation again and shows what differs (editor/outline.js, sync).
   *  (A file's time is the store's, in seconds: the stamp is not the one Python gave for the same files, and
   *  need not be. It changes when a file does.) */
  routes.deck_stamp = async (asked) => {
    const name = asked.deck || "";
    const parts = [await S.deck.file_stamp(name)];
    for (const slide of await S.deck.slide_files(name)) {
      try {
        const status = await fs.stat(py.path.join(S.deck.slides_dir(), slide));
        parts.push(`${slide}:${Math.round(status.mtime * 1e6)}:${status.size}`);
      } catch (e) {
        if (!(e instanceof S.OSError)) throw e;
        parts.push(`${slide}:gone`);
      }
    }
    return { stamp: (await py.sha1(parts.join("|"))).slice(0, 16) };
  };

  /** Every slide of the library, by topic, with the talks that use it. */
  routes.library_slides = async (asked) => {
    if (asked.index === "1") {
      // The editor's Reuse slides searches this in the browser, on every keystroke: compact,
      // the words cut short, and when each slide file last changed (for "recent").
      const [top, dates] = await S.deck.change_dates();
      const where = (s) => top ? py.path.relpath(py.path.join(S.deck.slides_dir(), s), top) : s;
      const slides = [];
      const { facts, layouts } = await S.folders.all_facts();  // (here: what the filters ask of a slide, folders.js)
      for (const s of (await S.deck.library())[1]) {
        slides.push({ slide: s.slide, id: s.id, folder: s.folder, topic: s.topic, title: s.title, text: first(s.text, 600), notes: first(s.notes || "", 400),
          uses: s.uses.map((u) => ({ talk: u.talk, title: u.title, shown: u.shown })),
          changed: Object.hasOwn(dates, where(s.slide)) ? dates[where(s.slide)] : "", pic: await S.deck.own_picture(s.slide), ...(facts[s.slide] || {}) });
      }
      return { slides, folders: await S.folders.list(), layouts };
    }
    // "pic": the slide's own picture's version (deck.own_picture), so the page's address for it is kept by the browser.
    // ("name": its own, data-name, "" for none; "placeholder": what shows without one, the card's Rename… field's grey words.)
    // (here, for the Slides tab's folders and filters: "has", "layout", "same" (folders.js facts), "changed" (the day
    // the slide last changed: git's, else its file's), "changed_at" (the same change's clock time, in seconds: the
    // version's in git, else the file's own; the list shows "Today 09:24"), and beside the slides "folders" and the
    // layouts' labels.)
    const slides = [];
    const { facts, layouts } = await S.folders.all_facts();
    const [top, dates] = await S.deck.change_dates(), times = await S.deck.change_times();
    for (const s of (await S.deck.library())[1]) {
      const path = py.path.join(S.deck.slides_dir(), s.slide), rel = top ? py.path.relpath(path, top) : "", known = top ? dates[rel] : "";
      const file = await fs.getmtime(path).catch(() => py.time());
      slides.push({ slide: s.slide, id: s.id, folder: s.folder, topic: s.topic, title: s.title, name: s.name, placeholder: s.placeholder,
        manuscript: s.manuscript, uses: s.uses, pic: await S.deck.own_picture(s.slide), ...(facts[s.slide] || {}),
        changed: known || py.date(file), changed_at: Math.round((known && times[rel]) || file) });
    }
    return { slides, notices: S.deck.notices(), folders: await S.folders.list(), layouts };
  };

  routes.refs = async (asked) => {
    await S.deck.slide_path(asked.slide || "");
    return { uses: await S.deck.users_of(asked.slide || "") };
  };

  /** The editor's "Used in N" panel (editor/uses.js): every place that shows a slide, and its likely copies. */
  routes.uses_of = async (asked) => {
    await S.deck.slide_path(asked.slide || "");
    // (app/server/uses.js is carried over by itself; until it is there, the panel is told so)
    if (!S.uses || !S.uses.places) throw new S.DeckError("where a slide is used is not in the browser version yet");
    return { places: await S.uses.places(asked.slide || ""), copies: await S.uses.copies(asked.slide || "") };
  };

  routes.search = async (asked) => {
    const said = "limit" in asked ? asked.limit : "60";
    const limit = /^[0-9]+$/.test(said) ? Math.min(parseInt(said, 10), 200) : 60;
    const [found, total] = await S.deck.search(asked.q || "", limit);
    return { matches: found, total };
  };

  // Several libraries (app/server/libraries.js): the ones known, the open one, the built-in examples.
  routes.get_libraries = async (_a) => ({ libraries: await S.libraries.known() });

  // Another library, for the side panel: its presentations, slides, themes and layouts (read from its folder).
  routes.get_libraries_view = async (a) => S.libraries.summary(a.path || "");

  routes.get_talk = async (h, { asked, m }) =>
    // ?all=1: the hidden slides too (the speaker view's filmstrip shows them ghosted).
    h.send_answer(() => S.deck.describe(m[1], null, asked.all === "1"), S.routes.NOT_THERE, 404);

  routes.post_choose_file = async (h, { text }) =>
    // The Export dialog in a browser without showSaveFilePicker (Firefox): the system's own save dialog,
    // opened by the server on its computer. None there (here: never): the answer says so, and the page asks
    // for a path in a field instead.
    h.send_json(await routes.choose_file(text("folder"), text("name"), text("title")));

  routes.post_reveal = async (h, { text }) =>
    // "Show in folder": the system's file manager at the file.
    h.send_json(await routes.reveal(text("path")));

  routes.post_libraries = async (h, { path, request, text }) => {
    // Several libraries: add one to those known, open one (the server's library from now on),
    // or copy or move a slide, a presentation, a theme or a layout from one to another.
    // (A library is named by its folder under /lib, or by its name alone: libraries.folder_named.)
    const libraries = S.libraries, deck = S.deck;
    try {
      if (path === "/api/libraries/add") {
        // (here: an address on GitHub makes a library from that repository: app/server/github.js's clone, the
        // browser's `git clone`, into a folder of the repository's name; the library then syncs with it.)
        let folder = text("path");
        // (owner/repository too, when no library here has that name: the switcher's Add a library.)
        const short = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/.test(folder.trim()) && !(await libraries.is_library(libraries.folder_named(folder.trim())));
        if (/^(https?:\/\/|git@)/i.test(folder.trim()) || short) {
          const at = S.github.parse(folder);
          if (!at) throw new libraries.Refused(S.github.NOT_GITHUB);
          // (the same repository is not added twice: the library that follows it is the answer)
          for (const known of await libraries.known()) {
            if (!known.builtin && known.there && (known.from || "").toLowerCase() === `${at.owner}/${at.repo}`.toLowerCase()) {
              return h.send_json({ path: known.path, already: true, ...(await routes.shared_of(known.path)), libraries: await libraries.known() });
            }
          }
          let target = libraries.folder_named(at.repo);
          for (let n = 2; await S.fs.exists(target); n++) target = libraries.folder_named(`${at.repo}-${n}`);
          // ({"account": id}: the account the page listed the repository as; without one, the account found for it.)
          let made;
          try {
            const as = text("account") || (await S.github.acting(folder, "")).id;
            if (!(await S.github.account(as))) throw new S.github.Refused("That account is not on this device any more.");
            made = await S.sync.alone(() => S.github.clone(folder, target, as));
          }
          catch (e) { if (!(e instanceof S.github.Refused)) throw e; throw new libraries.Refused(e.message); }
          // (here: a library backed up before anything was made in it has no slides/ or presentations/ in git,
          // which keeps no empty folder: its library.json says what it is, and the two folders are made. 2026-12-30)
          if (!(await libraries.is_library(target)) && await S.fs.isfile(py.path.join(target, "library.json"))) for (const part of ["slides", "presentations"]) await S.fs.makedirs(py.path.join(target, part));
          if (!(await libraries.is_library(target))) {
            await S.fs.rmtree(target);
            throw new libraries.Refused(`${at.owner}/${at.repo} is not a library (it has no slides/ and presentations/)`);
          }
          folder = target;
          // What this device knows of it (libraries.info): where it came from, whether GitHub lets this token push
          // to it (else it is read only here), and that its slides' code does not run until the person says they
          // trust it ({"mine": true}: one's own library, got back on a new device: trusted, never asked).
          const mine = request.mine === true;
          await libraries.set_info(target, { from: `${at.owner}/${at.repo}`, readonly: !made.push, trusted: mine, asked: mine, ...(mine ? { mine: true } : {}), checked: Math.floor(py.time()) });
          await S.github.identify(target).catch(() => false);
        }
        const kept = await libraries.remember(folder);
        return h.send_json({ path: kept, ...(await routes.shared_of(kept)), libraries: await libraries.known() });
      }
      if (path === "/api/libraries/new") {
        // (here) Another library kept on this device, by its name; it is opened. The name is the folder under /lib.
        const name = text("name").trim();
        if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,62}$/u.test(name) || name.endsWith(".") || name.endsWith(" ")) throw new libraries.Refused("Give the library a name of letters, digits, spaces, - and _ (it is a folder's name).");
        const target = libraries.folder_named(name);
        if (await S.fs.exists(target)) throw new libraries.Refused(`There is a library called ${name} already: choose another name.`);
        const was = deck.HOME;
        if (await libraries.is_library(was) && !deck.is_examples()) await libraries.remember(was);
        try { await deck.library_init(target, false); }
        catch (e) { if (!(e instanceof S.DeckError)) throw e; throw new libraries.Refused(e.message); }
        forget();
        await libraries.remember(target);
        if (!deck.is_examples(was)) await S.places.set_config({ shared: { ...(await libraries.shared()), previous: was } }, deck.CONFIG);
        S.pictures.RENDER.keys.clear();
        await S.github.identify(target).catch(() => false);
        return h.send_json({ path: target, libraries: await libraries.known() });
      }
      if (path === "/api/libraries/rename") {
        // (here) The open library's name: a word of its own in its library.json, recorded in its history and so sent
        // with it. Nothing else changes: not its folder here, not its repository. An empty name takes the word away.
        const [root_, builtin] = await libraries.root_of(text("path") || deck.HOME);
        if (builtin) throw new libraries.Refused("The examples come with the tool: they keep their name.");
        if (py.path.normpath(root_) !== py.path.normpath(deck.HOME)) throw new libraries.Refused("Open that library first: a library is renamed from its own tab.");
        if (await libraries.readonly(root_, builtin)) throw new libraries.Refused("This library is read only here: its name is its owner's to change.");
        const name = String(request.name === undefined ? "" : request.name).replace(/\s+/g, " ").trim();
        if (name.length > libraries.NAME_MAX) throw new libraries.Refused(`A library's name is at most ${libraries.NAME_MAX} characters.`);
        const file = py.path.join(root_, "library.json");
        const found = await S.fs.isfile(file) ? await S.places.read_json(file, {}, true) : { formatVersion: await deck.format_version() };
        const was = typeof found.name === "string" ? found.name : "";
        let history = "";
        if (name !== was) {
          if (name) found.name = name; else delete found.name;
          await S.places.write_atomic(file, py.json_dumps(found, { indent: 2, ensure_ascii: false }) + "\n");
          if (S.sync && S.sync.as_written) await S.sync.as_written(file);
          history = await deck.record([file], `auto lib: edit\n\nLibrary ${name ? "named " + name : "name taken away"}\nlibrary.json\n\n` + S.history.TRAILER);
          if (S.sync && S.sync.wake) S.sync.wake();
        }
        forget();
        return h.send_json({ path: root_, name: await libraries.name_of(root_), history, libraries: await libraries.known() });
      }
      if (path === "/api/libraries/trust") {
        // (here) The answer to "Trust this library?", and the switcher's way to change it: its slides' code runs or not.
        const [root_, builtin] = await libraries.root_of(text("path") || deck.HOME);
        if (builtin || !Object.keys(await libraries.info(root_)).length) throw new libraries.Refused("A library made on this device is your own: there is nothing to ask.");
        await libraries.set_info(root_, { trusted: request.trusted === true, asked: true });
        forget();
        return h.send_json({ path: root_, ...(await routes.shared_of(root_)), libraries: await libraries.known() });
      }
      if (path === "/api/libraries/remove") {
        // (here) An added library taken off this device: its folder here goes; the repository on GitHub is not touched.
        // Only one that was added from GitHub (it can be added again), never the open one, never with versions GitHub lacks.
        const [root_, builtin] = await libraries.root_of(text("path"));
        const found = await libraries.info(root_);
        // (2026-12-28: one made on this device too. Without a copy on GitHub it is the only copy: refused unless forced,
        // and the page asks for its name to be typed first.)
        if (builtin) throw new libraries.Refused("The examples come with the tool: they cannot be removed.");
        void found;
        if (py.path.normpath(root_) === py.path.normpath(deck.HOME)) throw new libraries.Refused("That library is open: open another one first.");
        const follows = await S.git.upstream(root_), head = (await S.git.head(root_)).oid, theirs = follows ? await S.git.resolve_ref(root_, follows.ref) : null;
        if (request.force !== true && !theirs) return h.send_json({ error: "That library is only on this device: removing it deletes the only copy.", local: true }, 409);
        if (request.force !== true && head !== theirs && !(await S.git.is_ancestor(root_, head, theirs))) {
          return h.send_json({ error: "That library has versions here that are not on GitHub yet: they would be lost.", unsent: true }, 409);
        }
        await S.sync.alone(() => fs.rmtree(root_));
        await libraries.set_info(root_, null);
        const listed = (await deck.configured()).libraries;
        await S.places.set_config({ libraries: (Array.isArray(listed) ? listed : []).filter((p) => libraries.folder_named(p) !== root_) }, deck.CONFIG);
        forget();
        return h.send_json({ removed: root_, libraries: await libraries.known() });
      }
      if (path === "/api/libraries/fetch") {
        // (here) The added libraries fetched now ({path}: that one), waited for: the borrowed list's Check now.
        const one = text("path");
        const done = await S.sync.alone(() => one ? S.borrow.refresh(libraries.folder_named(one)).then((d) => [{ path: libraries.folder_named(one), ...d }]) : S.borrow.refresh_all());
        return h.send_json({ fetched: done, libraries: await libraries.known() });
      }
      if (path === "/api/libraries/borrow") {
        // (here) A slide or a presentation copied from one library into another with a note of where it came from
        // (app/server/borrow.js). {kind, name, from, to}: `to` names the library it goes to (the open one when not said).
        // ({"look": true}: nothing is copied; the answer says how many slides it would bring and which hold code.)
        if (request.look === true) return h.send_json(await S.borrow.look(text("kind"), text("name"), text("from") || deck.HOME));
        try { return h.send_json(await S.borrow.take(text("kind"), text("name"), text("from") || deck.HOME, text("to") || deck.HOME)); }
        catch (e) { if (!(e instanceof S.borrow.Refused)) throw e; throw new libraries.Refused(e.message); }
      }
      if (path === "/api/libraries/open") {
        const [root_, builtin] = await libraries.root_of(text("path"));
        // (here: a library that is read only for this person is opened all the same, to look in and copy from: serve.js refuses its writes.)
        if (builtin && await libraries.readonly(root_, builtin)) {
          throw new libraries.Refused("the built-in examples are read only in an installed tool: copy them into a library of your own");
        }
        if (await libraries.is_library(deck.HOME) && !deck.is_examples()) await libraries.remember(deck.HOME);  // the one left stays known, to go back to
        // (here: the one left is the one "Copy to…" offers first)
        if (py.path.normpath(deck.HOME) !== py.path.normpath(root_) && !deck.is_examples()) await S.places.set_config({ shared: { ...(await libraries.shared()), previous: deck.HOME } }, deck.CONFIG);
        deck.HOME = root_;
        forget();
        if (!builtin) await libraries.remember(root_);
        await S.places.set_config({ library: root_ }, deck.CONFIG);
        S.pictures.RENDER.keys.clear();
        // (here: the list of libraries is not in the answer: reading it asks each library's git how it stands, and the
        // page waits for this answer before it shows the library; it asks GET /api/libraries afterwards. 2026-12-29)
        return h.send_json({ path: root_ });
      }
      let target = text("to") || deck.HOME;
      target = deck.is_examples(libraries.folder_named(target)) ? libraries.BUILTIN : target;
      if (path === "/api/libraries/clashes") {
        // What a copy or move would meet there with the same id: the page then offers Replace or Keep both.
        return h.send_json(await libraries.clashes(text("kind"), text("name"), text("from"), target));
      }
      if (path === "/api/libraries/transfer") {
        const done = await libraries.transfer(text("kind"), text("name"), text("from"), target, request.move === true, request.replace === true);
        forget();
        return h.send_json(done);
      }
    } catch (e) {
      if (!(e instanceof libraries.Refused)) throw e;
      return h.send_json({ error: e.message }, 400);
    }
    return h.send_json({ error: "no such action" }, 404);
  };

  routes.post_library_init = async (h, { request, text }) => {
    // The first run's welcome: make the library one asked for, with the examples unless told not to, and open it
    // from now on (the config file). (deck.library_init says how a path is read here: a name under /lib.)
    const deck = S.deck;
    if (!Object.keys(await S.pictures.first_run()).length) return h.send_json({ error: "a library is set already" }, 400);
    const wanted = text("path").trim() || deck.DEFAULT_LIBRARY;
    const said = await deck.library_init(wanted, ("examples" in request ? request.examples : true) !== false);
    forget();
    if (S.github && S.github.identify) await S.github.identify(deck.HOME).catch(() => false);  // (here: the history in the GitHub account's name, when a token is saved)
    // The welcome's "Download a private browser for slide pictures", where it was offered: in the background.
    // (Never offered here, first_run's "chromium" being null; a page that sends it all the same is answered as
    // Python answered: nothing is downloaded. The answer to the question is kept in the config file, as
    // browsers.remember kept it.)
    if (request.chromium === true && !S.pictures.RENDER.possible) {
      await S.pictures.download_browser(h.base);
    } else if (request.chromium === false) {
      await S.places.set_config({ chromium: false });
    }
    return h.send_json({ said, path: deck.HOME, open: await fs.isdir(py.path.join(deck.presentations_dir(), deck.EXAMPLES[0])) ? deck.EXAMPLES[0] : "" });
  };

  routes.post_tutorial = async (h) => {
    // The library page's "Start with the examples": the tool's pitch and tutorial copied into this library, as one commit;
    // the page then opens the first one copied (the pitch).
    const deck = S.deck;
    const written = await deck.add_tutorial();
    if (!written.length) return h.send_json({ error: "the examples are part of this library already" }, 400);
    const found = deck.EXAMPLES.find((name) => written.some((w) => w.includes("/" + py.path.join("presentations", name) + "/")));
    const first_ = found === undefined ? deck.EXAMPLES[0] : found;
    return h.send_json({ name: first_, history: await S.history.commit_now(written, [["lib", "examples", "the examples added"]], "new") });
  };
})(typeof self !== "undefined" ? self : globalThis);
// Added here (Shared Libraries, 2026-12-26): /api/libraries/new, /trust, /remove, /fetch, /borrow; what /add records of a
// library from GitHub; shared_of and the "shared" of /api/presentations; a read-only library may be opened.
// Not carried over: CHOOSER (the tkinter dialog's program), and what choose_file and reveal ran (a dialog, open,
// explorer, xdg-open: no other program is here).
