// fonts.js: the Fonts window, one for the editor (the font menu's and the theme's More fonts…) and the library page
// (Fonts… beside the tabs), loaded on first use (core.js, fontsWindow); and the question after an import whose fonts
// Google Fonts has (fontsOffer, from core/convert.js).
//
// The window lists every font there is under four headings, in the order a font is looked for (app/backend/fonts.py):
// the library's fonts/ folder, your own fonts folder (beside the preferences), the fonts that come with the tool, the
// fonts installed on this computer. Each row draws a line in its font, only once the row is in view (a computer may
// have hundreds installed). A search over Google Fonts' families, from the list the tool keeps (theme/fonts/google-
// fonts.json: no request until Add), and Add: the font fetched by the server (/api/fonts/look; the request holds its
// name only), then its name, styles, size and licence shown and asked about before anything is kept (/api/fonts/keep:
// the library's fonts/ and your fonts folder). Remove for the library's fonts and your own, asked first, saying what
// in the library still uses it. Esc closes the window (one layer); ui.scale sizes it as the other popups (chrome.css).
// Opened from the editor's font list (how.use), each row has Use, and a font added from Google Fonts is used at once:
// either puts it on what was selected (editor/fontpick.js) and closes the window.
window.SlideFonts = (() => {
  const core = window.SlideCore;
  const h = core.h;
  const SAMPLE = "The quick brown fox jumps over the lazy dog";
  const GROUPS = [
    ["library", "In this presentation or library", "in the library's fonts folder"],
    ["personal", "Yours (your fonts folder)", "in your fonts folder"],
    ["shipped", "Shipped with the tool", "comes with the tool"],
    ["installed", "Installed on this computer", "installed here"],
  ];
  const LICENCE = "open licence (Google Fonts)";
  const sizeOf = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + " MB" : Math.max(1, Math.round(n / 1e3)) + " kB");
  const both = (names) => (names.length < 2 ? names.join("") : names.slice(0, -1).join(", ") + " and " + names[names.length - 1]);
  let catalogue = null;  // [[family, "r b i bi"], …], most used first
  let faces = 0;         // (the previews' own FontFace names: fw-1, fw-2 …)

  const loadCatalogue = () => catalogue ? Promise.resolve(catalogue)
    : core.get("/theme/fonts/google-fonts.json").then((data) => (catalogue = data.families || [])).catch(() => (catalogue = []));

  // ---------------------------------------------------------------- fetching, asked about before anything is kept
  // One or more fonts by Google Fonts' name: each fetched (held by the server, nothing kept), then one question with
  // each one's styles, size and licence; Keep keeps them all. Resolves to the families kept ([] for none).
  async function fetchAndAsk(names, toast) {
    const say = toast || (() => {});
    const found = [];
    say(`Asking Google Fonts for ${both(names)}…`);
    for (const name of names) {
      try {
        found.push(await core.post("/api/fonts/look", { name }));
      } catch (error) {
        say(error.message, true);
        if (/could not be reached/.test(error.message)) return [];  // (no network: the rest would say the same)
      }
    }
    if (!found.length) return [];
    const line = (f) => h("li", {}, h("b", {}, f.family), `: ${f.styles.join(", ")}; ${f.size}; ${f.licence} (`,
      h("a", { href: f.link, target: "_blank", rel: "noopener" }, "its licence"), ")" + (f.from === "personal" ? "; from your fonts folder, nothing fetched" : ""));
    const total = found.reduce((n, f) => n + f.bytes, 0);
    const keep = await core.ask({ title: found.length === 1 ? `Keep ${found[0].family}?` : "Keep these fonts?", wide: true, action: found.length === 1 ? "Keep it" : "Keep them",
      text: [h("ul", { className: "fw-found" }, ...found.map(line)),
        `${found.length === 1 ? "It goes" : `They go (${sizeOf(total)} in all)`} into the library's fonts folder, as one version, so the presentation keeps ${found.length === 1 ? "it" : "them"} on any computer, and into your own fonts folder for your other libraries.`] });
    if (!keep) { say("Nothing was kept."); return []; }
    const kept = [];
    for (const f of found) {
      try {
        await core.post("/api/fonts/keep", { token: f.token });
        kept.push(f.family);
      } catch (error) { say(`${f.family}: ${error.message}`, true); }
    }
    if (kept.length) say(`Kept ${both(kept)}: the slides that name ${kept.length === 1 ? "it" : "them"} draw in ${kept.length === 1 ? "it" : "them"} now.`);
    return kept;
  }

  // After an import (core/convert.js): its fonts not available here, [{family, stand, google}]. Those Google Fonts has:
  // one question, Get or Not now (Not now keeps the look-alikes). Those it has not are listed with their look-alike.
  async function offer(fonts, toast) {
    const theirs = fonts.filter((f) => f.google), not = fonts.filter((f) => !f.google);
    if (!theirs.length) return [];
    const names = theirs.map((f) => f.google);
    const get = await core.ask({ title: "Get its fonts from Google Fonts?", wide: true, action: "Get", cancel: "Not now",
      text: [`This file uses ${both(names)}; get ${names.length === 1 ? "it" : "them"} from Google Fonts?`,
        h("ul", { className: "fw-found" }, ...theirs.map((f) => h("li", {}, h("b", {}, f.google), `: ${LICENCE}; the size is shown before anything is kept`
          + (f.stand ? `. Until then ${f.stand}, of the same letter widths, stands in.` : ".")))),
        ...(not.length ? [`Google Fonts does not have ${both(not.map((f) => f.family))}: ` + not.map((f) => f.stand ? `${f.stand} stands in for ${f.family}` : `the theme's font stands in for ${f.family}`).join("; ") + "."] : []),
        "Only the fonts' names are sent. Not now keeps the look-alikes; the Fonts window (Fonts…) gets them later."] });
    return get ? fetchAndAsk(names, toast) : [];
  }

  // ---------------------------------------------------------------- the window
  let open_ = null;
  function open(how = {}) {
    if (open_) { open_.focus(); return open_.done; }
    const toast = how.toast || (() => {});
    const dialog = h("dialog", { className: "fonts-window" });
    dialog.setAttribute("aria-label", "Fonts");
    let finish;
    const done = new Promise((resolve) => { finish = resolve; });
    const shut = () => { if (!open_) return; open_ = null; seen.disconnect(); dialog.close(); dialog.remove(); finish(); };
    dialog.addEventListener("cancel", (event) => { event.preventDefault(); shut(); });
    // (Esc closes the window only: the page under it never hears it, one layer at a time; a question over it takes its own.)
    dialog.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); shut(); } else event.stopPropagation(); });
    const close = h("button", { type: "button", className: "fw-close", title: "Close (Esc)" }, "✕");
    close.addEventListener("click", shut);
    const search = h("input", { type: "search", className: "fw-search", placeholder: "Search Google Fonts (Roboto, Open Sans, Lato …)", autocomplete: "off", spellcheck: false });
    search.setAttribute("aria-label", "Search Google Fonts' families");
    const results = h("ul", { className: "fw-results", hidden: true });
    const body = h("div", { className: "fw-groups" });
    dialog.append(h("div", { className: "fw-head" }, h("h2", {}, "Fonts"), close),
      h("p", { className: "fw-note" }, "Every font the slides can be drawn in, looked for in this order. A font of the library travels with it; one you add from Google Fonts goes into the library and into your own fonts folder."),
      h("label", { className: "fw-find" }, h("span", {}, "Get a font from Google Fonts"), search), results, body);

    let data = { library: [], personal: [], shipped: [], installed: [] };
    // (Here: the library holds it, or the tool; one only in your fonts folder is added by a copy, nothing fetched.)
    const have = () => new Set([...data.library, ...data.shipped].map((f) => f.family.replace(/[\s_-]/g, "").toLowerCase()));
    const keyOf = (name) => name.replace(/[\s_-]/g, "").toLowerCase();

    // The previews: drawn when a row comes into view, a file's font loaded once.
    const seen = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        seen.unobserve(entry.target);
        const sample = entry.target.querySelector(".fw-sample"), { file, family } = entry.target.dataset;
        if (!file) { sample.style.fontFamily = `"${family}"`; continue; }
        const name = `fw-${++faces}`;
        const face = new FontFace(name, `url(/theme/looks/fonts/${encodeURIComponent(file)})`);
        face.load().then((loaded) => { document.fonts.add(loaded); sample.style.fontFamily = `"${name}"`; })
          .catch(() => { sample.textContent = "(this file could not be drawn)"; });
      }
    }, { root: body, rootMargin: "200px 0px" });

    function row(group, font, where) {
      const family = typeof font === "string" ? font : font.family;
      const r = h("div", { className: "fw-row" });
      r.dataset.family = family;
      if (font.regular) r.dataset.file = font.regular;
      const said = typeof font === "string" ? where : `${where}; ${font.files.length} file${font.files.length === 1 ? "" : "s"}, ${sizeOf(font.bytes)}`;
      r.append(h("span", { className: "fw-name" }, family), h("span", { className: "fw-sample" }, SAMPLE), h("span", { className: "fw-where" }, said));
      if (how.use) {
        const use = h("button", { type: "button", className: "fw-use", title: `${how.useTip || "Use it"}: ${family}` }, "Use");
        use.addEventListener("click", () => { shut(); how.use(family); });
        r.append(use);
      }
      if (group === "library" || group === "personal") {
        const remove = h("button", { type: "button", className: "fw-remove", title: group === "library" ? "Take it out of the library's fonts folder (the history keeps it)" : "Take it out of your fonts folder" }, "Remove");
        remove.addEventListener("click", () => removeNow(family, group));
        r.append(remove);
      }
      seen.observe(r);
      return r;
    }
    function draw() {
      seen.disconnect();
      body.replaceChildren(...GROUPS.map(([group, heading, where]) => {
        const fonts = data[group] || [];
        return h("section", { className: "fw-group" }, h("h3", {}, heading, h("small", {}, ` ${fonts.length}`)),
          ...(fonts.length ? fonts.map((f) => row(group, f, where)) : [h("p", { className: "fw-none" }, group === "personal" ? "None yet: a font you add from Google Fonts is kept here too." : "None.")]));
      }));
      dialog.querySelectorAll(".fw-group").forEach((s, i) => (s.dataset.group = GROUPS[i][0]));
      if (search.value.trim()) find();
    }
    async function reload() {
      try { data = await core.get("/api/fonts"); } catch (error) { toast(`The fonts could not be listed: ${error.message}`, true); }
      draw();
    }
    async function changed() {
      await reload();
      if (how.changed) await how.changed();
    }

    function find() {
      const q = search.value.trim().toLowerCase();
      if (!q) { results.hidden = true; results.replaceChildren(); return; }
      const mine = have();
      const hits = (catalogue || []).filter(([name]) => name.toLowerCase().includes(q));
      hits.sort((a, b) => (b[0].toLowerCase().startsWith(q) ? 1 : 0) - (a[0].toLowerCase().startsWith(q) ? 1 : 0));
      results.replaceChildren(...hits.slice(0, 12).map(([name, faces_]) => {
        const there = mine.has(keyOf(name));
        const add = h("button", { type: "button", className: "fw-add", disabled: there || data.own === false,
          title: data.own === false ? "Open a library of your own to keep fonts in (./slide library init)" : there ? "It is here already" : `Fetch ${name} from Google Fonts; its size and licence are shown before anything is kept` }, there ? "Here" : "Add");
        add.addEventListener("click", async () => {
          const kept = await fetchAndAsk([name], toast);
          if (!kept.length) return;
          if (how.use) { shut(); if (how.changed) await how.changed(); how.use(kept[0]); return; } // (from the font list: on what was selected)
          await changed();
        });
        const words = { r: "regular", b: "bold", i: "italic", bi: "bold italic" };
        return h("li", {}, h("span", { className: "fw-name" }, name), h("span", { className: "fw-where" }, faces_.split(" ").map((f) => words[f]).filter(Boolean).join(", ") || "other weights only"), add);
      }));
      if (!hits.length) results.replaceChildren(h("li", { className: "fw-none" }, `Google Fonts has no family named like "${search.value.trim()}".`));
      results.hidden = false;
    }
    search.addEventListener("input", () => loadCatalogue().then(find));

    async function removeNow(family, group) {
      let users = [];
      try { users = (await core.post("/api/fonts/remove", { family, where: group })).users || []; } catch (error) { toast(error.message, true); return; }
      // The one delete warning (core/delete.js): the font as a sample, every theme, presentation and slide that names it.
      const sample = h("span", { className: "fw-sample" }, "Aa Bb Cc");
      sample.style.cssText = `display: grid; place-items: center; font: 22px "${family.replace(/"/g, "")}", sans-serif; color: var(--ui-text);`;
      const yes = await core.deleteWarning({ title: `Remove ${family}?`,
        things: [{ name: family, swatch: sample }],
        goes: group === "library" ? "Its files go out of the library's fonts folder." : "Its files go out of your fonts folder; libraries that hold their own copy keep it.",
        users: users.map((u) => ({ name: u })), heading: `Still used by ${users.length === 1 ? "one thing" : users.length + " things"}:`,
        then: `${users.length === 1 ? "It is" : "They are"} drawn in another font once it has gone.`,
        none: "Nothing in the library uses it.",
        keeps: group === "library" ? "The library's history keeps a copy." : "Your fonts folder keeps no history: these files are gone for good." });
      if (!yes) return;
      try {
        await core.post("/api/fonts/remove", { family, where: group, really: true });
        toast(`Removed ${family}.`);
      } catch (error) { toast(error.message, true); }
      await changed();
    }

    document.body.append(dialog);
    open_ = dialog;
    open_.done = done;
    dialog.showModal();
    // (Inside the window at any zoom: the library page zooms its whole body by ui.scale, the editor its popups.)
    dialog.style.maxHeight = Math.floor((innerHeight - 48) / (dialog.currentCSSZoom || 1)) + "px";
    search.focus();
    setTimeout(() => { if (open_ === dialog && !dialog.contains(document.activeElement)) search.focus(); });  // (a menu that gives the focus back as it closes)
    reload();
    return done;
  }

  return { open, offer, fetchAndAsk };
})();
