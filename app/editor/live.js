// live.js: another slide or a whole presentation shown live inside this slide, in the editor.
//
// Insert → Another slide, live… opens a search over the library's presentations and slides (by title
// or id, core/fuzzy.js); choosing one puts a live slide link on the slide: smart paste's
// `<figure class="slide-link">` (a picture of it, a link to its id, its title under it) marked
// `data-embed="live"`, with `data-presentation="<id>"` when it is a presentation. theme/embed.js draws
// the window wherever the tool shows the slide; the picture stays in the file for an export and for any
// reader without the tool. Format → Show live turns a selected slide link live or back to its picture
// (one step, Ctrl+Z undoes it); smart paste's chip offers the same ("Make it live").
//
// Server: nothing of its own. The picture is the slide's own picture, copied into this slide's folder
// by smart paste's builder (SlideSmartPaste.linkTo); the lists are /api/presentations and /api/library.
window.SlideLive = (() => {
  const core = () => window.SlideCore;
  const h = window.SlideCore.h;
  window.SlideCore.load("/editor/live.css");

  // The selected element, when it is a slide link (in the file).
  function selectedLink(host) {
    const el = host.selected && host.inner(host.selected);
    return el && el.matches && el.matches("figure.slide-link") ? el : null;
  }
  const isLive = (host) => { const el = selectedLink(host); return !!(el && el.getAttribute("data-embed") === "live"); };

  // The slide link in the file as it is now: the editor reads its file anew after every change, so an
  // element kept from before (smart paste's chip keeps one) is found again by what it links to.
  const keyOf = (el) => `${el.getAttribute("data-presentation") || ""}|${(el.querySelector("a[href]") || { getAttribute: () => "" }).getAttribute("href")}`;
  function current(host, figure) {
    const want = keyOf(figure);
    const chosen = selectedLink(host);
    if (chosen && keyOf(chosen) === want) return chosen;
    const section = host.slideShown();
    const shown = section ? [...section.querySelectorAll("figure.slide-link")].filter((el) => keyOf(el) === want) : [];
    return shown.length ? host.sourceOf(shown[shown.length - 1]) : null;
  }

  // A slide link (in the file) live or back to its picture, as one step.
  function setLive(host, given, on) {
    const figure = given && current(host, given);
    if (!figure) return;
    if (on) figure.setAttribute("data-embed", "live"); else figure.removeAttribute("data-embed");
    host.commitSelect(figure);
    host.toast(on ? "Shown live: always as the slide is now. The picture stays for exports." : "Shown as its picture again.");
  }
  const toggle = (host) => { const el = selectedLink(host); if (el) setLive(host, el, !isLive(host)); };

  // ------------------------------------------------------------------ the dialog
  async function choices() {
    const [pres, lib] = await Promise.all([core().get("/api/presentations"), core().get("/api/library")]);
    const here = window.SLIDE_HOST && window.SLIDE_HOST.talk;
    const talks = (pres.presentations || []).filter((p) => p.id && !p.archived && !p.error && p.name !== here && p.slides > 0)
      .map((p) => ({ kind: "presentation", id: p.id, title: p.title || p.name, rest: `${p.slides} slide${p.slides === 1 ? "" : "s"}` }));
    const names = core().topicNames(pres.presentations, [...new Set((lib.slides || []).map((s) => s.topic))]); // (a presentation's own topic by its title)
    const slides = (lib.slides || []).filter((s) => s.id).map((s) => ({ kind: "slide", id: s.id, title: s.title || s.id, rest: names.label(s.topic || "") }));
    return [...talks, ...slides];
  }

  async function open(host) {
    if (host.editing) host.endText();
    let all;
    try { all = await choices(); } catch (error) { host.toast("The library could not be read: " + error.message, true); return; }
    const field = h("input", { className: "live-query", type: "text", placeholder: "Search by title or id", ariaLabel: "Search the library's presentations and slides by title or id" });
    const results = h("ul", { className: "live-results", role: "listbox" });
    const said = h("p", { className: "live-said" });
    const cancel = h("button", { type: "button", textContent: "Cancel" });
    const sheet = h("div", { className: "edit-sheet live-sheet", role: "dialog", ariaLabel: "Another slide, live" },
      h("h2", { textContent: "Another slide, live" }),
      h("p", { className: "live-about", textContent: "Shows a slide or a whole presentation inside this slide, always as it is now. Exports keep a picture of it." }),
      field, results, said,
      h("div", { className: "edit-choices" }, cancel));
    const dialog = h("div", { className: "edit-ui ws-ui edit-dialog live-dialog" }, sheet);
    document.body.append(dialog);
    let shown = [], at = 0, busy = false;
    // (Closed, it leaves no caret behind: a stray one in the page sends the next Ctrl+V to the rail.)
    const close = () => { dialog.remove(); getSelection().removeAllRanges(); };

    async function choose(item) {
      if (busy) return;
      busy = true;
      said.textContent = "Adding…";
      try {
        const figure = await window.SlideSmartPaste.linkTo(host, item.id);
        figure.setAttribute("data-embed", "live");
        close();
        host.insert(figure);
        host.toast(`${item.kind === "presentation" ? "The presentation" : "The slide"} "${item.title}" is shown live. ${item.kind === "presentation" ? "‹ › under it step through it when presenting." : ""}`.trim());
      } catch (error) {
        said.textContent = "Not added: " + error.message;
        busy = false;
      }
    }
    function draw() {
      const words = window.SlideFuzzy.words(field.value);
      const fields = [["title", 1.5, true], ["id", 1.2, false], ["rest", 0.5, false]];
      shown = (words.length ? all.map((item) => ({ item, s: window.SlideFuzzy.score(item, words, fields) })).filter((x) => x.s).sort((a, b) => b.s.score - a.s.score).map((x) => x.item) : all).slice(0, 50);
      at = Math.min(at, Math.max(0, shown.length - 1));
      results.textContent = "";
      shown.forEach((item, k) => {
        // (its id on hover only, cohesion audit 8)
        const row = h("li", { role: "option", className: k === at ? "on" : "", ariaSelected: String(k === at), title: "#" + item.id },
          h("span", { className: "live-kind", textContent: item.kind === "presentation" ? "Presentation" : "Slide" }), " ",
          h("b", { textContent: item.title }), item.rest ? h("small", { textContent: ` · ${item.rest}` }) : null);
        row.addEventListener("click", () => choose(item));
        results.append(row);
      });
      said.textContent = all.length ? (shown.length ? "" : "None found.") : "The library has no other slides yet.";
    }
    cancel.addEventListener("click", close);
    field.addEventListener("input", () => { at = 0; draw(); });
    dialog.addEventListener("keydown", (event) => {
      event.stopPropagation(); // the editor's own keys stay out of the dialog
      if (event.key === "Escape") { event.preventDefault(); close(); return; }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        at = Math.max(0, Math.min(shown.length - 1, at + (event.key === "ArrowDown" ? 1 : -1)));
        draw();
        const on = results.querySelector("li.on");
        if (on) on.scrollIntoView({ block: "nearest" });
      } else if (event.key === "Enter" && shown[at]) { event.preventDefault(); choose(shown[at]); }
    });
    dialog.addEventListener("pointerdown", (event) => { if (event.target === dialog) close(); });
    draw();
    field.focus();
  }

  return { open, toggle, setLive, isLive, selectedLink };
})();
