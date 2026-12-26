// matching.js: Select matching (Benjamin, 2026-12-04, from a comparison with Figma, PowerPoint, Google Slides
// and Canva): the things on this slide like the one selected, selected with it. Same fill (a text box's or
// shape's data-fill), Same outline (a shape's or line's stroke, its width and dashes), Same text style (font,
// size, weight, slant and colour as drawn), Same kind (the same type of thing: a text, a picture, a shape, a line,
// a table, a chart, a group, a video, code…). The first thing selected is the one matched; it stays the
// main one. In the right-click menu of a thing and in Edit; the whole presentation is stamped SOON (a selection
// lives on one slide). Nothing is written: it only selects.
window.SlideMatching = (() => {
  const host = () => window.SlideEditor.host;

  // A thing's kind is its type, read as the tools read it (tools.js chain, the one tools rule): a heading, a paragraph
  // and a list are all text.
  const kindOf = (thing) => window.SlideTools.chain(thing)[0].type;
  const fillOf = (el) => host().attr(el, "data-fill") || null;
  const outlineOf = (thing) => { const el = host().inner(thing); return (el.localName === "svg" && el.getAttribute("data-shape")
    ? [el.getAttribute("data-stroke") || "", el.getAttribute("data-width") || "", el.getAttribute("data-dash") || ""].join("|") : null); };
  // How its text is drawn: the first piece of text in it, as the page draws it.
  function textOf(el) {
    const shown = host().liveOf(el);
    if (!shown || !shown.textContent.trim() || /^(img|svg|video|iframe)$/.test(host().inner(el).localName)) return null;
    const walker = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    const first = walker.nextNode(), at = first ? first.parentElement : shown, c = getComputedStyle(at);
    return [c.fontFamily, Math.round(parseFloat(c.fontSize)), c.fontWeight, c.fontStyle, c.color].join("|");
  }
  const WAYS = [
    { id: "fill", label: "Same fill", what: "the same fill", of: fillOf },
    { id: "outline", label: "Same outline", what: "the same outline", of: outlineOf },
    { id: "text", label: "Same text style", what: "the same text style", of: textOf },
    { id: "kind", label: "Same kind", what: "", of: kindOf },
  ];
  const PLURAL = { text: "texts", picture: "pictures", video: "videos", audio: "sounds", table: "tables", chart: "charts", code: "code blocks",
    shape: "shapes", line: "lines", contents: "contents lists", group: "groups" };

  function select(way) {
    const h = host(), el = h.selected;
    if (!el) return;
    const want = way.of(el);
    if (want === null) return;
    const all = h.things().filter((one) => one === el || way.of(one) === want);
    const others = all.filter((one) => one !== el);
    h.selectThese([el, ...others]);
    const kind = way.id === "kind" ? PLURAL[want] || "things of this kind" : "";
    if (!others.length) h.toast(`No other thing on this slide has ${way.id === "kind" ? "this kind" : way.what}.`);
    else h.toast(`Selected ${all.length} ${way.id === "kind" ? kind : "things with " + way.what} on this slide.`);
  }
  // The menu's entries: greyed where the thing selected has no such setting (a picture has no text style).
  function entries() {
    const h = host(), el = h.selected;
    return [
      ...WAYS.map((way) => ({ label: way.label, enabled: () => !!el && h.things().includes(el) && way.of(el) !== null,
        why: () => (el && way.of(el) === null ? `This thing has no ${way.label.replace("Same ", "")}.` : ""), run: () => select(way) })),
      "-",
      { label: "In the whole presentation", soon: "Select matching across every slide of the presentation; a selection lives on one slide today." },
    ];
  }
  return { entries };
})();
