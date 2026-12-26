// Where a slide is used (0.2, Better than PowerPoint idea 1): the bar's "Used in N" opens this
// panel. It lists every presentation that shows the slide, each place by its number and section
// (hidden ones marked), and a click or Enter opens that presentation's editor at that very place
// (this presentation: the slide list goes there). Under them, the slides that look like copies of
// this one (app/backend/uses.py tells them by their words), each with "Show this slide there instead",
// so the presentations showing a stale copy show this slide itself: fixed once, everywhere.
// Keys: ↑ ↓ between the rows, Enter opens, Esc closes and gives the focus back to the button.
// For the editor's menus: the command is SlideUses.open(anchor), "Where
// is this slide used…" (Slide menu), with no key of its own.
(() => {
  "use strict";
  const core = window.SlideCore;
  let pop = null;
  let back = null; // the element the focus goes back to on close

  const el = core.h;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  function close() {
    if (!pop) return;
    pop.remove();
    pop = null;
    document.removeEventListener("pointerdown", away, true);
    window.removeEventListener("keydown", keys, true);
    if (back && back.isConnected) back.focus();
    back = null;
  }
  // (A press on the button that opened it is left to the button, which closes it.)
  function away(event) { if (pop && !pop.contains(event.target) && !(back && back.contains(event.target))) close(); }
  function rows() { return pop ? [...pop.querySelectorAll(".us-row, .us-instead")] : []; }
  function keys(event) {
    if (!pop) return;
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const all = rows();
      if (!all.length) return;
      event.preventDefault();
      event.stopPropagation();
      const at = all.indexOf(document.activeElement);
      all[(at + (event.key === "ArrowDown" ? 1 : -1) + all.length) % all.length].focus();
    }
  }

  // One place: "Slide 4 · Results", hidden ones said so; `here` marks the one on screen.
  function placeRow(talk, spot, { deck, view, slide, here }) {
    const where = [`Slide ${spot.n}`, spot.section ? spot.section : "", spot.hidden ? "hidden" : ""].filter(Boolean).join(" · ");
    const mine = talk.talk === deck.name;
    const row = el("button", { type: "button", className: "us-row" + (here ? " here" : ""),
      title: mine ? (here ? "This is the place on screen" : "Go to this place in the slide list") : `Open ${talk.title} in a new tab, at this slide` },
    el("span", { className: "us-where" }, where), el("span", { className: "us-go" }, mine ? (here ? "here" : "go") : "open ↗"));
    row.addEventListener("click", () => {
      if (mine) { close(); if (!here) view.go(spot.n - 1); return; }
      window.open(core.urls.editor(talk.talk, slide, spot.n), "_blank");
    });
    return row;
  }

  async function useInstead(copy, slide, api, refresh) {
    const where = [...new Set(copy.uses.map((u) => u.title))];
    if (!where.length) return;
    const choice = await api.ask(`Show this slide instead of its copy in ${plural(where.length, "presentation", "presentations")}?`, [
      `${where.join(", ")} ${where.length === 1 ? "shows" : "show"} ${copy.folder}, which looks like a copy of this slide (${Math.round(copy.alike * 100)}% the same words).`,
      "They will show this slide at the same places instead, hidden or not as before, so a change made here shows there too.",
      `The copy's folder stays in the library, used by nothing; the library page's Slides tab can delete it. The History panel (the clock) can put this back.`,
    ], [["instead", "Show this slide there"], ["cancel", "Cancel"]], "cancel");
    if (choice !== "instead") return;
    try {
      const done = await core.post("/api/use-instead", { copy: copy.slide, slide });
      api.toast(`${where.join(", ")} ${where.length === 1 ? "shows" : "show"} this slide now.` + (done.history ? ` (No version was recorded: ${done.history})` : ""), Boolean(done.history));
      refresh();
    } catch (error) { api.toast("Nothing was changed: " + error.message, true); }
  }

  function draw(found, { deck, view, api, slide, onChange }, anchor) {
    const here = view.here() + 1;
    const mine = found.places.find((t) => t.talk === deck.name);
    const others = found.places.filter((t) => t.talk !== deck.name);
    const body = [];
    if (mine) {
      body.push(el("div", { className: "us-label" }, "This presentation"));
      for (const spot of mine.places) body.push(placeRow(mine, spot, { deck, view, slide, here: spot.n === here }));
    }
    body.push(el("div", { className: "us-label" }, others.length ? "Other presentations" : "No other presentation shows it"));
    for (const talk of others) {
      body.push(el("div", { className: "us-talk" }, talk.title));
      for (const spot of talk.places) body.push(placeRow(talk, spot, { deck, view, slide, here: false }));
    }
    if (found.copies.length) {
      body.push(el("div", { className: "us-label" }, `Copies of this slide (${found.copies.length})`));
      body.push(el("p", { className: "us-note" }, "These look like copies: a change made here does not reach them. Showing this slide in their place fixes it once, everywhere."));
      for (const copy of found.copies) {
        const users = copy.uses.length ? copy.uses.map((u) => `${u.title}, slide ${u.n}`).join("; ") : "not in any presentation";
        const item = el("div", { className: "us-copy" },
          el("div", { className: "us-copy-name" }, el("b", {}, copy.title || copy.folder), el("span", {}, ` · ${copy.folder} · ${Math.round(copy.alike * 100)}% the same words`)),
          el("div", { className: "us-copy-uses" }, users));
        if (copy.uses.length) item.append(core.button("Show this slide there instead", "Those presentations show this slide at the same places instead of the copy",
          () => useInstead(copy, slide, api, async () => { await open(anchor, { deck, view, api, slide, onChange }); if (onChange) onChange(); }), "us-instead"));
        body.push(item);
      }
    }
    const shut = el("button", { type: "button", className: "us-close", title: "Close (Esc)", ariaLabel: "Close" }, "×");
    shut.addEventListener("click", close);
    const total = found.places.length;
    // (.tb-pop: the editor's own keys leave a small window alone, editor.js keyDown.)
    return el("div", { className: "tb-pop us-pop", role: "dialog", ariaLabel: "Where this slide is used" },
      el("div", { className: "us-head" }, el("b", {}, total > 1 ? `Used in ${plural(total, "presentation", "presentations")}` : "Used only in this presentation"), shut),
      el("div", { className: "us-path" }, `slides/${slide}`),
      ...body);
  }

  // Opens the panel under `anchor` for the slide `slide` (its key), in the presentation `deck`.
  async function open(anchor, options) {
    let found;
    try { found = await core.get("/api/uses?slide=" + encodeURIComponent(options.slide)); } catch (error) { options.api.toast("Could not list where this slide is used: " + error.message, true); return; }
    const keep = back || anchor;
    if (pop) { pop.remove(); pop = null; }
    pop = draw(found, options, anchor);
    back = keep;
    document.body.append(pop);
    core.place(pop, anchor);
    document.addEventListener("pointerdown", away, true);
    window.addEventListener("keydown", keys, true);
    const first = pop.querySelector(".us-row.here") || pop.querySelector(".us-row, .us-instead");
    if (first) first.focus();
    // (A slide's places as the page knows them, for the bar's count: the other presentations' uses.)
    return found;
  }

  window.SlideUses = { open, close, isOpen: () => Boolean(pop) };
})();
