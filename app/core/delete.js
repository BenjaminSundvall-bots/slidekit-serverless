// delete.js: the one warning before anything is deleted for good (ROADMAP 0.5 item 8; DECISIONS 2026-12-10).
// Every page that deletes a slide file, a theme, a layout, a font or slides with a presentation asks
// through it (SlideCore.deleteWarning), never a question of its own: what goes, with its picture; every
// other thing that loses it (a presentation, a slide), each with where; what happens to them, in plain
// words; what keeps a copy. Its confirm button says what it does: "Delete everywhere" when something
// else loses it, "Delete" when nothing does. Enter never presses it (only a click or Space does); Esc and
// Cancel close it; Cancel has the focus. Built on SlideCore.ask (core.js), so the order, the look, ui.scale
// and Esc are the other questions'. Loaded on first use, with delete.css.
(() => {
  const core = window.SlideCore, h = core.h;
  const counted = (n, noun) => `${n} ${noun}${n === 1 ? "" : "s"}`;

  // A thing's name, and its id small beside it where another in the same list has the same name (a slide's
  // name is its own words, SlideCore.slideTitle; its folder, its id, tells two of one name apart).
  function namer(list) {
    const seen = {};
    for (const x of list) seen[x.name] = (seen[x.name] || 0) + 1;
    return (x) => [h("span", { className: "dw-name" }, x.name), x.id && seen[x.name] > 1 ? h("small", { className: "dw-id" }, x.id) : null];
  }
  // A thing's picture: a slide's own (its address, /api/slide-thumb), or an element (a theme's swatch card).
  // Where no picture can be drawn, its name stands in its place.
  function pictureOf(x, width) {
    const box = h("span", { className: "dw-pic" });
    box.style.width = width + "px";
    if (x.swatch) { box.append(x.swatch); return box; }
    const words = () => box.replaceChildren(h("span", { className: "dw-pic-words" }, x.name));
    if (!x.picture || core.pictures.known() === false) { words(); return box; }
    box.append(core.pictures.load(h("img", { alt: "" }), x.picture, words));
    return box;
  }
  // Slides' other presentations, one row each: a thing's `uses` ([{talk, title, n}], n its place there from 1, as
  // /api/library and the editor's `shared.users` have them), gathered by presentation, with the places in it.
  function presentationsOf(things) {
    const talks = new Map();
    for (const x of things) {
      for (const u of x.uses || []) {
        if (!talks.has(u.talk)) talks.set(u.talk, { name: u.title || u.talk, id: u.talk, places: [] });
        talks.get(u.talk).places.push({ thing: x.name, n: u.n });
      }
    }
    const several = things.filter((x) => (x.uses || []).length).length > 1;
    const ns = (list) => list.map((p) => p.n).sort((a, b) => a - b);
    return [...talks.values()].map((t) => {
      const first = Math.min(...ns(t.places));
      const where = several
        ? [...new Set(t.places.map((p) => p.thing))].map((name) => { const its = ns(t.places.filter((p) => p.thing === name)); return `${name}: slide${its.length > 1 ? "s" : ""} ${its.join(", ")}`; }).join("; ")
        : `slide${t.places.length > 1 ? "s" : ""} ${ns(t.places).join(", ")}`;
      return { name: t.name, id: t.id, href: core.urls.show(t.id, first - 1), where };
    });
  }
  // The stylesheet before the question (lazy() asks for it beside this file; a question drawn before it lands jumps).
  function styled() {
    const link = document.querySelector('link[href="/core/delete.css"]');
    if (!link || link.sheet) return Promise.resolve();
    return new Promise((done) => { link.addEventListener("load", done, { once: true }); link.addEventListener("error", done, { once: true }); setTimeout(done, 1500); });
  }

  // how: {
  //   title:   the question ("Delete “Doomed”?"),
  //   things:  what is deleted, [{ name, id, picture (an address) | swatch (an element), uses }]; a slide's `uses`,
  //            the other presentations that show it ([{talk, title, n}]), make the list below when `users` is left out,
  //   goes:    what goes, in plain words ("Its file goes from the library."),
  //   users:   every other thing that loses it, [{ name, id, href, where, picture }] (none: []),
  //   noun:    what a user is ("presentation", "slide"): "Used in 2 other presentations:" ("other": false, a
  //            theme's, where this presentation is one of them: "Used in 2 presentations:"); or
  //   heading: that line's own words ("Still used by:"),
  //   then:    what happens to the users ("Each of them loses the slide."),
  //   none:    the line said instead of the list when nothing else uses it ("No other presentation shows it."),
  //   keeps:   what keeps a copy ("The library's history keeps a copy."),
  //   option:  one more thing to choose with it, a box that is not ticked: { label ("Also delete its 3 slides that
  //            nothing else uses"), hint },
  //   instead: a gentler way out beside Delete: { key, label, tip } ("Archive instead") }
  // Resolves true to delete, false otherwise; with `option` or `instead`, to { key: "delete" or instead's, option:
  // whether the box was ticked } or false.
  async function warn(how) {
    await styled();
    const things = how.things || [], users = how.users || presentationsOf(things), many = things.length > 1;
    const thingName = namer(things), userName = namer(users);
    const whom = counted(users.length, (how.other === false ? "" : "other ") + (how.noun || "presentation"));
    const parts = [];
    if (things.length) {
      parts.push(h("div", { className: "dw-things" }, ...things.map((x) => h("figure", { className: "dw-thing", title: x.id ? `${x.name}\n${x.id}` : x.name },
        pictureOf(x, things.length > 2 ? 132 : 176), h("figcaption", {}, ...thingName(x))))));
    }
    if (how.goes) parts.push(h("p", { className: "dw-goes" }, how.goes));
    if (users.length) {
      parts.push(h("p", { className: "dw-heading" }, how.heading || `Used in ${whom}:`));
      parts.push(h("ul", { className: "dw-users" }, ...users.map((u) => h("li", { title: u.id ? `${u.name}\n${u.id}` : u.name },
        u.picture ? pictureOf(u, 64) : null,
        h("span", { className: "dw-user" }, ...(u.href ? [h("a", { href: u.href, target: "_blank", rel: "noopener", title: "Look at it first, in a new tab" }, ...userName(u))] : userName(u)),
          u.where ? h("span", { className: "dw-where" }, u.where) : null)))));
      if (how.then) parts.push(h("p", { className: "dw-then" }, how.then));
    } else {
      parts.push(h("p", { className: "dw-none" }, how.none || `Nothing else uses ${many ? "them" : "it"}.`));
    }
    const box = how.option ? h("input", { type: "checkbox" }) : null;
    if (box) parts.push(h("label", { className: "dw-option" }, box, h("span", {}, how.option.label, how.option.hint ? h("small", { className: "hint" }, how.option.hint) : null)));
    parts.push(h("p", { className: "hint dw-keeps" }, how.keeps || "The library's history keeps a copy."));
    const chosen = await core.ask({ title: how.title, wide: true, firm: true, className: "dw", text: parts,
      choices: [...(how.instead ? [{ key: how.instead.key, label: how.instead.label, tip: how.instead.tip, safe: true }] : []),
        { key: "delete", label: users.length ? "Delete everywhere" : "Delete", danger: true, tip: users.length ? `The ${whom} lose it too` : "" }] });
    if (how.option || how.instead) return chosen ? { key: chosen, option: !!(box && box.checked) } : false;
    return chosen === "delete";
  }

  window.SlideDelete = { warn };
})();
