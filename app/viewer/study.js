// study.js: the talk as a reader has it, the viewer's Read (/presentations/<name>/?read, ?study before 2026-12-01,
// and what an exported file opens in; viewer/viewer.js makes it the host theme/deck.js calls
// with SlideReading.start() once the talk is drawn). The tool and an exported file run it alike;
// only where the talk comes from differs (the tool asks for it as its audience may have it: no
// speaker notes, no slides that are the presenter's only).
//
// It shows the talk for reading: chapter by chapter, each slide as a small still copy with
// its handout text (the slide file's <aside class="lecture-notes">) beside it. Mode "handout" is
// that page and nothing else, made for paper. Mode "student" (Read) is the talk itself in
// the viewer's shell (shell.js, shared with the cockpit): the bar with Read | Present, the
// contents at the left, and in the middle one slide at a time with its handout text under it,
// the reader's own notes beside it if they are wanted (under it on a phone), the overview with
// its search, the search of the whole talk, Follow while it is presented live, and Print (the
// whole talk as a page, for the printer only), with or without the notes. Where the reader was and what was seen is remembered.
//
// The notes are the reader's and stay with the reader: they are kept in this browser's
// localStorage and nowhere else, under the talk's name (in an exported file, its name and when
// it was exported, so two exports keep apart; a newer export of the same talk starts with the
// notes taken in the newest earlier one) and each slide's id. An id is the slide's path in the
// library, so it survives a new order and a new export, and slides are always looked up by it.
// "Download your notes" writes them as Markdown (the slide titles as headings, the notes under
// them), and "Load notes" reads such a file back: they are the reader's file, easy to take out.
// Marks drawn with the marking tools are not kept: they are gone when the page is closed.
// Nothing here asks the network for anything.
(() => {
  const asked = new URLSearchParams(location.search);
  const live = !!(window.SlideViewer && window.SlideViewer.live);
  const el = window.SlideCore.h;
  const WIDTH = 440;

  function start(api) {
    const { deck, mode } = api;
    const root = document.documentElement;
    const student = mode === "student";
    root.classList.add(mode);
    const places = deck.slides.map((_, i) => i);
    const idOf = (i) => deck.slides[i].id || deck.slides[i].file;
    const textOf = (i) => {
      const found = api.slide(i) && api.slide(i).querySelector("aside.lecture-notes");
      return found && found.textContent.trim() ? found : null;
    };
    const titleOf = (i) => {
      const heading = api.slide(i) && api.slide(i).querySelector(".slide-body :is(h1, h2, h3, h4)");
      // Its own name first (data-name); without a heading, its first text or its layout, as the server and the cockpit name it (core.js slideTitle, deck.py slide_title); never its id.
      return window.SlideCore.slideName(deck.slides[i].text) || (heading && heading.textContent.trim().replace(/\s+/g, " ")) || window.SlideCore.slideTitle(deck.slides[i].text) || `Slide ${i + 1}`;
    };
    const wordsOf = (i) => {
      const body = api.slide(i) && api.slide(i).querySelector(".slide-body");
      return body ? body.textContent.replace(/\s+/g, " ").trim() : "";
    };
    const meta = deck.meta || {};
    const shownDate = (() => {
      const day = new Date((meta.date || deck.date || "") + "T00:00");
      return Number.isNaN(day.getTime()) ? (meta.date || "") : day.toLocaleDateString((deck.theme || {}).locale || "en-GB", { day: "numeric", month: "long", year: "numeric" });
    })();
    const byline = [meta.author, meta.event, shownDate].filter(Boolean).join(" · ");
    // A slide's handout text, copied into a new <div> of these classes (empty for a slide without).
    const textIn = (i, className) => el("div", { className }, ...(textOf(i) ? textOf(i).cloneNode(true).childNodes : []));

    // ---------------------------------------------------------------- the reader's notes
    const exportedAt = !live && deck.about && deck.about.exported ? String(deck.about.exported) : "";
    const KEY = "slide-deck-notes:" + deck.name + (exportedAt ? "@" + exportedAt : "");
    let notes = {};
    let kept = true; // false when this browser refuses to keep anything
    let carried = "";
    try {
      notes = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
      // A newer export of the same talk opened for the first time: it starts with the notes of the newest earlier one.
      if (exportedAt && !Object.keys(notes).length) {
        const earlier = Object.keys(localStorage).filter((k) => k.startsWith("slide-deck-notes:" + deck.name + "@") && k !== KEY).sort().pop();
        if (earlier) {
          notes = JSON.parse(localStorage.getItem(earlier) || "{}") || {};
          if (Object.keys(notes).length) { localStorage.setItem(KEY, JSON.stringify(notes)); carried = earlier.split("@").pop(); }
        }
      }
    } catch (error) { kept = false; }
    // A slide that got another path since the notes were taken (deck.aliases: old id -> the id now) keeps its notes.
    const idNow = (id) => (deck.aliases || {})[id] || id;
    for (const id of Object.keys(notes)) {
      if (idNow(id) !== id && !notes[idNow(id)]) { notes[idNow(id)] = notes[id]; delete notes[id]; }
    }
    const noteOf = (i) => (notes[idOf(i)] || {}).text || "";
    const listeners = [];
    // Tells everything that shows a note; a listener that answers false is gone from the page and is dropped.
    const notify = (i, from) => { for (const told of [...listeners]) if (told(i, from) === false) listeners.splice(listeners.indexOf(told), 1); };
    function setNote(i, text, from) {
      if (text.trim()) notes[idOf(i)] = { text, title: titleOf(i) };
      else delete notes[idOf(i)];
      try { localStorage.setItem(KEY, JSON.stringify(notes)); kept = true; } catch (error) { kept = false; }
      notify(i, from);
    }
    // Notes whose slide is no longer in the talk are kept; they go into the download under their own heading.
    const orphans = () => Object.keys(notes).filter((id) => !places.some((i) => idOf(i) === id));

    function noteBox(i, from) {
      const area = el("textarea", { value: noteOf(i), placeholder: "Your notes on this slide" });
      area.setAttribute("aria-label", `Your notes on slide ${i + 1}`);
      const printed = el("div", { className: "reading-printed", textContent: noteOf(i) });
      const box = el("div", { className: "reading-own" + (noteOf(i) ? " filled" : "") }, el("label", {}, "Your notes"), area, printed);
      area.addEventListener("input", () => setNote(i, area.value, from));
      listeners.push((changed, by) => {
        if (!box.isConnected) return false;
        if (changed !== i) return true;
        if (by !== from) area.value = noteOf(i);
        printed.textContent = noteOf(i);
        box.classList.toggle("filled", !!noteOf(i));
        return true;
      });
      return box;
    }

    // ---------------------------------------------------------------- the talk as a page (for paper)
    // Head, contents, then chapter by chapter; `own` adds the note boxes. What Print prints, and ?page.
    function page(own, onSlide) {
      const shown = places.filter((i) => !deck.onlyWithText || textOf(i));
      const view = el("div", { className: "deck-reading" });
      const body = el("div", { className: "reading-page" });
      body.append(el("header", { className: "reading-head" }, el("h1", {}, meta.title || deck.title || ""), byline && el("p", { className: "reading-meta" }, byline)));
      const contents = el("ol");
      let chapterN = 0;
      for (const group of api.groups) {
        const items = group.items.filter((i) => shown.includes(i));
        if (!items.length) continue;
        const part = el("section", { className: "reading-chapter" });
        if (group.title) {
          chapterN += 1;
          part.id = "chapter-" + chapterN;
          part.append(el("h2", {}, group.title));
          const link = el("a", { href: "#" + part.id }, group.title);
          link.addEventListener("click", (event) => { event.preventDefault(); part.scrollIntoView(); });
          contents.append(el("li", {}, link, el("span", {}, items.length === 1 ? `slide ${items[0] + 1}` : `slides ${items[0] + 1} to ${items[items.length - 1] + 1}`)));
        }
        for (const i of items) {
          const copy = api.copyOf(api.slide(i), WIDTH);
          copy.removeAttribute("href");
          const picture = el("div", { className: "reveal reading-slide" }, copy);
          if (onSlide) {
            copy.style.cursor = "pointer";
            copy.title = "Open this slide";
            copy.addEventListener("click", (event) => { if (!event.target.closest("a[href]")) onSlide(i); });
          }
          const text = textIn(i, "reading-text handout-text");
          const side = el("div", {}, textOf(i) ? text : null, own ? noteBox(i, view) : null);
          const item = el("article", { className: "reading-item" + (side.childNodes.length ? "" : " alone") },
            el("div", {}, picture, el("div", { className: "reading-n" }, `${i + 1}. ${titleOf(i)}`)), side.childNodes.length ? side : null);
          item.dataset.place = i;
          part.append(item);
        }
        body.append(part);
      }
      if (contents.children.length > 1) body.querySelector(".reading-head").after(el("nav", { className: "reading-contents" }, el("h2", {}, "Contents"), contents));
      view.append(body);
      // On a screen narrower than a slide copy, the copies shrink to fit.
      const fit = () => { const k = Math.min(1, (innerWidth - 32) / WIDTH); view.querySelectorAll(".reading-slide").forEach((s) => { s.style.zoom = k < 1 ? k : ""; }); };
      if (innerWidth - 32 < WIDTH) fit();
      return view;
    }

    // ---------------------------------------------------------------- the paired PDF
    // Landscape pages in pairs: each slide on a page of its own, followed by a page with its
    // handout text (and, in a copy with speaker notes, those). Strictly alternating: a slide
    // without text is followed by a page that only names it, faintly. A text too long for one
    // page goes on over more pairs, whose slide page shows the slide again, small. The first
    // pair is the cover: the talk's title, and its contents with what the file is.
    function pairs() {
      // The pages are made in the document, so that how much text fits on one can be measured.
      const book = el("div", { className: "deck-pairs" });
      document.body.append(book);
      const sheet = (side, ...children) => { const made = el("section", { className: "pair-page " + side }, ...children); book.append(made); return made; };
      const fit = (i, width) => { const copy = api.copyOf(api.slide(i), width); copy.removeAttribute("href"); return el("div", { className: "reveal reading-slide" }, copy); };
      const about = deck.about || {};
      sheet("left cover", el("div", { className: "pair-cover" }, el("h1", {}, meta.title || deck.title || ""), byline && el("p", {}, byline)));
      const contents = el("ol", { className: "pair-contents" });
      for (const group of api.groups) if (group.title) contents.append(el("li", {}, group.title, el("span", {}, group.items.length === 1 ? ` · slide ${group.items[0] + 1}` : ` · slides ${group.items[0] + 1}–${group.items[group.items.length - 1] + 1}`)));
      sheet("right", contents.children.length ? el("h2", {}, "Contents") : null, contents.children.length ? contents : null,
        el("p", { className: "pair-note" }, `${places.length} slides. Each is followed by a page with its slide notes.`),
        about.line && el("p", { className: "pair-about" + (about.notes ? " private" : "") }, about.line));
      for (const i of places) {
        sheet("left", fit(i, 1016), el("p", { className: "pair-n" }, `${i + 1} / ${places.length}`));
        const head = el("p", { className: "pair-head" }, `${i + 1}. ${titleOf(i)}`);
        const text = textIn(i, "pair-body reading-text handout-text");
        const notes = about.notes && api.slide(i) && api.slide(i).querySelector(".slide-body > aside.notes");
        if (notes && notes.textContent.trim()) text.append(el("h3", { className: "pair-notes" }, "Speaker notes"), ...notes.cloneNode(true).childNodes);
        const page = sheet("right" + (text.childNodes.length ? "" : " empty"), head, text);
        // What does not fit goes on to the next pair, a block at a time, with the slide small on its left page.
        let box = text, part = 1;
        while (box.scrollHeight > box.clientHeight + 1 && box.children.length > 1) {
          const moved = [];
          while (box.scrollHeight > box.clientHeight + 1 && box.children.length > 1) {
            moved.unshift(box.lastElementChild);
            box.lastElementChild.remove();
          }
          part += 1;
          sheet("left again", fit(i, 400), el("p", { className: "pair-n" }, `${i + 1}. ${titleOf(i)}, continued (${part})`));
          box = el("div", { className: "pair-body reading-text handout-text" }, ...moved);
          sheet("right", el("p", { className: "pair-head" }, `${i + 1}. ${titleOf(i)}, continued`), box);
        }
        page.dataset.place = i;
      }
      return book;
    }
    if (mode === "pairs") {
      // reveal.js's own print styles (for printing a talk without ?print-pdf) would lay the slide pictures out as a document: this is not that.
      root.classList.add("print-pdf");
      pairs();
      document.querySelector(".reveal").style.display = "none";
      root.classList.add("pairs-ready");
      return;
    }

    if (!student) {
      document.body.append(page(false, null));
      document.querySelector(".reveal").style.display = "none";
      return;
    }

    // ---------------------------------------------------------------- Study mode
    // The viewer's shell (shell.js), as in the cockpit: the bar with Study | Present, the contents
    // at the left (chapters, the slide shown, those seen, those with a note), and in the middle the
    // reading view of one slide: the slide, the reader's notes beside it at its height (if wanted;
    // N or one click hides them, and they stay hidden), and the handout text under it on paper, in
    // a column made for reading. On a phone the notes are under the slide, folded with a tap.
    const Reveal = window.Reveal;
    const core = window.SlideCore;
    const shell = window.SlideShell;
    const viewer = window.SlideViewer || {};
    const h = el;
    // Study opened from the cockpit (?study&inside): over it, in a frame; the audience sees nothing of it.
    const inside = asked.has("inside") && window.parent !== window;
    const is = (event, action) => core.keys.is(event, "read." + action);
    const keyOf = (action) => shell.keyName("read." + action);
    // The reader's own choices, the same for every presentation: the contents and the notes shown or not. Settings where
    // there is a server (settings.json), this browser's own in an exported file (core.js, chosen).
    const look = { notes: core.chosen("read.notes", true) !== false, contents: { shown: true, hidden: false }[core.chosen("read.contents", "auto")], folded: core.chosen("read.notes.folded", false) === true };
    const keepLook = () => {
      core.choose("read.notes", look.notes);
      core.choose("read.contents", look.contents === undefined ? "auto" : look.contents ? "shown" : "hidden");
      core.choose("read.notes.folded", look.folded);
    };
    // Where the reader was in this talk and which slides were seen, kept beside the notes.
    const PLACE = "slide-deck-study-place:" + KEY.slice("slide-deck-notes:".length);
    const where = core.local.get(PLACE, {}) || {};
    where.seen = where.seen || {};
    const leftAt = where.at || ""; // (before the first slide shown is written over it)
    const keepPlace = () => core.local.set(PLACE, where);
    // Stacked (the slide, then notes and text, one scrolling page) where there is no room for the
    // notes beside the slide: narrow (a phone upright, half a small laptop) or short (a phone on its side).
    const phone = () => innerWidth <= 760 || innerHeight <= 520;
    const notesOn = () => look.notes;
    let drawer = false; // the contents over the page, on a phone
    const contentsOn = () => (phone() ? drawer : look.contents !== undefined ? !!look.contents : innerWidth >= 1100);

    const said = h("p", { className: "st-said", hidden: true });
    said.setAttribute("role", "status");
    const say = (...message) => { said.replaceChildren(...message); said.hidden = false; clearTimeout(say.timer); say.timer = setTimeout(() => { said.hidden = true; }, 8000); };
    const picker = h("input", { type: "file", accept: ".md,.txt,text/plain,text/markdown", hidden: true });

    // ---------------------------------------------------------------- the bar
    const contentsButton = shell.button("contents", "Contents: the sections and slides, where you are and what you have seen", () => showContents(!contentsOn()));
    // (A short placeholder: "Search this presentation" was cut at every width, cohesion audit 23; the label says the rest.)
    const search = h("input", { type: "search", placeholder: "Search", className: "st-search" });
    search.setAttribute("aria-label", "Search this presentation");
    search.title = `Search the slides, their text and your notes (${keyOf("search")})`;
    const found = h("ul", { className: "st-found", hidden: true });
    const searchBox = h("div", { className: "st-search-box" }, h("span", { className: "st-search-icon", innerHTML: shell.svg("search", 16) }), search, found);
    const overviewButton = shell.button("overview", "Overview: every slide, section by section; type to search it (O)", () => api.overview.toggle());
    const notesButton = shell.button("notes", `Your notes beside each slide, if you want them; off stays off (${keyOf("notes")})`, () => setNotes(!notesOn()), { label: "Your notes" });
    // Copy link to this slide: a button of its own (it was in Print's menu, cohesion audit 23).
    const linkButton = shell.button("link", "Copy link to this slide: it opens this presentation in Read at this slide, and follows the slide when slides move", () => copyLink(), { className: "st-link" });
    const moreButton = shell.button("print", "Print, and your notes as a file", () => shell.menu(moreButton, moreItems()));
    const helpButton = shell.button("help", `What is where, and the keys (${keyOf("help")})`, () => showKeys());
    const phoneButton = shell.button("more", "Search, overview, notes, print", () => shell.menu(phoneButton, phoneItems()), { className: "vw-phone" });
    const liveButton = h("button", { type: "button", className: "vw-live", hidden: true, title: "The audience still sees the slide on show. Present takes you back to it." });
    liveButton.addEventListener("click", () => switchTo("present"));
    // "Follow the lecture": while this presentation is being presented from the tool (a presenter
    // view anywhere that reaches this server), Study can go along with the slide on show. Shown only
    // then; off until asked for; moving on one's own stops it, with a word, and a tap starts it again.
    // An exported file has no live source, so it never shows.
    const followButton = shell.button("follow", "Follow the lecture: go to each slide as the presenter shows it. Moving on your own stops following", () => follow(!following),
      { label: "Follow", className: "vw-keep st-follow" });
    followButton.hidden = true;
    let following = false, liveNow = null, steering = false;
    function follow(on) {
      following = !!on;
      shell.press(followButton, following);
      followButton.title = following ? "Following the lecture: each slide as the presenter shows it. Click to stop" : "Follow the lecture: go to each slide as the presenter shows it. Moving on your own stops following";
      if (following) goLive();
    }
    function goLive() {
      if (!following || !liveNow) return;
      const byNumber = liveNow.n - 1;
      const i = idOf(byNumber) === idNow(liveNow.file) ? byNumber : places.find((j) => idOf(j) === idNow(liveNow.file));
      if (i === undefined || i === api.here()) return;
      steering = true;
      api.go(i);
      steering = false;
    }
    async function lookLive() {
      try {
        const answer = await (await fetch(`/api/live?talk=${encodeURIComponent(deck.name)}`, { cache: "no-store" })).json();
        const was = liveNow;
        liveNow = answer.live;
        followButton.hidden = !liveNow;
        if (!liveNow && following) { follow(false); say("The lecture has ended, or the presenter view has closed: you are on your own again."); }
        if (liveNow && (!was || was.seq !== liveNow.seq)) goLive();
      } catch (error) { /* the server is gone: nothing to follow */ }
    }
    if (live && !inside) { lookLive(); setInterval(lookLive, 2000); }
    const cog = core.prefsButton();
    const top = shell.bar({
      mode: "study", title: meta.title || deck.title || "", contents: contentsButton, switchKey: "read.present",
      back: live && !inside && viewer.library ? viewer.library() : null,
      onSwitch: (to) => switchTo(to),
      right: [liveButton, followButton, searchBox, overviewButton, notesButton, linkButton, moreButton, h("i", { className: "vw-sep" }), helpButton, cog, phoneButton],
    });
    const anyNotes = () => Object.keys(notes).length > 0;
    // A link to the slide shown, by its id: it opens this presentation in Read at that slide, also once
    // slides have been moved about (theme/deck.js keeps the address on the id).
    async function copyLink() {
      const link = location.href.split("#")[0] + "#" + (idOf(api.here()) || "");
      try { await navigator.clipboard.writeText(link); say("The link to this slide is copied: " + link); } catch (error) { say("Copy this link to the slide: " + link); }
    }
    function moreItems() {
      return [
        ["Print", "The whole presentation on paper: every slide with its slide notes", () => printIt(false)],
        (notesOn() || anyNotes()) && ["Print with your notes", "The same, with your notes under each slide", () => printIt(true)],
        null,
        anyNotes() && ["Download your notes", "Save your notes as a Markdown file: each slide's title, then your note", download],
        ["Load notes…", "Read notes from a Markdown file downloaded here earlier", () => picker.click()],
      ].filter((item) => item !== false);
    }
    function phoneItems() {
      return [
        ["Search", "Search this presentation", () => { root.classList.add("st-searching"); search.focus(); }],
        ["Overview", "Every slide, section by section", () => api.overview.toggle()],
        [notesOn() ? "Hide your notes" : "Show your notes", "Your notes under each slide", () => setNotes(!notesOn())],
        ["Copy link to this slide", "A link that opens this presentation in Read at this slide (it follows the slide when slides move)", copyLink],
        null, ...moreItems()];
    }
    // The help (core/coach.js): ? outlines Read's areas a few at a time and lists its keys as bound.
    const k = (action) => shell.keyName(action) || "(none)";
    const PEN = [["L", "laser"], ["P", "pen"], ["A", "arrow"], ["R", "box"], ["C", "circle"], ["N", "numbered marker"], ["X", "eraser"]];
    let mine = [], pen = PEN;
    core.coach.guide("read", {
      title: "Read",
      steps: [
        { title: "Reading", areas: [{ at: ".vw-outline", say: "Contents: every section and slide, and which you have seen." },
          { at: core.coach.span(".st-main .st-slot", ".st-main .st-paper"), say: "The slide, with its slide notes under it." }] },
        { title: "Searching and your notes", areas: [{ at: ".st-search-box", say: "Search the slides, their text and your notes." },
          { at: () => notesButton, say: "Your notes beside each slide, kept in this browser." }] },
        { title: "Sharing and presenting", areas: [{ at: () => linkButton, say: "A link to this slide, to send." }, { at: () => moreButton, say: "Print, and your notes as a file." },
          { at: ".vw-modes", say: "Present: the Presenter view, for giving the talk." }] },
      ],
      keys: () => (mine = ["read.search", "read.notes", "read.present", "read.full", "read.help"].map((action) => String(k(action)).toUpperCase()), pen = PEN.filter(([key]) => !mine.includes(key)), [["→  ↓  Space  Enter", "Next (and the next step of a slide)"], ["←  ↑  Backspace", "Previous"], ["Home  End", "First or last slide"], ["Shift+↑  Shift+↓", "First slide of the section before or after"],
        ["O", "Overview, every slide by section; type to search it"], [k("read.search"), "Search the slides, their text and your notes"],
        [k("read.notes"), "Your notes beside the slide, on or off"], [k("read.present"), "Present: the Presenter view"],
        // (Read's own keys come first, above: a pen letter or F that one of them has is not listed with a second meaning.
        // By default N is Your notes, so the numbered marker is chosen in the pen's bar, and F is the slide alone.)
        [pen.map(([key]) => key).join("  "), `The pen: ${pen.map(([, name]) => name).join(", ")} on the slide${pen.length < PEN.length ? `; the ${PEN.filter((one) => !pen.includes(one)).map(([, name]) => name).join(" and the ")} in the pen's bar` : ""} (Esc puts it away; Shift held: a straight segment in the pen's stroke; marks are not kept)`],
        ...(mine.includes("F") ? [] : [["F", "Full screen"]]),
        ["Esc", "Out of your notes or the search"], [k("read.full"), "The slide alone, full screen (Esc comes back)"], [k("read.help"), "What is where, and these keys"]])
        .map(([keys, what]) => ({ group: "Read", keys, what })),
    });
    function showKeys() { core.coach.toggle("read"); }

    // Present: the cockpit. From the cockpit (inside), back to it; otherwise the cockpit opens here, at this slide.
    function switchTo(to) {
      if (to !== "present") return;
      const i = Math.max(0, api.here());
      if (inside) { window.parent.postMessage(JSON.stringify({ namespace: "viewer-shell", act: "present", file: idOf(i), i }), "*"); return; }
      location.href = `${viewer.base || location.pathname}?present&slide=${encodeURIComponent(idOf(i))}#/${i}`;
    }

    // ---------------------------------------------------------------- the contents
    const items = [];
    for (const group of api.groups) for (const i of group.items) items.push({ key: i, n: i + 1, title: titleOf(i), chapter: group.title || "" });
    const contents = shell.outline({ items, label: "Contents", go: (i) => { api.go(i); if (phone()) showContents(false); } });
    function showContents(on) {
      if (phone()) drawer = !!on;
      else { look.contents = !!on; keepLook(); }
      arrange();
    }

    // ---------------------------------------------------------------- the middle: slide, notes, text
    const slot = h("div", { className: "st-slot" });
    const area = h("textarea", { className: "st-area", placeholder: "Your notes for this slide" });
    const notesTitle = h("button", { type: "button", className: "st-notes-title", title: "Fold your notes away, or open them" }, "Your notes");
    notesTitle.addEventListener("click", () => { if (phone()) { look.folded = !look.folded; keepLook(); arrange(); } });
    const keptNote = h("p", { className: "st-kept st-saved" });
    const again = h("p", { className: "st-kept st-again", hidden: true });
    const notesPanel = h("aside", { className: "st-notes" },
      h("div", { className: "st-notes-head" }, notesTitle,
        shell.button("close", `Hide your notes (${keyOf("notes")}). They stay hidden until you want them: the Your notes button brings them back`, () => setNotes(false), { className: "st-notes-close" })),
      area, again, keptNote);
    notesPanel.setAttribute("aria-label", "Your notes for this slide");
    const stage = h("div", { className: "st-stage" }, slot, notesPanel);
    const textTitle = h("p", { className: "st-title" });
    const text = h("div", { className: "reading-text handout-text st-body" });
    const paper = h("article", { className: "st-paper" }, textTitle, text);
    paper.setAttribute("aria-label", "Slide notes");
    const reader = h("div", { className: "st-reader" }, paper,
      deck.about && deck.about.line ? h("p", { className: "st-about" + (deck.about.notes ? " private" : ""), title: deck.about.version || "" }, deck.about.line) : null);
    const middle = h("main", { className: "st-main" }, stage, reader);
    // ---------------------------------------------------------------- the carousel
    // Each slide's whole page (the slide, its slide notes, Your notes) is one item of a strip that is
    // swiped sideways: a finger, a touchpad's two-finger swipe, a touch screen. Native scroll-snap does
    // the work, one page at a time. The page in the middle is the live one; beside it are still copies
    // of the slides before and after (made when needed), and once the strip settles on one of them,
    // that slide becomes the live page and the strip is centred again. Keys, buttons, the contents,
    // Follow and links change the slide the same way, so the address and everything else follow.
    // A page scrolls up and down on its own; only a mostly sideways gesture changes slide.
    const ghostBefore = h("div", { className: "st-ghost", hidden: true }), ghostAfter = h("div", { className: "st-ghost", hidden: true });
    ghostBefore.setAttribute("aria-hidden", "true");
    ghostAfter.setAttribute("aria-hidden", "true");
    // (The live page first in the document, so that it is what a look-up finds; the one before is shown first by CSS order.)
    ghostBefore.classList.add("st-before");
    const strip = h("div", { className: "st-strip" }, middle, ghostBefore, ghostAfter);
    // A card beside is the live page's own build (the same elements and classes, so the same CSS lays
    // it out to the pixel): the slide's still copy in a slot of the same size and place, Your notes beside
    // or under it as they are, the slide notes under it; at the top and full size, as the page will be
    // once that slide is the live one. The whole card moves as one.
    function ghost(el, i) {
      el.replaceChildren();
      el.hidden = i < 0 || i >= places.length;
      if (el.hidden) return;
      const w = parseFloat(getComputedStyle(root).getPropertyValue("--st-slide-w")) || 640;
      const copy = api.copyOf(api.slide(i), w);
      copy.removeAttribute("href");
      const slotCopy = slot.cloneNode(false);
      slotCopy.append(h("div", { className: "reveal reading-slide st-ghost-slide" }, copy));
      const stageCopy = stage.cloneNode(false);
      stageCopy.append(slotCopy);
      // Your notes where the live page has them: beside the slide, or on a phone at the top of the text.
      if (notesPanel.parentElement === stage) stageCopy.append(notesPanel.cloneNode(true));
      const readerCopy = reader.cloneNode(true);
      const areaCopy = readerCopy.querySelector("textarea") || stageCopy.querySelector("textarea");
      if (areaCopy) { areaCopy.value = noteOf(i); areaCopy.tabIndex = -1; }
      const words = textOf(i);
      readerCopy.querySelector(".st-title").textContent = `${i + 1}. ${titleOf(i)}`;
      const body = readerCopy.querySelector(".st-body");
      body.replaceChildren(...(words ? [...words.cloneNode(true).childNodes] : [h("p", { className: "reading-none" }, "This slide has no slide notes.")]));
      readerCopy.querySelector(".st-paper").classList.toggle("empty", !words);
      const page = middle.cloneNode(false);
      page.style.setProperty("--st-shrink", "1");
      page.append(stageCopy, readerCopy);
      page.inert = true;
      el.append(page);
    }
    const centre = () => { strip.scrollTo({ left: ghostBefore.hidden ? 0 : strip.clientWidth, behavior: "instant" }); };
    // The pages beside are there to be swiped to, and empty at rest; their copies are made the moment the
    // strip starts to move, and cleared once it has settled (so at rest the page holds one slide's page).
    let filled = false;
    function fill() {
      if (filled || root.classList.contains("st-full")) return;
      filled = true;
      ghost(ghostBefore, here - 1);
      ghost(ghostAfter, here + 1);
    }
    function besides() {
      if (root.classList.contains("st-full")) return;
      ghostBefore.replaceChildren();
      ghostAfter.replaceChildren();
      ghostBefore.hidden = here <= 0;
      ghostAfter.hidden = here >= places.length - 1;
      filled = false;
      centre();
    }
    // The cards beside are filled the moment a gesture may begin (a touch, a pointer pressed, a sideways
    // wheel), so the real neighbour slides in, wherever on the card the swipe starts.
    strip.addEventListener("pointerdown", (event) => { if (event.pointerType !== "mouse") fill(); }, { passive: true });
    strip.addEventListener("wheel", (event) => { if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) fill(); }, { passive: true });
    let settling = null;
    const typing = () => document.activeElement === area || String(getSelection() || "").length > 0;
    function settle() {
      const w = strip.clientWidth, base = ghostBefore.hidden ? 0 : w, x = strip.scrollLeft;
      // Typing in one's notes, or selecting text, never changes slide: the strip goes back.
      if (typing()) { besides(); return; }
      if (x < base - w / 2 && here > 0) api.go(here - 1);
      else if (x > base + w / 2 && here < places.length - 1) api.go(here + 1);
      else besides();
    }
    // A finger on a touch screen: Read moves the strip itself. The browser keeps the up-and-down scroll
    // and pinch zoom (touch-action: pan-y, study.css) but never pans the strip sideways, so no fling of
    // its own runs under the card. Once the finger has gone 8 px, the gesture is upright (the page
    // scrolls, as ever) or sideways: then the strip follows the finger exactly, and when the finger
    // lifts it glides to the card the flick points at (or, slowly let go, the one most of the screen
    // shows), starting at the finger's own speed and coming to rest in 70 to 200 ms (0.25 ms a pixel of
    // the way left: half the browser's own settle or less, which took 0.15 to 0.8 s and could not be
    // timed), never past the card; the slide changes the moment it arrives. A touchpad or a wheel
    // still scrolls the strip natively, with its snap.
    const recent = [];
    let gliding = 0, drag = null;
    const free = () => { strip.style.scrollSnapType = ""; };
    function glide(t) {
      const w = strip.clientWidth, base = ghostBefore.hidden ? 0 : w, x = strip.scrollLeft;
      // The finger's speed over its last 100 ms before it lifted (by the events' own times: they can arrive in bursts), as the strip moves: px/ms.
      const kept = recent.filter(([at]) => t - at < 100);
      const v = kept.length > 1 ? -(kept[kept.length - 1][1] - kept[0][1]) / Math.max(1, kept[kept.length - 1][0] - kept[0][0]) : 0;
      let dir = Math.abs(v) > 0.3 ? Math.sign(v) : Math.abs(x - base) > w / 2 ? Math.sign(x - base) : 0;
      if (typing() || (dir < 0 && here <= 0) || (dir > 0 && here >= places.length - 1)) dir = 0;
      const target = base + dir * w, from = x, distance = Math.abs(target - from);
      const toward = Math.max(0, v * Math.sign(target - from));
      let time = Math.max(70, Math.min(200, distance * 0.25));
      if (toward > 0) time = Math.min(time, Math.max(60, 3 * distance / toward));
      if (gliding % 2) gliding += 1; // (odd: one under way; it stops where it is)
      const run = ++gliding;
      strip.style.scrollSnapType = "none";
      clearTimeout(settling);
      const begun = performance.now();
      const step = (now) => {
        if (run !== gliding) return;
        const k = distance < 1 ? 1 : Math.min(1, (now - begun) / time);
        // A cubic Hermite curve: from the finger's speed to rest, at the card.
        const reach = (-2 * k ** 3 + 3 * k ** 2) * (target - from) + (k ** 3 - 2 * k ** 2 + k) * time * toward * Math.sign(target - from);
        strip.scrollLeft = from + reach;
        if (k < 1) { requestAnimationFrame(step); return; }
        gliding += 1;
        strip.scrollLeft = target;
        settle();
        // Snapping back on only once the strip is centred on the live page, and centred again with it on:
        // otherwise the browser keeps the card it came to as its snap target and glides back to it after
        // the cards beside are emptied (a second slide on, a moment later).
        requestAnimationFrame(() => { if (gliding % 2 || drag) return; free(); centre(); }); // (centred again with the snap on: that is now its target)
      };
      requestAnimationFrame(step);
    }
    strip.addEventListener("touchstart", (event) => {
      if (!event.touches || event.touches.length !== 1 || root.classList.contains("marking") || event.target.closest(".deck-annotate")) { drag = null; return; } // (a pen in hand: the finger draws; the pen's strip: it is pushed)
      if (gliding % 2) gliding += 1; // (caught mid-glide: the finger has it from here)
      const touch = event.touches[0];
      drag = { x: touch.clientX, y: touch.clientY, from: strip.scrollLeft, axis: null };
      recent.length = 0;
      recent.push([event.timeStamp, touch.clientX]);
    }, { passive: true });
    strip.addEventListener("touchmove", (event) => {
      if (!drag || !event.touches || event.touches.length !== 1) { drag = null; return; }
      const touch = event.touches[0], dx = touch.clientX - drag.x, dy = touch.clientY - drag.y;
      if (!drag.axis && Math.hypot(dx, dy) > 8) {
        drag.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
        if (drag.axis === "x") { fill(); strip.style.scrollSnapType = "none"; clearTimeout(settling); }
      }
      if (drag.axis !== "x") return;
      strip.scrollLeft = drag.from - dx;
      recent.push([event.timeStamp, touch.clientX]);
      if (recent.length > 12) recent.shift();
    }, { passive: true });
    const lift = (event) => { const was = drag; drag = null; if (was && was.axis === "x") glide(event.timeStamp); };
    strip.addEventListener("touchend", (event) => { if (!event.touches.length) lift(event); }, { passive: true });
    strip.addEventListener("touchcancel", lift, { passive: true });
    strip.addEventListener("scroll", () => {
      if (Math.abs(strip.scrollLeft - (ghostBefore.hidden ? 0 : strip.clientWidth)) > 1) fill();
      clearTimeout(settling);
      if (gliding % 2 || (drag && drag.axis === "x")) return; // (a finger or a glide has it: it settles when it arrives)
      settling = setTimeout(settle, 90);
    }, { passive: true });
    // (The scrim inside the shell, beside the Contents drawer: the shell is fixed, a stacking context of its own, so a scrim in
    // the page's body lay over the drawer and dimmed it. Cohesion audit 24.)
    const scrim = h("div", { className: "st-scrim" });
    const page_ = h("div", { className: "st-shell" }, contents.el, scrim, strip);
    scrim.addEventListener("click", () => showContents(false));
    root.classList.add("study-shell");
    if (inside) root.classList.add("st-inside");
    document.body.append(top.el, page_, said, picker);
    slot.append(document.querySelector(".reveal"));

    let here = Math.max(0, api.here());
    // On a phone the slide stays at the top while the text scrolls under it, shrinking to about half
    // its size as one reads on, so the text gets room; it never scrolls away.
    middle.addEventListener("scroll", () => {
      if (!phone() || filled) return; // (not while the card is swiped: it moves as it is)
      const k = Math.max(0.5, 1 - middle.scrollTop / 600);
      root.style.setProperty("--st-shrink", k.toFixed(3));
    }, { passive: true });
    area.addEventListener("input", () => { setNote(here, area.value, notesPanel); keptLine(); });
    area.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); area.blur(); } });
    function keptLine() {
      keptNote.classList.toggle("warn", !kept);
      keptNote.textContent = kept ? "Saved as you type, in this browser only." : "This browser does not keep notes for this page (private window, or storage is off): download them before you close it.";
      keptNote.title = "Your notes live in this browser, on this computer only, and nowhere else. Download them (the print menu) to keep them, to move them or to print them."
        + (carried ? ` They began as your notes on the earlier copy of this presentation (${carried}).` : "") + " Marks drawn on a slide are not kept: they are gone when the page is closed.";
    }
    function setNotes(on) {
      look.notes = !!on;
      keepLook();
      arrange();
      // (By touch, no key: the place to tap is said instead; on a phone the bar's ⋯ holds it. Cohesion audit 24.)
      const touch = root.classList.contains("st-phone") || matchMedia("(hover: none) and (pointer: coarse)").matches;
      const back = root.classList.contains("st-phone") ? "Show your notes in the ⋯ menu" : touch ? "The Your notes button" : (keyOf("notes") || "The Your notes button");
      if (!on) say(`Your notes are hidden, and stay hidden. ${back} brings them back.`);
      else said.hidden = true;
    }

    // The sizes: the slide as large as the room allows (at most 60% of the height, so the text below
    // has room to be read), the notes beside it at its height, the text under both.
    function arrange() {
      const small = phone();
      root.classList.toggle("st-phone", small);
      root.classList.toggle("st-contents", contentsOn());
      root.classList.toggle("st-notes-off", !notesOn());
      root.classList.toggle("st-folded", small && !!look.folded);
      shell.press(contentsButton, contentsOn());
      shell.press(notesButton, notesOn());
      if (small && notesPanel.parentElement !== reader) reader.prepend(notesPanel);
      if (!small && notesPanel.parentElement !== stage) stage.append(notesPanel);
      root.style.setProperty("--st-ol-w", !small && contentsOn() ? "264px" : "0px");
      const room = middle.getBoundingClientRect();
      const ratio = ((api.config && api.config.height) || 720) / ((api.config && api.config.width) || 1280);
      const pad = small ? 0 : 24, gap = 16;
      const notesW = !small && notesOn() ? Math.round(Math.max(250, Math.min(380, room.width * 0.27))) : 0;
      const wide = room.width - 2 * pad - (notesW ? notesW + gap : 0);
      // Stacked, the slide is as wide as the page but never taller than the window under the bar
      // (a phone on its side); beside its notes, at most 60% of the height.
      const tall = small ? room.height : (room.height - 20) * 0.6;
      // reveal.js draws a slide at a scale rounded to a hundredth; the slide's place is made that size
      // exactly, so the live slide fills it and its copies on the cards beside are the same to the pixel.
      const cw = (api.config && api.config.width) || 1280;
      const k = Math.floor(Math.max(160, Math.min(wide, tall / ratio)) / cw * 100) / 100;
      root.style.setProperty("--st-slide-w", k * cw + "px");
      root.style.setProperty("--st-slide-h", k * cw * ratio + "px");
      root.style.setProperty("--st-notes-w", notesW + "px");
      Reveal.layout();
      requestAnimationFrame(besides);
    }
    new ResizeObserver(() => arrange()).observe(document.body);

    // ---------------------------------------------------------------- the slide, full screen
    // F, the slide's own full-screen button, or a double tap: the slide alone, as large as the screen
    // allows (16:9 in the middle, dark bars round it), with a small ✕; Esc or ✕ comes back. The slide's
    // container goes full screen where the browser allows it; elsewhere (iOS Safari) it covers the
    // page. Arrows, swipes and steps work there as on the page. On a phone held upright, a quiet word
    // once that sideways the slide is larger.
    const closeFull = h("button", { type: "button", className: "st-full-close", title: "Back to the page (Esc)", ariaLabel: "Leave full screen" }, "✕");
    const turnHint = h("p", { className: "st-full-hint", hidden: true }, "Turn your phone sideways for a bigger slide");
    slot.append(closeFull, turnHint);
    closeFull.addEventListener("click", (event) => { event.stopPropagation(); slideFull(false); });
    function slideFull(on) {
      const want = on === undefined ? !root.classList.contains("st-full") : !!on;
      root.classList.toggle("st-full", want);
      if (want) {
        if (slot.requestFullscreen && !inside) slot.requestFullscreen().catch(() => { /* the overlay covers the page instead */ });
        let told = false;
        try { told = localStorage.getItem("slide-deck-read-turn-hint") === "1"; } catch (error) { /* told now */ }
        if (phone() && innerHeight > innerWidth && !told) {
          turnHint.hidden = false;
          setTimeout(() => { turnHint.hidden = true; }, 4000);
          try { localStorage.setItem("slide-deck-read-turn-hint", "1"); } catch (error) { /* once per page then */ }
        }
      } else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
      requestAnimationFrame(() => { Reveal.layout(); if (!want) besides(); });
    }
    document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement && root.classList.contains("st-full")) { root.classList.remove("st-full"); requestAnimationFrame(() => Reveal.layout()); } });
    slot.addEventListener("dblclick", (event) => { if (!event.target.closest("button, a, input, textarea")) slideFull(); });
    window.SlideReadFull = slideFull; // (the slide's own bar, theme/deck.js, calls it in Read)

    // ---------------------------------------------------------------- printing
    // Print (and Print with your notes): the whole presentation as a document, every slide with its
    // slide notes, built for the printer only (page() below) and gone when printing is done. (The
    // reading view that showed the same page on screen was taken out on 2026-12-01: Read shows one
    // slide at a time; the overview and the search find any slide.)
    let printing = null;
    function printIt(withNotes) {
      if (printing) printing.remove();
      printing = page(withNotes, null);
      printing.classList.add("print-only");
      document.body.append(printing);
      root.classList.add("printing-page");
      const done = () => {
        window.removeEventListener("afterprint", done);
        if (printing) printing.remove();
        printing = null;
        root.classList.remove("printing-page");
      };
      window.addEventListener("afterprint", done);
      setTimeout(() => window.print(), 300);
    }

    // The notes as a text file, and back. Each note stands under its slide's heading and a
    // line that names the slide's id; a file edited by hand comes back as long as those lines stay.
    function download() {
      const out = [`# Your notes: ${meta.title || deck.title}`, `<!-- slide-deck notes for: ${deck.name} -->`, ""];
      const first = (i) => places.find((j) => idOf(j) === idOf(i)) === i; // a slide shown at several places has one note
      for (const i of places) if (noteOf(i) && first(i)) out.push(`## ${i + 1}. ${titleOf(i)}`, `<!-- slide: ${idOf(i)} -->`, "", noteOf(i).trim(), "");
      if (orphans().length) {
        out.push("# Notes on removed slides", "");
        for (const id of orphans()) out.push(`## ${notes[id].title || id}`, `<!-- slide: ${id} -->`, "", notes[id].text.trim(), "");
      }
      const link = el("a", { href: URL.createObjectURL(new Blob([out.join("\n")], { type: "text/markdown" })), download: `${deck.name}-notes.md` });
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      say(`Downloaded ${Object.keys(notes).length} note(s) as ${deck.name}-notes.md.`);
    }
    function parseNotes(source) {
      const read = {};
      const marks = [...source.matchAll(/^<!-- slide: (.+?) -->[ \t]*$/gm)];
      marks.forEach((mark, k) => {
        const before = source.slice(0, mark.index).trimEnd().split("\n").pop() || "";
        let body = source.slice(mark.index + mark[0].length, k + 1 < marks.length ? marks[k + 1].index : source.length);
        if (k + 1 < marks.length) body = body.replace(/\n## [^\n]*\n?$/, "\n"); // the next note's heading
        body = body.replace(/\n# Notes on removed slides\s*$/, "\n").trim();
        if (body) read[mark[1]] = { text: body, title: before.replace(/^##\s*(\d+\.\s*)?/, "") };
      });
      return read;
    }
    function importNotes(source) {
      const read = parseNotes(source);
      let added = 0, same = 0;
      for (const [written, note] of Object.entries(read)) {
        const id = idNow(written); // notes written under a slide's earlier name go to the slide as it is called now
        const have = (notes[id] || {}).text || "";
        if (have.trim() === note.text) { same += 1; continue; }
        // A note that is already here is kept, with the imported one under it.
        notes[id] = { text: have.trim() ? have.trim() + "\n\n" + note.text : note.text, title: (notes[id] || {}).title || note.title };
        added += 1;
      }
      try { localStorage.setItem(KEY, JSON.stringify(notes)); kept = true; } catch (error) { kept = false; }
      places.forEach((i) => notify(i, null));
      if (added) arrange(); // (the panel shows them, unless the reader hid it)
      say(Object.keys(read).length ? `Loaded ${added} note(s)` + (same ? `; ${same} were already here.` : ".") : "That file holds no notes written by this page.");
    }
    picker.addEventListener("change", async () => {
      if (picker.files[0]) importNotes(await picker.files[0].text());
      picker.value = "";
    });

    // ---------------------------------------------------------------- search
    // Every word typed must be in the slide's title, its words, its handout text or one's note.
    function lookUp() {
      const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      found.textContent = "";
      found.hidden = !words.length;
      if (!words.length) return;
      let n = 0;
      for (const i of places) {
        const hay = [titleOf(i), wordsOf(i), textOf(i) ? textOf(i).textContent : "", noteOf(i)].join(" \n ");
        const low = hay.toLowerCase();
        if (!words.every((word) => low.includes(word))) continue;
        n += 1;
        const at = low.indexOf(words[0]);
        const row = h("li", { tabIndex: -1 }, h("b", {}, `${i + 1}. ${titleOf(i)}`), h("small", {}, hay.slice(Math.max(0, at - 30), at + 70).replace(/\s+/g, " ")));
        const pick = () => { api.go(i); search.blur(); found.hidden = true; root.classList.remove("st-searching"); };
        row.addEventListener("click", pick);
        row.addEventListener("keydown", (event) => { if (event.key === "Enter") pick(); });
        found.append(row);
      }
      if (!n) found.append(h("li", { className: "st-none" }, "Nothing in this presentation matches."));
    }
    search.addEventListener("input", lookUp);
    search.addEventListener("focus", lookUp);
    search.addEventListener("blur", () => setTimeout(() => { if (!searchBox.contains(document.activeElement)) { found.hidden = true; root.classList.remove("st-searching"); } }, 150));
    searchBox.addEventListener("keydown", (event) => {
      const rows = [...found.querySelectorAll("li[tabindex]")];
      const at = rows.indexOf(document.activeElement);
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); if (search.value) { search.value = ""; lookUp(); search.focus(); } else search.blur(); }
      else if (event.key === "ArrowDown" && rows.length) { event.preventDefault(); rows[Math.min(rows.length - 1, at + 1)].focus(); }
      else if (event.key === "ArrowUp" && at >= 0) { event.preventDefault(); (at === 0 ? search : rows[at - 1]).focus(); }
      else if (event.key === "Enter" && document.activeElement === search && rows.length) { event.preventDefault(); rows[0].click(); }
    });

    // ---------------------------------------------------------------- the keys
    // Before the talk's own: S, N, / and ? are Study mode's (the presentation would take N as the numbered marker and ? as reveal.js's help).
    document.addEventListener("keydown", (event) => {
      if (/^(input|textarea|select)$/i.test(event.target.tagName) || event.target.isContentEditable) return;
      if (api.overview.isOpen() || document.querySelector(".vw-menu, .coach")) return;
      const take = () => { event.preventDefault(); event.stopPropagation(); };
      if (is(event, "present")) { take(); switchTo("present"); }
      else if (is(event, "notes")) { take(); setNotes(!notesOn()); }
      else if (is(event, "search")) { take(); if (phone()) root.classList.add("st-searching"); search.focus(); search.select(); }
      else if (is(event, "help")) { take(); showKeys(); }
      else if (is(event, "full")) { take(); slideFull(); }
      else if (event.key === "Escape" && root.classList.contains("st-full")) { take(); slideFull(false); }
      else if (event.key === "Escape" && drawer) { take(); showContents(false); }
      // (The message after presenting: here, as reveal.js takes every Esc after this.)
      else if (event.key === "Escape" && !root.classList.contains("marking") && core.shutPresented()) take();
    }, true);

    // ---------------------------------------------------------------- the slide shown
    // Which slides have a note: a pencil in the contents, a ring on the slide's dot in every chapter bar, a mark in the overview.
    function marks() {
      for (const i of places) {
        contents.mark(i, "noted", !!noteOf(i));
        document.querySelectorAll(`.chrome-chapters .dots i[data-go="${i}"], .overview-cell[data-place="${i}"]`)
          .forEach((mark) => mark.classList.toggle("noted", !!noteOf(i)));
      }
    }
    function counted() {
      const seen = places.filter((i) => where.seen[idOf(i)]).length;
      contents.count(`${seen} of ${places.length} seen`);
    }
    function show() {
      const i = Math.max(0, api.here());
      here = i;
      if (following && !steering && liveNow && idOf(i) !== idNow(liveNow.file)) {
        follow(false);
        const back = h("button", { type: "button" }, "Follow again");
        back.addEventListener("click", () => { follow(true); said.hidden = true; });
        say("You moved on your own, so Read stopped following the lecture. ", back);
      }
      const group = api.groups.find((g) => g.items.includes(i));
      top.setWhere(`${group && group.title ? group.title + " · " : ""}${i + 1} / ${places.length}`);
      textTitle.textContent = `${i + 1}. ${titleOf(i)}`;
      text.textContent = "";
      if (textOf(i)) text.append(...textOf(i).cloneNode(true).childNodes);
      else text.append(h("p", { className: "reading-none" }, "This slide has no slide notes."));
      paper.classList.toggle("empty", !textOf(i));
      reader.scrollTop = 0;
      middle.scrollTop = 0;
      root.style.setProperty("--st-shrink", "1");
      besides(); // (in the same frame as the slide: the card swiped in and the live page are one picture)
      if (document.activeElement !== area) area.value = noteOf(i);
      area.setAttribute("aria-label", `Your notes on slide ${i + 1}`);
      // A note belongs to the slide, not to a place in the talk: where the talk shows a slide more than once, the note is the same at each.
      const also = places.filter((j) => j !== i && idOf(j) === idOf(i));
      again.hidden = !also.length;
      again.textContent = also.length ? `This slide is also slide ${also.map((j) => j + 1).join(" and ")} of this presentation; your note on it is one note, shown at each place.` : "";
      contents.here(i);
      where.seen[idOf(i)] = 1;
      where.at = idOf(i);
      keepPlace();
      contents.mark(i, "seen", true);
      counted();
    }
    listeners.push((changed, by) => {
      if (!notesPanel.isConnected) return false;
      if (changed === here && by !== notesPanel) area.value = noteOf(here);
      return true;
    });
    listeners.push(() => { marks(); return true; });
    for (const i of places) if (where.seen[idOf(i)]) contents.mark(i, "seen", true);
    Reveal.on("slidechanged", show);
    document.addEventListener("deck-overview", marks);
    keptLine();
    arrange();
    show();
    marks();

    // Where to start: the slide named in the address (the tool's ?slide=, or #/n), else where this
    // reader left off, said in a line that offers the beginning instead.
    const wanted = live ? places.find((i) => idOf(i) === idNow(asked.get("slide") || "")) : undefined;
    const addressed = /^#\/\d/.test(viewer.hash || "") || /^#\/?[a-z][a-z0-9-]*$/i.test(viewer.hash || ""); // a place, or a slide by its id (a link to it)
    const left = places.find((i) => idOf(i) === idNow(leftAt));
    // A link to a slide this copy does not have (another presentation's, or a hidden one left out of an
    // export): the presentation opens at its start, and says so quietly.
    const linkedId = (/^#\/?([a-z][a-z0-9-]*)$/i.exec(viewer.hash || "") || [])[1];
    const unknownLink = linkedId && !places.some((i) => (deck.slides[i].id || "") === linkedId);
    if (wanted !== undefined) api.go(wanted);
    else if (unknownLink) {
      api.go(0);
      say("The link named a slide that is not in this presentation (or not in this copy of it), so it opens at the start.");
    } else if (!addressed && !inside && left > 0) {
      api.go(left);
      const start = h("button", { type: "button" }, "Start from the beginning");
      start.addEventListener("click", () => { api.go(0); said.hidden = true; });
      say(`Opened where you left off: slide ${left + 1}. `, start);
    }

    // Presenting has ended and came back here (present.js, end): how long it ran, and Resume. Said once: the address
    // forgets it. The audience's window opens in the click's own instant, unless presenting without one was chosen.
    if (asked.has("ended") && !inside) {
      const seconds = Number(asked.get("ended")) || 0, at = Number((/^#\/(\d+)/.exec(viewer.hash || "") || [])[1] || 0);
      const more = `&clock=${seconds}` + (asked.get("shown") ? "&slide=" + encodeURIComponent(asked.get("shown")) : "");
      try { history.replaceState(null, "", location.pathname + "?read" + location.hash); } catch (error) { /* it is said again if the page is loaded again */ }
      say(...core.presented(Number(asked.get("n")) || at + 1, seconds, () => {
        said.hidden = true;
        if (core.pref("presenter.audience_window", true) !== false) window.open(viewer.address("audience", at || "0"), "slide-deck-audience", "popup,width=1280,height=760");
        location.href = viewer.address("present" + more, at);
      }));
    }

    // Opened from the cockpit: it says where to be and which slide the audience sees.
    if (inside) {
      window.addEventListener("message", (event) => {
        if (!window.SlideSanitize.fromOurs(event, [window.parent])) return;
        let data = null;
        try { data = JSON.parse(event.data); } catch (error) { return; }
        if (!data || data.namespace !== "viewer-shell") return;
        if (data.act === "go") { const i = places.find((j) => idOf(j) === idNow(data.file || "")); if (i !== undefined) { api.go(i); } }
        else if (data.act === "live") { liveButton.hidden = !data.n; liveButton.textContent = `Live: slide ${data.n}`; liveButton.title = `The audience still sees slide ${data.n}${data.title ? ": " + data.title : ""}. Present takes you back to it.`; }
      });
      window.parent.postMessage(JSON.stringify({ namespace: "viewer-shell", act: "ready" }), "*");
    }
    window.SlideReading.notes = () => notes;
  }

  window.SlideReading = { start };
})();
