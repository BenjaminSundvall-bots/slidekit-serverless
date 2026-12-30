// core.js: what the pages (library, editor, and the viewer's cockpit) have in common. Each
// page has its own folder with its own script and styles and loads nothing of another page;
// they share this file and theme/ (how a talk is drawn). They reach each other only through
// addresses (urls), the files the server reads and writes (get, post), and, between a speaker
// view and the window that shows the talk, the presenter channel (channel).
(() => {
  // ---------------------------------------------------------------- the server's file API
  async function answerOf(response) {
    let answer = null;
    try { answer = await response.json(); } catch (error) { answer = {}; }
    if (!response.ok || answer.error) {
      // The answer's own fields go with the error (a save's `shared`, `changed`, `theirs`), never over the Error's own (message, name).
      const error = new Error(answer.error || response.statusText || "the server did not answer");
      for (const [key, value] of Object.entries(answer)) if (!(key in error)) error[key] = value;
      throw error;
    }
    return answer;
  }
  // Something is being done and takes a while: a thin bar that moves, so it never looks frozen (Benjamin,
  // 2026-12-30). `text` like "Getting files from GitHub: 12 of 240" fills it to that share; any other text (or none)
  // lets a band run along it. → the element, with .tell(text).
  function workBar() {
    const fill = document.createElement("span");
    const el = document.createElement("span");
    el.className = "work-bar running";
    el.setAttribute("role", "progressbar");
    el.setAttribute("aria-label", "Working");
    el.append(fill);
    el.tell = (text) => {
      const m = /(\d+) of (\d+)/.exec(String(text || ""));
      const share = m && Number(m[2]) > 0 ? Math.min(1, Number(m[1]) / Number(m[2])) : null;
      el.classList.toggle("running", share === null);
      fill.style.width = share === null ? "" : Math.round(share * 100) + "%";
      if (share === null) el.removeAttribute("aria-valuenow"); else el.setAttribute("aria-valuenow", String(Math.round(share * 100)));
    };
    return el;
  }
  // The product's name as people read it (Benjamin, 2026-12-29: slidekit, lower case; it may be renamed again). Every
  // page says the name from here. To rename: change this, S.PRODUCT in app/server/server.js, and the few files a
  // script cannot fill in: index.html and 404.html (the title and "Starting …"), app/library/index.html (the
  // wordmark and its link's name), README.md, docs/manual/, the skill's prose in plugin/. What is NOT the product's
  // name and stays "slide-deck" on purpose, because it is stored or wired: keys in the browser's storage, the names
  // of its file stores and caches, message names ("slide-deck:warm"), ~/.config/slide-deck, SLIDE_DECK_* variables,
  // the command and package names, the file format's name ("the slide-deck format", format/SPEC.md), the marker line
  // in a library's .gitignore, the skill's and the repository's names.
  const product = "slidekit";
  // A request that got no answer: the browser's own words for it ("Failed to fetch", "NetworkError when…") said plainly; still
  // the TypeError fetch gives, which tells it from an answer that is an error.
  const asked = (path, options) => fetch(path, options).catch((error) => { throw error instanceof TypeError ? new TypeError(`${product} does not answer. Is it still running?`) : error; });
  const get = async (path) => answerOf(await asked(path, { cache: "no-store" }));
  // `keepalive`: the request outlives the page (sent as it closes).
  // (In the browser version the server is this browser's own worker, which lives on after the page; and a browser may
  // send a keepalive request past the worker, straight to the host, which has no answer for it. So not there.)
  const post = async (path, body, { keepalive } = {}) => answerOf(await asked(path, { method: "POST", keepalive: keepalive && typeof window.SLIDE_BASE !== "string", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));

  // ---------------------------------------------------------------- addresses
  const q = encodeURIComponent;
  const urls = {
    library: (tab) => (window.SLIDE_BASE || "/") + (tab ? "#" + tab : ""),
    // The editor on a talk (at a slide of it), or on one slide of the library by itself. `at`: the
    // place's number in the editor's list (from 1), for a slide the talk shows more than once.
    editor: (talk, slide, at) => "/editor/?" + (talk ? "talk=" + q(talk) + (slide ? "&slide=" + q(slide) + (at ? "&at=" + q(at) : "") : "") : "slide=" + q(slide || "")),
    // The talk as an audience sees it; `n` is the slide's place among the slides shown, from 0.
    show: (talk, n) => `/presentations/${q(talk)}/` + (n ? "#/" + n : ""),
    audience: (talk, n) => `/presentations/${q(talk)}/?audience#/${n || 0}`,
    // The viewer's modes (viewer/viewer.js): the cockpit, Study mode, the talk on this screen only.
    presenter: (talk, n, embedded, more) => `/presentations/${q(talk)}/?present${embedded ? "&embedded" : ""}${more || ""}` + (n ? "#/" + n : ""),
    handout: (talk, slide) => `/presentations/${q(talk)}/?read` + (slide ? "&slide=" + q(slide) : ""),
    single: (talk, n) => `/presentations/${q(talk)}/?single#/${n || 0}`,
    thumb: (talk, n, key) => `/thumbnails/${q(talk)}/${n}.png` + (key ? "?k=" + key : ""),
    // A slide's own picture, thumbnail.png in its folder, whatever talks show it (also none).
    // With its version (deck.own_picture) the browser keeps it, and a search shows it from memory.
    slideThumb: (slide, v) => `/api/slide-thumb?slide=${q(slide)}` + (v ? "&v=" + v : ""),
  };

  // ---------------------------------------------------------------- pictures of slides
  // The server draws the pictures of slides (thumbnails/, each slide's own thumbnail.png) where it
  // can. Where it cannot (no Playwright or Chromium: issue #1, the library page asked for every
  // picture about once a second, for good) /api/pictures says false and the pages ask for none: that
  // answer is asked for once and kept; only "still finding out" (null) is asked again, at most every
  // 2 s. A picture being drawn answers empty (202): it is asked for again every 0.25 s for the first
  // 3 s (a picture takes about a tenth of a second once the drawer runs; a doubling wait showed one
  // drawn at 3.3 s only at 6 s), then after 1, 2, 4 … s, at most 30 s apart and 24 times in all, and
  // then given up (giveUp shows the slide live or by title).
  // Where the tool runs without a server (app/server/, in the browser) nothing can draw in the background: the
  // answer says by: "page", and a picture that is missing is drawn by this page itself, when it has nothing else to
  // do (core/slide-pictures.js, fetched when the first one is missing), kept by the backend and then asked for again.
  let canDraw = null, asking = null, askedAt = 0, byPage = false, drawer = null;
  function picturesPossible() {
    if (canDraw !== null) return Promise.resolve(canDraw);
    if (!asking || Date.now() - askedAt > 2000) {
      askedAt = Date.now();
      asking = fetch("/api/pictures", { cache: "no-store" }).then((r) => r.json())
        .then((a) => { if (typeof a.pictures === "boolean") canDraw = a.pictures; byPage = a.by === "page"; return a.pictures; }, () => null);
    }
    return asking;
  }
  const pageDrawer = () => drawer || (drawer = new Promise((done) => {
    const script = document.createElement("script");
    script.src = "/core/slide-pictures.js";
    script.onload = () => done(window.SlidePictures || null);
    script.onerror = () => done(null);
    document.head.append(script);
  }));
  function loadPicture(image, src, giveUp) {
    let tries = 0;
    // Drawn by this page, once: asked for again when it is kept; one that still does not load is given up.
    const drawHere = async () => {
      const made = tries === 1 && await pageDrawer().then((draws) => !!draws && draws.draw(image, src));
      if (!image.isConnected) return;
      // (an address this page has not shown before: the browser shows a picture it has in memory without asking)
      if (made) image.src = src + (src.includes("?") ? "&" : "?") + "try=" + Date.now().toString(36);
      else if (giveUp) giveUp();
    };
    image.addEventListener("error", async () => {
      tries += 1;
      if (!image.isConnected) return;
      if (tries > 24 || (await picturesPossible()) === false) { if (giveUp) giveUp(); return; }
      if (byPage) { drawHere(); return; }
      const wait = tries <= 12 ? 250 : Math.min(1000 * 2 ** (tries - 13), 30000);
      setTimeout(() => { if (image.isConnected) image.src = src + (src.includes("?") ? "&" : "?") + "try=" + tries; }, wait);
    });
    // Low: a page's own requests go before its pictures (Firefox otherwise queued a search behind a list's
    // first pictures on its six connections, 250-300 ms at the busiest moment; Chromium already ranks them so).
    image.fetchPriority = "low";
    // (One this page is already waiting to draw is known to be missing: not asked for, waited for with the others.)
    if (byPage && window.SlidePictures && window.SlidePictures.waits(src)) { tries = 1; drawHere(); return image; }
    image.src = src;
    return image;
  }
  // How many open comments each of these slides has, for the tiles' marks: { slide: n }, asked once per slide and page.
  const commentsKnown = new Map();
  async function openComments(slides) {
    const fresh = [...new Set(slides)].filter((s) => s && !commentsKnown.has(s)).slice(0, 300);
    for (let i = 0; i < fresh.length; i += 100) {
      const part = fresh.slice(i, i + 100);
      const got = await fetch("/api/comments?slides=" + part.map(q).join(","), { cache: "no-store" }).then((r) => (r.ok ? r.json() : {}), () => ({}));
      for (const s of part) commentsKnown.set(s, (got.open || {})[s] || 0);
    }
    return Object.fromEntries(slides.filter((s) => commentsKnown.get(s)).map((s) => [s, commentsKnown.get(s)]));
  }
  openComments.told = (slide, n) => commentsKnown.set(slide, n); // (the editor, when a slide's comments change)
  // known(): true, false, or null while not known; told(v, by): what /api/presentations already said.
  const pictures = { possible: picturesPossible, known: () => canDraw, told: (v, by) => { if (typeof v === "boolean") canDraw = v; byPage = by === "page"; }, load: loadPicture };

  // ---------------------------------------------------------------- the presenter channel
  // A speaker view and the window that shows the talk to the audience find each other by the
  // talk's name, whichever of them was opened first and by whom. Messages are plain objects
  // with a `kind`; nobody hears their own.
  function channel(talk) {
    const pipe = new BroadcastChannel("slide-deck-present:" + talk);
    return {
      say: (kind, more) => { try { pipe.postMessage({ kind, ...(more || {}) }); } catch (error) { /* closed */ } },
      hear: (heard) => { pipe.onmessage = (event) => { if (event.data && event.data.kind) heard(event.data); }; },
      close: () => pipe.close(),
    };
  }

  // The presenter clock's time: 0:11, 12:05, 1:02:05.
  const clockTime = (s) => (s >= 3600 ? Math.floor(s / 3600) + ":" + String(Math.floor(s / 60) % 60).padStart(2, "0") : Math.floor(s / 60)) + ":" + String(Math.floor(s) % 60).padStart(2, "0");
  // What is said where presenting was started from once it has ended (the editor's toast, Read's line), for 8 seconds:
  // how long it ran, Resume at the slide it stopped on, and ×. Esc closes it too, where the page has nothing
  // else for that Esc: its keys call shutPresented(), which says whether there was a message to close.
  function presented(n, seconds, resume) {
    const shut = button("×", "Close", () => shutPresented(), "presented-close");
    shut.setAttribute("aria-label", "Close");
    return [`Presentation ended, ${clockTime(seconds)}`, button(`Resume from slide ${n}`, "Present again from that slide", resume), shut];
  }
  function shutPresented() {
    const shut = document.querySelector(".presented-close"), message = shut && shut.parentElement;
    if (!message || message.hidden) return false;
    message.hidden = true;
    return true;
  }

  // ---------------------------------------------------------------- an outline as a tree
  // An outline is a list of items: {slide: "<topic>/<name>.html", …} or {chapter: "Title",
  // items: […]}. An item is found by its path: the places, level by level, of the lists it is
  // in. [] is the outline itself, [2] the items of its third item, [2, 0] those of that chapter's first.
  const isChapter = (item) => "chapter" in item;
  function* walk(items, path = []) {
    for (let k = 0; k < items.length; k += 1) {
      yield { item: items[k], list: items, k, path };
      if (isChapter(items[k])) yield* walk(items[k].items, [...path, k]);
    }
  }
  const outline = {
    isChapter,
    walk,
    clone: (value) => JSON.parse(JSON.stringify(value)),
    slidesOf: (items) => [...walk(items)].filter((e) => !isChapter(e.item) && e.item.slide).map((e) => e.item.slide),
    find: (items, slide) => [...walk(items)].find((e) => e.item.slide === slide),
    listAt: (items, path) => path.reduce((list, k) => list[k].items, items),
    chapterAt: (items, path) => path.slice(0, -1).reduce((list, k) => list[k].items, items)[path[path.length - 1]],
    // Every chapter with its path and the titles above it, for menus.
    chapters: (items) => [...walk(items)].filter((e) => isChapter(e.item)).map((e) => ({ path: [...e.path, e.k], title: e.item.chapter, depth: e.path.length })),
  };

  // ---------------------------------------------------------------- small things every page needs
  // Builds an element; a property with a dash (aria-label) is set as an attribute. Text is never parsed as HTML.
  function h(tag, props, ...children) {
    const made = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) { if (k.includes("-")) made.setAttribute(k, v); else made[k] = v; }
    made.append(...children.filter((c) => c !== null && c !== undefined && c !== false && c !== ""));
    return made;
  }
  // A button of words that runs `run` when clicked; `tip` its hover text (no title without one).
  const button = (text, tip, run, className) => {
    const b = h("button", { type: "button", className: className || "", ...(tip ? { title: tip } : {}) }, text);
    b.addEventListener("click", run);
    return b;
  };
  // A popup put under `anchor` (an element, or a rect: {left, top, bottom}) by `gap`, inside the window by 8 px across;
  // `flip`: above the anchor when it does not fit below, else pushed up into the window.
  function place(box, anchor, { gap = 6, flip = false } = {}) {
    const a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor, { w, h: ht } = sizeOf(box);
    put(box, Math.max(8, Math.min(a.left, innerWidth - w - 8)), !flip ? Math.max(8, Math.min(a.bottom + gap, innerHeight - ht - 8)) : a.bottom + gap + ht > innerHeight ? a.top - ht - gap : a.bottom + gap);
  }
  // A popup's size and place in the window's pixels whatever its zoom (the preference ui.scale on the editor's menus and
  // popups: chrome.css --menu-zoom). A zoomed box's left and top are multiplied by its zoom and its offsetWidth is not.
  const zoomOf = (box) => box.currentCSSZoom || parseFloat(getComputedStyle(box).zoom) || 1;
  const sizeOf = (box) => { const z = zoomOf(box); return { w: box.offsetWidth * z, h: box.offsetHeight * z }; };
  function put(box, left, top) {
    const z = zoomOf(box);
    if (left !== undefined && left !== null) box.style.left = left / z + "px";
    if (top !== undefined && top !== null) box.style.top = top / z + "px";
  }
  // The button that opened a menu or popup shows it while the popup is open (aria-expanded="true"; its look is one rule
  // of chrome.css, --menu-opener-*): set here as it opens, and taken off when the popup leaves the page or is hidden,
  // whichever way it closed (a choice, Esc, a click elsewhere, another menu, its button again). Every menu of every page
  // calls this as it opens one from a button. (The button's own latest popup only: a menu opened again at once from the
  // same button keeps it pressed.)
  function opened(button, popup) {
    if (!button || !popup || typeof Element === "undefined" || !(button instanceof Element)) return;
    if (!button.hasAttribute("aria-haspopup")) button.setAttribute("aria-haspopup", "menu");
    button.setAttribute("aria-expanded", "true");
    button.slidePopup = popup;
    const shut = () => !popup.isConnected || popup.hidden || (popup.localName === "dialog" && !popup.open);
    const watch = new MutationObserver(() => {
      if (!shut()) return;
      watch.disconnect();
      if (button.slidePopup === popup) { button.slidePopup = null; button.setAttribute("aria-expanded", "false"); }
    });
    watch.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "open"] });
  }
  // A name not taken yet: `name` itself when free, else name-2, name-3 … `taken`: a Set, an array or a test;
  // `join`: what goes before the number (" " in labels), or a function of the number for other forms ((n) => `X (copy ${n})`).
  function freeName(name, taken, join = "-") {
    const set = typeof taken === "function" ? null : new Set(taken);
    let out = name;
    for (let n = 2; set ? set.has(out) : taken(out); n++) out = typeof join === "function" ? join(n) : name + join + n;
    return out;
  }
  // A file name from a title ("Ärlig fråga!" → arlig-fraga): small letters, digits and dashes, no dash at either end,
  // at most 37 so that freeName's "-2" … "-999" still fits the 41 the server takes for a theme or layout (looks.py
  // check_name); `fallback` ("presentation", "layout" …) when nothing is left. Free among others: freeName.
  const slug = (text, fallback) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 37).replace(/-+$/, "") || fallback;
  // What a page remembers in this browser: it works without storage too.
  const kept = (store) => ({
    get(key, fallback) { try { const v = store().getItem(key); return v === null ? fallback : JSON.parse(v); } catch (error) { return fallback; } },
    set(key, value) { try { store().setItem(key, JSON.stringify(value)); } catch (error) { /* a private window */ } },
    drop(key) { try { store().removeItem(key); } catch (error) { /* a private window */ } },
  });

  const local = kept(() => localStorage);

  // ---------------------------------------------------------------- preferences
  // The tool's own preferences (app/backend/prefs.py): ~/.config/slide-deck/settings.json over
  // core/settings.defaults.jsonc, so every browser on the machine agrees. They arrive with
  // /core/chrome-user.css, as the custom property --ui-prefs (and --ui-mode), so they are known
  // before any script runs: no page is drawn in the wrong mode or answers a key wrongly first.
  // An open page follows a change: at once in this browser (a BroadcastChannel), and within a
  // few seconds from anywhere else, a hand edit of the file included (it asks for the version).
  const CHANGED = "slide-deck-prefs";
  const heard = [];
  let prefs = {};
  function readPrefs() {
    const style = getComputedStyle(document.documentElement);
    const raw = style.getPropertyValue("--ui-prefs").trim();
    try {
      // A CSS string: quoted, with \" \\ and \a (a line break) escaped.
      prefs = raw ? JSON.parse(raw.slice(1, -1).replace(/\\a ?/g, "\n").replace(/\\(.)/g, "$1")) : {};
    } catch (error) { prefs = {}; }
    const mode = style.getPropertyValue("--ui-mode").trim();
    modeFile = ["dark", "light", "system"].includes(mode) ? mode : "light";
    document.documentElement.dataset.ui = modeHeld || modeFile;
    return style.getPropertyValue("--ui-prefs-version").trim();
  }
  // A mode shown for a moment over the file's (the scheme menu's preview, prefs.js): a reload of the preferences
  // while it is held keeps it, and letting go (null) puts back the file's mode as it is then.
  let modeFile = "light", modeHeld = null;
  function holdMode(mode) {
    modeHeld = mode || null;
    document.documentElement.dataset.ui = modeHeld || modeFile;
  }
  let version = readPrefs();
  // (A choice the page before this one wrote as it closed, payChoices below, may reach the server after this page
  // read the preferences: it is handed over in this tab for a few seconds, so a view chosen and the page left or
  // reloaded at once opens as chosen.)
  try {
    const left = JSON.parse(sessionStorage.getItem("slide-deck-owed") || "null");
    sessionStorage.removeItem("slide-deck-owed");
    if (left && Date.now() - left.at < 5000) Object.assign(prefs, left.set);
  } catch (error) { /* no storage: the version check brings it within a few seconds */ }
  const pref =(key, fallback) => (key in prefs ? prefs[key] : fallback);
  // Loads the preferences' stylesheet again; resolves when the new one is in force.
  // (Two reloads may overlap, a broadcast and the version check: the newest one is put last and,
  // once loaded, is the only one left, so an older copy can never win.)
  let reloads = 0;
  function reloadPrefs() {
    const all = () => [...document.querySelectorAll('link[href^="/core/chrome-user.css"]')];
    const last = all().pop();
    if (!last) return Promise.resolve();
    const mine = ++reloads;
    return new Promise((done) => {
      const fresh = last.cloneNode();
      fresh.href = "/core/chrome-user.css?v=" + Date.now() + "-" + mine;
      fresh.addEventListener("load", () => {
        if (mine === reloads) all().forEach((link) => { if (link !== fresh) link.remove(); });
        else { fresh.remove(); done(); return; } // a newer one is on its way
        version = readPrefs();
        Object.assign(prefs, owed); // (a choice made here and not yet written still stands)
        heard.forEach((f) => { try { f(prefs); } catch (error) { console.error(error); } });
        done();
      });
      fresh.addEventListener("error", () => { fresh.remove(); done(); });
      last.after(fresh);
    });
  }
  let pipe = null;
  try { pipe = new BroadcastChannel(CHANGED); pipe.onmessage = () => reloadPrefs(); } catch (error) { /* an old browser: the version check covers it */ }
  // Said by the Preferences popup after it wrote something.
  const prefsChanged = async () => { await reloadPrefs(); if (pipe) pipe.postMessage("changed"); };
  // A dialog's last choices kept as preferences ({key: value}), for it to open with them next time (the Export dialog,
  // its PowerPoint and Beamer boxes too); a failure keeps them for this page only.
  const keepPrefs = async (changes) => { try { await post("/api/preferences", { set: changes }); await prefsChanged(); } catch (error) { /* kept for this page only */ } };
  // A preference set in a page that has no server (an exported file's speaker view): it holds while the page is open.
  const setLocal = (changes) => { Object.assign(prefs, changes); heard.forEach((f) => { try { f(prefs); } catch (error) { console.error(error); } }); };
  // A choice a page keeps by itself (a panel left open, a view): a preference in settings.json, written only when it
  // differs from what stands, and a row of clicks as one write (0.4 s after the last, or as the page closes). A page
  // with no server (an exported file) keeps it in that browser instead; chosen() reads it in both.
  const served = location.protocol !== "file:" && !window.SLIDE_DECK;
  let owed = {}, owing = 0;
  const said = {}; // (what this page has itself written, by key)
  const payChoices = (closing) => {
    clearTimeout(owing);
    const send = owed;
    owed = {};
    if (!Object.keys(send).length) return;
    // (Always sent so that it outlives the page: one reloaded or left while the write is on its way would lose the choice.)
    const sent = post("/api/preferences", { set: send }, { keepalive: true });
    // (Handed to the next page of this tab until the server has it: see where the preferences are read.)
    try { sessionStorage.setItem("slide-deck-owed", JSON.stringify({ at: Date.now(), set: send })); } catch (error) { /* no storage */ }
    const landed = () => { try { sessionStorage.removeItem("slide-deck-owed"); } catch (error) { /* no storage */ } };
    if (closing) sent.catch(() => {}); else sent.then(() => { landed(); return prefsChanged(); }).catch(() => {});
  };
  const chosen = (key, fallback) => (served ? pref(key, fallback) : local.get("slide-deck-choice:" + key, pref(key, fallback)));
  const choose = (key, value) => {
    if (!served) { if (chosen(key) !== value) local.set("slide-deck-choice:" + key, value); return; }
    // (A choice the person makes by hand is written once even when this page thinks it is so already: the page may
    // have been opened while the write of the page before it was still under way, and that write would then land after
    // this choice and undo it. A page following another's choice has no press behind it and writes nothing.)
    const byHand = !!(navigator.userActivation && navigator.userActivation.isActive);
    if (chosen(key) === value && (said[key] === value || !byHand)) return;
    said[key] = value;
    prefs[key] = owed[key] = value;
    clearTimeout(owing);
    owing = setTimeout(payChoices, 400);
  };
  if (served) addEventListener("pagehide", () => payChoices(true));
  if (location.protocol !== "file:" && !window.SLIDE_DECK) setInterval(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const now = await fetch("/api/preferences/version", { cache: "no-store" }).then((r) => r.json());
      if (now.version && JSON.stringify(now.version) !== version) reloadPrefs();
    } catch (error) { /* the server is gone: nothing to follow */ }
  }, 2500);

  // ---------------------------------------------------------------- keys
  // Every shortcut is a named action ("keys.editor.save") with a list of keys, from the
  // preferences. A key is written "Mod+Shift+Z": Mod is Ctrl (⌘ on a Mac); Shift is implied for a
  // sign that needs it on some layouts. keys.is(event, "editor.save") says whether the event is
  // one of the action's keys; {shift: true} lets Shift be held too (arrows: a larger step), {held: true} any modifier.
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || "");
  function parseKey(combo) {
    const parts = combo === "+" ? ["+"] : combo.endsWith("++") ? [...combo.slice(0, -2).split("+").filter(Boolean), "+"] : combo.split("+");
    const key = parts.pop();
    const mods = new Set(parts);
    return { key: key.length === 1 ? key.toLowerCase() : key, mod: mods.has("Mod") || mods.has("Ctrl") || mods.has("Meta"), alt: mods.has("Alt"), shift: mods.has("Shift") };
  }
  const eventKey = (event) => (event.key === " " ? "Space" : event.key.length === 1 ? event.key.toLowerCase() : event.key);
  function matches(event, combo, options) {
    const want = parseKey(combo);
    let key = eventKey(event);
    // (With Alt a Mac types a sign, Alt+F "ƒ": the key's place says which letter it was.)
    if (event.altKey && key !== want.key && event.code) {
      const at = /^Key([A-Z])$/.exec(event.code) || /^Digit([0-9])$/.exec(event.code);
      if (at) key = at[1].toLowerCase(); else if (event.code === "Slash") key = "/";
    }
    if (key !== want.key) return false;
    // {held: true}: any of Ctrl, Alt and Shift may be held besides (Esc during a drag that Alt or Shift is changing).
    if (options && options.held) return (!want.mod || event.ctrlKey || event.metaKey) && (!want.alt || event.altKey) && (!want.shift || event.shiftKey);
    if ((event.ctrlKey || event.metaKey) !== want.mod || event.altKey !== want.alt) return false;
    const sign = want.key.length === 1 && !/[a-z0-9]/.test(want.key); // "?", "[", ".": Shift may be what types them
    return sign || (options && options.shift) || event.shiftKey === want.shift;
  }
  const bound = (action) => { const list = pref("keys." + action, null); return Array.isArray(list) ? list : []; };
  const keys = {
    is: (event, action, options) => bound(action).some((combo) => matches(event, combo, options)),
    of: bound,
    // The keys of an action as one says them: "Ctrl+S" (or "⌘S"), for hover texts and the help.
    label: (action) => bound(action).map(keys.say).join(" or "),
    say: (combo) => combo.replace(/Mod\+/, isMac ? "⌘" : "Ctrl+").replace(/Arrow(Up|Down|Left|Right)/, (m, way) => ({ Up: "↑", Down: "↓", Left: "←", Right: "→" })[way]).replace(/Escape$/, "Esc"),
    // The event as a combo, for recording a key in the Preferences popup.
    combo: (event) => {
      const key = eventKey(event);
      if (["Control", "Shift", "Alt", "Meta", "OS", "Dead", "Unidentified"].includes(key)) return "";
      const sign = key.length === 1 && !/[a-z0-9]/.test(key);
      return [(event.ctrlKey || event.metaKey) && "Mod", event.altKey && "Alt", event.shiftKey && !sign && "Shift", key.length === 1 ? key.toUpperCase() : key].filter(Boolean).join("+");
    },
    matches,
  };

  // ---------------------------------------------------------------- the cog: Preferences
  // A button in a corner of a page's bar; the popup (core/prefs.js and prefs.css) is loaded only
  // when it is first opened, so a page that is never asked loads nothing more.
  // A stylesheet (a .css address, maybe with a query: ?layer=vendor puts it in deck.css's cascade) or a script added to the page once per address. A stylesheet resolves at once,
  // a script when it has run; one that could not be loaded rejects and may be asked for again. `ordered`: run in
  // the order asked for (async false), not as each arrives.
  const scripts = {};
  function load(src, ordered) {
    if (/\.css(\?|$)/.test(src)) {
      if (!document.querySelector(`link[href="${src}"]`)) document.head.append(h("link", { rel: "stylesheet", href: src }));
      return Promise.resolve();
    }
    return scripts[src] || (scripts[src] = new Promise((done, fail) => document.head.append(h("script", { src, async: !ordered, onload: done,
      onerror: () => { delete scripts[src]; fail(new Error("could not load " + src)); } }))));
  }
  // A part loaded on first use: core/<name>.css and .js, asked for once; resolves to the window's `global`.
  const loaded = {};
  const lazy = (name, global) => (loaded[name] = loaded[name] || (load(`/core/${name}.css`), load(`/core/${name}.js`))).then(() => window[global]);
  const openPrefs = (anchor) => lazy("prefs", "SlidePrefs").then((m) => m.open(anchor));
  const COG = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8.95 4.5 9.11 2.45h1.78l.16 2.05 2.1.87 1.56-1.34 1.26 1.26-1.34 1.56.87 2.1 2.05.16v1.78l-2.05.16-.87 2.1 1.34 1.56-1.26 1.26-1.56-1.34-2.1.87-.16 2.05H9.11l-.16-2.05-2.1-.87-1.56 1.34-1.26-1.26 1.34-1.56-.87-2.1-2.05-.16V9.11l2.05-.16.87-2.1-1.34-1.56 1.26-1.26 1.56 1.34z"/><circle cx="10" cy="10" r="2.3"/></svg>'; // (a plain cog outline, as the icons beside it: toolbar.js svg())
  function prefsButton() {
    const b = h("button", { type: "button", className: "ui-cog", title: "Preferences: colours, fonts, size, keys" });
    b.setAttribute("aria-label", "Preferences");
    b.setAttribute("aria-haspopup", "dialog");
    b.innerHTML = COG;
    b.addEventListener("click", () => openPrefs(b));
    b.hidden = !!window.SLIDE_DECK; // an exported file has no preferences file to write
    return b;
  }

  // Export (core/export.js, loaded on first use): talk is {name, id, title}; toast(text, bad) says what happened.
  const exportModule = () => lazy("export", "SlideExport");
  // Export: always the dialog, filled with the last settings (2026-12-02). Resolves once it is done, with what was exported or null.
  // (how.print: the same dialog as Print, Ctrl+P.)
  const exportDialog = (talk, toast, how) => exportModule().then((m) => new Promise((done) => m.dialog(talk, toast, done, how)));
  // Export as another program's format, "pptx" or "beamer", as the Export dialog chose it (core/convert.js, loaded on
  // first use; chosen {notes, presenter}): resolves to what was written, or null. `done`: run once a file is written.
  const convert = (talk, format, toast, done, chosen) => load("/core/convert.js").then(() => window.SlideConvert.export(talk, format, toast, done, chosen));
  // The other way: a .pptx or .tex File as a new presentation, what was simplified said, Open it offered.
  const importFile = (file, toast, done) => load("/core/convert.js").then(() => window.SlideConvert.import(file, toast, done));
  // The library page's Import presentation: what comes in said, a file chosen, then importFile.
  const importChosen = (toast, done) => load("/core/convert.js").then(() => window.SlideConvert.choose(toast, done));
  // The Fonts window (core/fonts.js, loaded on first use), from the editor's More fonts… and the library page's Fonts…:
  // how {toast, changed}; resolves when it is closed. fontsOffer: an import's fonts that Google Fonts has, asked about.
  const fontsWindow = (how) => lazy("fonts", "SlideFonts").then((m) => m.open(how || {}));
  const fontsOffer = (fonts, toast) => lazy("fonts", "SlideFonts").then((m) => m.offer(fonts, toast));

  // A question in the page, never the browser's prompt() or confirm() (library audit item 7): a
  // title, a few plain words, optional fields, the action's own button and Cancel. Enter does the
  // action, Esc cancels. One order everywhere (cohesion audit 16): Cancel on the left, the action at the
  // right, filled (red when it destroys something, and then Cancel is focused: the safe default). Resolves to the fields' values (or true without fields), or null when
  // cancelled. `check(values)` may return words that say what is wrong; the dialog then stays open.
  // Shared by the library page and the editor (its Theme and Layout modes, a lone slide's side bar).
  // With `choices` ([{ key, label, danger, safe, primary, tip }], danger last; `tip` the button's hover text) it asks between several: Cancel on the
  // left, the choices after it in order (a danger one red, at the right). Enter takes the `safe` one, the one
  // focused at first (none: Cancel is); resolves to the key chosen, or null.
  // `aside` ({ label, run }) is one more way out, a plain button on the left (Insert → Video's "Choose a file…"):
  // it closes the question (null) and runs, still within the click, so it may open the file picker.
  // `notice`: something to read, not a question: its one button (`action`, "OK") and no Cancel; Esc closes it too.
  // `cancel`: Cancel's own words where another fits better ("Not now").
  // `firm`: Enter never presses a danger choice, only a click or Space does (the delete warning, core/delete.js).
  // `className`: one more class on the dialog, for a question's own styles.
  function ask({ title, text, fields = [], action, danger = false, check, choices, wide = false, aside, notice = false, cancel: cancelLabel = "Cancel", firm = false, className = "" }) {
    return new Promise((resolve) => {
      const dialog = h("dialog", { className: "core-ask other-ask library-ask" + (wide ? " core-ask-wide" : "") + (className ? " " + className : "") });
      const form = h("form", { method: "dialog" });
      const inputs = fields.map((f) => {
        // (`placeholder`: grey words shown while the field is empty, what it stands for then: a slide's name.)
        const input = h("input", { type: "text", name: f.name, value: f.value || "", autocomplete: "off", spellcheck: false, ...(f.placeholder ? { placeholder: f.placeholder } : {}) });
        let list = null;
        if (f.list) {
          const id = `ask-list-${f.name}`;
          input.setAttribute("list", id);
          list = h("datalist", { id }, ...f.list.map((v) => h("option", { value: v })));
        }
        return { f, input, list };
      });
      const said = h("p", { className: "core-ask-error new-talk-error", hidden: true });
      let answer = null;
      const close = () => { dialog.close(); dialog.remove(); resolve(answer); };
      const cancel = h("button", { type: "button", className: "button" }, cancelLabel);
      cancel.addEventListener("click", close);
      const ok = choices ? null : h("button", { type: "submit", className: "button " + (danger ? "danger" : "primary") }, action);
      const safe = choices ? choices.find((c) => c.safe) || null : null;
      const picks = (choices || []).map((c) => {
        const b = h("button", { type: "button", className: "button" + (c.danger ? " danger" : c.safe || c.primary ? " primary" : ""), ...(c.tip ? { title: c.tip } : {}) }, c.label);
        b.dataset.choice = c.key;
        b.addEventListener("click", () => { answer = c.key; close(); });
        return b;
      });
      const other = aside ? h("button", { type: "button", className: "button core-ask-aside" }, aside.label) : null;
      if (other) other.addEventListener("click", () => { close(); aside.run(); });
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(); });
      // (Esc closes the question only: the page under it never hears it, CLAUDE.md's one layer at a time.)
      dialog.addEventListener("keydown", (event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); return; }
        if (firm && event.key === "Enter" && event.target.closest && event.target.closest(".button.danger")) event.preventDefault();
        event.stopPropagation();
      });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (choices) return; // (a choice is a button of its own; Enter presses the one focused)
        const values = Object.fromEntries(inputs.map(({ f, input }) => [f.name, input.value.trim()]));
        const wrong = check && check(values);
        if (wrong) { said.textContent = wrong; said.hidden = false; return; }
        answer = fields.length ? values : true;
        close();
      });
      form.append(h("h2", {}, title), ...[].concat(text || []).filter((t) => t !== "" && t != null).map((t) => (typeof t === "string" ? h("p", {}, t) : t)),
        ...inputs.map(({ f, input, list }) => h("label", { className: "core-ask-field new-talk-field" }, h("span", {}, f.label), input, list,
          f.hint ? h("span", { className: "hint" }, f.hint) : null)),
        said, choices ? h("div", { className: "other-ask-buttons core-ask-choices" }, cancel, ...picks) : h("div", { className: "other-ask-buttons core-ask-choices" }, other, notice ? null : cancel, ok)); // (the first at the left: Cancel, or an aside before it)
      dialog.append(form);
      document.body.append(dialog);
      dialog.showModal();
      if (inputs.length) { inputs[0].input.focus(); inputs[0].input.select(); } else if (choices) (safe ? picks[choices.indexOf(safe)] : cancel).focus(); else (danger ? cancel : ok).focus();
    });
  }

  // The one warning before anything is deleted for good (core/delete.js, loaded on first use): what goes with its
  // picture, every other thing that loses it, "Delete everywhere" never on Enter. Resolves true to delete.
  const deleteWarning = (how) => lazy("delete", "SlideDelete").then((m) => m.warn(how));

  // When the browser will not let the page copy (no permission, http): the text shown selected in a
  // question of the page's own, for Ctrl+C (cohesion audit 3; never the browser's prompt()).
  const copyByHand = (title, value) => ask({ title, text: "The browser did not let the page copy it: press Ctrl+C, then Done.",
    fields: [{ name: "value", label: "", value }], action: "Done" });

  // A paste event made by the page (Edit → Paste, Paste as plain text) carrying what it read from the clipboard.
  // Firefox empties the clipboardData of an event a script makes, so the data is then given as the event's own.
  function pasteEvent(data) {
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    if (!event.clipboardData || !event.clipboardData.types.length) Object.defineProperty(event, "clipboardData", { value: data });
    return event;
  }

  // The History panel (core/history.js, loaded on the first click): the library's versions,
  // its upstream and syncing. A clock icon in the library page's and the editor's top bars.
  // The clock opens a dropdown of recent versions (as Google Slides' version history menu), with the
  // whole panel behind its Show all versions; openHistory() opens the whole panel at once (File menu).
  const historyModule = () => lazy("history", "SlideHistory");
  // (the browser version) "Back up to GitHub" (core/backup.js, loaded on first use): the dialog that gives a library
  // kept on this device a copy in a GitHub repository. `options`: { name, path (the open library's), done(backed) }.
  const backupModule = () => lazy("backup", "SlideBackup");
  const backUp = (options) => backupModule().then((m) => m.open(options));
  // How long ago, in plain words (`seconds` since 1970): just now, 5 min ago, the time today, the day and time before.
  const ago = (seconds) => {
    if (!seconds) return "never";
    const past = Date.now() / 1000 - seconds;
    if (past < 60) return "just now";
    if (past < 3600) return `${Math.round(past / 60)} min ago`;
    const d = new Date(seconds * 1000), time = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    return past < 86400 ? time : d.toLocaleDateString([], { day: "numeric", month: "short" }) + " " + time;
  };
  const openHistory = () => historyModule().then((m) => m.open());
  const CLOCK = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3.6 10a6.4 6.4 0 1 0 1.9-4.5"/><path d="M3.2 3.6v2.6h2.6"/><path d="M10 6.6V10l2.3 1.5"/></svg>';
  function historyButton() {
    const b = h("button", { type: "button", className: "ui-history", title: "Version history" });
    b.setAttribute("aria-label", "Version history");
    b.setAttribute("aria-haspopup", "dialog");
    b.setAttribute("aria-expanded", "false");
    b.innerHTML = CLOCK;
    b.addEventListener("click", () => historyModule().then((m) => m.menu(b)));
    b.hidden = !!window.SLIDE_DECK;
    return b;
  }

  // ---------------------------------------------------------------- the coach marks
  // The help on every page (core/coach.js, loaded on first use; inline in an exported file): a page
  // says what its areas and keys are with coach.guide(mode, guide), and its help key calls
  // coach.open(mode). coach.point(element, "a short line") outlines one area alone (0.18 The Journey's hints).
  const guides = {};
  const coachModule = () => (window.SlideCoach ? Promise.resolve(window.SlideCoach) : lazy("coach", "SlideCoach"));
  const coach = {
    guide: (mode, guide) => { guides[mode] = guide; },
    has: (mode) => !!guides[mode],
    // options: {keys: true} opens on the list of keys, {query: "pen"} searched already.
    open: (mode, options) => (guides[mode] ? coachModule().then((m) => m.open(guides[mode], options)) : Promise.resolve()),
    toggle: (mode, options) => (window.SlideCoach && window.SlideCoach.isOpen() ? (window.SlideCoach.close(), Promise.resolve()) : coach.open(mode, options)),
    point: (target, say, options) => coachModule().then((m) => m.point(target, say, options)),
    close: () => { if (window.SlideCoach) window.SlideCoach.close(); },
    isOpen: () => !!(window.SlideCoach && window.SlideCoach.isOpen()),
    // An area made of several elements (a row of buttons): the box round those that are shown.
    span: (...selectors) => () => {
      const boxes = selectors.map((s) => document.querySelector(s)).filter((e) => e && e.getClientRects().length).map((e) => e.getBoundingClientRect());
      if (!boxes.length) return null;
      const left = Math.min(...boxes.map((b) => b.left)), top = Math.min(...boxes.map((b) => b.top));
      const right = Math.max(...boxes.map((b) => b.right)), bottom = Math.max(...boxes.map((b) => b.bottom));
      return { getBoundingClientRect: () => ({ left, top, right, bottom, width: right - left, height: bottom - top }) };
    },
  };

  // ---------------------------------------------------------------- a theme as a swatch card
  // A small picture of a theme in its own colours and fonts, drawn with CSS from what
  // /api/looks says of it (palette, fonts, scheme): its background, a title in the heading
  // colour and font, a line of body text, and an accent bar. The pickers (the editor's Theme
  // menu, the library page's Themes tab) put its name beside it. Styles: core/chrome.css.
  function themeSwatch(item) {
    const p = item.palette || {}, f = item.fonts || {};
    const card = h("span", { className: "theme-swatch " + (item.scheme === "dark" ? "dark" : "light") },
      h("b", {}, "Title"), h("span", {}, "Body text"), h("i", {}));
    card.setAttribute("aria-hidden", "true");
    const ok = (v) => /^#[0-9a-fA-F]{6}$/.test(v || "");
    for (const [role, v] of [["bg", p.background], ["text", p.text], ["heading", p.heading], ["accent", p.accent], ["panel", p.panel]]) {
      if (ok(v)) card.style.setProperty("--sw-" + role, v);
    }
    if (f.heading) card.style.setProperty("--sw-heading-font", f.heading);
    if (f.body) card.style.setProperty("--sw-body-font", f.body);
    return card;
  }

  // A slide's name, as deck.py's slide_title has it (format SPEC §3, A slide's name): its own, data-name on its
  // <section>; else what stands for it (standIn, SlideCore.slideStandIn, deck.py's default_title). Never its id.
  const plainText = (html) => html.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&quot;/g, "\"").replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
  function slideName(text) {
    const top = (/<section\b([^>]*)>/i.exec(String(text || "")) || [])[1] || "";
    const m = /\sdata-name\s*=\s*(["'])([^"']*)\1/i.exec(top);
    return m ? plainText(m[2]) : "";
  }
  function slideTitle(text) {
    return slideName(text) || standIn(text);
  }
  // Without a name: the first heading; else the first text in the layout's areas, from the first area on, shortened;
  // else the first text placed by hand; else, where it shows its presentation's words (data-meta: a title slide), the
  // title of the presentation open here; else "Untitled".
  const standIn = (text) => standInOf(text)[0];
  // The same with where it comes from: "heading", "text", or "" for a slide with no words.
  function standInOf(text) {
    const source = String(text || "").replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<(\w+)\b[^>]*\bdata-placeholder\b[^>]*>[\s\S]*?<\/\1>/gi, " "); // "Click to add title" is no title
    const plain = plainText;
    const m = /<h([1-4])[^>]*>([\s\S]*?)<\/h\1>/i.exec(source);
    if (m && plain(m[2])) return [plain(m[2]), "heading"];
    const body = source.replace(/<aside\b[\s\S]*?<\/aside>|<(script|style|pre)\b[\s\S]*?<\/\1>/gi, " ");
    // (What is placed by hand may stand before the areas in the file. In the editor's own tree a thing says its area itself.)
    const area = body.search(/<div\b[^>]*\sdata-(?:in-)?area\s*=/i);
    for (const part of [area < 0 ? "" : body.slice(area), body]) {
      const first = [...part.matchAll(/<(p|li|blockquote|figcaption|td)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((t) => plain(t[2])).find(Boolean);
      if (first) return [first.length <= 60 ? first : first.slice(0, 57).replace(/\s+\S*$/, "") + "…", "text"];
    }
    const talk = (window.SlideDeck && window.SlideDeck.deck) || {};
    return [(/<\w[^>]*\sdata-meta\s*=/i.test(source) && String((talk.meta || {}).title || talk.title || "").trim()) || "Untitled", ""];
  }
  // ---------------------------------------------------------------- the mark and the tabs' icons
  // The mark (docs/DESIGN-LANGUAGE.md, Logo): a slide that winks and smiles, in a 48-unit box. Three
  // forms: "plain" (the yellow slide, the ink face), "yellow" (the face alone, moved right to end where
  // the slide's edge would, for a yellow ground, which is then the slide) and "one" (one colour: an ink
  // slide, a white face). Each page's tab has the plain mark with a small sign in its corner: none on
  // the library page, a pencil in the editor, a play triangle when presenting (the Presenter view, the
  // audience's window, a talk shown), an open page in Read. Inline here so an exported file has them
  // too; served also as files (core/icons/, with PNGs in the favicon sizes: scripts/icons.py writes them).
  const INK = "#1d1c1a";
  const face = (ink) => `<circle cx="16" cy="20" r="3.5" fill="${ink}"/>`
    + `<path d="M28.95 20H35.05M16 30Q24 36 32 30" fill="none" stroke="${ink}" stroke-width="3.5" stroke-linecap="round"/>`;
  const slide = (fill) => `<rect x="3" y="7" width="42" height="34" rx="6" fill="${fill}"/>`;
  // The yellow slide takes the accent's faint gradient, from its top-left corner to its bottom-right: the yellow
  // 14% toward white to 5% toward black (docs/DESIGN-LANGUAGE.md, The accent has a faint gradient). Each mark on a
  // page has its own gradient's id, so taking one away never leaves another without its fill.
  let fills = 0;
  const yellowSlide = (id) => `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd04b"/><stop offset="1" stop-color="#f2be2c"/></linearGradient></defs>`
    + slide(`url(#${id})`);
  const FORMS = { plain: yellowSlide("mark-slide") + face(INK), yellow: `<g transform="translate(8.2 0)">${face(INK)}</g>`, one: slide(INK) + face("#fff") };
  // The signs, drawn on a disc centred at (39, 39), clear of the smile.
  const SIGNS = {
    editor: `<path d="M34.8 43.8l1.3-4.3 5.7-5.7 3 3-5.7 5.7z" fill="#fff"/>`,
    present: `<path d="M36.1 34.6l8 4.4-8 4.4z" fill="#fff"/>`,
    read: `<path d="M33.4 35.9c2.2-.9 4-.7 5.6.7 1.6-1.4 3.4-1.6 5.6-.7v7.4c-2.2-.9-4-.7-5.6.7-1.6-1.4-3.4-1.6-5.6-.7z" fill="#fff"/><path d="M39 36.6v7.4" stroke="${INK}" stroke-width="1.1"/>`,
  };
  function markSvg(mode) {
    const sign = SIGNS[mode];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">` + (FORMS[mode] || FORMS.plain)
      + (sign ? `<circle cx="39" cy="39" r="8.3" fill="${INK}" stroke="#fff" stroke-width="1.3"/>${sign}` : "")
      + `</svg>`;
  }
  function setIcon(mode) {
    const name = SIGNS[mode] ? mode : "library";
    for (const old of document.querySelectorAll("link[rel~='icon']")) old.remove();
    const svg = document.createElement("link");
    svg.rel = "icon";
    svg.type = "image/svg+xml";
    svg.href = "data:image/svg+xml," + encodeURIComponent(markSvg(name));
    document.head.append(svg);
    if (location.protocol.startsWith("http")) {
      const png = document.createElement("link");
      png.rel = "alternate icon";
      png.type = "image/png";
      png.sizes = "32x32";
      png.href = `/core/icons/${name}.png`;
      document.head.append(png);
    }
  }
  // The mark as a live element (docs/DESIGN-LANGUAGE.md, Logo): drawn at any point p between the slide
  // (0: its bullet, title line and text line) and the face (1), the same seven numbers the logo's GIF moves
  // (out/looks-2026-12-23/gif.py). live(size): the face; with hover(host, svg) it rests as the slide and turns into the
  // face under the pointer or with the keyboard's focus (about 250 ms), back when they leave (the tool winks at you).
  // animated(size): the welcome's, once, the slide turning into the face with a small overshoot. Under
  // reduced motion neither moves: the face.
  const still = () => !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  function liveMark(size) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 48 48");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = yellowSlide(`mark-slide-${++fills}`) + `<circle fill="${INK}"/><path fill="none" stroke="${INK}" stroke-linecap="round"/><path fill="none" stroke="${INK}" stroke-linecap="round"/>`;
    const [eye, wink, smile] = [...svg.children].slice(2); // (after the gradient's defs and the slide)
    const at = (a, b, p) => a + (b - a) * p;
    const draw = (p) => {
      const w = at(3.1, 3.5, Math.min(Math.max(p, 0), 1));
      eye.setAttribute("cx", at(13.05, 16, p)); eye.setAttribute("cy", at(19, 20, p)); eye.setAttribute("r", at(2.6, 3.5, p));
      wink.setAttribute("d", `M${at(20, 28.95, p)} ${at(19, 20, p)}H${at(36, 35.05, p)}`);
      smile.setAttribute("d", `M${at(12, 16, p)} ${at(29.5, 30, p)}Q24 ${at(29.5, 36, p)} ${at(36, 32, p)} ${at(29.5, 30, p)}`);
      wink.setAttribute("stroke-width", w); smile.setAttribute("stroke-width", w);
    };
    // Moves from where it is now to `to` over `ms` (ease is t → progress); a new move takes over from the old.
    let now = 1, run = 0;
    svg.markTo = (to, ms, ease = (t) => t * t * (3 - 2 * t), delay = 0) => {
      const from = now, mine = ++run;
      let start = 0;
      const step = (time) => {
        if (mine !== run) return;
        start = start || time + delay;
        const t = Math.min(Math.max((time - start) / ms, 0), 1);
        now = from + (to - from) * ease(t);
        draw(now);
        if (t < 1) requestAnimationFrame(step);
        else now = to;
      };
      requestAnimationFrame(step);
    };
    svg.markAt = (p) => { run++; now = p; draw(p); };
    draw(1);
    return svg;
  }
  function animatedMark(size) {
    const svg = liveMark(size);
    if (still()) return svg;
    svg.markAt(0);
    svg.markTo(1, 600, (t) => { t -= 1; return t * t * (2.9 * t + 1.9) + 1; }, 900); // (the slide shown a moment first)
    return svg;
  }
  function hoverMark(host, svg) {
    // At rest the slide; the face under the pointer or with the keyboard's focus. Under reduced motion it stays the
    // face, still.
    const to = (p) => () => { if (!still()) svg.markTo(p, 250); };
    if (!still()) svg.markAt(0);
    host.addEventListener("pointerenter", to(1));
    host.addEventListener("pointerleave", to(0));
    host.addEventListener("focusin", to(1));
    host.addEventListener("focusout", to(0));
    return svg;
  }
  const icons = { svg: markSvg, set: setIcon, modes: ["library", "editor", "present", "read"], forms: Object.keys(FORMS), animated: animatedMark, live: liveMark, hover: hoverMark };

  // ---------------------------------------------------------------- a server older than the page
  // The pages' files are read from disk at every load, the server's Python only when it starts: after a pull, or with a
  // server left running from before, the page may ask for what the server cannot do yet and fail in odd ways (a paste
  // that does nothing). The library page and the editor ask once on opening and when shown again; a stale server (or
  // one so old it has no /api/server) gets one plain line across the top. Never in the viewer or an exported file.
  let staleShown = false;
  async function checkServer() {
    if (staleShown || !/^https?:$/.test(location.protocol) || !(location.pathname === "/" || location.pathname.startsWith("/editor/"))) return;
    let stale = false;
    try {
      const response = await fetch("/api/server", { cache: "no-store" });
      stale = response.status === 404 || (response.ok && (await response.json()).stale === true);
    } catch (error) { return; } // (no answer at all: the page's own messages say the server is gone)
    if (!stale || staleShown) return;
    staleShown = true;
    const bar = document.createElement("div");
    bar.className = "core-stale edit-ui";
    bar.setAttribute("role", "alert");
    bar.style.cssText = "position:fixed;left:50%;top:8px;transform:translateX(-50%);z-index:3000;display:flex;gap:12px;align-items:center;"
      + "padding:8px 10px 8px 14px;border-radius:8px;font:14px/1.3 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.25);"
      + "background:var(--ui-raised,#fff);color:var(--ui-text,#222);border:1px solid var(--ui-line,#ccc);border-left:4px solid var(--ui-warn,#b13f1b)";
    const words = document.createElement("span");
    words.textContent = "The slide server is older than this page: restart it (stop ./run and start it again).";
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "×";
    close.title = "Hide this message";
    close.setAttribute("aria-label", "Hide this message");
    close.style.cssText = "border:0;background:none;color:inherit;font-size:18px;cursor:pointer;padding:0 4px";
    close.addEventListener("click", () => bar.remove());
    bar.append(words, close);
    document.body.append(bar);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", checkServer); else checkServer();
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") checkServer(); });

  // A presentation's slide size ("size" in its file, format SPEC; app/backend/deck.py SIZES says the same, sizes-check
  // compares them): the choices in plain words, and the proportions of the slides on show (theme/deck.js sets
  // --slide-ratio from the presentation; 16:9 where no talk is drawn).
  const slideSizes = [
    { name: "16:9", width: 1280, height: 720, words: "Widescreen (16:9)", note: "Screens and projectors" },
    { name: "4:3", width: 960, height: 720, words: "Standard (4:3)", note: "Older projectors" },
    { name: "16:10", width: 1152, height: 720, words: "16:10", note: "Laptop screens" },
    { name: "a4", width: 1018, height: 720, words: "A4 paper, landscape", note: "Printed slides" },
  ];
  // More pages by name, each a size of one's own in the file ("1080x1350": no name of the format's): offered beside
  // the four above where a presentation's page is chosen (editor/workspace.js), so that nobody types numbers. A page
  // made to be printed says its size in cm too (96 px an inch).
  const morePages = [
    { name: "1080x1350", words: "Portrait (4:5)", note: "1080 × 1350: a post or a poster" },
    { name: "1080x1920", words: "Phone, upright (9:16)", note: "1080 × 1920: a phone held upright" },
    { name: "794x1123", words: "A4 paper, portrait", note: "21 × 29.7 cm: printed pages" },
  ];
  // A size's shape in a few signs ("16:9", "4:5", "A4"), and the size in full ("1280 × 720 (16:9)", "A4, 29.7 × 21 cm").
  const shapeOf = (w, h) => {
    const gcd = (a, b) => (b ? gcd(b, a % b) : a), g = gcd(w, h);
    const usual = [[16, 9], [16, 10], [4, 3], [3, 2], [5, 4], [1, 1], [21, 9], [32, 9]].flatMap(([a, b]) => [[a, b], [b, a]]).find(([a, b]) => w * b === h * a);
    const [a, b] = usual || [w / g, h / g];
    return usual || (a <= 16 && b <= 16) ? `${a}:${b}` : w >= h ? `${(w / h).toFixed(2)}:1` : `1:${(h / w).toFixed(2)}`;
  };
  const sizeShape = (name) => { const s = slideSize(name || "16:9"); return s.name === "a4" || s.name === "794x1123" ? "A4" : s.own ? shapeOf(s.own[0], s.own[1]) : s.name; };
  const sizeSaid = (name) => {
    const s = slideSize(name || "16:9");
    if (s.name === "a4") return "A4 landscape, 29.7 × 21 cm";
    if (s.name === "794x1123") return "A4 portrait, 21 × 29.7 cm";
    return s.own ? `${s.own[0]} × ${s.own[1]} (${shapeOf(s.own[0], s.own[1])})` : `${s.width} × ${s.height} (${s.name})`;
  };
  const slideRatio = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--slide-ratio")) || 16 / 9;
  // A size of one's own ("1080x1920", px at 96 an inch): each side 96 to 5376 px (1 to 56 inches, PowerPoint's least and
  // most), the longer at most 4 times the shorter; drawn 720 high (deck.py CUSTOM says the same, and why).
  const customSize = { least: 96, most: 5376, ratio: 4 };
  const ownSize = (name) => {
    const m = /^([1-9][0-9]{1,3})x([1-9][0-9]{1,3})$/.exec(name || "");
    if (!m) return null;
    const w = +m[1], h = +m[2], c = customSize;
    return w >= c.least && h >= c.least && w <= c.most && h <= c.most && Math.max(w, h) <= c.ratio * Math.min(w, h) ? [w, h] : null;
  };
  // A presentation's size by its name: { name, width, height (as drawn, 720 high), words, own ([w, h] of one's own, or null) }.
  const slideSize = (name) => {
    const preset = slideSizes.find((s) => s.name === name);
    if (preset) return { ...preset, own: null };
    const own = ownSize(name);
    return own ? { name, width: Math.round(720 * own[0] / own[1]), height: 720, words: `${own[0]} × ${own[1]}`, note: "", own } : { ...slideSizes[0], own: null };
  };
  // What a width and height (px) are written as (deck.py size_for): a preset of the same proportions within 1 %, else
  // one's own "WxH" within the bounds, else null.
  const sizeFor = (w, h) => {
    const near = slideSizes.reduce((a, s) => (Math.abs(s.width / s.height - w / h) < Math.abs(a.width / a.height - w / h) ? s : a));
    if (Math.abs(near.width / near.height / (w / h) - 1) <= 0.01 || (near.name === "a4" && Math.abs(w / h - 1.444) <= 0.01)) return near.name;
    const own = `${Math.round(w)}x${Math.round(h)}`;
    return ownSize(own) ? own : null;
  };

  // A topic's name as people read it. A new presentation's own slides are in a topic whose folder is the presentation's
  // random id ("minty-broth"): such a topic is shown by the presentation's title wherever a topic is shown or chosen
  // (the library page's Slides tab, the editor's Reuse dialog, Make a copy…, Move to topic…, the live-slide finder).
  // `presentations`: as /api/presentations lists them; `folders`: the topics there are, when known. Two that would
  // read the same, or a title that is another topic's folder, say their folder too. → { label(topic), folder(words):
  // the folder a label stands for (what is sent; other words are a folder's name already), titled(topic) }.
  function topicNames(presentations, folders = []) {
    const titled = new Map((presentations || []).filter((t) => t.id && t.id === t.name).map((t) => [t.name, t.title || t.name]));
    const seen = new Map();
    for (const title of [...titled.values(), ...folders.filter((f) => !titled.has(f))]) seen.set(title, (seen.get(title) || 0) + 1);
    for (const [folder, title] of titled) if (seen.get(title) > 1) titled.set(folder, `${title} (${folder})`);
    const back = new Map([...titled].map(([folder, label]) => [label, folder]));
    return { label: (topic) => titled.get(topic) || topic, folder: (words) => back.get(words) || words, titled: (topic) => titled.has(topic) };
  }
  // The same for a page that has not read the presentations (the editor): asked when a topic is about to be shown.
  const topics = async (folders) => topicNames(await get("/api/presentations").then((a) => a.presentations, () => []), folders);

  // The folders of slides and the slide filters (core/folders.js, loaded on first use): the one folder picker, a
  // folder's name as people read it, where a slide is in a few words.
  const folders = () => (window.SlideFolders ? Promise.resolve(window.SlideFolders) : load("/core/folders.js").then(() => window.SlideFolders));

  /** What waits to be sent to the other copy, and when it goes (GET /api/sync/brief's ahead, due, busy, auto): the
   *  library's status line and the editor's cloud say the same. "" when nothing waits. */
  const unsent = (brief) => {
    if (!brief || !(brief.ahead > 0)) return "";
    const n = `${brief.ahead} version${brief.ahead === 1 ? "" : "s"}`;
    if (!brief.auto) return `${n} not sent: sending by itself is off`;
    if (brief.busy || !(brief.due > 0)) return `sending ${n} now…`;
    return `${n} saved here, sent in under a minute`;
  };
  window.SlideCore = { slideTile: window.SlideTile || null, openComments, product, workBar, unsent, get, post, urls, channel, folders, clockTime, presented, shutPresented, pictures, outline, h, button, place, put, opened, sizeOf, zoomOf, load, freeName, slug, topicNames, topics, local, session: kept(() => sessionStorage), themeSwatch, slideTitle, slideName, slideStandIn: standIn, slideStandInOf: standInOf, icons, slideSizes, morePages, shapeOf, sizeShape, sizeSaid, slideRatio, customSize, slideSize, sizeFor,
    pref, prefs: () => prefs, onPrefs: (f) => heard.push(f), prefsChanged, keepPrefs, setLocal, chosen, choose, keys, prefsButton, openPrefs, historyButton, openHistory, historyModule, backUp, backupModule, ago, exportDialog, convert, importFile, importChosen, fontsWindow, fontsOffer, ask, deleteWarning, copyByHand, pasteEvent, coach,
    rereadPrefs: () => { version = readPrefs(); }, // an exported file switched its page colours on (viewer.js)
    holdMode,
    uiMode: () => document.documentElement.dataset.ui };
})();
