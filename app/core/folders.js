(() => {
  // folders.js: the folders of slides and the slide filters, for every page that shows them (Benjamin, 2026-12-28):
  // the library page's Slides tab, the editor's place line under the slide, its Slide menu and its Reuse dialog.
  // A slide's folder is its id and where it stands in slides/ means nothing to the tool, so the folders are the
  // person's own. One place for: how a folder is named to people (`names`), where a slide is in a few words
  // (`place`), the one folder picker (`pick`, `move`), the questions that make, rename and delete a folder, and what
  // a filter lets through (`filters`: the same rules wherever slides are listed). The server's part is
  // app/server/folders.js.
  if (window.SlideFolders) return;
  const core = window.SlideCore, { get, post, h, button } = core;
  core.load("/core/folders.css");
  const NONE = "Not in a folder";
  const counted = (n, noun = "slide") => `${n} ${noun}${n === 1 ? "" : "s"}`;
  const ICON = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.5 1.6H13c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/></svg>';
  const icon = () => { const s = h("span", { className: "fp-icon" }); s.innerHTML = ICON; return s; };

  // A folder as people read it: "" is "Not in a folder"; one that is a presentation's own (named by its id, from
  // before new slides stood directly in slides/) by that presentation's title (core.js topicNames).
  function names(presentations, folders = []) {
    const known = core.topicNames(presentations, folders.filter(Boolean));
    return { label: (folder) => (folder ? known.label(folder) : NONE), titled: (folder) => !!folder && known.titled(folder), folder: known.folder };
  }
  const namesNow = async (folders) => names(await get("/api/presentations").then((a) => a.presentations, () => []), folders);

  // Where a slide is, short: its folder (as people read it) then its id; one in no folder only its id.
  // file: its key ("Diagrams/cocoa-hub/slide.html"). → { folder, id, label ("Diagrams"), words ("Diagrams / cocoa-hub"), path }.
  function place(file, known) {
    const parts = String(file || "").replace(/\/slide\.html$/, "").split("/"), id = parts.pop() || "", folder = parts.join("/");
    const label = folder ? (known ? known.label(folder) : folder) : "";
    return { folder, id, label, words: label ? `${label} / ${id}` : id, path: `slides/${folder ? folder + "/" : ""}${id}/slide.html` };
  }

  // A folder's name, asked for: New folder… and Rename folder…. What may be in a name is the server's to say
  // (folders.js named); what is plainly wrong is said here, before it is sent.
  const wrongName = (name) => (!name.trim() ? "Give the folder a name." : /[/\\:]/.test(name) ? "A folder's name cannot have / \\ or : in it." : /^[._]/.test(name.trim()) ? "A folder's name cannot start with a dot or an underscore." : "");
  const askName = (title, action, text, value = "") => core.ask({ title, action, text,
    fields: [{ name: "name", label: "Name", value, hint: "Your own words: letters, digits and spaces" }], check: (v) => wrongName(v.name) }).then((got) => (got ? got.name : null));

  // The one folder picker: "Not in a folder", every folder with how many slides it holds, and New folder…, which
  // asks for its name in the same dialog. how: { title, text, current (the folder they are all in, undefined when they
  // are in several) }. Resolves to { to } (a folder, "" for none, or a new one's name) or null.
  async function pick({ title = "Move to folder", text = "", current } = {}) {
    let listed;
    try { listed = await get("/api/folders"); } catch (error) { listed = { folders: [], top: 0 }; }
    const known = await namesNow(listed.folders.map((f) => f.folder));
    return new Promise((resolve) => {
      const dialog = h("dialog", { className: "core-ask other-ask library-ask folder-pick" });
      let answer = null;
      const close = () => { dialog.close(); dialog.remove(); resolve(answer); };
      const row = (folder, label, count) => {
        const here = folder === current;
        const b = h("button", { type: "button", className: "fp-row" + (here ? " here" : ""), disabled: here, title: here ? "It is here now" : folder ? `Move to ${label}` : "Out of every folder: directly in the library" },
          folder ? icon() : h("span", { className: "fp-icon" }), h("span", { className: "fp-name" }, label), h("span", { className: "fp-count" }, here ? "here now" : String(count)));
        b.dataset.folder = folder;
        b.addEventListener("click", () => { answer = { to: folder }; close(); });
        return b;
      };
      const list = h("div", { className: "fp-list" }, row("", NONE, listed.top), ...listed.folders.map((f) => row(f.folder, known.label(f.folder), f.count)));
      // New folder…: the row becomes a field; Enter (or the button) makes the folder and moves there.
      const field = h("input", { type: "text", className: "fp-new-name", placeholder: "The new folder's name", autocomplete: "off", spellcheck: false, ariaLabel: "The new folder's name" });
      const said = h("p", { className: "core-ask-error", hidden: true });
      const make = h("button", { type: "submit", className: "button primary" }, "Create and move");
      const form = h("form", { className: "fp-new", hidden: true }, field, make);
      const fresh = h("button", { type: "button", className: "fp-row fp-add", title: "A new folder, and move there" }, h("span", { className: "fp-icon" }, "+"), h("span", { className: "fp-name" }, "New folder…"));
      fresh.addEventListener("click", () => { fresh.hidden = true; form.hidden = false; field.focus(); });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const name = field.value.replace(/\s+/g, " ").trim(), wrong = wrongName(name)
          || (listed.folders.some((f) => f.folder.toLowerCase() === name.toLowerCase()) ? `There is a folder called ${name} already: choose it in the list.` : "");
        if (wrong) { said.textContent = wrong; said.hidden = false; field.focus(); return; }
        answer = { to: name, fresh: true };
        close();
      });
      const cancel = button("Cancel", "", close, "button");
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
      dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } else event.stopPropagation(); });
      dialog.append(h("h2", {}, title), ...(text ? [h("p", {}, text)] : []), list, fresh, form, said, h("div", { className: "other-ask-buttons core-ask-choices" }, cancel));
      document.body.append(dialog);
      dialog.showModal();
      (list.querySelector(".fp-row:not(:disabled)") || cancel).focus();
    });
  }

  // Move to folder…: the picker, then the move (one version). slides: [{ slide (its key), id, title }]. Resolves to
  // the server's answer with `label` (the folder as people read it, "" for none) and `said` (the passing message's
  // words), or null when nothing was chosen. A refusal is thrown.
  async function move(slides, how = {}) {
    const folders = [...new Set(slides.map((s) => place(s.slide).folder))], n = slides.length;
    const got = await pick({ title: n === 1 ? "Move the slide to a folder" : `Move ${n} slides to a folder`, current: folders.length === 1 ? folders[0] : undefined,
      text: how.text || `${n === 1 ? "It moves" : "They move"} with ${n === 1 ? "its" : "their"} files and history. Presentations keep showing ${n === 1 ? "it" : "them"}.` });
    return got ? moveTo(slides, got.to) : null;
  }
  async function moveTo(slides, to) {
    const answer = await post("/api/folders/move", { slides: slides.map((s) => s.id || s.slide), to });
    const label = answer.folder ? (await namesNow([answer.folder])).label(answer.folder) : "";
    const what = answer.moved === 1 ? "" : `${answer.moved} slides `;
    return { ...answer, label, said: !answer.moved ? "Already there." : label ? `Moved ${what}to ${label}` : `Moved ${what}out of ${answer.moved === 1 ? "its folder" : "their folders"}` };
  }

  // New folder… by itself (an empty folder), Rename folder…, Delete folder. Each resolves to the server's answer, or
  // null when the question was cancelled; a refusal is thrown.
  async function make() {
    const name = await askName("New folder", "Create", "A folder for slides, in the library's slides folder. An empty folder is kept on this device only: it is in the version history, and sent to GitHub, once a slide is in it.");
    return name === null ? null : post("/api/folders/new", { name });
  }
  async function rename(folder, label) {
    const name = await askName("Rename the folder", "Rename", `Every slide in ${label} goes with it. Presentations keep showing them.`, folder.split("/").pop());
    return name === null || name === folder.split("/").pop() ? null : post("/api/folders/rename", { folder, to: name });
  }
  async function remove(folder, label, count) {
    const sure = await core.ask({ title: `Delete the folder ${label}?`, action: "Delete the folder", danger: true,
      text: count ? [`Its ${counted(count)} ${count === 1 ? "is" : "are"} not deleted: ${count === 1 ? "it moves" : "they move"} out of the folder and ${count === 1 ? "is" : "are"} listed under “${NONE}”. Presentations keep showing ${count === 1 ? "it" : "them"}.`,
        "Only the folder goes. The library's history keeps how it was."] : "The folder is empty: nothing else changes." });
    return sure ? post("/api/folders/delete", { folder }) : null;
  }

  // ---------------------------------------------------------------- filters
  // What a list of slides is narrowed by, the same wherever slides are listed. A slide is what /api/library says of
  // it: topic, uses, has, layout, same, changed. state: { folder (undefined: all; "": in no folder), used ("" |
  // "none" | "several" | "in:<presentation>"), has: [names of HAS], layout, changed ("" | "today" | "7" | "30"),
  // from ("" | "copies" | "update"), dup (true: only slides the same as another), sort }.
  const HAS = [["picture", "Picture"], ["table", "Table"], ["code", "Code"], ["maths", "Maths"], ["chart", "Chart"], ["media", "Video or sound"], ["notes", "Speaker notes"], ["no-notes", "No speaker notes"]];
  const CHANGED = [["today", "Today"], ["7", "Last 7 days"], ["30", "Last 30 days"]];
  const FROM = [["copies", "Copies"], ["update", "Update available"]];
  const SORTS = [["changed", "Recently changed"], ["name", "Name"], ["used", "Most used"]];
  const blank = () => ({ folder: undefined, used: "", has: [], layout: "", changed: "", from: "", dup: false, sort: "changed" });
  const talksOf = (slide) => new Set((slide.uses || []).map((u) => u.talk));
  const daysAgo = (day, now = new Date()) => {
    const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(day || "");
    return m ? Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - new Date(+m[1], +m[2] - 1, +m[3])) / 86400000) : Infinity;
  };
  // How many of the filters narrow the list (the folder and the order are not filters).
  const active = (state) => (state.used ? 1 : 0) + state.has.length + (state.layout ? 1 : 0) + (state.changed ? 1 : 0) + (state.from ? 1 : 0) + (state.dup ? 1 : 0);
  // context: { borrowed(slide) → how a copy stands against its original (or nothing), twice: the `same` values more than one slide has }
  function test(slide, state, context = {}) {
    if (state.folder !== undefined && (slide.topic || "") !== state.folder) return false;
    if (state.used) {
      const talks = talksOf(slide);
      if (state.used === "none" ? talks.size : state.used === "several" ? talks.size < 2 : !talks.has(state.used.slice(3))) return false;
    }
    const has = slide.has || [];
    for (const want of state.has) if (want === "no-notes" ? has.includes("notes") : !has.includes(want)) return false;
    if (state.layout && (slide.layout || "plain") !== state.layout) return false;
    if (state.changed && !(daysAgo(slide.changed) < (state.changed === "today" ? 1 : Number(state.changed)))) return false;
    if (state.from) {
      const how = context.borrowed ? context.borrowed(slide.slide) : null;
      if (!how || (state.from === "update" && how.state !== "update")) return false;
    }
    if (state.dup && !(context.twice && context.twice.has(slide.same))) return false;
    return true;
  }
  // The `same` values that more than one slide of the list has: the slides whose content is the same.
  function twice(slides) {
    const seen = new Map();
    for (const s of slides) if (s.same) seen.set(s.same, (seen.get(s.same) || 0) + 1);
    return new Set([...seen].filter(([, n]) => n > 1).map(([same]) => same));
  }
  function sorted(slides, by) {
    const name = (a, b) => (a.title || "").localeCompare(b.title || "") || (a.slide < b.slide ? -1 : 1);
    const order = by === "name" ? name : by === "used" ? (a, b) => talksOf(b).size - talksOf(a).size || (b.uses || []).length - (a.uses || []).length || name(a, b)
      // (Newest first: by the day, then by the clock time where the list knows it, `changed_at`: the library page's.)
      : (a, b) => (b.changed || "").localeCompare(a.changed || "") || (b.changed_at || 0) - (a.changed_at || 0) || name(a, b);
    return [...slides].sort(order);
  }
  // The filters as an address's query, and back: only what is set is written ("folder=Diagrams&has=picture,table").
  function write(state) {
    const q = new URLSearchParams();
    if (state.folder !== undefined) q.set("folder", state.folder || "-");
    for (const key of ["used", "layout", "changed", "from"]) if (state[key]) q.set(key, state[key]);
    if (state.has.length) q.set("has", state.has.join(","));
    if (state.dup) q.set("dup", "1");
    if (state.sort && state.sort !== "changed") q.set("sort", state.sort);
    return q.toString();
  }
  function read(query) {
    const q = new URLSearchParams(query || ""), state = blank(), one = (list, v) => (list.some(([k]) => k === v) ? v : "");
    if (q.has("folder")) state.folder = q.get("folder") === "-" ? "" : q.get("folder");
    const used = q.get("used") || "";
    state.used = used === "none" || used === "several" || used.startsWith("in:") ? used : "";
    state.has = (q.get("has") || "").split(",").filter((v) => HAS.some(([k]) => k === v));
    state.layout = q.get("layout") || "";
    state.changed = one(CHANGED, q.get("changed"));
    state.from = one(FROM, q.get("from"));
    state.dup = q.get("dup") === "1";
    state.sort = one(SORTS, q.get("sort")) || "changed";
    return state;
  }
  // A layout's label without what follows its colon ("Plain: a heading and what follows" → "Plain").
  const layoutLabel = (layouts, name) => String((layouts || {})[name] || name).split(":")[0];

  window.SlideFolders = { NONE, names, namesNow, place, pick, move, moveTo, make, rename, remove, icon,
    filters: { HAS, CHANGED, FROM, SORTS, blank, active, test, twice, sorted, write, read, daysAgo, layoutLabel } };
})();
