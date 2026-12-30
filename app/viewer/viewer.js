// viewer.js: one viewer for a talk, the same served live and compiled into an exported file.
//
// Every /presentations/<name>/ is viewer/index.html, and ./slide export writes that same page into one
// file, with every script and style inside. The mode is in the address:
//   ?present    the cockpit: the speaker view (present.js), which opens the audience's window
//   ?study      Study mode: the slides with their handout text and the reader's own notes (study.js);
//               ?study&inside is Study mode opened from the cockpit, over it in a frame
//   (both in the same shell, shell.js: one top bar, the contents; the switch between the modes is in the control bar of deck.js)
//   ?single     Present on this screen only: the talk full screen, no cockpit
//   ?audience   the audience's window, opened by the cockpit
//   (nothing)   the talk as it is shown; an exported file opens in Study mode instead
// and, used by the pages themselves, ?thumb=N (a picture), ?receiver (the cockpit's previews),
// ?page and ?pairs (an exported file printed: the reading page, the paired PDF), ?measure (every slide
// measured for a file of another format: measure.js, loaded out of sight by core/convert.js and ./slide export --pptx).
//
// What differs between the tool and an exported file is said here and nowhere else (the adapter,
// window.SlideViewer): where the talk comes from (the server, or window.SLIDE_DECK in the file),
// the address of the talk's own page (frames and the audience's window open the same page or
// file again with another mode), the speaker view's filmstrip data and pictures, where a
// preference changed in the cockpit goes, and what only the tool has: the links back to the
// editor and the library. What a copy holds (speaker notes or not) is decided by ./slide export.
(() => {
  const exported = window.SLIDE_DECK || null;
  const live = !exported;
  const params = new URLSearchParams(location.search);
  const q = encodeURIComponent;
  const talk = live ? decodeURIComponent(location.pathname.split("/").filter(Boolean).pop() || "") : exported.name || "";
  // The talk's own page: frames and the audience's window are this page (or file) again, in another mode.
  const base = live ? `/presentations/${q(talk)}/` : location.pathname;
  const address = (mode, n) => `${base}?${mode}` + (n ? `#/${n}` : "");
  const inner = ["thumb", "receiver", "audience", "page", "pairs", "print-pdf"].some((p) => params.has(p));
  let mode = params.has("present") && !inner ? "present" : params.has("study") || params.has("read") ? "study" : params.has("single") ? "single" : "";
  // An exported file opens as it was made to open: Study mode, or the talk on this screen, or (./slide export --handout) one page to read.
  if (!mode && exported && !inner) mode = exported.start === "page" ? "" : exported.start === "present" || exported.start === "single" ? "single" : "study";
  // ?measure (the tool only): every slide drawn as shown and measured, for a file of another format (measure.js).
  if (!mode && live && params.has("measure")) mode = "measure";
  const root = document.documentElement;
  if (mode) root.dataset.viewer = mode;

  // A mode's own files: fetched in the tool, switched on in an exported file (which holds them
  // all, each style off until its mode is the one shown: they style the whole page).
  function need(name, files) {
    for (const style of document.querySelectorAll(`style[data-viewer~="${name}"]`)) style.media = "all";
    // The preferences ride on the page's colours (--ui-prefs): read again now that they are on.
    // (In the file the mode's script comes after this one: it is there once the page is read.)
    if (!live) {
      uiMode();
      if (window.SlideCore) window.SlideCore.rereadPrefs();
      return new Promise((done) => (document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", () => done()) : done()));
    }
    const loads = files.map((file) => new Promise((done, fail) => {
      const made = file.endsWith(".css") ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: file }) : Object.assign(document.createElement("script"), { src: file });
      made.onload = done;
      made.onerror = () => fail(new Error("could not load " + file));
      document.head.append(made);
    }));
    return Promise.all(loads).then(uiMode);
  }
  // Dark, light or the system's, as the preferences say (the pages' colours carry it, as core.js reads it).
  function uiMode() {
    const m = getComputedStyle(root).getPropertyValue("--ui-mode").trim();
    if (["dark", "light", "system"].includes(m)) root.dataset.ui = m;
  }
  const CHROME = ["/core/chrome.css", "/core/chrome-user.css"];
  // The pen's bar and what it is drawn with (core/bar.js, a bar from the tool registry; theme/deck.js loads the same for a talk only shown).
  const PEN = ["/core/icons.js", "/core/registry.js", "/core/menu.js", "/core/bar.js", "/theme/markbar.js"];
  const core = () => (window.SlideCore ? Promise.resolve() : need("core", ["/core/core.js"]));

  // ---------------------------------------------------------------- the speaker view's data
  // The filmstrip: every slide of the talk (hidden ones too, in the tool), with its title and
  // chapter, and the place of each shown slide's picture. An exported file carries its own small
  // pictures (./slide export draws them, window.SLIDE_DECK.thumbs); one made without Chromium has none, and
  // the strip shows the titles. (It holds no hidden slides either: they are the presenter's own.)
  // As the server names a slide (deck.py, slide_title): its first heading, or a readable form of its file's name.
  // A slide's title: core.js's slideTitle (as deck.py's slide_title), core.js being loaded by then.
  const titleOf = (text) => window.SlideCore.slideTitle(text);
  async function strip() {
    if (live) {
      const get = (path) => fetch(path, { cache: "no-store" }).then((r) => r.json());
      const [all, shown] = await Promise.all([get(`/api/talk/${q(talk)}?all=1`), get(`/api/talk/${q(talk)}`)]);
      return { all: all.slides, shown: shown.slides };
    }
    const titles = {};
    for (const c of exported.chapters || []) titles[c.id] = c.title;
    const slides = exported.slides.map((s, i) => ({ file: s.id || s.file, title: titleOf(s.text), chapter: [titles[(exported.order || [])[i]], ...((exported.subs || [])[i] || [])].filter(Boolean).join(" › ") }));
    return { all: slides, shown: slides };
  }

  window.SlideViewer = {
    live, talk, mode, base, address,
    hash: location.hash, // as the page was opened, before the talk writes its own (Study mode goes back to where one left off when none was given)
    title: () => (live ? fetch("/api/presentations", { cache: "no-store" }).then((r) => r.json()).then((a) => ((a.presentations || []).find((t) => t.name === talk) || {}).title || talk)
      : Promise.resolve(exported.title || talk)),
    strip,
    thumb: (n, key) => (live ? `/thumbnails/${q(talk)}/${n}.png` + (key ? "?k=" + key : "") : (Array.isArray(exported.thumbs) && exported.thumbs[n - 1]) || null),
    // A preference changed in the cockpit (the Teleprompter's place, say): into the preferences file in the
    // tool; in an exported file it holds while the file is open.
    setPrefs: async (changes) => {
      if (live) {
        await window.SlideCore.post("/api/preferences", { set: changes });
        await window.SlideCore.prefsChanged();
      } else window.SlideCore.setLocal(changes);
    },
    // What only the tool has.
    editor: (slide) => (live ? `/editor/?talk=${q(talk)}` + (slide ? `&slide=${q(slide)}` : "") : null),
    library: () => (live ? "/" : null),
    need,
  };

  // The audience's window opened by the editor (&pic=<reveal.js's margin there>): the picture of the slide it opens on,
  // as the library has it, on black where the slide will be, until the slide is drawn. No picture yet: black.
  if (live && params.has("audience") && params.has("pic")) {
    const n = Number((/^#\/(\d+)/.exec(location.hash) || [])[1]) || 0, m = Math.min(0.4, Math.max(0, Number(params.get("pic")) || 0));
    const box = document.createElement("div"), image = new Image();
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;inset:0;z-index:1000;background:#000";
    image.alt = "";
    image.style.cssText = `position:absolute;left:${m * 50}%;top:${m * 50}%;width:${(1 - m) * 100}%;height:${(1 - m) * 100}%;object-fit:contain`;
    image.onerror = () => image.remove();
    image.src = `/thumbnails/${q(talk)}/${n + 1}.png`;
    box.append(image);
    document.body.append(box);
    const drawn = new MutationObserver(() => { if (/\bdeck-(ready|failed)\b/.test(root.className)) { drawn.disconnect(); box.remove(); } });
    drawn.observe(root, { attributes: true, attributeFilter: ["class"] });
  }

  // ---------------------------------------------------------------- start the mode
  if (mode === "present") {
    // The cockpit draws no talk itself (its previews and the audience's window do).
    window.SLIDE_HOST = { app: "present", draw: false };
    // The page colours first: they carry the preferences (keys), which core.js reads when it starts.
    need("present", CHROME).then(core).then(() => need("present", ["/core/fuzzy.js", "/viewer/shell.css", "/viewer/present.css", "/viewer/shell.js", ...PEN, "/viewer/present.js", "/viewer/preflight.js"]))
      .then(() => window.SlidePresent.start(), (error) => { document.body.textContent = "The presenter view could not start: " + error.message; });
  } else if (mode === "study") {
    // The same shell as the cockpit (shell.js: the bar, the contents), and core.js for the keys.
    const loading = need("study", CHROME).then(core).then(() => need("study", ["/viewer/shell.css", "/viewer/study.css", "/viewer/shell.js", "/viewer/study.js"]));
    // The tab's icon: Read's open page (the page's own link is the presenting one), unless Read is opened over the cockpit.
    if (!params.has("inside")) loading.then(() => window.SlideCore.icons.set("read"), () => {});
    window.SLIDE_HOST = { app: "study", talk, reading: "student", api: live ? `/api/deck/${q(talk)}?read=1` : null,
      start: async (view) => { await loading; window.SlideReading.start(view); } };
  } else if (mode === "single") {
    // (&warm: loaded out of sight by the editor before Present is pressed; theme/deck.js plays nothing until told to go.)
    window.SLIDE_HOST = { app: "single", talk, single: true, warm: params.has("warm") && window.parent !== window };
  } else if (mode === "measure") {
    // The talk with every slide's things keyed (GET /api/measure), measured once drawn (window.SlideMeasure).
    window.SLIDE_HOST = { app: "measure", talk, api: `/api/measure?deck=${q(talk)}`,
      start: (view) => need("measure", ["/viewer/measure.js"]).then(() => window.SlideMeasure.run(view)) };
  } else if (!live && (params.has("page") || params.has("pairs") || (!inner && exported.start === "page"))) {
    need("study", []); // an exported file printed: the reading page and the paired PDF are Study mode's pages
  }
})();
