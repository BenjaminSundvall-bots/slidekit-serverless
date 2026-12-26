// flow.js: linked areas and the stack of things in each. deck.js loads it when a slide has linked areas (data-continues) and
// calls flow(section) whenever the slide is fitted; an exported file holds it when it needs it (convert/html_out.py).
window.SlideFlow = (() => {
  // Linked areas (docs/TEXT-AND-LAYOUT.md §7, part 2): an area that continues in another (data-continues on its
  // <div data-area> in the file, kept as the section's data-flow when the areas are drawn) sends what runs past the
  // area's bottom into that area: the first whole thing that runs over and every one after it, in their order, before
  // the things that area has of its own (Benjamin, 2026-12-22: a thing is never split, not a list either). Only in the
  // page: the file keeps every thing in the area it was written in, so what ran on comes back when there is room. The
  // first thing in an area stays there even when it is taller than the area, and runs over; those after it go on.
  // Nothing moves while text is typed in the slide.
  // Each linked area is a stack of its own (a column's things one under another, whatever stands beside them): the
  // layout puts them in one cell, and each is moved down under the one before it by --flow-y (CSS translate, so
  // nothing else of the layout moves and the theme's rules for the slide body's things still reach them).
  function stack(body, names) {
    const k = body.getBoundingClientRect().height / (body.offsetHeight || 1) || 1;
    const gap = parseFloat(getComputedStyle(body).rowGap) || 0;
    for (const name of names) {
      const things = [...body.children].filter((el) => el.dataset.inArea === name && !el.matches("aside, script, style, template") && !/position\s*:\s*absolute/.test(el.getAttribute("style") || ""));
      things.forEach((el) => el.style.removeProperty("--flow-y"));
      let bottom = null, after = 0;
      for (const el of things) {
        if (!el.getClientRects().length) continue;
        const style = getComputedStyle(el);
        if (bottom !== null) {
          const want = bottom + (after + gap + (parseFloat(style.marginTop) || 0)) * k;
          const top = el.getBoundingClientRect().top;
          if (Math.abs(want - top) > 0.5) el.style.setProperty("--flow-y", ((want - top) / k).toFixed(1) + "px");
        }
        bottom = el.getBoundingClientRect().bottom;
        after = parseFloat(style.marginBottom) || 0;
      }
    }
  }
  function flow(section) {
    const links = (section.dataset.flow || "").split(" ").filter(Boolean).map((link) => link.split(">"));
    const body = links.length && section.querySelector(":scope > .slide-body");
    if (!body || !body.getClientRects().length) return;
    // While the editor glides a thing to its place it is not where it stands, and nothing may be measured (editor.js, glide).
    if ([...body.children].some((el) => el.gliding)) return;
    const names = [...new Set(links.flat())];
    // While text is typed in the slide nothing moves to another area; each area's stack follows the typing.
    if (document.activeElement && document.activeElement.isContentEditable && body.contains(document.activeElement)) { stack(body, names); return; }
    // The last run undone first: each thing back where it stood (a comment marks the spot of one that left a boxed
    // area or the body) and in its own area.
    for (const el of body.querySelectorAll("[data-flowed]")) {
      if (el.flowMark) { el.flowMark.replaceWith(el); el.flowMark = null; }
      if (el.flowArea === null) delete el.dataset.inArea; else el.dataset.inArea = el.flowArea === undefined ? el.dataset.flowed : el.flowArea;
      delete el.dataset.flowed;
    }
    stack(body, names);
    const outside = (el) => el.matches("aside, script, style, template") || /position\s*:\s*absolute/.test(el.getAttribute("style") || "");
    // A linked area with a box of its own is its wrapper (.deck-area, kept for every boxed area in a link when the
    // slide is drawn), a column by itself; one without a box stands in the body, stacked by stack().
    const boxOf = (name) => [...body.children].find((el) => el.classList.contains("deck-area") && el.dataset.area === name) || null;
    for (const [from, to] of links) {
      const src = boxOf(from), dst = boxOf(to);
      const r = body.getBoundingClientRect(), k = r.height / (body.offsetHeight || r.height || 1);
      const limit = src ? src.getBoundingClientRect().bottom : r.bottom - (parseFloat(getComputedStyle(body).paddingBottom) || 0) * k;
      const things = src ? [...src.children].filter((el) => !outside(el)) : [...body.children].filter((el) => el.dataset.inArea === from && !outside(el));
      const i = things.findIndex((el) => el.getBoundingClientRect().bottom > limit + 1);
      if (i < 0) continue;
      const moving = things.slice(Math.max(i, 1)); // (the first alone is too tall: it stays, the rest go on)
      if (!moving.length) continue;
      for (const el of moving) {
        if (el.dataset.flowed) continue; // (run on twice along a chain: its first spot and area are the ones kept)
        el.dataset.flowed = from;
        el.flowArea = el.hasAttribute("data-in-area") ? el.dataset.inArea : null;
      }
      // Into a boxed area: at its top, before its own things. Into one without a box: in the body, as area `to`, and
      // from a box before that area's first thing there. A thing that leaves its parent leaves a mark to come back to.
      const leave = (el) => { if (!el.flowMark) { el.flowMark = document.createComment("flow"); el.before(el.flowMark); } };
      if (dst) {
        for (const el of moving) { leave(el); delete el.dataset.inArea; el.style.removeProperty("--flow-y"); }
        dst.prepend(...moving);
      } else if (src) {
        const anchor = [...body.children].find((el) => el.dataset.inArea === to && !outside(el)) || null;
        for (const el of moving) { leave(el); el.dataset.inArea = to; }
        for (const el of moving) body.insertBefore(el, anchor);
      } else for (const el of moving) el.dataset.inArea = to;
      stack(body, names); // (the next link measures the area this one filled)
    }
  }
  return { flow };
})();
