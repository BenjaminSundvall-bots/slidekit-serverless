// cite.js: Insert → Reference… in the editor: find a reference of the library, or add one, and cite it.
//
// One dialog (Insert → Reference…, the right-click menu's Insert, and Cite in the row while typing):
// a field that searches the library's references (references.bib, and the presentation's own) with
// the tool's one scorer (core/fuzzy.js), or takes what is pasted into it: BibTeX is read, a DOI
// (10.…) or a web address is looked up by itself (doi.org, or the page's own metadata; online
// only), and a card shows what it is (title, authors, year, where it was found; its BibTeX behind
// Details) with one main button, Add and cite. One on file, chosen from the list, is shown in the
// same card with Cite. Added means written to the end of the
// library's references.bib, never twice (the server goes by key and DOI: app/backend/references.py).
// The citation goes where one is: at the cursor while typing; at the end of the chosen text box,
// heading or list; as the credit of a chosen picture (data-ref on the <img>); else on a short line
// of its own. The slide shows it drawn at once (theme/references.js), in the presentation's style.
// Hovering a citation on the slide shows its full reference, with "Edit entry".
window.SlideCite = (() => {
  const h = window.SlideCore.h;
  const core = () => window.SlideCore;
  const deckNow = () => window.SlideDeck && window.SlideDeck.deck;
  let listing = null, last = { query: "", page: "" };
  window.SlideCore.load("/editor/cite.css");

  async function load() {
    const deck = deckNow();
    listing = await core().get("/api/references" + (deck && deck.name ? "?deck=" + encodeURIComponent(deck.name) : ""));
    return listing;
  }
  // theme/references.js and its styles, which a talk that cited nothing yet has not loaded.
  function ensureDrawing() {
    core().load("/theme/references.css");
    return window.SlideReferences ? Promise.resolve() : core().load("/theme/references.js").catch(() => { throw new Error("could not load references.js"); });
  }
  // The presentation's references as the slides draw them, with `entry` among them (cited last, until the page is read again).
  function remember(entry) {
    const deck = deckNow();
    if (!deck) return;
    const refs = deck.references || (deck.references = { settings: (listing && listing.settings) || { style: "author-year", show: "both", order: "appearance", title: "References" }, cited: [], order: [], entries: {}, missing: [] });
    const { source: _source, ...plain } = entry;
    refs.entries[entry.key] = plain;
    if (!refs.cited.includes(entry.key)) refs.cited.push(entry.key);
    if (!refs.order.includes(entry.key)) refs.order.push(entry.key);
    used.splice(0, used.length, entry.key, ...used.filter((k) => k !== entry.key));
    refs.missing = (refs.missing || []).filter((k) => k !== entry.key);
    delete refs._labels;
  }
  const labelOf = (e) => {
    const names = (e.author || e.editor || []).filter((n) => n.family);
    const who = names.length > 2 ? names[0].family + " et al." : names.map((n) => n.family).join(" & ");
    return `${who || e.title || e.key}, ${e.year || "n.d."}`;
  };
  // A row's authors: family names, "et al." after the second; a work without any goes by its key.
  const authorsOf = (e) => {
    const names = (e.author || e.editor || []).filter((n) => n.family);
    return (names.length > 2 ? names[0].family + " et al." : names.map((n) => n.family).join(" & ")) || e.key;
  };
  // The list's order: what was cited from this page, the last first, then the rest as references.bib has them from its
  // end (an entry is added at the end, so the newest come first). Nothing is stored for it.
  const used = [];
  const recentFirst = (entries) => {
    const rank = (e) => (used.includes(e.key) ? used.indexOf(e.key) : used.length);
    return [...entries].reverse().map((e, k) => [e, k]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map((x) => x[0]);
  };
  const searchable = (e) => ({ entry: e, key: e.key.toLowerCase(), label: labelOf(e).toLowerCase(), title: String(e.title || "").toLowerCase(),
    rest: [e.journal, e.booktitle, e.publisher, e.doi, e.url, e.howpublished].filter(Boolean).join(" ").toLowerCase() });
  const kindOf = (text) => {
    const t = text.trim();
    if (/^@\s*\w+\s*[{(]/.test(t)) return "bibtex";
    if (/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?10\.\d{4,9}\/\S+$/i.test(t)) return "doi";
    if (/^https?:\/\/\S+$/i.test(t)) return "url";
    return "search";
  };

  // ------------------------------------------------------------------ the citation, put in place
  const citeMarkup = (key, page) => h("cite", { "data-ref": key, ...(page ? { "data-page": page } : {}) });
  function place(host, key, page, kept) {
    if (host.editing && kept) {
      // While typing: at the cursor, drawn already; typing ends as usual and the file keeps the key (editor.js clean()).
      const live = host.editing.live;
      live.focus();
      const chosen = getSelection();
      chosen.removeAllRanges();
      chosen.addRange(kept);
      const before = kept.startContainer.nodeType === 3 ? kept.startContainer.data.slice(0, kept.startOffset) : "";
      const cite = citeMarkup(key, page);
      const refs = deckNow().references;
      cite.textContent = window.SlideReferences.short(refs, [key], page).text;
      cite.className = "deck-cite";
      cite.contentEditable = "false";
      // Put in by hand, not by execCommand("insertHTML"): with the cursor at a paragraph's end in a text's wrapper
      // (format 2.0), Chromium put the uneditable citation after the paragraph and the words typed next on a line of
      // their own. A space before it where the words do not end in one, a no-break space after it to type on from.
      const after = document.createTextNode(" ");
      kept.deleteContents();
      kept.insertNode(after);
      kept.insertNode(cite);
      if (before && !/\s$/.test(before)) kept.insertNode(document.createTextNode(" "));
      kept.setStartAfter(after);
      kept.collapse(true);
      chosen.removeAllRanges();
      chosen.addRange(kept);
      live.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText" }));
      return "at the cursor";
    }
    const chosen = host.selected;
    const src = chosen && host.inner(chosen);
    if (src && /^(img|figure)$/.test(src.localName)) {
      src.setAttribute("data-ref", key);
      host.commitSelect(src);
      return "as the picture's credit";
    }
    if (src && /^(p|h1|h2|h3|h4|li|blockquote|ul|ol)$/.test(src.localName)) {
      const into = /^(ul|ol)$/.test(src.localName) ? src.lastElementChild || src : src;
      into.append(" ", citeMarkup(key, page));
      host.commitSelect(src);
      return "at the end of the text";
    }
    host.insert(h("p", { className: "small" }, citeMarkup(key, page)), true); // (in the slide's text, as a paragraph: never placed by hand)
    return "on a line of its own";
  }

  // ------------------------------------------------------------------ the dialog
  async function open(host) {
    let kept = null;
    if (host.editing && getSelection().rangeCount) kept = getSelection().getRangeAt(0).cloneRange();
    try { await Promise.all([ensureDrawing(), load()]); } catch (error) { host.toast("References: " + error.message, true); return; }
    // (With no references yet, the line under the field says what to paste: the field's grey words do not say it again.)
    const none = !(listing.entries || []).length;
    const field = h("input", { className: "cite-query", type: "text", value: last.query, placeholder: none ? "Paste here" : "Search, or paste a DOI, link or BibTeX",
      ariaLabel: none ? "Paste a DOI, link or BibTeX" : "Search your references, or paste a DOI, link or BibTeX" });
    const page = h("input", { className: "cite-page", type: "text", value: last.page, placeholder: "e.g. 12 or 12–14", ariaLabel: "Page (optional)" });
    // (The page is asked for only once there is a reference to give it to: one chosen, or one found.)
    const pageLabel = h("label", { className: "cite-page-label", hidden: true }, "Page ", page);
    const results = h("ul", { className: "cite-results", role: "listbox" });
    const said = h("p", { className: "cite-said" });
    const card = h("div", { className: "cite-preview", hidden: true });
    const act = h("button", { type: "button", className: "edit-done", hidden: true });
    const byHand = h("button", { type: "button", className: "cite-link", textContent: "Write one by hand…", title: "A new entry in BibTeX: a template to fill in" });
    const toManage = h("button", { type: "button", className: "cite-link", textContent: "Manage references…", title: "Every reference of the library: where each is cited, Edit entry, Delete (also Tools → Manage references…)" });
    toManage.addEventListener("click", () => { close(); manage(); });
    const cancel = h("button", { type: "button", textContent: "Cancel" });
    const sheet = h("div", { className: "edit-sheet cite-sheet", role: "dialog", ariaLabel: "Cite a reference" },
      h("h2", { textContent: "Cite a reference" }),
      field, results, said, card,
      pageLabel,
      h("div", { className: "edit-choices out-first" }, h("span", { className: "cite-links" }, byHand, toManage), cancel, act));
    const dialog = h("div", { className: "edit-ui ws-ui edit-dialog cite-dialog" }, sheet);
    document.body.append(dialog);
    // `picked`: the reference in the card, one on file chosen from the list ({ onFile, entry }) or what a pasted DOI, link
    // or BibTeX gives ({ what, state: "looking" | "found" | "error", entry, bibtex, found, error }); `ready` settles when
    // its look-up has answered, so that Enter pressed while it is on its way still adds it.
    let shown = [], at = 0, picked = null;
    const close = () => { picked = null; last = { query: field.value, page: page.value }; dialog.remove(); };
    const sentence = (text) => { const t = String(text || "").trim(); return t.charAt(0).toUpperCase() + t.slice(1) + (/[.!?]$/.test(t) ? "" : "."); };
    const TEMPLATE = "@article{key2026,\n  author = {Family, Given and Other, Person},\n  title = {The title},\n  journal = {Where it appeared},\n  year = {2026}\n}\n";

    function cite(entry) {
      remember(entry);
      close();
      last = { query: "", page: "" };
      const where = place(host, entry.key, page.value.trim(), kept);
      host.toast(`Cited ${labelOf(entry)} ${where}.`);
    }
    function draw() {
      const text = field.value, kind = kindOf(text);
      results.textContent = "";
      said.textContent = "";
      results.hidden = !!picked;
      drawCard();
      if (kind === "search" && !picked) {
        const words = window.SlideFuzzy.words(text);
        const fields = [["key", 1.2, false], ["label", 1.5, true], ["title", 1, true], ["rest", 0.6, false]];
        const all = recentFirst(listing.entries || []).map(searchable);
        // (Typed words order by how well they fit; of two that fit alike the more recent stays first, as the sort is stable.)
        shown = (words.length ? all.map((item) => ({ item, s: window.SlideFuzzy.score(item, words, fields) })).filter((x) => x.s).sort((a, b) => b.s.score - a.s.score).map((x) => x.item) : all).slice(0, 40);
        at = Math.min(at, Math.max(0, shown.length - 1));
        shown.forEach((item, k) => {
          const row = h("li", { role: "option", className: k === at ? "on" : "", ariaSelected: String(k === at), title: item.entry.key },
            h("b", { textContent: authorsOf(item.entry) }), h("span", { className: "cite-year", textContent: item.entry.year || "n.d." }), h("span", { className: "cite-title", textContent: item.entry.title || "" }));
          row.addEventListener("click", () => pick(item.entry));
          results.append(row);
        });
        const on = results.querySelector("li.on");
        if (on) on.scrollIntoView({ block: "nearest" });
        if (!listing.entries.length) said.textContent = "No references yet. Paste a DOI, link or BibTeX above.";
        else if (!shown.length) said.textContent = "None found. Paste a DOI, link or BibTeX to add one.";
        if (listing.problems && listing.problems.length) said.textContent += ` (${listing.problems[0].file}, line ${listing.problems[0].line}: ${listing.problems[0].text})`;
      }
    }
    // The card under the field: the reference chosen from the list, or what a pasted DOI, link or BibTeX gave, to look
    // at before it is cited: its title, authors, year and where it was found, the BibTeX behind Details (changed there
    // if need be). One main button: Cite for one on file, Add and cite for a new one. What went wrong is said here too.
    function drawCard() {
      card.hidden = !picked;
      act.hidden = pageLabel.hidden = !picked || picked.state !== "found";
      card.textContent = "";
      card.classList.toggle("bad", !!picked && picked.state === "error");
      if (!picked) return;
      act.textContent = picked.onFile ? "Cite" : "Add and cite";
      if (picked.state === "looking") {
        card.append(h("p", { className: "cite-wait", textContent: picked.what === "doi" ? "Looking it up at doi.org…" : picked.what === "url" ? "Reading the page…" : "Reading it…" }));
        return;
      }
      if (picked.state === "error") {
        card.append(h("b", { textContent: picked.what === "doi" ? "The DOI could not be looked up" : picked.what === "url" ? "The page could not be read" : "This BibTeX could not be read" }),
          h("p", { textContent: sentence(picked.error) }));
        return;
      }
      const e = picked.entry;
      if (e) {
        const people = (e.author || e.editor || []).filter((n) => n.family).map((n) => [n.given, n.family].filter(Boolean).join(" ")).join(", ");
        const venue = [e.journal, e.booktitle, e.publisher, e.howpublished].find(Boolean) || "";
        card.append(h("b", { className: "cite-preview-title", textContent: e.title || e.key }),
          h("p", { className: "cite-preview-who", textContent: [people, e.year].filter(Boolean).join(" · ") || "No author or year given" }),
          h("p", { className: "cite-found", textContent: [venue, picked.onFile ? "In your references" : picked.found ? "Found at " + picked.found : picked.what === "bibtex" ? "From the BibTeX you pasted" : ""].filter(Boolean).join(" · ") }));
        if (picked.more) card.append(h("p", { className: "cite-found", textContent: `And ${picked.more} more in what you pasted: all are added, this one is cited.` }));
      } else {
        card.append(h("b", { className: "cite-preview-title", textContent: "A new entry" }),
          h("p", { className: "cite-found", textContent: "Fill it in below. Its kind can be article, book, inproceedings or misc." }));
      }
      if (picked.bad) card.append(h("p", { className: "cite-bad", textContent: sentence(picked.bad) }));
      if (picked.onFile) return;
      const source = h("textarea", { className: "cite-source", rows: 8, spellcheck: false, value: picked.bibtex, ariaLabel: "The entry, in BibTeX" });
      source.addEventListener("input", () => { picked.bibtex = source.value; });
      source.addEventListener("change", reread);
      const fold = h("details", { className: "cite-details" }, h("summary", { textContent: "Details" }), source);
      fold.open = !!picked.open;
      fold.addEventListener("toggle", () => { if (picked) picked.open = fold.open; });
      card.append(fold);
    }
    // A pasted DOI, link or BibTeX is looked up at once (a DOI or link a moment after the last key), and the card shows it.
    function look(text, what) {
      const mine = picked = { state: "looking", what, bibtex: "", open: false };
      mine.ready = new Promise((done) => setTimeout(done, what === "bibtex" ? 0 : 350)).then(async () => {
        if (picked !== mine) return;
        try {
          const got = await core().post("/api/references/lookup", { given: text.trim() });
          Object.assign(mine, { state: "found", entry: got.entry, bibtex: got.bibtex, found: got.found, more: got.more || 0 });
        } catch (error) { Object.assign(mine, { state: "error", error: error.message }); }
        if (picked === mine) drawCard();
      });
    }
    // The BibTeX changed by hand under Details: the card's title, authors and year follow it.
    async function reread() {
      const mine = picked;
      if (!mine || mine.onFile) return;
      mine.bad = "";
      if (kindOf(mine.bibtex) !== "bibtex") mine.bad = "An entry starts with @ and its kind, as in @article{…}";
      else {
        try { const got = await core().post("/api/references/lookup", { given: mine.bibtex }); mine.entry = got.entry; mine.more = got.more || 0; } catch (error) { mine.bad = error.message; }
      }
      // (Drawn again only while the text is not being typed in: the field keeps its cursor.)
      if (picked === mine && !(document.activeElement && document.activeElement.matches(".cite-source"))) drawCard();
    }
    function pick(entry) {
      picked = { state: "found", entry, onFile: true, ready: Promise.resolve() };
      draw();
      page.focus();
    }
    async function add(mine) {
      act.disabled = true;
      try {
        const done = await core().post("/api/references/add", { bibtex: mine.bibtex, deck: (deckNow() || {}).name || "" });
        const key = [...done.added, ...done.existing][0];
        await load();
        const entry = listing.entries.find((e) => e.key === key);
        if (!entry) throw new Error("the entry was not read back");
        if (done.existing.length && !done.added.length) host.toast(`${labelOf(entry)} was in references.bib already: cited from there.`);
        cite(entry);
      } catch (error) {
        mine.bad = "Not added: " + error.message;
        if (picked === mine) drawCard();
      } finally { act.disabled = false; }
    }
    // The main button, and Enter: cite the one on file, or add the new one and cite it (once its look-up has answered).
    async function go() {
      const mine = picked;
      if (!mine) return;
      await mine.ready;
      if (picked !== mine || mine.state !== "found") return;
      if (mine.onFile) cite(mine.entry);
      else await add(mine);
    }
    act.addEventListener("click", go);
    byHand.addEventListener("click", () => {
      picked = { state: "found", what: "hand", entry: null, bibtex: TEMPLATE, open: true, ready: Promise.resolve() };
      draw();
      card.querySelector(".cite-source").focus();
    });
    cancel.addEventListener("click", close);
    const taken = () => { const kind = kindOf(field.value); at = 0; if (kind === "search") picked = null; else look(field.value, kind); draw(); };
    field.addEventListener("input", taken);
    dialog.addEventListener("keydown", (event) => {
      event.stopPropagation(); // the editor's own keys stay out of the dialog
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.target === field && !picked && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault();
        at = Math.max(0, Math.min(shown.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
        draw();
      } else if (event.key === "Enter" && (event.target === field || event.target === page)) {
        event.preventDefault();
        if (picked) go();
        else if (shown[at]) pick(shown[at].entry);
      }
    });
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) close(); });
    if (kindOf(field.value) === "search") draw(); else taken();
    field.focus();
    field.select();
  }

  // ------------------------------------------------------------------ hovering a citation: its reference, and Edit entry
  let card = null, timer = null;
  function hide() { clearTimeout(timer); if (card) { card.remove(); card = null; } }
  function hover(cite) {
    const deck = deckNow();
    const refs = deck && deck.references;
    const keys = String(cite.dataset.ref || "").split(/[,\s]+/).filter(Boolean);
    if (!refs || !keys.length || !cite.isConnected || document.querySelector(".edit-dialog")) return;
    hide();
    card = h("div", { className: "edit-ui cite-card", role: "tooltip" });
    for (const key of keys) {
      const entry = refs.entries[key];
      const line = h("p");
      if (entry) line.innerHTML = window.SlideReferences.full(entry);
      else line.textContent = `${key}: no entry in references.bib`;
      const edit = h("button", { type: "button", textContent: entry ? "Edit entry" : "Add it…", title: entry ? `Change ${key} in references.bib` : "Add this reference to references.bib" });
      edit.addEventListener("click", () => { hide(); entry ? editEntry(key) : open(window.SlideEditor.host); });
      card.append(h("div", { className: "cite-card-row" }, line, edit));
    }
    document.body.append(card);
    core().place(card, cite, { flip: true });
    card.addEventListener("pointerleave", () => { timer = setTimeout(hide, 300); });
    card.addEventListener("pointerenter", () => clearTimeout(timer));
  }
  // (`after`: called once the entry is saved, for Manage references to read its list again.)
  async function editEntry(key, after) {
    await Promise.all([ensureDrawing(), load()]);
    const entry = listing.entries.find((e) => e.key === key);
    if (!entry) return;
    const source = h("textarea", { className: "cite-source", rows: 10, spellcheck: false, value: entry.source, ariaLabel: "The entry, in BibTeX" });
    const said = h("p", { className: "cite-said", textContent: "The entry as references.bib has it. Every slide that cites it shows the change." });
    const save = h("button", { type: "button", className: "edit-done", textContent: "Save" });
    const cancel = h("button", { type: "button", textContent: "Cancel" });
    const dialog = h("div", { className: "edit-ui ws-ui edit-dialog cite-dialog" }, h("div", { className: "edit-sheet cite-sheet", role: "dialog", ariaLabel: "Edit a reference" },
      h("h2", { textContent: "Edit " + key }), said, source, h("div", { className: "edit-choices out-first" }, cancel, save)));
    document.body.append(dialog);
    const close = () => dialog.remove();
    cancel.addEventListener("click", close);
    dialog.addEventListener("keydown", (event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); close(); } });
    save.addEventListener("click", async () => {
      try {
        const done = await core().post("/api/references/update", { key, bibtex: source.value });
        await load();
        const fresh = listing.entries.find((e) => e.key === done.key);
        if (fresh) remember(fresh);
        close();
        redraw();
        if (after) after();
      } catch (error) { said.textContent = "Not saved: " + error.message; }
    });
    source.focus();
  }
  document.addEventListener("pointerover", (event) => {
    const cite = event.target.closest && event.target.closest(".reveal cite.deck-cite");
    if (!cite || document.querySelector(".edit-dialog")) return; // (never over a dialog)
    clearTimeout(timer);
    timer = setTimeout(() => hover(cite), 450);
    cite.addEventListener("pointerleave", () => { clearTimeout(timer); timer = setTimeout(() => { if (card && !card.matches(":hover")) hide(); }, 300); }, { once: true });
  });

  // While typing, a citation is one piece (theme/references.js makes it not editable): a caret that lands
  // inside it (a click on it, say) goes to just after it, where typing works, as around a field in Word.
  document.addEventListener("selectionchange", () => {
    const chosen = getSelection();
    if (!chosen.rangeCount || !chosen.isCollapsed) return;
    const at = chosen.anchorNode && (chosen.anchorNode.nodeType === 1 ? chosen.anchorNode : chosen.anchorNode.parentElement);
    const cite = at && at.closest && at.closest(".edit-typing cite.deck-cite");
    if (!cite) return;
    const after = document.createRange();
    after.setStartAfter(cite);
    after.collapse(true);
    chosen.removeAllRanges();
    chosen.addRange(after);
  });

  // The slide in the editor drawn again from its text, after a reference it may cite changed.
  function redraw() {
    const editor = window.SlideEditor && window.SlideEditor.internal;
    if (editor && !window.SlideEditor.host.editing) editor.show(editor.text());
  }

  // ------------------------------------------------------------------ Manage references
  // Tools → Manage references…, and the link in the Cite popup: the library's references.bib as a list with a search,
  // each with the slides that cite it, Edit entry (the dialog above) and Delete (the one delete warning, core/delete.js,
  // naming those slides, which keep their citations), and the file itself in the system's editor (the server opens it:
  // POST /api/open-file, as Preferences does its own file).
  async function manage() {
    let all = null;
    const read = async () => { all = await core().get("/api/references?uses=1"); };
    // Where each is cited is read from the slides' files: a change the editor is about to save by itself (a citation made
    // a moment ago) is written first, so that it counts. With saving by hand (editor.autosave false) nothing is written here.
    if (core().pref("editor.autosave", true) !== false && window.SlideEditor && window.SlideEditor.save) await window.SlideEditor.save().catch(() => {});
    try { await Promise.all([ensureDrawing(), read()]); } catch (error) { window.SlideEditor.host.toast("References: " + error.message, true); return; }
    const field = h("input", { className: "cite-query", type: "text", placeholder: "Search your references", ariaLabel: "Search your references" });
    const list = h("ul", { className: "cite-manage-list" });
    const said = h("p", { className: "cite-said" });
    const openFile = h("button", { type: "button", className: "cite-link", textContent: "Open references.bib…", title: `Open the file in this computer's editor for it: ${all.file_path}` });
    const done = h("button", { type: "button", className: "edit-done", textContent: "Done" });
    const dialog = h("div", { className: "edit-ui ws-ui edit-dialog cite-dialog cite-manage" }, h("div", { className: "edit-sheet cite-sheet", role: "dialog", ariaLabel: "Manage references" },
      h("h2", { textContent: "References" }), field, list, said, h("div", { className: "edit-choices out-first" }, h("span", { className: "cite-links" }, openFile), done)));
    document.body.append(dialog);
    const close = () => dialog.remove();
    const citedLine = (e) => {
      const n = e.cited.length;
      if (!n) return "Not cited on any slide";
      const names = e.cited.slice(0, 4).map((s) => s.name || s.id || s.slide).join(", ");
      return `Cited on ${n} slide${n === 1 ? "" : "s"}: ${names}${n > 4 ? ` and ${n - 4} more` : ""}`;
    };
    async function remove(e) {
      const sure = await core().deleteWarning({ title: `Delete the reference “${labelOf(e)}”?`, goes: `${e.title ? `“${e.title}”` : e.key} goes from references.bib.`,
        users: e.cited.map((s) => ({ name: s.name || s.id || s.slide, id: s.id, href: core().urls.editor("", s.slide) })), noun: "slide", other: false,
        heading: `Cited on ${e.cited.length} slide${e.cited.length === 1 ? "" : "s"}:`,
        then: `${e.cited.length === 1 ? "It keeps its citation, which then shows" : "Each keeps its citation, which then shows"} as ${e.key}? until the reference is added again.`,
        none: "No slide cites it." });
      if (!sure) return;
      try {
        await core().post("/api/references/delete", { key: e.key });
        const refs = deckNow() && deckNow().references;
        if (refs && refs.entries[e.key]) { delete refs.entries[e.key]; refs.order = refs.order.filter((k) => k !== e.key); refs.missing = [...(refs.missing || []), e.key]; delete refs._labels; }
        if (used.includes(e.key)) used.splice(used.indexOf(e.key), 1);
        await read();
        redraw();
        draw();
        said.textContent = `Deleted ${labelOf(e)}.`;
      } catch (error) { said.textContent = "Not deleted: " + error.message; }
    }
    function draw() {
      const words = window.SlideFuzzy.words(field.value);
      const fields = [["key", 1.2, false], ["label", 1.5, true], ["title", 1, true], ["rest", 0.6, false]];
      const items = recentFirst(all.entries || []).map(searchable);
      const shown = words.length ? items.map((item) => ({ item, s: window.SlideFuzzy.score(item, words, fields) })).filter((x) => x.s).sort((a, b) => b.s.score - a.s.score).map((x) => x.item) : items;
      list.textContent = "";
      for (const { entry: e } of shown) {
        const edit = h("button", { type: "button", textContent: "Edit entry", title: `Change ${e.key} in references.bib` });
        const del = h("button", { type: "button", className: "cite-delete", textContent: "Delete", title: `Delete ${e.key} from references.bib` });
        edit.addEventListener("click", () => editEntry(e.key, async () => { await read(); draw(); }));
        del.addEventListener("click", () => remove(e));
        const row = h("li", { title: e.key },
          h("div", { className: "cite-manage-what" },
            h("div", { className: "cite-manage-line" }, h("b", { textContent: authorsOf(e) }), h("span", { className: "cite-year", textContent: e.year || "n.d." }), h("span", { className: "cite-title", textContent: e.title || "" })),
            h("small", { className: e.cited.length ? "" : "none", textContent: citedLine(e), title: e.cited.map((s) => s.name || s.id || s.slide).join("\n") })),
          edit, del);
        row.dataset.key = e.key;
        list.append(row);
      }
      said.textContent = !(all.entries || []).length ? "No references yet. Insert → Reference… adds one." : shown.length ? "" : "None found.";
      if (all.problems && all.problems.length) said.textContent += ` (${all.problems[0].file}, line ${all.problems[0].line}: ${all.problems[0].text})`;
    }
    openFile.addEventListener("click", async () => {
      try {
        const answer = await core().post("/api/open-file", { which: "references" });
        said.textContent = answer.failed ? `references.bib could not be opened from here (${answer.failed}). It is at ${answer.path}` : "references.bib is open in your editor. Close this and open it again to see what you save there.";
      } catch (error) { said.textContent = error.message; }
    });
    done.addEventListener("click", close);
    field.addEventListener("input", draw);
    dialog.addEventListener("keydown", (event) => { event.stopPropagation(); if (event.key === "Escape") { event.preventDefault(); close(); } });
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) close(); });
    draw();
    field.focus();
  }

  // For smart paste (editor/smartpaste.js): a pasted DOI looked up and added to references.bib (never
  // twice), ready to be drawn; returns the entry (its key goes into <cite data-ref>) and its label.
  async function adopt(doi) {
    await ensureDrawing();
    const found = await core().post("/api/references/lookup", { given: doi });
    const done = await core().post("/api/references/add", { bibtex: found.bibtex, deck: (deckNow() || {}).name || "" });
    const key = [...done.added, ...done.existing][0];
    await load();
    const entry = listing.entries.find((e) => e.key === key);
    if (!entry) throw new Error("the entry was not read back");
    remember(entry);
    return { entry, label: labelOf(entry) };
  }

  return { open, adopt, manage };
})();
