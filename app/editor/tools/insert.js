// tools/insert.js: what a slide can hold, inserted: the row's Insert group and its Insert ▾ menu, which shows the
// menu bar's Insert menu (menubar.js holds the list), and their helpers: a table's size on PowerPoint's grid, a quote, a contents
// list, a cross reference, a link, the shapes and lines to draw (editor/draw.js), a new slide and slides from the library.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, asTool, onSlide: onSlideState } = window.SlideToolbar;
  const { T, soon, onSlide, outline, ok, notLone } = window.SlideMenubar;
  // Insert ▸ a table: its size chosen on PowerPoint's grid (ask.js), under the button it came from;
  // its cells start empty, so a click in one types there.
  async function addTable(from) {
    const anchor = from && from.currentTarget instanceof Element ? from.currentTarget : from instanceof Element ? from : null;
    const size = await window.SlideAsk.grid(anchor);
    if (!size) return;
    host.insert(host.parse(window.SlideDraw.table(size.rows, size.cols)).firstElementChild);
  }
  function addQuote() {
    const made = host.insert(host.el("blockquote", {}, "A quote"));
    if (made && host.startText(host.liveOf(made))) host.chooseAll(); // (its words, not the quote itself: Firefox typed over it whole and left plain text)
  }
  // A contents list (format: <div data-contents>): the viewer fills it with the sections each time the slide is drawn.
  function addContents() {
    host.insert(host.parse("<div data-contents></div>").firstElementChild, true);  // (in the layout's flow: as wide as its area)
  }
  function markContents(el) {
    if (!el || !el.matches("div[data-contents]")) return;
    host.endText();
    el.setAttribute("data-contents", el.getAttribute("data-contents") === "current" ? "" : "current");
    host.commitSelect(el);
  }
  // A cross reference (format: <a href="#<slide id>" data-show="number|title">): the viewer shows that slide's number as the
  // presentation counts it, or its title, each time the slide is drawn; the file keeps the words as made now.
  function crossrefEntries() {
    const d = window.SlideDeck && window.SlideDeck.deck;
    let n = 0;
    return ((d && d.slides) || []).map((s, i) => {
      if (s.hidden || !s.id) return null;
      n += 1;
      const at = n, title = s.title || window.SlideCore.slideTitle(s.text);
      return { id: "crossref-" + i, label: `${at} · ${title}`, sub: [
        { id: `crossref-${i}-number`, label: "Its number", run: () => addCrossref(s.id, "number", String(at)) },
        { id: `crossref-${i}-title`, label: "Its title", run: () => addCrossref(s.id, "title", title) }] };
    }).filter(Boolean);
  }
  function addCrossref(id, show, words) {
    const p = document.createElement("p"), a = document.createElement("a");
    a.setAttribute("href", "#" + id);
    a.setAttribute("data-show", show);
    a.textContent = words;
    p.append(show === "number" ? "See slide " : "See ", a);
    host.insert(p);
  }
  async function addLink() {
    const said = await window.SlideAsk.form("Insert a link", [{ label: "Address", value: "", placeholder: "https://…" }, { label: "Words to click (empty: the address)", value: "" }]);
    if (!said || !said[0]) return;
    const address = /^[a-z][a-z0-9+.-]*:|^[#/]/i.test(said[0]) ? said[0] : "https://" + said[0];
    const words = said[1] || address.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const p = document.createElement("p"), a = document.createElement("a");
    a.href = address;
    a.textContent = words;
    p.append(a);
    host.insert(p);
  }
  // The row's Insert ▾: the menu bar's Insert, the one list of what a slide can hold (menubar.js), drawn as the row
  // draws a menu: a group's tools stand in the list itself, and a tool that is a choice opens its choices (" ▸").
  const listed = (ids) => ids.flatMap((entry) => (entry === "-" ? ["-"] : typeof entry === "string" ? [{ id: entry }] : entry.id ? [entry] : Array.isArray(entry.sub) ? listed(entry.sub) : []));
  // (A choice's choices in one list: one with choices of its own is a heading over them, a slide over its number and title.)
  const choices = (entries) => entries.flatMap((entry) => (entry.sub ? [{ heading: entry.label }, ...entry.sub] : [entry]));
  function insertMenu(b) {
    const c = window.SlideTools.ctx();
    openMenu(b, listed(window.SlideMenubar.menuIds("Insert")).map((entry) => {
      if (entry === "-") return entry;
      const def = window.SlideTools.get(entry.id), tool = asTool(def, c);
      return tool && { id: entry.id.replace(/^ins-/, ""), label: tool.label + (entry.dots ? "…" : def.options ? " ▸" : ""), keys: tool.keys, icon: tool.icon, enabled: tool.enabled, soon: tool.soon,
        run: () => (def.run ? tool.run(b) : openMenu(b, choices(def.options(c)))) };
    }));
  }
  // (The shapes and lines with a key of their own: tools.js, inserts.)
  const KEYED = { rect: "editor.insert-rectangle", ellipse: "editor.insert-ellipse", line: "editor.insert-line", "arrow-line": "editor.insert-arrow" };
  const say = (action) => window.SlideCore.keys.label(action);
  const keyed = (k) => (KEYED[k] ? { key: KEYED[k], keys: say(KEYED[k]) } : {});
  // "(R: rectangle, O: ellipse)" for a button's hover text.
  const keysTip = (list) => { const said = list.filter(([k]) => say(KEYED[k])).map(([k, name]) => `${say(KEYED[k])}: ${name}`).join(", "); return said ? ` (${said})` : ""; };
  const shapeEntries = () => window.SlideDraw.SHAPES.map(([k, label]) => ({ id: "shape-" + k, label, icon: "shape-" + k, ...keyed(k), run: () => window.SlideDraw.begin(host, k) }));
  // (and PowerPoint's Freeform, among its lines: a shape of the corners clicked, data-shape="path")
  const lineEntries = () => window.SlideDraw.LINES.map(([k, label]) => ({ id: "line-" + k, label, ...keyed(k), run: () => window.SlideDraw.begin(host, k) }))
    .concat([{ id: "line-freeform", label: "Freeform shape (click its corners)", run: () => window.SlideDraw.freeform(host) }]);
  window.SlideTools.register([
    // The row's Insert group (in the row whatever is selected, toolbar.js INSERT_ROW) and its Insert ▾.
    { id: "ins-text", name: "Text box", key: "editor.insert-text", tip: "Text box: a new one on the slide", icon: "font", ppt: "Text Box", gs: "Text box", state: onSlideState, run: (c) => c.host.addText() },
    { id: "ins-picture", name: "Picture", key: "editor.insert-picture", tip: "Picture…: from a file (or paste one, or drop it on the slide)", icon: "figure", ppt: "Pictures", gs: "Image", state: onSlideState,
      run: (c) => c.host.pickFile("image/*", (blob) => c.host.addFile(blob)) },
    { id: "ins-shape", name: "Shape", get tip() { return "Shape: choose one, then drag on the slide" + keysTip([["rect", "rectangle"], ["ellipse", "ellipse"]]); }, icon: "shape", type: "choice", ppt: "Shapes", gs: "Shape", state: onSlideState, options: shapeEntries,
      run: (c, b) => openMenu(b, shapeEntries(), { columns: true }) },
    { id: "ins-line", name: "Line or arrow", get tip() { return "Line or arrow: choose one, then drag on the slide" + keysTip([["line", "line"], ["arrow-line", "arrow"]]); }, icon: "line", type: "choice", ppt: "Shapes: Lines", gs: "Line", state: onSlideState, options: lineEntries,
      run: (c, b) => openMenu(b, lineEntries()) },
    { id: "ins-table", name: "Table", key: "editor.insert-table", icon: "table", ppt: "Table", gs: "Table", state: onSlideState, run: (c, b) => addTable(b) },
    { id: "ins-code", name: "Code", key: "editor.insert-code", icon: "code", state: onSlideState, run: (c) => c.host.addCode() },
    { id: "insert", name: "Insert", tip: "Insert: everything a slide can hold (also a video, a quote, a link, a new slide)", icon: "insert", text: "Insert", type: "choice", ppt: "Insert", gs: "Insert", run: (c, b) => insertMenu(b) },
    // The menu bar's Insert.
    T("ins-video", "Video", { icon: "play", ppt: "Video", gs: "Video", state: (c) => ok(onSlide(c)), run: (c) => c.host.videoForm() }),
    T("ins-quote", "Quote", { icon: "quote", state: (c) => ok(onSlide(c)), run: () => addQuote() }),
    // A contents list (<div data-contents>): the presentation's sections, made when the slide is drawn (theme/deck.js).
    T("ins-contents", "Contents", { icon: "numbered", ppt: "Summary Zoom", tip: "Contents: the presentation's sections as a list, kept up to date, each a way to its first slide",
      state: (c) => ok(onSlide(c)), run: () => addContents() }),
    T("contents-current", "Mark this slide's section", { type: "toggle", tip: "Mark this slide's section: the contents list shows it in the accent and dims the others",
      state: (c) => { const el = c.host.selected; const on = !!el && el.matches("div[data-contents]"); return { enabled: on, on: on && el.getAttribute("data-contents") === "current" }; },
      run: (c) => markContents(c.host.selected) }),
    // A cross reference (<a href="#<slide id>" data-show>): another slide's number or title, kept up to date (theme/deck.js).
    T("ins-crossref", "Cross reference", { icon: "link", ppt: "Link to Place in This Document", tip: "Cross reference: another slide's number or title, kept right when slides move, a way to it",
      state: (c) => ok(onSlide(c) && crossrefEntries().length), options: () => crossrefEntries() }),
    T("ins-link", "Link", { icon: "link", ppt: "Link", gs: "Link", state: (c) => ok(onSlide(c)), run: () => addLink() }),
    T("ins-reference", "Reference", { icon: "reference", ppt: "Insert Citation", state: (c) => ok(onSlide(c) && window.SlideCite), run: (c) => window.SlideCite.open(c.host) }),
    // (In the Tools menu, and a link in the Cite popup: the library's references, where each is cited, Edit entry, Delete.)
    T("manage-references", "Manage references", { icon: "reference", ppt: ["Manage Sources", "Bibliography"], state: () => ok(window.SlideCite), run: () => window.SlideCite.manage() }),
    T("ins-audio", "Audio", { icon: "sound", ppt: ["Audio", "Audio on My PC"], gs: "Audio", tip: "Audio…: a sound file from this computer, copied into the slide's folder (or drop one on the slide)",
      state: (c) => ok(onSlide(c)), run: (c) => c.host.addAudio() }),
    soon("special-characters", "Special characters", "Search for a symbol or letter by name and type it into the text, as the equation's symbol search does.", { icon: "symbol", ppt: "Symbol", gs: "Special characters" }),
    T("comment", "Comment", { key: "editor.comment", icon: "chat", ppt: "New Comment", gs: "Comment", state: (c) => ok(onSlide(c) && window.SlideComments), run: () => window.SlideComments.startComment() }),
    soon("qr-code", "QR code", "A QR code drawn from an address, sharp at every size.", { icon: "qr" }),
    T("live-slide", "Another slide, live", { icon: "slide", state: (c) => ok(onSlide(c) && window.SlideLive), run: (c) => window.SlideLive.open(c.host) }),
    soon("quiz", "Quiz question", "A question the students answer on their phones during the lecture, the answers shown live.", { icon: "quiz" }),
    T("new-slide", "New slide", { key: "editor.new-slide", icon: "newSlide", ppt: "New Slide", gs: "New slide", tip: "New slide after this one", state: notLone, run: () => outline().newSlide() }),
    T("reuse-slides", "Slides from the library", { icon: "newSlide", ppt: "Reuse Slides", gs: "Import slides", state: notLone, run: () => outline().reuse.open() }),
    T("show-live", "Show live", { icon: "slide", type: "toggle", state: (c) => ({ enabled: !!(window.SlideLive && window.SlideLive.selectedLink(c.host)), on: !!(window.SlideLive && window.SlideLive.isLive(c.host)) }), run: (c) => window.SlideLive.toggle(c.host) }),
  ]);
})();
