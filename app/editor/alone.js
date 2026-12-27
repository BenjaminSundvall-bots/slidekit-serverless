// alone.js: the side bar of a slide opened by itself (/editor/?slide=<path>), core 3 of 0.2.
// A slide is made and edited without a presentation; the side bar, which in a presentation is
// its outline, says which presentations show the slide (each opens that presentation at it), or
// "Not part of a presentation", and offers "Add to a presentation…": an existing one (the same
// file, linked, as Reuse slides does) or a new one that starts with this slide; and Make a copy…
// and Move to topic… (the library page's Slides tab only opens and deletes). main.js loads
// this file only on that page; workspace.js calls start() once.
(() => {
  const core = window.SlideCore;
  let api, el, button, deck, box;

  const slide = () => deck.slides[0] || {};
  const uses = () => ((slide().shared || {}).users) || [];

  async function talks() {
    try { return (await core.get("/api/presentations")).presentations || []; } catch (error) { api.toast("The presentations could not be listed: " + error.message, true); return []; }
  }

  // Shown in another presentation too: that presentation names this slide's file (its id), so a
  // change shows in both. One commit; the list in the side bar follows.
  async function addTo(talk) {
    if (!(await api.settle())) return;
    try {
      await core.post("/api/add-reference", { deck: talk.name, slides: [slide().file] });
      await refresh();
      const at = uses().find((u) => u.talk === talk.name);
      api.toast(`${talk.title || talk.name} shows this slide now${at ? `, as slide ${at.n}` : ""}. Its theme decides how it looks there.`);
    } catch (error) { api.toast("Not added: " + error.message, true); }
  }

  // A new presentation that starts with this slide: made as the library page makes one (a title
  // slide first), this slide after it, and opened at this slide.
  async function newWith() {
    if (!(await api.settle())) return;
    const said = await core.ask({ title: "New presentation with this slide", text: "It starts with a title slide, then this one.",
      fields: [{ name: "title", label: "Title", value: deck.title || "" }], action: "Make it", check: (v) => (v.title ? "" : "Give it a title.") });
    const title = said && said.title;
    if (!title) return;
    const name = core.freeName(core.slug(title, "presentation"), (await talks()).map((t) => t.name));
    try {
      await core.post("/api/new", { name, title });
      await core.post("/api/add-reference", { deck: name, slides: [slide().file] });
      location.href = core.urls.editor(name, slide().file);
    } catch (error) { api.toast("The presentation was not made: " + error.message, true); }
  }

  async function addMenu(anchor) {
    const all = (await talks()).filter((t) => !t.archived);
    const there = new Set(uses().map((u) => u.talk));
    window.SlideToolbar.openMenu(anchor, [
      ...all.filter((t) => !there.has(t.name)).map((t) => ({ id: "add-" + t.name, label: t.title || t.name, note: `${t.slides} slide${t.slides === 1 ? "" : "s"}`, run: () => addTo(t) })),
      ...(all.some((t) => !there.has(t.name)) ? ["-"] : []),
      { id: "add-new", label: "New presentation with this slide…", run: newWith },
    ]);
  }

  // Make a copy… and Move to topic… (moved here from the library page's Slides tab, 0.2 polish:
  // all editing in the editor). A slide's place is its topic; its folder is its id and never changes, and its name
  // is its own (data-name, the name field over the slide).
  const named = (v) => (/^[a-z0-9][a-z0-9_-]*$/.test(v) ? "" : "Use small letters, digits, - and _ only, starting with a letter or digit.");
  const folder = () => slide().file.replace(/\/slide\.html$/, "");
  async function topics() {
    try { return [...new Set(((await core.get("/api/library")).slides || []).map((s) => s.topic))].sort(); } catch (error) { return []; }
  }
  const topicNow = () => folder().split("/")[0];
  // The Topic field (a topic is a folder: its name checked), and for a copy its Name, empty: its heading stands for it.
  // A topic that is a presentation's own folder (its random id) is offered and shown by the presentation's title
  // (core.js topicNames); what is sent is the folder (the answer's `topic`), also for a new topic's typed name.
  async function placeAsk(title, action, text, withName) {
    const list = await topics(), names = await core.topics(list);
    const fields = [{ name: "topic", label: "Topic", value: names.label(topicNow()), list: list.map(names.label).sort((a, b) => a.localeCompare(b)) }];
    if (withName) fields.push({ name: "name", label: "Name", value: "", placeholder: core.slideTitle(slide().text || "") || "", hint: "The copy's name; empty: its heading stands for it" });
    const got = await core.ask({ title, action, text, fields, check: (v) => named(names.folder(v.topic)) });
    return got && { ...got, topic: names.folder(got.topic) };
  }
  async function copyNow() {
    if (!(await api.settle())) return;
    const got = await placeAsk("Make a copy", "Make the copy", `The copy of “${deck.title || "this slide"}” is a slide of its own, with its own files: a change to one does not show in the other. It opens here.`, true);
    if (!got) return;
    try {
      const answer = await core.post("/api/copy-slide", { slide: slide().file, to: got.topic });
      const name = String(got.name || "").trim();
      if (name) await core.post("/api/name-slide", { slide: answer.file, name });
      location.href = core.urls.editor("", answer.file);
    } catch (error) { api.toast("No copy was made: " + error.message, true); }
  }
  async function moveNow() {
    if (!(await api.settle())) return;
    const n = new Set(uses().map((u) => u.talk)).size;
    const got = await placeAsk("Move the slide", "Move", `It moves with its files and its history.${n ? ` Its presentation${n === 1 ? "" : "s"} keep${n === 1 ? "s" : ""} showing it.` : ""}`, false);
    if (!got || got.topic === topicNow()) return;
    try {
      const answer = await core.post("/api/move-slide", { slide: slide().file, to: got.topic }); // (a topic only: the folder is the slide's id, format SPEC §1)
      location.href = core.urls.editor("", answer.file);
    } catch (error) { api.toast("Not moved: " + error.message, true); }
  }

  // What the server says about the slide now (after it was added somewhere).
  async function refresh() {
    const fresh = await core.get("/api/slide?slide=" + encodeURIComponent(slide().file));
    deck.slides[0].shared = (fresh.slides[0] || {}).shared;
    draw(); // (its theme stays the one it was drawn in until the page is opened again)
  }

  function draw() {
    const list = uses();
    const talksShown = [...new Map(list.map((u) => [u.talk, u])).values()];
    const rows = talksShown.map((u) => {
      const places = list.filter((x) => x.talk === u.talk).map((x) => x.n);
      return el("li", {}, el("a", { href: core.urls.editor(u.talk, slide().file), title: `Open ${u.title} at this slide: the presentation in the side bar, this slide in the middle` },
        el("span", { className: "ws-alone-talk" }, u.title), el("span", { className: "ws-alone-n" }, `slide ${places.join(", ")}`)));
    });
    // Flat rows with an icon, as the side panel's (layout.css .sp-row; cohesion audit item 27); the
    // folder and the id folded away under "Its file", not up front.
    const row = (label, note, icon, tip, run, className) => {
      const b = button("", tip, run, "sp-row " + className);
      if (window.SlideToolbar) b.insertAdjacentHTML("beforeend", window.SlideToolbar.svg(icon));
      b.append(el("span", { className: "sp-row-text" }, el("b", {}, label), note ? el("small", {}, note) : null));
      return b;
    };
    const add = row("Add to a presentation…", "", "insert", "Show this slide in a presentation too (the same file, so a change shows everywhere), or start a new presentation with it", (event) => addMenu(event.currentTarget), "ws-alone-add");
    const drawnAs = deck.drawn_as && talksShown.find((u) => u.talk === deck.drawn_as);
    const copy = row("Make a copy…", "", "duplicate", "A slide of its own with its own files, in a topic you choose; it opens here", copyNow, "ws-alone-copy");
    const move = row("Move to topic…", "", "replace", "Another topic for this slide; presentations keep showing it", moveNow, "ws-alone-move");
    const file = el("details", { className: "ws-alone-file" }, el("summary", {}, "Its file"),
      el("p", { title: "The slide's folder in the library, and its id: presentations name it by the id" }, `slides/${slide().file.replace(/\/slide\.html$/, "/")}`, slide().id ? el("br") : null, slide().id || ""));
    box.replaceChildren(
      el("h3", {}, talksShown.length ? `In ${talksShown.length} presentation${talksShown.length === 1 ? "" : "s"}` : "Not part of a presentation"),
      talksShown.length ? el("ul", {}, ...rows)
        : el("p", { className: "sp-note ws-alone-hint" }, "This slide is in the library on its own. Add it to a presentation to show it there; it stays one file, wherever it is shown."),
      el("div", { className: "ws-alone-acts" }, add, copy, move),
      el("p", { className: "sp-note ws-alone-hint" }, drawnAs ? `Drawn in the theme of ${drawnAs.title}.` : "Drawn in the theme a new presentation gets."),
      file);
  }

  function start(given) {
    ({ api, el, button } = given);
    deck = given.view.deck;
    box = el("section", { className: "ws-alone", ariaLabel: "Where this slide is shown" });
    given.list.append(box);
    draw();
  }

  window.SlideAlone = { start, refresh };
})();
