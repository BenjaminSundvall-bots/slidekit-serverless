// overflow.js: the editor's "Runs over ▾" marks on a slide with layout areas: what runs past its area's bottom
// marked red, with Fit text and Continue on a new slide (the rule is below). Only the editor page loads it
// (editor/main.js, before editor.js), and editor.js makes it once with what it measures and changes: the slide's
// state read fresh each time (`now`), its own helpers; it keeps nothing of its own but the marks and the menu (ui).
window.SlideOverflow = (ed) => {
  const { now, el, toast, ui, deck, liveOf, rectOf, sourceOf, setStyle, endText, commit, retext, scale, planLayout, whenPictures } = ed;
  const { sectionIn, outsideAreas, withAreas } = window.SlideSource;
  // A list is the <ul>/<ol> its text thing holds, <div class="el el-text"> (format 2.0).
  const { inner, thingOf } = window.SlideSource.THINGS;
  const root = document.documentElement;

  // Overflow (Benjamin, 2026-12-03: areas are independent): what runs past its area's bottom stays where it is, marked
  // red, with Fit text (its things' text made smaller, as a size of their own in the file, until it fits) and
  // Continue on a new slide (the part that runs over moves to a copy of the slide right after: same layout, the
  // title kept, a list split between its items). A boxed area ends at its box; a flow area at the slide body's
  // bottom padding. Nothing is ever done by itself; the mark is the editor's own (never in the file or the viewer).
  function overflowing() {
    const { plan, source, section, drag } = now();
    const slide = plan && source && sectionIn(source);
    if (!slide || !section || drag || root.classList.contains("layout-look")) return [];
    const body = section.querySelector(".slide-body");
    const bodyLimit = body ? rectOf(body).y + rectOf(body).h - (parseFloat(getComputedStyle(body).paddingBottom) || 0) : 648;
    const flowLimit = bodyLimit;
    const bottomOf = (shown) => { const q = rectOf(shown); return shown.classList.contains("deck-slot") ? q.y + shown.scrollHeight : q.y + q.h; };
    const found = [];
    // Linked areas: what runs over goes on in the next (theme/flow.js flow), so each is measured by what is drawn in
    // it: the last, or one whose first thing is taller than it.
    const onto = (a) => (a.attrs.find(([n]) => n === "data-continues") || [])[1];
    const from = new Map(plan.filter(onto).map((a) => [onto(a), a.name]));
    for (const a of plan) {
      if (onto(a) || from.has(a.name)) {
        // (an area with a box of its own: what is drawn in its wrapper, measured to its box's bottom; theme/flow.js flow())
        const wrap = body && [...body.children].find((c) => c.classList.contains("deck-area") && c.dataset.area === a.name);
        const flowLimit = wrap ? rectOf(wrap).y + rectOf(wrap).h : bodyLimit;
        const drawn = [...(wrap ? wrap.children : body ? body.children : [])].filter((c) => (wrap || c.dataset.inArea === a.name) && c.getClientRects().length && !c.matches("aside, script, style, template"));
        const over = drawn.filter((c) => bottomOf(c) > flowLimit + 1);
        if (!over.length) continue;
        const chain = [a.name];
        while (from.has(chain[0]) && !chain.includes(from.get(chain[0]))) chain.unshift(from.get(chain[0]));
        const next = (name) => onto(plan.find((one) => one.name === name) || { attrs: [] });
        while (next(chain[chain.length - 1]) && !chain.includes(next(chain[chain.length - 1]))) chain.push(next(chain[chain.length - 1]));
        const xs = over.map(rectOf), left = Math.min(...xs.map((q) => q.x));
        // The chain's things in the order they flow: the first area's in the file's order, then the next one's own.
        const things = [...slide.children].filter((c) => !outsideAreas(c) && chain.includes(c.getAttribute("data-in-area")))
          .map((c, k) => [c, k]).sort((p, q) => chain.indexOf(p[0].getAttribute("data-in-area")) - chain.indexOf(q[0].getAttribute("data-in-area")) || p[1] - q[1]).map((p) => p[0]);
        // Where Continue on a new slide breaks it: the first thing drawn in the area that runs over (in the page's
        // order, which is the flow's), or the first of its list's items that does.
        let at = -1, split = -1;
        const first = over[0], firstList = inner(first);
        const items = /^(ul|ol)$/.test(firstList.localName) && rectOf(first).y < flowLimit ? [...firstList.children].filter((li) => li.localName === "li") : [];
        const li = items.find((one) => bottomOf(one) > flowLimit + 1);
        const fromLi = li && sourceOf(li);
        if (fromLi && fromLi.parentElement && things.includes(thingOf(fromLi.parentElement))) {
          at = things.indexOf(thingOf(fromLi.parentElement));
          const k = [...fromLi.parentElement.children].filter((one) => one.localName === "li").indexOf(fromLi);
          if (k > 0) split = k;
        } else {
          at = things.indexOf(sourceOf(first));
        }
        found.push({ area: a.name, limit: flowLimit, things, at: Math.max(at, 0), split, canContinue: at > 0 || (at === 0 && split > 0), linked: true,
          box: { x: left, y: flowLimit, w: Math.max(...xs.map((q) => q.x + q.w)) - left, h: Math.max(...over.map(bottomOf)) - flowLimit } });
        continue;
      }
      const style = ((a.attrs.find(([n]) => n === "style") || [])[1]) || "";
      const px = (side) => parseFloat((style.match(new RegExp(`(?:^|;)\\s*${side}\\s*:\\s*(-?[\\d.]+)px`)) || [])[1]);
      const limit = Number.isFinite(px("top")) && Number.isFinite(px("height")) ? px("top") + px("height") : flowLimit;
      const things = [...slide.children].filter((c) => !outsideAreas(c) && c.getAttribute("data-in-area") === a.name);
      const i = things.findIndex((t) => { const s = liveOf(t); return s && s.getClientRects().length && bottomOf(s) > limit + 1; });
      if (i < 0) continue;
      const shown = liveOf(things[i]);
      let split = -1;
      if (/^(ul|ol)$/.test(inner(things[i]).localName) && rectOf(shown).y < limit) {
        const items = [...inner(shown).children].filter((li) => li.localName === "li");
        const k = items.findIndex((li) => { const q = rectOf(li); return q.y + q.h > limit + 1; });
        if (k > 0) split = k;
      }
      const moving = things.slice(i).map(liveOf).filter((s) => s && s.getClientRects().length);
      const xs = moving.map(rectOf), left = Math.min(...xs.map((q) => q.x));
      found.push({ area: a.name, limit, things, at: i, split, canContinue: i > 0 || split > 0,
        box: { x: left, y: limit, w: Math.max(...xs.map((q) => q.x + q.w)) - left, h: Math.max(...moving.map(bottomOf)) - limit } });
    }
    return found;
  }
  function hideOverflow() {
    (ui.overflow || []).forEach((mark) => mark.remove());
    ui.overflow = null;
  }
  function showOverflow() {
    const { on, index, section } = now();
    const found = on && index >= 0 ? overflowing() : [];
    // (the slide list marks a slide that runs over: outline.js)
    const holder = on && index >= 0 && section ? section.closest("[data-file]") : null;
    if (holder) document.dispatchEvent(new CustomEvent("slide-overflow", { detail: { slide: holder.dataset.file, over: found.length > 0 } }));
    // The same marks are kept when nothing changed (a click on one's button must find it still there).
    const key = JSON.stringify(found.map((o) => [o.area, o.canContinue, ...Object.values(o.box).map(Math.round)]));
    if (ui.overflow && key === ui.overflowKey && ui.overflow.every((mark) => mark.isConnected)) return;
    hideOverflow();
    ui.overflowKey = key;
    ui.overflow = found.map((o) => {
      const mark = el("div", { className: "edit-ui edit-overflow", title: `Runs past the bottom of its area (${o.area})` });
      Object.assign(mark.style, { left: o.box.x + "px", top: o.box.y + "px", width: o.box.w + "px", height: Math.max(o.box.h, 4) + "px" });
      mark.style.setProperty("--k", String(1 / scale()));
      const menu = el("button", { type: "button", className: "edit-overflow-button", title: "Fit text, or continue on a new slide" }, "Runs over ▾");
      menu.dataset.area = o.area;
      menu.addEventListener("pointerdown", (event) => event.stopPropagation());
      menu.addEventListener("click", (event) => { event.stopPropagation(); overflowMenu(o.area, menu); });
      mark.append(menu);
      section.append(mark);
      return mark;
    });
  }
  // The one menu (core/menu.js) under its button; pressed again, it closes.
  function overflowMenu(area, button) {
    const o = overflowing().find((one) => one.area === area);
    if (!o) return;
    ui.overflowMenu = window.SlideMenu.open(button, [
      { id: "fit", label: "Fit text", tip: "Make the text smaller until it fits", run: () => fitOverflow(o.area) },
      { id: "continue", label: "Continue on a new slide", enabled: o.canContinue, run: () => continueOverflow(o.area),
        tip: o.canContinue ? "Nothing here fits on the slide: Fit text instead" : "Nothing in this area fits on the slide: Fit text instead" },
    ], { gap: 4, focus: true, label: "Runs over", names: { menu: "edit-ui edit-overflow-menu", row: "edit-overflow-item", tool: false }, closed: () => { ui.overflowMenu = null; } });
  }
  function closeOverflowMenu() {
    const was = ui.overflowMenu;
    ui.overflowMenu = null;
    return !!was && was.close();
  }
  function fitOverflow(area) {
    if (whenPictures(fitOverflow, arguments)) return;
    const { section } = now();
    endText();
    const o = overflowing().find((one) => one.area === area);
    if (!o) return;
    const shown = o.things.map(liveOf).filter(Boolean), base = shown.map((s) => parseFloat(getComputedStyle(s).fontSize));
    const was = shown.map((s) => s.style.fontSize);
    let k = 1;
    for (let step = 0.95; step >= 0.5 - 1e-9; step -= 0.05) {
      shown.forEach((s, n) => { s.style.fontSize = (base[n] * step).toFixed(1) + "px"; });
      if (window.SlideShapes && window.SlideShapes.flow) window.SlideShapes.flow(section); // (linked areas run on anew)
      k = step;
      if (!overflowing().some((one) => one.area === area)) break;
    }
    shown.forEach((s, n) => { s.style.fontSize = was[n]; });
    o.things.forEach((t, n) => { if (shown[n]) setStyle(t, { "font-size": Math.round(base[n] * k) + "px" }); });
    commit(true);
    if (overflowing().some((one) => one.area === area)) toast("It still runs over at half its size: Continue on a new slide, or take some out.", false, 6000);
  }
  async function continueOverflow(area) {
    if (whenPictures(continueOverflow, arguments)) return;
    const { source, plan, index, LOOKS } = now();
    endText();
    const o = overflowing().find((one) => one.area === area);
    if (!o || !o.canContinue || !window.SlideOutline || !deck.slides[index]) return;
    const slide = sectionIn(source), all = [...slide.children];
    const moving = new Set(o.things.slice(o.split > 0 ? o.at + 1 : o.at));
    const listAt = o.split > 0 ? o.things[o.at] : null;
    // The new slide: the title area's things and what moves (a split list keeps its later items); nothing else.
    const next = source.cloneNode(true), nextSlide = sectionIn(next), nextKids = [...nextSlide.children];
    all.forEach((kid, k) => {
      const copy = nextKids[k];
      if (kid === listAt) { [...inner(copy).children].filter((li) => li.localName === "li").slice(0, o.split).forEach((li) => li.remove()); return; }
      const titled = !!kid.getAttribute("data-in-area") && kid.getAttribute("data-in-area") === window.SlideSource.headingArea(planLayout());
      if (!moving.has(kid) && !(titled && !outsideAreas(kid)) && !copy.matches("script, style, template")) copy.remove();
    });
    const nextText = withAreas(next, plan);
    // This slide: what moves taken out, as one step (Ctrl+Z here brings it back).
    const keep = source.cloneNode(true), keepKids = [...sectionIn(keep).children];
    all.forEach((kid, k) => {
      if (kid === listAt) [...inner(keepKids[k]).children].filter((li) => li.localName === "li").slice(o.split).forEach((li) => li.remove());
      else if (moving.has(kid)) keepKids[k].remove();
    });
    retext(withAreas(keep, plan));
    await window.SlideOutline.act("after", "made", index, [{ copy: deck.slides[index].file, text: nextText, fresh: true }], "continued on a new slide");
  }
  return { show: showOverflow, closeMenu: closeOverflowMenu };
};
