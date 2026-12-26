// theme-panel.js: the theme editor, in the rail's Themes panel (panel.js), as the Layout panel is the one
// layout editor. It replaces the Theme mode (the old looks-mode.js screen with its own bar, Back and
// framed buttons, gone after 0.2's cohesion review) and the library page's theme form: the editor
// keeps its menu bar, row of tools and rail, and the theme's settings are a side panel of flat rows.
//
// Ways in: ✎ on a theme's card in the Themes panel, "Edit this theme" under the cards, View → Edit the
// theme, the library page's Themes tab (&look=theme:<name>, looks-mode.js hands over). A theme the
// presentation does not use is shown on its slides while it is edited; the presentation keeps its own
// until "Use in this presentation".
//
// A change is drawn on the slides at once (a draft the server keeps in memory; the page's theme
// stylesheet swapped for it), and saved by itself after a pause, as everything in the editor is (one
// commit in the library; with saving by hand, Ctrl+S or the question when the panel closes). Each save
// is one step of the editor's one Undo (outline.js's stack, kind "look"): Ctrl+Z takes it back,
// a library copy of a built-in (customised) put back by resetting it. A built-in theme itself is not
// edited: its card's copy icon makes "Generic (copy)" and the editor opens on that. Sizes are said in points, as the editor's text sizes
// are; the CSS values behind them (px, em) wait under Advanced. Questions are the page's own (core.ask).
//
// Show on test slide: the slide on show swapped, read-only, for one with something of every kind (a
// heading, text with a link and inline maths, a list with levels, a quote, code, a table, display maths,
// a picture, shapes and an arrow; the theme's header and footer around it). Never saved; another slide,
// Esc or the tick again leaves it.
(() => {
  const core = window.SlideCore;
  const view = window.SlideDeck;
  const deck = view.deck;
  const Reveal = window.Reveal;
  const root = document.documentElement;
  const h = core.h;
  const internal = () => window.SlideEditor.internal;
  const toast = (text, bad) => internal().toast(text, bad);
  const lone = !deck.name;
  const looks = () => window.SLIDE_LOOKS || { themes: [], layouts: [] };
  const themeNow = () => { const t = deck.theme || {}; return !t.name || t.name === "neutral" ? looks().default_theme || "generic" : t.name; };
  const labelOf = (name) => { const t = (looks().themes || []).find((l) => l.name === name); return t ? String(t.label || name).split(":")[0].trim() : name; };
  const autosaving = () => core.pref("editor.autosave", true) !== false;
  const PT = 0.75; // 1 px = 0.75 pt (the editor says sizes in PowerPoint's points)

  let ed = null;          // { name, current: {data, css, fonts, used}, source, saved, shown, draft }
  let body = null;        // the panel's body while it shows the editor
  let saveTimer = null, draftTimer = null, gen = 0, saving = null;
  let testing = false;
  const helpOpen = new Set();

  async function postRaw(path, data) {
    const response = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
    let answer = {};
    try { answer = await response.json(); } catch (error) { /* said below */ }
    return { ok: response.ok && !answer.error, status: response.status, answer };
  }
  const snapshot = () => JSON.stringify({ data: ed.current.data, css: ed.current.css || "" });
  const pending = () => !!ed && snapshot() !== ed.saved;
  const readonly = () => looks().editable === false;

  // ---------------------------------------------------------------- opening and closing
  // A built-in theme comes with the tool and is not changed directly (Benjamin, 2026-12-03): its card has
  // only the copy icon, which makes "<name> (copy)" in the library and opens the editor on it; asked to
  // edit one some other way (View → Edit the theme, the library page), the page's question offers that.
  const builtIn = (name) => ((looks().themes || []).find((t) => t.name === name) || {}).source === "built-in";
  async function edit(name) {
    if (lone || root.classList.contains("speaking")) return;
    name = name || themeNow();
    if (ed && ed.name === name) { window.SlidePanel.open("themes"); return; }
    try {
      // (The lists afresh first: a theme may have become the library's since the page loaded.)
      window.SLIDE_LOOKS = await core.get("/api/looks");
      if (!(looks().themes || []).some((t) => t.name === name)) { toast(`There is no theme ${name}.`, true); return; }
      if (builtIn(name)) { offerCopy(name); return; }
    } catch (error) { toast(`The theme could not be opened: ${error.message}`, true); return; }
    if (ed && !(await stop())) return;
    if (!(await internal().settle())) return; // the slide's own changes first
    try {
      const current = await core.get(`/api/look?kind=theme&name=${encodeURIComponent(name)}`);
      const listed = looks().themes.find((t) => t.name === name);
      noteFills();
      const shown = name !== themeNow() ? await showTheme(name) : null;
      ed = { name, current, source: listed.source, saved: "", shown, draft: null };
      ed.saved = snapshot();
      if (window.SlidePanel.now() !== "themes") window.SlidePanel.open("themes"); else window.SlidePanel.draw();
    } catch (error) {
      toast(`The theme could not be opened: ${error.message}`, true);
    }
  }
  const COPY_NOTE = "Built-in themes come with the tool and are not changed directly. The copy is your library's own; this presentation keeps its theme until you choose Use in this presentation.";
  async function offerCopy(name) {
    if (readonly()) { toast(`${labelOf(name)} is built in, and this library is read only here: themes are copied and changed in a library of your own.`, true); return; }
    const yes = await core.ask({ title: `${labelOf(name)} is built in`, text: COPY_NOTE, action: "Make a copy to edit" });
    if (yes) copyToEdit(name);
  }
  // A plain name for the copy: "Generic (copy)", then "Generic (copy 2)", … as the lists show names.
  function copyLabel(name) {
    const base = labelOf(name);
    return core.freeName(`${base} (copy)`, (looks().themes || []).map((t) => String(t.label || t.name).split(":")[0].trim()), (n) => `${base} (copy ${n})`);
  }
  async function copyToEdit(name) {
    if (ed && !(await stop())) return;
    const label = copyLabel(name);
    const sent = await postRaw("/api/look/duplicate", { kind: "theme", name, to: fileName(label, "theme"), label });
    if (!sent.ok) { toast(sent.answer.error || "The copy was not made.", true); return; }
    await afterSave();
    toast(`Made ${label} in your library, a copy of ${labelOf(name)}. You are editing the copy; this presentation keeps its theme until you choose Use in this presentation.`);
    await edit(sent.answer.name);
  }
  // Out of the editor, back to the list of themes: what was changed saved first (asked, with saving by
  // hand), the presentation's own theme shown again. Answers false when one chose to stay.
  async function stop(how) {
    if (!ed) return true;
    clearTimeout(saveTimer);
    if (testing) endTest();
    if (pending() && how !== "discard") {
      let keep = true;
      if (!autosaving()) {
        const choice = await core.ask({ title: `Save the changes to the theme ${labelOf(ed.name)}?`, text: "They are shown on the slides now; without saving they go.",
          choices: [{ key: "discard", label: "Don't save" }, { key: "save", label: "Save", safe: true }] });
        if (choice === null) return false;
        keep = choice === "save";
      }
      if (keep && !readonly() && !(await save())) return false;
    }
    if (ed.draft) await swapLinks(null);
    if (ed.shown) await unshowTheme(ed.shown);
    ed = null;
    return true;
  }
  // The side panel closed, or another one opened (panel.js): the editor ends, saved.
  function closed() { if (ed) stop(); }

  // ---------------------------------------------------------------- changes: drawn at once, saved after a pause
  function changed() {
    if (!ed) return;
    clearTimeout(draftTimer);
    draftTimer = setTimeout(preview, 200);
    clearTimeout(saveTimer);
    if (autosaving() && !readonly()) saveTimer = setTimeout(save, 1200);
    state();
  }
  async function save() {
    clearTimeout(saveTimer);
    if (!ed) return false;
    if (saving) await saving;
    if (!ed || !pending()) return true;
    if (readonly()) { toast("This library is read only here: themes are changed in a library of your own.", true); return false; }
    const was = { name: ed.name, source: ed.source, before: JSON.parse(ed.saved) }, now = snapshot();
    saving = postRaw("/api/look/save", { kind: "theme", name: ed.name, data: ed.current.data, css: ed.current.css });
    const sent = await saving;
    saving = null;
    if (!sent.ok) { toast(`The theme was not saved: ${sent.answer.error || sent.status}`, true); state(); return false; }
    // One step of the editor's one Undo: Ctrl+Z puts the theme back as it was before this save.
    if (window.SlideOutline && window.SlideOutline.remember) window.SlideOutline.remember({ kind: "look", look: "theme", name: was.name, source: was.source, before: was.before, note: `the change to the theme ${labelOf(was.name)}` });
    if (ed && ed.name === was.name) {
      ed.saved = now;
      if (ed.source === "built-in") ed.source = "customised";
    }
    if (sent.answer.history) toast(`Saved, but no version was recorded: ${sent.answer.history}`, true);
    await afterSave(!pending());
    state();
    return true;
  }
  // After a save or a reset: the lists read again, other tabs told; the page's stylesheet the saved one
  // when nothing newer is being shown.
  async function afterSave(swap) {
    if (swap !== false) await swapLinks(null);
    try {
      window.SLIDE_LOOKS = await core.get("/api/looks");
      internal().setLooks(window.SLIDE_LOOKS);
    } catch (error) { /* the old lists until the next load */ }
    try { const pipe = new BroadcastChannel("slide-deck-looks"); pipe.postMessage("changed"); pipe.close(); } catch (error) { /* no other tab hears it */ }
  }
  // Ctrl+Z on a saved change of a theme (outline.js's one Undo, kind "look"): the theme as it was
  // before; a built-in's first change by putting the tool's own back.
  async function takeBack(entry) {
    if (ed && ed.name === entry.name) { clearTimeout(saveTimer); clearTimeout(draftTimer); }
    const sent = entry.source === "built-in" ? await postRaw("/api/look/reset", { kind: "theme", name: entry.name })
      : await postRaw("/api/look/save", { kind: "theme", name: entry.name, data: entry.before.data, css: entry.before.css });
    if (!sent.ok) throw new Error(sent.answer.error || String(sent.status));
    if (ed && ed.name === entry.name) {
      ed.current = await core.get(`/api/look?kind=theme&name=${encodeURIComponent(entry.name)}`);
      ed.source = entry.source;
      ed.saved = snapshot();
      ed.draft = null;
    }
    await afterSave();
    if (ed && body && body.isConnected) window.SlidePanel.draw();
    toast(`Took back: ${entry.note}.`);
  }

  // ---------------------------------------------------------------- the live drawing
  async function preview() {
    clearTimeout(draftTimer);
    if (!ed) return;
    if (!pending() && !ed.draft) return;
    const sent = await postRaw("/api/look/draft", { kind: "theme", name: ed.name, data: ed.current.data, css: ed.current.css });
    if (!ed) return;
    if (!sent.ok) { toast("The change could not be shown: " + (sent.answer.error || "the draft was refused"), true); return; }
    ed.draft = sent.answer.draft;
    await swapLinks(ed.draft);
  }
  function swapLinks(token) {
    const mine = ++gen;
    const query = token ? "?draft=" + token : "?v=" + Date.now();
    const links = [...document.querySelectorAll("link[rel=stylesheet]")].filter((link) => /\/theme\/looks\/(layouts\.css|theme\/[a-z0-9-]+\.css)(\?|$)/.test(link.getAttribute("href") || ""));
    const bases = [...new Set(links.map((link) => link.getAttribute("href").split("?")[0]))];
    return Promise.all(bases.map((base) => new Promise((resolve) => {
      const last = links.filter((link) => link.getAttribute("href").split("?")[0] === base).pop();
      const next = last.cloneNode();
      next.href = base + query;
      next.onload = next.onerror = () => {
        if (mine !== gen) { next.remove(); resolve(); return; } // a newer drawing is on its way
        for (const link of document.querySelectorAll("link[rel=stylesheet]")) if (link !== next && (link.getAttribute("href") || "").split("?")[0] === base) link.remove();
        resolve();
      };
      last.after(next);
    }))).then(() => { schemeFromTheme(); refreshFills(); Reveal.layout(); });
  }
  // deck.js copies a theme's --slide-background into a slide's data-background-color when the page is drawn
  // (a title slide's fill): those slides are noted, and their fill worked out again after every swap.
  let filled = null;
  function noteFills() {
    filled = [...document.querySelectorAll(".reveal .slides section")].filter((s) => {
      const fill = getComputedStyle(s).getPropertyValue("--slide-background").trim();
      return fill && s.getAttribute("data-background-color") === fill;
    });
  }
  function refreshFills() {
    if (!filled || !filled.length) return;
    for (const s of filled) {
      const fill = getComputedStyle(s).getPropertyValue("--slide-background").trim();
      if (fill) s.setAttribute("data-background-color", fill); else s.removeAttribute("data-background-color");
    }
    try { Reveal.sync(); } catch (error) { /* the fills show at the next redraw */ }
  }
  // The page's dark or light as the theme on show says (deck.js reads --theme-scheme so at load).
  function schemeFromTheme() {
    const dark = getComputedStyle(root).getPropertyValue("--theme-scheme").trim() === "dark";
    root.classList.toggle("dark", dark);
    if (dark) root.classList.remove("light");
  }
  const themeLink = () => [...document.querySelectorAll("link[rel=stylesheet]")].find((link) => /\/theme\/looks\/theme\/[a-z0-9-]+\.css(\?|$)/.test(link.getAttribute("href") || ""));
  // Another theme on the page's slides than the presentation's; answers what was there, for unshowTheme.
  function showTheme(name) {
    const link = themeLink();
    if (!link) return Promise.resolve(null);
    const was = { name: (link.getAttribute("href").match(/theme\/([a-z0-9-]+)\.css/) || [])[1], dark: root.classList.contains("dark"), light: root.classList.contains("light") };
    return new Promise((resolve) => {
      const next = link.cloneNode();
      next.href = `/theme/looks/theme/${name}.css?v=${Date.now()}`;
      next.onload = next.onerror = () => {
        try { link.remove(); schemeFromTheme(); refreshFills(); Reveal.layout(); } finally { resolve(was); }
      };
      link.after(next);
    });
  }
  async function unshowTheme(was) {
    if (!was || !was.name) return;
    await showTheme(was.name);
    root.classList.toggle("dark", was.dark);
    root.classList.toggle("light", was.light);
    Reveal.layout();
  }

  // ---------------------------------------------------------------- the test slide
  const PICTURE = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="480" height="270" viewBox="0 0 480 270"><rect width="480" height="270" fill="#8fb8de"/><circle cx="380" cy="70" r="34" fill="#ffe08a"/><path d="M0 270 150 110l90 90 60-50 180 120z" fill="#3f6e5a"/><path d="M0 270 110 170l120 100z" fill="#2c5244"/></svg>');
  function testText() {
    return `<section id="theme-test" data-layout="two-col">
  <div data-area="1"><h2>A heading in this theme</h2></div>
  <div data-area="2">
    <p>Body text with a <a href="https://example.org">link</a>, <strong>bold</strong>, <em>italic</em> and maths in a line, \\( e^{i\\pi} + 1 = 0 \\).</p>
    <ul>
      <li>A list item
        <ul><li>A second level</li></ul>
      </li>
      <li>Another item</li>
    </ul>
    <blockquote>A quote, as the theme sets quotes.</blockquote>
    <pre><code class="language-python">def greet(name):
    return f"Hello, {name}"  # a comment</code></pre>
  </div>
  <div data-area="3">
    <table class="deck-table size-s">
      <thead><tr><th>Part</th><th>Does</th></tr></thead>
      <tbody><tr><td>Sensor</td><td>senses</td></tr><tr><td>Motor</td><td>moves</td></tr></tbody>
    </table>
    <p>\\[ \\int_0^1 x^2\\,dx = \\tfrac{1}{3} \\]</p>
    <img src="${PICTURE}" alt="A picture" style="width:300px">
  </div>
  <svg class="shape" data-shape="ellipse" data-fill="accent" data-text="A shape" style="position:absolute; left:1000px; top:560px; width:200px; height:100px"></svg>
  <svg class="shape" data-shape="arrow-line" data-stroke="text" data-from="0,0.5" data-to="1,0.5" style="position:absolute; left:820px; top:610px; width:170px; height:2px"></svg>
</section>`;
  }
  function startTest() {
    if (testing || !ed) return;
    if (!internal().peek(testText())) { toast("The test slide cannot be shown now.", true); return; }
    testing = true;
    root.classList.add("tp-testing");
    state();
  }
  function endTest() {
    if (!testing) return;
    testing = false;
    root.classList.remove("tp-testing");
    try { internal().unpeek(); } catch (error) { /* the page is going */ }
    state();
  }

  // ---------------------------------------------------------------- sizes in points
  const pxOf = (v, base) => {
    const s = String(v || "").trim(), n = parseFloat(s);
    if (!Number.isFinite(n)) return null;
    return /em$/.test(s) ? n * base : n;
  };
  const basePx = () => pxOf(ed.current.data.type.base, 16) || 32;
  // A size given in px written back in the unit it had (em stays a multiple of the body text's size).
  function writeSize(key, px) {
    const type = ed.current.data.type, was = String(type[key] || "");
    if (key === "base") { type.base = `${Math.round(px)}px`; return; }
    type[key] = /em$/.test(was) || !was ? `${Math.round((px / basePx()) * 1000) / 1000}em` : `${Math.round(px)}px`;
  }
  const DEFAULT_TYPE = { base: "32px", h1: "2.2em", h2: "1.45em", h3: "1.12em", h4: "1em" };

  // ---------------------------------------------------------------- contrast (WCAG 2)
  function luminance(hex) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }
  const ratio = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  const PAIRS = [["text", "background", "Text", 4.5], ["muted", "background", "Muted text", 4.5], ["heading", "background", "Headings", 3],
    ["accent", "background", "Links and accents", 4.5], ["#ffffff", "accent", "White titles on the accent colour", 3], ["text", "panel", "Text on a panel", 4.5]];
  function hardToRead(p) {
    return PAIRS.filter(([a, b]) => (a.startsWith("#") || p[a]) && p[b]).map(([a, b, words, need]) => ({ words, b, value: ratio(a.startsWith("#") ? a : p[a], p[b]), need }))
      .filter((c) => c.value < c.need);
  }

  // ---------------------------------------------------------------- what the panel shows
  const ROLES = [["background", "Background"], ["text", "Text"], ["heading", "Headings"], ["accent", "Accent"], ["muted", "Muted text"],
    ["panel", "Panels"], ["alert", "Alert"], ["ok", "Good"]];
  const TOKENS = [["Slide number", "{n}"], ["Number of slides", "{total}"], ["Title", "{title}"], ["Short title", "{short_title}"], ["Author", "{author}"],
    ["Date", "{date}"], ["Event", "{event}"], ["Section", "{chapter}"], ["Logo", "logo"]];
  const CODE_LABELS = { background: "Background", text: "Text", keyword: "Keywords", string: "Strings", title: "Names of functions", type: "Types",
    builtin: "Built-ins", number: "Numbers", variable: "Variables", attribute: "Attributes", comment: "Comments", meta: "Meta", class: "Class names", code: "Code in a line" };
  const button = (label, tip, run, className) => { const b = h("button", { type: "button", title: tip || "", className: "tp-btn " + (className || "") }, label); b.addEventListener("click", run); return b; };
  // A group's heading with a (?) that unfolds one line of explanation (as the Layout panel's).
  function heading(text, help) {
    const key = text;
    const note = h("p", { className: "sp-note tp-help-note", hidden: !helpOpen.has(key) }, help);
    const q = h("button", { type: "button", className: "tp-help", title: help }, "?");
    q.setAttribute("aria-label", `About ${text}`);
    q.setAttribute("aria-expanded", String(helpOpen.has(key)));
    q.addEventListener("click", () => {
      const open = !helpOpen.has(key);
      if (open) helpOpen.add(key); else helpOpen.delete(key);
      note.hidden = !open;
      q.setAttribute("aria-expanded", String(open));
    });
    return [h("h4", { className: "tp-h" }, text, q), note];
  }
  const row = (label, control, tip) => h("label", { className: "tp-row", title: tip || "" }, h("span", { className: "tp-label" }, label), control);
  function choice(options, value, set) {
    const select = h("select", { className: "tp-select" }, ...options.map(([v, l]) => h("option", { value: v }, l)));
    select.value = value;
    select.addEventListener("change", () => { set(select.value); changed(); });
    return select;
  }
  // A size in points: a slider, the number beside it.
  function size(key, label, min, max, tip) {
    const px = pxOf(ed.current.data.type[key] || DEFAULT_TYPE[key], basePx()) || 32;
    const said = h("span", { className: "tp-value" }, `${Math.round(px * PT)} pt`);
    const slider = h("input", { type: "range", min: String(min), max: String(max), step: "1", value: String(Math.round(px * PT)), className: "tp-slider" });
    slider.dataset.size = key;
    slider.setAttribute("aria-label", label);
    slider.addEventListener("input", () => {
      const pt = Number(slider.value);
      // (the body text's size changes the headings given as a multiple of it: they keep their points)
      if (key === "base") {
        const keep = ["h1", "h2", "h3", "h4"].map((k) => [k, pxOf(ed.current.data.type[k] || DEFAULT_TYPE[k], basePx())]);
        writeSize("base", pt / PT);
        for (const [k, was] of keep) if (/em$/.test(String(ed.current.data.type[k] || DEFAULT_TYPE[k])) && was) writeSize(k, was);
      } else writeSize(key, pt / PT);
      said.textContent = `${pt} pt`;
      exact();
      changed();
    });
    return h("div", { className: "tp-row tp-size", title: tip || "" }, h("span", { className: "tp-label" }, label), slider, said);
  }
  let exact = () => {}; // (Advanced's exact sizes follow the sliders)

  // ---------------------------------------------------------------- text styles (Benjamin, 2026-12-09)
  // The eight kinds of paragraph (format SPEC 5, the theme's "styles"), each a row that opens to its font, size,
  // colour, bold, italic, capitals and spacing. A value left at "Theme's" is not written: the theme's look stays.
  // Normal text, Title, Heading, Subheading and Small heading have the theme's type sizes (the sliders above).
  const STYLES = [["normal", "Normal text", "base"], ["title", "Title", "h1"], ["subtitle", "Subtitle"], ["heading", "Heading", "h2"],
    ["subheading", "Subheading", "h3"], ["small-heading", "Small heading", "h4"], ["quote", "Quote"], ["caption", "Caption"]];
  const STYLE_FONTS = [["", "Theme's"], ["body", "Body text font"], ["heading", "Heading font"], ["sans", "Sans-serif"], ["serif", "Serif"], ["mono", "Code font"]];
  const STYLE_COLOURS = [["", "Theme's"], ["text", "Text"], ["heading", "Headings"], ["accent", "Accent"], ["muted", "Muted text"], ["alert", "Alert"], ["ok", "Good"]];
  const stylesOpen = new Set();
  function stylesList(data, ro) {
    const styles = () => data.styles || {}; // (read without writing: a theme without styles stays so until one is set)
    const list = h("div", { className: "tp-styles" });
    const own = (key) => { data.styles = data.styles || {}; return (data.styles[key] = data.styles[key] || {}); };
    const put = (key, prop, value) => {
      const s = own(key);
      if (value === "" || value === null || value === undefined) delete s[prop]; else s[prop] = value;
      if (!Object.keys(s).length) delete data.styles[key];
      if (!Object.keys(data.styles).length) delete data.styles;
    };
    const said = (key) => {
      const s = styles()[key] || {}, bits = [];
      if (s.font) bits.push((STYLE_FONTS.find((f) => f[0] === s.font) || [, s.font])[1]);
      if (s.size) bits.push(`${Math.round((pxOf(s.size, basePx()) || 0) * PT)} pt`);
      if (s.colour) bits.push((STYLE_COLOURS.find((c) => c[0] === s.colour) || [, s.colour])[1]);
      if (s.bold !== undefined) bits.push(s.bold ? "bold" : "not bold");
      if (s.italic !== undefined) bits.push(s.italic ? "italic" : "not italic");
      if (s.caps) bits.push({ none: "as typed", all: "capitals", small: "small capitals" }[s.caps]);
      if (s.before || s.after || s.line) bits.push("spacing");
      return bits.join(", ") || "Theme's";
    };
    const yesNo = (key, prop, yes, no) => choice([["", "Theme's"], ["yes", yes], ["no", no]], styles()[key] && styles()[key][prop] !== undefined ? (styles()[key][prop] ? "yes" : "no") : "",
      (v) => put(key, prop, v === "" ? null : v === "yes"));
    // A length in points, written in px (as the theme's sizes): empty is the theme's.
    const points = (key, prop, label, tip) => {
      const now = styles()[key] && styles()[key][prop];
      const input = h("input", { type: "number", min: "0", max: "200", step: "1", className: "tp-exact tp-style-num", placeholder: "Theme's", disabled: ro,
        value: now ? String(Math.round((pxOf(now, basePx()) || 0) * PT)) : "" });
      input.dataset.style = `${key}.${prop}`;
      input.addEventListener("change", () => { const n = parseFloat(input.value); put(key, prop, Number.isFinite(n) ? `${Math.round(n / PT)}px` : null); changed(); summary(); });
      return row(label, input, tip);
    };
    let summary = () => {};
    for (const [key, words, typeKey] of STYLES) {
      const line = h("small", { className: "tp-style-said" });
      const open = h("button", { type: "button", className: "tp-style-head", "aria-expanded": String(stylesOpen.has(key)) }, h("b", {}, words), line);
      open.dataset.style = key;
      const parts = h("div", { className: "tp-style-parts", hidden: !stylesOpen.has(key) });
      open.addEventListener("click", () => {
        const now = !stylesOpen.has(key);
        if (now) stylesOpen.add(key); else stylesOpen.delete(key);
        parts.hidden = !now;
        open.setAttribute("aria-expanded", String(now));
      });
      const s = () => styles()[key] || {};
      const colour = choice(STYLE_COLOURS.concat(s().colour && s().colour.startsWith("#") ? [[s().colour, s().colour]] : []).concat([["#custom", "Other colour…"]]), s().colour || "", (v) => {
        if (v !== "#custom") { put(key, "colour", v); summary(); return; }
        colour.value = s().colour || "";
        if (window.SlideColour) window.SlideColour.open(colour, { title: `${words}: its colour`, value: { kind: "hex", hex: s().colour && s().colour.startsWith("#") ? s().colour : "#000000" }, defaultLabel: false, roles: false,
          pick: (c) => { put(key, "colour", c.hex.toLowerCase()); changed(); window.SlidePanel.draw(); } });
      });
      parts.append(
        row("Font", choice(STYLE_FONTS, s().font || "", (v) => { put(key, "font", v); summary(); })),
        typeKey ? (() => {
          const sized = size(typeKey, "Size", typeKey === "base" ? 12 : 10, typeKey === "base" ? 40 : 110, "The theme's size for this (the same as the slider above)");
          const slider = sized.querySelector("input");
          delete slider.dataset.size;
          slider.dataset.style = `${key}.size`;
          return sized;
        })() : points(key, "size", "Size", "In points; empty: the tool's"),
        row("Colour", colour),
        row("Bold", yesNo(key, "bold", "Bold", "Not bold")),
        row("Italic", yesNo(key, "italic", "Italic", "Not italic")),
        row("Capitals", choice([["", "Theme's"], ["none", "As typed"], ["all", "All capitals"], ["small", "Small capitals"]], s().caps || "", (v) => { put(key, "caps", v); summary(); })),
        points(key, "before", "Space above", "In points, above each paragraph of this kind"),
        points(key, "after", "Space below", "In points, below each paragraph of this kind"),
        row("Line spacing", (() => {
          const input = h("input", { type: "number", min: "0.5", max: "4", step: "0.05", className: "tp-exact tp-style-num", placeholder: "Theme's", disabled: ro, value: s().line ? String(s().line) : "" });
          input.dataset.style = `${key}.line`;
          input.addEventListener("change", () => { const n = parseFloat(input.value); put(key, "line", Number.isFinite(n) ? Math.min(4, Math.max(0.5, n)) : null); changed(); summary(); });
          return input;
        })()));
      for (const control of parts.querySelectorAll("select, input")) control.disabled = ro;
      const was = summary;
      summary = () => { was(); line.textContent = said(key); };
      list.append(h("div", { className: "tp-style" }, open, parts));
    }
    summary();
    return list;
  }

  function drawEditor(into) {
    body = into;
    const data = ed.current.data;
    data.palette = data.palette || {};
    data.type = data.type || {};
    data.type.steps = data.type.steps || {};
    data.fonts = data.fonts || {};
    data.footer = data.footer || { left: "", center: "", right: "" };
    data.logos = data.logos || {};
    const ro = readonly();
    const ours = ed.name === themeNow();
    const used = (ed.current.used || []).length;

    // The theme's name, its state, where it comes from; the test slide.
    const chip = h("span", { className: "tp-state" });
    const test = h("input", { type: "checkbox", className: "tp-test", checked: testing });
    test.addEventListener("change", () => (test.checked ? startTest() : endTest()));
    into.append(h("div", { className: "tp-head" },
      h("div", { className: "tp-name" }, h("b", {}, labelOf(ed.name)), chip),
      h("small", { className: "tp-where" }, (ed.source === "built-in" ? "Built in" : ed.source === "customised" ? "Built in, changed in your library" : "Your library's own")
        + (ours ? " · this presentation's theme" : " · shown here while you edit it") + (used ? ` · used by ${used} presentation${used === 1 ? "" : "s"}` : "")),
      h("label", { className: "tp-test-tick", title: "Shows this slide's place with something of every kind: text, a list, a table, maths, code, a quote, a picture, shapes. Never saved." }, test, " Show on test slide")));

    // Colours: a swatch each; the background's lightness decides whether the theme is dark.
    const colours = h("div", { className: "tp-swatches" });
    const warn = h("div", { className: "tp-contrast" });
    const checkContrast = () => {
      const bad = hardToRead(data.palette);
      warn.replaceChildren(...(bad.length ? bad.map((c) => h("div", { className: "bad", title: `Contrast ${c.value.toFixed(1)} to 1; at least ${c.need} to 1 is easy to read (WCAG AA)` },
        `⚠ ${c.words} hard to read on ${c.b === "accent" ? "the accent" : c.b === "panel" ? "panels" : "the background"}`)) : [h("div", { className: "ok" }, "✓ Everything is easy to read")]));
    };
    // Each colour a swatch that opens the one colour picker (core/colour.js): Custom and the grid, no Default or Theme row
    // (these are the theme's colours themselves); the old and new colour side by side in its ⊕.
    for (const [role, label] of ROLES) {
      const value = data.palette[role] || "#000000";
      const pick = h("button", { type: "button", className: "tp-pick", title: `${label}: click to choose another colour`, disabled: ro });
      pick.style.background = value;
      pick.dataset.role = role;
      pick.dataset.hex = value;
      pick.setAttribute("aria-label", `${label}: ${value}`);
      pick.addEventListener("click", () => {
        if (!window.SlideColour) return;
        const now = data.palette[role] || value;
        window.SlideColour.open(pick, { title: `The theme's ${label.toLowerCase()} colour`, value: { kind: "hex", hex: now }, defaultLabel: false, roles: false,
          pick: (v) => setPalette(role, v.hex) });
      });
      colours.append(h("label", { className: "tp-swatch" }, pick, h("span", {}, label)));
    }
    // A colour of the palette set (the picker or the Advanced codes): the swatch, the code and the contrast follow.
    function setPalette(role, colour) {
      const c = colour.toLowerCase();
      data.palette[role] = c;
      if (role === "background") data.scheme = luminance(c) < 0.35 ? "dark" : "light";
      const code = into.querySelector(`.tp-hex[data-role=${role}]`);
      if (code && code.value !== c) code.value = c;
      const sw = into.querySelector(`.tp-pick[data-role=${role}]`);
      if (sw) { sw.style.background = c; sw.dataset.hex = c; }
      checkContrast();
      changed();
    }
    checkContrast();
    into.append(...heading("Colours", "The theme's colours, used everywhere on its slides. A slide may have colours of its own; those stay."), colours, warn);

    // Text: sizes in points; which font for body text and headings: sans-serif, serif, or any by name (Choose a font…).
    exact = () => {
      for (const input of into.querySelectorAll(".tp-exact[data-size]")) if (document.activeElement !== input) input.value = data.type[input.dataset.size] || "";
    };
    // (A font chosen by name, below, is the select's third entry.)
    const named = (key) => (data.fonts[key] && !/^(sans|serif)$/.test(data.fonts[key]) ? [[data.fonts[key], String(data.fonts[key]).split(",")[0].replace(/["']/g, "").trim()]] : []);
    const fontKind = (key, label) => row(label, choice([["sans", "Sans-serif"], ["serif", "Serif"], ...named(key)], data.fonts[key] || "sans", (v) => { data.fonts[key] = v; }));
    // Choose a font…: the editor's one font list (editor/fontpick.js), for the body text or the headings: the theme's
    // font by name, as Advanced → Fonts by name sets it (a font of your folder or this computer copied into the library).
    const chooseFont = (key, label) => {
      const b = button(label, `Choose the ${label.toLowerCase().replace("…", "")}'s font from the font list (the library's, yours, the tool's, More fonts…)`, () => {
        if (!window.SlideFontPick || !window.SlideToolbar) return;
        const now = named(key)[0];
        window.SlideToolbar.openMenu(b, window.SlideFontPick.entries({ now: now ? now[1] : "", cls: null, theme: false, useTip: `Use it for the theme's ${label.toLowerCase().replace("…", "")}`,
          pick: async (family) => { await window.SlideFontPick.bring(family); data.fonts[key] = `"${family.replace(/["\\]/g, "")}"`; changed(); window.SlidePanel.draw(); } }));
      });
      b.disabled = ro;
      b.dataset.font = key;
      return b;
    };
    const pickFont = h("div", { className: "tp-row tp-choose-font", title: "Any font by name for the body text or the headings: the editor's font list" },
      h("span", { className: "tp-label" }, "Choose a font…"), h("span", { className: "tp-actions" }, chooseFont("body", "Body text…"), chooseFont("heading", "Headings…")));
    into.append(...heading("Text", "Sizes in points, as the editor's text sizes. A heading's size follows the body text's when it is a multiple of it (the exact values are under Advanced)."),
      size("base", "Body text", 12, 40, "The size of ordinary text; lists, tables and quotes follow it"),
      size("h1", "Title", 24, 110, "A title slide's title"), size("h2", "Heading", 18, 80, "Each slide's heading"), size("h3", "Subheading", 14, 60),
      fontKind("body", "Body text in"), fontKind("heading", "Headings in"), pickFont);
    into.append(...heading("Text styles", "How each kind of paragraph looks: a paragraph given a style in the editor (Format → Text style) takes these. "
      + "Theme's means the theme's own look. Formatting set on a paragraph by hand wins over its style."), stylesList(data, ro));

    // Header and footer.
    let lastSlot = null;
    const slots = ["left", "center", "right"].map((slot) => {
      const input = h("input", { type: "text", value: data.footer[slot] || "", className: "tp-slot", spellcheck: false, disabled: ro });
      input.dataset.slot = slot;
      input.addEventListener("focus", () => { lastSlot = input; });
      input.addEventListener("input", () => { data.footer[slot] = input.value; changed(); });
      return row(slot === "center" ? "Middle" : slot[0].toUpperCase() + slot.slice(1), input);
    });
    const tokens = h("div", { className: "tp-tokens" }, ...TOKENS.map(([words, token]) => {
      const b = button(words, token === "logo" ? "The theme's logo (the slot then shows only the logo)" : `Put the ${words.toLowerCase()} into the slot last typed in`, () => {
        const input = lastSlot || slots[0].querySelector("input");
        const at = input.selectionStart ?? input.value.length;
        input.value = token === "logo" ? "logo" : input.value.slice(0, at) + token + input.value.slice(input.selectionEnd ?? at);
        input.dispatchEvent(new Event("input"));
        input.focus();
      }, "tp-token");
      b.disabled = ro;
      return b;
    }));
    into.append(...heading("Header and footer", "What every slide in this theme shows at its top and bottom. A layout or a slide may leave them off; Insert → Header and footer changes one presentation's."),
      row("Header shows", choice([["chapters", "The sections"], ["none", "Nothing"]], data.header || "chapters", (v) => { data.header = v; })),
      ...slots, tokens);

    // Logos, one for light slides and one for dark or coloured ones.
    const logo = (which, label) => {
      const file = data.logos[which];
      const picker = h("input", { type: "file", accept: ".svg,.png,.jpg,.jpeg,.webp", hidden: true });
      picker.addEventListener("change", () => upload(which, picker.files[0]));
      const choose = button(file ? "Change…" : "Choose…", `A picture file for ${label.toLowerCase()}`, () => picker.click());
      choose.disabled = ro;
      return h("div", { className: "tp-row tp-logo" }, h("span", { className: "tp-label" }, label),
        h("span", { className: "tp-logo-pic " + which }, file ? h("img", { src: `/theme/looks/theme/${ed.name}/${file}?v=${Date.now()}`, alt: "" }) : h("i", {}, "None")), choose, picker);
    };
    into.append(...heading("Logos", "The theme's logo, where the footer says Logo: one for light slides, one for dark and coloured slides."),
      logo("light", "On light slides"), logo("dark", "On dark slides"));

    // Advanced: the exact values, the fonts' names, code colours, the theme's own CSS.
    const adv = h("details", { className: "tp-advanced", open: core.pref("editor.theme.advanced", false) === true }, h("summary", {}, "Advanced"));
    adv.addEventListener("toggle", () => core.choose("editor.theme.advanced", adv.open));
    const sub = (text) => h("div", { className: "tp-sub" }, text);
    // Colour codes.
    adv.append(sub("Colour codes"), h("div", { className: "tp-codes" }, ...ROLES.map(([role, label]) => {
      const hex = h("input", { type: "text", value: data.palette[role] || "", maxLength: 7, className: "tp-hex", spellcheck: false, disabled: ro });
      hex.dataset.role = role;
      hex.addEventListener("input", () => {
        const v = hex.value.trim();
        if (!/^#[0-9a-fA-F]{6}$/.test(v)) return;
        setPalette(role, v);
      });
      return row(label, hex);
    })), row("The theme is", choice([["light", "Light (dark text)"], ["dark", "Dark (light text)"]], data.scheme === "dark" ? "dark" : "light", (v) => { data.scheme = v; }),
      "Set by the background's colour; reveal.js's controls and the editor's marks follow it"));
    // Exact sizes (CSS), and the steps A− and A+ go through.
    adv.append(sub("Exact sizes (CSS)"), h("div", { className: "tp-codes" }, ...[["base", "Body text"], ["h1", "Title"], ["h2", "Heading"], ["h3", "Subheading"], ["h4", "Small heading"]].map(([key, label]) => {
      const input = h("input", { type: "text", value: data.type[key] || "", className: "tp-exact", spellcheck: false, placeholder: DEFAULT_TYPE[key], disabled: ro });
      input.dataset.size = key;
      input.addEventListener("input", () => { data.type[key] = input.value.trim(); changed(); });
      input.addEventListener("change", () => { if (body) window.SlidePanel.draw(); });
      return row(label, input, "A size in px, or em for a multiple of the body text's");
    })), sub("The sizes A− and A+ step through (× body text)"), h("div", { className: "tp-codes tp-steps" }, ...[["xs", "Smallest"], ["s", "Small"], ["l", "Large"], ["xl", "Larger"], ["xxl", "Largest"]].map(([key, label]) => {
      const input = h("input", { type: "number", step: "0.05", min: "0.2", max: "5", value: data.type.steps[key] ?? "", className: "tp-step", disabled: ro });
      input.dataset.step = key;
      input.addEventListener("input", () => { if (input.value !== "") { data.type.steps[key] = Number(input.value); changed(); } });
      return row(label, input);
    })));
    // The fonts' names as lists (Choose a font… sets one family), and a font file for the theme.
    const fontFile = h("input", { type: "file", accept: ".woff2,.woff,.ttf,.otf", hidden: true });
    fontFile.addEventListener("change", () => upload("font", fontFile.files[0]));
    const addFont = button("Add a font file…", "A .woff2, .woff, .ttf or .otf file, kept in the theme's folder so the slides draw it offline", () => fontFile.click());
    addFont.disabled = ro;
    // The Fonts window (core/fonts.js), as the font menu's More fonts…: what there is, Add from Google Fonts, Remove.
    const moreFonts = button("More fonts…", "Every font there is: the library's, yours, the tool's and this computer's; get one from Google Fonts",
      () => core.fontsWindow({ toast, changed: async () => { window.SLIDE_LOOKS = await core.get("/api/looks"); } }));
    adv.append(sub("Fonts by name"), ...[["sans", "Sans-serif"], ["serif", "Serif"], ["mono", "Code"]].map(([key, label]) => {
      const input = h("input", { type: "text", value: data.fonts[key] || "", className: "tp-font", spellcheck: false, disabled: ro });
      input.dataset.font = key;
      input.addEventListener("input", () => { data.fonts[key] = input.value; changed(); });
      return row(label, input, "Font names in order of preference, the first one this computer has is used");
    }), h("div", { className: "tp-actions" }, addFont, moreFonts, fontFile), (ed.current.fonts || []).length ? h("p", { className: "sp-note" }, "In the theme: " + ed.current.fonts.join(", ")) : null);
    // Code colours, from a style.
    const styles = looks().code_styles || {};
    const from = choice([["", "Start from a style…"], ...Object.keys(styles).map((s) => [s, s[0].toUpperCase() + s.slice(1)])], "", (v) => {
      if (!v) return;
      data.code = { ...styles[v] };
      window.SlidePanel.draw();
    });
    from.disabled = ro;
    const shownCode = { ...(styles.monokai || {}), ...(data.code || {}) };
    adv.append(sub("Code colours"), row("Style", from), h("div", { className: "tp-codes" }, ...(looks().code_roles || Object.keys(CODE_LABELS)).map((role) => {
      const pick = h("button", { type: "button", className: "tp-pick", disabled: ro });
      const put = (c) => { pick.style.background = c; pick.dataset.hex = c; pick.setAttribute("aria-label", `${CODE_LABELS[role] || role}: ${c}`); };
      put(shownCode[role] || "#808080");
      pick.dataset.code = role;
      pick.addEventListener("click", () => {
        if (!window.SlideColour) return;
        window.SlideColour.open(pick, { title: `Code: ${CODE_LABELS[role] || role}`, value: { kind: "hex", hex: pick.dataset.hex }, defaultLabel: false, roles: false,
          pick: (v) => { data.code = { ...(data.code || {}), [role]: v.hex }; put(v.hex); changed(); } });
      });
      return row(CODE_LABELS[role] || role, pick);
    })));
    // The frame, and the theme's own CSS.
    const frame = h("input", { type: "checkbox", checked: Boolean(data.frame), disabled: ro });
    frame.addEventListener("change", () => { data.frame = frame.checked; changed(); });
    const css = h("textarea", { className: "tp-css", spellcheck: false, rows: 10, disabled: ro }, ed.current.css || "");
    css.addEventListener("input", () => { ed.current.css = css.value; changed(); });
    adv.append(sub("Slide frame"), h("label", { className: "tp-tick" }, frame, " Header and footer at the window's edges, the slide filling it"),
      sub("The theme's own CSS"), css);
    into.append(adv);

    // Library: copies, use, reset, delete.
    if (!ro) {
      const actions = [
        button("Duplicate…", "A copy of this theme under another name, in your library", duplicateNow),
        data.scheme !== "dark" ? button("Make a dark one…", "A dark theme of your library's own that keeps everything of this one but its colours", duplicateDarkNow) : null,
        !ours ? button("Use in this presentation", "Draw this presentation in this theme", useNow, "primary") : null,
        ed.source === "customised" ? button("Back to built-in…", "Throw your library's changes to it away and use the tool's own again", resetNow) : null,
        ed.source === "library" ? button("Delete theme…", "Take this theme out of your library (its history keeps it)", deleteNow, "danger") : null,
      ].filter(Boolean);
      into.append(...heading("Library", "This theme is in your library: every presentation drawn in it changes with it. Duplicate it to change a copy only."),
        h("div", { className: "tp-actions tp-library" }, ...actions));
    }
    const others = h("button", { type: "button", className: "sp-row tp-others" });
    others.insertAdjacentHTML("beforeend", window.SlideToolbar.svg("theme"));
    others.append(h("span", { className: "sp-row-text" }, h("b", {}, "All themes"), h("small", {}, "Choose or edit another")));
    others.addEventListener("click", async () => { if (await stop()) window.SlidePanel.draw(); });
    into.append(others);
    state();
  }
  // The chip: saved, waiting, read only, the test slide.
  function state() {
    if (!body || !ed) return;
    const chip = body.querySelector(".tp-state");
    if (!chip) return;
    const ro = readonly();
    chip.className = "tp-state" + (pending() ? " pending" : "");
    chip.textContent = ro ? "Read only" : pending() ? (autosaving() ? "Saving…" : "Not saved") : "Saved";
    chip.title = ro ? "The tutorial that comes with the tool: themes are changed in a library of your own"
      : pending() ? (autosaving() ? "Saved by itself in a moment" : `Not saved yet: ${core.keys.label("editor.save")} saves`) : `Every change is saved; ${core.keys.label("editor.undo")} takes it back`;
    const test = body.querySelector(".tp-test");
    if (test) test.checked = testing;
  }

  // ---------------------------------------------------------------- new, duplicate, use, reset, delete (the page's own questions)
  const nameField = (value) => [{ name: "label", label: "Name", value, hint: "As the Themes panel will show it" }];
  const needName = (v) => (v.label ? "" : "Give it a name.");
  // (As core/looks-forms.js's fileName, which the editor does not load: free among the themes and layouts.)
  function fileName(label, fallback) {
    return core.freeName(core.slug(label, fallback), [...(looks().themes || []), ...(looks().layouts || [])].map((l) => l.name));
  }
  async function duplicateNow() {
    if (!(await save())) return;
    const label = labelOf(ed.name);
    const answer = await core.ask({ title: `Duplicate ${label}`, text: "A copy of this theme in your library, to change as you like. This presentation keeps its theme until you choose Use in this presentation.",
      fields: nameField(`${label} (copy)`), action: "Duplicate", check: needName });
    if (!answer || !ed) return;
    const sent = await postRaw("/api/look/duplicate", { kind: "theme", name: ed.name, to: fileName(answer.label, "theme"), label: answer.label });
    if (!sent.ok) { toast(sent.answer.error || "Not duplicated.", true); return; }
    await afterSave();
    toast(`Made ${answer.label}, a copy of ${label}. You are editing the copy now.`);
    await edit(sent.answer.name);
  }
  async function duplicateDarkNow() {
    if (!(await save())) return;
    const label = labelOf(ed.name);
    const answer = await core.ask({ title: `A dark theme from ${label}`, text: `It keeps everything of ${label} but its colours: a dark set made from them, which you can change.`,
      fields: nameField(`${label.replace(/\s+light$/i, "")} dark`), action: "Make it", check: needName });
    if (!answer || !ed) return;
    const sent = await postRaw("/api/look/duplicate-dark", { kind: "theme", name: ed.name, to: fileName(answer.label, "dark"), label: answer.label });
    if (!sent.ok) { toast(sent.answer.error || "Not made.", true); return; }
    await afterSave();
    toast(`Made ${answer.label}: ${label}'s look with dark colours. Change them here; the rest follows ${label}.`);
    await edit(sent.answer.name);
  }
  async function useNow() {
    if (!(await save())) return;
    const name = ed.name;
    await stop();
    await window.SlidePanel.ws().setTheme({ name });
    await edit(name); // (drawn in place: the editor goes on with the theme, now the presentation's)
  }
  async function resetNow() {
    const label = labelOf(ed.name);
    if (!(await core.ask({ title: `${label} back to built-in?`, text: "Your library's changes to it are thrown away and the tool's own is used again. The library's history keeps them.", action: "Back to built-in", danger: true }))) return;
    clearTimeout(saveTimer);
    const sent = await postRaw("/api/look/reset", { kind: "theme", name: ed.name });
    if (!sent.ok) { toast(sent.answer.error || "Not reset.", true); return; }
    ed.current = await core.get(`/api/look?kind=theme&name=${encodeURIComponent(ed.name)}`);
    ed.source = "built-in";
    ed.saved = snapshot();
    ed.draft = null;
    await afterSave();
    window.SlidePanel.draw();
    toast(`${label} is the tool's own again.`);
  }
  // The one delete warning (core/delete.js): the theme's card, every presentation drawn in it (the server's list, asked afresh).
  async function deleteNow() {
    const label = labelOf(ed.name), ours = ed.name === themeNow();
    let users = (ed.current.users || []);
    try { users = (await core.get(`/api/look?kind=theme&name=${encodeURIComponent(ed.name)}`)).users || users; } catch (error) { /* the list it had */ }
    const item = (looks().themes || []).find((t) => t.name === ed.name);
    const fallback = labelOf(looks().default_theme || "generic");
    if (!(await core.deleteWarning({ title: `Delete the theme ${label}?`,
      things: [{ name: label, id: ed.name, swatch: item ? core.themeSwatch(item) : null }],
      goes: "The theme goes from your library: its colours, fonts, logos and styles.",
      users: users.map((u) => ({ name: u.title, id: u.id, href: core.urls.show(u.key) })), noun: "presentation", other: false,
      then: `They keep their slides and are drawn in ${fallback} instead.`,
      none: "No presentation uses it.", keeps: "The library's history keeps a copy." }))) return;
    clearTimeout(saveTimer);
    const sent = await postRaw("/api/look/delete", { kind: "theme", name: ed.name, force: users.length > 0 });
    if (!sent.ok) { toast(sent.answer.error || "Not deleted.", true); return; }
    ed.saved = snapshot();
    await stop("discard");
    await afterSave();
    window.SlidePanel.draw();
    toast(`Deleted ${label}. The library's history keeps it.`);
    // This presentation drawn in place in the theme it falls back to; other presentations are not on this page.
    if (ours) await window.SlidePanel.ws().drawTheme({ ...(window.SlideDeck.deck.theme || {}), name: looks().default_theme || "generic" });
  }
  // A logo or a font file: what was changed saved first, then the file put in the theme's folder.
  async function upload(role, file) {
    if (!file || !ed) return;
    if (!(await save())) return;
    try {
      const response = await fetch(`/api/look/upload?name=${encodeURIComponent(ed.name)}&role=${role}&file=${encodeURIComponent(file.name)}`,
        { method: "POST", headers: { "X-Slide-Deck": "1", "Content-Type": "application/octet-stream" }, body: file });
      const answer = await response.json();
      if (!response.ok || answer.error) throw new Error(answer.error || response.statusText);
      ed.current = await core.get(`/api/look?kind=theme&name=${encodeURIComponent(ed.name)}`);
      ed.saved = snapshot();
      if (ed.source === "built-in") ed.source = "customised";
      await afterSave();
      window.SlidePanel.draw();
      toast(role === "font" ? `Added the font ${answer.file}.` : `The logo ${role === "light" ? "on light slides" : "on dark slides"} is ${answer.file} now.`);
    } catch (error) { toast("Not added: " + error.message, true); }
  }

  // ---------------------------------------------------------------- keys
  // Before the editor's own (capture): Ctrl+Z right after a change not saved yet saves it first, so the one
  // Undo takes it back; Ctrl+S saves; Esc leaves a field of the panel, then the test slide.
  window.addEventListener("keydown", (event) => {
    if (!ed) return;
    const is = (action) => core.keys.is(event, action);
    const inPanel = event.target.closest && event.target.closest(".sp-panel");
    const field = inPanel && event.target.closest("input, textarea, select");
    if (event.key === "Escape") {
      if (event.target.closest && event.target.closest("dialog")) return;
      if (field) { event.preventDefault(); event.stopPropagation(); event.target.blur(); return; }
      if (testing) { event.preventDefault(); event.stopPropagation(); endTest(); return; }
      return;
    }
    if (is("editor.save") && pending()) { event.preventDefault(); event.stopPropagation(); save(); return; }
    if (is("editor.undo") && !(field && event.target.matches("input[type=text], textarea"))) {
      if (pending() || saving) {
        event.preventDefault();
        event.stopPropagation();
        save().then((done) => { if (done && window.SlideWorkspace && window.SlideWorkspace.undo) window.SlideWorkspace.undo(); });
      } else if (field) {
        // (a slider or a colour has the focus: the editor's one Undo all the same)
        event.preventDefault();
        event.stopPropagation();
        if (window.SlideWorkspace && window.SlideWorkspace.undo) window.SlideWorkspace.undo();
      }
    }
  }, true);
  // Leaving the page: what was changed is sent once more, the page not waiting for it.
  window.addEventListener("pagehide", () => {
    if (!pending() || readonly() || !autosaving()) return;
    try { core.post("/api/look/save", { kind: "theme", name: ed.name, data: ed.current.data, css: ed.current.css }, { keepalive: true }).catch(() => {}); } catch (error) { /* lost */ }
  });
  window.addEventListener("beforeunload", (event) => { if (pending() && !autosaving()) { event.preventDefault(); event.returnValue = ""; } });
  Reveal.on("slidechanged", () => { if (testing) { testing = false; root.classList.remove("tp-testing"); state(); } });

  window.SlideThemePanel = {
    edit, stop, closed, takeBack, save, copy: copyToEdit,
    editing: () => (ed ? ed.name : null),
    draw: (into) => drawEditor(into),
    testing: () => testing,
    state: () => (ed ? { name: ed.name, source: ed.source, pending: pending(), testing } : null),
  };
})();
