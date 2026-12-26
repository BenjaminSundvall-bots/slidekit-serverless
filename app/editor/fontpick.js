// fontpick.js: the one font list (Benjamin, 2026-12-09). The row's font box, Format → Colour and font → Font, the
// floating toolbar's Aa button (all the registry's one tool "font-family", toolbar.js) and the Themes panel's Choose a
// font… (theme-panel.js) open it.
//
// In it, in this order: the theme's fonts (Body text's, Headings', its serif and monospace: classes, so that a change of
// theme changes them), the fonts this presentation already uses, the library's, your fonts folder's and the tool's own,
// each written in itself, then More fonts… (the Fonts window, core/fonts.js), whose Use, or a font added from Google
// Fonts there, puts the font on what was selected. The fonts installed on this computer are reached through More fonts…
// only: a computer may have hundreds, and the window already lists them, each drawn as it comes into view.
//
// Picking a font is manual formatting, the top of the four levels (docs/TEXT-AND-LAYOUT.md §8): font-family in the style
// of the words selected while typing (editor/text.js), of the whole text when it is Selected, of the table cell typed in,
// of a shape. A font of your fonts folder or of this computer is first copied into the library's fonts/ (/api/fonts/bring,
// app/backend/fonts.py bring), so that the talk draws in it everywhere and its exports carry it; nothing is ever fetched.
// One Ctrl+Z per pick. Clear formatting, a text style and Use the presentation's theme take it off.
window.SlideFontPick = (() => {
  const core = window.SlideCore;
  const host = () => window.SlideEditor && window.SlideEditor.host;
  const key = (name) => String(name || "").replace(/[\s_-]/g, "").toLowerCase();
  const first = (list) => String(list || "").split(",")[0].trim().replace(/^["']|["']$/g, "");
  const THEME = [["", "Body text"], ["font-heading", "Headings"], ["font-serif", "Serif"], ["font-mono", "Monospace"]];
  // Each group's heading in the list (the menus' group heading, toolbar.js openMenu), and what a font's tip says of it.
  const FROM = [["library", "the library's", "The library's"], ["personal", "yours", "Yours"], ["shipped", "comes with the tool", "Shipped with the tool"]];
  let listing = null; // /api/fonts: the library's, yours, the tool's (and the installed names, which the window shows)
  const load = () => core.get("/api/fonts").then((data) => (listing = data)).catch(() => (listing = listing || { library: [], personal: [], shipped: [], installed: [] }));

  // The family a theme's class draws in here (the first of its list), read from a probe in the slide shown.
  function drawnIn(cls) {
    const into = document.querySelector(".reveal .slides section.present") || document.querySelector(".reveal .slides section");
    if (!into) return "";
    const probe = document.createElement("span");
    if (cls) probe.className = cls;
    into.append(probe);
    const family = first(getComputedStyle(probe).fontFamily);
    probe.remove();
    return family;
  }
  // The fonts this presentation's slides name themselves, as last saved and as on the page now.
  function used() {
    const deck = window.SlideDeck, texts = ((deck && deck.deck && deck.deck.slides) || []).map((s) => s.text || "");
    const live = [...document.querySelectorAll('.reveal .slides [style*="font-family"]')].map((el) => `font-family:${el.style.fontFamily};`);
    return deck && deck.slideFonts ? deck.slideFonts(texts.join("\n") + "\n" + live.join("\n")) : [];
  }
  const where = (family) => {
    if (!listing) return "";
    for (const [group] of FROM) if ((listing[group] || []).some((f) => key(f.family) === key(family))) return group;
    return (listing.installed || []).some((name) => key(name) === key(family)) ? "installed" : "";
  };

  // A font made the library's where it is only in your folder or on this computer (nothing fetched); then declared.
  async function bring(family) {
    const place = where(family);
    if (place === "personal" || place === "installed") {
      try {
        const done = await core.post("/api/fonts/bring", { family });
        if (done.said) host() && host().toast(done.said, true, 9000);
        else if (done.written) load();
      } catch (error) { if (host()) host().toast(error.message, true); }
    }
    if (window.SlideDeck && window.SlideDeck.needFonts) await window.SlideDeck.needFonts([family]);
  }

  // The list's entries. `target`: { now: the family drawn now ("" when several), cls: the theme's class set now (or
  // null), mixed, theme: offer the theme's own fonts (the selection's list; not the Themes panel's), pick(family, cls) }.
  function entries(target) {
    if (!listing) load();
    const out = [], seen = new Set();
    const font = (family, note, group) => {
      if (!family || seen.has(key(family))) return null;
      seen.add(key(family));
      // (One line, the name written in itself; the group's heading says where it is from.)
      return { id: "font-" + key(family), label: family, font: family, radio: true, on: !target.mixed && target.cls === null && key(target.now) === key(family),
        tip: `${family} (${note}): a font of its own, over the text style and the theme`, run: () => target.pick(family, null, group) };
    };
    if (target.theme) {
      out.push({ heading: "The theme's" });
      for (const [cls, label] of THEME) {
        const family = drawnIn(cls);
        out.push({ id: "font-theme-" + (cls || "body"), label, aside: family, font: family, radio: true,
          on: !target.mixed && target.cls === cls, tip: `${label}: the theme's font for it (${family}); it follows a change of theme`, run: () => target.pick("", cls) });
      }
    }
    const groups = [["In this presentation", used().map((f) => font(f, "in this presentation", where(f)))]];
    for (const [group, note, heading] of FROM) groups.push([heading, ((listing && listing[group]) || []).map((f) => font(f.family, note, group))]);
    for (const [heading, list] of groups) { const shown = list.filter(Boolean); if (shown.length) out.push({ heading }, ...shown); }
    // (Drawn in themselves: the files of the library's, yours and the tool's declared; the browser loads a face when drawn.)
    if (window.SlideDeck && window.SlideDeck.needFonts) window.SlideDeck.needFonts(out.filter((e) => e && e.font && e.id && !e.id.startsWith("font-theme-")).map((e) => e.font));
    out.push("-", { id: "more-fonts", label: "More fonts…", tip: "Every font there is: the library's, yours, the tool's and this computer's (Use puts one on the text); get one from Google Fonts",
      run: () => core.fontsWindow({ toast: host() ? host().toast : undefined, use: (family) => target.pick(family, null), useTip: target.useTip || "Use it for what is selected",
        changed: load }) });
    return out;
  }

  // ------------------------------------------------------------------ on what is selected
  // What is selected now, as the list marks it: { now, cls, mixed }.
  function selection(c) {
    const h = host(), at = window.SlideText ? window.SlideText.state() : {};
    const el = c && c.cell ? c.cell : h && h.selected && h.inner(h.selected);
    const cls = el ? THEME.map((t) => t[0]).find((name) => name && el.classList.contains(name)) || "" : "";
    const sel = getSelection(), node = h && h.editing && sel.rangeCount ? sel.getRangeAt(0).startContainer : null;
    const at_ = node && (node.nodeType === 1 ? node : node.parentElement);
    const own = !!(el && /font-family/.test(el.getAttribute("style") || "")) || !!(at_ && h.editing.live.contains(at_) && at_.closest('[style*="font-family"]'));
    return { now: at.font || "", mixed: !!at.fontMixed, cls: own ? null : cls };
  }
  // The font put on the selection: a family of its own, or the theme's (cls: "" its body text's, font-heading …).
  async function apply(family, cls) {
    const h = host();
    if (!h || !h.selected) return;
    if (window.SlideText) window.SlideText.keep(); // (the words selected kept while the font is brought in)
    if (family) await bring(family);
    const el = h.inner(h.selected), c = window.SlideTools.ctx(), kind = c.kind;
    const list = family ? `'${family.replace(/["'\\;{}<>]/g, "")}'` : null;
    const classes = (target) => { target.classList.remove(...THEME.map((t) => t[0]).filter(Boolean)); if (cls) target.classList.add(cls); if (!target.classList.length) target.removeAttribute("class"); };
    const range = getSelection().rangeCount ? getSelection().getRangeAt(0) : null;
    if (c.cell && (!range || range.collapsed)) {
      // The cell typed in, whole (words chosen in it: as in a text, below).
      h.styleCell((cell) => { for (const t of [cell, h.liveOf(cell)]) if (t) classes(t); h.setStyle(cell, { "font-family": list }); });
      h.refresh();
    } else if (kind === "shape") {
      for (const t of [el, h.liveOf(el)]) if (t) classes(t);
      h.setStyle(el, { "font-family": list });
      h.commit(true);
      h.place();
      h.refresh();
    } else if (window.SlideText) window.SlideText.apply({ font: family || "", fontClass: cls || "" });
  }
  // The list for what is selected (the row's box, Format, the floating toolbar).
  const forSelection = (c) => ({ ...selection(c), theme: true, pick: (family, cls) => apply(family, cls) });

  load();
  return { entries, forSelection, apply, bring, load };
})();
