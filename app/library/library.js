(() => {
  // library.js: the library page, which ./run opens. "Presentations" lists the talks as a grid of
  // cards or a list of lines (slide 1's picture on each, by Last opened); one of them unfolded at a
  // time (⋯ → Show its slides), showing its slides as small pictures.
  // "Slides" is the slide library itself: every slide, used or not, in the folders the person made, with the
  // talks that show it, and from there a slide is opened by itself in the editor, shown in a
  // talk, copied, renamed or deleted. The search box searches every slide on either tab.
  // The lists come from the server (/api/presentations, /api/talk/<name>, /api/library,
  // /api/search); the other pages are reached by their addresses (core.js: urls).
  const core = window.SlideCore, { get, post, h, button, urls, local, ask } = core;
  // The mark at the top left, live: a slide at rest, turning into the winking face under the pointer (core.js icons.hover).
  // Beside it the tool's name; the two are one link to this library's presentations (its name is the link's).
  const logoImg = document.querySelector("img.logo"), brandEl = document.getElementById("brand");
  if (logoImg) {
    const mark = core.icons.live(36);
    mark.classList.add("logo");
    logoImg.replaceWith(mark);
    core.icons.hover(brandEl, mark);
  }
  const talksEl = document.getElementById("talks");
  const foundEl = document.getElementById("found");
  const searchEl = document.getElementById("search");
  const toastEl = document.getElementById("toast");
  // What the list shows (the ☰ menu on a phone, the options button beside List and Grid elsewhere): pictures of slides,
  // and the Archived section open. Both are preferences; `checked` as when they were boxes of a View menu.
  const thumbsEl = { checked: true }, archivedEl = { checked: false };
  const icon = (name, size = 20) => { const el = h("span", { className: "ic", ariaHidden: "true" }); el.innerHTML = window.SlideIcons.svg(name, size); return el; };
  for (const el of document.querySelectorAll(".ic[data-icon]")) { el.innerHTML = window.SlideIcons.svg(el.dataset.icon, 20); el.setAttribute("aria-hidden", "true"); }
  const slidesEl = document.getElementById("slides");
  const looksEl = document.getElementById("looks");
  const resultsEl = document.getElementById("results"), activeEl = document.getElementById("active"), treeEl = document.getElementById("tree");
  // The one search (2026-12-29): while the field holds words, the results over everything in the library stand in
  // place of the section's list (results, below); "Show all N in Slides" narrows that one section by the same words
  // instead (`scoped`), which the line under the tools then says with a chip.
  let scoped = false;
  const query = () => searchEl.value.trim();
  const wordsOf = () => query().toLowerCase().split(/\s+/).filter(Boolean);
  const everywhere = () => !!query() && !scoped;
  // The Themes and Layouts tabs are looks.js, fetched when one of them is first opened: galleries
  // that open the editor's Theme and Layout modes (0.2 polish, all editing in the editor).
  let looksReady = null;
  // (core/looks-forms.js only for its names of new looks: the forms themselves are the editor's; core/picker.js the
  // editor's Themes and Layout panels' tiles, the one picker.)
  const looksScript = () => looksReady || (looksReady = (async () => {
    core.load("/core/picker.css");
    core.load("/library/looks.css");
    await core.load("/core/looks-forms.js");
    await core.load("/core/picker.js");
    await core.load("/library/looks.js");
  })());
  let library = null;  // what /api/library said: every slide of the library
  let talks = [];
  let pictures = true; // false when the server says it cannot draw pictures of slides
  let open = null;     // the name of the talk whose slides are shown
  const details = {};  // name -> what /api/talk said about it
  let sort = { by: "opened", up: false };
  let toastTimer, asked = 0;

  const remembered = (key, fallback) => local.get("library:" + key, fallback);
  const remember = (key, value) => local.set("library:" + key, value);

  // `ms`: how long it shows (longer for one with a button, such as Bring back after a deletion).
  function toast(parts, bad = false, ms = 9000) {
    toastEl.replaceChildren(...parts.filter((p) => p !== null && p !== undefined));
    toastEl.classList.toggle("bad", bad);
    toastEl.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.hidden = true; }, ms);
  }

  // Presenting started here ends here (viewer/present.js, end): the address then says how long it ran and where it stopped.
  // Said once, with Resume, as the editor and Read say it (core.js, presented); the address forgets it.
  const presenting = (ref, at, more) => urls.presenter(ref, at, false, "&from=library" + (more || ""));
  const said = new URLSearchParams(location.search); // (read now: showing a tab writes the address anew)
  function sayEnded() {
    const ref = said.get("presented");
    if (!ref) return;
    history.replaceState(null, "", location.pathname + location.hash);
    const seconds = Number(said.get("ended")) || 0, at = Number(said.get("at")) || 0;
    toast(core.presented(Number(said.get("n")) || at + 1, seconds, () => {
      toastEl.hidden = true;
      // (The audience's window opens in the click's own instant, unless presenting without one was chosen.)
      if (core.pref("presenter.audience_window", true) !== false) window.open(urls.audience(ref, at), "slide-deck-audience", "popup,width=1280,height=760");
      location.href = presenting(ref, at, `&clock=${seconds}` + (said.get("shown") ? "&slide=" + encodeURIComponent(said.get("shown")) : ""));
    }), false, 8000);
    document.addEventListener("keydown", (event) => { if (event.key === "Escape") core.shutPresented(); });
  }

  // ---------------------------------------------------------------- selection
  // The tabs, their search, New, selection and bar are tab.js's (one component for all four); here what the bar
  // offers for selected presentations and slides.
  const tabs = window.SlideTab, folders = window.SlideFolders, filters = folders.filters;
  const talksOf = (keys) => keys.map((k) => talks.find((t) => t.name === k)).filter(Boolean);
  const slidesOf = (keys) => keys.map((k) => (library || []).find((s) => s.slide === k)).filter(Boolean);
  const EXPORT_HINT = "A copy to hand out or share: one HTML file, a PDF, a PowerPoint file or a Beamer file; opens with your last settings, Enter exports";
  function talkActions(keys) {
    const chosen = talksOf(keys), back = chosen.every((t) => t.archived);
    return [
      ...(chosen.length === 1 ? [["Open", "Open it in the editor (Enter, or click it again)", () => tabs.open("talks"), true],
        ["Present", "Start the slide show: the Presenter view for you, the slides in a second window for the audience", () => { location.href = presenting(chosen[0].id || chosen[0].name); }],
        // (The copies to send in one place, as the ⋯ menu has them together: the bar stays one line.)
        // (One way to export, the Export dialog, whose formats include PowerPoint and Beamer: Benjamin, 2026-12-09.)
        ["Export…", EXPORT_HINT, () => exportTalk(chosen[0])]] : []),
      [back ? "Unarchive" : "Archive", back ? "Put them back in the list" : "Move them to Archived, at the bottom of the list: kept, out of the way, their slides still found by the search", () => archive(chosen, !back)],
      ["Delete…", "Delete them, and choose which of their slides go too; Archive is offered there as well (Delete)", () => deleteTalks(chosen)],
    ];
  }
  // One slide: Open first; then what acts on all the selected at once: their folder, the presentations that show
  // them, a copy in another library, Delete.
  function slideActions(keys) {
    const chosen = slidesOf(keys), one = chosen.length === 1, can = !readOnly();
    const copy = HOSTED && can ? window.SlideShared.copySlides(chosen) : null;
    return [...(one ? [["Open", "Open this slide by itself in the editor (Enter, or click it again)", () => tabs.open("slides"), true]] : []),
      ...(can && HOSTED ? [["Move to folder…", "Into a folder of your own, or out of one. Presentations keep showing them", () => moveSlides(chosen)]] : []),
      ...(can ? [["Add to presentation…", "A presentation shows these same slides too, at its end: a change shows everywhere they are used", () => useSlides(chosen)]] : []),
      ...(can && HOSTED ? [["New presentation from these", "A new presentation that shows these slides (the same slides, not copies), opened in the editor", () => newTalkFrom(chosen)]] : []),
      ...(copy ? [[copy.label, copy.hint, copy.run]] : []),
      ...(one && can ? [["Rename…", "Give it a name of its own, or go back to showing its heading", () => slideAction("rename", chosen[0])]] : []),
      ...(can ? [["Delete…", "Take them out of the library (Delete)", () => slideAction("delete", chosen)]] : [])];
  }
  // The open library is one this person may not change (the tool's examples, or one added that their key cannot write to).
  const readOnly = () => !!(libraryWhere.readonly || (libraryWhere.shared && libraryWhere.shared.readonly));
  // Move to folder… (core/folders.js: the one picker), then the list read again; the folder they went to is not opened.
  async function moveSlides(chosen, to) {
    try {
      const answer = to === undefined ? await folders.move(chosen) : await folders.moveTo(chosen, to);
      if (!answer) return;
      tabs.picked("slides").clear();
      toast([answer.said + (answer.moved ? "." : "")]);
      await load();
    } catch (error) { toast(["Not moved: " + error.message], true); }
  }
  // New presentation from these: "Untitled presentation" showing the selected slides after its title slide, the same
  // slides and no copies; the editor opens with its name being typed.
  async function newTalkFrom(chosen) {
    try {
      const answer = await post("/api/new", { fresh: true, slides: chosen.map((s) => s.id || s.slide) });
      location.href = urls.editor(answer.name) + "&rename";
    } catch (error) { toast(["Could not make the presentation: " + error.message], true); }
  }
  // A change the server makes (`run`), then the lists read again; where it fails, `fail` and the server's words.
  async function change(fail, run) {
    try { await run(); await load(); } catch (error) { toast([fail + error.message], true); }
  }
  const titleOf = (name) => (talks.find((t) => t.name === name) || {}).title || name;
  async function useSlides(chosen) {
    const target = await chooseTalk("", [], chosen.length);
    if (target) await change("Could not add them: ", async () => {
      const answer = await post("/api/add-reference", { deck: target, slides: chosen.map((s) => s.slide) });
      toast([h("strong", {}, titleOf(target)), answer.added.length ? ` now shows ${answer.added.length} of them too, at its end.` : " shows them already."]);
    });
  }

  // Showing a slide in another presentation too: that talk's outline names the same slide
  // file, so a change to the slide shows in both. The same as ./slide add <talk> <slide>.
  const useSlide = (slide, target) => change("Could not add it: ", async () => {
    const answer = await post("/api/add-reference", { deck: target, slides: [slide.file || slide.slide] });
    toast([h("strong", {}, titleOf(target)), answer.added.length ? ` now shows “${slide.title}” too, at its end.` : " shows that slide already."]);
  });

  // A new presentation from this one: with the same outline, so both show the same slide
  // files (the default of ./slide new --from), or with copies of the slides (./slide new --from … --copy).
  async function duplicate(talk, link) {
    // An in-page question with the title in one's own words (library audit item 7); the file name is made from it.
    const got = await ask({ title: link ? "Duplicate with the same slides" : "Duplicate with copies of the slides", action: "Duplicate",
      text: link ? "The new presentation shows the same slides: a change to a slide shows in both. Its order, sections and settings are its own."
        : "The new presentation gets copies of the slides: a change in one does not show in the other.",
      fields: [{ name: "title", label: "Title", value: `${talk.title} (${link ? "2" : "copy"})` }], check: (v) => (v.title ? "" : "Give it a title.") });
    if (!got) return;
    const name = freeName(fileName(got.title));
    await change("Could not create it: ", async () => {
      await post("/api/new", { name, from: talk.name, copy: !link, title: got.title });
      toast(["Made ", h("strong", {}, got.title), link ? `, which shows the same slides as ${talk.title}.` : ", with copies of the slides."]);
    });
  }

  // A new presentation with a title slide, opened in the editor to be put together.
  // New presentation (newcomer audit, 2026-12-02): a dialog as PowerPoint's File > New has it, not
  // a prompt for a file name. A title in one's own words; the file name made from it (editable,
  // and left alone once edited). Enter creates.
  const fileName = (title) => core.slug(title, "presentation");
  const freeName = (base) => core.freeName(base, talks.map((t) => t.name));
  // New presentation (Benjamin, 2026-12-02): the title only; the editor then opens with its Themes
  // panel, as Google Slides does. The default theme until one is chosen there.
  // In the browser version there is no question first (Benjamin, 2026-12-26): the presentation is made as
  // "Untitled presentation" in a folder that is its id, two words as a slide's, and the editor opens with its name
  // being edited (workspace.js, ?rename). The name is what people see; the folder never changes.
  async function newTalk() {
    if (HOSTED) {
      // The press shows at once: the editor's first opening in a browser can take a moment.
      const pressed = [...document.querySelectorAll("button.start, #new, #fab")];
      if (pressed.some((b) => b.disabled)) return;
      const starts = pressed.filter((b) => b.classList.contains("start")), said = starts.map((b) => b.textContent);
      pressed.forEach((b) => { b.disabled = true; });
      starts.forEach((b) => { b.textContent = "Opening…"; });
      try {
        const answer = await post("/api/new", { fresh: true });
        location.href = urls.editor(answer.name) + "&rename";
      } catch (error) {
        pressed.forEach((b) => { b.disabled = false; });
        starts.forEach((b, i) => { b.textContent = said[i]; });
        toast(["Could not make the presentation: " + error.message], true);
      }
      return;
    }
    return newTalkAsked();
  }
  function newTalkAsked() {
    const title = h("input", { type: "text", name: "title", placeholder: "Why robots fall over", autocomplete: "off", required: true });
    const name = h("input", { type: "text", name: "name", autocomplete: "off", spellcheck: false,
      title: "The presentation's folder and address: letters, digits, - and _" });
    let named = false;
    title.addEventListener("input", () => { if (!named) name.value = title.value.trim() ? freeName(fileName(title.value)) : ""; });
    name.addEventListener("input", () => { named = name.value.trim() !== ""; });
    // (One from another program: Import presentation…, beside New, importNow below.)
    newDialog("other-ask new-talk", [h("h2", {}, "New presentation"),
      h("label", { className: "new-talk-field" }, h("span", {}, "Title"), title),
      h("details", { className: "new-talk-more" }, h("summary", {}, "File name"),
        h("label", { className: "new-talk-field" }, h("span", { className: "hint" }, "The folder under presentations/, and the address. Made from the title."), name))], title, (say) => {
      const words = title.value.trim(), file = (name.value.trim() || freeName(fileName(words)));
      if (!words) return title.focus();
      if (!/^[A-Za-z0-9_-]+$/.test(file)) return say("The file name takes letters, digits, - and _ only.", name);
      return async () => { await post("/api/new", { name: file, title: words }); location.href = urls.editor(file) + "&themes"; };
    });
  }
  // Import presentation… (Benjamin, 2026-12-09: on this page, beside New, where presentations are made; no longer in
  // the editor's File menu or the New presentation dialog): a PowerPoint or Beamer file as a new presentation, the
  // question of core/convert.js (Choose files…, Choose a folder…, the usual theme instead of the file's own look,
  // the fonts, the report, Open it); the lists read again after.
  const importNow = () => core.importChosen((text, bad) => toast([text], bad), load);
  // The New presentation and New slide dialogs: `parts`, then the line that says what is wrong, Cancel and Create.
  // `check(say)` says what is wrong (say(words, field to focus)), or returns what makes the thing; its failure is said too.
  function newDialog(className, parts, first, check) {
    const dialog = h("dialog", { className });
    const form = h("form", { method: "dialog" });
    const said = h("p", { className: "new-talk-error", hidden: true });
    const say = (words, field) => { said.textContent = words; said.hidden = false; field?.focus(); };
    const create = h("button", { type: "submit", className: "button primary" }, "Create");
    const close = () => { dialog.close(); dialog.remove(); };
    dialog.addEventListener("cancel", close);
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const make = check(say);
      if (!make) return;
      create.disabled = true;
      try { await make(); } catch (error) { create.disabled = false; say("Could not create it: " + error.message); }
    });
    form.append(...parts.filter(Boolean), said, h("div", { className: "other-ask-buttons" }, button("Cancel", "", close, "button"), create));
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    first.focus();
  }

  // A new slide on its own (core 3, 2026-12-02): no presentation needed. A title, a layout and, if wanted, the folder
  // it goes in (one there is, or a new one; none: it stands directly in the library's slides folder, "Not in a
  // folder"); it opens by itself in the editor, whose side bar adds it to presentations.
  async function newSlide(folderWanted) {
    let layouts = [];
    try { layouts = (await get("/api/looks")).layouts || []; } catch { /* the layout list is left out: plain */ }
    const there = (libraryMore.folders || []).map((f) => f.folder), known = folders.names(talks, there);
    const title = h("input", { type: "text", name: "title", placeholder: "How a gripper holds an egg", autocomplete: "off", required: true });
    const list = h("datalist", { id: "new-slide-folders" }, ...there.map((f) => h("option", { value: known.label(f) })));
    const folder = h("input", { type: "text", name: "folder", autocomplete: "off", spellcheck: false, value: folderWanted ? known.label(folderWanted) : "", placeholder: folders.NONE,
      title: "A folder of your own for it: one there is, or a new name. Empty: in no folder" });
    folder.setAttribute("list", "new-slide-folders");
    const layout = h("select", { name: "layout" }, ...layouts.map((l) => h("option", { value: l.name }, l.label || l.name)));
    layout.value = layouts.some((l) => l.name === "plain") ? "plain" : (layouts[0] || {}).name || "";
    newDialog("other-ask new-talk new-slide", [h("h2", {}, "New slide"),
      h("p", { className: "hint" }, "A slide on its own in the library. It opens in the editor; add it to presentations from there or with “Add to presentation…”."),
      h("label", { className: "new-talk-field" }, h("span", {}, "Title"), title),
      h("label", { className: "new-talk-field" }, h("span", {}, "Folder"), folder, list, h("span", { className: "hint" }, "Leave it empty for no folder; you can move the slide later.")),
      layouts.length ? h("label", { className: "new-talk-field" }, h("span", {}, "Layout"), layout) : null], title, (say) => {
      const words = title.value.trim(), where = known.folder(folder.value.replace(/\s+/g, " ").trim());
      if (!words) return title.focus();
      if (!HOSTED && !where) return say("Name a folder for the slide.", folder);  // (the Python server keeps every slide in a folder)
      if (/[\\:]/.test(where) || /(^|\/)[._]/.test(where)) return say("A folder's name cannot have \\ or : in it, or start with a dot.", folder);
      return async () => {
        const answer = await post("/api/new-slide", { slide: where ? `${where}/slide` : "", title: words, ...(layout.value ? { layout: layout.value } : {}) });
        location.href = urls.editor("", answer.file);
      };
    });
  }

  // "Start a new presentation" (library audit item 1, 2026-12-03): a strip of cards above the list, as
  // PowerPoint's home screen and Google Slides' template strip have it. Blank (Generic light) first, then
  // one card per theme; a click makes "Untitled presentation" in that theme and opens it in the editor,
  // where its title is typed. The strip folds away and stays folded (this browser).
  let themeCards = null; // the themes as /api/looks lists them, read once
  let libraryWhere = {};
  // (Not shown since 2026-12-29, Benjamin: "+ New" starts a presentation, and its theme is chosen in the editor. The
  // code is kept for a later "New from a theme".)
  async function startStrip(again = false) {
    const was = document.querySelector(".start-strip");
    const wanted = false && tabs.now() === "talks" && talks.length && !libraryWhere.readonly && !searchEl.value.trim();
    if (was && wanted && !again) return; // (kept as it is: render() runs at every letter typed)
    was?.remove();
    if (!wanted) return;
    const folded = core.pref("library.start_strip", true) === false;
    const toggle = h("button", { type: "button", className: "start-fold", ariaExpanded: String(!folded),
      title: folded ? "Show the ways to start a new presentation" : "Hide this row; it stays hidden until you show it again" }, folded ? "Show" : "Hide");
    toggle.addEventListener("click", () => { core.choose("library.start_strip", folded); startStrip(true).then(() => document.querySelector(".start-fold")?.focus()); });
    const strip = h("section", { className: "start-strip" + (folded ? " folded" : ""), ariaLabel: "Start a new presentation" },
      h("div", { className: "start-head" }, h("h2", {}, "Start a new presentation"), toggle));
    talksEl.before(strip);
    if (folded) return;
    if (!themeCards) {
      try { themeCards = (await get("/api/looks")).themes || []; } catch { themeCards = []; }
    }
    if (!strip.isConnected) return;
    const blank = themeCards.find((t) => t.name === "generic");
    const card = (theme, picture, label, hint) => {
      const b = h("button", { type: "button", className: "start-card", title: hint }, picture, h("span", { className: "start-label" }, label));
      b.dataset.theme = theme || "";
      b.addEventListener("click", () => startFrom(theme, strip, b));
      return b;
    };
    const plus = h("span", { className: "start-blank" }, h("span", {}, "+"));
    plus.setAttribute("aria-hidden", "true");
    strip.append(h("div", { className: "start-cards" },
      card(blank ? "generic" : "", plus, "Blank presentation", "A new presentation with a title slide, in the plain light theme; you type its title in the editor"),
      ...themeCards.filter((t) => t.name !== "generic").map((t) => card(t.name, core.themeSwatch(t), t.label,
        `A new presentation in the theme ${t.label}; you can change the theme later`))));
  }
  async function startFrom(theme, strip, chosen) {
    for (const b of strip.querySelectorAll(".start-card")) b.disabled = true;
    chosen.classList.add("busy");
    const file = freeName("untitled-presentation");
    try {
      await post("/api/new", { name: file, title: "Untitled presentation", ...(theme ? { theme } : {}) });
      location.href = urls.editor(file);
    } catch (error) {
      for (const b of strip.querySelectorAll(".start-card")) b.disabled = false;
      chosen.classList.remove("busy");
      toast(["Could not make it: " + error.message], true);
    }
  }

  // Archive or unarchive one or several presentations, as one commit.
  async function archive(list, on) {
    const named = list.length === 1 ? [h("strong", {}, list[0].title), " is"] : [`${list.length} presentations are`];
    await change("Could not change it: ", async () => {
      await post("/api/archive", { decks: list.map((t) => t.name), archived: on });
      toast([...named, on ? " archived: kept under Archived at the bottom of the list." : " back in the list."]);
    });
  }

  // Delete presentations (Benjamin, 2026-12-03; again 2026-12-28): one or several, from the bar, the ⋯ menu or the
  // Delete key, asked by the one delete warning (core/delete.js). The presentation goes; its slides stay in the
  // library, as slides are the library's and not a presentation's. One box, not ticked, offers "Also delete its N
  // slides that nothing else uses"; a slide another presentation shows is never deleted with a presentation (the
  // server keeps it whatever is asked). Archive sits beside Delete as the gentler choice. All of it is one version;
  // the message after it has Bring back.
  async function deleteTalks(list) {
    if (!list.length) return;
    if (libraryWhere.readonly) { toast(["These are the tool's examples, read only: make a library of your own to change them."]); return; }
    const going = new Set(list.map((t) => t.name)), one = list.length === 1;
    const read = await Promise.all(list.map((t) => get(`/api/talk/${encodeURIComponent(t.name)}?all=1`).catch(() => ({ slides: [] }))));
    const own = new Set(), also = new Set();
    for (const info of read) {
      for (const s of info.slides || []) {
        if (!s.file || s.generated || s.missing) continue;
        (((s.shared || {}).users || []).some((u) => !going.has(u.talk)) ? also : own).add(s.file);
      }
    }
    const n = own.size, all = n + also.size, versioned = libraryWhere.versioned !== false;
    const its = one ? "its" : "their", allArchived = list.every((t) => t.archived);
    const sure = await core.deleteWarning({ title: one ? `Delete “${list[0].title}”?` : `Delete ${list.length} presentations?`,
      things: list.map((t) => ({ name: t.title, id: t.id || t.name, picture: t.slides && drawn() ? urls.thumb(t.name, 1) : "" })),
      goes: `${one ? "The presentation goes" : "The presentations go"} from the library: ${one ? "its" : "their"} order, sections and settings.`, users: [],
      none: !all ? "It has no slides in the library." : `${all === 1 ? `${its[0].toUpperCase() + its.slice(1)} slide stays` : `${its[0].toUpperCase() + its.slice(1)} ${all} slides stay`} in the library, on the Slides tab`
        + (also.size ? `; ${also.size === all ? (all === 1 ? "another presentation shows it" : "other presentations show them") : `other presentations show ${also.size} of them`}.` : "."),
      option: n ? { label: `Also delete ${its} ${n === 1 ? "1 slide" : `${n} slides`} that nothing else uses`,
        hint: also.size ? "Slides that another presentation shows are never deleted with a presentation." : "" } : null,
      instead: allArchived ? null : { key: "archive", label: "Archive instead", tip: "Kept as it is, out of the way under Archived at the bottom of the list; Unarchive brings it back" },
      keeps: versioned ? "Nothing is lost for good: the deletion is one step in the version history, and the message after it has Bring back."
        : "This library keeps no version history (git is not set up), so a deletion cannot be undone." });
    if (!sure) return;
    if (sure.key === "archive") return archive(list, true);
    try {
      const answer = await post("/api/delete-presentations", { decks: list.map((t) => t.name), unused: sure.option });
      for (const t of list) tabs.picked("talks").delete(t.name);
      const slides = answer.slides === undefined ? (sure.option ? n : 0) : answer.slides;
      const back = answer.before && answer.paths.length ? button("Bring back", "", () => {
        back.disabled = true;
        change("Could not bring it back: ", async () => {
          await post("/api/bring-back", { before: answer.before, paths: answer.paths });
          toast([one ? `“${list[0].title}” is back.` : `The ${list.length} presentations are back.`, slides ? " So are their slides." : ""]);
        });
      }, "button small") : null;
      toast([one ? `Deleted “${list[0].title}”` : `Deleted ${list.length} presentations`, slides ? ` and ${slides} slide${slides === 1 ? "" : "s"}. ` : `. ${all ? (all === 1 ? "Its slide is" : "The slides are") + " still in the library. " : ""}`, back], false, 20000);
      await load();
    } catch (error) { toast(["Could not delete: " + error.message], true); }
  }

  // One slide: its picture (or its words), its title, and "Use in…". `talk` is the name of the
  // talk it is shown as part of; `where` adds a line saying so, for search results.
  function slideCard(talk, slide, where) {
    // A talk opens in its editor, at this slide.
    const href = urls.editor(talk, slide.file);
    // No controls under every slide (library audit item 7): a ⋯ that shows on hover, and the same menu on a right-click.
    const more = tabs.more({ className: "card-more", title: "More: open it, use it in another presentation", label: `More for slide ${slide.n}`, entries: () => [
      { label: "Open at this slide", hint: "The presentation's editor, at this slide", run: () => { location.href = href; } },
      { label: "Use in another presentation…", hint: "Another presentation shows this same slide too: a change shows in both",
        run: async () => {
          const shownIn = [talk, ...(((slide.shared || {}).users) || []).map((u) => u.talk)];
          const target = await chooseTalk(slide.title, shownIn);
          if (target) useSlide(slide, target);
        } },
    ] });
    const hint = `Open the presentation at slide ${slide.n}`;
    // A slide that is one file in several presentations says so, and where, on hovering; so does one this talk shows at several places.
    const users = (slide.shared && slide.shared.users) || [];
    const elsewhere = new Set(users.map((u) => u.talk)).size;
    const badge = elsewhere || slide.times > 1 ? h("span", { className: "shared",
      title: (elsewhere ? `${slide.file} is also shown in: ` + users.map((u) => `${u.title} (slide ${u.n})`).join(", ") + ". " : "")
        + (slide.times > 1 ? `This presentation shows it at ${slide.times} places.` : "") },
      [elsewhere ? `in ${elsewhere + 1} presentations` : "", slide.times > 1 ? `×${slide.times}` : ""].filter(Boolean).join(" · ")) : null;
    const label = h("div", { className: "label" }, h("span", { className: "n" }, String(slide.n)),
      h("span", { className: "title", title: slide.title }, slide.title), thumbsEl.checked ? null : badge);
    const place = where ? h("div", { className: "where", title: where }, where) : null;
    if (!thumbsEl.checked) {
      // The view without thumbnails: the slide's own words, nothing to load.
      const rest = slide.text.startsWith(slide.title) ? slide.text.slice(slide.title.length).trim() : slide.text;
      return tabs.menuOn(h("div", { className: "slide" },
        h("div", { className: "frame" }, h("a", { className: "words", href, title: hint }, label, h("span", { className: "text" }, rest || slide.title)), more), place), more);
    }
    // The thumbnail is a picture the server keeps in thumbnails/ and draws once per version of
    // the slide; it is fetched when it scrolls near the window. Where the server cannot draw
    // pictures, the slide's words stand in its place, and the slide is shown live in a small frame
    // (a whole page of its own) only once the card has stayed in view a moment (liveWhenSeen).
    const thumb = h("a", { className: "thumb", href, title: hint });
    const live = () => {
      const text = slide.text || "", rest = text.startsWith(slide.title) ? text.slice(slide.title.length).trim() : text;
      thumb.replaceChildren(h("span", { className: "thumb-words", "aria-hidden": "true" }, h("b", {}, slide.title), " ", rest));
      liveWhenSeen(thumb, () => {
        const frame = h("iframe", { tabIndex: -1, title: "" });
        frame.src = urls.show(talk) + `?thumb=${slide.n}`;
        frame.setAttribute("aria-hidden", "true");
        thumb.replaceChildren(frame);
      });
    };
    if (drawn()) {
      // A picture that is still being drawn comes back empty: asked again, a little later each time
      // (core.js, pictures.load), and given up for the slide live, at once where none can be drawn.
      // The slide's own picture where it stands for this talk's (drawn in its theme, current: "pic",
      // deck.describe), a file that is always there and kept by the browser; else the talk's own.
      thumb.append(slidePicture(slide.pic ? urls.slideThumb(slide.file, slide.pic) : urls.thumb(talk, slide.n, slide.thumb), 480, 270, live));
    } else {
      live();
    }
    return tabs.menuOn(h("div", { className: "slide" }, h("div", { className: "frame" }, thumb, badge, more), label, place), more);
  }
  // Slides in runs: each top-level chapter and each stretch between chapters.
  function byChapter(slides) {
    const groups = [];
    for (const slide of slides) {
      const last = groups[groups.length - 1];
      if (last && last.folder === (slide.folder || "")) last.slides.push(slide);
      else groups.push({ folder: slide.folder || "", chapter: slide.chapter || "", slides: [slide] });
    }
    return groups;
  }

  // The slides of the talk that is open, by chapter.
  function detail(talk) {
    const known = details[talk.name];
    if (!known) return h("p", { className: "empty" }, "Reading its slides…");
    if (known.error) return h("p", { className: "error" }, known.error);
    if (!known.slides.length) return h("p", { className: "empty" }, "No slides yet. “Open” puts it together from slides you have.");
    return h("div", {}, ...byChapter(known.slides).flatMap((group) => [
      group.chapter ? h("h3", { className: "chapter" }, group.chapter) : null,
      h("div", { className: thumbsEl.checked ? "slides" : "slides words-view" }, ...group.slides.map((s) => slideCard(talk.name, s))),
    ]));
  }

  async function show(name) {
    open = open === name ? "" : name;
    render();
    if (open && !details[open]) await readOpen();
  }
  // The open presentation's slides read (again), then drawn.
  async function readOpen() {
    try { details[open] = await get("/api/talk/" + encodeURIComponent(open)); } catch (error) { details[open] = { error: error.message }; }
    render();
  }

  // Export from the library page: the editor's Export dialog (HTML, PDF, PowerPoint, Beamer), filled with the last settings
  // (core/export.js); the latest copy (its time, with or without notes) beside it, a click opens it.
  async function exportTalk(talk) {
    const made = await core.exportDialog({ name: talk.name, id: talk.id, title: talk.title }, (text, bad) => toast([text], bad));
    if (made) await load();
  }

  // Which presentation to show a slide in too: one button each, the ones that show it already left out.
  function chooseTalk(slideTitle, except, many = 0) {
    return new Promise((resolve) => {
      const offered = talks.filter((t) => !except.includes(t.name) && !t.archived);
      const dialog = h("dialog", { className: "other-ask library-ask choose-talk" });
      let answer = null;
      const close = () => { dialog.close(); dialog.remove(); resolve(answer); };
      const list = h("div", { className: "choose-list" }, ...offered.map((t) => {
        const b = h("button", { type: "button", className: "choose-one" }, cover(t).cloneNode(true), h("span", {}, t.title));
        b.dataset.name = t.name;
        b.addEventListener("click", () => { answer = t.name; close(); });
        return b;
      }));
      const cancel = button("Cancel", "", close, "button");
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
      dialog.append(h("h2", {}, "Add to a presentation"),
        h("p", {}, offered.length && many ? `The ${many} slides are added at the end of the presentation you choose. Each stays one slide: a change to it shows everywhere it is used.`
          : offered.length ? `“${slideTitle}” is added at the end of the presentation you choose. It stays one slide: a change to it shows everywhere it is used.`
          : "Every other presentation shows this slide already. Make a new presentation first."),
        list, h("div", { className: "other-ask-buttons" }, cancel));
      document.body.append(dialog);
      dialog.showModal();
      (list.querySelector("button") || cancel).focus();
    });
  }
  // The latest export beside a presentation: its newest HTML file (newest first from the server), and a PDF
  // as "+ PDF" beside it (the backup each HTML export writes, or one exported as PDF); a PDF alone where there is no HTML.
  function latestExport(talk) {
    const all = talk.exports || [];
    const latest = all.find((e) => !e.pdf) || all[0];
    if (!latest) return null;
    const when = new Date(latest.time * 1000);
    const open = (e) => `/api/exported?open=1&path=${encodeURIComponent(e.path)}`;
    const a = h("a", { className: "export-latest", href: open(latest), target: "_blank",
      title: `Open the latest export: ${latest.file}` }, `${latest.pdf ? "PDF" : "Exported"} ${when.toLocaleDateString([], { day: "numeric", month: "short" })} ${when.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}${latest.notes ? " · with notes" : ""}`);
    a.addEventListener("click", (event) => event.stopPropagation());
    const pdf = !latest.pdf && all.find((e) => e.pdf);
    if (!pdf) return a;
    const more = h("a", { className: "export-latest export-pdf", href: open(pdf), target: "_blank", title: `Open the PDF: ${pdf.file}` }, "+ PDF");
    more.addEventListener("click", (event) => event.stopPropagation());
    return h("span", { className: "export-latest-pair" }, a, " ", more);
  }
  // One date column (library audit item 6): when it was last opened here, or when it last changed for one
  // never opened here; the presentation's own date and both times in the cell's tooltip and in Sort by.
  const COLUMNS = [["title", "Name"], ["slides", "Slides"], ["chapters", "Sections"], ["opened", "Last opened"]];
  const SORTS = [["opened", "Last opened"], ["changed", "Last changed"], ["title", "Title"], ["date", "Date of the presentation"], ["slides", "Number of slides"]];
  // When, in plain words, the same in every list and line of this page: "Today 09:24", "Yesterday 17:02", within the
  // last week "Mon 14:30", older "12 Dec" (with the year when it is not this one). The clock is the person's own
  // (12 or 24 hours, by their locale). `clock` false: only the day is known. `lower`: after a word ("Opened today 09:24").
  function stamp(ms, clock = true, lower = false) {
    if (!ms) return "";
    const at = new Date(ms), now = new Date();
    const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    const ago = Math.round((day(now) - day(at)) / 86400000);
    const time = clock ? " " + at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
    if (ago === 0) return (lower ? "today" : "Today") + time;
    if (ago === 1) return (lower ? "yesterday" : "Yesterday") + time;
    if (ago > 1 && ago < 7) return at.toLocaleDateString([], { weekday: "short" }) + time;
    return at.toLocaleDateString([], { day: "numeric", month: "short", ...(at.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
  }
  // The whole of it, for the tooltip: the full date, and the time where it is known.
  const stampFull = (ms, clock = true) => new Date(ms).toLocaleString([], { dateStyle: "full", ...(clock ? { timeStyle: "short" } : {}) });
  const changedMs = (t) => (t.changed ? new Date(t.changed + "T12:00:00").getTime() : 0);
  const when = (t) => (t.opened ? `Opened ${stamp(t.opened * 1000, true, true)}` : t.changed ? `Changed ${stamp(changedMs(t), false, true)}` : "");
  const whenHint = (t) => [t.opened ? `Last opened on this device: ${stampFull(t.opened * 1000)}` : "Not opened on this device yet",
    t.changed ? `Last changed: ${stampFull(changedMs(t), false)}` : "", t.date ? `The presentation's date: ${t.date}` : ""].filter(Boolean).join("\n");
  // A slide's: the clock time of its last change where the server knows it (changed_at, seconds), else only the day.
  const slideMs = (s) => (s.changed_at ? s.changed_at * 1000 : s.changed ? new Date(s.changed.slice(0, 10) + "T12:00:00").getTime() : 0);
  const slideWhen = (s, lower) => stamp(slideMs(s), !!s.changed_at, lower);
  const slideWhenHint = (s) => (slideMs(s) ? `Last changed: ${stampFull(slideMs(s), !!s.changed_at)}` : "");

  // A picture of slide 1 for each presentation (library audit item 5), in the grid and in the list: the
  // talk's own picture of its first slide (thumbnails/, drawn in its theme, current), its title in words
  // where no picture can be drawn or pictures of slides are off. Kept per talk while it is unchanged, so
  // a search typed letter by letter moves the same pictures instead of asking for them again.
  const covers = new Map();
  // Pictures of slides are shown: "Pictures of slides" ticked, and a server that can draw them.
  const drawn = () => thumbsEl.checked && pictures && core.pictures.known() !== false;
  // show() once `el` has been in view for 300 ms: a live frame where no picture can be drawn. A search typed letter by
  // letter replaces its cards before that, so it makes no frames, and a long list loads only the cards looked at
  // (an iframe's own loading="lazy" reaches far past the window in Chromium).
  const waiting = new WeakMap();
  const seen = window.IntersectionObserver ? new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const it = waiting.get(entry.target);
      if (!it) continue;
      clearTimeout(it.timer);
      if (!entry.target.isConnected) { seen.unobserve(entry.target); continue; }
      if (entry.isIntersecting) it.timer = setTimeout(() => {
        seen.unobserve(entry.target);
        waiting.delete(entry.target);
        if (entry.target.isConnected) it.show();
      }, 300);
    }
  }) : null;
  const liveWhenSeen = (el, show) => {
    if (!seen) return show();
    waiting.set(el, { show, timer: 0 });
    seen.observe(el);
  };
  // A picture of a slide, fetched as it scrolls near (core.js, pictures.load); instead(image) where none comes.
  function slidePicture(src, width, height, instead) {
    const image = h("img", { loading: "lazy", decoding: "async", alt: "", width, height });
    core.pictures.load(image, src, () => instead(image));
    return image;
  }
  function cover(talk) {
    const key = [talk.name, talk.changed, talk.slides, talk.title, thumbsEl.checked].join("|");
    const kept = covers.get(talk.name);
    if (kept && kept.key === key) return kept.element;
    const words = () => h("span", { className: "cover-words" }, talk.slides ? talk.title : "No slides yet");
    const element = h("span", { className: "cover", "aria-hidden": "true" },
      !talk.slides || talk.error || !drawn() ? words() : slidePicture(urls.thumb(talk.name, 1), 480, 270, (image) => image.replaceWith(words())));
    covers.set(talk.name, { key, element });
    return element;
  }

  // ---------------------------------------------------------------- the line of tools above the list
  // One quiet line (2026-12-29): the order at the left, as words and an arrow that open the menu of orders; how many
  // there are; at the right what the list shows (pictures, archived: the options button; in the ☰ menu on a phone) and
  // List or Grid (tab.js's switch). Each section fills it as it draws; Layouts and Themes have nothing to say there.
  // Slides adds two things (`more`): at the very left the folder shown, as a button with a menu, where the side bar
  // has no room for the folders (a rail, a phone); at the right, before the options, the one Filter button.
  // Under it, only while something narrows the list, one quiet line of what does (activeLine).
  const toolsEl = document.getElementById("tools"), toolSort = document.getElementById("tool-sort"), toolView = document.getElementById("tool-view"), countEl = document.getElementById("count"), toolFolder = document.getElementById("tool-folder");
  function sortButton(words, arrow, rows) {
    const b = h("button", { type: "button", className: "tool-sort", title: `The order of the list: ${words}`, ariaLabel: `Sorted by: ${words}` },
      icon("sort", 18), h("span", { className: "tool-sort-words" }, words), h("span", { className: "tool-sort-arrow", ariaHidden: "true" }, arrow));
    b.setAttribute("aria-haspopup", "menu");
    b.addEventListener("click", () => window.SlideMenu.open(b, rows(), { gap: 4, focus: true, label: "Sort by", names: { menu: "row-menu sort-menu", tool: false },
      closed: (how) => { if (how === "key" && b.isConnected) b.focus(); } }));
    return b;
  }
  const viewEntries = () => [
    ...(["talks", "slides"].includes(tabs.now()) ? [{ label: "Pictures of slides", tip: "Small pictures of the slides; without them a slide shows its words", on: thumbsEl.checked, run: () => setThumbs(!thumbsEl.checked) }] : []),
    ...(tabs.now() === "talks" ? [{ label: "Archived presentations", tip: "Open the Archived section at the bottom of the list: presentations you archived, kept as they are; their slides are still found by the search",
      on: archivedEl.checked, run: () => setArchived(!archivedEl.checked) }] : [])];
  function toolLine(sort, count, id, more = {}) {
    const had = toolsEl.contains(document.activeElement) ? document.activeElement.className.split(" ")[0] : "";
    const options = h("button", { type: "button", className: "tool-options", title: "What the list shows: pictures of slides, archived presentations", ariaLabel: "What the list shows" }, icon("options", 18));
    options.setAttribute("aria-haspopup", "menu");
    options.addEventListener("click", () => window.SlideMenu.open(options, viewEntries(), { end: true, gap: 4, focus: true, label: "What the list shows", names: { menu: "row-menu", tool: false } }));
    toolFolder.replaceChildren(more.folder || "");
    toolSort.replaceChildren(sort || "");
    countEl.replaceChildren(...[].concat(count || []));
    toolView.replaceChildren(...(id ? [more.filter, options, tabs.switcher(id)].filter(Boolean) : []));
    toolsEl.hidden = !sort && !count && !id;
    if (["tool-sort", "tool-options", "tool-filter", "tool-folder"].includes(had)) toolsEl.querySelector("." + had)?.focus({ preventScroll: true });
  }
  // What narrows the list, as small chips that a click takes away: the search kept for this section ("Show all N in
  // Slides"), then the section's own (`chips`: [words, hint, run, key]); `last`: what stands after them (Clear filters).
  // The line is there only while there is one.
  function activeLine(chips = [], last = [], count = "") {
    const all = [...(scoped && query() ? [[`Search: “${query()}”`, "Stop narrowing this list by these words", () => { searchEl.value = ""; searched(); }, "q"]] : []), ...chips];
    const had = activeEl.contains(document.activeElement);
    activeEl.replaceChildren(...all.map(([words, hint, run, key]) => {
      const b = h("button", { type: "button", className: "active-chip", title: hint, ariaLabel: `${words}: remove` }, h("span", { className: "active-chip-words" }, words), h("span", { className: "active-chip-x", ariaHidden: "true" }, "×"));
      b.dataset.filter = key;
      b.addEventListener("click", run);
      return b;
    }), ...(all.length ? last.filter(Boolean) : []),
    // (How many are left, on a phone: its line of tools has no room for the count.)
    ...(all.length && count ? [h("span", { className: "active-count" }, count)] : []));
    activeEl.hidden = !all.length;
    if (had && !activeEl.contains(document.activeElement)) (activeEl.querySelector("button") || toolsEl.querySelector(".tool-filter, .tool-sort"))?.focus({ preventScroll: true });
  }
  // List or Grid (library audit item 5): Grid a card per presentation, List a line each; the order is chosen in the line of tools.
  const viewAs = () => tabs.as("talks");
  function talkSort() {
    const all = [...SORTS, ...(sort.by === "chapters" ? [["chapters", "Number of sections"]] : [])];
    // (Title runs A to Z, the others newest or most first; Reverse the order turns either round.)
    const arrow = (sort.by === "title") !== sort.up ? "↑" : "↓";
    return sortButton((all.find(([k]) => k === sort.by) || all[0])[1], arrow, () => [
      ...all.map(([key, label]) => ({ label, radio: true, on: sort.by === key, run: () => { sort = { by: key, up: false }; render(); toolsEl.querySelector(".tool-sort")?.focus(); } })),
      "-", { label: "Reverse the order", on: sort.up, run: () => { sort = { ...sort, up: !sort.up }; render(); toolsEl.querySelector(".tool-sort")?.focus(); } }]);
  }

  // The ⋯ menu of a presentation, in the list and the grid (the grid has no Present button of its own).
  function talkEntries(talk) {
    const ref = talk.id || talk.name;
    return [
      { label: "Open", hint: "Open the presentation's editor: slides, sections, order, and each slide's content", run: () => { location.href = urls.editor(ref); } },
      { label: "Present", hint: "Start the slide show: the Presenter view for you, the slides in a second window for the audience", run: () => { location.href = presenting(ref); } },
      { label: talk.name === open ? "Hide its slides" : "Show its slides", hint: "Its slides as small pictures, by section, under this presentation", run: () => show(talk.name) },
      "-",
      { label: "Read", hint: "The slides with their slide notes and your notes, as a reader has them", run: () => { location.href = urls.handout(ref); } },
      { label: "Present on this screen only", hint: "Only the presentation, from its first slide, in a new tab: no presenter view", run: () => window.open(urls.show(ref), "_blank") },
      { label: "Export…", hint: EXPORT_HINT, run: () => exportTalk(talk) },
      "-",
      { label: "Duplicate with the same slides", hint: "A new presentation that shows the same slide files: a change shows in both", run: () => duplicate(talk, true) },
      { label: "Duplicate with copies of the slides", hint: "A new presentation with slides of its own", run: () => duplicate(talk, false) },
      ...(HOSTED ? window.SlideShared.copyEntry("presentation", talk.name, talk.title) : []),
      { label: talk.archived ? "Unarchive" : "Archive", hint: talk.archived ? "Put it back in the list" : "Move it to Archived, at the bottom of the list; its slides stay searchable", run: () => archive([talk], !talk.archived) },
      { label: "Delete…", hint: "Delete it, and choose which of its slides go too; Archive is offered there as well", run: () => deleteTalks([talk]) },
    ];
  }

  // One card of the grid: slide 1's picture, the title, how many slides and when it changed, ⋯.
  function talkCard(talk) {
    const url = urls.editor(talk.id || talk.name);
    const more = tabs.more({ title: "More: Open, Present, Read, Export, Duplicate, Archive", label: `More for ${talk.title}`, entries: () => talkEntries(talk) });
    const card = h("div", { className: "talk-card" + (talk.name === open ? " open" : "") + (talk.archived ? " archived" : "") },
      h("a", { className: "card-pic", href: url, tabIndex: -1, title: `Open ${talk.title}` }, cover(talk)),
      h("div", { className: "card-foot" },
        h("div", { className: "card-text" },
          h("a", { className: "card-title", href: url, title: talk.title }, talk.title),
          h("div", { className: "card-meta", title: whenHint(talk) }, `${talk.slides} slide${talk.slides === 1 ? "" : "s"}`, when(talk) ? ` · ${when(talk)}` : "",
            talk.archived ? h("span", { className: "mark" }, "archived") : null),
          HOSTED ? window.SlideShared.talkBadge(talk.name) : null,
          latestExport(talk), talk.error ? h("div", { className: "error" }, talk.error) : null),
        more));
    card.dataset.name = talk.name;
    // A click selects it, a second click opens it (selection, above).
    tabs.item(card, "talks", talk.name, () => { location.href = url; }, more);
    return talk.name === open ? [card, h("div", { className: "card-detail" }, h("h3", { className: "chapter" }, `The slides of ${talk.title}`), detail(talk))] : [card];
  }

  // A presentation is found by its own title, name, sections or meta.
  const talkMatches = (words) => (t) => words.every((w) => [t.title, t.name, ...t.chapters, ...Object.values(t.meta || {})].join(" ").toLowerCase().includes(w));
  // Last opened: the ones opened here first, newest first, then the rest by when they changed.
  function sortTalks(list) {
    const value = (t) => (sort.by === "chapters" ? t.chapters.length : sort.by === "title" ? t.title.toLowerCase()
      : sort.by === "opened" ? (t.opened ? 1e13 + t.opened : changedMs(t)) : sort.by === "changed" ? changedMs(t) : t[sort.by]);
    return [...list].sort((a, b) => (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : a.name < b.name ? -1 : 1) * (sort.up ? 1 : -1) * (sort.by === "title" ? -1 : 1));
  }
  // One line of the list of presentations, as a file manager's (2026-12-29): the picture, the name, then how many
  // slides, the sections and when; where the page is narrow the columns fold into one grey line under the name
  // (.row-sub). Open and Present are the ⋯ menu's first entries (a second click, or Enter, opens). `unfold`: with its
  // slides under it when it is the one unfolded (not among the search's results).
  function talkRow(talk, unfold = true) {
    // Links name the presentation by its id (2026-12-01), so a renamed or moved folder keeps them working.
    const url = urls.editor(talk.id || talk.name);
    const more = tabs.more({ title: "More: Open, Present, Read, Export, Duplicate, Archive", label: `More for ${talk.title}`, entries: () => talkEntries(talk) });
    const actions = h("div", { className: "actions" }, more);
    actions.addEventListener("click", (event) => event.stopPropagation());
    const count = `${talk.slides} slide${talk.slides === 1 ? "" : "s"}`, shown = unfold && talk.name === open;
    const row = h("tr", { className: "talk" + (shown ? " open" : "") + (talk.archived ? " archived" : "") },
      h("td", { className: "row-name" }, h("div", { className: "talk-main" }, h("a", { className: "row-pic", href: url, tabIndex: -1 }, cover(talk)),
        h("div", { className: "row-text" },
          h("div", { className: "row-title" }, h("span", { className: "title" }, h("a", { href: url, title: talk.title }, talk.title)), HOSTED ? window.SlideShared.talkBadge(talk.name) : null, latestExport(talk),
            talk.archived ? h("span", { className: "mark" }, "archived") : null),
          h("div", { className: "row-sub", title: whenHint(talk) }, count + (when(talk) ? ` · ${when(talk)}` : "")),
          talk.error ? h("div", { className: "error" }, talk.error) : null))),
      h("td", { className: "row-n" }, String(talk.slides)),
      h("td", { className: "row-sections" }, h("div", { className: "chapters", title: talk.chapters.join(" · ") }, talk.chapters.length ? `${talk.chapters.length}: ${talk.chapters.join(" · ")}` : "")),
      h("td", { className: "when" + (talk.opened ? "" : " not-opened"), title: whenHint(talk) }, when(talk)), h("td", { className: "row-end" }, actions));
    row.dataset.name = talk.name;
    // A click on the row selects it, a second click opens it (selection, above).
    tabs.item(row, "talks", talk.name, () => { location.href = url; }, more);
    return shown ? [row, h("tr", { className: "detail" }, h("td", { colSpan: COLUMNS.length + 1 }, detail(talk)))] : [row];
  }

  function render() {
    startStrip();
    document.body.classList.toggle("no-talks", tabs.now() === "talks" && !talks.length);  // (an empty library's own button is the one way to begin: no + beside it on a phone)
    // While the search field holds words: what they find in the whole library, in place of the section's list.
    const all = everywhere() && !document.body.classList.contains("first-visit");
    document.body.classList.toggle("searching", all);
    tabs.results(all ? resultsEl : null);
    resultsEl.hidden = !all;
    if (all) { results(); return; }
    resultsEl.replaceChildren();
    if (tabs.now() === "slides") return renderSlides();
    drawTree();
    // Themes and Layouts count nothing (tab.js empties the count): their tiles are narrowed by the kept search.
    if (tabs.now() !== "talks") { activeLine(); if (window.SlideLooks) window.SlideLooks.filter(scoped ? query() : ""); return; }
    const words = scoped ? wordsOf() : [];
    const hidden = talks.filter((t) => t.archived).length;
    const total = talks.reduce((sum, t) => sum + t.slides, 0);
    if (!talks.length) {
      toolLine(null, null, "");
      activeLine();
      // An empty library offers the two ways to begin: the tool's examples (the pitch and the tutorial), copied in as presentations of its own, or a new one.
      const tutorial = button("Start with the examples", "Copy the two presentations that come with the tool into this library: a short one on why to use it and a tutorial, both made with it, to read, present and take slides from", async () => {
        tutorial.disabled = true;
        try {
          const answer = await post("/api/tutorial", {});
          location.href = urls.editor(answer.name);
        } catch (error) {
          tutorial.disabled = false;
          toast(["Could not add the examples: " + error.message], true);
        }
      }, "button primary start");
      const fresh = button("New presentation", "A new presentation with a title slide, opened in the editor", newTalk, HOSTED ? "button primary start" : "button start");
      tabs.listed("talks", []);
      tabs.paint();
      talksEl.replaceChildren(h("div", { className: "empty welcome" }, startMark(),
        h("h2", {}, "This library has no presentations yet"),
        // (The browser version offers only the new presentation; an example to learn from is the roadmap's Journey.)
        h("p", {}, HOSTED ? "Begin with a presentation of your own." : "Start with the examples, a short presentation on why to use this tool and a tutorial, both made with it, or begin a presentation of your own."),
        h("div", { className: "starts" }, ...(HOSTED ? [fresh] : [tutorial, fresh])),
        HOSTED ? "" : h("p", { className: "hint" }, "In a terminal: ", h("code", {}, "./slide new <name>"), ".")));
      return;
    }
    const sorted = sortTalks(talks.filter((t) => !words.length || talkMatches(words)(t)));
    const counted = words.length ? [`${sorted.length} of ${talks.length} presentation${talks.length === 1 ? "" : "s"}`]
      : [`${talks.length} presentation${talks.length === 1 ? "" : "s"}`, h("span", { className: "count-more" }, ` · ${total} slide${total === 1 ? "" : "s"}` + (hidden ? ` · ${hidden} archived` : ""))];
    // Archived presentations (Benjamin, 2026-12-03: archive should feel safe, so it is easy to find) are not
    // hidden away: a section of their own at the bottom with its count, folded or open (remembered, and the
    // same as View → Archived presentations).
    const listed = sorted.filter((t) => !t.archived);
    const shelved = sorted.filter((t) => t.archived);
    const shelfOpen = archivedEl.checked;
    tabs.listed("talks", [...listed, ...(shelfOpen ? shelved : [])].map((t) => t.name));
    const shelf = (content) => {
      if (!shelved.length) return "";
      const toggle = h("button", { type: "button", className: "archived-toggle", ariaExpanded: String(shelfOpen),
        title: shelfOpen ? "Fold the archived presentations away" : "Show the archived presentations" },
        h("span", { className: "archived-arrow" }, shelfOpen ? "▾" : "▸"), ` Archived (${shelved.length})`);
      // (The same switch as "Archived presentations" in what the list shows: it remembers and draws.)
      toggle.addEventListener("click", () => { setArchived(!archivedEl.checked); talksEl.querySelector(".archived-toggle")?.focus(); });
      return h("section", { className: "archived-part", ariaLabel: "Archived presentations" },
        h("div", { className: "archived-head" }, toggle,
          h("span", { className: "hint" }, "Kept as they are, out of the way. Select one and choose Unarchive to bring it back.")),
        shelfOpen ? content() : null);
    };
    const head = h("tr", {}, ...COLUMNS.map(([key, label]) => {
      const th = h("th", { className: sort.by === key ? "sorted" + (sort.up ? " up" : "") : "", tabIndex: 0, title: "Sort by this" }, label);
      const choose = () => { sort = { by: key, up: sort.by === key ? !sort.up : false }; render(); };
      th.addEventListener("click", choose);
      th.addEventListener("keydown", (event) => { if (event.key === "Enter") choose(); });
      return th;
    }), h("th", {}));
    toolLine(talkSort(), counted, "talks");
    activeLine();
    const head2 = words.length && !sorted.length ? h("p", { className: "empty" }, `No presentation has “${query()}”.`) : "";
    if (viewAs() === "grid") {
      const grid = (list) => h("div", { className: "talk-grid" }, ...list.flatMap(talkCard));
      talksEl.replaceChildren(head2, listed.length ? grid(listed) : "", shelf(() => grid(shelved)));
      tabs.paint();
      return;
    }
    const rowsOf = (list) => list.flatMap((talk) => talkRow(talk));
    talksEl.replaceChildren(head2, listed.length ? h("table", { className: "talks" }, h("thead", {}, head), h("tbody", {}, ...rowsOf(listed))) : "",
      shelf(() => h("table", { className: "talks" }, h("tbody", {}, ...rowsOf(shelved)))));
    tabs.paint();
  }

  // ---------------------------------------------------------------- the slide library
  // Every slide file, by topic (its folder in slides/), with the talks that show it. A slide is
  // opened by itself in the editor from here; a talk that shows it opens at that slide.
  async function slideAction(what, slide, more) {
    try {
      if (what === "delete") {
        // One slide or several selected ones (`slide` is then a list), as one commit; asked by the one delete warning
        // (core/delete.js): their pictures, every presentation that shows them.
        const list = [].concat(slide);
        const one = list.length === 1;
        const sure = await core.deleteWarning({ title: one ? `Delete the slide “${list[0].title}”?` : `Delete ${list.length} slides?`,
          things: list.map((s) => ({ name: s.title, id: s.id || folderOf(s), picture: urls.slideThumb(s.slide, s.pic), uses: s.uses })),
          goes: one ? "Its file goes from the library, with the pictures and files in its folder." : "Their files go from the library, with the pictures and files in their folders.",
          then: `Each of them loses ${one ? "the slide: it is taken out of them" : "those slides: they are taken out of them"}.`,
          other: false, none: `No presentation shows ${one ? "it" : "them"}.`, keeps: "The library's history keeps a copy." });
        if (!sure) return;
        await post("/api/delete-slides", { slides: list.map((s) => s.slide), force: true });
        tabs.picked("slides").clear();
        toast([one ? `Deleted “${list[0].title}”.` : `Deleted ${list.length} slides.`]);
        await load();
        return;
      }
      // (Make a copy is in the slide's side bar in the editor, editor/alone.js: 0.2 polish.)
      if (what === "rename") {
        // A slide's name is its own words (data-name, format SPEC §3); its folder is its id and stays. The field is empty
        // while it has none, showing in grey what stands for it then (its heading or first words); emptied, it goes back to that.
        const got = await ask({ title: "Rename the slide", action: "Rename",
          text: "The name the library, search and outlines show. The slide itself does not change, and presentations keep showing it.",
          fields: [{ name: "name", label: "Name", value: slide.name || "", placeholder: slide.placeholder || "", hint: "Leave it empty to show its heading or first words" }] });
        if (!got || got.name === (slide.name || "")) return;
        const done = await post("/api/name-slide", { slide: slide.slide, name: got.name });
        toast([got.name ? `The slide is now called “${done.title}”.` : `The slide is shown as “${done.title}” again.`]);
        await load();
        return;
      }
      await load();
    } catch (error) {
      toast(["Not done: " + error.message], true);
    }
  }
  // A slide is a folder of slides/; the page names it by that folder, and by its id.
  const folderOf = (slide) => slide.folder || String(slide.slide || "").replace(/\/slide\.html$/, "");
  // What the library's id index repaired (a copied folder, a merge), said once per browser.
  function notices(list) {
    const seen = local.get("slide-deck-notices", []);
    const fresh = (list || []).filter((n) => !seen.includes(n.at + n.text));
    for (const n of fresh) toast([n.text]);
    local.set("slide-deck-notices", [...seen, ...fresh.map((n) => n.at + n.text)].slice(-50));
  }
  // The whole library is read only when its tab is looked at: the list of talks does not wait for it.
  // (`libraryMore`: beside the slides, the folders there are, empty ones too, and the labels of the layouts in use.)
  let libraryMore = {};
  let libraryReading = null;
  function fetchLibrary() {
    const of = (libraryWhere || {}).path;
    return libraryReading || (libraryReading = get("/api/library").then((answer) => { library = answer.slides; libraryMore = { folders: answer.folders, layouts: answer.layouts || {} }; notices(answer.notices);
      if (of) (seenBy[of] = seenBy[of] || {}).slides = { library, libraryMore }; },
      () => { library = []; libraryMore = {}; }).then(() => { libraryReading = null; }));
  }
  const readLibrary = () => fetchLibrary().then(() => { if (tabs.now() === "slides" || everywhere()) render(); });
  // What the Slides tab shows: the folder chosen, the filters and the order (core/folders.js, filters), kept in the
  // address ("#slides?folder=Diagrams&has=picture"), so a view is a link and a reload keeps it. `q`: the search box's
  // words; `slide`: a slide to show selected (the editor's "Show in the library").
  const linked = new URLSearchParams(location.hash.includes("?") ? location.hash.slice(location.hash.indexOf("?") + 1) : "");
  let view = filters.read(linked);
  let shownOnce = linked.get("slide") || "";
  // The search in the address: "search=" while its results over everything show, "q=" while it narrows one section.
  const searchAddress = (q = new URLSearchParams()) => { if (query()) q.set(scoped ? "q" : "search", query()); return q.toString(); };
  const slidesAddress = () => searchAddress(new URLSearchParams(filters.write(view)));
  // A filter or the folder changed: the address says so, the list is drawn again, and the control keeps the focus.
  function setView(change, focus) {
    view = { ...view, ...change };
    tabs.address();
    render();
    if (focus) document.querySelector(focus)?.focus({ preventScroll: true });
  }
  // A folder chosen (the side bar's tree, the folder button's menu): its slides, with the filters as they are. Chosen
  // while the search's results show, it ends the search: the folder is what is looked at now.
  function setFolder(folder, focus) {
    if (everywhere()) searchEl.value = "";
    setView({ folder }, focus);
  }
  // The folders there are, by name, with how many slides are directly in each: the server's list (it knows the empty
  // ones) where it gave one, else counted from the slides.
  function folderList() {
    if (libraryMore.folders) return libraryMore.folders;
    const counts = new Map();
    for (const s of library) if (s.topic) counts.set(s.topic, (counts.get(s.topic) || 0) + 1);
    return [...counts].sort((a, b) => a[0].localeCompare(b[0])).map(([folder, count]) => ({ folder, count }));
  }
  // ---------------------------------------------------------------- the filters: one button, one panel
  // What the filters are set to, as the chips of the line under the tools: [words, hint, what takes it away, key].
  function filterChips() {
    const gone = (change) => () => setView(change);
    const inTalk = view.used.startsWith("in:") ? titleOf(view.used.slice(3)) : "";
    return [
      ...(view.used ? [[`Used in: ${view.used === "none" ? "nothing" : view.used === "several" ? "several presentations" : inTalk}`, "Show slides wherever they are used again", gone({ used: "" }), "used"]] : []),
      ...view.has.map((k) => [`Has: ${filters.HAS.find(([v]) => v === k)[1]}`, "Stop asking for this", gone({ has: view.has.filter((v) => v !== k) }), "has:" + k]),
      ...(view.layout ? [[`Layout: ${filters.layoutLabel(libraryMore.layouts, view.layout)}`, "Show every layout again", gone({ layout: "" }), "layout"]] : []),
      ...(view.changed ? [[`Changed: ${filters.CHANGED.find(([v]) => v === view.changed)[1]}`, "Show slides changed at any time again", gone({ changed: "" }), "changed"]] : []),
      ...(view.from ? [[`From another library: ${filters.FROM.find(([v]) => v === view.from)[1]}`, "Show the library's own slides again too", gone({ from: "" }), "from"]] : []),
      ...(view.dup ? [["Duplicates", "Show every slide again, not only the ones that are the same as another", gone({ dup: false }), "dup"]] : [])];
  }
  const clearFilters = (focus) => { if (scoped) searchEl.value = ""; setView({ ...filters.blank(), folder: view.folder, sort: view.sort }, focus); };
  // The Filter button of the line of tools: an icon and the word, with how many are on.
  let panel = null;  // the open panel: { dialog, draw }
  function filterButton() {
    const n = filters.active(view);
    const b = h("button", { type: "button", className: "tool-filter" + (n ? " on" : ""), title: "Narrow the slides: by where they are used, what is on them, their layout, when they changed",
      ariaLabel: n ? `Filter: ${n} on` : "Filter" }, icon("filter", 18), h("span", { className: "tool-filter-words" }, "Filter"), n ? h("span", { className: "tool-filter-n", ariaHidden: "true" }, String(n)) : null);
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", String(!!panel));
    b.addEventListener("click", () => openFilters());
    return b;
  }
  // The panel: every filter under its heading, each change applied at once to the list behind it; Clear all and Done
  // at its foot. A dialog under the button on a computer; on a phone the same dialog as a sheet at the bottom (CSS).
  function openFilters() {
    if (panel) return;
    const dialog = h("dialog", { className: "core-ask filter-panel", ariaLabel: "Filter the slides" });
    const body = h("div", { className: "fl-body" });
    const close = () => { dialog.close(); dialog.remove(); panel = null; const b = toolsEl.querySelector(".tool-filter"); if (b) { b.setAttribute("aria-expanded", "false"); b.focus({ preventScroll: true }); } };
    const select = (key, any, list) => {
      const el = h("select", { ariaLabel: key }, h("option", { value: "" }, any), ...list.map(([value, label]) => h("option", { value }, label)));
      el.value = view[key];
      el.dataset.f = key;
      el.addEventListener("change", () => setView({ [key]: el.value }));
      return el;
    };
    const group = (title, ...parts) => h("section", { className: "fl-group" }, h("h3", {}, title), ...parts);
    const draw = () => {
      const had = body.contains(document.activeElement) ? document.activeElement.dataset.f : "";
      const context = { borrowed: HOSTED ? window.SlideShared.stateOf : null, twice: filters.twice(library) };
      const inUse = [...new Set(library.map((s) => s.layout || "plain"))].map((name) => [name, filters.layoutLabel(libraryMore.layouts, name)]).sort((a, b) => a[1].localeCompare(b[1]));
      // (From another library: only where there are copies; "Update available" is what core/borrowed.js compares.)
      const copies = context.borrowed ? library.filter((s) => context.borrowed(s.slide)).length : 0, groups = context.twice.size;
      const has = h("div", { className: "fl-checks" }, ...filters.HAS.map(([value, label]) => {
        const box = h("input", { type: "checkbox", checked: view.has.includes(value) });
        box.dataset.f = "has:" + value;
        // (Speaker notes and No speaker notes cannot both hold: choosing one lets go of the other.)
        box.addEventListener("change", () => setView({ has: view.has.includes(value) ? view.has.filter((v) => v !== value) : [...view.has.filter((v) => !(value.endsWith("notes") && v.endsWith("notes"))), value] }));
        return h("label", {}, box, h("span", {}, label));
      }));
      const dup = h("input", { type: "checkbox", role: "switch", className: "fl-switch", checked: view.dup });
      dup.dataset.f = "dup";
      dup.addEventListener("change", () => setView({ dup: dup.checked }));
      const shown = slidesEl.querySelectorAll(".pickable").length, n = filters.active(view);
      const clear = button("Clear all", "Every filter off", () => clearFilters(), "button fl-clear");
      clear.disabled = !n;
      clear.dataset.f = "clear";
      const done = button("Done", "", close, "button");
      done.dataset.f = "done";
      body.replaceChildren(...[
        h("div", { className: "fl-head" }, h("h2", {}, "Filter"), h("span", { className: "fl-count", role: "status" }, n ? `${shown} slide${shown === 1 ? "" : "s"}` : "")),
        group("Used in", select("used", "Any", [["none", "Not used anywhere"], ["several", "Several presentations"], ...talks.filter((t) => !t.error).map((t) => [`in:${t.name}`, t.title])])),
        group("Has", has),
        group("Layout", select("layout", "Any layout", inUse)),
        group("Changed", select("changed", "Any time", filters.CHANGED)),
        copies || view.from ? group("From another library", select("from", "Any", filters.FROM)) : null,
        group("Duplicates", h("label", { className: "fl-dup", title: groups ? "Slides whose content is the same as another slide's, side by side: keep one of each" : "No two slides of the library have the same content" },
          dup, h("span", {}, groups ? `Only slides that are the same as another (${groups} group${groups === 1 ? "" : "s"})` : "Only slides that are the same as another (there are none)"))),
        h("div", { className: "fl-foot" }, clear, done)].filter(Boolean));
      if (had) body.querySelector(`[data-f="${CSS.escape(had)}"]:not(:disabled)`)?.focus({ preventScroll: true });
    };
    dialog.append(body);
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
    dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } else event.stopPropagation(); });
    dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });  // (a click beside it)
    // (Under the button, ending at its right edge; a phone's sheet takes no notice: CSS.)
    const at = toolsEl.querySelector(".tool-filter").getBoundingClientRect(), zoom = Number(getComputedStyle(document.body).zoom) || 1;
    dialog.style.setProperty("--fl-top", `${Math.round(at.bottom / zoom + 4)}px`);
    dialog.style.setProperty("--fl-right", `${Math.max(8, Math.round((window.innerWidth - at.right) / zoom))}px`);
    panel = { dialog, draw };
    document.body.append(dialog);
    draw();
    dialog.showModal();
    toolsEl.querySelector(".tool-filter")?.setAttribute("aria-expanded", "true");
    (body.querySelector("select, input") || dialog).focus({ preventScroll: true });
  }
  // The order of the slides, for the line of tools: its words and an arrow (Name runs A to Z, the others newest or most first).
  const slideSort = () => {
    const b = sortButton(filters.SORTS.find(([v]) => v === view.sort)[1], view.sort === "name" ? "↑" : "↓",
      () => filters.SORTS.map(([value, label]) => ({ label, radio: true, on: view.sort === value, run: () => setView({ sort: value }, ".tool-sort") })));
    b.dataset.filter = "sort";
    return b;
  };
  // How many slides there are, and of how many while the list is narrowed.
  function slideCount(shown) {
    const narrowed = filters.active(view) || (scoped && query());
    const of = view.folder === undefined ? library.length : library.filter((s) => (s.topic || "") === view.folder).length;
    const unused = library.filter((s) => !s.uses.length).length, inFolders = folderList().filter((f) => f.count).length;
    return h("span", { className: "filter-count", title: `${library.length} slide${library.length === 1 ? "" : "s"} in the library` + (inFolders ? ` · ${inFolders} folder${inFolders === 1 ? "" : "s"}` : "") + (unused ? ` · ${unused} in no presentation` : "") },
      narrowed ? `${shown} of ${of} slide${of === 1 ? "" : "s"}` : `${of} slide${of === 1 ? "" : "s"}`);
  }
  // ---------------------------------------------------------------- the folders
  // All slides, Not in a folder, then each folder with how many slides it holds, and New folder… last; the chosen one
  // narrows the list. On a computer they stand in the side bar under Slides, as a file manager's tree (drawTree): a
  // folder's ⋯ or a right-click renames and deletes it, and a slide dragged onto one moves there. Where the side bar
  // is a rail or a phone's bar of sections they are one button at the left of the line of tools, reading the folder
  // shown, with the same entries in its menu (folderButton).
  const folderHint = (names, f) => (names.titled(f.folder) ? `${names.label(f.folder)}\nThe folder slides/${f.folder}/, made for the presentation ${names.label(f.folder)}` : `${names.label(f.folder)}\nThe folder slides/${f.folder}/`);
  const folderEntries = (f, label) => [
    { label: "Rename folder…", hint: "Its slides go with it; presentations keep showing them", run: () => folderAction("rename", f, label) },
    { label: "New slide here…", hint: `A new slide in ${label}, on its own: it opens in the editor`, run: () => newSlide(f.folder) },
    "-",
    { label: "Delete folder…", hint: "The folder goes; its slides stay, in no folder", run: () => folderAction("delete", f, label) }];
  function drawTree() {
    const shown = tabs.now() === "slides" && !!library && !document.body.classList.contains("first-visit");
    treeEl.hidden = !shown;
    if (!shown) { treeEl.replaceChildren(); return; }
    const names = known(), can = HOSTED && !readOnly(), list = folderList(), had = treeEl.contains(document.activeElement) ? document.activeElement.dataset.folder : null;
    const row = (folder, label, n, hint) => {
      const on = !everywhere() && view.folder === folder;
      const b = h("button", { type: "button", className: "tree-row" + (on ? " on" : ""), title: hint }, folder ? folders.icon() : h("span", { className: "fp-icon" }),
        h("span", { className: "tree-name" }, label), h("span", { className: "tree-count" }, String(n)));
      if (on) b.setAttribute("aria-current", "true");
      b.dataset.folder = folder === undefined ? "*" : folder;
      b.addEventListener("click", () => setFolder(folder, `.tree-row[data-folder="${CSS.escape(b.dataset.folder)}"]`));
      if (folder !== undefined && can) {
        // A slide (or the selection it is part of) dropped on it moves there.
        b.addEventListener("dragover", (event) => { if (dragged.length) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; b.classList.add("drop"); } });
        b.addEventListener("dragleave", () => b.classList.remove("drop"));
        b.addEventListener("drop", (event) => { event.preventDefault(); b.classList.remove("drop"); const moving = dragged; dragged = []; if (moving.length) moveSlides(moving, folder); });
      }
      return b;
    };
    const add = can ? h("li", {}, button("+ New folder…", "A folder of your own for slides", () => folderAction("new"), "tree-row tree-add")) : null;
    treeEl.replaceChildren(h("ul", { className: "tree-list" },
      h("li", {}, row(undefined, "All slides", library.length, "Every slide of the library")),
      h("li", {}, row("", folders.NONE, library.filter((s) => !s.topic).length, "The slides that are in no folder: directly in the library's slides folder")),
      ...list.map((f) => {
        const label = names.label(f.folder), b = row(f.folder, label, f.count, folderHint(names, f));
        if (!can) return h("li", {}, b);
        const more = tabs.more({ className: "tree-more", title: `More for the folder ${label}: rename, delete`, label: `More for the folder ${label}`, entries: () => folderEntries(f, label) });
        tabs.menuOn(b, more);
        return h("li", { className: "tree-item" }, b, more);
      }), add));
    if (had !== null) treeEl.querySelector(`.tree-row[data-folder="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  }
  function folderButton(names) {
    const can = HOSTED && !readOnly(), list = folderList(), chosen = list.find((f) => f.folder === view.folder);
    const now = view.folder === undefined ? "All slides" : names.label(view.folder);
    const b = h("button", { type: "button", className: "tool-folder", title: "The folder shown: choose another, or all slides", ariaLabel: `Folder: ${now}` },
      folders.icon(), h("span", { className: "tool-folder-words" }, now), h("span", { className: "tool-sort-arrow", ariaHidden: "true" }, "▾"));
    b.setAttribute("aria-haspopup", "menu");
    const to = (folder) => () => setFolder(folder, ".tool-folder");
    b.addEventListener("click", () => window.SlideMenu.open(b, [
      { label: "All slides", radio: true, on: view.folder === undefined, aside: String(library.length), run: to(undefined) },
      { label: folders.NONE, radio: true, on: view.folder === "", aside: String(library.filter((s) => !s.topic).length), run: to("") },
      ...(list.length ? ["-"] : []),
      ...list.map((f) => ({ label: names.label(f.folder), tip: folderHint(names, f), radio: true, on: view.folder === f.folder, aside: String(f.count), run: to(f.folder) })),
      ...(can ? ["-", { label: "New folder…", tip: "A folder of your own for slides", run: () => folderAction("new") },
        // (The folder shown is renamed and deleted from here: no ⋯ beside every row of a menu.)
        ...(chosen ? [{ label: `Rename “${now}”…`, tip: "Its slides go with it; presentations keep showing them", run: () => folderAction("rename", chosen, now) },
          { label: `Delete “${now}”…`, tip: "The folder goes; its slides stay, in no folder", run: () => folderAction("delete", chosen, now) }] : [])] : []),
    ], { gap: 4, focus: true, label: "Folders", names: { menu: "row-menu folder-menu", tool: false }, closed: (how) => { if (how === "key" && b.isConnected) b.focus(); } }));
    return b;
  }
  async function folderAction(what, f, label) {
    try {
      const done = what === "new" ? await folders.make() : what === "rename" ? await folders.rename(f.folder, label) : await folders.remove(f.folder, label, library.filter((s) => s.topic === f.folder || s.topic.startsWith(f.folder + "/")).length);
      if (!done) return;
      if (what === "new") { view.folder = done.folder; toast([`Made the folder ${done.folder}. Move slides into it: select them, then “Move to folder…”, or drag them onto it.`]); }
      else if (what === "rename") { if (view.folder === f.folder) view.folder = done.folder; toast([`The folder is now called ${done.folder.split("/").pop()}.`]); }
      else { if (view.folder === f.folder) view.folder = undefined; toast([`Deleted the folder ${label}.` + (done.moved ? ` Its ${done.moved === 1 ? "slide is" : `${done.moved} slides are`} under “${folders.NONE}” now.` : "") + (done.left ? " Files in it that belong to no slide are still there." : "")]); }
      tabs.address();
      await load();
    } catch (error) { toast(["Not done: " + error.message], true); }
  }
  // Keep one…: of slides whose content is the same, which one stays; the presentations that show the others show it
  // in their place, and the others are deleted (the one delete warning names what changes). One version.
  async function keepOne(group) {
    const most = [...group].sort((a, b) => b.uses.length - a.uses.length)[0];
    const where = (s) => (s.uses.length ? "In " + [...new Map(s.uses.map((u) => [u.talk, u.title])).values()].join(", ") : "In no presentation");
    const stays = await ask({ title: group.length === 2 ? "Which one stays?" : `Which of the ${group.length} stays?`, wide: true,
      text: [`They are the same slide. The other${group.length === 2 ? " is" : "s are"} taken away, and every presentation that shows ${group.length === 2 ? "it" : "one of them"} shows the one you keep.`,
        h("ol", { className: "dup-list" }, ...group.map((s) => h("li", {}, h("b", {}, known().label(s.topic || "")), ` · ${where(s)}`, h("small", {}, ` · ${s.id}`))))],
      choices: group.map((s, k) => ({ key: s.slide, label: `Keep ${k + 1}`, tip: `${s.id}\n${where(s)}`, safe: s === most })) });
    if (!stays) return;
    const kept = group.find((s) => s.slide === stays), others = group.filter((s) => s !== kept), n = others.length;
    const switched = new Set(others.flatMap((s) => s.uses.map((u) => u.talk))).size;
    const sure = await core.deleteWarning({ title: n === 1 ? "Delete the other copy?" : `Delete the other ${n} copies?`,
      things: others.map((s) => ({ name: s.title, id: s.id, picture: urls.slideThumb(s.slide, s.pic), uses: s.uses })),
      goes: `${n === 1 ? "This copy goes" : "These copies go"} from the library. The one you keep (${kept.id}) stays.`,
      heading: `${switched} presentation${switched === 1 ? " shows" : "s show"} ${n === 1 ? "this copy" : "one of these"}:`,
      then: `${switched === 1 ? "It shows" : "Each of them shows"} the kept slide in its place: nothing looks different, and from now on a change to the slide shows in all of them.`,
      none: "No presentation shows them: nothing else changes.", keeps: "The library's history keeps a copy." });
    if (!sure) return;
    try {
      await post("/api/folders/keep-one", { keep: kept.slide, drop: others.map((s) => s.slide) });
      toast([`Kept one “${kept.title}”; ${n === 1 ? "the other copy is" : `the other ${n} are`} gone` + (switched ? ` and ${switched} presentation${switched === 1 ? " shows" : "s show"} the kept one.` : ".")]);
      await load();
    } catch (error) { toast(["Not done: " + error.message], true); }
  }
  const known = () => folders.names(talks, folderList().map((f) => f.folder));
  let dragged = [];  // the slides being dragged onto a folder
  // A slide is found by its name, its id, its folder and the presentations that show it, and by the words on it and
  // in its notes (the server's index, /api/search: asked once per search, the list drawn again when it answers).
  let hits = { q: "", keys: null };
  async function fullText(q) {
    if (hits.q === q && hits.keys) return hits.keys;
    let keys;
    try { keys = new Set((await get("/api/search?limit=200&q=" + encodeURIComponent(q))).matches.map((m) => m.slide)); } catch (error) { keys = new Set(); }
    hits = { q, keys };
    return keys;
  }
  const slideMatches = (words, label) => (s) => !words.length || (hits.q === query() && hits.keys.has(s.slide))
    || words.every((w) => [s.slide, s.id || "", s.title, label(s.topic || ""), ...s.uses.map((u) => u.title)].join(" ").toLowerCase().includes(w));
  // One slide of the list: a line (its picture, its name, where it is used, when it changed, ⋯) or, in the grid, a card.
  // how: { grid, names (folders.names), all (every folder is listed: the line says the slide's folder), drag }.
  function slideItem(slide, how) {
    const can = !readOnly(), shared = HOSTED ? window.SlideShared : null, grid = how.grid;
    // Where a slide is, in a few words: its folder (while every folder is listed) and the presentations that show it.
    const usedIn = slide.uses.length ? "In " + slide.uses.map((u) => `${u.title} (${u.n})`).join(", ") : "In no presentation";
    const place = how.all && slide.topic ? how.names.label(slide.topic) : "";
    // One ⋯ (shown on hover, always by touch) and the same menu on a right-click (library audit item 7).
    const alone = urls.editor("", slide.slide);
    const more = tabs.more({ className: grid ? "card-more" : "row-more", title: "More: open, rename, move, delete", label: `More for ${slide.title}`, entries: () => [
      { label: "Open", hint: "This slide by itself in the editor", run: () => { location.href = alone; } },
      ...(can ? [{ label: "Rename…", hint: "Give it a name of its own, or go back to showing its heading", run: () => slideAction("rename", slide) }] : []),
      ...(can && HOSTED ? [{ label: "Move to folder…", hint: "Into a folder of your own, or out of one; presentations keep showing it", run: () => moveSlides([slide]) }] : []),
      ...(can ? [{ label: "Add to presentation…", hint: "A presentation shows this same slide too, at its end", run: () => useSlides([slide]) }] : []),
      ...(shared ? [...shared.compareEntry(slide.slide), ...shared.copyEntry("slide", slide.slide, slide.title)] : []),
      ...(can ? ["-", { label: "Delete…", hint: "Take it out of the library", run: () => slideAction("delete", [slide]) }] : []),
    ] });
    let item;
    if (grid) {
      // Grid: a picture of each slide, as an open presentation's slides; where none can be drawn or pictures are
      // off, its title and where it is used (no live frame: a slide no presentation shows has no talk to draw it in).
      const where = [place, usedIn].filter(Boolean).join(" · ");
      const title = h("div", { className: "label" }, h("span", { className: "title", title: slide.title }, slide.title), shared ? shared.badge(slide.slide) : null);
      if (!drawn()) {
        item = h("div", { className: "slide" }, h("div", { className: "frame" },
          h("a", { className: "words", href: alone, title: "Open this slide by itself in the editor", draggable: false }, title, h("span", { className: "text" }, where)), more));
      } else {
        const thumb = h("a", { className: "thumb", href: alone, title: "Open this slide by itself in the editor", draggable: false },
          slidePicture(urls.slideThumb(slide.slide, slide.pic), 480, 270, (image) => image.replaceWith(h("span", { className: "thumb-words", "aria-hidden": "true" }, h("b", {}, slide.title)))));
        item = h("div", { className: "slide" + (slide.uses.length ? "" : " unused") }, h("div", { className: "frame" }, thumb, more), title, h("div", { className: "where", title: where }, where));
      }
    } else {
      // The slide's own picture (thumbnail.png in its folder), also for a slide no talk shows; one
      // being drawn answers "not yet", and is asked for again a few times.
      const picture = drawn() ? h("img", { className: "lib-thumb", loading: "lazy", alt: "", width: 96, height: 54, draggable: false }) : null;
      if (picture) core.pictures.load(picture, urls.slideThumb(slide.slide, slide.pic), () => picture.remove());
      // (One grey line under the name where the page is narrow: when it changed, its folder and where it is used; the columns elsewhere.)
      const sub = [slideMs(slide) ? `Changed ${slideWhen(slide, true)}` : "", place, usedIn].filter(Boolean).join(" · ");
      item = h("tr", { className: "lib" + (slide.uses.length ? "" : " unused") },
        h("td", { className: "lib-pic" }, picture),
        // (Its folder's path and its id only in the tooltip: library audit, small fix on jargon.)
        h("td", { className: "row-name" }, h("div", { className: "row-title" }, h("a", { className: "title", href: alone, draggable: false, title: `Open this slide by itself in the editor\nIts folder: slides/${folderOf(slide)}/` + (slide.id ? `\nIts id: ${slide.id}` : "") }, slide.title),
          slide.manuscript ? h("span", { className: "mark", title: "It has slide notes" }, "slide notes") : null, shared ? shared.badge(slide.slide) : null),
          place ? h("div", { className: "lib-folder", title: `The folder slides/${slide.topic}/` }, folders.icon(), place) : null,
          h("div", { className: "row-sub", title: [slideWhenHint(slide), place, usedIn].filter(Boolean).join("\n") }, sub)),
        h("td", { className: "lib-uses" }, ...(slide.uses.length
          ? slide.uses.flatMap((u, k) => [k ? ", " : "", h("a", { href: urls.editor(u.talk, slide.slide), title: `Open ${u.title} at this slide` }, `${u.title} (${u.n})`)])
          : ["in no presentation"])),
        h("td", { className: "when", title: slideWhenHint(slide) }, slideWhen(slide)),
        h("td", { className: "row-end" }, h("div", { className: "actions" }, more)));
    }
    item.dataset.slide = slide.slide;
    // Dragged onto a folder of the side bar, it moves there; one of several selected takes the others with it.
    if (can && HOSTED && how.drag) {
      item.draggable = true;
      item.addEventListener("dragstart", (event) => {
        const picked = tabs.picked("slides");
        if (!picked.has(slide.slide)) { picked.clear(); picked.add(slide.slide); tabs.paint(); }
        dragged = slidesOf([...picked]);
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", dragged.map((s) => s.title).join("\n"));
        document.body.classList.add("dragging-slides");
      });
      item.addEventListener("dragend", () => { dragged = []; document.body.classList.remove("dragging-slides"); treeEl.querySelectorAll(".tree-row.drop").forEach((c) => c.classList.remove("drop")); });
    }
    // A click selects the slide, a second click opens it by itself (selection, above).
    return tabs.item(item, "slides", slide.slide, () => { location.href = alone; }, more);
  }
  function renderSlides() {
    if (!library) { toolLine(null, null, ""); activeLine(); drawTree(); slidesEl.replaceChildren(h("p", { className: "empty" }, "Reading the library…")); return; }
    const words = scoped ? wordsOf() : [];
    if (words.length && hits.q !== query()) { const q = query(); fullText(q).then(() => { if (q === query() && scoped && tabs.now() === "slides") render(); }); }
    // (The browser version: what is known of the slides copied from another library: library/shared.js.)
    const shared = HOSTED ? window.SlideShared : null;
    const names = known(), label = names.label;
    if (view.folder && !folderList().some((f) => f.folder === view.folder)) view.folder = undefined;  // (a folder that is gone: all slides)
    const context = { borrowed: shared ? shared.stateOf : null, twice: filters.twice(library) };
    const shown = filters.sorted(library.filter((s) => filters.test(s, view, context) && slideMatches(words, label)(s)), view.sort);
    // (Duplicates: the slides that are the same stand side by side, each group under a line of its own.)
    const groups = view.dup ? [...new Set(shown.map((s) => s.same))].map((same) => shown.filter((s) => s.same === same)) : [shown];
    tabs.listed("slides", groups.flat().map((s) => s.slide));
    const grid = tabs.as("slides") === "grid", can = !readOnly();
    toolLine(slideSort(), slideCount(shown.length), "slides", { folder: folderButton(names), filter: filterButton() });
    const narrowed = filters.active(view) || words.length;
    // (Check now stands with the chips while "From another library" is on; Clear filters is the line's last.)
    activeLine(filterChips(), [view.from && shared ? shared.checker() : null,
      button("Clear filters", "Show every slide" + (view.folder === undefined ? "" : " of this folder") + " again", () => clearFilters(".tool-filter"), "link-button filter-clear")],
    toolsEl.querySelector(".filter-count").textContent);
    drawTree();
    if (!shown.length) {
      slidesEl.replaceChildren(h("p", { className: "empty" }, !library.length ? "The library has no slides yet. A new presentation starts with one."
        : narrowed ? "No slide matches. " : view.folder === "" ? "Every slide is in a folder." : "This folder is empty. Select slides and choose “Move to folder…”, or drag them onto it.",
      narrowed && library.length ? button("Clear filters", "", () => clearFilters(".tool-filter"), "link-button") : null));
      tabs.paint();
      if (panel) panel.draw();
      return;
    }
    const one = (slide) => slideItem(slide, { grid, names, all: view.folder === undefined, drag: true });
    // The list's headings; a click on one orders the list by it (the same orders as the line of tools has).
    const heading = () => h("thead", {}, h("tr", {}, h("th", { className: "lib-pic" }), ...[["name", "Name"], ["used", "Used in"], ["changed", "Changed"]].map(([key, label]) => {
      const th = h("th", { className: view.sort === key ? "sorted" + (key === "name" ? " up" : "") : "", tabIndex: 0, title: "Sort by this" }, label);
      th.addEventListener("click", () => setView({ sort: key }));
      th.addEventListener("keydown", (event) => { if (event.key === "Enter") setView({ sort: key }); });
      return th;
    }), h("th", {})));
    const listOf = (slides) => (grid ? h("div", { className: drawn() ? "slides" : "slides words-view" }, ...slides.map(one)) : h("table", { className: "talks library" }, heading(), h("tbody", {}, ...slides.map(one))));
    slidesEl.replaceChildren(...groups.flatMap((slides) => {
      if (!view.dup) return [listOf(slides)];
      const all = library.filter((s) => s.same === slides[0].same);
      const keep = can && HOSTED ? button("Keep one…", "Choose which one stays: the presentations that show the others show it instead, and the others are deleted", () => keepOne(all), "button small dup-keep") : null;
      return [h("h2", { className: "part dup-group" }, h("span", {}, `The same slide ${all.length} times`), h("small", {}, ` “${slides[0].title}” `), keep), listOf(slides)];
    }));
    tabs.paint();
    if (panel) panel.draw();
    // The editor's "Show in the library": that slide selected and in view, once.
    if (shownOnce) {
      const slide = library.find((s) => s.id === shownOnce || s.slide === shownOnce);
      shownOnce = "";
      if (slide && shown.includes(slide)) {
        tabs.picked("slides").clear(); tabs.picked("slides").add(slide.slide); tabs.paint();
        slidesEl.querySelector(`.pickable[data-key="${CSS.escape(slide.slide)}"]`)?.scrollIntoView({ block: "center" });
      }
    }
  }
  // ---------------------------------------------------------------- the four tabs (tab.js)
  // Every section has the same top bar (Benjamin, 2026-12-04; one search over everything, 2026-12-29): the search
  // field finds presentations, slides, layouts and themes whatever section is open; what New makes is newMenu's, below.
  const libraryName = () => (HOSTED && libraryWhere.name) || "the library";
  const SEARCH = ["Search presentations, slides…", () => `Search presentations, slides, layouts and themes in ${libraryName()}`];
  tabs.define({ id: "talks", title: "Presentations", hosts: [talksEl, foundEl], noun: ["presentation", "presentations"], address: () => searchAddress(),
    views: { key: "library.view", fallback: "grid", label: "Show the presentations as", grid: ["Grid", "A card with a picture of slide 1 for each presentation"],
      list: ["List", "One line for each presentation, sorted by the column you click"] },
    search: SEARCH, make: ["presentation", "Make a new presentation and put it together from slides you have", () => newTalk()],
    show: () => render(), filter: () => searched(), actions: talkActions, remove: (keys) => deleteTalks(talksOf(keys)) });
  tabs.define({ id: "slides", title: "Slides", hosts: [slidesEl], noun: ["slide", "slides"], address: slidesAddress,
    views: { key: "library.slides_view", fallback: "list", label: "Show the slides as", grid: ["Grid", "A picture of each slide"],
      list: ["List", "One line for each slide, with the presentations that show it"] },
    search: SEARCH, make: ["slide", "Make a slide on its own in the library and open it in the editor; add it to presentations later", () => newSlide(view.folder || "")],
    show: () => { if (!library && talks.length) readLibrary(); render(); }, filter: () => searched(), actions: slideActions, remove: (keys) => slideAction("delete", slidesOf(keys)) });
  // Themes and Layouts are looks.js, fetched when one of them is first opened.
  for (const [id, kind, hint] of [["layouts", "layout", "Make a layout of the library's own and open it in the editor on a test slide"],
    ["themes", "theme", "Make a theme of the library's own, starting as a copy of the default theme, and open it in the editor"]]) {
    tabs.define({ id, title: id[0].toUpperCase() + id.slice(1), hosts: [looksEl], noun: [kind, id], search: SEARCH, address: () => searchAddress(),
      make: [kind, hint, () => looksScript().then(() => window.SlideLooks.make(kind))],
      show: () => {
        toolLine(null, null, "");
        render();
        looksScript().then(() => window.SlideLooks.show(kind, looksEl)).then(() => window.SlideLooks.filter(scoped ? query() : ""),
          (error) => looksEl.replaceChildren(h("p", { className: "empty" }, error.message)));
      },
      filter: () => searched(), actions: (keys) => window.SlideLooks.actions(keys, kind) });
  }

  // ---------------------------------------------------------------- the search over everything (2026-12-29)
  // The field's words changed (tab.js, after a short pause; Esc empties it): the results over the whole library, or,
  // emptied, the section as it was. The address keeps the words ("#slides?search=gripper"), so a reload does too.
  function searched() {
    scoped = false;
    tabs.address();
    render();
  }
  tabs.hooks.search = searched;
  // The results: under a small heading each, the presentations, slides, layouts and themes the words find (only the
  // kinds with any), the first few of each as that section's own lines or tiles, with their ⋯ menus and selection;
  // "Show all N in Slides" opens that section narrowed by the same words. Each kind is found as its own section finds
  // it: a presentation by its title, sections and meta; a slide by its name, folder and uses, and by its words and
  // notes (the server's index); a layout or theme by its name (the picker's own narrowing). A section's own folder
  // and filters do not count here.
  const MOST = 6;
  async function results() {
    const q = query(), words = wordsOf(), mine = asked += 1;
    toolLine(null, null, "");
    activeLine();
    drawTree();
    if (!resultsEl.firstChild) resultsEl.replaceChildren(h("p", { className: "empty" }, "Searching…"));
    await Promise.all([fullText(q), library ? null : fetchLibrary(), looksScript().catch(() => null)]);
    if (mine !== asked || q !== query() || !everywhere()) return; // (a later letter was typed meanwhile)
    const names = known();
    const foundTalks = sortTalks(talks.filter(talkMatches(words)));
    const foundSlides = filters.sorted((library || []).filter(slideMatches(words, names.label)), view.sort);
    tabs.listed("talks", foundTalks.slice(0, MOST).map((t) => t.name));
    tabs.listed("slides", foundSlides.slice(0, MOST).map((s) => s.slide));
    const looks = {};
    for (const kind of ["layout", "theme"]) {
      const el = h("div", {});
      looks[kind] = { el, n: window.SlideLooks ? await window.SlideLooks.found(kind, el, q, MOST).catch(() => 0) : 0 };
    }
    if (mine !== asked || q !== query() || !everywhere()) return;
    const group = (id, title, n, list) => (n ? [h("section", { className: "found-group", ariaLabel: title }, h("h2", { className: "part" }, title, h("span", { className: "part-n" }, String(n))), list,
      n > MOST ? button(`Show all ${n} in ${title}`, `Open ${title} with only what “${q}” finds`, () => showAll(id), "link-button found-all") : null)] : []);
    const parts = [
      ...group("talks", "Presentations", foundTalks.length, h("table", { className: "talks" }, h("tbody", {}, ...foundTalks.slice(0, MOST).flatMap((t) => talkRow(t, false))))),
      ...group("slides", "Slides", foundSlides.length, h("table", { className: "talks library" }, h("tbody", {}, ...foundSlides.slice(0, MOST).map((s) => slideItem(s, { grid: false, names, all: true }))))),
      ...group("layouts", "Layouts", looks.layout.n, looks.layout.el), ...group("themes", "Themes", looks.theme.n, looks.theme.el)];
    resultsEl.replaceChildren(...(parts.length ? parts : [h("p", { className: "empty", id: "found-count" }, `Nothing in ${libraryName()} has “${q}”.`)]));
    tabs.paint();
  }
  // "Show all N in Slides": that section, every folder and no filter, narrowed by the search's words.
  function showAll(id) {
    scoped = true;
    if (id === "slides") view = { ...filters.blank(), sort: view.sort };
    tabs.show(id);
    window.scrollTo(0, 0);
  }

  // The first run: no library of one's own is set. A welcome above the list offers one (a folder,
  // ~/slides proposed, a git repository when git is there, with the examples), made by the server
  // and opened from then on. In a clone the tool's own demo may be looked at first ("Not now", kept
  // for this browser); an installed package's folder is not to be written to, so there it is the only way on.
  // The mark's animation above the welcome and the empty library's start: made once, so it plays once
  // however often the list is drawn again (docs/DESIGN-LANGUAGE.md, Logo).
  let animatedMark = null;
  function startMark() {
    animatedMark = animatedMark || h("div", { className: "start-mark" }, core.icons.animated(72));
    return animatedMark;
  }
  // The browser version (sw.js says where it is hosted). Its welcome is drawn before the first answer, which on a
  // first visit waits for the examples to be fetched: nothing here says a library was made on this device yet.
  const HOSTED = typeof window.SLIDE_BASE === "string";
  const early = () => { if (HOSTED && !local.get("library:made", false) && !document.querySelector(".first-run")) firstRunBrowser({ offer: "/lib/slides" }); };
  // How the open library is backed up (GET /api/sync/brief, asked again every minute while the page shows), said where
  // the library is (Benjamin, 2026-12-29: it is the library that is backed up, not the account): a mark on its tab,
  // the first block of its tab's menu (library/shared.js), and one quiet line at the end of the row of tabs (on a
  // phone only while something needs doing). One kept on this device only says so, with the way to a copy on GitHub
  // (core/backup.js's dialog); one that has a copy says where and since when, what waits and when it goes, or what
  // went wrong with a way to try again.
  let backUpTimer = 0, backUpWhere = null;
  async function backUp(where = backUpWhere) {
    backUpWhere = where;
    const brief = await get("/api/sync/brief").catch(() => null);
    document.querySelector(".backup-offer")?.remove();
    account();  // (a key saved or a sign-in ended since: the circle at the top right follows)
    if (!brief) { window.SlideShared.backup(null); return; }
    const line = h("span", { className: "backup-offer" });
    const again = async () => { line.textContent = "Trying again…"; await post("/api/sync/now", {}).catch(() => null); backUp(); };
    const repo = brief.repo ? h("a", { href: "https://github.com/" + brief.repo, target: "_blank", rel: "noopener noreferrer", title: "Open it on GitHub" }, brief.repo) : "GitHub";
    // mark: the tab's picture; said: the line's words (with the link); words: the same as plain text; act: [label, hint, run].
    // tip: the whole of it in a few words, after the library's name in its tab's tooltip ("slides — backed up to ada/slides on GitHub").
    const there = brief.repo ? `${brief.repo} on GitHub` : "GitHub";
    let mark = "cloud-ok", attention = false, said = [], act = null, tip = "";
    if (!brief.upstream) {
      mark = "device"; said = ["On this device only"]; tip = "on this device only";
      act = ["Back up to GitHub…", "Keep a copy of the library in a GitHub repository, so it is safe and other devices can get it",
        () => core.backUp({ name: where && where.name, path: where && where.path, done: () => backUp() })];
    } else if (brief.gone) {
      // (The account it was backed up through was taken off this device: nothing is sent as another account by itself.)
      mark = "cloud-warn"; attention = true; said = ["Needs connecting again"]; tip = `the account it is backed up through is no longer on this device: the backup to ${there} waits until one is chosen`;
      act = ["Connect again…", "Choose the account this library is backed up through, or add it again", () => window.SlideShared.useAccount("", () => backUp())];
    } else if (brief.signed_out) {
      mark = "cloud-warn"; attention = true; said = ["Signed out of GitHub"]; tip = `signed out of GitHub: the backup to ${there} waits until you sign in again`;
      act = ["Sign in again", "Syncing waits until you do; your library is safe on this device",
        () => core.backupModule().then((kit) => kit.signInNow({ then: "sync" })).then((went) => { if (!went) core.openHistory(); })];
    } else if (brief.paused) {
      mark = "cloud-warn"; attention = true; said = ["Backup paused: the copy on GitHub changed the same lines"]; tip = `the backup to ${there} is paused: the copy there changed the same lines`;
      act = ["Choose which to keep", "Version history lists the files, with keep mine or take theirs for each", () => core.openHistory()];
    } else if (brief.problem) {
      mark = "cloud-warn"; attention = true; said = ["Backup failed: " + brief.problem.replace(/\.$/, "")]; tip = `the backup to ${there} failed: ${brief.problem.replace(/\.$/, "")}`;
      act = ["Try again", "Bring in what GitHub has, then send what it lacks", again];
    } else if (brief.ahead) {
      mark = "cloud-up"; said = ["Backed up to ", repo, ` · ${core.unsent(brief)}`]; tip = `backed up to ${there} · ${core.unsent(brief)}`;
      act = ["Send now", "Send them to GitHub now" + (brief.auto ? " (they go by themselves a minute after your last change)" : ""), again];
    } else {
      said = ["Backed up to ", repo, ` · ${core.ago(brief.synced)}`]; tip = `backed up to ${there} · ${core.ago(brief.synced)}`;
    }
    line.append(...said, ...(act ? [" · ", button(act[0], act[1], act[2], "link-button")] : []));
    line.classList.toggle("attention", attention);
    document.getElementById("libs").append(line);
    // (In the tab's menu: which account it goes through, and with several accounts the way to another.)
    const through = brief.upstream && !brief.gone && (brief.as_name || brief.as) ? ` · as ${brief.as || brief.as_name}` : "";
    window.SlideShared.backup({ mark, attention, tip, words: line.textContent.split(" · ").slice(0, act ? -1 : undefined).join(" · ") + through,
      entries: [...(act ? [{ label: act[0], tip: act[1], run: act[2] }] : []),
        ...(brief.upstream && !brief.gone && brief.accounts > 1 ? [{ label: "Use another account…", tip: "Back this library up through another of the accounts on this device", run: () => window.SlideShared.useAccount(brief.account, () => backUp()) }] : []),
        ...(brief.upstream && brief.repo ? [{ label: `Open ${brief.repo} on GitHub`, tip: "The repository that holds the copy, in a new tab", run: () => window.open("https://github.com/" + brief.repo, "_blank", "noopener") }] : [])] });
    clearInterval(backUpTimer);
    // (Every ten seconds while versions wait: asking is what lets the worker send them, and the line follows.)
    backUpTimer = setInterval(() => { if (!document.hidden && !document.querySelector("dialog[open], .sd-menu")) backUp(); }, brief && brief.ahead > 0 ? 10000 : 60000);
  }
  function firstRun(where) {
    if (HOSTED) local.set("library:made", !where.first);
    if (where.first && where.browser && document.querySelector(".first-run")) return;  // (drawn early: left as it is, with what is typed in it)
    document.querySelector(".first-run")?.remove();
    document.body.classList.toggle("first-visit", !!(where.first && where.browser));
    if (HOSTED && where.own) backUp(where);
    if (!where.first || (where.demo && remembered("first-run-later", false))) return;
    if (where.browser) return firstRunBrowser(where);
    const path = h("input", { type: "text", value: where.offer, spellcheck: false, ariaLabel: "Folder for your library",
      title: "Any folder outside the tool's own; it is made if it is not there" });
    const examples = h("input", { type: "checkbox", checked: true });
    const said = h("p", { className: "hint" }, where.git
      ? "It is a folder of plain files and a git repository of its own, so every change is kept as a version."
      : "git is not installed, so the library keeps no versions until it is (the tool works without it).");
    // Pictures of slides need a browser; where none is installed, one may be downloaded (off by default).
    const chromium = where.chromium ? h("input", { type: "checkbox", checked: false }) : null;
    const make = button("Make my library", "", async () => {
      make.disabled = true;
      try {
        const answer = await post("/api/library/init", { path: path.value, examples: examples.checked, ...(chromium ? { chromium: chromium.checked } : {}) });
        location.href = answer.open ? urls.editor(answer.open) : location.pathname;
      } catch (error) {
        make.disabled = false;
        toast(["Could not make the library: " + error.message], true);
      }
    }, "button primary");
    const parts = [
      startMark(), h("h2", {}, `Welcome to ${core.product}`),
      h("p", {}, "Your slides and presentations live in a library: a folder of your own, outside the tool, so removing the tool never removes them."),
      h("div", { className: "first-run-row" }, h("label", {}, "Folder ", path), make),
      h("label", { className: "first-run-check", title: "A short presentation on why to use this tool, and a tutorial: both made with it, to read, present, change and take slides from" },
        examples, " With the examples (the pitch and the tutorial)"),
      chromium && h("label", { className: "first-run-check first-run-browser", title: "No Chrome, Chromium or Edge was found here, so slides are shown live or by their title. A private Chromium, used only by this tool for pictures of slides, the PDF and an export's filmstrip, is downloaded in the background; ./install --chromium does the same later." },
        chromium, ` Download a private browser for slide pictures (about ${where.chromium.mb} MB)`),
      said].filter(Boolean);
    if (where.demo) {
      parts[2].append(button("Not now", "Look around the tool's own demo first; ./slide library init makes the library later", () => { remember("first-run-later", true); firstRun(where); }, "button"));
    }
    talksEl.before(h("section", { className: "first-run", ariaLabel: "Make your library" }, ...parts));
  }

  // The browser version's welcome: one choice, no folder to name (the library is kept in the browser). It is the
  // component that adds a library (library/shared.js, adder), which the library's name opens in a dialog later.
  function firstRunBrowser() {
    window.SlideShared.welcome(startMark(), talksEl);
  }

  // The demo's way to a library of one's own (newcomer audit item 20): the welcome's form, brought
  // back where "Not now" put it away; where the server offers no welcome, the command it runs.
  function makeOwn(where) {
    return button("Make my own library…", "A folder of your own for your slides and presentations, outside the tool (./slide library init does the same)", () => {
      remember("first-run-later", false);
      if (where.first) { firstRun(where); document.querySelector(".first-run input")?.focus(); }
      else toast(["In a terminal: ", h("code", {}, "./slide library init"), " makes your library and opens it from then on."]);
    }, "make-own");
  }

  // Fonts…, under the sections: the one Fonts window (core/fonts.js), as the editor's More fonts… opens it.
  const openFonts = () => core.fontsWindow({ toast: (text, bad) => toast([text], bad) });
  document.getElementById("fonts-open").addEventListener("click", openFonts);

  // Several libraries: a panel beside this one (library/libraries.js, fetched on first use). The open library's menu
  // (its tab) shows and hides it; this button is what libraries.js marks as on, and is not on the page itself.
  const librariesButton = h("button", { type: "button", id: "libraries" });
  let librariesReady = null;
  librariesButton.addEventListener("click", async () => {
    librariesReady = librariesReady || core.load("/library/libraries.js").catch(() => { throw new Error("could not load libraries.js"); });
    try {
      await librariesReady;
      window.SlideLibraries.toggle();
    } catch (error) {
      toast([error.message], true);
    }
  });
  // Send feedback… (core/feedback.js): a new issue on the tool's GitHub repository, its questions and the version, browser and page filled in.
  const sendFeedback = () => { if (window.SlideFeedback) window.SlideFeedback.open({ page: "library" }); };
  document.getElementById("feedback").addEventListener("click", sendFeedback);
  // What the list shows: the two switches, kept as preferences (the options button's menu, the ☰ menu).
  function setThumbs(on) { thumbsEl.checked = on; core.choose("library.thumbnails", on); render(); }
  function setArchived(on) { archivedEl.checked = on; core.choose("library.archived", on); render(); }

  // ---------------------------------------------------------------- New: the + button
  // One button makes new things (2026-12-29): "+ New" at the top of the side bar, with a menu of everything that can
  // be made; on a phone one "+" at the bottom right, which makes what the section lists: a presentation at once
  // (straight into the editor), under Slides a small menu (slide, folder), a layout or a theme.
  const newEl = document.getElementById("new"), fabEl = document.getElementById("fab");
  const newRows = () => {
    const can = !readOnly() && !libraryWhere.readonly, foldersToo = HOSTED && can;
    return [
      { label: "New presentation", tip: tabs.make("talks")[1], run: () => newTalk() },
      { label: "New slide…", tip: tabs.make("slides")[1], run: () => newSlide(tabs.now() === "slides" ? view.folder || "" : "") },
      ...(foldersToo ? [{ label: "New folder…", tip: "A folder of your own for slides", run: () => { if (tabs.now() !== "slides") tabs.show("slides"); folderAction("new"); } }] : []),
      "-",
      { label: "New layout…", tip: tabs.make("layouts")[1], run: () => tabs.make("layouts")[2]() },
      { label: "New theme…", tip: tabs.make("themes")[1], run: () => tabs.make("themes")[2]() },
      "-",
      { label: "Import presentation…", tip: "A PowerPoint (.pptx) or Beamer (.tex) file as a new presentation in this library; Google Slides through a .pptx; what could not be carried is said after", run: importNow }];
  };
  newEl.addEventListener("click", () => window.SlideMenu.open(newEl, newRows(), { gap: 4, focus: true, label: "New" }));
  fabEl.addEventListener("click", () => {
    const now = tabs.now();
    if (now === "talks") return newTalk();
    if (now === "slides" && HOSTED && !readOnly()) return window.SlideMenu.open(fabEl, newRows().slice(1, 3), { gap: 8, end: true, focus: true, label: "New" });
    return tabs.make(now)[2]();
  });
  // As a section opens: what the + at the bottom right makes there, in its name and tooltip.
  tabs.hooks.shown = (id) => {
    document.body.classList.toggle("no-talks", id === "talks" && !talks.length);
    if (id !== "slides") drawTree();
    const what = { talks: "New presentation", slides: "New slide or folder", layouts: "New layout", themes: "New theme" }[id];
    fabEl.title = what;
    fabEl.setAttribute("aria-label", what);
    if (id === "slides") fabEl.setAttribute("aria-haspopup", "menu"); else fabEl.removeAttribute("aria-haspopup");
  };

  // ---------------------------------------------------------------- the top bar
  // ☰ (a phone, where the side bar is the bar of sections at the bottom): what the list shows, Import, Fonts, Version
  // history, Preferences, Help and Send feedback. Wider, these are the options button, + New, the side bar and the
  // buttons at the top right.
  const menuEl = document.getElementById("menu");
  menuEl.addEventListener("click", () => window.SlideMenu.open(menuEl, [
    { heading: core.product },
    ...(viewEntries().length ? [{ heading: "Show" }, ...viewEntries(), "-"] : []),
    ...(readOnly() || libraryWhere.readonly ? [] : [{ label: "Import presentation…", tip: "A PowerPoint (.pptx) or Beamer (.tex) file as a new presentation in this library", run: importNow }]),
    { label: "Fonts…", tip: "Every font there is; get one from Google Fonts", run: openFonts },
    "-",
    { label: "Version history…", tip: "The library's versions, and syncing", run: () => core.openHistory() },
    { label: "Preferences…", tip: "Colours, fonts, size, keys", run: () => core.openPrefs(menuEl) },
    { label: "Help: what is where", run: () => core.coach.toggle("library") },
    { label: "Send feedback…", tip: "Report a problem or an idea (opens GitHub; you need a GitHub account)", run: sendFeedback },
  ], { gap: 4, focus: true, label: "Menu" }));
  // The circle at the top right is the accounts on this device (2026-12-30; a library's backup is on its tab): each
  // connected account as a row (its initial, its name, the service and host, "key" where it is one, and that it needs
  // signing in again), with what can be done with it; then Add an account…. With none: a person, and Add an
  // account…. What was known at the last visit is drawn first.
  const topTools = document.getElementById("top-tools");
  function drawAccount(hub) {
    const was = document.getElementById("account");
    if (!hub || !Array.isArray(hub.accounts)) { was?.remove(); return; }
    const list = hub.accounts, first = list[0], named = (a) => a.name || a.login || (a.kind === "key" ? `A key ending in …${a.ending}` : "An account");
    const out = list.filter((a) => a.signed_out);
    const words = !list.length ? "No account connected"
      : list.length > 1 ? `${list.length} accounts: ${list.map(named).join(", ")}` + (out.length ? ` (${out.map(named).join(", ")}: sign in again)` : "")
        : first.signed_out ? `Signed out of ${first.label}` : first.kind === "app" ? `Signed in to ${first.label} as ${named(first)}` : `A ${first.label} key ending in …${first.ending} is saved on this device`;
    const initial = (a) => h("span", { className: "account-initial", ariaHidden: "true" }, named(a).trim()[0].toUpperCase());
    const b = h("button", { type: "button", id: "account", className: "account", title: words, ariaLabel: "Accounts: " + words },
      first && (first.name || first.login) ? initial(first) : icon("person", 18),
      out.length ? h("span", { className: "account-dot", ariaHidden: "true" }) : null);
    b.setAttribute("aria-haspopup", "menu");
    const manage = (hub.signin && hub.signin.manage) || "https://github.com/settings/installations";
    const remove = async (a) => {
      try { await post("/api/accounts/remove", { id: a.id }); toast([a.kind === "app" ? `Signed out of ${a.label} on this device: ${named(a)}.` : `The key ending in …${a.ending} is removed from this device.`]); }
      catch (error) { toast([error.message], true); }
      account(); backUp();
    };
    const row = (a) => ({ label: named(a), id: "account-" + a.id,
      note: [a.label, a.host, a.kind === "key" ? (a.ending && (a.name || a.login) ? `key …${a.ending}` : "key") : "", a.signed_out ? "sign in again" : ""].filter(Boolean).join(" · "),
      card: h("span", { className: "account account-card" + (a.signed_out ? " out" : "") }, initial(a)),
      tip: a.signed_out ? "Its sign-in ended: sign in again to go on backing up through it" : "",
      sub: [
        ...(a.signed_out && a.kind === "app" ? [{ label: "Sign in again", tip: "Goes to GitHub and comes back here", run: () => core.backupModule().then((kit) => kit.signInNow({ then: "sync", another: list.length > 1 })) }] : []),
        ...(a.kind === "app" ? [{ label: `Manage on ${a.label}…`, tip: "Which repositories the tool may use, and removing it from your account: GitHub → Settings → Applications", run: () => window.open(manage, "_blank", "noopener") }]
          : [{ label: "Use on another device…", tip: "A code or a link that carries this key to another device", run: async () => { await core.load("/core/history.css"); window.SlideOtherDevice.share("", a.id); } },
            { label: `Your keys on ${a.label}…`, tip: "Which repositories a key covers, and when it runs out", run: () => core.backupModule().then((kit) => window.open(kit.keysUrl, "_blank", "noopener")) }]),
        { label: a.kind === "app" ? "Sign out" : "Remove from this device", tip: "It leaves this device; nothing changes on GitHub. Libraries backed up through it keep their place there and wait until it is connected again", run: () => remove(a) }] });
    b.addEventListener("click", () => window.SlideMenu.open(b, [{ heading: list.length ? "Accounts on this device" : words }, ...list.map(row), ...(list.length ? ["-"] : []),
      { label: "Add an account…", id: "account-add", tip: "Continue with GitHub, or use a key", run: () => window.SlideShared.addAccount() },
    ], { end: true, gap: 4, focus: true, label: "Accounts" }));
    if (was) was.replaceWith(b); else topTools.append(b);
  }
  async function account() {
    if (!HOSTED) return;
    const hub = await get("/api/accounts").catch(() => null);
    if (!hub) return;
    const kept = { accounts: (hub.accounts || []).map((a) => ({ id: a.id, service: a.service, host: a.host, label: a.label, kind: a.kind, ending: a.ending, name: a.name, login: a.login, signed_out: !!a.signed_out })), signin: hub.signin ? { manage: hub.signin.manage } : null };
    remember("account", kept);
    drawAccount(kept);
  }
  if (HOSTED) window.addEventListener("slidekit:accounts", () => { account(); if (window.SlideShared.welcoming()) window.SlideShared.card().refresh(); });
  // A phone's keyboard: the bar of sections and the + leave while it is up (the part of the window seen shrinks:
  // visualViewport, as the editor's phone.js reads it), so neither sits on the keyboard.
  const keyboardUp = () => {
    const vv = window.visualViewport, a = document.activeElement, typing = !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !/^(checkbox|radio|button)$/.test(a.type);
    const covered = vv && Math.abs(vv.scale - 1) < 0.01 ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    const up = covered > 120 || (typing && matchMedia("(pointer: coarse) and (max-width: 599px)").matches);
    if (document.body.classList.contains("keys-up") !== up) document.body.classList.toggle("keys-up", up);
  };
  if (window.visualViewport) { window.visualViewport.addEventListener("resize", keyboardUp); window.visualViewport.addEventListener("scroll", keyboardUp); }
  document.addEventListener("focusin", keyboardUp);
  document.addEventListener("focusout", () => setTimeout(keyboardUp, 0));
  window.SlideLibraryPage = { toast, ask, reload: () => load(), switched, redraw: () => render(), showSlides: (change) => { searchEl.value = ""; scoped = false; view = { ...filters.blank(), ...change }; tabs.show("slides"); }, button: librariesButton, makeOwn: () => makeOwn(libraryWhere) };

  // Another library was opened from its tab: everything this page holds of the old one is let go and read again,
  // the page itself staying (no reload, so nothing flashes). What cannot be read again in place reloads the page.
  async function switched(path) {
    try {
      // What this page last saw of that library is shown at once; what it holds now follows.
      const kept = seenBy[path] || { answer: core.local.get("library:seen:" + path, null) };
      if (kept && kept.answer && kept.answer.presentations) { open = ""; searchEl.value = ""; scoped = false; view = { ...filters.blank() }; await load(kept.answer); }
      open = ""; searchEl.value = ""; scoped = false; view = { ...filters.blank() };
      themeCards = null;
      if (window.SlideLooks && window.SlideLooks.forget) window.SlideLooks.forget();
      history.replaceState(null, "", location.pathname + "#" + tabs.now());
      await load();
      startStrip(true);
      tabs.show(tabs.now());
    } catch (error) { location.reload(); }
  }
  const seenBy = {}; // by a library's path: its last answers ({answer, slides}), shown at once when its tab is opened again
  async function load(seen) {
    try {
      const answer = seen || await get("/api/presentations");
      if (!seen && answer.library && answer.library.path) {
        (seenBy[answer.library.path] = seenBy[answer.library.path] || {}).answer = answer;
        try { core.local.set("library:seen:" + answer.library.path, answer); } catch (error) { /* too large to keep: only this visit remembers it */ }
      }
      talks = answer.presentations;
      pictures = answer.pictures !== false;
      core.pictures.told(answer.pictures, answer.pictures_by); // (null while the server is still finding out; by "page": this page draws them)
      notices(answer.notices);
      // Which library is open: a folder of its own, or the demo that comes with the tool.
      const where = libraryWhere = answer.library || {};
      const whereEl = document.getElementById("where");
      // A library of a format this tool does not change (SPEC §1): read, presented and exported, never changed; the server refuses every write.
      // An older one (or one whose library.json does not say) is brought up with ./slide migrate; a newer one needs a newer tool.
      whereEl.replaceChildren(...(where.format ? [`Library: ${where.path} `, h("span", { className: "badge", title: where.format.charAt(0).toUpperCase() + where.format.slice(1) },
          where.formatAge === "newer" ? "read only: a newer format" : "read only: an older format, see ./slide migrate")]
        : where.own ? [`Library: ${where.path}`]
        : where.readonly ? ["Library: ", h("span", { className: "badge", title: "The examples that come with the installed tool: to read, present and export, never changed. Make a library of your own to change them (the welcome above)" }, "the tool's examples, read only")]
        : where.examples ? ["Library: ", h("span", { className: "badge", title: "The examples that come with the tool, in its own folder: what you change here changes the tool's repository" }, "tool's own examples")]
          : ["Demo library ", makeOwn(where)]));
      // The browser version: the libraries are the row of tabs (library/shared.js), the open one with what is known of an added one.
      if (HOSTED) window.SlideShared.at(where); // (which library this is, for "Copy to…": known before the list of libraries is asked for)
      if (HOSTED && where.own && where.name) { window.SlideShared.tabs(where); if (!where.format) whereEl.replaceChildren(); }
      whereEl.hidden = !whereEl.childNodes.length;
      tabs.words();
      document.body.classList.toggle("library-readonly", !!(HOSTED && where.shared && where.shared.readonly));
      if (where.format) toast([where.format.charAt(0).toUpperCase() + where.format.slice(1) + "."]);
      firstRun(where);
    } catch (error) {
      talksEl.replaceChildren(h("p", { className: "empty" },
        "The list could not be loaded. This page needs the server that ", h("code", {}, "./run"), " starts."));
      toolLine(null, null, "");
      return;
    }
    for (const name of Object.keys(details)) delete details[name];
    // (On the Slides tab the slides last seen of this library stay up until the new list is there.)
    const before = tabs.now() === "slides" && (seenBy[(libraryWhere || {}).path] || {}).slides;
    library = before ? before.library : null;
    if (before) libraryMore = before.libraryMore;
    libraryReading = null;
    hits = { q: "", keys: null };
    if (tabs.now() === "slides" && !seen) readLibrary();
    // No presentation's slides are unfolded at the start (library audit item 2): the list is the list,
    // and ⋯ → Show its slides unfolds one.
    if (!open || !talks.some((t) => t.name === open)) open = "";
    render();
    if (open) await readOpen();
    if (HOSTED && !seen && !document.body.classList.contains("first-visit")) window.SlideShared.load();  // (the libraries, the borrowed slides: drawn again when they are known)
  }

  // Preferences (core.js: the cog), in the bar's right corner: colours, fonts, size, keys.
  // ? beside the clock and the cog (review question 30): the coach marks, as the key ? and F1 open them.
  const helpButton = button("?", `What is where, and the keys (${core.keys.label("library.help")})`, () => core.coach.toggle("library"), "ui-help");
  helpButton.ariaLabel = "Help: what is where";
  topTools.append(helpButton, core.historyButton(), core.prefsButton());
  if (HOSTED) { drawAccount(remembered("account", null)); account(); }
  // (The address's search: "search=" its results over everything, "q=" one section narrowed by it.)
  if (linked.get("search") || linked.get("q")) { searchEl.value = linked.get("search") || linked.get("q"); scoped = !linked.get("search"); }
  // The mark and the name at the top of the side bar: this library's presentations, with nothing searched.
  brandEl.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || event.button) return;
    event.preventDefault();
    searchEl.value = "";
    scoped = false;
    tabs.show("talks");
  });
  thumbsEl.checked = core.pref("library.thumbnails", true) !== false;
  archivedEl.checked = core.pref("library.archived", false) === true;  // (the Archived section at the bottom open or folded, as left)
  tabs.show(["#slides", "#themes", "#layouts"].includes(location.hash.split("?")[0]) ? location.hash.split("?")[0].slice(1) : "talks");
  // Both switches are preferences: switched in another window or in settings.json, this page follows.
  core.onPrefs(() => {
    const pictures = core.pref("library.thumbnails", true) !== false, shelf = core.pref("library.archived", false) === true;
    if (pictures === thumbsEl.checked && shelf === archivedEl.checked) return;
    thumbsEl.checked = pictures;
    archivedEl.checked = shelf;
    render();
  });
  sayEnded();
  // File → New presentation… in the editor comes here (#new) and opens the dialog.
  if (location.hash === "#new") { history.replaceState(null, "", location.pathname + location.search); newTalk(); }
  // The coach marks (core/coach.js; Editor core's hook, agreed in docs/NEXT.md): ? outlines this
  // page's areas a few at a time, then its keys. Keep the selectors in step when the page changes.
  core.coach.guide("library", {
    title: "The library",
    steps: [
      { title: "Finding things", areas: [{ at: "nav.tabs", say: "Presentations, slides, layouts and themes: everything in this library." },
        { at: ".search-box", say: "Search all of it as you type: presentations, slides, layouts and themes." },
        { at: () => [newEl, fabEl].find((el) => el.getClientRects().length), say: "Start a new presentation, a slide or a folder, or bring a presentation in from PowerPoint, Google Slides or Beamer." },
        { at: "#lib-tabs", say: "Your libraries, each with how it is backed up. The open one's tab has its menu; + adds a library." }] },
      { title: "Your presentations", areas: [
        { at: "#talks", say: "Your presentations. A click selects one, a second click opens it; Shift or Ctrl selects more." },
        { at: "#tools", say: "The order, and a list or a grid; what the list shows. Under Slides: the folders (in the side bar on a computer) and Filter." }] },
      { title: "Versions and settings", areas: [{ at: "header .ui-history", say: "Version history: recent versions, and all of them with syncing." },
        { at: "header .ui-cog", say: "Preferences: colours, fonts, keys." }] },
    ],
    keys: () => [["library.search", "Search the library"], ["library.select-all", "Select everything listed"], ["library.open", "Open the one selected"],
      ["library.delete", "Delete the selected (asks first)"], ["library.help", "What is where, and these keys"]]
      .map(([action, what]) => ({ group: "Library", what, keys: core.keys.label(action) })),
  });
  document.addEventListener("keydown", (event) => {
    if (core.keys.is(event, "library.help") && !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName) && !event.target.isContentEditable && !event.target.closest(".prefs-pop")) { event.preventDefault(); core.coach.toggle("library"); }
  });
  // The editor's files are fetched while the library page is looked at, so its first opening does not wait for them.
  if (HOSTED && navigator.serviceWorker) navigator.serviceWorker.controller?.postMessage("slide-deck:warm");
  early();
  load();
  // GitHub came back from "Sign in with GitHub" (?code=…): the sign-in is finished (core/backup.js, returned) and what
  // was begun goes on: the backup dialog, the library to add, or the sync that waited for it.
  // (`said`: the address's query as the page opened with it; showing a tab has written the address anew by now.)
  if (HOSTED && said.get("code")) {
    const shared = window.SlideShared;
    let last = ["", false];
    // (On a first visit the welcome's card says it, and goes on from there; elsewhere a passing message.)
    if (shared.welcoming()) shared.card().returning();
    core.backupModule().then((kit) => kit.returned((text, bad) => { last = [text, bad]; if (!(shared.welcoming() && shared.card().said(text, bad))) toast([text], bad); }, said)).then((follow) => {
      account();
      if (shared.welcoming()) return shared.card().returned(follow, last[0], last[1]);
      if (!follow) return null;
      if (follow.then === "backup") return core.backUp({ done: () => backUp() });
      if (follow.then === "add") return shared.fromGitHub();
      if (follow.then === "new") return shared.newSynced(follow);
      if (follow.then === "account" || follow.then === "first") return backUp();
      // ("use": the open library is backed up through the account that just signed in.)
      if (follow.then === "use" && follow.account) return post("/api/accounts/use", { account: follow.account }).then(() => post("/api/sync/now", {})).catch(() => null).then(() => backUp());
      return post("/api/sync/now", {}).catch(() => null).then(() => backUp());
    }).catch((error) => toast(["Signing in did not work: " + error.message], true));
  }
})();
