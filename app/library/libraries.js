(() => {
  // libraries.js: several libraries on the library page (fetched by library.js on the first click
  // of "Libraries"). A panel beside the open library shows another one: your other libraries, or
  // the examples that come with the tool. From it a presentation (with its slides), a slide, a
  // theme or a layout is copied or moved into the open library; "Open" makes that library the
  // open one, so the same buttons work the other way round. The server does the work
  // (app/backend/libraries.py): fresh ids where they would clash, one commit in each library changed.
  const { get, post, h, button, local } = window.SlideCore;
  const page = window.SlideLibraryPage;
  const HOSTED = typeof window.SLIDE_BASE === "string";  // the browser version (sw.js)
  const panel = document.getElementById("other");
  let chosen = local.get("library:other", "builtin");
  let known = [];

  async function toggle() {
    panel.hidden = !panel.hidden;
    page.button.setAttribute("aria-expanded", String(!panel.hidden));
    page.button.classList.toggle("on", !panel.hidden);
    page.button.textContent = panel.hidden ? "Other libraries…" : "Hide other libraries";
    document.body.classList.toggle("side-by-side", !panel.hidden);
    if (!panel.hidden) await draw();
  }

  async function draw() {
    panel.replaceChildren(h("p", { className: "empty" }, "Reading the libraries…"));
    try {
      known = (await get("/api/libraries")).libraries;
    } catch (error) {
      panel.replaceChildren(h("p", { className: "error" }, error.message));
      return;
    }
    const others = known.filter((l) => !l.open);
    if (!others.some((l) => l.path === chosen)) chosen = (others[0] || {}).path || "builtin";
    const select = h("select", { ariaLabel: "The library beside this one", title: "The library shown beside the open one" },
      ...others.map((l) => h("option", { value: l.path, selected: l.path === chosen }, l.builtin ? l.name + (l.readonly ? " · read only" : " · the tool's own") : HOSTED ? l.name + (l.tag ? ` · ${l.tag}` : "") : `${l.name} (${l.path})`)));
    select.addEventListener("change", () => { chosen = select.value; local.set("library:other", chosen); draw(); });
    const add = button("Add a library…", "Name a folder that is a library (it has slides/ and presentations/), to show it here", async () => {
      // (The browser version: the one way to add a library, a new one here or one from GitHub: library/shared.js.)
      if (HOSTED) return window.SlideShared.add();
      // (The browser version also takes a library from GitHub: it is the one that answers /api/github/token.)
      const hub = await fetch("/api/github/token", { cache: "no-store" }).then((r) => r.json()).then((a) => (typeof a.saved === "boolean" ? a : null), () => null);
      const said = await page.ask({ title: "Add a library", text: "A folder that holds a library: its slides and presentations folders are inside it."
        + (hub ? " Or the address of a library's repository on GitHub, to get a copy that stays in step with it" + (hub.saved ? "." : " (save a GitHub key first: the library's name, Add a library…).") : ""),
        fields: [{ name: "path", label: hub ? "Folder or GitHub address" : "Folder", value: "", hint: hub ? "For example slides, or https://github.com/owner/repository" : "For example ~/slides" }], action: "Add it", check: (v) => (v.path ? "" : "Type the folder's place.") });
      const path = said && said.path;
      if (!path) return;
      if (hub && /^https?:/i.test(path.trim())) page.toast(["Getting the library from GitHub…"]);
      try {
        const answer = await post("/api/libraries/add", { path });
        chosen = answer.path;
        local.set("library:other", chosen);
        draw();
      } catch (error) { page.toast(["Could not add it: " + error.message], true); }
    }, "button");
    const other = others.find((l) => l.path === chosen);
    const openIt = button("Open", "Make this the open library (the one these pages show and edit); the one open now goes beside it", async () => {
      try {
        const was = known.find((l) => l.open);
        await post("/api/libraries/open", { path: chosen });
        if (was) { chosen = was.path; local.set("library:other", chosen); }
        await page.reload();
        draw();
      } catch (error) { page.toast(["Could not open it: " + error.message], true); }
    }, "button");
    openIt.disabled = !other || (other.builtin && other.readonly);
    if (openIt.disabled && other) openIt.title = "The tool's own examples are read only in an installed tool: copy what you want into your library";
    // A way to close the panel where it is (the button that opened it is in the bar's View menu).
    const close = button("×", "Close this panel", () => toggle(), "button other-close");
    close.ariaLabel = "Close other libraries";
    // With no other library there is nothing to choose or open: only the way to add one (library audit, small fix).
    const head = others.length ? h("div", { className: "other-head" }, h("label", {}, "Beside: ", select), openIt, add, close)
      : h("div", { className: "other-head" }, h("span", { className: "other-none" }, "No other library yet."), add, close);
    if (!other) { panel.replaceChildren(head, h("p", { className: "hint" }, "A library is a folder with your slides and presentations. Add one to see it here, and copy or move things between the two.")); return; }
    let seen;
    try {
      seen = await get("/api/libraries/view?path=" + encodeURIComponent(chosen));
    } catch (error) {
      panel.replaceChildren(head, h("p", { className: "error" }, error.message));
      return;
    }
    const here = known.find((l) => l.open);
    const into = here ? (here.builtin ? "the tool's own examples" : here.name) : "this library";
    const row = (kind, name, title, extra) => {
      const copy = button(seen.builtin && !(here && here.builtin) ? (HOSTED && here ? `Copy to ${here.name}` : "Copy to my library") : "Copy here", `Copy into ${into}: a ${kind} of its own there, with a fresh id where one would clash`, () => transfer(kind, name, false), "other-act");
      const move = seen.readonly ? null : button("Move here", `Move into ${into}: taken out of the library beside${kind === "presentation" ? " with the slides no other presentation there shows" : ""}, one commit in each`, () => transfer(kind, name, true), "other-act");
      // (Flat actions shown on hover or focus, always by touch: cohesion audit 21; they were framed buttons down every row.)
      return h("li", {}, h("span", { className: "other-title", title: name }, title), extra ? h("span", { className: "other-extra" }, extra) : null, h("span", { className: "other-acts" }, copy, move));
    };
    const group = (title, items) => items.length ? [h("h3", {}, title), h("ul", { className: "other-list" }, ...items)] : [];
    const topics = [...new Set(seen.slides.map((s) => s.topic))];
    panel.replaceChildren(head,
      seen.builtin ? h("p", { className: "hint" }, seen.readonly ? "The examples that come with the tool. Read only here: copy what you want into your library."
        : "The examples kept in the tool's own folder: a change to them changes the tool itself, so copy what you want into your library.") : null,
      ...group("Presentations", seen.presentations.map((p) => row("presentation", p.name, p.title, `${p.slides} slide${p.slides === 1 ? "" : "s"}`))),
      ...topics.flatMap((topic) => group(topic ? `Slides · ${topic}` : "Slides · Not in a folder", seen.slides.filter((s) => s.topic === topic).map((s) => row("slide", s.key, s.title)))),
      ...group("Themes", seen.themes.map((t) => row("theme", t, t))),
      ...group("Layouts", seen.layouts.map((l) => row("layout", l, l))),
      !seen.presentations.length && !seen.slides.length && !seen.themes.length && !seen.layouts.length ? h("p", { className: "empty" }, "This library is empty.") : null);
  }

  // When the open library has the same thing already (the same id; a theme or layout: the same
  // name) but not the same: Replace it in place (the default), or Keep both (the copy gets fresh ids).
  function ask(kind, name, met, move) {
    const what = met.presentation ? `the presentation ${met.presentation}` + (met.slides.length ? ` and ${met.slides.length} of its slides` : "")
      : met.look ? `the ${kind} ${met.look}` : `${met.slides.length} slide${met.slides.length === 1 ? "" : "s"}`;
    return page.ask({ title: `This library has ${what} already`,
      text: `${move ? "Moving" : "Copying"} ${kind} ${name} here meets ${what} with the same ${met.look ? "name" : "id"}, changed since. One commit either way; git keeps every version.`,
      choices: [{ key: "both", label: "Keep both", tip: "Keep what is here and add the copy beside it, with fresh ids and -2 names" },
        { key: "replace", label: "Replace the existing one", safe: true, tip: "Write over what is here, in place (its folders and names kept); slides the replaced presentation no longer shows, that nothing else here shows, go" }] });
  }

  // The browser version: a slide or a presentation copied from another library of one's own or an added one comes
  // with a note of where it came from (Shared Libraries, app/server/borrow.js): always a copy of its own, nothing replaced.
  async function borrow(kind, name) {
    try {
      const look = await post("/api/libraries/borrow", { kind, name, from: chosen, look: true });
      const here = known.find((l) => l.open);
      if (look.code.length && !(await page.ask({ title: `Copy it to ${here.name}?`, action: "Copy it",
        text: kind === "slide" ? `This slide contains code; it will run in ${here.name}.` : `${look.code.length} of its slides contain${look.code.length === 1 ? "s" : ""} code; it will run in ${here.name}.` }))) return;
      const answer = await post("/api/libraries/borrow", { kind, name, from: chosen });
      page.toast([answer.said]);
      await page.reload();
    } catch (error) { page.toast(["Could not copy it: " + error.message], true); }
  }

  async function transfer(kind, name, move) {
    if (HOSTED && !move && (kind === "slide" || kind === "presentation") && chosen !== "builtin" && !(known.find((l) => l.path === chosen) || {}).builtin) return borrow(kind, name);
    let replace = false;
    try {
      const met = await post("/api/libraries/clashes", { kind, name, from: chosen });
      if (met.presentation || met.slides.length || met.look) {
        const answer = await ask(kind, name, met, move);
        if (!answer) return;
        replace = answer === "replace";
      } else if (move && !(await page.ask({ title: `Move ${name} here?`, text: `The ${kind} comes into the open library and leaves the one beside it. Both libraries' histories keep a step for it.`, action: "Move it" }))) return;
    } catch (error) {
      page.toast(["Could not look at the libraries: " + error.message], true);
      return;
    }
    try {
      const answer = await post("/api/libraries/transfer", { kind, name, from: chosen, move, replace });
      page.toast([answer.said]);
      await page.reload();
      if (move) draw();
    } catch (error) {
      page.toast([`Could not ${move ? "move" : "copy"} it: ` + error.message], true);
    }
  }

  // Esc closes the panel (cohesion audit 21), once what lies above it is gone: a question, a menu,
  // typing in the page's search, the library's selection (library.js clears that first and says so).
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || panel.hidden || event.defaultPrevented) return;
    if (document.querySelector("dialog[open], .row-menu, .view-menu:not([hidden]), .prefs-pop:not([hidden]), .coach, .hp")) return;
    if (/^(INPUT|TEXTAREA)$/.test(event.target.tagName) && !panel.contains(event.target)) return;
    event.preventDefault();
    toggle();
    if (panel.contains(document.activeElement)) document.activeElement.blur();
  });

  window.SlideLibraries = { toggle };
})();
