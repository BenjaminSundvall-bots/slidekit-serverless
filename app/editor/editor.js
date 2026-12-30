// editor.js: changes to a slide, made on the slide in the editor page and written back to its file.
// Only the editor page loads it (editor/main.js, with the editor's other files); the viewer, an
// exported file or a PDF never holds it.
//
// How it stays honest about the file. The slide's file text is the model. It is parsed into a
// detached tree (the "source"), every change is made to that tree, and the tree is written
// back as text by write() (slidetext.js): one element per line, two spaces of indentation, attributes
// as they were. What reveal.js and deck.js add to the page while showing a slide (classes,
// wrappers, players, rendered maths) lives only in the page and is never read back. deck.js
// numbers the elements of a file as it shows them (deckSrc), which is how a click on the page
// finds its element in the source. After a change that alters structure the slide is simply
// shown again from the new text.
//
// A moved or resized element gets position:absolute with left, top and width in px of the
// slide's own 1280x720 box, measured from the slide's top left corner. reveal.js scales that
// box as a whole to any window, so these px mean the same on every screen, and they are the
// unit the theme's own measures use. Elements nobody moved keep their place in the layout.
(() => {
  const { deck, config } = window.SlideDeck;
  const Reveal = window.Reveal;
  const root = document.documentElement;
  const el = window.SlideCore.h; // (the pages' one element builder)
  // The slide's size in its own px: the presentation's page, or, for a slide made for a page of another shape and
  // shown whole on this one, its own (theme/deck.js fit(): the section is then the slide's own box, fitted on the page,
  // so everything here that measures from the section's corner is in the slide's own px). W follows the slide on show.
  let W = config.width;
  const H = config.height;
  // The layouts there are: the tool's built-in ones and the library's own (/api/looks, fetched by main.js).
  // (chat.js gives a new list when Claude made or changed one: setLooks.)
  let LOOKS = (window.SLIDE_LOOKS && window.SLIDE_LOOKS.layouts) || [];
  let LAYOUTS = LOOKS.length ? LOOKS.map((l) => l.name) : ["title", "plain", "section", "two-col", "statement", "blank"];
  const layoutSource = (name) => (LOOKS.find((l) => l.name === name) || {}).source || "built-in";
  // The name shown for a layout: its label (the layout editor's "Name shown"), else its file name.
  const layoutLabel = (name) => { const look = LOOKS.find((l) => l.name === name); return look ? window.SlideLookForms.shown(look) : name; };
  // A slide file's text and tree both ways, and its layout areas taken out and put back (editor/slidetext.js).
  const { INLINE, VOID, RAW, flat, lineOf, write, parse, sectionIn, HAND, outsideAreas, flatten, withAreas, headingArea, mainArea } = window.SlideSource;
  // Parts of a bigger thing: a click on one selects the list, table or figure it belongs to.
  const PARTS = new Set(["li", "td", "th", "tr", "tbody", "thead", "tfoot", "caption", "colgroup", "col", "figcaption", "dt", "dd", "source", "summary",
    // The insides of a drawn shape (editor/draw.js): the shape, the <svg>, is the thing.
    "rect", "ellipse", "polygon", "path", "line", "polyline", "text", "tspan", "g", "defs", "circle"]);
  // What text edited in place may contain.
  const MARKUP = new Set(["a", "b", "br", "code", "em", "i", "kbd", "mark", "s", "small", "span", "strong", "sub", "sup", "u"]);
  const STYLE_ORDER = ["position", "left", "top", "width", "height", "z-index", "rotate", "scale", "font-size", "text-align"];
  const SNAP = 6; // slide px

  // ------------------------------------------------------------------ a slide's areas (its text: slidetext.js)

  // The layout the slide's areas are of (its data-layout's name).
  const planLayout = () => (((source && sectionIn(source)) || { getAttribute: () => "" }).getAttribute("data-layout") || "").split(" ")[0];
  // Choosing a layout for a slide with areas (docs/TEXT-AND-LAYOUT.md §7, Benjamin's rule of 2026-12-22;
  // app/backend/areas.py's by_number says the same for the server): what is in an area stays in the area of that
  // number, counted in the layout's order. The heading of the old layout's heading area goes to the new one's. With
  // fewer areas, what was in those that are gone goes last in the last one, in order; with more, the others are empty.
  // Returns { tree, plan } for the slide's flat tree, or null when the layout is not known well enough (the class
  // alone changes then). `drawn` (giveAreas): the area each of the layout's things is drawn in now, which it keeps.
  function relaid(name, drawn) {
    const look = LOOKS.find((l) => l.name === name);
    if (!look || !look.version || !(look.slots || []).length) return null;
    const tree = source.cloneNode(true), now = sectionIn(tree);
    if (!now) return null;
    const box = (n) => (look.boxes || []).find((b) => b.name === n) || {};
    const slots = look.slots, old = LOOKS.find((l) => l.name === planLayout()) || {};
    const runsOn = old.name === "two-col" && (plan || []).some((a) => a.name === "2" && a.attrs.some(([n, v]) => n === "data-continues" && v === "3"));
    // (the areas as the old layout counts them; ones the slide has besides those come after)
    const before = [...new Set([...(old.slots || []), ...(plan || []).map((a) => a.name)])];
    const oldTitle = before.indexOf(headingArea(old.name)), title = slots.indexOf(headingArea(name));
    const things = [...now.children].filter((c) => !outsideAreas(c));
    const isTitle = (n) => /^h[1-4]$/.test(inner(n).localName);
    const from = things.map((n) => before.indexOf(n.getAttribute("data-in-area")));
    let pick = title < 0 || drawn ? -1 : things.findIndex((n, i) => isTitle(n) && from[i] >= 0 && from[i] === oldTitle);
    if (pick < 0 && title >= 0 && !drawn && !from.some((f) => f >= 0)) pick = things.findIndex(isTitle); // (a slide without areas: its first heading)
    const to = things.map((n, i) => {
      if (drawn && slots.includes(drawn[i])) return slots.indexOf(drawn[i]);
      if (i === pick) return title;
      return from[i] < 0 ? Math.min(title === 0 ? 1 : 0, slots.length - 1) : Math.min(from[i], slots.length - 1);
    });
    things.forEach((n, i) => n.setAttribute("data-in-area", slots[to[i]]));
    // In the areas' order, and in an area what came from the first of the old ones first (a heading come from another
    // area before what is there); each in the place one of them had, so what stands between them stays.
    const rank = (i) => [to[i], i === pick && to[i] !== from[i] ? -1 : from[i], i];
    const sorted = things.map((n, i) => i).sort((a, b) => { const x = rank(a), y = rank(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    if (sorted.some((n, i) => n !== i)) {
      const spots = things.map((n) => { const spot = document.createComment(""); n.replaceWith(spot); return spot; });
      sorted.forEach((n, i) => spots[i].replaceWith(things[n]));
    }
    // The class and data-layout (in that order on the tag); the areas in the order their things come in, the empty ones after.
    now.removeAttribute("data-layout");
    now.classList.remove(...LAYOUTS);
    if (name !== "plain") now.className = [name, ...now.classList].join(" ");
    if (!now.classList.length) now.removeAttribute("class");
    now.setAttribute("data-layout", `${name} ${look.version}`);
    const order = [];
    for (const n of now.children) { const a = n.getAttribute("data-in-area"); if (a && !order.includes(a) && things.includes(n)) order.push(a); }
    for (const s of slots) if (!order.includes(s)) order.push(s);
    const newPlan = order.map((a) => {
      const b = box(a);
      // (a proportional box, the layout editor's, fits every theme: layout-edit.js)
      const attrs = Array.isArray(b.box) && b.box.length === 4 ? [["data-box", b.box.map((v) => +(+v).toFixed(4)).join(" ")]]
        : look.positioned && "x" in b ? [["style", `left:${b.x}px; top:${b.y}px; width:${b.w}px; height:${b.h}px`]] : [];
      // (an area may continue in another, boxed or not: linked areas, theme/flow.js flow())
      // (Two columns applied anew keeps its switch, the text running on into the right column: tools/slide.js columns-flow)
      const onward = (look.continues || {})[a] || (name === "two-col" && a === "2" && runsOn && "3");
      if (onward) attrs.push(["data-continues", onward]);
      return { name: a, attrs };
    });
    return { tree, plan: newPlan };
  }

  let plan = null;        // the slide's areas as its file has them (flatten), null without
  let numbered = [];      // the source's elements in the file's order, areas too (deck.js's numbers; the Code view's)
  // The file's text made the editor's tree: source, list and the file's numbering.
  function load(text) {
    source = parse(text);
    numbered = [...source.querySelectorAll("*")];
    plan = flatten(source);
    list = [...source.querySelectorAll("*")];
  }
  const fileText = () => withAreas(source, plan);

  // ------------------------------------------------------------------ state

  let on = false;
  let changedAt = 0; // when the slide was last changed here (commit)
  let busy = false;      // while the page is being changed by the editor itself
  let index = -1;        // which slide of deck.slides is being edited
  let section = null;    // that slide in the page
  let source = null;     // its file as a tree
  let list = [];         // the source's elements, in the order deck.js numbered them
  const rising = new Set(); // what lift() took out of the layout since the last step: on top at the next commit (layer)
  let live = [];         // the same elements in the page
  let history = [];      // the file's text after each change
  let at = 0, savedAt = 0;
  let worked = null;     // the area last worked in, { file, area }: of the layout's thing selected last (areaForNew)
  let owed = null;       // a step waiting for a picture to arrive, { text, hand: numbers byHand owes, paste: a paste to centre (centrePaste) }, or null: commit, payOwed
  let selected = null;   // a source element
  let also = [];         // more source elements chosen with it (Ctrl+click on the slide), to line up together
  let focusNow = "slide"; // what the page works on: the slide, or the handout (editor/manuscript.js)
  let editing = null;    // { live, source }: the text being typed in
  let drag = null;
  let hover = null;      // where the pointer is over the slide, in slide px (null: not over it)
  let coding = false;    // the Code view is open: the file's text is typed directly (theme/code.js)
  const ui = {};

  const file = () => deck.slides[index].file;
  const dirty = () => at !== savedAt;
  const wrapper = () => (source.children.length === 1 && source.firstElementChild.localName === "section" ? source.firstElementChild : null);
  const content = () => wrapper() || source;
  const liveOf = (el) => live[list.indexOf(el)] || null;
  const sourceOf = (el) => (el && el.deckSrc !== undefined ? list[el.deckSrc] || null : null);
  // A thing is its wrapper, <div class="el el-<type>"> (format 2.0; docs/PLAN-0.5.md step 4b): selecting, moving, sizing,
  // layers, areas, groups, steps, copying and every Insert make and keep wrappers; what the wrapper holds is never a thing
  // of its own (but a group's members). The rules (which class, which side): slidetext.js THINGS, from format/rules.
  const { isThing, typeOf, typeFor, inner, thingOf, sideOf, styleSideOf, wrap, asThing } = window.SlideSource.THINGS;
  // The type of the thing an element is or is all of (in the file or on the page); an element in no wrapper: the type it
  // stands for. What a thing is, is asked here; tagOf only where the tag itself decides (a list's <ul>, what size modes fit).
  const kindOf = (el) => (el ? typeOf(thingOf(el)) || typeFor(el) : null);
  const tagOf = (el) => inner(el).localName; // (what a thing shows: <img>, <table>, <p>…; "div" for a text of several)
  const isObject = (el) => el !== wrapper() && !(INLINE.has(el.localName) && el.localName !== "img") && !PARTS.has(el.localName)
    && !/^(script|style)$/.test(el.localName) && !inBox(el) && !el.closest("figure.slide-link a") // (a slide shown small: its picture is part of it)
    && !(el.parentElement && el.parentElement.matches("figure.qr")) // (a QR code's drawing is part of it: tools/qr.js)
    && !(/^(p|ul|ol)$/.test(el.localName) && el.parentElement && /^t[dh]$/.test(el.parentElement.localName)); // (a cell's paragraphs and list: the table's)
  // A text thing, <div class="el el-text">, is typed in as one when it holds paragraphs (2026-12-02: a text box of several
  // paragraphs): the wrapper is the thing, its paragraphs are typed in.
  const isBox = (el) => !!el && isThing(el) && typeOf(el) === "text";
  // What a wrapper holds (not a group's members) is part of its thing.
  const inBox = (el) => !!el && !!el.parentElement && (isBox(el.parentElement) || (isThing(el.parentElement) && !isGroup(el.parentElement)));
  // An <img> alone. (A slide shown small, a <figure> with its caption, is a picture too, but its height follows its width.)
  const isImage = (el) => kindOf(el) === "picture" && tagOf(el) === "img";
  // What has no words of its own to fit: its corner sizes it both ways.
  const isMedia = (el) => /^(video|chart|shape|line)$/.test(kindOf(el) || "") || isImage(el); // (a chart: a width and a height of its own, as a picture)
  // The history begun again from `text`, saved as it is; `text` as the next step (what came after the current one dropped);
  // `fn` run as the editor's own change of the page (busy), its answer given back.
  function restart(text) { history = [text]; at = savedAt = 0; owed = null; }
  // (A step after an undo drops the steps after it; when the saved one is among them, no step is the saved text any
  // more, savedAt -1: a new step landing where it was is a change to save, not "Saved".)
  function step(text) { history.splice(at + 1); if (savedAt > at) savedAt = -1; history.push(text); at += 1; changedAt = Date.now(); }
  function quietly(fn) { busy = true; const out = fn(); busy = false; return out; }

  // (message: words, or a list of words and buttons.)
  function toast(message, bad, ms) {
    ui.toast.replaceChildren(...[].concat(message));
    ui.toast.classList.toggle("bad", !!bad);
    ui.toast.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { ui.toast.hidden = true; }, ms || (bad ? 9000 : 3500));
  }

  // Shows the slide from `text` and connects the page's elements to the source's.
  function show(text) {
    const made = quietly(() => window.SlideDeck.render(index, text, true));
    section = made[0];
    W = (window.SlideDeck.fit && section && window.SlideDeck.fit(section).w) || config.width;
    // A slide holding a script, a handler or a javascript: address is drawn without it (core/sanitize.js); the file keeps
    // it as written, and the Code view shows it. Said once a slide. With the slides' code on (the preference
    // slides.scripts) the code runs where the slide is shown, never here: the page is the file being edited, and what a
    // script drew or changed would be in the way; the script stays in the file as written.
    if (section.deckCode && ui.toast && show.said !== file()) { show.said = file(); toast("This slide runs code when it is presented or read. It does not run here, where the slide is edited; the Code view shows it."); }
    // (The browser version: a slide copied from another library whose original has changed says so once: core/borrowed.js.)
    if (typeof window.SLIDE_BASE === "string" && ui.toast && file()) { const slide = file(); window.SlideCore.load("/core/borrowed.js").then(() => window.SlideBorrowed.notice(slide, { toast, done: () => location.reload() }), () => {}); }
    if (section.deckRemoved && ui.toast && show.said !== file()) { show.said = file(); toast(`This slide holds a script, which ${window.SlideCore.product} does not run. The Code view shows it; delete it there to drop it from the file.`, true); }
    load(text);
    rising.clear();
    live = [];
    // (deck.js numbered the file's elements, areas too; the editor's numbers are those of its flat tree. The file's
    // number stays on each as deckFile, for the Code view.)
    for (const el of [section, ...section.querySelectorAll("*")]) {
      if (el.deckSrc === undefined) continue;
      el.deckFile = el.deckSrc;
      const k = plan ? list.indexOf(numbered[el.deckSrc]) : el.deckSrc;
      if (k < 0) { delete el.deckSrc; continue; } // (an area drawn as a box of its own: not a thing of the slide)
      el.deckSrc = k;
      live[k] = el;
    }
    section.append(ui.box, ui.ports, ui.marquee);
    markEmpty();
    if (window.SlideShapes) window.SlideShapes.fit(section);
    selected = null;
    also = [];
    editing = null;
    place();
    refresh();
  }

  // Records the source as the next step of the history. `again` shows the slide anew, which a
  // change of structure needs; a change of style has already been made on the page.
  function commit(again, keep) {
    // The layers kept in order (layer): what was taken out of the layout in this step goes in front, the layout's things
    // stay together. When that moves something, the page is drawn anew with the same things selected.
    let alsoAt = null;
    const before = [...source.querySelectorAll("*")], target = keep === undefined ? selected : before[keep], others = also.slice();
    commit.renumber = (n) => n; // (a caller's numbers of the source's elements, made the new ones when layer moved things)
    if (layer()) {
      again = true;
      const after = [...source.querySelectorAll("*")];
      keep = after.indexOf(target);
      alsoAt = others.map((one) => after.indexOf(one));
      commit.renumber = (n) => after.indexOf(before[n]);
    }
    commit.kept = keep;
    // Connectors follow what they are attached to: laid anew on the page, and written into the file in the same step.
    // A group's box fits its members again (a member moved or resized grows or shrinks it). Both only once the slide's
    // pictures have arrived (arrived): until then they keep their places, and the step owes them (payOwed).
    let owing = false;
    if (!again) { reflow(); if (arrived()) { regroup(); reconnect(); } else owing = true; }
    // A drawn shape resized or restyled gets its geometry anew from its settings (editor/draw.js);
    // the page is then drawn from the file again so that it shows the new geometry.
    if (window.SlideDraw && window.SlideDraw.normalize(source)) {
      again = true;
      // (A shape written without its geometry, as the format allows, got its parts just now: what follows it has new
      // numbers, so the thing to select again is found by itself, not by its old number.)
      const now = [...source.querySelectorAll("*")];
      keep = target ? now.indexOf(target) : keep;
      if (alsoAt) alsoAt = others.map((one) => now.indexOf(one));
      commit.kept = keep;
      commit.renumber = (n) => now.indexOf(before[n]);
    }
    const text = fileText();
    if (text === history[at]) { reflow(); return false; } // (dropped where it was: nothing is drawn anew)
    step(text); // (changedAt: the one Undo takes back the slide's change or the outline's, whichever came last: workspace.js)
    const kept = keep === undefined ? list.indexOf(selected) : keep;
    if (again) {
      show(text);
      if (kept >= 0 && list[kept] && isObject(thingOf(list[kept]))) select(thingOf(list[kept]));
      if (alsoAt && selected) { also = alsoAt.map((k) => list[k]).filter((one) => one && one !== selected); place(); }
      owing = !arrived(); // (drawn anew: in Firefox a picture's size never comes at once, even from the cache)
      if (!owing) {
        const regrouped = regroup();
        if (reconnect() || regrouped) history[at] = fileText(); // (one step: the connectors' and groups' new places belong to the change that moved them)
      }
    }
    owed = owing ? { text: history[at], hand: [] } : null;
    refresh();
    return true;
  }

  // ------------------------------------------------------------------ pictures not arrived yet
  // A picture of the slide that has not arrived (theme/deck.js's lazy pictures on a slide just reached; in Firefox
  // every picture of a slide drawn anew) has no size yet, so nothing measured around it is where it will be. complete
  // is true once it has arrived (its size known) or failed (a broken one keeps its box too, so it never holds anything back).
  const arrivedIn = (node) => !node || [node, ...node.querySelectorAll("img")].every((img) => img.localName !== "img" || img.complete || !img.getAttribute("src"));
  const arrived = () => arrivedIn(section);
  // The slide's pictures awaited, `ms` at most (a save waits for them; typing and dragging never do).
  async function pictures(ms = 3000) {
    const until = Date.now() + ms;
    while (!arrived() && Date.now() < until) {
      const waiting = [...section.querySelectorAll("img")].filter((img) => !img.complete).map((img) => img.decode().catch(() => {}));
      await Promise.race([Promise.all(waiting), new Promise((done) => setTimeout(done, Math.min(250, until - Date.now())))]);
    }
  }
  // What a step committed before a picture arrived owes, once it has: new things placed by hand where they stand
  // (byHand), its connectors laid and its groups fitted again, written into that same step (no step of their own).
  // Not while dragging, nor when the step is no longer the one on show unchanged, nor once it is in the file: then
  // the next step writes the connectors and groups, as every step does (and new things stay the layout's).
  function payOwed() {
    if (!owed || owed.text !== history[at] || drag || !on || at === savedAt || !arrived() || fileText() !== history[at]) return false;
    const { hand, paste } = owed;
    owed = null;
    if (hand.length) byHand(hand);
    if (!arrived()) { owed = { text: history[at], hand: [], paste }; return true; } // (drawn anew as they went in front: their pictures again)
    const centred = !!paste && centrePaste(paste);
    const regrouped = regroup();
    if (reconnect() || regrouped || centred) { history[at] = fileText(); if (centred) place(); refresh(); }
    return true;
  }
  // A command that measures the slide and writes what it measured (Manual, a nudge, Arrange, Fit text, Put in the
  // layout's area, Crop…) begins `if (whenPictures(fn, arguments)) return;`. With the pictures here (always, a moment after
  // a slide is drawn) it answers false and the command goes on at once. Otherwise the command is run once they have
  // arrived (pictures), if the slide, the step, the selection and what is typed in are still the ones it was asked on,
  // and not while dragging; a measuring command asked while one waits is dropped (arrow presses never pile up).
  let waiting = false;
  function whenPictures(fn, args) {
    if (arrived()) return false;
    if (waiting) return true;
    waiting = true;
    const now = () => [index, at, history.length, editing && list.indexOf(editing.source), ...[selected, ...also].map((one) => list.indexOf(one))].join();
    const asked = now();
    pictures().then(() => {
      waiting = false;
      payOwed(); // (what an earlier step owes goes into that step first)
      if (!on || drag || now() !== asked) return;
      if (arrived()) fn(...args); else toast("The slide's pictures have not arrived yet. Try again in a moment.");
    });
    return true;
  }

  // ------------------------------------------------------------------ connectors
  // Laid anew and copied into the file, an end snapped to an element's place, the places hidden: editor/draw.js.
  const reconnect = () => window.SlideDraw.reconnect(host), hidePorts = () => window.SlideDraw.hidePorts(host);
  const snapPort = (p, except, loose) => window.SlideDraw.snapPort(host, p, except, loose);
  // An element's id for an attachment: its own, or a new one made from the slide's ("quiet-otter--2"),
  // which can never be taken for a slide's id (two dashes). Set in the file and on the page.
  function idFor(shown) {
    const el = sourceOf(shown);
    if (!el) return "";
    if (el.id) return el.id;
    const slide = (wrapper() && wrapper().id) || deck.slides[index].id || "slide";
    const taken = new Set([...source.querySelectorAll("[id]")].map((node) => node.id));
    const id = window.SlideCore.freeName(`${slide}--1`, taken, (n) => `${slide}--${n}`);
    el.setAttribute("id", id);
    shown.id = id;
    return el.id;
  }

  function travel(step) {
    endText();
    // (Past the first step, Ctrl+Z reaches into this slide's versions in git: editor/older.js.)
    if (at + step < 0 && window.SlideOlder) { window.SlideOlder.reach(host); return; }
    if (at + step < 0 || at + step >= history.length) return;
    at += step;
    // What was chosen stays chosen when the step changed no element's kind or number (a move, a line-up, a style), as in PowerPoint.
    const keep = [selected, ...also].map((one) => list.indexOf(one)).filter((k) => k >= 0), shape = list.map((one) => one.localName).join();
    show(history[at]);
    if (keep.length && list.map((one) => one.localName).join() === shape) {
      const back = keep.map((k) => list[k]).filter((one) => one && isObject(one) && liveOf(one));
      if (back.length) { selected = back[0]; also = back.slice(1); place(); refresh(); }
    }
  }

  // ------------------------------------------------------------------ shared slides

  // A slide is one file of the library, and any number of presentations may name it. The
  // server tells which other presentations show the slide on screen; saving it changes it in
  // all of them, so the editor says so and asks first.
  const others = () => ((deck.slides[index].shared || {}).users || []);
  const sourceName = () => file(); // a slide is one file in the library, whoever shows it
  // Where the slide's own files are shown from: its folder in the library ("/slides/<topic>/<name>/").
  const folderUrl = () => `/slides/${(deck.slides[index].assets || "").split("/").map(encodeURIComponent).join("/")}/`;

  // Before a shared slide is saved: which other presentations it changes, each with a preview
  // of the change there, and the choice to save for all, to save a copy for this talk only,
  // or to cancel. Resolves to "all", "copy" or "cancel".
  function askShared(text) {
    const rows = others().map((user) => {
      const look = el("button", { type: "button", title: "Open that presentation at this slide, with the change not yet saved, in a new tab" }, "Preview");
      look.addEventListener("click", () => {
        window.SlideCore.local.set("slide-deck-preview", { source: sourceName(), text }); // (shown as saved, when it cannot be kept)
        window.open(`/presentations/${encodeURIComponent(user.talk)}/?preview=1#/${user.n - 1}`, "_blank");
      });
      return el("li", {}, el("span", {}, el("b", {}, user.title), ` · slide ${user.n} · presentations/${user.talk}.json`), look);
    });
    const count = new Set(others().map((user) => user.talk)).size + (deck.name ? 1 : 0); // opened by itself, the slide is in no talk here
    return ask("This slide is shared", [
      `It is one file (${sourceName()}) used in ${count} presentations. Saving changes it in all of them. It is also in:`,
      el("ul", { className: "edit-users" }, ...rows),
    ], [["all", `Save for all ${count} presentations`], deck.name && ["copy", "Save a copy just for this presentation"], ["cancel", "Cancel"]].filter(Boolean));
  }

  // Gives this presentation a copy of the slide, with `text`: a new file in the library, which
  // this talk then names in the original's place. The page is then loaded again, since the
  // slide on screen is another file now and no other talk shows it.
  async function detach(text) {
    try {
      const made = await window.SlideCore.post("/api/detach-slide", { deck: deck.name, file: file(), text });
      restart(text);
      // The slide on screen is another file now and no other talk shows it: the talk is read again, in place.
      return (await window.SlideOutline.refresh(index, `This presentation now shows its own copy of the slide, ${made.file}.`)) !== false;
    } catch (error) {
      toast("Not copied: " + error.message, true);
      return false;
    }
  }
  async function askDetach() {
    if (!deck.name || !others().length) return; // opened by itself, or no other talk shows it: there is nothing to part from
    endText();
    const choice = await ask("Make this slide a copy just for this presentation?", [
      `It will no longer be shared: changes here stay here, and changes in ${others().map((user) => user.title).join(", ")} no longer arrive here.`
      + (dirty() ? " The changes you have not saved go into the copy." : ""),
    ], [["copy", "Make a copy"], ["cancel", "Cancel"]]);
    if (choice === "copy") detach(history[at]);
  }

  // Writes the slide's file when it has changed; the server records each save as one version
  // in git. With `restore`, writes that text instead (an old version brought back, which
  // makes a new version). A shared slide asks first. Returns false when nothing was written.
  async function save(restore, note, how) {
    if (!(how && how.keepTyping)) endText(); // (text taken in while typing is saved with the typing going on)
    if (coding) window.SlideCode.flush();
    if (window.SlideManuscript) window.SlideManuscript.flush();
    // A step that owes its connectors and groups (a picture not arrived) is saved with them, once the picture is here.
    if (restore === undefined && owed !== null && dirty()) { await pictures(); payOwed(); }
    if (restore === undefined && !dirty()) return true;
    // A new slide drawn before the server wrote it (outline.js quickNew): saved once it has, by its real name.
    const made = window.SlideOutline && window.SlideOutline.pending && window.SlideOutline.pending();
    if (made) await made.catch(() => {});
    // One save at a time: a second waits for the first (its "was" is the text the first wrote).
    if (saving) { await saving.catch(() => {}); if (restore === undefined && !dirty()) return true; }
    let release;
    saving = new Promise((done) => { release = done; });
    try { return await saveNow(restore, note); } finally { saving = null; release(); }
  }
  async function saveNow(restore, note) {
    const step = at;
    let all = false;
    if (coding && restore === undefined && window.SlideCode.broken(history[step])) {
      // Text typed in the Code view is saved as typed, so half-finished HTML would go into the file as it is.
      const choice = await ask("This HTML does not parse cleanly", [
        `${window.SlideCode.broken(history[step])}. It will be saved exactly as typed, and a browser will make the best of it.`,
      ], [["cancel", "Go back and fix it"], ["save", "Save as typed"]], "cancel");
      if (choice !== "save") return false;
    }
    if (others().length && !(autosaving() && sharedOk)) {
      // A linked slide: asked once per visit to it when saving by itself, then its saves go to every presentation.
      const choice = await askShared(restore === undefined ? history[step] : restore);
      if (choice === "cancel") { phaseTo("linked"); return false; }
      if (choice === "copy") return detach(restore === undefined ? history[step] : restore);
      sharedOk = true;
    }
    if (others().length) all = true;
    phaseTo("saving", { count: Math.abs(step - savedAt) });
    const savedBefore = savedAt;
    try {
      const answer = await window.SlideCore.post("/api/save-slide", { deck: deck.name, file: file(), text: restore === undefined ? history[step] : restore,
        was: deck.slides[index].text, note, all, entry: autosaving() ? entry : "" });
      if (answer.file && answer.file !== file()) follow({ [file()]: answer.file }); // (named from its title meanwhile)
      deck.slides[index].text = answer.text;
      // Where this talk shows the slide at other places too, those show the saved text as well: it is one file.
      deck.slides.forEach((slide, place) => {
        if (place === index || slide.file !== file()) return;
        slide.text = answer.text;
        quietly(() => window.SlideDeck.render(place, answer.text, false));
      });
      if (restore === undefined) savedAt = step;
      else { restart(answer.text); show(answer.text); }
      refresh();
      lastSaved = new Date();
      version = answer.version || null;
      rule = answer.rule || null;
      historyMode = (rule && rule.mode) || historyMode;
      if (answer.version && answer.version.open) entryOpen = true;
      else if (!answer.history && historyMode !== "manual") lastVersion = new Date(); // (a save that was a commit of its own)
      entrySteps += Math.abs(step - savedBefore);
      phaseTo(dirty() ? "pending" : "saved");
      // Saving by itself is quiet (the bar says "Saved"); a version that could not be recorded is said aloud.
      if (answer.history || !autosaving()) toast(answer.history ? `Saved ${file()}, but no version was recorded: ${answer.history}` : `Saved ${file()}`, !!answer.history);
      return true;
    } catch (error) {
      if (error.shared && !all) {
        // The slide became shared after this page was loaded: ask, now that it is known.
        deck.slides[index].shared = { users: error.shared };
        sharedOk = false;
        refresh();
        return saveNow(restore, note);
      }
      if (error.changed && typeof error.theirs === "string") {
        // The file was changed outside the editor since it was opened here: never written over unasked.
        const choice = await ask("This slide was changed outside the editor", [
          `${file()} was changed on disk after you opened it here: in a text editor, by git (a pull, a checkout, a commit), or in another window.`,
          "Load theirs: the file as it is now, and your changes here are dropped. Overwrite: your version replaces theirs (git keeps theirs in the history only if it was committed).",
        ], [["cancel", "Cancel"], ["theirs", "Load theirs"], ["overwrite", "Overwrite with mine", "danger"]], "cancel");
        if (choice === "theirs") {
          deck.slides[index].text = error.theirs;
          restart(error.theirs);
          show(error.theirs);
          refresh();
          return false;
        }
        if (choice === "overwrite") { deck.slides[index].text = error.theirs; return saveNow(restore, note); }
        phaseTo("failed", { reason: "the file was changed outside the editor" });
        return false;
      }
      phaseTo("failed", { reason: error.message });
      toast("Not saved: " + error.message, true);
      return false;
    }
  }

  // ------------------------------------------------------------------ saving by itself
  // As in PowerPoint and Google Slides, every change is written to the slide's file a moment
  // after it is made (editor.autosave.delay) and always when the slide, the page or the focus is
  // left; Ctrl+S saves at once. The version history stays light: the saves of one visit to a
  // slide are one entry (named here), and the server makes it one commit when it closes
  // (app/backend/history.py): when the slide is left, on Ctrl+S, when the page closes or goes silent
  // (this page says "still here" every few seconds), after the idle gap or at the cap. Nothing is
  // ever amended. In Manual history (the library's choice) the file is written and nothing is
  // committed until "Save version" (Ctrl+S). With editor.autosave false the editor saves only when asked.
  let saving = null, sharedOk = false, saveTimer = null, pendingAt = -1;
  const autosaving = () => !window.SlideCore || window.SlideCore.pref("editor.autosave", true) !== false;
  const newEntry = () => Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  let entry = newEntry(), entryOpen = false, lastVersion = null, historyMode = "automatic";
  // The server commits the entry when it closes; this page closes it, and says it is still here.
  function closeEntry(beacon) {
    if (!entryOpen) return;
    entryOpen = false;
    const was = entry;
    // (The browser version's server is this browser's worker: a beacon may go past it to the host, a plain request does not.)
    if (beacon && typeof window.SLIDE_BASE === "string") { window.SlideCore.post("/api/close-entry", { entry: was }).catch(() => {}); return; }
    if (beacon && navigator.sendBeacon) { navigator.sendBeacon("/api/close-entry", new Blob([JSON.stringify({ entry: was })], { type: "text/plain" })); return; }
    // (A moment later: a save of this entry still on its way lands first.) A refusal of the server's
    // is said as Save version's is; a request that never got an answer (fetch's TypeError, the page
    // going) stays quiet.
    setTimeout(() => window.SlideCore.post("/api/close-entry", { entry: was }, { keepalive: true }).then(
      (answer) => { if (!answer.history && answer.mode !== "manual") { lastVersion = new Date(); indicator(); } },
      (error) => { if (!(error instanceof TypeError)) toast("No version was recorded: " + error.message, true); }), 700);
  }
  // A slide moved to another file (outline.js; footer.js place, a move to another folder): the page names it by its new path from then
  // on. {old path: new path}.
  function follow(renamed) {
    if (!renamed || !Object.keys(renamed).length) return;
    deck.slides.forEach((slide) => { if (renamed[slide.file]) slide.file = renamed[slide.file]; });
    const walk = (node) => {
      if (Array.isArray(node)) node.forEach(walk);
      else if (node && typeof node === "object") {
        if (typeof node.slide === "string" && renamed[node.slide]) node.slide = renamed[node.slide];
        Object.values(node).forEach((value) => { if (value && typeof value === "object") walk(value); });
      }
    };
    walk(deck.outline);
    document.querySelectorAll(".reveal section[data-file]").forEach((section) => { if (renamed[section.dataset.file]) section.dataset.file = renamed[section.dataset.file]; });
    const url = new URL(location.href), was = url.searchParams.get("slide") || "";
    const folder = (key) => key.replace(/\/slide\.html$/, "");
    for (const [from, to] of Object.entries(renamed)) {
      if (was === from || was === folder(from)) { url.searchParams.set("slide", was === from ? to : folder(to)); window.history.replaceState(window.history.state, "", url); }
    }
    refresh();
  }
  setInterval(() => {
    if (entryOpen) fetch("/api/beat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entry }) }).catch(() => {});
  }, 2000);
  // The save indicator in the bar, so that editing never feels uncertain: "Saved just now" (then
  // "Saved 2 min ago", live, the time on hover) in a calm colour; "1 change not saved yet" or
  // "Saving 3 changes…" while a save waits or runs; "Not saved: <why>" with Retry, loud, when a
  // save fails. A click shows the current version-history entry and when it closes.
  let phase = "", failure = "", savingCount = 0, lastSaved = null, version = null, rule = null, entrySteps = 0;
  const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const clock = (date) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const since = (date) => { const s = (Date.now() - date.getTime()) / 1000; return s < 45 ? "just now" : s < 3600 ? `${Math.round(s / 60)} min ago` : "at " + clock(date); };
  function phaseTo(kind, more) {
    phase = kind;
    failure = (more && more.reason) || "";
    if (more && more.count) savingCount = more.count;
    indicator();
  }
  function indicator() {
    const s = ui.status;
    if (!s) return;
    s.className = "edit-status";
    s.title = "";
    s.replaceChildren();
    // (always a picture, from the first paint: with saving by itself off, or the editor off, the disk alone says it)
    if (!autosaving() || !on) { if (window.SlideSaveStatus) window.SlideSaveStatus.dress(s, { ...saveHow(), off: true, dirty: at !== savedAt }); return; }
    const pending = Math.abs(at - savedAt);
    if (phase === "failed" && pending) {
      s.classList.add("bad");
      const retry = el("button", { type: "button", className: "edit-retry", title: "Try to save again" }, "Retry");
      retry.addEventListener("click", (event) => { event.stopPropagation(); save(); });
      s.append(`Not saved: ${failure}`, " ", retry);
    } else if (phase === "linked" && pending) {
      s.classList.add("ask");
      s.textContent = "Linked slide, not saved yet: click to choose";
    } else if (phase === "saving") {
      s.classList.add("busy");
      s.textContent = `Saving ${plural(savingCount || pending || 1, "change")}…`;
    } else if (pending) {
      s.classList.add("busy");
      s.textContent = `${plural(pending, "change")} not saved yet`;
    } else if (lastSaved) {
      s.classList.add("calm");
      // "Saved on disk just now · version 14:02": the file is written; the version is the last commit of it.
      s.textContent = historyMode === "manual" ? "Saved on disk · not committed (manual history)"
        : "Saved on disk " + since(lastSaved) + (lastVersion ? " · version " + clock(lastVersion) : "");
      s.title = `Written to the file at ${lastSaved.toLocaleTimeString()}. ` + (historyMode === "manual" ? "Manual history: Save version (Ctrl+S) records a version. " : "") + "Click for this slide's versions.";
    }
    // (the words above are drawn as one small picture, saved and sent: editor/savestatus.js)
    if (window.SlideSaveStatus) window.SlideSaveStatus.dress(s, saveHow());
  }
  const saveHow = () => ({ saved: lastSaved, version: lastVersion, open: entryOpen, manual: historyMode === "manual" });
  setInterval(() => { if (lastSaved && !Math.abs(at - savedAt)) indicator(); }, 15000);
  // The save popup closes by Esc (keyDown), a press outside it, the status again or Version history; its listener goes with it.
  function closeSavePop() {
    if (!ui.savePop) return;
    ui.savePop.remove();
    ui.savePop = null;
    document.removeEventListener("pointerdown", savePopAway, true);
  }
  function savePopAway(event) { if (!ui.savePop.contains(event.target) && !ui.status.contains(event.target)) closeSavePop(); }
  function savePop() {
    if (ui.savePop) { closeSavePop(); return; }
    const t = (seconds) => clock(new Date(seconds * 1000));
    // Little text (Benjamin, 2026-12-22): the two times, and one short line while this visit's changes are not a version
    // yet, whose hover says when they become one.
    const lines = [];
    if (lastSaved) lines.push([`Saved ${lastSaved.toLocaleTimeString()}`]);
    if (lastVersion) lines.push([`Version ${lastVersion.toLocaleTimeString()}`]);
    if (historyMode === "manual") lines.push(["Not a version until Save version (Ctrl+S)", "Manual history: every change is written to the file, and nothing is recorded as a version until you choose Save version."]);
    else if (version && version.open) {
      const closes = ["when you leave the slide", "on Ctrl+S", "when this page closes"];
      if (rule && rule.idle) closes.push(`after ${Math.round(rule.idle / 60)} min without a change`);
      if (rule && rule.cap) closes.push(`at ${t(version.began + rule.cap)}`);
      lines.push(["Not a version yet", `This visit's changes (${plural(Math.max(1, entrySteps), "change")} since ${t(version.began)}) become one version ${closes.join(", ")}.`]);
    }
    ui.savePop = el("div", { className: "edit-ui edit-save-pop" }, ...lines.map(([line, more]) => el("p", more ? { title: more } : {}, line)),
      button("Version history", "This slide's earlier versions, to look at, compare or restore", () => { closeSavePop(); toggleHistory(); }),
      ...(window.SlideSaveStatus ? window.SlideSaveStatus.inPop(saveHow(), null, closeSavePop) : [])); // (with an upstream: what waits to be sent, and Sync now)
    document.body.append(ui.savePop);
    const box = ui.status.getBoundingClientRect();
    window.SlideCore.put(ui.savePop, Math.max(8, Math.min(box.left, innerWidth - window.SlideCore.sizeOf(ui.savePop).w - 8)), box.bottom + 8);
    document.addEventListener("pointerdown", savePopAway, true);
  }
  function schedule() {
    if (!autosaving() || !on || viewing || !dirty() || pendingAt === at) return;
    pendingAt = at;
    clearTimeout(saveTimer);
    const delay = Number(window.SlideCore.pref("editor.autosave.delay", 1)) || 1;
    saveTimer = setTimeout(autosave, Math.max(200, delay * 1000));
  }
  async function autosave() {
    clearTimeout(saveTimer);
    pendingAt = -1;
    if (!on || viewing || ui.answer || editing || !dirty()) return;
    // Not in the middle of a drag: saving takes in what is typed in the Code view, which shows the drag's draft then, and
    // the slide drawn anew from it let the drag go (Benjamin, 2026-12-22). It is saved when the drag is over.
    if (drag) { saveTimer = setTimeout(autosave, 300); return; }
    if (coding && window.SlideCode.broken(history[at])) { phaseTo("failed", { reason: "the HTML in the code pane does not parse" }); return; }
    // A linked slide is not asked about in the middle of work: the bar says so, and a click on it
    // (or leaving the slide) asks once whether the change goes to every presentation or into a copy.
    if (others().length && !sharedOk) { phaseTo("linked"); return; }
    await save();
  }
  // Ctrl+S, and the Save button: save now, and close this entry of the version history. In
  // Manual history it is "Save version": a version of every changed file, with words of one's own.
  async function saveAndClose() {
    const done = await save();
    if (!done) return done;
    if (historyMode === "manual") {
      const said = await window.SlideCore.ask({ title: "Save version", text: "A version of every changed file, kept in the history.",
        fields: [{ name: "words", label: "What changed (optional)", hint: "A few words; they are the version's description." }], action: "Save version" });
      if (!said) return done;
      const words = said.words;
      try {
        const answer = await window.SlideCore.post("/api/save-version", { text: words });
        if (answer.history) toast("No version was recorded: " + answer.history, true);
        else if (answer.committed.length) { lastVersion = new Date(); toast(`Version saved: ${plural(answer.committed.length, "file")}.`); }
        else toast("Nothing has changed since the last version.");
      } catch (error) { toast("No version was recorded: " + error.message, true); }
    } else closeEntry();
    entry = newEntry(); entrySteps = 0;
    indicator();
    return done;
  }
  // The page is going: what is not saved yet is sent so that it outlives the page (keepalive).
  function saveOnLeaving() {
    endText();
    if (coding) window.SlideCode.flush();
    if (window.SlideManuscript) window.SlideManuscript.flush();
    payOwed(); // (no waiting here: a picture not arrived leaves the connectors where they were)
    if (!dirty() || saving) return !dirty();
    try {
      window.SlideCore.post("/api/save-slide", { deck: deck.name, file: file(), text: history[at], was: deck.slides[index].text, all: !!others().length && sharedOk, entry }, { keepalive: true }).catch(() => {});
      return !others().length || sharedOk;
    } catch (error) { return false; }
  }

  // Drops what was changed since the last save.
  function discard() {
    editing = null;
    restart(deck.slides[index].text);
    show(history[0]);
  }

  // A question in the middle of the screen. `choices` are [key, label] pairs: Enter picks
  // the first, Esc the last (or the one named by `escape`). Resolves to the key picked.
  // Drawn with the way out (Esc's) at the left and the others after it in reverse, the first choice at the right.
  // When the first is "danger", the safe way out is focused and Enter takes it (cohesion audit 16).
  function ask(title, lines, choices, escape) {
    return new Promise((resolve) => {
      const came = document.activeElement; // typing goes on where it was once the question is answered
      const done = (key) => {
        ui.dialog.remove();
        ui.dialog = ui.answer = null;
        if (came && came.isConnected && came !== document.body) came.focus();
        resolve(key);
      };
      // A choice is [key, label] or [key, label, class]: "danger" for one that cannot be taken back here.
      const out = escape || choices[choices.length - 1][0], main = (choices.find(([key]) => key !== out) || choices[0])[0];
      const buttons = choices.map(([key, label, className]) => {
        const made = el("button", { type: "button", className: className || (key === main ? "edit-done" : "") }, label);
        made.dataset.choice = key;
        made.addEventListener("click", () => done(key));
        return made;
      });
      const first = choices[0][2] === "danger" ? out : choices[0][0];
      const order = (list) => { const way = list.find((b) => b.dataset.choice === out); return [way, ...list.filter((b) => b !== way).reverse()]; };
      ui.dialog = el("div", { className: "edit-ui edit-dialog" },
        el("div", { className: "edit-sheet" }, el("h2", {}, title), ...lines.map((line) => (typeof line === "string" ? el("p", {}, line) : line)),
          el("div", { className: "edit-choices out-first" }, ...order(buttons))));
      ui.dialog.firstChild.setAttribute("role", "dialog");
      ui.answer = { enter: () => done(first), escape: () => done(out) };
      document.body.append(ui.dialog);
      buttons[choices.findIndex(([key]) => key === first)].focus();
    });
  }

  // Before the slide is left with unsaved changes: save them, discard them, or stay.
  // Resolves to false for staying.
  async function settle() {
    endText();
    if (coding) window.SlideCode.flush();
    if (window.SlideManuscript) window.SlideManuscript.flush();
    if (!dirty()) return true;
    if (autosaving()) return save(); // saved, not asked about (a question comes only for an outside change or a linked slide)
    const choice = await ask("Save the changes to this slide?", [file()], [["save", "Save"], ["discard", "Discard"], ["stay", "Cancel"]]);
    if (choice === "save") return save();
    if (choice === "discard") discard();
    return choice === "discard";
  }

  // ------------------------------------------------------------------ history

  // A slide's history is git's: every commit that changed its file, the editor's saves and
  // anything committed by hand alike. The panel lists them; a click shows that version in the
  // slide's place, read-only, from where it can be compared with the current slide or restored,
  // which saves it as a new version.
  let viewing = null; // { id, date, text }: the old version on screen
  const address = (path, more) => `${path}?deck=${encodeURIComponent(deck.name)}&file=${encodeURIComponent(file())}${more || ""}`;
  const when = (date) => new Date(date).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  function ago(date) {
    const minutes = Math.max(0, Math.round((Date.now() - new Date(date).getTime()) / 60000));
    const say = (n, unit) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
    return minutes < 1 ? "just now" : minutes < 60 ? say(minutes, "minute") : minutes < 1440 ? say(Math.round(minutes / 60), "hour") : say(Math.round(minutes / 1440), "day");
  }

  function closeCompare() {
    if (ui.compare) ui.compare.remove();
    ui.compare = null;
  }
  function backToCurrent() {
    closeCompare();
    if (!viewing) return;
    viewing = null;
    show(history[at]);
    markVersion(null);
  }
  function markVersion(id) {
    for (const row of ui.versions.querySelectorAll("button")) row.classList.toggle("on", (row.dataset.id || null) === id);
    ui.versionActions.hidden = !id;
  }
  // The slide's versions beside it: the slide makes room as for a side panel (workspace.js, html.slide-versions).
  function historyShown(on) {
    ui.history.hidden = !on;
    document.documentElement.classList.toggle("slide-versions", on);
    window.dispatchEvent(new Event("resize"));
  }
  function closeHistory() {
    backToCurrent();
    historyShown(false);
  }
  async function toggleHistory() {
    if (!ui.history.hidden) { closeHistory(); return; }
    if (!(await settle())) return;
    if (coding) await toggleCode();
    select(null);
    if (window.SlidePanel && window.SlidePanel.shown && window.SlidePanel.shown()) window.SlidePanel.open(null); // (one thing beside the slide)
    historyShown(true);
    ui.versionActions.hidden = true;
    ui.versions.replaceChildren(el("p", {}, "Reading the history…"));
    try {
      const answer = await window.SlideCore.get(address("/api/history"));
      if (!answer.git) {
        ui.versions.replaceChildren(el("p", {}, `No history: ${answer.reason}. Saving works all the same.`));
        return;
      }
      const current = el("button", { type: "button", className: "on" }, el("b", {}, "Current slide"),
        el("small", {}, answer.uncommitted ? "changed by hand since the last version" : "as last saved"));
      current.addEventListener("click", backToCurrent);
      const rows = answer.versions.map((version) => {
        const row = el("button", { type: "button", title: version.id.slice(0, 10) }, el("b", {}, when(version.date)), el("span", {}, ago(version.date) + (version.author ? ` · ${version.author}` : "")), // (the author: a synced library only, routes/history.js)
          el("small", { title: version.subject }, version.subject.replace(/^slide: .*\.(?:html|link) /, "")));
        row.dataset.id = version.id;
        row.addEventListener("click", () => viewVersion(version));
        return row;
      });
      // Recent steps: the undo history, kept across reloads for 7 days; Versions: git's, one per visit.
      const forget = el("button", { type: "button", className: "edit-steps-forget", title: "Forget this slide's recent steps: Ctrl+Z then starts from here. The versions stay." }, "Forget them");
      forget.addEventListener("click", () => { forgetSteps(); toggleHistory(); toggleHistory(); });
      const steps = el("div", { className: "edit-steps" }, el("h4", {}, "Recent steps"),
        el("p", {}, at > 0 ? `${at} step${at === 1 ? "" : "s"} back with Ctrl+Z${history.length - 1 > at ? `, ${history.length - 1 - at} forward with Ctrl+Y` : ""}: kept, also after a reload (the last 100${stepsBytes ? `, ${Math.max(1, Math.round(stepsBytes / 1024))} kB on disk` : ""}).` : "None yet: each change is a step, and Ctrl+Z goes back through them, also after a reload (the last 100 are kept)."),
        at > 0 ? forget : null);
      ui.versions.replaceChildren(steps, el("h4", {}, "Versions"), current, ...rows, ...(rows.length ? [] : [el("p", {}, "No versions yet. The first visit's changes make one.")]));
    } catch (error) {
      ui.versions.replaceChildren(el("p", {}, "The history could not be read: " + error.message));
    }
  }
  async function viewVersion(version) {
    closeCompare();
    try {
      const answer = await window.SlideCore.get(address("/api/version", "&id=" + version.id));
      viewing = { ...version, text: answer.text };
      show(answer.text);
      markVersion(version.id);
    } catch (error) {
      toast("That version could not be read: " + error.message, true);
    }
  }
  // (From the clock's dropdown, `quiet`: the panel is not opened afterwards.)
  async function restoreVersion(quiet) {
    const version = viewing;
    if (!version) return false;
    closeCompare();
    viewing = null;
    if (await save(version.text, `restored to the version of ${when(version.date)}`)) {
      historyShown(false);
      if (!quiet) toggleHistory();
      return true;
    }
    show(history[at]);
    markVersion(null);
    return false;
  }
  // ------------------------------------------------------------------ the Code view

  // The other way to edit a slide: its file's HTML as text, with the slide beside it (code.js,
  // fetched when first asked for). The text typed there is the same model as here, a step of
  // `history`, only not rewritten into this editor's form: it is saved as typed.
  async function toggleCode() {
    if (viewing || ui.answer) return;
    endText();
    if (focusNow === "handout") window.SlideHandout.focus("slide");
    if (coding) {
      window.SlideCode.close();
      coding = false;
      show(history[at]);
      return;
    }
    if (!window.SlideCode) {
      try {
        await window.SlideCore.load("/editor/code.js");
      } catch (error) {
        toast(error.message, true);
        return;
      }
    }
    if (!ui.history.hidden) closeHistory();
    select(null);
    coding = true;
    window.SlideCode.open(history[at]);
    refresh();
  }

  // Show code (right-click, Benjamin 2026-12-02): the Code view opened at this element's block,
  // the element still selected; the view's own sync keeps the two together from then on.
  async function showCode(el) {
    const k = el ? numbered.indexOf(el) : -1;
    if (!coding) {
      await toggleCode();
      if (!coding) return;
      // (The code takes the focus when it opens, its cursor at the top choosing nothing: the slide keeps it here.)
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest(".edit-code")) document.activeElement.blur();
    }
    if (el) select(el);
    if (k >= 0) window.SlideCode.reveal(k);
  }

  // The version on screen and the current slide, side by side.
  function compareVersion() {
    if (!viewing) return;
    if (ui.compare) { closeCompare(); return; }
    const width = Math.min(600, (innerWidth - 90) / 2);
    const old = window.SlideDeck.copyOf(section, width);
    show(history[at]);
    const now = window.SlideDeck.copyOf(section, width);
    show(viewing.text);
    markVersion(viewing.id);
    // Inside .reveal and without the editor's own font and colour, so that the copies look like the talk.
    ui.compare = el("div", { className: "edit-compare" },
      el("figure", {}, old, el("figcaption", {}, `Version of ${when(viewing.date)}`)),
      el("figure", {}, now, el("figcaption", {}, "Current slide")),
      button("Close", "Close the comparison (Esc)", closeCompare));
    document.querySelector(".reveal").append(ui.compare);
  }

  // ------------------------------------------------------------------ measures, in slide px

  const scale = () => section.getBoundingClientRect().width / W;
  function rectOf(el) {
    const s = scale(), base = section.getBoundingClientRect(), r = window.SlideShapes ? window.SlideShapes.screenBox(el) : el.getBoundingClientRect();
    return { x: (r.left - base.left) / s, y: (r.top - base.top) / s, w: r.width / s, h: r.height / s };
  }
  function point(event) {
    const s = scale(), base = section.getBoundingClientRect();
    return { x: (event.clientX - base.left) / s, y: (event.clientY - base.top) / s };
  }
  const px = (n) => Math.round(n) + "px";
  // A width that words must fit in: rounded up, never down (a part of a pixel less wraps the last word, as Firefox did).
  const pxUp = (n) => Math.ceil(n - 0.01) + "px";

  // Changes single declarations of an element's style, in the file and on the page, and keeps
  // them in one order so that the same change always writes the same text.
  // A thing's place and size go on its wrapper, what it shows and its formatting inside (styleSideOf, the rules').
  function setStyle(el, changes) {
    const sides = new Map();
    for (const [name, value] of Object.entries(changes)) {
      const side = styleSideOf(el, name);
      if (!sides.has(side)) sides.set(side, {});
      sides.get(side)[name] = value;
    }
    for (const [side, some] of sides) styleOn(side, some);
  }
  function styleOn(el, changes) {
    const now = new Map();
    for (const part of (el.getAttribute("style") || "").split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0) now.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
    }
    for (const [name, value] of Object.entries(changes)) {
      if (value === null) now.delete(name); else now.set(name, value);
    }
    const names = [...STYLE_ORDER.filter((name) => now.has(name)), ...[...now.keys()].filter((name) => !STYLE_ORDER.includes(name))];
    const text = names.map((name) => `${name}:${now.get(name)}`).join("; ");
    for (const target of [el, liveOf(el)]) {
      if (!target) continue;
      if (text) target.setAttribute("style", text); else target.removeAttribute("style");
    }
    if (window.SlideShapes && liveOf(el)) window.SlideShapes.crops(liveOf(el)); // (a cropped picture in a browser without object-view-box: theme/deck.js)
  }
  const styleOf = (el, name) => ((styleSideOf(el, name).getAttribute("style") || "").match(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*([^;]+)`)) || [])[1] || "";
  const lifted = (el) => styleOf(el, "position") === "absolute";
  // What has a size mode when placed by hand (data-fit, the format's sizing): text boxes and lists.
  const FITS = /^(p|h[1-6]|ul|ol|div|blockquote)$/;
  // Fit to text (no data-fit, no height: the height follows the text), Fixed or Shrink (the height it has now, kept).
  // A title or other text alone in its layout's place (an area with a box): as set or Shrink, the place's size kept.
  // (the place is the thing's: its wrapper's when `el` is what the wrapper holds, format 2.0)
  const slotted = (el) => !!el && !lifted(el) && !!liveOf(thingOf(el)) && liveOf(thingOf(el)).classList.contains("deck-slot");
  function setFit(mode) {
    if (!selected || !(lifted(selected) || slotted(selected) && mode !== "fixed") || whenPictures(setFit, arguments)) return;
    endText();
    const shown = liveOf(selected);
    if (!lifted(selected)) {
      for (const el of [selected, shown]) if (mode === "shrink") el.setAttribute("data-fit", "shrink"); else el.removeAttribute("data-fit");
      if (mode !== "shrink") shown.style.removeProperty("font-size"); // (as set again: its own size from its style)
      if (styleOf(selected, "font-size")) shown.style.fontSize = styleOf(selected, "font-size");
      if (window.SlideShapes) window.SlideShapes.fit(shown.closest("section"));
    } else if (mode === "fit") { selected.removeAttribute("data-fit"); shown.removeAttribute("data-fit"); setStyle(selected, { height: null }); }
    else {
      const h = styleOf(selected, "height") ? null : rectOf(shown).h;
      selected.setAttribute("data-fit", mode);
      shown.setAttribute("data-fit", mode);
      if (h) setStyle(selected, { height: px(h) });
    }
    commit(true);
  }

  // Takes an element out of the layout's flow at the place and width it has now.
  // lift() for a press that may not become a drag: what puts the element back as it was if the pointer comes
  // up without moving (a click without a drag never changes the file; review item 1).
  function liftFor(el) {
    if (lifted(el)) return null;
    const shown = liveOf(el), styles = [el.getAttribute("style"), shown && shown.getAttribute("style")];
    lift(el);
    return () => {
      rising.delete(el);
      for (const [node, style] of [[el, styles[0]], [shown, styles[1]]]) {
        if (!node) continue;
        if (style === null) node.removeAttribute("style"); else node.setAttribute("style", style);
      }
      place();
    };
  }
  function lift(el) { liftAll([el]); }
  // (all measured before any is lifted: lifting one out of the layout moves the next)
  function liftAll(els) {
    const plans = els.filter((el) => !lifted(el)).map((el) => [el, liftedStyle(el)]);
    for (const [el, style] of plans) { setStyle(el, style); rising.add(el); }
  }
  function liftedStyle(el) {
    // (a picture or video where it is seen: its wrapper, placed by the layout, can be wider than it, the picture in its
    // middle; pinned at the wrapper's box it would grow and shift)
    const live0 = liveOf(el), pic = inner(live0);
    // (a video's box is its player: what it holds is only the play mark)
    const shown = isImage(el) && pic !== live0 && pic.getBoundingClientRect().width ? pic : live0;
    const r = rectOf(shown), b = boxOf(shown); // (turned: the width is its own box's, not the turned box around it)
    let width = isMedia(el) ? b.w : parseFloat(getComputedStyle(shown).width) || b.w;
    // (Drawn whole inside a box of other proportions, an area's: as large as it is seen there, not as wide as the box.)
    const ratio = styleOf(el, "height") || turnOf(live0) ? 0 : kindOf(el) === "video" ? 16 / 9
      : shown.localName === "img" && getComputedStyle(shown).objectFit === "contain" && !/object-view-box/.test(shown.getAttribute("style") || "") ? shown.naturalWidth / shown.naturalHeight : 0;
    if (ratio && b.h && Math.abs(b.h * ratio - b.w) > 1) {
      width = Math.min(b.w, b.h * ratio);
      r.x += (b.w - width) / 2;
      r.y += (b.h - width / ratio) / 2;
    }
    const o = originOf(el);
    return { position: "absolute", left: px(r.x - o.x), top: px(r.y - o.y), width: (isMedia(el) ? px : pxUp)(width) };
  }
  // ------------------------------------------------------------------ layers (docs/TEXT-AND-LAYOUT.md §4)
  //
  // Lower in the file is on top, always (each thing one layer, deck.css), and the layout is one layer: a slide's (or
  // a group's) things are, in the file, the hand-placed things behind the layout, then everything the layout places,
  // together in their stack's order, then the hand-placed things in front of it. No z-index. New things and things
  // taken out of the layout go last (in front); a thing put into the layout joins the stack at its place.
  const isNotes = (c) => c.matches("aside.lecture-notes, aside.notes");
  const unlayered = (c) => isNotes(c) || /^(script|style|template)$/.test(c.localName);
  // Placed by hand, for the layers: position:absolute, or a wrapper holding only such things (a click step's <div class="fragment">).
  const handLayer = (el) => lifted(el) || (el.children.length > 0 && [...el.children].every(lifted));
  // The parent's things in the file's order as layers: one per hand-placed thing, one for the layout's things together.
  function layersOf(parent) {
    const out = [];
    for (const child of parent.children) {
      if (unlayered(child)) continue;
      if (handLayer(child)) out.push({ els: [child], hand: true });
      else if (out.length && !out[out.length - 1].hand) out[out.length - 1].els.push(child);
      else out.push({ els: [child], hand: false });
    }
    return out;
  }
  // The parent's things written in this order of layers (before the notes); true when the file changed.
  function writeLayers(parent, layers) {
    const now = [...parent.children].filter((c) => !unlayered(c)), want = layers.flatMap((l) => l.els);
    if (now.length === want.length && now.every((el, k) => el === want[k])) return false;
    const notes = [...parent.children].find(isNotes);
    for (const el of want) { if (notes) notes.before(el); else parent.append(el); }
    return true;
  }
  // Keeps the rule in the source: what lift() took out of the layout since the last step goes last (in front), and a
  // hand-placed thing between the layout's things goes in front of the layout (as deck.css draws it). True when moved.
  function layer() {
    let any = false;
    const raised = [...rising].filter((el) => source.contains(el) && lifted(el));
    rising.clear();
    for (const parent of [content(), ...[...content().querySelectorAll(GROUPS)].filter(isGroup)]) {
      const layers = layersOf(parent);
      const blocks = layers.filter((l) => !l.hand);
      const first = layers.indexOf(blocks[0]), last = layers.lastIndexOf(blocks[blocks.length - 1]);
      const up = (l, k) => l.hand && (raised.includes(l.els[0]) || (blocks.length && k > first && k < last));
      const stay = layers.filter((l, k) => !up(l, k) && l.hand !== false), moved = layers.filter(up);
      // behind (before the layout), the layout's things together, in front (after it), then what goes up
      const auto = blocks.length ? [{ els: blocks.flatMap((b) => b.els), hand: false }] : [];
      const behind = stay.filter((l) => layers.indexOf(l) < first), front = stay.filter((l) => !behind.includes(l));
      if (writeLayers(parent, [...behind, ...auto, ...front, ...moved])) any = true;
    }
    return any;
  }
  // Bring forward / Send backward (step 1 or -1) and to front / to back ("front", "back"), as in PowerPoint, for a
  // hand-placed thing: past the next layer in the file, the layout's things counting as one. Not for a thing the
  // layout places: the layout is one layer (the commands are greyed, and the keys say so).
  const LAYOUT_ONE_LAYER = "The things the layout places are one layer together. To put this in front of or behind others, place it by hand first.";
  function order(step) {
    if (!selected) return;
    if (!handLayer(selected)) { toast(LAYOUT_ONE_LAYER); return; }
    const parent = selected.parentElement, layers = layersOf(parent);
    const k = layers.findIndex((l) => l.els[0] === selected), mine = layers[k], rest = layers.filter((l) => l !== mine);
    const to = step === "front" ? rest.length : step === "back" ? 0 : Math.max(0, Math.min(rest.length, k + step));
    rest.splice(to, 0, mine);
    const was = styleOf(selected, "z-index");
    if (was) setStyle(selected, { "z-index": null }); // (an old file's z-index: the order in the file decides now)
    if (!writeLayers(parent, rest) && !was) return;
    commit(true, [...source.querySelectorAll("*")].indexOf(selected));
  }

  // ------------------------------------------------------------------ groups
  //
  // A group (Ctrl+G, as in PowerPoint) is one <div class="el el-group"> in the file holding its members (things, each its wrapper),
  // one per line, each placed by left and top from the group's corner; the group has its own place
  // and size (by hand, or the layout's when it stands in a slot) and moves, resizes and copies as
  // one. A click takes the group, a second click a member (the group "entered"); Esc from a member
  // takes the group again. The group's box always fits its members: after every change it is
  // made their bounding box again (regroup), so a member moved out grows the group.
  const isGroup = (el) => !!el && typeOf(el) === "group";
  const GROUPS = "div.el"; // (isGroup tells which div.el is one)
  // A new group.
  const newGroup = () => window.SlideSource.THINGS.make("group");
  // What placing by the layout takes away from an element's style: a group keeps its size (its members are placed inside it).
  // (A group, and a shape or a line in its wrapper, keep their size in the layout: a wrapper has none of its own to give them.)
  const unplaced = (el) => (isGroup(el) || (isThing(el) && /^(shape|line)$/.test(typeOf(el))) ? { position: null, left: null, top: null, "z-index": null, rotate: null }
    : { position: null, left: null, top: null, width: null, height: null, "z-index": null, rotate: null }); // (and its turn: what the layout places stands straight)
  // The corner, in slide px, that an element's left and top are measured from: its group's, or the slide's.
  function originOf(el) {
    const parent = el && el.parentElement;
    const base = isGroup(parent) && liveOf(parent) ? boxOf(liveOf(parent)) : { x: 0, y: 0 };
    // A turned thing (rotate in its style, the format's turning): left and top place its unturned box,
    // while what is measured (rectOf) is the turned box around it, so the corner shifts by their difference.
    const shown = el && liveOf(el);
    const turned = shown && turnOf(shown);
    if (!turned) return base;
    const r = rectOf(shown), b = boxOf(shown);
    return { x: base.x + r.x - b.x, y: base.y + r.y - b.y };
  }
  // ------------------------------------------------------------------ turning (rotate in the style)
  // The angle a thing on the page is turned by, in degrees (0 when it is not); lines are never turned (their ends say where they go).
  function turnOf(shown) {
    if (!shown || !shown.style || isLineSvg(shown)) return 0;
    const value = getComputedStyle(shown).rotate;
    const n = parseFloat(value);
    return value && value !== "none" && Number.isFinite(n) ? ((n % 360) + 360) % 360 : 0;
  }
  // The unturned box of a thing on the page, in slide px: the same centre as its turned box (rectOf), its own width and height.
  function boxOf(shown) {
    const r = rectOf(shown);
    if (!turnOf(shown)) return r;
    const cs = getComputedStyle(shown);
    const w = parseFloat(cs.width) || r.w, h = parseFloat(cs.height) || r.h;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    return { x: cx - w / 2, y: cy - h / 2, w, h };
  }
  // Turns what is selected (one step): to an angle, or by a step from where it is; 0 takes the rotate out of the file.
  function turn(to, by) {
    const chosen = [selected, ...also].filter((one) => one && liveOf(one) && !isLineSvg(liveOf(one)));
    if (!chosen.length) { toast("Select a text box, picture, shape or group to turn it."); return; }
    endText();
    const angle = (one) => {
      let a = Math.round(((by === undefined ? to : turnOf(liveOf(one)) + by) % 360 + 360) % 360 * 10) / 10;
      if (a > 180) a -= 360;
      return a;
    };
    const angles = chosen.map(angle);
    liftAll(chosen.filter((one, n) => angles[n])); // (a turned thing is placed by hand, where it stands: the same step)
    chosen.forEach((one, n) => setStyle(one, { rotate: angles[n] ? angles[n] + "deg" : null }));
    commit(false);
    place();
    refresh();
  }
  // Mirrors a picture or shape (scale -1 on one axis); text is never mirrored.
  function flip(axis) {
    const chosen = [selected, ...also].filter((one) => one && (isImage(one) || kindOf(one) === "shape"));
    if (!chosen.length) { toast("Only pictures and shapes can be flipped."); return; }
    endText();
    for (const one of chosen) {
      // (CSS: one value scales both ways)
      const parts = (styleOf(one, "scale") || "").trim().split(/\s+/).filter(Boolean).map(Number);
      const sx = Math.sign(parts[0]) || 1, sy = Math.sign(parts.length > 1 ? parts[1] : parts[0]) || 1;
      const x = axis === "x" ? -sx : sx, y = axis === "y" ? -sy : sy;
      setStyle(one, { scale: x === 1 && y === 1 ? null : `${x} ${y}` });
    }
    commit(false);
    place();
    refresh();
  }
  async function askTurn() {
    const shown = selected && liveOf(selected);
    if (!shown || isLineSvg(shown)) { toast("Select a text box, picture, shape or group to turn it."); return; }
    const now = Math.round(turnOf(shown) > 180 ? turnOf(shown) - 360 : turnOf(shown));
    const said = await window.SlideAsk.text("Turn by how many degrees? (clockwise; 0 is straight)", String(now));
    if (said === null) return;
    const n = parseFloat(String(said).replace(",", "."));
    if (!Number.isFinite(n)) { toast("That is not a number of degrees.", true); return; }
    turn(n);
  }
  // What a click on `el` means: the outermost group around it that is not entered yet, else `el`.
  function outer(el) {
    if (!el) return el;
    const groups = [];
    for (let g = el.parentElement; g && g !== content(); g = g.parentElement) if (isGroup(g)) groups.unshift(g);
    const entered = (g) => [selected, ...also].some((one) => one && g.contains(one));
    return groups.find((g) => !entered(g)) || el;
  }
  const boundsOf = (rects) => {
    const x = Math.min(...rects.map((r) => r.x)), y = Math.min(...rects.map((r) => r.y));
    return { x, y, w: Math.max(...rects.map((r) => r.x + r.w)) - x, h: Math.max(...rects.map((r) => r.y + r.h)) - y };
  };
  function group() {
    const chosen = [selected, ...also].filter(Boolean);
    if (chosen.length < 2) { toast("Select two or more things to group them (Shift+click, or drag a rectangle around them)."); return false; }
    const parent = chosen[0].parentElement;
    if (chosen.some((one) => one.parentElement !== parent || one.matches("aside"))) { toast("These cannot be grouped: they are not side by side on the slide."); return false; }
    endText();
    // In the file's order, which is the order they stand in front of each other.
    const members = [...parent.children].filter((child) => chosen.includes(child));
    // Things the layout places stay in it, grouped (cohesion audit): lifting them would make the layout's other things
    // move into their places. All in one area, the group stands in the layout where the first was; in different areas
    // (a heading and its list) they are not grouped, as PowerPoint does not group its placeholders.
    if (parent === content() && members.every((one) => !lifted(one))) {
      const areas = new Set(members.map((one) => one.getAttribute("data-in-area") || ""));
      if (areas.size > 1) { toast("These are in different places of the layout, so they cannot be grouped. Drag them out of the layout first (they are then placed by hand), then group them."); return false; }
      const made = newGroup();
      const area = members[0].getAttribute("data-in-area");
      if (area) made.setAttribute("data-in-area", area);
      members[0].before(made);
      for (const one of members) { one.removeAttribute("data-in-area"); made.append(one); }
      commit(true, [...source.querySelectorAll("*")].indexOf(made));
      toast("Grouped: they stay in the layout as one. Click again to select one of its things; Ctrl+Shift+G ungroups.");
      return true;
    }
    if (whenPictures(group, arguments)) return true;
    const rects = members.map((one) => rectOf(liveOf(one))), box = boundsOf(rects), o = originOf(members[0]);
    members.forEach(lift);
    const made = newGroup();
    made.setAttribute("style", `position:absolute; left:${px(box.x - o.x)}; top:${px(box.y - o.y)}; width:${px(box.w)}; height:${px(box.h)}`);
    members[0].before(made);
    members.forEach((one, k) => { made.append(one); setStyle(one, { left: px(rects[k].x - box.x), top: px(rects[k].y - box.y) }); });
    commit(true, [...source.querySelectorAll("*")].indexOf(made));
    toast("Grouped: it moves and resizes as one. Click again to select one of its things; Ctrl+Shift+G ungroups.");
    return true;
  }
  function ungroup() {
    const chosen = [selected, ...also].filter(isGroup);
    if (!chosen.length) return false;
    endText();
    const freed = [];
    for (const g of chosen) {
      const o = originOf(g), kids = [...g.children];
      const rects = kids.map((kid) => (liveOf(kid) ? rectOf(liveOf(kid)) : null));
      kids.forEach((kid, k) => {
        if (rects[k] && lifted(kid)) setStyle(kid, { left: px(rects[k].x - o.x), top: px(rects[k].y - o.y) });
        // (a group the layout places gives its area back to its things)
        else if (kid.nodeType === 1 && !lifted(g) && g.getAttribute("data-in-area")) kid.setAttribute("data-in-area", g.getAttribute("data-in-area"));
      });
      g.replaceWith(...kids);
      freed.push(...kids.filter((kid) => kid.nodeType === 1));
    }
    const numbers = freed.map((kid) => [...source.querySelectorAll("*")].indexOf(kid));
    commit(true, numbers[0]);
    numbers.splice(0, numbers.length, ...numbers.map(commit.renumber)); // (moved if layer reordered)
    const now = numbers.map((n) => list[n]).filter((one) => one && isObject(one));
    selected = now[0] || null; also = now.slice(1);
    place(); refresh();
    return true;
  }
  // Each group's box made its members' bounding box again; true when the file changed.
  function regroup() {
    let changed = false;
    if (!source || !section) return false;
    for (const g of [...source.querySelectorAll(GROUPS)].filter(isGroup).reverse()) { // (inner groups first)
      const shown = liveOf(g);
      if (!shown || turnOf(shown)) continue; // (a turned group keeps its box: its members' measures are turned with it)
      if (!lifted(g)) continue; // (a group the layout places is as tall as its things by itself)
      const kids = [...g.children].filter((kid) => liveOf(kid) && liveOf(kid).getClientRects().length);
      if (!kids.length) continue;
      const box = boundsOf(kids.map((kid) => rectOf(liveOf(kid)))), now = rectOf(shown);
      const dx = Math.round(box.x - now.x), dy = Math.round(box.y - now.y);
      if (!dx && !dy && Math.abs(box.w - now.w) < 1 && Math.abs(box.h - now.h) < 1) continue;
      if (dx || dy) {
        for (const kid of kids) if (lifted(kid)) setStyle(kid, { left: px(parseFloat(styleOf(kid, "left")) - dx), top: px(parseFloat(styleOf(kid, "top")) - dy) });
        if (lifted(g)) setStyle(g, { left: px(parseFloat(styleOf(g, "left")) + dx), top: px(parseFloat(styleOf(g, "top")) + dy) });
      }
      setStyle(g, { width: px(box.w), height: px(box.h) });
      changed = true;
    }
    return changed;
  }
  // A shape or line being resized (a group's too) is drawn at its live size during the drag, through theme/deck.js's one
  // draw path (SlideShapes.normalize), at most once a frame: its viewBox is its size and preserveAspectRatio none, so
  // until the drop's commit redrew it, a rounded corner bulged and the outline thickened on the stretched sides.
  // A chart the same (theme/chart.js draws it at its wrapper's size: its numbers and words keep their size, its plot grows).
  function redrawLive(shown) {
    if (redrawLive.frame) return;
    redrawLive.frame = requestAnimationFrame(() => {
      redrawLive.frame = 0;
      if (!shown.isConnected) return;
      const chart = window.SlideCharts && shown.querySelector(":scope > figure.chart");
      if (chart) window.SlideCharts.draw(chart);
      else if (window.SlideShapes) window.SlideShapes.normalize(shown.matches("svg.shape") ? shown.parentNode : shown);
    });
  }
  // A group's members as they are when a resize begins, each from its own group's corner.
  const membersOf = (group) => [...group.querySelectorAll("*")].filter((kid) => isGroup(kid.parentElement) && liveOf(kid) && lifted(kid) && liveOf(kid.parentElement)).map((kid) => {
    const k = rectOf(liveOf(kid)), g = rectOf(liveOf(kid.parentElement));
    return { kid, r: { x: k.x - g.x, y: k.y - g.y, w: k.w, h: k.h }, tall: !!styleOf(kid, "height") || isMedia(kid) || isGroup(kid) };
  });
  // A group resized by a handle: its members scaled with it, from where they were when the drag began.
  function scaleMembers(d, sx, sy, write) {
    d.kids.forEach(({ kid, r, tall }) => {
      const changes = { left: px(r.x * sx), top: px(r.y * sy), width: px(r.w * sx) };
      if (tall) changes.height = px(r.h * sy);
      if (write) setStyle(kid, changes);
      else Object.assign(liveOf(kid).style, changes);
    });
  }

  // Who places an element: the modes shown under the selection, each as a small picture with
  // the one in force lit. A mode says whether an element is in it (is), how one gets there
  // (to), and may show beforehand where that leads (preview). A further mode is one more entry.
  // Snapping while dragging (smart guides' edges, middles, equal gaps, a connector's ends): View → Snap to guides
  // (editor.snap), and Ctrl (Cmd) held while dragging or resizing turns it off for that moment (Benjamin,
  // 2026-12-04). Not Alt: on many Linux desktops Alt+drag moves the window.
  const snapping = (event) => window.SlideCore.pref("editor.snap", true) !== false && !(event && (event.ctrlKey || event.metaKey));
  // Manual first, Auto second (Benjamin, 2026-12-03): a drag keeps the thing's mode (a Manual thing moves
  // freely, an Auto one among the layout's places), and never changes it (2026-12-04: Shift held locks the
  // drag to across or down instead); the mode changes only by these buttons, Placement ▸ or its key.
  const placementKey = () => window.SlideCore.keys.label("editor.placement");
  const dragKey = () => window.SlideCore.keys.label("editor.drag-placement") || "Tab";
  let pointerWas = null; // where the pointer last was (the page's px), before the event now handled at what it enters
  const MODES = [
    { id: "manual", get name() { return `Manual: placed by hand where it is; a drag moves it freely (Shift: only across or down; Ctrl: no snapping). ${dragKey()} while dragging, or ${placementKey()}, switches to Auto.`; },
      icon: '<path d="M8 1.5v13M1.5 8h13M8 1.5 6.2 3.3M8 1.5l1.8 1.8M8 14.5l-1.8-1.8M8 14.5l1.8-1.8M1.5 8l1.8-1.8M1.5 8l1.8 1.8M14.5 8l-1.8-1.8M14.5 8l-1.8 1.8"/>',
      is: (el) => lifted(el),
      to() { lift(selected); commit(false); place(); } },
    { id: "auto", get name() { return `Auto: the layout places it, in order with the slide's other things (the arrow keys move it up or down); a drag moves it among the layout's places. ${dragKey()} while dragging, or ${placementKey()}, switches to Manual.`; },
      icon: '<path d="M2.5 2.5h11v11h-11zM2.5 6.5h11M7 6.5v7"/>',
      is: (el) => !lifted(el),
      to() { const to = autoPlace(); setStyle(selected, unplaced(selected)); commit(true, moveTo(selected, to.ref, to.area)); },
      preview() { const to = autoPlace(); showSlots([to], to); } },
  ];
  const modeOf = (el) => MODES.find((mode) => mode.is(el));
  // What has a mode to switch: a thing of the slide's own, or one in a layout's area (since a drag no longer
  // switches it, 2026-12-04, the buttons, Placement ▸ and the key are the way for those too).
  const placeable = (el) => !!el && !!el.parentNode && (el.parentNode === content() || (el.parentNode.parentNode === content() && el.parentNode.localName === "div" && el.parentNode.hasAttribute("data-area")));
  // The mode of all that is selected: one thing's own; of several, Auto when the layout places every one (as a drag
  // of them has it: dragMany), "" when one of them cannot be placed (a group's member).
  function chosenMode() {
    const all = [selected, ...also].filter(Boolean);
    return !all.length || !all.every(placeable) ? "" : all.every((one) => !lifted(one)) ? "auto" : "manual";
  }
  // Several at once, one step: by hand each where it is drawn; or each into the layout's place nearest it, one after
  // another as they stand, top to bottom, the page following each so that the next finds its place among them.
  function setManyMode(id) {
    const chosen = [selected, ...also], to = chosen.filter((one) => lifted(one) === (id === "auto"));
    if (!to.length || whenPictures(setManyMode, arguments)) return;
    hideSlots();
    if (id === "manual") { liftAll(to); commit(false); place(); refresh(); return; }
    const at = new Map(to.map((one) => [one, rectOf(liveOf(one))])), row = (one) => Math.round(at.get(one).y / 8);
    for (const one of to.slice().sort((a, b) => row(a) - row(b) || at.get(a).x - at.get(b).x)) {
      const place = autoPlace(one), shown = liveOf(one);
      setStyle(one, unplaced(one));
      moveTo(one, place.ref, place.area);
      shown.parentElement.insertBefore(shown, place.ref || null);
      if (place.area) shown.dataset.inArea = place.area;
    }
    commitChosen(chosen);
  }
  // A change of structure with several things chosen: one step, the same ones chosen after it.
  function commitChosen(chosen) {
    const all = [...source.querySelectorAll("*")], ks = chosen.map((one) => all.indexOf(one));
    commit(true, ks[0]);
    const back = ks.map((k) => list[commit.renumber(k)]).filter((one) => one && isObject(one)); // (renumbered: a shape's parts drawn anew shift the numbers)
    selected = back[0] || null;
    also = back.slice(1);
    place();
    refresh();
  }
  function setMode(id) {
    if (also.length) { if (chosenMode()) setManyMode(id); return; }
    const mode = MODES.find((m) => m.id === id);
    if (!selected || !placeable(selected) || !mode || mode.is(selected) || whenPictures(setMode, arguments)) return;
    hideSlots();
    mode.to();
  }

  // ------------------------------------------------------------------ selection

  // A sound played in place by its second click (or Enter): the editor draws a sound as its player's bar (deck.js,
  // freeze: nothing plays by itself while editing), so a player is put over that bar and played, until Esc, another
  // selection or a click on it again; it is never in the file.
  let playing = null;
  // The sound's bar on the page: its wrapper, which deck.js draws as the bar in place of the <audio> it held.
  const barOf = (el) => liveOf(el);
  // A video file the same, its player over the dark box the editor draws for it (2026-12-22). A YouTube video is not played
  // here (false: the click or key goes on): its player is YouTube's page, which the editor never loads.
  function playInPlace() {
    const kind = selected ? kindOf(selected) : "", held = selected && inner(selected);
    const shown = (kind === "audio" || (kind === "video" && held.localName === "video")) && barOf(selected);
    if (!shown) return false;
    if (playing && playing.parentElement === shown) { stopPlaying(); return true; }
    stopPlaying();
    const file = held.getAttribute("data-src") || held.getAttribute("src") || "";
    const player = document.createElement(kind);
    Object.assign(player, { className: "edit-player", controls: true, loop: held.hasAttribute("loop"), muted: held.hasAttribute("muted"), src: /^([a-z][\w+.-]*:|\/)/i.test(file) ? file : folderUrl() + file });
    shown.append(player);
    playing = player;
    const started = player.play();
    if (started && started.catch) started.catch((error) => { if (playing === player) toast(`The ${kind === "audio" ? "sound" : "video"} did not play: ` + error.message, true); });
    return true;
  }
  function stopPlaying() {
    if (!playing) return false;
    playing.pause();
    playing.remove();
    playing = null;
    return true;
  }
  function select(el) {
    el = el && thingOf(el); // (what a wrapper holds alone: the wrapper, the thing)
    selected = el && liveOf(el) ? el : null;
    if (selected && !lifted(selected) && selected.getAttribute("data-in-area")) worked = { file: deck.slides[index].file, area: selected.getAttribute("data-in-area") };
    if (playing && (!selected || barOf(selected) !== playing.parentElement)) stopPlaying();
    also = [];
    place();
    refresh();
  }

  // Puts the outline and its handles where the selected element is; of several, a thin outline on each, all alike, and the
  // one with the handles around them all (several.js).
  function place() {
    const shown = selected && liveOf(selected);
    // The code pane lights up the lines of what is chosen (code.js): the elements by their place in the file.
    if (coding && window.SlideCode) window.SlideCode.selected([selected, ...also].filter(Boolean).map((one) => numbered.indexOf(one)).filter((k) => k >= 0));
    ui.box.hidden = !shown;
    // The chosen element itself is marked, for the move cursor over it (editor.css).
    const mine = [selected, ...also].map((one) => one && liveOf(one)).filter((one) => one && one !== section);
    document.querySelectorAll(".edit-chosen").forEach((one) => { if (!mine.includes(one)) one.classList.remove("edit-chosen"); });
    mine.forEach((one) => one.classList.add("edit-chosen"));
    // A member selected: its group's box shows faintly around it (the group entered, as in PowerPoint).
    document.querySelectorAll(".edit-entered").forEach((one) => one.classList.remove("edit-entered"));
    if (shown && isGroup(selected.parentElement) && liveOf(selected.parentElement)) liveOf(selected.parentElement).classList.add("edit-entered");
    (ui.alsoBoxes || []).forEach((box) => box.remove());
    ui.alsoBoxes = (also.length ? mine : []).map((other) => {
      const t = turnOf(other), r = t ? boxOf(other) : rectOf(frameOf(other)), box = el("div", { className: "edit-box also" });
      Object.assign(box.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px", rotate: t ? t + "deg" : "" });
      box.style.setProperty("--k", String(1 / scale()));
      section.append(box);
      return box;
    });
    if (!shown) return;
    // A turned thing: the frame is its own box, turned with it (as PowerPoint's), the handles on its sides.
    const many = also.length > 0, whole = many ? several.frame([selected, ...also]) : null;
    const turned = many ? whole.turned : turnOf(shown);
    const out = 3 / scale(), r = many ? { x: whole.r.x - out, y: whole.r.y - out, w: whole.r.w + 2 * out, h: whole.r.h + 2 * out } : turned ? boxOf(shown) : rectOf(frameOf(shown));
    ui.box.classList.toggle("many", many);
    ui.box.classList.toggle("across", many && !several.byHand([selected, ...also])); // (only the left and right handles)
    Object.assign(ui.box.style, { left: r.x + "px", top: r.y + "px", width: r.w + "px", height: r.h + "px", rotate: turned ? turned + "deg" : "" });
    ui.box.style.setProperty("--k", String(1 / scale()));
    // What the frame brings stays level when it is turned (RELAY for Benjamin, 2026-12-22): the Manual and Auto buttons under
    // the turned frame's lowest point (its corners, or the turn handle when that points down), the angle said upright.
    const lean = (turned || 0) * Math.PI / 180, knob = (ui.box.querySelector(".edit-angle").hidden ? 32 : 62) / scale(); // (the angle is said beyond the handle)
    ui.box.classList.toggle("turned", !!turned);
    ui.box.style.setProperty("--turn", (turned || 0) + "deg");
    ui.box.style.setProperty("--drop", Math.max((r.w * Math.abs(Math.sin(lean)) + r.h * Math.abs(Math.cos(lean))) / 2, -(r.h / 2 + knob) * Math.cos(lean)) + "px");
    ui.box.classList.toggle("turnable", many || !isLineSvg(shown) && shown !== section);
    ui.box.classList.toggle("text", !many && !isMedia(selected) && !isGroup(selected));
    ui.box.classList.toggle("is-group", !many && isGroup(selected)); // (not "group": that is the format's class, styled by the theme)
    ui.box.classList.toggle("table", !many && kindOf(selected) === "table"); // (a table has a height of its own: its top and bottom handles show, editor.css)
    // A Fixed box whose text runs over: a quiet mark at its bottom edge.
    const over = !many && selected.getAttribute && selected.getAttribute("data-fit") === "fixed" && shown.scrollHeight > shown.clientHeight + 1;
    ui.box.classList.toggle("overflow", !!over);
    ui.box.classList.toggle("fits", !many && FITS.test(tagOf(selected)) && !isMedia(selected) && !isGroup(selected));
    ui.box.title = over ? "The text runs over this box: make the box taller, the text shorter, or choose Fit text or Shrink" : "";
    const line = !many && isLineSvg(shown);
    ui.box.classList.toggle("line", line);
    if (line) for (const dot of ui.box.querySelectorAll(".edit-end")) {
      const [fx, fy] = String(inner(shown).getAttribute(dot.dataset.end === "from" ? "data-from" : "data-to") || "").split(",").map(Number);
      Object.assign(dot.style, { left: (fx * 100) + "%", top: (fy * 100) + "%" });
    }
    ui.mode.hidden = many ? !chosenMode() : !placeable(selected);
    if (!drag) pillPlace(mine, r, turned);
    // (while dragging: the mode it lands in, which is always its own)
    const now = drag && drag.kind === "move" && drag.many && drag.manyMovable ? MODES.find((m) => m.id === (manyWanted() ? "auto" : "manual"))
      : drag && drag.kind === "move" && !drag.many && drag.movable !== undefined ? MODES.find((m) => m.id === (autoWanted(null) ? "auto" : "manual")) : also.length ? MODES.find((m) => m.id === chosenMode()) || modeOf(selected) : modeOf(selected);
    for (const part of ui.mode.children) {
      const mode = MODES.find((m) => m.id === part.dataset.mode);
      if (mode && part.title !== mode.name) { part.title = mode.name; part.setAttribute("aria-label", mode.name); } // what a drag will do, as set in Preferences
      part.classList.toggle("on", part.dataset.mode === now.id);
      part.setAttribute("aria-checked", String(part.dataset.mode === now.id));
    }
  }

  // The Manual and Auto buttons stand under the selection; where something is right under it, somewhere else, so that they
  // do not cover it (Benjamin, 2026-12-22): inside its bottom edge, in the middle, or at the right end of a thing too low for
  // them and its text; beside it at its right for several things, whose words they would cover. Never where the pointer is:
  // they come with a click, and the next one there is for the thing (its text typed in). (Set when nothing is dragged: they
  // do not jump while a thing passes over others.)
  function pillPlace(mine, r, turned) {
    if (ui.mode.hidden || !content()) return;
    const k = 1 / scale(), w = ui.mode.offsetWidth * k, h = ui.mode.offsetHeight * k, x = r.x + r.w / 2 - w / 2, y = r.y + r.h;
    const covers = (x, y) => [...section.querySelectorAll(".slide-body .el")].some((one) => {
      if (one.closest("aside") || mine.some((shown) => one.contains(shown) || shown.contains(one))) return false;
      const o = rectOf(one);
      return o.w > 1 && o.h > 1 && o.x < x + w && o.x + o.w > x && o.y < y + h && o.y + o.h > y + 1;
    });
    const set = (...names) => ["inside", "low", "beside"].forEach((name) => ui.mode.classList.toggle(name, names.includes(name)));
    set();
    if (turned || !covers(x, y) && !covers(x, y + 7 * k)) return;
    const pointed = () => { const b = ui.mode.getBoundingClientRect(), p = pointerWas; return !!p && p.x > b.left - 4 && p.x < b.right + 4 && p.y > b.top - 4 && p.y < b.bottom + 4; };
    const low = r.h < 3 * h, inside = r.w > (low ? 2.2 : 1) * w + 24 * k && r.h >= h; // (at a low thing's end only when most of its text stays free)
    const beside = r.x + r.w + 14 * k + w < W && !covers(r.x + r.w + 10 * k, y - h - 5 * k);
    const ways = [inside && ["inside", ...(low ? ["low"] : [])], beside && ["beside"]].filter(Boolean);
    if (mine.length > 1) ways.reverse();
    // Nor over the thing's own words, however small it is (a one-word text box): the second click on them types.
    const words = () => {
      const b = ui.mode.getBoundingClientRect(), range = document.createRange();
      return mine.some((shown) => {
        const walk = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
        for (let node = walk.nextNode(); node; node = walk.nextNode()) {
          if (!node.data.trim()) continue;
          range.selectNodeContents(node);
          for (const o of range.getClientRects()) if (o.left < b.right + 2 && o.right > b.left - 2 && o.top < b.bottom + 2 && o.bottom > b.top - 2) return true;
        }
        return false;
      });
    };
    for (const way of ways) { set(...way); if (!pointed() && !words()) return; }
    set();
  }

  // ------------------------------------------------------------------ the steps, kept across reloads
  // A slide's recent steps (its undo history) are kept by the server in the library's .cache/undo/
  // for 7 days (app/backend/serve.py), so Ctrl+Z goes back through them after a reload too. Only the
  // last STEPS; never in git. Taken up again only when the slide's file is as the last step left it.
  const STEPS = 100;
  let stepsTimer = null, stepsKey = "", stepsBytes = 0;
  const slideKey = () => (index >= 0 && deck.slides[index] ? deck.slides[index].id || deck.slides[index].file : "");
  function keepSteps() {
    clearTimeout(stepsTimer);
    if (!on || viewing || history.length < 2) return;
    const key = slideKey(), from = Math.max(0, history.length - STEPS);
    stepsTimer = setTimeout(() => fetch("/api/undo", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ slide: key, steps: history.slice(from), at: at - from }) }).then((r) => r.json()).then((a) => { stepsBytes = a.bytes || 0; }).catch(() => {}), 1500);
  }
  async function takeUpSteps(key) {
    stepsKey = key;
    try {
      const answer = await window.SlideCore.get("/api/undo?slide=" + encodeURIComponent(key));
      // (Only while nothing was done here yet, and only when the file is as those steps left it.)
      if (stepsKey !== key || !on || history.length !== 1 || !Array.isArray(answer.steps) || answer.steps[answer.at] !== history[0]) return;
      history = answer.steps;
      at = savedAt = answer.at;
      stepsBytes = answer.bytes || 0;
      refresh();
    } catch (error) { /* no steps kept: the history starts here */ }
  }
  function forgetSteps() {
    window.SlideCore.post("/api/undo", { slide: slideKey(), forget: true }).catch(() => {});
    restart(history[at]);
    refresh();
  }

  function refresh() {
    if (!on) return;
    keepSteps();
    ui.file.textContent = file() + (dirty() && !autosaving() ? " •" : "");
    ui.file.title = autosaving() ? "Every change is saved by itself; Ctrl+S saves now" : dirty() ? "Changed, not saved yet" : "Saved";
    root.classList.toggle("autosave", autosaving());
    indicator();
    showName();
    schedule();
    const carried = ["notes", "manuscript"].filter((kind) => { const found = parse(history[at]).querySelector(kind === "manuscript" ? "aside.lecture-notes" : "aside." + kind); return found && found.textContent.trim(); });
    ui.has.hidden = !carried.length;
    ui.has.textContent = carried.map((kind) => (kind === "notes" ? "N" : "H")).join("+");
    ui.has.title = `This slide has ${carried.map((kind) => (kind === "notes" ? "speaker notes" : "a handout text")).join(" and ")}; click to write them.`;
    if (coding) window.SlideCode.sync(history[at]);
    if (window.SlideManuscript) window.SlideManuscript.sync(history[at]);
    const times = deck.slides[index].times || 1; // how often this talk itself shows the slide
    ui.shared.hidden = !deck.slides[index].shared && times < 2;
    ui.shared.textContent = [others().length ? (deck.name ? `linked · in ${new Set(others().map((user) => user.talk)).size + 1} presentations` : `in ${new Set(others().map((user) => user.talk)).size} presentation${new Set(others().map((user) => user.talk)).size === 1 ? "" : "s"}`) : "",
      times > 1 ? `appears ${times} times in this presentation` : ""].filter(Boolean).join(" · ");
    ui.shared.title = (others().length ? "Linked: " : "") + `one file, ${sourceName()}` + (others().length ? `, also in: ${others().map((user) => `${user.title} (slide ${user.n})`).join(", ")}. Edits show there too. ` : ". ")
      + (times > 1 ? `This presentation shows it at ${times} places: a change made at one shows at all of them. ` : "")
      + (others().length ? "Click to unlink it: a copy just for this presentation." : "");
    ui.save.disabled = !dirty();
    window.SlideToolbar.update();
    for (const hook of refreshHooks) hook();
    overflowSoon();
  }
  // The overflow marks drawn again after a change, and while typing (once a frame at most).
  function overflowSoon() {
    if (overflowSoon.frame) return;
    overflowSoon.frame = requestAnimationFrame(() => { overflowSoon.frame = 0; overflow.show(); });
  }
  document.addEventListener("input", () => { if (on && plan) overflowSoon(); }, true);

  // A text box with no words in it, while its text is being typed or as its file has it: marked on the page only (editor.css
  // shows the placeholder's grey words there and keeps a line's height), so that it never shrinks to nothing. When typing
  // ends an emptied text gets its placeholder in the file (endText, writeBox).
  function markEmpty() {
    if (!section) return;
    for (const one of section.querySelectorAll(".edit-empty")) one.classList.remove("edit-empty");
    for (const box of section.querySelectorAll(".el-text")) {
      if (box.textContent.trim() || box.querySelector("[data-placeholder], [data-meta], [data-contents], img, svg, table, video, audio")) continue;
      (box.querySelector("p, li, h1, h2, h3, h4, blockquote") || box).classList.add("edit-empty");
    }
  }
  const refreshHooks = []; // (workspace.js: the slide's name in the bar follows its heading)

  // The element a click on the page means: the nearest thing that can be moved as a whole.
  function objectAt(target) {
    for (let node = target; node && node !== section; node = node.parentElement) {
      const el = sourceOf(node);
      if (el && isObject(el)) return outer(el); // (a member of a group: the group, until it is entered)
    }
    return null;
  }
  // Lines and arrows are taken by their stroke, as in PowerPoint, not by the box around them: the
  // nearest line within a few px of the pointer (their boxes let clicks through, editor.css).
  // (a line's wrapper, <div class="el el-line">, is the line: inner)
  const isLineSvg = (node) => kindOf(node) === "line";
  // The box the selection's frame shows: the thing's, but a picture's own (its <img>) where the wrapper is larger
  // (it holds the picture's margins, deck.css).
  const frameOf = (shown) => (isThing(shown) && typeOf(shown) === "picture" && inner(shown) !== shown && inner(shown).getClientRects().length ? inner(shown) : shown);
  function lineRoute(shown) {
    shown = inner(shown);
    const r = rectOf(shown);
    const [a, b] = window.SlideDraw.lineEnds(r, shown.getAttribute("data-from"), shown.getAttribute("data-to"));
    return shown.getAttribute("data-shape") === "elbow" ? [a, { x: (a.x + b.x) / 2, y: a.y }, { x: (a.x + b.x) / 2, y: b.y }, b] : [a, b];
  }
  function lineNear(p, reach = 9) {
    let best = null;
    for (const shown of section.querySelectorAll("svg.shape[data-shape]")) {
      if (!isLineSvg(shown) || !shown.offsetParent && shown.getClientRects().length === 0) continue;
      if (shown.closest("[data-locked], [data-hidden], .edit-unseen")) continue; // (locked or hidden: the Layers list's)
      const route = lineRoute(shown);
      for (let k = 1; k < route.length; k += 1) {
        const a = route[k - 1], b = route[k], dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy || 1;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len));
        const d = Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
        if (d <= reach && (!best || d <= best.d)) best = { d, shown };
      }
    }
    return best ? thingOf(sourceOf(best.shown)) : null;
  }  // The text a click on the page means: the nearest element that holds only text.
  function textAt(target) {
    for (let node = target; node && node !== section; node = node.parentElement) {
      const el = sourceOf(node);
      if (!el || INLINE.has(el.localName)) continue;
      if (el.closest("svg.shape")) return null; // (a shape's words are typed on the shape: tools/shape.js)
      // A text typed in as one (a text thing, a cell, a list standing alone), the whole of it for a point or a list in it.
      let at = isContainer(el) ? node : isContainer(el.parentElement) && node.parentElement && sourceOf(node.parentElement) === el.parentElement ? node.parentElement : null;
      if (at && isList(sourceOf(at)) && isContainer(sourceOf(at).parentElement) && at.parentElement && sourceOf(at.parentElement) === sourceOf(at).parentElement) at = at.parentElement;
      if (at) return at;
      return flat(el) && !VOID.has(el.localName) && !RAW.has(el.localName) && !isMedia(el) && kindOf(el) !== "audio" ? node : null; // (a sound's player is used, not typed in)
    }
    return null;
  }

  // ------------------------------------------------------------------ text, typed in place

  // The text of an element as the file may hold it: plain text and the tags of MARKUP.
  function clean(from) {
    const out = document.createDocumentFragment();
    for (const node of from.childNodes) {
      if (node.nodeType === 3) { out.append(node.data.replace(/​/g, "")); continue; } // (a zero-width space only holds a cursor beside maths, editor/maths.js)
      if (node.nodeType !== 1) continue;
      // (The browser strikes text through with <strike>; the file says <s>.)
      const tag = /^(strike|del)$/.test(node.localName) ? "s" : node.localName;
      // Drawn maths is read back as its TeX (editor/maths.js).
      const tex = window.SlideMaths && window.SlideMaths.texOf(node);
      if (tex != null) { out.append(tex); continue; }
      if (node.hasAttribute("data-meta")) {
        // A value of the talk (<span data-meta="date">): the page shows it filled in, the file keeps it empty.
        const marker = document.createElement(MARKUP.has(tag) ? tag : "span");
        marker.setAttribute("data-meta", node.getAttribute("data-meta"));
        out.append(marker);
        continue;
      }
      if (isCite(node)) {
        // A citation (format/SPEC.md, References): the page draws it (theme/references.js), the file keeps its key and page.
        const marker = document.createElement("cite");
        for (const name of ["data-ref", "data-page"]) if (node.hasAttribute(name)) marker.setAttribute(name, node.getAttribute(name));
        out.append(marker);
        continue;
      }
      const inner = clean(node);
      const classes = [...node.classList].filter((name) => name !== "visible" && name !== "current-fragment" && !/^ev-/.test(name)); // (ev-: the Events panel's preview, theme/events.js)
      // Part of a text in a colour, size or highlight of its own (editor/text.js): a <span> or <mark> with only those in its style.
      const look = /^(span|mark)$/.test(tag) && window.SlideText ? window.SlideText.lookOf(node) : "";
      if (!MARKUP.has(tag) || (tag === "span" && !classes.length && !look)) {
        if (/^(div|p)$/.test(tag) && out.childNodes.length) out.append(document.createElement("br"));
        out.append(inner);
        continue;
      }
      const el = document.createElement(tag);
      if (classes.length) el.className = classes.join(" ");
      if (look) el.setAttribute("style", look);
      // (A link to a file of the slide is shown from the slide's folder; the file keeps the name relative to it.)
      for (const name of ["href", "target", "rel", "data-show"]) if (tag === "a" && node.hasAttribute(name)) el.setAttribute(name, node.getAttribute(name).replace(folderUrl(), ""));
      el.append(inner);
      out.append(el);
    }
    return out;
  }
  const textOf = (el) => lineOf({ childNodes: clean(el).childNodes }).replace(/^(?:&nbsp;|\s)+|(?:&nbsp;|\s)+$/g, "");
  // Text can be typed in place when the page shows what the file holds: not where code was
  // drawn from it, and not where it holds anything but simple tags (citations are read back as
  // their key; drawn maths is read back as its TeX, and typed around as one piece: editor/maths.js).
  const isCite = (node) => node.localName === "cite" && node.hasAttribute("data-ref");
  const typable = (shown, el) => [...shown.querySelectorAll("*"), ...el.querySelectorAll("*")].every((node) => MARKUP.has(node.localName) || isCite(node) || (window.SlideMaths && window.SlideMaths.inside(node)))
    && textOf(shown) === textOf(el).replace(/^\$\$([\s\S]+)\$\$$/, "\\[$1\\]"); // (an old $$…$$ line reads back as \[ \])
  // A list or a text box is typed in as one (2026-12-02, Benjamin): the arrows, Home and End and
  // Shift+arrows go across its bullets or paragraphs as in any editor; Enter, Backspace and Delete
  // at the edges, Tab and paste are done on the page and taken into the file as steps.
  // A table's cell is typed in as a text box is (2026-12-09, Benjamin): its words are one paragraph (a <p> round them in
  // the page only, while typed in), else its <p>s; a cell holding a list and nothing else is typed in as that list.
  // Not a chart's data table: its cells are the chart's form's.
  const isCell = (el) => !!el && /^t[dh]$/.test(el.localName) && !el.closest("figure.chart");
  const cellParas = (el) => el.children.length > 0 && [...el.children].every((kid) => kid.localName === "p" && flat(kid));
  // Text is one thing (Benjamin, 2026-12-09; docs/PLAN-0.5.md step 4c): a text thing or a table's
  // cell holds paragraphs, headings, quotes and lists, mixed, and is typed in as one. Its units are its paragraphs,
  // headings and quotes and each of its lists' points, in reading order; Enter, Backspace, Delete, Tab, paste, Bullets and
  // Numbering work on units. A list is a text typed in as its points too: a click on a point walks up through it to the
  // text thing or cell it is in (textAt, startText).
  // A thing holding one heading and nothing else (a title) is not: it is typed in as that heading (startText), Enter a
  // line break in it, so that a title's wrapper never takes the text after it (format/SPEC.md §3).
  const BLOCK = /^(p|h[1-4]|blockquote)$/;
  const isList = (el) => !!el && /^(ul|ol)$/.test(el.localName);
  const flatList = (el) => isList(el) && el.children.length > 0 && [...el.children].every((li) => li.localName === "li" && flat(li));
  const textBlocks = (el) => el.children.length > 0 && [...el.children].every((kid) => (BLOCK.test(kid.localName) && flat(kid)) || flatList(kid));
  const unitsOf = (el) => (isList(el) ? [...el.children] : [...el.children].flatMap((kid) => (isList(kid) ? [...kid.children] : [kid])));
  const kidTag = (el) => (isList(el) ? "li" : "p"); // (a new unit's tag: a point in a list standing alone, else a paragraph)
  const isContainer = (el) => !!el && ((isCell(el) && (flat(el) || textBlocks(el))) || (isList(el) && flatList(el))
    || (isBox(el) && textBlocks(el) && !(el.children.length === 1 && /^h[1-4]$/.test(el.firstElementChild.localName))));
  // The cell that a text typed in as one is: null for any other.
  const cellOf = (el) => (isCell(el) ? el : null);
  const typableBox = (shown, el) => {
    if (isCell(el) && flat(el)) return typable(shown, el);
    const a = unitsOf(shown), b = unitsOf(el);
    return a.length === b.length && b.every((kid, k) => typable(a[k], kid));
  };
  // The same text, its lines laid out apart (a cell's <p>s on lines of their own in the file).
  const sameText = (a, b) => a.innerHTML.replace(/>\s+</g, "><").trim() === b.innerHTML.replace(/>\s+</g, "><").trim();
  // The unit (a point, a paragraph, a heading, a quote) of the text being typed in as one that holds `node`.
  function kidOf(node) {
    if (!editing || !editing.box) return null;
    const box = editing.live;
    for (let at = node && node.nodeType === 3 ? node.parentNode : node; at && at !== box; at = at.parentNode) {
      if (at.nodeType !== 1) return null;
      if (at.parentNode === box && !isList(at)) return at;
      if (at.parentNode && at.parentNode.parentNode === box && isList(at.parentNode) && !isList(box)) return at;
    }
    return null;
  }
  const liveUnits = () => unitsOf(editing.live);
  const keptClasses = (node) => [...node.classList].filter((name) => !/^(visible|current-fragment|past|future)$/.test(name) && !/^(edit|ev)-/.test(name)).join(" ");
  // A unit's or a list's attributes as the file is to hold them, in the file's order: what is drawn on the page (its class,
  // its style, a numbered list's type and start: the row's tools change them there too, while typing) and the rest as the
  // file has it (an id, a step's number). A unit Enter made has only what it was given.
  const SHOWN_ATTRS = ["class", "style", "type", "start"];
  function attrsOf(node) {
    const src = sourceOf(node), out = [], seen = new Set();
    const shown = (name) => (name === "class" ? keptClasses(node) : node.getAttribute(name) || "");
    if (src && src.localName === node.localName) for (const a of src.attributes) {
      if (a.name === "data-placeholder") continue;
      seen.add(a.name);
      const value = SHOWN_ATTRS.includes(a.name) ? shown(a.name) : a.value;
      if (value || !SHOWN_ATTRS.includes(a.name)) out.push([a.name, value]);
    }
    for (const name of SHOWN_ATTRS) if (!seen.has(name) && shown(name)) out.push([name, shown(name)]);
    return out;
  }
  // The text's units as typed: their text as the file may hold it, tag, attributes, placeholder mark, and the list each
  // point is in ({ tag, attrs }, one object a list, so that writeBox puts them back together).
  function readBox(shown) {
    const items = [];
    const read = (holder, inList) => {
      let loose = null;
      const tag0 = inList || isList(shown) ? "li" : "p";
      for (const node of [...holder.childNodes]) {
        if (node.nodeType === 1 && isList(node) && !inList && !isList(shown)) {
          loose = null;
          read(node, { tag: node.localName, attrs: attrsOf(node) });
        } else if (node.nodeType === 1 && /^(li|p|div|h[1-4]|blockquote)$/.test(node.localName)) {
          loose = null;
          const tag = tag0 === "li" || /^(li|div)$/.test(node.localName) ? tag0 : node.localName;
          items.push({ tag, cls: keptClasses(node), attrs: tag === node.localName ? attrsOf(node) : null, placeholder: node.hasAttribute("data-placeholder"), list: inList || null, from: node });
        } else if (node.nodeType === 3 && !node.data.trim() && !loose) {
          continue;
        } else {
          if (!loose) { loose = { tag: tag0, cls: "", attrs: null, placeholder: false, list: inList || null, from: document.createElement("div") }; items.push(loose); }
          loose.from.append(node.cloneNode(true));
        }
      }
    };
    read(shown, null);
    for (const item of items) {
      const holder = document.createElement("div");
      holder.append(clean(item.from));
      item.html = textOf(holder).replace(/(?:<br\s*\/?>)+$/i, ""); // (a line break the browser leaves at the end is not text)
      delete item.from;
    }
    return items;
  }
  // Writes them into the box in the file: an emptied bullet or paragraph goes; a box left with none shows its placeholder.
  // `how` for a cell's text: { cell: typed in a cell (left with nothing it is empty, never a placeholder), paras: the cell
  // held <p>s (one paragraph left stays a <p>; a cell of words keeps one paragraph as words, as it was) }.
  function writeBox(el, items, how = {}) {
    const tag0 = kidTag(el);
    // (A line Enter made, "…", left untouched goes too, as an empty bullet does in PowerPoint.)
    const filled = (item) => (item.placeholder && item.html !== "…") || (!item.placeholder && item.html.replace(/<br\s*\/?>/gi, "").replace(/&nbsp;/g, " ").trim());
    // A text box keeps a blank line between its paragraphs, as PowerPoint does (the tool sweep, 2026-12-02): an
    // empty paragraph between two with words stays, as <p><br></p>; at the start or the end it goes (an empty point goes).
    const first = items.findIndex(filled), last = items.length - 1 - [...items].reverse().findIndex(filled);
    const kept = items.flatMap((item, k) => (filled(item) ? [item] : (item.tag || tag0) !== "li" && first >= 0 && k > first && k < last ? [{ ...item, placeholder: false, html: "<br>" }] : []));
    if (!kept.length && how.cell) { el.replaceChildren(); return; }
    // (An emptied paragraph's own look, its size say, stays on the placeholder: what is typed next has it too.)
    const left = items[0] && items[0].tag === "p" && tag0 === "p" ? items[0] : { cls: "", attrs: null };
    if (!kept.length) kept.push({ tag: tag0, cls: left.cls, attrs: left.attrs, placeholder: true, html: "Click to add text" });
    const plain = (item) => !item.cls && !(item.attrs && item.attrs.length) && !item.list && (item.tag || tag0) === "p";
    if (isCell(el) && kept.length === 1 && plain(kept[0]) && !how.paras) { el.innerHTML = kept[0].html; return; }
    // (The points of one list together again in it; a list's own attributes as they were, or as the row's tools made them.)
    const out = [];
    let group = null, from = null;
    for (const item of kept) {
      const kid = document.createElement(item.tag || tag0);
      for (const [name, value] of item.attrs || (item.cls ? [["class", item.cls]] : [])) kid.setAttribute(name, value);
      if (item.placeholder) kid.setAttribute("data-placeholder", "");
      kid.innerHTML = item.html;
      if (!item.list || isList(el)) { group = from = null; out.push(kid); continue; }
      if (from !== item.list) {
        group = document.createElement(item.list.tag);
        for (const [name, value] of item.list.attrs) group.setAttribute(name, value);
        from = item.list;
        out.push(group);
      }
      group.append(kid);
    }
    el.replaceChildren(...out);
  }

  // Where a click puts the cursor in a text: under the pointer, or, for a click on the frame's edge or just past
  // the words, at the nearest place inside (the point pulled into the text's box, the frame's edges let through).
  function caretFrom(event, shown) {
    const r = shown.getBoundingClientRect();
    const x = Math.min(Math.max(event.clientX, r.left + 1), r.right - 1), y = Math.min(Math.max(event.clientY, r.top + 1), r.bottom - 1);
    const edges = [...document.querySelectorAll(".edit-edge, .edit-handle")];
    edges.forEach((edge) => { edge.style.pointerEvents = "none"; });
    let range = null;
    try {
      if (document.caretPositionFromPoint) {
        const caret = document.caretPositionFromPoint(x, y);
        if (caret && shown.contains(caret.offsetNode)) { range = document.createRange(); range.setStart(caret.offsetNode, caret.offset); }
      } else if (document.caretRangeFromPoint) {
        range = document.caretRangeFromPoint(x, y);
        if (range && !shown.contains(range.startContainer)) range = null;
      }
    } finally { edges.forEach((edge) => { edge.style.pointerEvents = ""; }); }
    return range;
  }

  // The word the cursor stands in, selected (letters, digits, an apostrophe or hyphen inside a word).
  function selectWord() {
    const sel = getSelection();
    if (!sel.rangeCount || !sel.isCollapsed) return;
    const node = sel.anchorNode, at = sel.anchorOffset;
    if (!node || node.nodeType !== 3) return;
    const text = node.data, part = /[\p{L}\p{N}_'’-]/u;
    let a = at, b = at;
    while (a > 0 && part.test(text[a - 1])) a -= 1;
    while (b < text.length && part.test(text[b])) b += 1;
    if (a === b) return;
    const range = document.createRange();
    range.setStart(node, a);
    range.setEnd(node, b);
    sel.removeAllRanges();
    sel.addRange(range);
  }

  // A thing's wrapper not typed in as one, holding one element (a title's heading, a display formula's line): that is typed in.
  const typedIn = (el) => (el && isThing(el) && !isContainer(el) && el.children.length === 1 && liveOf(el.firstElementChild) ? el.firstElementChild : el);
  // Whether a chosen thing (in the file) is typed in as text now (a letter, Enter, Ctrl+B, Ctrl+Enter's next text):
  // where typedIn says, on the page as it is, never a talk's value (data-meta).
  const typableNow = (thing) => {
    const el = typedIn(thing), shown = el && liveOf(el);
    return !!shown && textAt(shown) === shown && (isContainer(el) || typable(shown, el)) && !el.hasAttribute("data-meta") && !inner(el).hasAttribute("data-meta");
  };
  function startText(shown, event) {
    let el = sourceOf(shown);
    if (typedIn(el) !== el) { el = typedIn(el); shown = liveOf(el); }
    // A point, a paragraph, or a list of a text typed in as one: all of that text is typed in (a point: its list, then the
    // text thing or cell the list is in).
    for (let up = 0; up < 2 && el && isContainer(el.parentElement) && shown.parentElement && sourceOf(shown.parentElement) === el.parentElement; up += 1) { shown = shown.parentElement; el = el.parentElement; }
    if (el && el.closest("[data-contents]")) {  // (a contents list: made from the sections each time it is drawn)
      toast("This list is made from the presentation's sections: change them in the outline, and it follows.");
      return false;
    }
    const box = isContainer(el);
    if (box) return startBox(shown, el, event);
    // (An equation and nothing else is text too: a text box holding one display equation, typed in as any text.)
    if (el && el.hasAttribute("data-meta")) {
      toast(`This shows the presentation's ${el.getAttribute("data-meta")}, which differs from presentation to presentation. Change it under "meta" in the presentation file.`);
      return false;
    }
    if (!el || !typable(shown, el)) {
      toast("This text is drawn from the file (maths, code or richer HTML). Change it in the file.");
      return false;
    }
    // (inCell: a paragraph of a cell that also holds a list, as an import writes it, typed in alone: Tab goes on to the next cell)
    const holder = el.parentElement && el.parentElement.closest("td, th");
    editing = { live: shown, source: el, inCell: isCell(holder) ? holder : null };
    shown.contentEditable = "true";
    if (window.SlideMaths) window.SlideMaths.typing(shown); // its maths one piece each, and $…$ typing maths
    shown.querySelectorAll("[data-meta]").forEach((marker) => { marker.contentEditable = "false"; });
    shown.classList.add("edit-typing");
    shown.focus({ preventScroll: true });
    const selection = getSelection();
    let range = event ? caretFrom(event, shown) : null;
    if (el.hasAttribute("data-placeholder")) range = null; // a placeholder's words are chosen whole: typing replaces them
    if (!range) { range = document.createRange(); range.selectNodeContents(shown); if (event && !el.hasAttribute("data-placeholder")) range.collapse(false); }
    selection.removeAllRanges();
    selection.addRange(range);
    refresh();
    pickMaths(shown, event);
    return true;
  }
  // Typing started by a click on an equation in the text: that equation selected whole, its TeX shown (editor/maths.js).
  const pickMaths = (shown, event) => {
    if (event && event.target && window.SlideMaths && window.SlideMaths.inside(event.target)) window.SlideMaths.pickIn(shown, event.target);
  };

  function startBox(shown, el, event) {
    if (!typableBox(shown, el)) {
      toast("This text is drawn from the file (maths, code or richer HTML). Change it in the file.");
      return false;
    }
    // (cell: the table's cell typed in, or null; paras: it held <p>s; wrapped: its words were put in a <p>, in the page only)
    editing = { live: shown, source: el, box: true, cell: cellOf(el), paras: isCell(el) && cellParas(el), wrapped: false };
    if (isCell(el) && flat(el)) {
      const p = document.createElement("p");
      p.append(...shown.childNodes);
      filled(p);
      shown.append(p);
      editing.wrapped = true;
    }
    shown.contentEditable = "true";
    if (window.SlideMaths) window.SlideMaths.typing(shown);
    shown.classList.add("edit-typing");
    shown.focus({ preventScroll: true });
    const selection = getSelection();
    let range = event ? caretFrom(event, shown) : null;
    const kid = range && kidOf(range.startContainer);
    if (kid && kid.hasAttribute("data-placeholder")) { range = document.createRange(); range.selectNodeContents(kid); } // a placeholder's words are chosen whole
    if (!range) {
      range = document.createRange();
      const units = unitsOf(shown), last = units[units.length - 1];
      if (event || !units.every((one) => one.hasAttribute("data-placeholder"))) { range.selectNodeContents(last); if (!last.hasAttribute("data-placeholder")) range.collapse(false); }
      else range.selectNodeContents(units[0]);
    }
    selection.removeAllRanges();
    selection.addRange(range);
    refresh();
    pickMaths(shown, event);
    return true;
  }

  // ---- a code block's words, typed in place (2026-12-22, Benjamin)
  // Its <code> is typed in as plain text and coloured anew after each key, so it looks as it will. Enter keeps the line's
  // indentation, Tab and Shift+Tab move lines in and out, a paste is plain text as it was copied. In the file only the
  // words change: the empty lines around them and the indentation that data-trim takes off stay. Markup inside the code
  // (written by hand) would be lost, so such a block is changed in the Code view.
  // On the page the words end with one line break more than they have: without it a last empty line has no height.
  const codeIn = (thing) => { const pre = thing && inner(thing); return pre && pre.localName === "pre" ? [...pre.children].find((kid) => kid.localName === "code") || null : null; };
  function codeParts(code) {
    const raw = code.textContent, trim = code.hasAttribute("data-trim");
    const lead = /^(?:[ \t]*\n)*/.exec(raw)[0].slice(0, trim ? undefined : raw.startsWith("\n") ? 1 : 0), rest = raw.slice(lead.length), trail = /\s*$/.exec(rest)[0], lines = rest.slice(0, rest.length - trail.length).split("\n");
    const indents = trim ? lines.filter((line) => line.trim()).map((line) => /^[ \t]*/.exec(line)[0]) : [];
    const indent = indents.reduce((a, b) => { let n = 0; while (n < a.length && a[n] === b[n]) n += 1; return a.slice(0, n); }, indents[0] || "");
    return { lead, trail, indent, text: lines.map((line) => line.slice(line.startsWith(indent) ? indent.length : 0)).join("\n") };
  }
  const codeTyped = () => editing.live.textContent.replace(/\n$/, "");
  // The text typed, as the file is to hold it.
  function codeWritten() {
    const { lead, trail, indent } = editing.parts, text = codeTyped().replace(/\s+$/, "");
    return text ? lead + text.split("\n").map((line) => (line ? indent + line : line)).join("\n") + trail : "";
  }
  // Characters before the start and the end of what is chosen in the code, and those chosen.
  function codeSpot() {
    const range = caretRange(), most = codeTyped().length;
    if (!range || !editing.live.contains(range.startContainer) || !editing.live.contains(range.endContainer)) return [most, most];
    const before = document.createRange();
    before.selectNodeContents(editing.live); before.setEnd(range.startContainer, range.startOffset);
    const from = before.toString().length;
    return [Math.min(from, most), Math.min(from + range.toString().length, most)];
  }
  function codeChoose(from, to) {
    const place = (n) => {
      const walker = document.createTreeWalker(editing.live, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode(), left = n;
      while (node && left > node.data.length) { left -= node.data.length; node = walker.nextNode(); }
      return node ? [node, left] : [editing.live, 0];
    };
    getSelection().setBaseAndExtent(...place(from), ...place(to));
  }
  function codePaint(text = codeTyped(), spot = codeSpot()) {
    const hljs = window.RevealHighlight && window.RevealHighlight().hljs, name = (/(?:^|\s)language-([\w+-]+)/.exec(editing.live.className) || [])[1];
    if (hljs && name && hljs.getLanguage(name)) editing.live.innerHTML = hljs.highlight(text + "\n", { language: name, ignoreIllegals: true }).value;
    else editing.live.textContent = text + "\n";
    codeChoose(...spot);
  }
  // The code changed by the editor itself (a key, a paste): then as if typed.
  function codeEdit(text, from, to) {
    codePaint(text, [from, to === undefined ? from : to]);
    editing.live.dispatchEvent(new Event("input", { bubbles: true }));
  }
  function codeInsert(words) {
    const text = codeTyped(), [from, to] = codeSpot();
    codeEdit(text.slice(0, from) + words + text.slice(to), from + words.length);
  }
  function codeKey(event) {
    const mod = event.ctrlKey || event.metaKey || event.altKey, text = codeTyped(), [from, to] = codeSpot();
    if (event.key === "Enter" && !mod) {
      const line = text.slice(text.lastIndexOf("\n", from - 1) + 1, from);
      codeInsert("\n" + /^[ \t]*/.exec(line)[0]);
      return true;
    }
    if (event.key === "Tab" && !mod) {
      const steps = text.split("\n").map((line) => /^(\t| +)?/.exec(line)[0]).filter(Boolean);
      const unit = steps.some((one) => one === "\t") ? "\t" : steps.some((one) => one.length === 2) ? "  " : "    ";
      const first = text.lastIndexOf("\n", from - 1) + 1, chosen = text.slice(first, to);
      if (!event.shiftKey && !text.slice(from, to).includes("\n")) { codeInsert(unit === "\t" ? unit : " ".repeat(unit.length - ((from - first) % unit.length))); return true; }
      const moved = chosen.split("\n").map((line) => (event.shiftKey ? line.replace(unit === "\t" ? /^\t/ : new RegExp(`^ {1,${unit.length}}`), "") : line ? unit + line : line));
      const now = moved.join("\n"), shift = moved[0].length - chosen.split("\n")[0].length;
      codeEdit(text.slice(0, first) + now + text.slice(to), Math.max(first, from + shift), Math.max(first, first + now.length));
      return true;
    }
    // (Bold, a link and the rest of a text's keys mean nothing in code, and the browser's own are not wanted either.)
    return ["text.bold", "text.italic", "text.underline", "text.strikethrough", "text.link"].some((action) => window.SlideCore.keys.is(event, action));
  }
  function startCode(code, event) {
    const shown = liveOf(code);
    if (!shown) return false;
    if (code.children.length) {
      toast("This code has markup of its own inside it, which typing here would lose. Change it in the Code view.");
      return false;
    }
    const pre = shown.parentElement;
    editing = { live: shown, source: code, code: true, parts: codeParts(code), was: [...shown.childNodes], steps: [...pre.childNodes] };
    for (const kid of [...pre.children]) if (kid !== shown) kid.remove(); // (the copies reveal.js makes for lines lit in steps)
    shown.contentEditable = "plaintext-only";
    if (shown.contentEditable !== "plaintext-only") shown.contentEditable = "true"; // (a browser without it: the paste is plain all the same)
    shown.spellcheck = false;
    shown.classList.add("edit-typing");
    shown.textContent = editing.parts.text + "\n"; // (its line numbers away while it is typed in)
    shown.focus({ preventScroll: true });
    const range = event ? caretFrom(event, shown) : null;
    if (range) { getSelection().removeAllRanges(); getSelection().addRange(range); }
    codePaint(editing.parts.text, event ? codeSpot() : [0, editing.parts.text.length]);
    place();
    refresh();
    return true;
  }
  function endCode() {
    const { live: shown, source: code, was, steps } = editing, words = codeWritten(), keep = list.indexOf(selected);
    editing = null;
    clearTimeout(typingTimer);
    shown.removeAttribute("contenteditable");
    shown.classList.remove("edit-typing");
    if (words === code.textContent && !typedTaken) { // nothing typed: the block as it was drawn
      shown.replaceChildren(...was);
      shown.parentElement.replaceChildren(...steps);
      place();
      refresh();
      return false;
    }
    code.textContent = words;
    const changedCode = commit(true, keep);
    if (!changedCode) { show(history[at]); if (keep >= 0 && list[keep] && isObject(thingOf(list[keep]))) select(thingOf(list[keep])); }
    typedTaken = false;
    return changedCode;
  }

  // A cell of words typed in and left unchanged: its words out of the page's <p> again, as the file has them.
  function unwrap(shown, el, wrapped) {
    if (!wrapped) return;
    if (shown.children.length === 1 && shown.firstElementChild.localName === "p") shown.firstElementChild.replaceWith(...shown.firstElementChild.childNodes);
    if (!el.childNodes.length) shown.replaceChildren();
  }
  // Ends typing and takes the text into the file's tree. An element left empty is removed.
  // `follow` is a new source element whose number is wanted once the text is in (endText.found).
  function endText(follow) {
    endText.found = -1;
    if (!editing) return false;
    if (editing.code) return endCode();
    const { live: shown, source: el, box: isBoxTyping, cell, paras, wrapped } = editing;
    editing = null;
    shown.removeAttribute("contenteditable");
    shown.classList.remove("edit-typing");
    if (isBoxTyping) {
      const keepBox = list.indexOf(selected), how = { cell: !!cell, paras };
      if (cell && !typedTaken && !follow) {
        // A cell left as it was: no step, and the slide is not drawn anew (its words out of the page's <p> again).
        const copy = el.cloneNode(false);
        writeBox(copy, readBox(shown), how);
        if (sameText(copy, el)) {
          unwrap(shown, el, wrapped);
          clearTimeout(typingTimer);
          refresh();
          return false;
        }
      }
      writeBox(el, readBox(shown), how);
      if (follow) endText.found = [...source.querySelectorAll("*")].indexOf(follow);
      clearTimeout(typingTimer);
      const changedBox = commit(true, keepBox);
      // (Unchanged, the box's children in the tree are new all the same (writeBox): the slide is shown anew, so the
      // element list never holds the old ones.)
      if (!changedBox) { show(history[at]); if (keepBox >= 0 && list[keepBox] && isObject(thingOf(list[keepBox]))) select(thingOf(list[keepBox])); }
      typedTaken = false;
      return changedBox;
    }
    const text = clean(shown);
    const holder = document.createElement("div");
    holder.append(text);
    holder.innerHTML = textOf(holder);
    // A line Enter made and nothing was typed into goes (but not while it is only being indented).
    const untouched = el === splitFresh && el.hasAttribute("data-placeholder") && holder.innerHTML === el.innerHTML && follow !== el;
    const empty = (!holder.textContent.trim() && !holder.querySelector("br")) || untouched;
    const keep = list.indexOf(selected);
    // A placeholder typed over is text from now on.
    if (el.hasAttribute("data-placeholder") && holder.innerHTML !== el.innerHTML) el.removeAttribute("data-placeholder");
    // A text box (a paragraph or a heading of its own) emptied by typing shows its placeholder
    // again, greyed and never presented, as PowerPoint's boxes do; Delete removes the box itself.
    // An untouched line that Enter made, and an emptied bullet, go.
    const bare = !holder.textContent.trim() && !holder.innerHTML.replace(/<br\s*\/?>/gi, "").trim(); // nothing, or only line breaks
    const box = (empty || bare) && !untouched && /^(p|h[1-6])$/.test(el.localName) && !(inBox(el) && el.parentElement.children.length > 1);
    if (box) { el.textContent = /^h/.test(el.localName) ? "Click to add title" : "Click to add text"; el.setAttribute("data-placeholder", ""); }
    else if (empty && !/^t[dh]$/.test(el.localName)) { // (a table's cell left empty stays, empty: the table keeps its shape)
      const up = el.parentElement;
      el.remove();
      if (up && isThing(up) && !isGroup(up) && !up.children.length) up.remove(); // (a wrapper left holding nothing goes with it)
    }
    else el.replaceChildren(...(empty ? [] : holder.childNodes));
    if (follow) endText.found = [...source.querySelectorAll("*")].indexOf(follow);
    clearTimeout(typingTimer);
    const changed = commit(true, empty && !box ? -1 : keep);
    // Text taken in while it was typed is in the file already: the slide is still drawn anew from it, as after any typing.
    if (!changed && typedTaken) { show(history[at]); if (keep >= 0 && list[keep] && isObject(thingOf(list[keep]))) select(thingOf(list[keep])); }
    typedTaken = false;
    return changed;
  }

  // While typing, the text is taken into the slide (and so saved by itself) after a pause of
  // editor.autosave.delay, without ending the typing: nothing on the page is touched, so the
  // cursor, the selection and an input method's composition stay as they are; during a
  // composition nothing is taken until it ends. A crash in the middle of a paragraph keeps what
  // was typed up to the pause.
  let typingTimer = null, composing = false, typedTaken = false, splitFresh = null;
  function typedSoon() {
    if (!autosaving() || !editing) return;
    clearTimeout(typingTimer);
    const delay = Number(window.SlideCore.pref("editor.autosave.delay", 1)) || 1;
    typingTimer = setTimeout(takeTyped, Math.max(200, delay * 1000));
  }
  function takeTyped() {
    if (!editing || composing || !on || viewing || ui.answer || !autosaving()) return;
    takeNow();
  }
  // What is typed so far taken into the file as a step, typing going on (also editor/text.js: a
  // colour or size given to part of the text is a step of its own, which Ctrl+Z takes back).
  function takeNow() {
    if (!editing) return false;
    clearTimeout(typingTimer);
    if (editing.box) { stepBox(autosaving()); return true; }
    if (editing.code) {
      const words = codeWritten();
      if (words === editing.source.textContent) return false;
      editing.source.textContent = words;
      typedTaken = true;
      if (commit(false) && autosaving()) save(undefined, undefined, { keepTyping: true });
      return true;
    }
    const { live: shown, source: el } = editing;
    const holder = document.createElement("div");
    holder.append(clean(shown));
    holder.innerHTML = textOf(holder);
    if (!holder.textContent.trim() && !holder.querySelector("br")) return false; // a text emptied is taken (and removed) when typing ends
    if (holder.innerHTML === el.innerHTML) return false;
    if (el.hasAttribute("data-placeholder")) el.removeAttribute("data-placeholder");
    el.replaceChildren(...holder.childNodes);
    typedTaken = true;
    if (commit(false) && autosaving()) save(undefined, undefined, { keepTyping: true });
    return true;
  }

  // Enter in a bullet or a paragraph starts the next one in the same list or box, with the text right of the cursor; in a
  // heading, a new line (<br>), typing going on. (A table's cell is typed in as a text box: splitBox.)
  function splitText() {
    const { live: shown, source: el } = editing;
    if (/^h[1-6]$/.test(el.localName)) { document.execCommand("insertLineBreak"); return; }
    if (!/^(li|p)$/.test(el.localName)) { endText(); return; }
    const range = getSelection().getRangeAt(0);
    range.deleteContents();
    const tail = document.createRange();
    tail.selectNodeContents(shown);
    tail.setStart(range.endContainer, range.endOffset);
    const rest = document.createElement("div");
    rest.append(tail.extractContents());
    const next = document.createElement(el.localName);
    if (el.localName === "li" && /\blevel-[23]\b/.test(el.className)) next.className = el.className.match(/\blevel-[23]\b/)[0];
    if (el.localName === "p" && inBox(el) && el.className) next.className = el.className; // a box's paragraph carries its look on
    next.append(clean(rest));
    // An empty line is a placeholder ("…", greyed, never presented), not text: typing replaces it
    // whole, and a new line left untouched goes when typing ends, as an empty bullet does in PowerPoint.
    const blank = !next.textContent.trim();
    if (blank) { next.textContent = "…"; next.setAttribute("data-placeholder", ""); }
    if (!shown.textContent.trim()) { shown.textContent = "…"; el.textContent = "…"; el.setAttribute("data-placeholder", ""); }
    el.after(next);
    endText(next);
    // The slide is drawn anew from the file, so the new line is known by its element there.
    splitFresh = blank ? list[endText.found] || null : null;
    const made = live[endText.found];
    if (made) {
      select(objectAt(made));
      startText(made);
      if (made.textContent === "…") getSelection().selectAllChildren(made); else getSelection().collapse(made, 0);
    }
  }

  // All the text of what is typed in chosen (a box: from its first bullet or paragraph to its last, so typing replaces it and keeps one).
  function chooseAll() {
    if (!editing) return;
    if (editing.code) { codeChoose(0, codeTyped().length); return; }
    if (!editing.box) { getSelection().selectAllChildren(editing.live); return; }
    const units = liveUnits(), range = document.createRange(), first = units[0], last = units[units.length - 1];
    range.setStart(first, 0);
    range.setEnd(last, last.childNodes.length);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  // Text the browser left straight in the list or box (typing over several bullets) put back into a bullet or paragraph of its own.
  function tidyBox() {
    let run = null;
    for (const node of [...editing.live.childNodes]) {
      if (node.nodeType === 1 && (/^(li|p|div|h[1-4]|blockquote)$/.test(node.localName) || (isList(node) && !isList(editing.live)))) { run = null; continue; }
      if (node.nodeType === 3 && !node.data.trim() && !run) continue;
      if (!run) { run = document.createElement(kidTag(editing.source)); node.before(run); }
      run.append(node);
    }
  }
  // The cursor `n` characters into an element's text.
  function caretAt(shown, n) {
    const walker = document.createTreeWalker(shown, NodeFilter.SHOW_TEXT);
    let left = n, node = walker.nextNode();
    while (node && left > node.data.length) { left -= node.data.length; node = walker.nextNode(); }
    if (node) getSelection().collapse(node, left); else getSelection().collapse(shown, shown.childNodes.length);
  }
  // Where the cursor is in the text being typed: characters before it, and whether there is any text after it.
  function caretPlace() {
    const sel = getSelection();
    if (!editing || !sel.rangeCount || !sel.isCollapsed) return null;
    const r = sel.getRangeAt(0), before = document.createRange(), after = document.createRange();
    before.selectNodeContents(editing.live); before.setEnd(r.endContainer, r.endOffset);
    after.selectNodeContents(editing.live); after.setStart(r.endContainer, r.endOffset);
    return { at: before.toString().length, start: before.toString() === "" && !before.cloneContents().querySelector("br"), end: after.toString() === "" && !after.cloneContents().querySelector("br") };
  }
  // Backspace at the start of a paragraph or bullet joins it to the one before; Delete at its end
  // joins the next one to it (PowerPoint, Google Slides). An indented bullet steps out first.
  function joinText(dir) {
    const { live: shown, source: el } = editing;
    if (!/^(p|li)$/.test(el.localName)) return false; // (a list or box typed as one joins by joinBox)
    if (dir < 0 && el.localName === "li" && /\blevel-[23]\b/.test(el.className)) return indent(-1);
    const other = dir < 0 ? el.previousElementSibling : el.nextElementSibling;
    if (!other || other.localName !== el.localName || (!inBox(el) && (lifted(el) || lifted(other)))) return false;
    // What was typed so far is the paragraph's text (a placeholder's words are not text).
    const holder = document.createElement("div");
    holder.append(clean(shown));
    holder.innerHTML = textOf(holder);
    const typedOver = holder.innerHTML !== el.innerHTML;
    if (typedOver) { el.replaceChildren(...holder.childNodes); el.removeAttribute("data-placeholder"); }
    editing = null;
    shown.removeAttribute("contenteditable");
    shown.classList.remove("edit-typing");
    clearTimeout(typingTimer);
    typedTaken = false;
    const first = dir < 0 ? other : el, second = dir < 0 ? el : other;
    const blank = (one) => one.hasAttribute("data-placeholder");
    let at = blank(first) ? 0 : first.textContent.length;
    if (blank(first) && !blank(second)) { first.replaceChildren(...second.childNodes); first.removeAttribute("data-placeholder"); }
    else if (!blank(second)) first.append(...second.childNodes);
    if (blank(first)) at = -1;
    second.remove();
    const k = [...source.querySelectorAll("*")].indexOf(first);
    commit(true, k);
    const made = live[k];
    if (made) {
      select(objectAt(made));
      startText(made);
      if (at < 0) getSelection().selectAllChildren(made); else caretAt(made, at);
    }
    return true;
  }
  // Ctrl+Z while typing undoes the last burst of typing (up to a pause, Enter or the start of
  // typing), Ctrl+Y redoes it, and typing goes on in the same text, its cursor at the end.
  function travelTyping(step) {
    const k = list.indexOf(editing.source);
    if (editing.code) {
      endText();
      travel(step);
      const code = list[k] && list[k].localName === "code" ? list[k] : null;
      if (!code) return;
      select(thingOf(code.parentElement));
      if (startCode(code)) codeChoose(codeTyped().length, codeTyped().length);
      return;
    }
    // Typing ends; only what was typed since it began is a step (a file written by hand is not rewritten, so redo stays).
    const { live: shown, source: el } = editing, holder = document.createElement("div");
    if (editing.box) { const copy = el.cloneNode(false); writeBox(copy, readBox(shown), { cell: !!editing.cell, paras: editing.paras }); holder.innerHTML = copy.innerHTML; } else {
      holder.append(clean(shown));
      holder.innerHTML = textOf(holder);
    }
    if ((holder.innerHTML === el.innerHTML || (editing.cell && sameText(holder, el))) && !typedTaken) {
      unwrap(shown, el, editing.wrapped);
      editing = null;
      shown.removeAttribute("contenteditable");
      shown.classList.remove("edit-typing");
    } else endText();
    travel(step);
    const made = live[k];
    if (made && textAt(made) === made && list[k]) {
      select(objectAt(made));
      if (!startText(made)) return;
      const end = made.lastElementChild && isContainer(list[k]) ? unitsOf(made)[unitsOf(made).length - 1] : made;
      if (sourceOf(end) && sourceOf(end).hasAttribute("data-placeholder")) getSelection().selectAllChildren(end); else caretAt(end, end.textContent.length);
    }
  }

  // ---- a list or text box typed in as one: its keys, on the page, each change a step
  // Takes what the box holds now into the file without drawing the slide anew (the cursor stays).
  // `quiet`: only when it changed, and saved (the pause in typing, with saving by itself).
  function stepBox(quiet) {
    if (!editing || !editing.box) return;
    const copy = editing.source.cloneNode(false);
    writeBox(copy, readBox(editing.live), { cell: !!editing.cell, paras: editing.paras });
    if (copy.innerHTML === editing.source.innerHTML || (editing.cell && sameText(copy, editing.source))) return;
    if (editing.cell && !copy.children.length && editing.source !== editing.cell) return; // (a cell's list emptied: taken when typing ends)
    editing.source.replaceChildren(...copy.childNodes);
    typedTaken = true;
    if (commit(false) && quiet) save(undefined, undefined, { keepTyping: true });
  }
  const caretRange = () => { const sel = getSelection(); return sel.rangeCount ? sel.getRangeAt(0) : null; };
  // Characters before the cursor in its bullet or paragraph, and whether any text (or a line break) is before or after it.
  function edgeOf(kid, range) {
    const before = document.createRange(), after = document.createRange();
    before.selectNodeContents(kid); before.setEnd(range.startContainer, range.startOffset);
    after.selectNodeContents(kid); after.setStart(range.endContainer, range.endOffset);
    const blank = (r) => r.toString() === "" && !r.cloneContents().querySelector("br:not(:last-child), img");
    return { at: before.toString().length, start: blank(before), end: after.toString() === "" && !after.cloneContents().querySelector("img") && ![...after.cloneContents().querySelectorAll("br")].some((br) => br.nextSibling) };
  }
  const filled = (kid) => { if (!kid.firstChild) kid.append(document.createElement("br")); };
  // Enter: a new bullet or paragraph after this one, with what is right of the cursor, its look carried on.
  function splitBox(quiet) {
    tidyBox();
    const range = caretRange();
    if (!range) return;
    range.deleteContents();
    let kid = kidOf(range.startContainer);
    if (!kid) { kid = editing.live.lastElementChild; if (!kid) return; }
    const tail = document.createRange();
    tail.selectNodeContents(kid);
    tail.setStart(range.startContainer, range.startOffset);
    const rest = tail.extractContents();
    // (Enter at the end of a heading or a quote goes on in Normal text, as in Word and Google Docs; the quote's source after it.)
    const ends = /^(h[1-4]|blockquote)$/.test(kid.localName) && !rest.textContent && !rest.querySelector("img");
    const next = document.createElement(ends ? "p" : kid.localName);
    const cls = keptClasses(kid);
    if (cls && !ends) next.className = cls;
    next.append(rest);
    for (const one of [kid, next]) { if (!one.textContent && !one.querySelector("img")) { one.replaceChildren(); one.removeAttribute("data-placeholder"); } filled(one); }
    kid.after(next);
    getSelection().collapse(next, 0);
    if (!quiet) stepBox();
  }
  // Backspace at the start of a bullet or paragraph joins it to the one before (an indented bullet
  // steps out first); Delete at its end joins the next one. False when it is not at that edge.
  function joinBox(dir) {
    tidyBox();
    const range = caretRange();
    if (!range || !range.collapsed) return false;
    const kid = kidOf(range.startContainer) || (range.startContainer === editing.live ? editing.live.children[Math.min(range.startOffset, editing.live.children.length - 1)] : null);
    if (!kid) return false;
    const edge = edgeOf(kid, range);
    if (dir < 0 ? !edge.start : !edge.end) return false;
    if (dir < 0 && /\blevel-[23]\b/.test(kid.className)) { levelBox(-1, [kid]); return true; }
    // (Backspace at the start of a list's first point among paragraphs takes its bullet away first: a paragraph again.)
    if (dir < 0 && kid.localName === "li" && !isList(editing.live) && !kid.previousElementSibling) { const made = reshape(editing.live, [kid], kid.parentElement.localName); caretAt(made.get(kid), 0); stepBox(); return true; }
    const units = liveUnits(), other = units[units.indexOf(kid) + dir];
    if (!other) return true; // at the start or end of the box: nothing to join, and the box stays as it is
    const first = dir < 0 ? other : kid, second = dir < 0 ? kid : other;
    const strip = (one) => { while (one.lastChild && one.lastChild.nodeName === "BR") one.lastChild.remove(); };
    const blank = (one) => one.hasAttribute("data-placeholder") || (!one.textContent && !one.querySelector("img"));
    let at = 0;
    if (blank(first)) { first.replaceChildren(...second.childNodes); first.removeAttribute("data-placeholder"); if (second.hasAttribute("data-placeholder")) first.setAttribute("data-placeholder", ""); }
    else { strip(first); at = first.textContent.length; if (!blank(second)) first.append(...second.childNodes); }
    const from = second.parentElement;
    second.remove();
    if (from !== editing.live && isList(from) && !from.children.length) from.remove(); // (a list's last point joined to a paragraph: the list goes)
    filled(first);
    caretAt(first, at);
    stepBox();
    return true;
  }
  // Tab and Shift+Tab: the chosen bullets one level in or out (level-2, level-3 on the bullet; deck.css indents it).
  // A list's level one in or out (the row's buttons, Alt+Shift+→ ←; review item 21): while typing, the points at the
  // cursor or selected; a list selected, all its points, one step. False when nothing here is a list.
  function listLevel(by) {
    if (editing && editing.box) { levelBox(by); return true; }
    if (editing && editing.source.localName === "li") { indent(by); return true; }
    // (A text thing of several selected: every point in it.)
    const points = !editing && selected && isContainer(selected) && !isList(selected) ? unitsOf(selected).filter((kid) => kid.localName === "li") : null;
    if (editing || !selected || (!/^(ul|ol)$/.test(tagOf(selected)) && !(points && points.length))) return false;
    const keep = list.indexOf(selected);
    for (const kid of points || inner(selected).children) {
      const now = kid.classList.contains("level-3") ? 3 : kid.classList.contains("level-2") ? 2 : 1;
      const to = Math.max(1, Math.min(3, now + by));
      kid.classList.remove("level-2", "level-3");
      if (to > 1) kid.classList.add("level-" + to);
      if (!kid.classList.length) kid.removeAttribute("class");
    }
    commit(true, keep);
    return true;
  }
  function levelBox(by, kids) {
    // (Points have levels; paragraphs, headings and quotes have none.)
    const range = caretRange();
    const chosen = (kids || liveUnits().filter((kid) => range && range.intersectsNode(kid))).filter((kid) => kid.localName === "li");
    if (!chosen.length) return;
    for (const kid of chosen) {
      const now = kid.classList.contains("level-3") ? 3 : kid.classList.contains("level-2") ? 2 : 1;
      const to = Math.max(1, Math.min(3, now + by));
      kid.classList.remove("level-2", "level-3");
      if (to > 1) kid.classList.add("level-" + to);
      if (!kid.classList.length) kid.removeAttribute("class");
    }
    stepBox();
  }
  // Bullets and Numbering per paragraph (docs/PLAN-0.5.md, "Lists are text"): in `box` (a text thing, a cell; on the page
  // while typing, else in the file) the units `chosen` made points of a `kind` list, or, all of them points of that kind
  // already, paragraphs again. A paragraph of several lines gives a point a line; a heading or a quote becomes a point
  // too; a point taken out of its list splits it. Points next to each other in lists of one kind are one list; a list
  // they were in keeps its attributes. Answers the old units' new elements (Map).
  function reshape(box, chosen, kind) {
    const doc = box.ownerDocument, set = new Set(chosen), made = new Map();
    const off = chosen.every((u) => u.localName === "li" && u.parentElement.localName === kind);
    const moved = (from, tag, drop) => {
      const el = doc.createElement(tag);
      for (const a of from.attributes) el.setAttribute(a.name, a.value);
      el.classList.remove(...drop);
      if (el.hasAttribute("class") && !el.classList.length) el.removeAttribute("class");
      return el;
    };
    const seq = [];
    for (const u of unitsOf(box)) {
      const from = u.localName === "li" ? u.parentElement : null;
      if (!set.has(u)) { seq.push({ node: u, from, kind: from ? from.localName : "p" }); continue; }
      if (off || u.localName === "li") {
        const el = moved(u, off ? "p" : "li", off ? ["level-2", "level-3"] : []);
        el.append(...u.childNodes);
        made.set(u, el);
        seq.push({ node: el, from: off ? null : from, kind: off ? "p" : kind });
        continue;
      }
      // (A paragraph's lines, each a point: its own attributes on the first, its look's classes left with the paragraph.)
      const parts = [[]];
      for (const node of [...u.childNodes]) { if (node.nodeName === "BR") parts.push([]); else parts[parts.length - 1].push(node); }
      while (parts.length > 1 && !parts[parts.length - 1].some((n) => n.nodeType === 1 || n.data.trim())) parts.pop();
      parts.forEach((part, k) => {
        const el = k ? doc.createElement("li") : moved(u, "li", ["subtitle", "caption"]);
        if (part.length) el.append(...part); else el.append(doc.createElement("br"));
        if (!k) made.set(u, el);
        seq.push({ node: el, from: null, kind });
      });
    }
    const out = [];
    let group = null, groupFrom = null;
    for (const s of seq) {
      if (s.kind === "p") { group = groupFrom = null; out.push(s.node); continue; }
      const like = s.from && s.from.localName === s.kind ? s.from : null;
      if (!group || group.localName !== s.kind || (groupFrom && like && groupFrom !== like)) {
        group = like ? like.cloneNode(false) : doc.createElement(s.kind);
        if (!like && s.from) for (const name of ["class", "style"]) if (s.from.hasAttribute(name)) group.setAttribute(name, s.from.getAttribute(name));
        groupFrom = null;
        out.push(group);
      }
      if (like) groupFrom = like;
      group.append(s.node);
    }
    box.replaceChildren(...out);
    return made;
  }
  // The text chosen while typing, as characters into the text, and back (reshape moves the units' words to new elements).
  // (Only the units' words count: the page's white space between a list's points goes with the list.)
  const unitTexts = () => {
    const walker = document.createTreeWalker(editing.live, NodeFilter.SHOW_TEXT), out = [];
    for (let t = walker.nextNode(); t; t = walker.nextNode()) if (kidOf(t)) out.push(t);
    return out;
  };
  function textPlace(range) {
    if (!range) return null;
    const texts = unitTexts();
    const count = (node, offset) => {
      const here = document.createRange();
      here.setStart(node, offset);
      let n = 0;
      for (const t of texts) {
        if (t === node) return n + offset;
        if (here.comparePoint(t, t.data.length) > 0) break;
        n += t.data.length;
      }
      return n;
    };
    return [count(range.startContainer, range.startOffset), count(range.endContainer, range.endOffset)];
  }
  function placeText(at) {
    if (!at) return;
    const texts = unitTexts();
    const spot = (n) => {
      let left = n;
      for (const t of texts) { if (left <= t.data.length) return [t, left]; left -= t.data.length; }
      return null;
    };
    const a = spot(at[0]), b = spot(at[1]);
    if (!a || !b) return;
    const range = document.createRange();
    range.setStart(a[0], a[1]);
    range.setEnd(b[0], b[1]);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  // Bullets or Numbering (the row, Format): typing in a text of several units, those at the cursor or chosen, typing going on;
  // a text thing selected, all of its units. False where it does not apply (a list standing alone, an element typed
  // alone: text.js then retags the element).
  function relist(kind) {
    if (editing && editing.box && !isList(editing.live)) {
      tidyBox();
      const range = caretRange(), units = liveUnits();
      let chosen = units.filter((u) => range && range.intersectsNode(u));
      if (!chosen.length) chosen = units.slice(-1);
      if (!chosen.length) return false;
      const spot = textPlace(range), empty = range && range.collapsed && chosen.length === 1 && !chosen[0].textContent;
      const made = reshape(editing.live, chosen, kind);
      if (empty && made.get(chosen[0])) getSelection().collapse(made.get(chosen[0]), 0); else placeText(spot);
      stepBox();
      refresh();
      return true;
    }
    const box = !editing && selected && !also.length && isContainer(selected) && !isList(selected) && !isCell(selected) ? selected : null;
    if (!box) return false;
    const keep = list.indexOf(box);
    reshape(box, unitsOf(box), kind);
    commit(true, keep);
    return true;
  }
  // The list at the cursor while typing a text of several units (on the page: the row's Bullets, Numbering and their
  // marks read it), null in a paragraph; with a text thing selected, its list when all of its units are points of one
  // list. Undefined where neither is so.
  function listAt() {
    if (editing && editing.box && !isList(editing.live)) {
      const range = caretRange(), kid = range && kidOf(range.startContainer);
      return kid && kid.localName === "li" ? kid.parentElement : null;
    }
    if (editing || !selected || !isContainer(selected) || isList(selected) || isCell(selected)) return undefined;
    const lists = [...selected.children];
    return lists.length === 1 && isList(lists[0]) ? lists[0] : null;
  }
  // Several lines pasted: the first at the cursor, each further one a bullet or paragraph of its own.
  // (rich: lines of inline markup with their levels, from editor/richpaste.js; a list's points take their level.)
  function pasteBox(lines, rich) {
    lines.forEach((line, k) => {
      if (k) splitBox(true);
      if (!rich) { document.execCommand("insertText", false, line); return; }
      document.execCommand("insertHTML", false, line.html);
      const kid = kidOf(getSelection().anchorNode);
      if (kid && kid.localName === "li") {
        kid.classList.remove("level-2", "level-3");
        if (line.level > 1) kid.classList.add("level-" + line.level);
        if (!kid.classList.length) kid.removeAttribute("class");
      }
    });
    stepBox();
  }
  // A key typed in a placeholder ("Click to add text", "…") replaces its words whole.
  function overPlaceholder() {
    const range = caretRange();
    if (editing.box && range && kidOf(range.startContainer) !== kidOf(range.endContainer)) {
      // Typing over several bullets: what is chosen is replaced, the placeholders' marks go with it.
      for (const one of liveUnits()) if (range.intersectsNode(one)) one.removeAttribute("data-placeholder");
      return;
    }
    const kid = editing.box ? range && kidOf(range.startContainer) : editing.live;
    if (kid && kid.hasAttribute("data-placeholder")) { getSelection().selectAllChildren(kid); kid.removeAttribute("data-placeholder"); }
  }

  // An equation in the text being typed, at the cursor: drawn at once, its TeX in the field under it (editor/maths.js;
  // the chosen words its TeX). Without maths.js: \( TeX \), its TeX chosen to type over, drawn when typing ends.
  function inlineMaths() {
    if (!editing) return;
    // (From the menu bar or the row the keys are elsewhere: back to the text, whose cursor is kept.)
    if (document.activeElement !== editing.live) editing.live.focus({ preventScroll: true });
    if (window.SlideMaths) { window.SlideMaths.atCursor(); return; }
    const chosen = getSelection().toString();
    document.execCommand("insertText", false, "\\(" + (chosen || "x") + "\\)");
    const range = caretRange();
    if (range && range.startContainer.nodeType === 3) {
      const n = (chosen || "x").length, end = range.startOffset - 2;
      const pick = document.createRange();
      pick.setStart(range.startContainer, Math.max(0, end - n));
      pick.setEnd(range.startContainer, Math.max(0, end));
      getSelection().removeAllRanges();
      getSelection().addRange(pick);
    }
  }
  function format(command) {
    if (!editing) return;
    if (command === "createLink") {
      // Asked in the page (ask.js); the words selected come back selected before the link is made.
      const now = (() => { const n = getSelection().anchorNode; const a = n && (n.nodeType === 1 ? n : n.parentElement).closest("a[href]"); return a ? a.getAttribute("href") : ""; })();
      window.SlideAsk.text("Link address (empty removes the link)", now, "Address").then((address) => {
        if (address === null || !editing) return;
        document.execCommand(address ? "createLink" : "unlink", false, address && !/^[a-z][a-z0-9+.-]*:|^[#/]/i.test(address) ? "https://" + address : address);
      });
    } else {
      document.execCommand(command);
    }
  }
  // A list with a list inside it (typed a bullet at a time), or a table: bold, italic or underline
  // on every bullet's or cell's own words in the file, or off again when all of them have it already.
  function styleList(el, command) {
    const tag = { bold: "b", italic: "i", underline: "u", strikeThrough: "s" }[command], alike = { b: "b, strong", i: "i, em", u: "u", s: "s, strike, del" }[tag];
    if (!tag) return;
    // (In a table with a range of cells selected, those cells alone.)
    const items = el.localName === "table" && window.SlideTables ? window.SlideTables.cellsFor(el) : [...el.querySelectorAll(el.localName === "table" ? "th, td" : "li")];
    const own = (li) => [...li.childNodes].filter((n) => !(n.nodeType === 1 && /^(ul|ol)$/.test(n.localName))); // (not its list inside)
    const texts = [];
    for (const n of items.flatMap(own)) {
      if (n.nodeType === 3) texts.push(n);
      else if (n.nodeType === 1) { const walk = el.ownerDocument.createTreeWalker(n, NodeFilter.SHOW_TEXT); while (walk.nextNode()) texts.push(walk.currentNode); }
    }
    const styled = (t) => { for (let p = t.parentNode; p && !items.includes(p); p = p.parentNode) if (p.matches && p.matches(alike)) return true; return false; };
    const all = texts.filter((t) => t.data.trim()).every(styled);
    for (const li of items) {
      for (const n of own(li)) if (n.nodeType === 1) for (const x of [...(n.matches(alike) ? [n] : []), ...n.querySelectorAll(alike)]) x.replaceWith(...x.childNodes);
      if (all) continue;
      const live = own(li);
      while (live.length && live[0].nodeType === 3 && !live[0].data.trim()) live.shift();
      while (live.length && live[live.length - 1].nodeType === 3 && !live[live.length - 1].data.trim()) live.pop();
      if (!live.length) continue;
      const first = live[0], last = live[live.length - 1];
      if (first.nodeType === 3) first.data = first.data.replace(/^\s+/, "");
      if (last.nodeType === 3) last.data = last.data.replace(/\s+$/, "");
      const wrap = el.ownerDocument.createElement(tag);
      first.before(wrap);
      wrap.append(...live);
    }
  }
  // Bold, italic or underline with a text box, heading or list chosen and not typed in: all of its
  // text, and the box stays chosen (as PowerPoint does; the tool sweep, 2026-12-02). One step.
  function formatAll(command) {
    if (editing) { format(command); return true; }
    const shown = selected && !also.length && liveOf(typedIn(selected)), el = shown && sourceOf(shown);
    if (!el || el.hasAttribute("data-meta")) return false;
    const k = list.indexOf(selected);
    const table = el.localName === "table" ? el : typeOf(el) === "table" && inner(el); // (a table thing: its wrapper chosen, the table inside)
    if (table && table.localName === "table") { styleList(table, command); commit(true, k); return true; } // typed a cell at a time
    if (/^(ul|ol)$/.test(el.localName) && el.querySelector("ul, ol")) { styleList(el, command); commit(true, k); return true; } // typed a bullet at a time
    if (!typableNow(selected) || !startText(liveOf(typedIn(selected)))) return false; // (a title's wrapper: its heading)
    chooseAll();
    format(command);
    endText();
    if (k >= 0 && list[k] && isObject(thingOf(list[k]))) select(thingOf(list[k]));
    return true;
  }

  // ------------------------------------------------------------------ changes to the selection

  function remove() {
    if (!selected) return;
    endText();
    for (const el of [selected, ...also]) el.remove();
    also = [];
    commit(true, -1);
  }
  // Size of a thing the layout places, per axis (docs/TEXT-AND-LAYOUT.md §3, format SPEC §3): Fit (as large as
  // what it holds: nothing written), Fill (data-w / data-h="fill": the area's whole width, or a share of the
  // room left in its stack), Fixed (a width or height in px in its style: the size it has now). One step.
  const AXES = { w: ["data-w", "width"], h: ["data-h", "height"] };
  function stackSizeOf(el) {
    const of = (axis) => (el.getAttribute(AXES[axis][0]) === "fill" ? "fill" : styleOf(el, AXES[axis][1]) ? "fixed" : "fit");
    // (and the size a Fixed axis has, in slide px, for the Size menu to say)
    const size = (axis) => Math.round(parseFloat(styleOf(el, AXES[axis][1])) || 0) || null;
    return { w: of("w"), h: of("h"), wpx: size("w"), hpx: size("h") };
  }
  // An Auto thing resized by a handle (Benjamin, 2026-12-03: only moving makes a thing hand-placed): it stays in
  // the layout, the axis dragged becomes Fixed at the size let go (the stack reflowing while it moves), or Fill
  // when its side reaches the area's whole width or height (a guide shown at the edge); a corner sets both
  // (freely; Shift keeps its proportions). A double click on a handle sets that axis back to Fit.
  const stackable = (el) => !!el && el.parentNode === content() && isObject(el) && !lifted(el) && !el.matches("aside") && !isGroup(el) && !turnOf(liveOf(el) || el);
  // The box it would have with an axis on Fill, measured on the page and put back at once (nothing is painted between).
  function fullOf(shown) {
    const measure = (attr, prop) => {
      const had = shown.getAttribute(attr), was = shown.style.getPropertyValue(prop);
      shown.setAttribute(attr, "fill");
      shown.style.removeProperty(prop);
      const b = rectOf(shown);
      if (had === null) shown.removeAttribute(attr); else shown.setAttribute(attr, had);
      if (was) shown.style.setProperty(prop, was);
      return b;
    };
    const w = measure("data-w", "width"), h = measure("data-h", "height");
    return { w: w.w, right: w.x + w.w, left: w.x, h: h.h, bottom: h.y + h.h, top: h.y };
  }
  function stackDrag(event, dx, dy, shown) {
    const k = drag.kind, r = drag.r, full = drag.full;
    let w = r.w, h = r.h;
    if (k.includes("e")) w = r.w + dx;
    if (k.includes("w")) w = r.w - dx;
    if (k.includes("s")) h = r.h + dy;
    if (k.includes("n")) h = r.h - dy;
    const shaped = (!drag.free || kindOf(selected) === "table") && k.length === 2 && event.shiftKey;
    if (shaped) { const f = Math.max(w / r.w, h / r.h); w = r.w * f; h = r.h * f; }
    w = Math.max(24, w); h = Math.max(24, h);
    const wide = /[ew]/.test(k), tall = /[ns]/.test(k);
    // The side at the area's edge (or the size its whole width or height): Fill, with a guide there.
    const fillW = wide && snapping() && Math.abs(w - full.w) <= SNAP;
    const fillH = tall && snapping() && Math.abs(h - full.h) <= SNAP;
    if (fillW) w = full.w;
    if (fillH) h = full.h;
    const axis = (attr, prop, on, fill, size) => {
      if (!on) return;
      if (fill) { shown.setAttribute(attr, "fill"); shown.style.removeProperty(prop); } else { shown.removeAttribute(attr); shown.style.setProperty(prop, px(size)); }
    };
    axis("data-w", "width", wide, fillW, w);
    axis("data-h", "height", tall, fillH, h);
    // A picture or video by a side (Benjamin, 2026-12-03): it grows in proportion, the other axis back to Fit so it
    // follows the picture; with Shift only the side dragged changes and the picture fits inside (never stretched).
    const follow = !drag.free && k.length === 1 && !event.shiftKey;
    if (follow) {
      const [attr, prop] = wide ? AXES.h : AXES.w;
      shown.removeAttribute(attr);
      shown.style.removeProperty(prop);
    }
    drag.stackTo = { wide, tall, fillW, fillH, w, h, follow };
    redrawLive(shown);
    fillGuides(fillW ? (k.includes("w") ? full.left : full.right) : null, fillH ? (k.includes("n") ? full.top : full.bottom) : null);
    if (window.SlideShapes && !isLineSvg(shown)) window.SlideShapes.connect(section);
    place();
  }
  // Let go: the axes dragged written into the file, one step; the thing stays in the layout and selected.
  function stackDrop(done) {
    const to = done.stackTo;
    if (!to) return;
    const el = selected, changes = {};
    // (A table stops at what its rows and columns need: let go smaller, the size written is the one it has, so Size says the truth.)
    const table = kindOf(el) === "table" && liveOf(el) && liveOf(el).querySelector(":scope > table"), least = table && rectOf(table);
    if (least) { to.w = Math.max(to.w, Math.ceil(least.w)); to.h = Math.max(to.h, Math.ceil(least.h)); }
    if (to.wide) { if (to.fillW) el.setAttribute("data-w", "fill"); else el.removeAttribute("data-w"); changes.width = to.fillW ? null : px(to.w); }
    if (to.tall) { if (to.fillH) el.setAttribute("data-h", "fill"); else el.removeAttribute("data-h"); changes.height = to.fillH ? null : px(to.h); }
    if (to.follow) { const [attr, prop] = to.wide ? AXES.h : AXES.w; el.removeAttribute(attr); changes[prop] = null; }
    setStyle(el, changes);
    commit(true, [...source.querySelectorAll("*")].indexOf(el));
  }
  // A double click on a handle of an Auto thing: that axis (a corner: both) back to Fit, one step.
  function stackFit(k) {
    const el = selected;
    if (!stackable(el)) return;
    const changes = {};
    if (/[ew]/.test(k)) { el.removeAttribute("data-w"); changes.width = null; }
    if (/[ns]/.test(k)) { el.removeAttribute("data-h"); changes.height = null; }
    setStyle(el, changes);
    commit(true, [...source.querySelectorAll("*")].indexOf(el));
  }
  function stackSize(axis, mode) {
    const el = selected;
    if (!el || also.length || lifted(el) || !AXES[axis] || whenPictures(stackSize, arguments)) return;
    endText();
    const [attr, prop] = AXES[axis], shown = liveOf(el);
    const now = parseFloat(getComputedStyle(shown)[prop]) || (axis === "w" ? rectOf(shown).w : rectOf(shown).h);
    if (mode === "fill") el.setAttribute(attr, "fill"); else el.removeAttribute(attr);
    setStyle(el, { [prop]: mode === "fixed" ? px(now) : null });
    commit(true, [...source.querySelectorAll("*")].indexOf(el));
  }
  // An Auto thing and the arrow keys (docs/TEXT-AND-LAYOUT.md): it goes to the nearest of the layout's
  // places in that direction, the places a drag shows: one step earlier or later in its stack (↑ ↓), to
  // the other column (← →). Its line moves in the file; nothing is placed by hand. False when there is none.
  function stepInStack(dx, dy) {
    if (whenPictures(stepInStack, arguments)) return true;
    const shown = liveOf(selected), r = rectOf(shown), c = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
    // (In a slide with its areas, the arrows keep it in its own area: another area is a drag or Move to area.)
    const own = areaIn(shown);
    const ways = slotsFor(shown).filter((slot) => !slot.home && (!plan || !own || !slot.area || slot.area === own)).map((slot) => {
      const x = slot.r.x + slot.r.w / 2 - c.x, y = slot.r.y + slot.r.h / 2 - c.y;
      return { slot, along: x * dx + y * dy, across: Math.abs(x * dy) + Math.abs(y * dx) };
    }).filter((way) => way.along > 1).sort((a, b) => a.along + 2 * a.across - (b.along + 2 * b.across));
    if (!ways.length) return false;
    const { ref, area } = ways[0].slot;
    inRun("stack", () => commit(true, moveTo(selected, ref, area)));
    return true;
  }
  // A run of arrow presses is one step (Benjamin via RELAY, 2026-12-03): nudges of a thing placed by hand, or
  // moves of an Auto thing in its stack, on the same selection, with nothing else done between them and no
  // pause over a second, take the run's one step over again instead of adding one each; one Ctrl+Z puts it
  // back where the run began. The page shows each press. (The selection is told by its place in the slide's
  // list, since a move in the stack draws the slide anew; a step already saved stays, the run going on in a new one.)
  let running = null; // { kind, k (the selection's places after the last press), at (the step the run made), t (the last press) }
  const RUN = 1000;
  const chosenAt = () => [selected, ...also].map((one) => list.indexOf(one)).join();
  function inRun(kind, change) {
    const run = !!running && running.kind === kind && running.k === chosenAt() && running.at === at && Date.now() - running.t < RUN && at > 0 && savedAt !== at;
    if (run) at -= 1; // (the run's step is made again from the state before the run)
    const made = change();
    if (run && !made) {
      // Back where the run began: no step at all, the page drawn as it was then, the same things selected.
      history.splice(at + 1);
      const ks = [selected, ...also].map((one) => list.indexOf(one));
      show(history[at]);
      const back = ks.map((k) => list[k]).filter((one) => one && isObject(one));
      if (back.length) { select(back[0]); also = back.slice(1); place(); }
      refresh();
    }
    running = made ? { kind, k: chosenAt(), at, t: Date.now() } : null;
    return made;
  }
  // The arrows on what is placed by hand: one thing alone (taken out of the layout first, as before), or with several
  // selected each of them placed by hand, by the same step, as one step (a run of presses one step, inRun). With several,
  // what the layout places stays where it puts them (its arrows step one thing alone among its places: stepInStack), and
  // a member whose group is selected too moves with the group only.
  function nudge(dx, dy) {
    if (whenPictures(nudge, arguments)) return;
    const chosen = [selected, ...also].filter(Boolean);
    const moving = chosen.length === 1 ? chosen : chosen.filter((one) => lifted(one) && liveOf(one) && !chosen.some((other) => other !== one && other.contains(one)));
    if (!moving.length) { toast("The layout places these. Select one alone to move it among the layout's places, or make them Manual to move them by hand."); return; }
    if (chosen.length === 1) lift(selected);
    // (all measured before any moves: a moved thing may move what is measured from it)
    const plans = moving.map((one) => { const r = rectOf(liveOf(one)), o = originOf(one); return [one, { left: px(r.x - o.x + dx), top: px(r.y - o.y + dy) }]; });
    for (const [one, style] of plans) setStyle(one, style);
    inRun("nudge", () => commit(false));
    place();
    if (window.SlideAreas && window.SlideAreas.nudged) window.SlideAreas.nudged(); // (the distances to its neighbours, a moment)
  }
  // The things on the slide that can be chosen as a whole (Ctrl+A, drag-to-select).
  const things = () => [...content().children].filter((child) => isObject(child) && liveOf(child) && !child.matches("aside"));
  // What a click or a drag on the slide can take (the Layers list): not a locked thing, nor one hidden on the slide or
  // while editing; those are chosen from the list alone.
  const reachable = (one) => !one.hasAttribute("data-locked") && !one.hasAttribute("data-hidden") && !(liveOf(one) && liveOf(one).classList.contains("edit-unseen"));
  // Every thing on the slide chosen at once (Ctrl+A), to move, line up or delete together.
  function selectAll() {
    endText();
    const objects = things().filter(reachable);
    selected = objects[0] || null;
    also = objects.slice(1);
    place();
    refresh();
  }

  // ------------------------------------------------------------------ the clipboard
  // Cut, copy and paste of things on the slide, as in PowerPoint: the system's clipboard gets the
  // HTML and the text, and this browser keeps the elements themselves (localStorage), so that they
  // paste into another slide or another talk, also from the right-click menu.
  const CLIP = "slide-deck-clip";
  function clipOut(event, cut) {
    const chosen = [selected, ...also].filter(Boolean);
    if (!chosen.length) return false;
    endText();
    const html = chosen.map((one) => one.outerHTML);
    const text = chosen.map((one) => one.textContent.trim()).filter(Boolean).join("\n");
    // Where each was, for pasting (pasteNow): its box (as its left and top would say it), and an Auto thing's area and
    // place among the layout's things there. A thing whose picture has not arrived has no size yet: its box is marked
    // `unsized`, and a paste centres its copy once the copy's picture is here (pasteNow, payOwed).
    const boxes = chosen.map((one) => { const b = boxOfThing(one); return b && !arrivedIn(liveOf(one)) ? { ...b, unsized: true } : b; });
    const places = chosen.map(placeOfThing);
    window.SlideCore.local.set(CLIP, { html, text, slide: deck.slides[index].file, boxes, places }); // (only the system's clipboard, when it cannot be kept)
    if (event && event.clipboardData) {
      event.clipboardData.setData("text/html", html.join("\n"));
      event.clipboardData.setData("text/plain", text);
      event.preventDefault();
    } else if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    if (cut) remove();
    toast(`${cut ? "Cut" : "Copied"} ${chosen.length > 1 ? chosen.length + " things" : "it"}.`);
    return true;
  }
  const clipped = () => window.SlideCore.local.get(CLIP, null);
  // Pastes what was copied on a slide (pasteNow: where each copy goes; how.inPlace for Paste in place).
  // Copied from another slide, the files it names (a picture, a video) are copied into this
  // slide's folder first, renamed where this slide has another file of that name.
  function clipIn(how = {}) {
    const clip = clipped();
    if (!clip || !Array.isArray(clip.html) || !clip.html.length) return false;
    endText();
    const here = deck.slides[index].file;
    const named = new Set();
    for (const html of clip.html) window.SlideDeck.rewriteFiles(html, (value) => { if (window.SlideDeck.ownFile(value)) named.add(value); return null; });
    if (clip.slide && clip.slide !== here && named.size && !deck.slides[index].missing) {
      fetch("/api/copy-files", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ from: clip.slide, to: here, files: [...named] }) })
        .then((response) => response.json())
        .then((answer) => {
          if (answer.error) throw new Error(answer.error);
          const mapping = answer.files || {};
          if (deck.slides[index].file !== here) return; // moved on to another slide meanwhile
          pasteNow({ ...clip, html: clip.html.map((html) => window.SlideDeck.rewriteFiles(html, (value) => (mapping[value] && mapping[value] !== value ? mapping[value] : null))) }, how);
          const missing = [...named].filter((value) => !mapping[value]);
          if (missing.length) toast(`Pasted. ${missing.join(", ")} could not be found on the slide it came from.`, true);
        })
        .catch((error) => { pasteNow(clip, how); toast("Pasted, but its files could not be copied into this slide: " + error.message, true); });
      return true;
    }
    pasteNow(clip, how);
    return true;
  }
  // A copy keeps its original's mode (Benjamin, 2026-12-03), pasted or made with Ctrl+D. A Manual one: pasted, centred on
  // the pointer when it is over the slide and kept inside it (several keep their places to one another), otherwise a step
  // lower and to the right of the original, one step more at each paste (PowerPoint). An Auto one: pasted, into the layout
  // at the place nearest the pointer, as a drop there; otherwise right after its original in its area (on another slide,
  // at that area's end). Paste in place (how.inPlace): the original's very spot, or its area and place. One step, and
  // every copy selected, ready to move.
  const boxOfThing = (one) => { const shown = liveOf(one); if (!shown) return null; const r = rectOf(shown), o = originOf(one); return { x: r.x - o.x, y: r.y - o.y, w: r.w, h: r.h }; };
  const placeOfThing = (one) => (autoThing(one) ? { area: one.getAttribute("data-in-area"), nth: flowIn(one.getAttribute("data-in-area")).indexOf(one) } : null);
  // A copy's ids are dropped where the slide has them already (an id names one thing).
  const freshIds = (el) => { for (const one of [el, ...el.querySelectorAll("[id]")]) if (one.id && source.querySelector("#" + CSS.escape(one.id))) one.removeAttribute("id"); };
  // A thing placed by hand moved by (dx, dy): its left and top in px.
  const shiftBy = (el, dx, dy) => {
    if (!dx && !dy) return;
    el.setAttribute("style", (el.getAttribute("style") || "").replace(/(^|;)(\s*)(left|top)\s*:\s*(-?[\d.]+)px/g,
      (m, start, space, side, n) => `${start}${space}${side}:${Math.round(Number(n) + (side === "left" ? dx : dy))}px`));
  };
  const beforeNotes = (el) => { const notes = [...content().children].find(isNotes); if (notes) notes.before(el); else content().append(el); };
  // The area an Auto copy goes into on this slide: its original's when this slide has it, else the first under the title.
  function copyArea(area) {
    if (!plan) return null;
    if (plan.some((a) => a.name === area)) return area;
    return mainArea(plan, planLayout());
  }
  // Auto copies into the source, each { el, area, nth } (nth: its original's place among the layout's things in its area).
  // Those of one area stay together, in order: Paste in place before the thing at the first original's place; on the
  // original's slide right after the last original; on another slide at the area's end.
  function putAutos(items, how) {
    const groups = new Map();
    for (const it of items) {
      const area = copyArea(it.area);
      if (!groups.has(area)) groups.set(area, []);
      groups.get(area).push(it);
    }
    for (const [area, group] of groups) {
      const mates = flowIn(area), nths = group.map((it) => (it.nth >= 0 ? it.nth : mates.length));
      let tail = null, first = null;
      if (how.inPlace) first = mates[Math.min(...nths)] || null;
      if (!first) tail = (how.same ? mates[Math.max(...nths)] : null) || mates[mates.length - 1] || null;
      for (const it of group) {
        if (area) it.el.setAttribute("data-in-area", area); else it.el.removeAttribute("data-in-area");
        if (tail) tail.after(it.el); else if (first) first.before(it.el); else beforeNotes(it.el);
        tail = it.el;
      }
    }
  }
  // The copies, in the source now, made one step: an Auto one then moved to the layout's place nearest `where` (the
  // others of them after it), in the same step; every copy selected. Returns them.
  function landCopies(els, where) {
    let numbers = els.map((el) => [...source.querySelectorAll("*")].indexOf(el));
    commit(true, numbers[0]);
    numbers = numbers.map(commit.renumber); // (moved if layer reordered)
    const autos = numbers.map((n) => list[n]).filter((el) => el && autoThing(el));
    if (where && autos.length && flowing(autos[0])) {
      const areas = areasNow(true), slot = placeAt(slotsFor(liveOf(autos[0])), where, areas);
      if (slot && !slot.home) {
        moveTo(autos[0], slot.ref, slot.area);
        let tail = autos[0];
        for (const el of autos.slice(1)) { if (plan && slot.area) el.setAttribute("data-in-area", slot.area); tail.after(el); tail = el; }
        const all = [...source.querySelectorAll("*")], now = numbers.map((n) => all.indexOf(list[n]));
        history[at] = fileText(); // (one step with the paste)
        show(history[at]);
        numbers = now;
      }
    }
    const now = numbers.map((n) => list[n]).filter((el) => el && isObject(el));
    if (now.length) { selected = now[0]; also = now.slice(1); place(); refresh(); }
    return now;
  }
  function pasteNow(clip, how = {}) {
    const here = deck.slides[index].file, same = clip.slide === here;
    const kept = clipped();
    const where = how.inPlace ? null : hover;
    // Pastes in a row onto one slide (at one pointer spot, or without the pointer): each a step further, so copies never
    // hide each other, nor the original when the pointer is on it.
    const last = kept && kept.pasted && kept.pasted.slide === here ? kept.pasted : null;
    const near = (a, b) => (!a && !b) || (!!a && !!b && Math.abs(a.x - b.x) < 3 && Math.abs(a.y - b.y) < 3);
    const times = last && near(last.where, where) ? last.times : 0;
    const made = [];
    clip.html.forEach((html, i) => {
      const first = parse(html).firstElementChild, el = first && asThing(first); // (a copy is a new thing: in its wrapper)
      if (!el) return;
      freshIds(el);
      made.push({ el, manual: HAND.test(el.getAttribute("style") || ""), box: (clip.boxes || [])[i], place: (clip.places || [])[i] });
    });
    if (!made.length) return;
    const hand = made.filter((m) => m.manual);
    let centring = null; // (a copy whose picture had not arrived when it was copied: centred once the copy's is here)
    if (hand.length) {
      let dx = 20 * (times + 1), dy = dx; // (a step further at each paste onto the same slide: copies never hide each other)
      if (how.inPlace) dx = dy = 0;
      else if (where && hand.every((m) => m.box)) {
        [dx, dy] = pasteShift(hand.map((m) => m.box), where, same, times);
        if (hand.some((m) => m.box.unsized)) centring = { boxes: hand.map((m) => m.box), where, same, times, dx, dy };
      }
      if (kept && !how.inPlace) window.SlideCore.local.set(CLIP, { ...kept, pasted: { slide: here, times: times + 1, where } }); // (the same spot again, when it cannot be kept)
      for (const m of hand) { shiftBy(m.el, dx, dy); beforeNotes(m.el); }
    }
    putAutos(made.filter((m) => !m.manual).map((m) => ({ el: m.el, area: m.place ? m.place.area : m.el.getAttribute("data-in-area"), nth: (same || how.inPlace) && m.place ? m.place.nth : -1 })), { inPlace: how.inPlace, same });
    const copies = landCopies(made.map((m) => m.el), where);
    if (!centring || copies.length !== made.length) return;
    // (The copies by their places in the slide's list: the page may be drawn anew before their pictures come.)
    centring.numbers = copies.filter((one, i) => made[i].manual).map((one) => list.indexOf(one));
    if (arrived()) { if (centrePaste(centring)) { history[at] = fileText(); place(); refresh(); } return; }
    if (!owed || owed.text !== history[at]) owed = { text: history[at], hand: [] };
    owed.paste = centring;
  }
  // How far pasted things placed by hand move from their originals' boxes to stand centred on the pointer (`where`),
  // together and kept inside the slide; `times` pastes onto this spot before, a step further each.
  function pasteShift(boxes, where, same, times) {
    const x0 = Math.min(...boxes.map((b) => b.x)), y0 = Math.min(...boxes.map((b) => b.y));
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)), y1 = Math.max(...boxes.map((b) => b.y + b.h));
    const fit = (p, size, room) => Math.max(0, Math.min(room - size, p - size / 2));
    let dx = Math.round(fit(where.x, x1 - x0, W) - x0), dy = Math.round(fit(where.y, y1 - y0, H) - y0);
    // (Right over the original, or nearly: Firefox gives the pointer in whole px, so a copy centred on it lands a
    // px or two off the original and would all but hide it; such a copy goes a step from the original instead.)
    const onto = same && Math.abs(dx) < 6 && Math.abs(dy) < 6 ? 1 : 0;
    if (onto) dx = dy = 0;
    return [dx + 20 * (times + onto), dy + 20 * (times + onto)];
  }
  // A paste of things copied before their picture arrived (their boxes of no size), once the copies' pictures are here:
  // the shift worked out again with the copies' real sizes, and the copies moved by the difference. True when moved.
  function centrePaste(c) {
    const els = c.numbers.map((n) => list[n]);
    if (els.some((one) => !one || !lifted(one) || !liveOf(one))) return false;
    const boxes = c.boxes.map((b, i) => { const r = rectOf(liveOf(els[i])); return { ...b, w: r.w, h: r.h }; });
    const [dx, dy] = pasteShift(boxes, c.where, c.same, c.times);
    if (dx === c.dx && dy === c.dy) return false;
    for (const one of els) { shiftBy(one, dx - c.dx, dy - c.dy); setStyle(one, { left: styleOf(one, "left"), top: styleOf(one, "top") }); } // (the page's copy too)
    return true;
  }
  // Ctrl+D (Edit → Duplicate): a copy of each selected thing by the same rule, without the pointer: an Auto one right
  // after its original, a Manual one a step lower and to the right. The step is PowerPoint's: move the first duplicate
  // where the next should go and Ctrl+D again repeats that move, from the copy. One Ctrl+Z each.
  let dup = null; // the last Ctrl+D: { slide, numbers (its copies), from (their originals' boxes), text (the step made) }
  function duplicate() {
    const chosen = [selected, ...also].filter(Boolean);
    if (!chosen.length) return [];
    endText();
    const numbers = chosen.map((one) => list.indexOf(one)), from = chosen.map(boxOfThing);
    let step = { dx: 24, dy: 24 };
    const again = dup && dup.slide === index && history.includes(dup.text) && dup.numbers.length === numbers.length && dup.numbers.every((n, i) => n === numbers[i]);
    if (again && from[0] && dup.from[0]) step = { dx: Math.round(from[0].x - dup.from[0].x), dy: Math.round(from[0].y - dup.from[0].y) };
    const items = chosen.map((one) => { const el = asThing(one.cloneNode(true)); freshIds(el); return { one, el, place: placeOfThing(one) }; });
    for (const it of items) {
      if (it.place) continue;
      if (lifted(it.one)) { shiftBy(it.el, step.dx, step.dy); rising.add(it.el); } // (on top of everything, as in PowerPoint)
      it.one.after(it.el);
    }
    putAutos(items.filter((it) => it.place).map((it) => ({ el: it.el, area: it.place.area, nth: it.place.nth })), { same: true });
    const now = landCopies(items.map((it) => it.el), null);
    dup = { slide: index, numbers: now.map((el) => list.indexOf(el)), from, text: history[at] };
    return now;
  }
  // Edit → Paste in place: what was copied on a slide, at its original's very spot (Manual) or its area and place (Auto),
  // on this slide or another. Only what this browser kept from a slide: the system's clipboard has no places.
  function pasteInPlace() {
    if (!clipped()) { toast("Copy something on a slide first: Paste in place puts the copy where the original is."); return; }
    clipIn({ inPlace: true });
  }
  // Edit → Paste and the right-click menu's Paste: the system's clipboard is read (text, HTML and a
  // picture, also from another app) and pasted as Ctrl+V pastes it; what this browser kept from a slide
  // is pasted when the browser does not let the page read the clipboard.
  async function pasteFromMenu() {
    const data = new DataTransfer();
    let read = false;
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) throw new Error("no read");
      for (const item of await navigator.clipboard.read()) {
        for (const type of item.types) {
          const blob = await item.getType(type);
          if (/^(image|video)\//.test(type)) data.items.add(new File([blob], "pasted." + type.split("/")[1].replace("jpeg", "jpg").replace(/\+.*/, ""), { type }));
          else if (type === "text/plain" || type === "text/html") data.setData(type, await blob.text());
        }
      }
      read = true;
    } catch (error) {
      try { const text = await navigator.clipboard.readText(); data.setData("text/plain", text); read = true; } catch (again) { /* below */ }
    }
    if (!read) {
      if (clipped()) { clipIn(); return; }
      toast("The browser did not let the page read the clipboard: press Ctrl+V instead.", true);
      return;
    }
    if (!data.getData("text/plain") && !data.getData("text/html") && !data.files.length) {
      if (clipped()) clipIn(); else toast("The clipboard is empty.");
      return;
    }
    const target = editing ? (document.activeElement && editing.live.contains(document.activeElement) ? document.activeElement : editing.live) : document.body;
    target.dispatchEvent(window.SlideCore.pasteEvent(data)); // (its data kept in Firefox too)
  }
  const clipFor = (event) => on && focusNow === "slide" && !viewing && !ui.answer && !editing
    && !(event.target && event.target.closest && event.target.closest("input, textarea, select, [contenteditable='true'], .ws-ui, .edit-ui, .prefs-pop, .edit-code"));
  function copyEvent(event) { if (clipFor(event)) clipOut(event, false); }
  function cutEvent(event) { if (clipFor(event)) clipOut(event, true); }

  // ------------------------------------------------------------------ the right-click menu on the slide
  // The menus themselves are contextmenu.js's; here, what the click is on. On a thing: it is selected (a line by
  // its stroke) and its menu opens; on the slide's background or the room around it, the slide's menu; while
  // typing, the typing menu. Shift+right-click always gives the browser's own menu (spelling, Inspect).
  function contextMenu(event) {
    if (!on || viewing || ui.answer || !section || event.shiftKey || !window.SlideContext) return;
    const t = event.target;
    if (!t || !t.closest || t.closest(".edit-ui, .ws-ui, .mb-menu, .tb-menu, input, textarea, select, .edit-notes, .edit-code")) return;
    const onSlide = section.contains(t);
    // (The room around the slide is reveal's own element or the page's body behind it.)
    if (!onSlide && !t.closest(".reveal") && t !== document.body) return;
    if (focusNow !== "slide") return; // (the Slide notes view: the slide there is a picture of it)
    event.preventDefault();
    const x = event.clientX, y = event.clientY;
    if (editing && editing.live.contains(t)) { window.SlideContext.typing(x, y, t); return; }
    const el = onSlide ? outer(lineNear(point(event))) || objectAt(t) : null;
    if (!el || (el !== selected && !also.includes(el))) { endText(); select(el); refresh(); }
    window.SlideContext.open(x, y, t);
  }
  // The slide's areas as a menu for one thing, its own greyed.
  function areaChoices(one) {
    const own = lifted(one) ? null : one.getAttribute("data-in-area");
    return [...plan].sort((a, b) => a.name - b.name).map((a) => ({ id: "area-" + a.name, label: `Area ${a.name}` + (a.name === own ? " (here now)" : ""), enabled: a.name !== own,
      tip: a.name === own ? "It is in this area" : "", run: () => moveToArea(one, a.name) }));
  }
  // Into the area named, last among its things; a thing placed by hand goes back into the layout. One step.
  function moveToArea(one, name) {
    endText();
    const slide = sectionIn(source);
    if (!slide || one.parentElement !== slide) return;
    if (lifted(one)) setStyle(one, unplaced(one));
    const mates = [...slide.children].filter((c) => c !== one && !outsideAreas(c) && c.getAttribute("data-in-area") === name);
    if (mates.length) mates[mates.length - 1].after(one);
    one.setAttribute("data-in-area", name);
    commit(true, [...source.querySelectorAll("*")].indexOf(one));
  }
  function resetPlace() {
    setStyle(selected, unplaced(selected));
    commit(false);
    place();
  }
  // A new thing, or several, as one step after what is on the slide, and selected: the first is what is returned. They go
  // before the speaker notes, so that the notes stay the file's last lines.
  // Where: in the first empty area of the slide's layout; with none, by hand where it lands (byHand). One that has a place of
  // its own in its style (drawn, dropped at a spot) stays there.
  // `flow`: text that belongs in the slide's text (a citation on a line of its own, pasted paragraphs), never placed by hand.
  function insert(what, flow) {
    endText();
    const els = [].concat(what).map(asThing); // (every new thing a wrapper from the start, as the type of what it holds: slidetext.js)
    const notes = [...content().children].find((child) => child.matches("aside.lecture-notes, aside.notes"));
    const home = els.some(outsideAreas) ? null : areaForNew(flow || !newByHand());
    let last = home && lastUpTo(home.area);
    for (const el of els) {
      if (home) el.setAttribute("data-in-area", home.area);
      if (last) last.after(el); else if (notes) notes.before(el); else content().append(el);
      if (home) last = el;
    }
    const numbers = els.map((el) => [...source.querySelectorAll("*")].indexOf(el));
    commit(true, numbers[0]);
    numbers.splice(0, numbers.length, ...numbers.map(commit.renumber)); // (moved if layer reordered)
    if (!flow && !(home && home.empty)) byHand(numbers); // (their numbers change if they went in front: layer)
    const made = numbers.map((n) => list[n]).filter(Boolean);
    select(made[0] || null);
    if (made.length > 1) { also = made.slice(1); place(); refresh(); }
    return made[0] || null;
  }
  // New things (inserted or pasted) are placed by hand where they land (Benjamin, 2026-12-03; Preferences →
  // New things are): each one the layout placed is lifted at that spot, in the same step as its coming in.
  const newByHand = () => window.SlideCore.pref("editor.new-things", "manual") !== "auto";
  // The room a list's bullets stand in, its margin, which a list placed by hand does not have: its box starts that much in.
  const bulletRoom = (shown) => { const one = inner(shown); return one && one !== shown && /^(ul|ol)$/.test(one.localName) ? parseFloat(getComputedStyle(one).marginLeft) || 0 : 0; };
  // The place and width a new thing keeps, placed by hand where the layout has it: as when it is dragged out of the layout
  // (liftedStyle), a picture never larger than it is, anything else as wide as what it holds, that thing's own edges with
  // it (the wrapper itself, a block, is as wide as the slide's body, where a slide link's figure or a table is narrower).
  function newStyle(el) {
    const style = liftedStyle(el), shown = liveOf(el), held = inner(shown);
    if (held.localName === "img" && held.naturalWidth && parseFloat(style.width) > held.naturalWidth) {
      const less = parseFloat(style.width) - held.naturalWidth;
      Object.assign(style, { left: px(parseFloat(style.left) + less / 2), top: px(parseFloat(style.top) + less / 2 * held.naturalHeight / held.naturalWidth), width: px(held.naturalWidth) });
    }
    if (isMedia(el)) return style;
    const cs = getComputedStyle(held), n = (name) => parseFloat(cs[name]) || 0;
    const edges = cs.boxSizing === "border-box" ? 0 : n("paddingLeft") + n("paddingRight") + n("borderLeftWidth") + n("borderRightWidth");
    if (n("width")) style.width = pxUp(n("width") + edges);
    style.left = px(parseFloat(style.left) + bulletRoom(shown));
    return style;
  }
  // Two things inserted one after another would both land where the layout's next thing goes, the second hiding the first:
  // it goes right under one that is placed by hand at that spot already, or with no room there a step aside.
  function offOthers(style, h, others) {
    for (let k = 0; k < 20; k++) {
      const x = parseFloat(style.left), y = parseFloat(style.top), on = others.find((r) => Math.abs(r.x - x) < 12 && Math.abs(r.y - y) < 12);
      if (!on) return style;
      const under = on.y + on.h + 16;
      if (under + h <= H) style.top = px(under); else Object.assign(style, { left: px(x + 24), top: px(y + 24) });
    }
    return style;
  }
  function byHand(numbers) {
    if (!newByHand()) return;
    const els = numbers.map((n) => list[n]).filter((el) => el && el.parentNode === content() && isObject(el) && !lifted(el) && liveOf(el)
      && liveOf(el).parentElement && liveOf(el).parentElement.matches(".slide-body, .deck-area"));
    if (!els.length) return;
    // (Not before the slide's pictures have arrived, which may move where the layout puts them: until then they stay
    // the layout's, and are placed by hand in this same step when the pictures are here: payOwed.)
    if (!arrived()) {
      if (!owed || owed.text !== history[at]) owed = { text: history[at], hand: [] };
      owed.hand.push(...els.map((el) => list.indexOf(el)));
      return;
    }
    // (all measured before any is lifted: lifting one out of the layout moves the next)
    const others = [...content().children].filter((c) => isObject(c) && lifted(c) && liveOf(c)).map((c) => rectOf(liveOf(c)));
    const plans = els.map((el) => [el, offOthers(newStyle(el), rectOf(liveOf(el)).h, others)]);
    const boxed = els.some((el) => liveOf(el).parentElement.matches(".deck-area")); // (out of its area's box on the page too: drawn anew)
    for (const [el, style] of plans) { setStyle(el, style); rising.add(el); }
    // Placed by hand, they go in front (last in the file) of what was placed by hand before them (layer): the
    // page drawn anew, and the caller's numbers made the new places of the same things. (While text is typed, as when
    // payOwed places them, the page is not drawn anew: they go in front at the next step, which keeps rising.)
    if (!editing && (layer() || boxed)) {
      const all = [...source.querySelectorAll("*")], now = numbers.map((n) => all.indexOf(list[n]));
      history[at] = fileText();
      show(history[at]);
      numbers.splice(0, numbers.length, ...now);
      if (list[now[0]] && isObject(thingOf(list[now[0]]))) select(thingOf(list[now[0]]));
    } else history[at] = fileText();
    place();
    refresh();
  }
  const spot = (width, height, where) => ({
    left: px(Math.max(0, Math.min(W - width, where ? where.x - width / 2 : (W - width) / 2))),
    top: px(Math.max(0, Math.min(H - height, where ? where.y - height / 2 : (H - height) / 2))),
    width: px(width),
  });
  const placed = (el, width, height, where) => {
    const s = spot(width, height, where);
    el.setAttribute("style", `position:absolute; left:${s.left}; top:${s.top}; width:${s.width}`);
    return el;
  };

  // A new text box, typed in at once: with its corner at `corner` (the insert popup's spot), else placed by hand where the
  // layout would have put it (insert, byHand; Preferences → New things are).
  function addText(corner) {
    const { make, size } = window.SlideTools.type("text"), el = make();
    if (corner) el.setAttribute("style", `position:absolute; left:${px(Math.max(0, Math.min(W - size.w, corner.x)))}; top:${px(Math.max(0, Math.min(H - 60, corner.y)))}; width:${size.w}px`);
    else if (newByHand() && !areaForNew()) el.setAttribute("style", `width:${size.w}px`);
    const made = insert(el);
    if (made) { const shown = inner(liveOf(made)); startText(shown); getSelection().selectAllChildren(shown); } // (the words in their wrapper)
  }

  // ------------------------------------------------------------------ the slide's name (docs/PLAN-0.5.md, "A slide's id is its folder, its name is its own")
  // One row straight over the slide (Benjamin's mockup, 2026-12-09): the header's edge button on its left (footer.js), the
  // slide's name centred over the slide and typed in place (the id, once at its right, is under the slide with the slide's
  // folder since 2026-12-28: footer.js place). The name is data-name on the slide's <section>, beside its id: not slide content, so nothing about the
  // headings changes, and nothing moves. Without one the field shows in grey italics what the slide is called
  // everywhere else, its heading (or its first words), "Untitled" when it has no words; it is a placeholder only: nothing is
  // written, a click starts with an empty field, and clearing the field takes data-name away. Too long for
  // its room, it is cut with an ellipsis, the whole name its tooltip. Enter or leaving the field keeps what was typed, one
  // step; Esc puts it back (the Esc order: an unfinished edit first).
  function nameField() {
    // (A text that wraps: plain text typed in place, never markup; Enter keeps it, as a field's would.)
    const field = el("div", { className: "edit-name", spellcheck: false, role: "textbox", "aria-label": "The slide's name", "data-placeholder": "Untitled" });
    field.setAttribute("contenteditable", "plaintext-only");
    const id = el("span", { className: "edit-name-id" });
    ui.nameBar = el("div", { className: "edit-name-bar" }, el("span"), field, id);
    document.body.append(ui.nameBar);
    field.addEventListener("input", () => { if (!field.textContent) field.replaceChildren(); sizeName(); refitName(); });
    field.addEventListener("focus", () => { field.dataset.was = field.textContent; field.title = ""; refitName(); });
    field.addEventListener("keydown", (event) => {
      if (event.key === "Enter") { event.preventDefault(); field.blur(); }
      else if (event.key === "Escape") { event.preventDefault(); field.textContent = field.dataset.was || ""; field.dataset.cancel = "1"; field.blur(); }
    });
    field.addEventListener("blur", () => {
      if (field.dataset.cancel) delete field.dataset.cancel; else setName(field.textContent);
      showName(true);
    });
    if (ui.namePlace) placeName(ui.namePlace);
  }
  // Written through the editor's own save, as every other attribute of the <section> is (one step, Ctrl+Z takes it
  // back), with what /api/name-slide writes: whitespace collapsed, data-name right after the id, at most 200 letters.
  // (The route, POST /api/name-slide {slide, name}, is for the library's Rename: the editor holds the slide's text, and
  // its save would write an older name back over the route's.)
  function setName(value) {
    const slide = on && source && sectionIn(source);
    if (!slide) return;
    const name = String(value || "").replace(/\s+/g, " ").trim();
    if (name.length > 200) { toast("A slide's name is at most 200 letters long; this one is " + name.length + ".", true); showName(true); return; }
    if (window.SlideCore.slideName(slide.outerHTML) === name) return;
    endText();
    if (!name) slide.removeAttribute("data-name");
    else {
      // (data-name right after the id on the tag: the attributes after it taken off and put back after it)
      const after = [...slide.attributes].filter((a) => a.name !== "id" && a.name !== "data-name").map((a) => [a.name, a.value]);
      for (const [n] of after) slide.removeAttribute(n);
      slide.setAttribute("data-name", name);
      for (const [n, v] of after) slide.setAttribute(n, v);
    }
    commit(false);
    refresh();
  }
  // What the slide is called without a name of its own, and why; a heading being typed counts as it is on the page.
  function calledWithout(slide) {
    let text = slide.outerHTML;
    if (editing && slide.contains(editing.source)) {
      const copy = slide.cloneNode(true), k = [...slide.querySelectorAll("*")].indexOf(editing.source), one = k >= 0 && copy.querySelectorAll("*")[k];
      if (one) {
        one.innerHTML = editing.live.innerHTML;
        if (!editing.live.hasAttribute("data-placeholder")) one.removeAttribute("data-placeholder");
        text = copy.outerHTML;
      }
    }
    const [words, from] = window.SlideCore.slideStandInOf(text);
    return from === "heading" ? [words, "Named after its heading. Type to give it a name of its own."]
      : from ? [words, "Named after its first words. Type to give it a name of its own."] : [words, "Type to give the slide a name."];
  }
  const OWN_NAME = "Clear to use the heading again.";
  // What the row shows: the name (without one, greyed, what stands for it) and the id. A name longer than the room wraps, at most
  // NAME_LINES lines while it is not typed in (then an ellipsis, the whole name its tooltip), all of it while typed in.
  const NAME_LINES = 3;
  function showName(again) {
    if (!ui.nameBar) nameField();
    const field = ui.nameBar.querySelector(".edit-name"), slide = on && source && sectionIn(source);
    ui.nameBar.hidden = !slide;
    if (!slide) return;
    const name = window.SlideCore.slideName(slide.outerHTML);
    if (again || document.activeElement !== field) field.textContent = name;
    const [words, why] = calledWithout(slide);
    field.dataset.placeholder = words;
    field.dataset.why = name ? OWN_NAME : why;
    // (The id is under the slide now, with its folder: footer.js place. The row's right side stays, empty, for the centring.)
    sizeName();
    refitName();
  }
  // The field as wide as its words (or "Untitled") and a little, at most the room between the header's button and the
  // id, the rest of the row letting the pointer through; the sides as wide as the wider of them, so that the name stays
  // centred over the slide.
  function sizeName() {
    if (!ui.nameBar) return;
    const field = ui.nameBar.querySelector(".edit-name"), id = ui.nameBar.querySelector(".edit-name-id");
    const head = [...document.querySelectorAll(".ft-edges .ft-edge")].reduce((w, e) => Math.max(w, e.offsetWidth), 0) || 90;
    ui.nameBar.style.setProperty("--name-side", Math.ceil(Math.max(head, id.offsetWidth)) + 8 + "px");
    const probe = sizeName.probe || (sizeName.probe = el("span", { className: "edit-name-probe" }));
    if (!probe.isConnected) ui.nameBar.append(probe);
    probe.textContent = field.textContent || field.dataset.placeholder;
    field.style.width = Math.ceil(probe.getBoundingClientRect().width + nameEdges(field)) + 2 + "px";
    const editing = document.activeElement === field, lines = nameLines(ui.namePlace ? ui.namePlace.width : 0);
    const most = ui.namePlace && ui.namePlace.pinned ? 1 : NAME_LINES;
    const whole = field.textContent ? lines > most && field.textContent : field.scrollWidth > field.clientWidth + 1 && field.dataset.placeholder; // (cut: all of it in the tooltip too)
    field.title = editing ? "" : (whole ? whole + "\n" : "") + (field.dataset.why || "");
  }
  const nameEdges = (field) => { const cs = getComputedStyle(field); return ["paddingLeft", "paddingRight", "borderLeftWidth", "borderRightWidth"].reduce((n, p) => n + (parseFloat(cs[p]) || 0), 0); };
  // The lines the name takes in a row over a slide `width` px wide (all of them: the clamp is nameExtra's).
  function nameLines(width) {
    if (!ui.nameBar || ui.nameBar.hidden || !width) return 1;
    if (!ui.nameBar.querySelector(".edit-name").textContent) return 1; // (what stands for a name is one line, cut with an ellipsis)
    const field = ui.nameBar.querySelector(".edit-name");
    const side = parseFloat(ui.nameBar.style.getPropertyValue("--name-side")) || 100;
    const probe = nameLines.probe || (nameLines.probe = el("div", { className: "edit-name-lines" }));
    if (!probe.isConnected) ui.nameBar.append(probe);
    probe.style.width = Math.max(1, width - 2 * side - nameEdges(field)) + "px";
    probe.textContent = field.textContent || field.dataset.placeholder;
    const line = parseFloat(getComputedStyle(probe).lineHeight) || 18;
    return Math.max(1, Math.round(probe.scrollHeight / line));
  }
  // For workspace.js's fit(): how much taller than one line the row is for a slide `width` px wide (lines past the first,
  // at most NAME_LINES while not typed in), in px.
  function nameExtra(width) {
    if (!ui.nameBar || ui.nameBar.hidden) return 0;
    const field = ui.nameBar.querySelector(".edit-name"), editing = document.activeElement === field;
    const lines = Math.min(nameLines(width), editing ? Infinity : NAME_LINES);
    const line = parseFloat(getComputedStyle(field).lineHeight) || 18;
    return Math.round((lines - 1) * line);
  }
  // The row laid out again (workspace.js's fit()) when the name's lines changed: typed, shown for another slide, typing begun or ended.
  function refitName() {
    const at = ui.namePlace;
    if (at && !at.room && nameExtra(at.width) !== (at.want || 0) && window.SlideWorkspace && window.SlideWorkspace.fit) window.SlideWorkspace.fit();
  }
  // Where it goes, from workspace.js's fit(): the row over the slide's top edge, as wide as the slide; `extra` the height of
  // the name's lines over its last (the name grows upward; its last line, the header's button and the id stay next to the slide).
  function placeName(at) {
    ui.namePlace = at;
    if (!ui.nameBar) return;
    Object.assign(ui.nameBar.style, { left: at.left + "px", top: at.top + "px", width: at.width + "px", height: at.height + "px" });
    ui.nameBar.classList.toggle("pinned", !!at.pinned); // (one line: at the room's top with the slide's top edge scrolled out of view, or zoomed with too little room over the slide)
    document.dispatchEvent(new Event("edit-name-placed"));
    sizeName();
  }

  async function upload(blob, name) {
    // A picture goes into the slide's own folder, so that every talk using the slide finds it, and it moves with the slide.
    const response = await fetch(`/api/upload-asset?slide=${encodeURIComponent(deck.slides[index].file)}&name=${encodeURIComponent(name)}`, {
      method: "POST", headers: { "X-Slide-Deck": "1", "Content-Type": blob.type || "application/octet-stream" }, body: blob,
    });
    const answer = await response.json();
    if (!response.ok) throw new Error(answer.error || response.statusText);
    return answer.path;
  }
  // What a file is by its type, or by its name's ending where the browser gives no type (an .opus, a .flac): image,
  // video, audio, or "" for none of them (deck.ASSET_KINDS on the server says which are stored).
  const SOUND_ENDINGS = /\.(mp3|m4a|wav|ogg|oga|opus|aac|flac)$/i;
  const AUDIO_ACCEPT = "audio/*,.mp3,.m4a,.wav,.ogg,.oga,.opus,.aac,.flac";
  function kindOfFile(blob) {
    const kind = (blob.type || "").split("/")[0];
    if (kind === "image" || kind === "video" || kind === "audio") return kind === "video" && SOUND_ENDINGS.test(blob.name || "") ? "audio" : kind;
    return SOUND_ENDINGS.test(blob.name || "") ? "audio" : "";
  }
  // A file from the picker, a drop or the clipboard becomes a picture, a video or a sound on the slide.
  // An empty text placeholder of the slide's body ("Click to add text", a list of only placeholders), never
  // the title: a picture or video put on the slide takes its place, as PowerPoint's content placeholder does.
  function emptyBody() {
    return [...content().children].find((thing) => { const el = inner(thing); return !/^h\d$/.test(el.localName) && !thing.matches("aside, [data-meta]") && !thing.hasAttribute("style")
      && (el.hasAttribute("data-placeholder") ? el.localName === "p" : el.children.length > 0 && /^(ul|ol)$/.test(el.localName) && [...el.children].every((kid) => kid.hasAttribute("data-placeholder"))); });
  }
  function intoBody(el) {
    const body = emptyBody();
    if (!body) return null;
    endText();
    el = asThing(el);
    if (body.hasAttribute("data-in-area")) el.setAttribute("data-in-area", body.getAttribute("data-in-area")); // (in its area, not the first one: the title's)
    body.replaceWith(el);
    const number = [...source.querySelectorAll("*")].indexOf(el);
    commit(true, number);
    return list[number] || null;
  }
  async function addFile(blob, where) {
    const kind = kindOfFile(blob);
    if (!kind) { toast("Only pictures, videos and sounds can be put on a slide.", true); return; }
    const now = new Date(), two = (n) => String(n).padStart(2, "0");
    const stamp = `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
    const ending = { "image/jpeg": "jpg", "image/svg+xml": "svg", "video/quicktime": "mov", "audio/mpeg": "mp3", "audio/mp4": "m4a", "audio/x-m4a": "m4a",
      "audio/x-wav": "wav", "audio/wave": "wav", "audio/x-flac": "flac" }[blob.type] || (blob.type || "").split("/")[1] || "png";
    const name = blob.name && blob.name !== "image.png" ? blob.name : `pasted-${stamp}.${ending}`;
    try {
      const path = await upload(blob, name);
      if (kind === "audio") {
        // A sound is its player, placed by hand (as the importer writes one: 300 × the player's height), selected, one step;
        // in an empty area, or with Preferences → New things are: Auto, it is the layout's, unless it was dropped at a spot by hand.
        const { make, size } = window.SlideTools.type("audio");
        insert((where && where.manual) || (newByHand() && !areaForNew()) ? placed(make(path), size.w, size.h, where) : make(path));
        return;
      }
      if (kind === "video") {
        const { make, size } = window.SlideTools.type("video"), el = make(path);
        settleIn(where && where.manual ? insert(placed(el, size.w, size.h, where)) : intoBody(el) || insert(where && newByHand() && !areaForNew() ? placed(el, size.w, size.h, where) : el), where);
        return;
      }
      const picture = new Image();
      picture.src = `${folderUrl()}${path}`;
      await picture.decode().catch(() => {});
      // An empty picture placeholder of the layout ("Click to add picture") takes it, as in PowerPoint:
      // the one clicked, else the first on the slide.
      const slot = !(where && where.manual) && ((ui.forSlot && source.contains(ui.forSlot) && ui.forSlot) || source.querySelector("img[data-placeholder]"));
      ui.forSlot = null;
      if (slot) {
        slot.setAttribute("src", path);
        slot.removeAttribute("data-placeholder");
        if (!slot.hasAttribute("alt")) slot.setAttribute("alt", "");
        host.commitSelect(slot);
        if (window.SlideCrop.isLarge(picture, blob.size, blob.type)) window.SlideCrop.offerShrink(path, picture, blob.size); // (large pictures: crop.js)
        return;
      }
      const { make, size } = window.SlideTools.type("picture"), el = make(path), most = size.w;
      const width = Math.min(picture.naturalWidth || most, most, picture.naturalWidth ? most * picture.naturalWidth / picture.naturalHeight : most); // (at most so much either way)
      const height = picture.naturalWidth ? width * picture.naturalHeight / picture.naturalWidth : size.h;
      settleIn(where && where.manual ? insert(placed(el, width, height, where)) : intoBody(el) || insert(where && newByHand() && !areaForNew() ? placed(el, width, height, where) : el), where);
      if (window.SlideCrop.isLarge(picture, blob.size, blob.type)) window.SlideCrop.offerShrink(path, picture, blob.size);
    } catch (error) {
      toast("Not added: " + error.message, true);
    }
  }
  // Several files at once, one after another: each its own step, a little below and beside the one before where they were dropped.
  async function addFiles(files, where) {
    let k = 0;
    for (const file of files) { await addFile(file, where ? { ...where, x: where.x + 24 * k, y: where.y + 24 * k } : where); k += 1; }
  }
  function addYouTube(address, start) {
    if (!/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)[\w-]{11}|^\s*[\w-]{11}\s*$/.test(address)) {
      toast("That is not a YouTube address.", true);
      return;
    }
    insert(window.SlideTools.type("youtube").make(address.trim(), start.trim()));
  }
  // A file dropped on the slide goes to the place the layout has nearest to where it was dropped
  // (with Alt it was placed by hand, at that point). Adding and placing count as one step.
  function settleIn(made, where) {
    if (!made || !where || where.manual || !flowing(made)) return;
    const areas = areasNow(true), to = placeAt(slotsFor(liveOf(made)), where, areas);
    if (to.home) return;
    commit(true, moveTo(made, to.ref, to.area));
    history.splice(at - 1, 1);
    at -= 1;
    refresh();
  }

  const layoutNow = () => { const now = wrapper(); return (now && LAYOUTS.find((name) => now.classList.contains(name))) || "plain"; };
  // The slide file's text with its <section> changed by `change`; a file that is not one
  // <section> becomes one for it, and a <section> left without attributes goes again.
  function sectionText(change, needed = true, areas = plan) {
    const tree = source.cloneNode(true);
    let now = tree.children.length === 1 && tree.firstElementChild.localName === "section" ? tree.firstElementChild : null;
    if (!now && !needed) return withAreas(tree, areas);
    if (!now) {
      // The file becomes one <section>; comments at its top stay above it.
      now = document.createElement("section");
      const nodes = [...tree.childNodes];
      const first = nodes.findIndex((node) => node.nodeType === 1 || (node.nodeType === 3 && node.data.trim()));
      now.append(...nodes.slice(first < 0 ? nodes.length : first));
      tree.append(now);
    }
    change(now);
    if (!now.classList.length) now.removeAttribute("class");
    if (!now.attributes.length) now.replaceWith(...now.childNodes);
    return withAreas(tree, areas);
  }
  // A layout with no areas at all (Blank): nothing on it is placed by the layout. What the slide's layout places is
  // placed by hand where it is drawn now (as a new thing is: byHand), and its areas go, so nothing moves and nothing
  // is lost; a thing that is only a placeholder ("Click to add…") goes. Measured on the slide as shown, once for each
  // text of it (the gallery's and the Layout panel's looks draw other layouts over it in between).
  const noAreas = (name) => { const look = LOOKS.find((l) => l.name === name); return !!look && !(look.slots || []).length; };
  let handAt = null;
  function handPlaces() {
    if (handAt && handAt.text === history[at]) return handAt.places;
    const kids = [...content().children];
    let shownNow = true;
    const places = kids.map((one) => {
      if (outsideAreas(one)) return null;
      const shown = liveOf(one);
      if (!shown || !shown.isConnected) { shownNow = false; return null; }
      const r = rectOf(shown), b = boxOf(shown), o = originOf(one);
      const media = isMedia(one);
      const width = media ? b.w : parseFloat(getComputedStyle(inner(shown)).width) || b.w;
      // (a picture or video keeps its height too, which its layout gave it; a text's follows its words)
      return { position: "absolute", left: px(r.x - o.x + bulletRoom(shown)), top: px(r.y - o.y), width: px(width), ...(media ? { height: px(b.h) } : {}) };
    });
    if (shownNow) handAt = { text: history[at], places };
    return places;
  }
  const onlyPlaceholder = (one) => { const shows = inner(one); return shows.hasAttribute("data-placeholder") || (shows.children.length > 0 && [...shows.children].every((c) => c.hasAttribute("data-placeholder"))); };
  function handText(name) {
    const places = handPlaces(), kids = [...content().children];
    const gone = kids.map((one) => !outsideAreas(one) && isThing(one) && onlyPlaceholder(one));
    return sectionText((now) => {
      [...now.children].forEach((one, k) => {
        one.removeAttribute("data-in-area");
        if (gone[k]) { const gap = one.previousSibling; if (gap && gap.nodeType === 3 && !gap.data.trim()) gap.remove(); one.remove(); }
        else if (places[k]) setStyle(one, places[k]);
      });
      now.removeAttribute("data-layout");
      now.classList.remove(...LAYOUTS);
      now.className = [name, ...now.classList].join(" ");
    }, true, null);
  }
  // The slide file's text with the slide in another layout; nothing is changed by asking.
  // A slide with areas has its things put in the new layout's areas, number for number (relaid).
  // The area each of the layout's things is drawn in now, on a slide without areas in its file.
  const drawnIn = () => (wrapper() ? [...content().children].filter((c) => !outsideAreas(c)) : []).map((c) => {
    const shown = liveOf(c); return shown && shown.parentElement && shown.parentElement.classList.contains("slide-body") ? slotName(shown) : null; });
  function layoutText(name, force) {
    // (measured while the slide is shown as it is, before a look at another layout is drawn over it)
    if (LOOKS.some((l) => !(l.slots || []).length)) handPlaces();
    if (noAreas(name)) return handText(name);
    // (a layout with linked areas is drawn by its areas only: a slide without them gets them when it takes it)
    const linked = Object.keys((LOOKS.find((l) => l.name === name) || {}).continues || {}).length > 0;
    const moved = (plan || force || linked) && relaid(name, !plan && name === layoutNow() ? drawnIn() : undefined);
    if (moved) return withAreas(moved.tree, moved.plan);
    return sectionText((now) => {
      now.classList.remove(...LAYOUTS);
      if (name !== "plain") now.className = [name, ...now.classList].join(" ");
    }, name !== "plain");
  }
  // Several things put into one area (areas.js putIn) on a slide whose file has no areas: its layout's areas written in
  // (relaid), each of the layout's things in the area it is drawn in now, so that nothing moves by itself. Shown, not a
  // step: the caller's commit makes the whole action one step. `els` (source things) are found again in the new tree
  // and given back; null when the layout is not known well enough to have areas.
  function giveAreas(els) {
    if (plan) return els;
    const autos = wrapper() ? [...content().children].filter((c) => !outsideAreas(c)) : [];
    const drawn = drawnIn();
    els.forEach((one, k) => one.setAttribute("data-putting", String(k)));
    const moved = autos.length ? relaid(layoutNow(), drawn) : null;
    els.forEach((one) => one.removeAttribute("data-putting"));
    if (!moved || !moved.plan.length) return null;
    show(withAreas(moved.tree, moved.plan));
    const found = [...source.querySelectorAll("[data-putting]")].sort((a, b) => a.getAttribute("data-putting") - b.getAttribute("data-putting"));
    found.forEach((one) => one.removeAttribute("data-putting"));
    for (const shown of section.querySelectorAll("[data-putting]")) shown.removeAttribute("data-putting");
    return found.length === els.length ? found : null;
  }
  // A new text for the whole slide, as one step.
  function retext(text) {
    endText();
    if (text === history[at]) return;
    step(text);
    show(text);
  }
  // `again`: the slide's own layout applied anew (the Layout panel's Apply again and Reset to the layout, layout-panel.js).
  function setLayout(name, again) {
    endText();
    if (name === layoutNow() && !again) return;
    const text = layoutText(name, again);
    step(text); // (changedAt stamped as commit() does: without it the one Undo took back an older change of the slide list instead.)
    show(text);
  }

  // The layout gallery: one tile per layout, each its areas as plain boxes, as on the library page.
  // Pointing at a tile (or moving to it with the arrow keys) shows the slide itself that way,
  // as a look only: the file's text and the undo steps are not touched, and moving away or Esc
  // puts the slide back. A click or Enter takes the layout, as one step that Ctrl+Z undoes and
  // that is saved with the slide like any other change. The look is drawn by
  // the layouts' own rules from the slide's text, so it is exactly what taking the layout gives:
  // what the layout places goes to its new places, what is placed by hand stays. Videos and
  // embedded pages are stills in it.
  function lookAt(name) {
    if (!ui.gallery || ui.gallery.look === name) return;
    ui.gallery.look = name;
    quietly(() => { if (name) window.SlideDeck.render(index, layoutText(name), true); else show(history[at]); });
    root.classList.toggle("layout-look", !!name);
  }
  function closeGallery() {
    if (!ui.gallery) return;
    window.SlidePicker.endLook();
    lookAt(null);
    ui.gallery.remove();
    ui.gallery = null;
    root.classList.remove("edit-gallery-open");
  }
  // The Layout button in the row of tools (toolbar.js: "Layout ▾" folded, or the ▾ after the
  // layouts' buttons), which the gallery opens under; the row is drawn anew often, so it is looked for each time.
  const layoutButton = () => document.querySelector(".edit-context [data-tool='layout']") || document.querySelector(".edit-context [data-group='Layout']") || ui.context;
  function openGallery() {
    if (ui.gallery) { closeGallery(); return; }
    endText();
    select(null);
    window.SlidePicker.endLook(); // (a look of the Layout or Themes panel put back first)
    const current = layoutNow();
    // (the layout's switches as they are on the slide, before other layouts are drawn over it)
    const switches = window.SlideTools ? window.SlideSlideTools.LAYOUT_SWITCHES.map((id) => [window.SlideTools.get(id), window.SlideTools.state(id, window.SlideTools.ctx())]).filter(([, now]) => now) : [];
    ui.gallery = el("div", { className: "edit-ui edit-gallery", role: "listbox", "aria-label": "Layouts" });
    ui.gallery.look = undefined;
    // The tiles are core/picker.js's, as in the Layout panel: Built in, then Yours (the library's own and the
    // built-ins it changed, said on hover); the arrows, the look on hover and focus, a click or Enter taking it.
    window.SlidePicker.picker(ui.gallery, {
      kind: "layout", noun: "layouts", current, thisGroup: false, searchBox: false, role: "option", arrows: true,
      items: LAYOUTS.map((name) => ({ name, label: layoutLabel(name), source: layoutSource(name), used: ((LOOKS.find((l) => l.name === name) || {}).used || []).length,
        more: name === current ? "the slide's layout now" : "click to give the slide this layout", pic: () => window.SlidePicker.layoutPicture(LOOKS.find((l) => l.name === name)) })),
      apply: (name) => { closeGallery(); setLayout(name); },
      preview: (name) => lookAt(name === current ? null : name),
      // Rename… and Delete… of a layout of one's own (the Layout panel's, layout-panel.js); renamed, the menu is back with the new name.
      actions: (name) => layoutSource(name) !== "library" ? null : [["rename", "Rename…"], ["remove", "Delete…"]].map(([what, label]) => ({ label, run: async () => {
        closeGallery();
        const done = await (await window.SlidePanel.later("layout-panel", "SlideLayoutPanel"))[what](name);
        if (what === "rename" && done && on && !ui.gallery) openGallery();
      } })),
      menu: window.SlidePanel && window.SlidePanel.tileMenu,
    });
    // Under the tiles: the layout's own switches (Two columns: the text runs on; tools/slide.js), taken at once.
    if (switches.length) {
      ui.gallery.append(el("div", { className: "edit-gallery-switches" }, ...switches.map(([tool, now]) => {
        const box = el("input", { type: "checkbox", checked: !!now.on });
        box.dataset.tool = tool.id;
        box.addEventListener("change", () => { closeGallery(); tool.run(window.SlideTools.ctx()); });
        return el("label", { title: now.tip || tool.name }, box, " " + tool.name);
      })));
    }
    // Under the tiles: the layout's areas edited (the Layout panel's second view, layout-edit.js), on the slide itself.
    if (window.SlidePanel) {
      ui.gallery.append(el("button", { type: "button", className: "edit-gallery-edit", title: "The layout's areas, on the slide",
        onclick: async () => { closeGallery(); (await window.SlidePanel.later("layout-panel", "SlideLayoutPanel")).edit(); } }, `Edit the layout ${layoutLabel(current)}…`),
      el("button", { type: "button", className: "edit-gallery-save", disabled: (window.SLIDE_LOOKS || {}).editable === false, title: "This slide's areas and their places as a layout of your own, asked for by its name: other slides can take it from this menu",
        onclick: async () => { closeGallery(); (await window.SlidePanel.later("layout-panel", "SlideLayoutPanel")).saveAsNew(); } }, "Save this slide's arrangement as a layout…"));
    }
    ui.gallery.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      closeGallery();
      layoutButton().focus();
    }, true); // (capture: before the picker's own Esc, which takes a look back in the panels; here closing does that too)
    document.body.append(ui.gallery);
    const from = layoutButton().getBoundingClientRect();
    window.SlideCore.put(ui.gallery, Math.max(8, Math.min(from.left, innerWidth - window.SlideCore.sizeOf(ui.gallery).w - 8)), from.bottom + 8);
    root.classList.add("edit-gallery-open"); // (the Layout button lit even when the row is drawn anew under it)
    window.SlideCore.opened(layoutButton(), ui.gallery);
    (ui.gallery.querySelector(".sp-card.on") || ui.gallery.querySelector(".sp-card")).focus();
  }

  // ------------------------------------------------------------------ mouse

  // Lines to snap to: the slide's edges and middle, and the edges and middles of the other things. `of` says
  // whose each line is (three a thing: its start, middle and end; the slide's box first, slide: true), for the
  // guides drawn to what it lines up with (editor/areas.js).
  function snapLines(moving = [liveOf(selected)]) {
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    const slide = { x: 0, y: 0, w: W, h: H, slide: true }, of = [slide];
    for (const el of list) {
      const shown = liveOf(el);
      if (!shown || !isObject(el) || moving.some((mine) => shown === mine || shown.contains(mine) || mine.contains(shown)) || !shown.offsetParent) continue;
      const r = rectOf(shown);
      xs.push(r.x, r.x + r.w / 2, r.x + r.w);
      ys.push(r.y, r.y + r.h / 2, r.y + r.h);
      of.push(r);
    }
    return { xs, ys, of };
  }
  // The shift that brings one of `own` onto the nearest of `lines`, when one is near enough.
  function snap(own, lines) {
    let best = null;
    for (const value of own) for (const line of lines) {
      if (Math.abs(line - value) <= SNAP && (!best || Math.abs(line - value) < Math.abs(best.by))) best = { by: line - value, line };
    }
    return best;
  }
  // What the drag snapped to, kept for the guides editor/areas.js draws (the `guide` below): the area's edge an Auto
  // thing's side reached while resizing (Fill, stackDrag), and the line each direction snapped to ({ by, line } or null).
  function fillGuides(x, y) {
    if (drag) drag.fill = x === null && y === null ? null : { x, y };
  }
  function guides(x, y) {
    if (drag) drag.hit = { x, y };
  }

  // Over a line's stroke the move cursor shows (its box lets the pointer through, editor.css).
  function hoverLine(event) {
    if (!on || !section || !section.contains(event.target) && !event.target.closest(".reveal")) return;
    const near = lineNear(point(event));
    section.classList.toggle("edit-over-line", !!near);
  }
  // A text whose words are a placeholder: one click types in it, as in PowerPoint.
  // (the thing, or what its wrapper holds, inner; not typedIn, which answers a list's wrapper itself: a list of placeholders is the <ul> in its <div class="el el-text">, format 2.0)
  const placeholderText = (shown) => { const el = shown && sourceOf(shown); return !!el && [el, inner(el)].some((one) => one.hasAttribute("data-placeholder") || (isContainer(one) && one.children.length > 0 && [...one.children].every((kid) => kid.hasAttribute("data-placeholder")))); };
  function pointerDown(event) {
    if (ui.overflowMenu && !event.target.closest(".edit-overflow-menu, .edit-overflow-button")) overflow.closeMenu();
    if (on && ui.gallery && !event.target.closest('.edit-gallery, [data-tool="layout"]')) closeGallery(); // a click elsewhere puts the layout gallery away
    if (!on || event.button !== 0 || event.target.closest(".edit-ui, .edit-compare, .deck-controls")) return;
    // The slide's name over it, not being typed in (nameField): let go without moving, it is typed in; a drag from it is a
    // drag from the room above the slide, a rectangle choosing what it touches. Typed in, it has the pointer for its letters.
    const nameAt = event.target.closest(".edit-name");
    if (nameAt) {
      if (document.activeElement === nameAt || viewing || ui.answer) return;
      event.preventDefault();
      const add = event.ctrlKey || event.metaKey || event.shiftKey;
      drag = { kind: "marquee", start: point(event), base: add ? [selected, ...also].filter(Boolean) : [], changed: false, name: nameAt };
      return;
    }
    if (viewing || ui.answer) { event.preventDefault(); return; } // an old version is only looked at
    // (With the code pane open the slide is edited as always: the code follows the selection and every change.)
    if (event.target.closest(".edit-mode")) return; // the Auto / Manual button under the selection answers its own click
    // A line's end, dragged: that end goes where the pointer is (Shift: at 0°, 45° or 90° from the other end).
    const end = event.target.closest(".edit-end");
    if (end && selected) {
      event.preventDefault();
      const unlift = liftFor(selected);
      const shown = liveOf(selected), svg = inner(shown), ends = window.SlideDraw.lineEnds(rectOf(shown), svg.getAttribute("data-from"), svg.getAttribute("data-to"));
      drag = { kind: "end", which: end.dataset.end, fixed: end.dataset.end === "from" ? ends[1] : ends[0], start: point(event), changed: false, undoLift: unlift };
      return;
    }
    // The turn handle: the thing turns about its centre with the pointer (Shift: steps of 15°); placed by the layout, it is placed by hand when let go (turnDone).
    if (event.target.closest(".edit-rotate") && selected) {
      event.preventDefault();
      endText();
      // A double click: the turn back to 0°, one step (nothing when it is not turned).
      if (handleTwice("turn", event)) { if (also.length) turn(0); else if (turnOf(liveOf(selected))) turnDone(0); return; }
      if (also.length) { drag = several.start("turn", point(event), [selected, ...also]); return; }
      const shown = liveOf(selected), b = rectOf(shown);
      drag = { kind: "turn", c: { x: b.x + b.w / 2, y: b.y + b.h / 2 }, start: point(event), was: turnOf(shown), changed: false };
      return;
    }
    const handle = event.target.closest(".edit-handle");
    if (handle && selected) {
      event.preventDefault();
      if (also.length) { endText(); drag = several.start(handle.dataset.h, point(event), [selected, ...also]); return; }
      // An Auto thing: resized in the layout, never lifted out of it (stackDrag); a double click: back to Fit.
      if (stackable(selected)) {
        endText();
        // (A second press on the same handle soon after: a double click. Pointer events do not count clicks.)
        const last = stackFit.last, twice = last && last.h === handle.dataset.h && last.el === selected && event.timeStamp - last.t < 450;
        stackFit.last = twice ? null : { h: handle.dataset.h, el: selected, t: event.timeStamp };
        if (twice) { stackFit(handle.dataset.h); return; }
        const shown = liveOf(selected);
        drag = { kind: handle.dataset.h, stack: true, start: point(event), r: rectOf(shown), full: fullOf(shown), changed: false,
          free: !isMedia(selected) };
        return;
      }
      // A double click: the box fits what it holds along that side (fitSide).
      if (handleTwice(handle.dataset.h, event)) { endText(); fitSide(handle.dataset.h); return; }
      const unlift = liftFor(selected);
      const shown = liveOf(selected), r = rectOf(shown);
      drag = { kind: handle.dataset.h, start: point(event), r, free: !isMedia(selected),
        tall: !!styleOf(selected, "height"), changed: false, undoLift: unlift };
      // A turned thing is resized along its own sides: its unturned box, placed from its group's corner or the slide's.
      const turned = turnOf(shown);
      if (turned) {
        const b = boxOf(shown), o = originOf(selected);
        Object.assign(drag, { r: b, turn: turned, o: { x: o.x - (r.x - b.x), y: o.y - (r.y - b.y) } });
      }
      // A group: its members scale with it (each from its place in its own group now, a group's inside it too).
      if (isGroup(selected)) drag.kids = membersOf(selected);
      return;
    }
    // The frame's edge moves what is chosen, also while its text is being typed in (as PowerPoint's border does).
    // A press there without a drag is a click on the text inside (review item 1: a frame that hugs a heading's words
    // lies over its last letter): the cursor goes to the nearest place, and the file is untouched.
    if (event.target.closest(".edit-edge") && selected) {
      event.preventDefault();
      // The edge of the box around several: a drag moves them all; a click is one on the thing under it.
      if (also.length) { drag = { kind: "move", many: [selected, ...also], one: selected, start: point(event), changed: false, edge: true }; return; }
      const shown = liveOf(selected);
      // (a thing holding one heading is typed in that heading: typedIn, format 2.0)
      drag = { kind: "move", start: point(event), text: shown ? textAt(liveOf(typedIn(selected))) : null, changed: false, edge: true, again: true, clicks: event.detail };
      return;
    }
    if (editing && editing.live.contains(event.target)) return; // the cursor goes where the click is, and a drag chooses words
    // The room around the slide (reveal's element, or the page's body behind it) is empty slide: a click there lets the
    // selection go and ends typing, a drag from there selects what it touches, as in PowerPoint and Google Slides.
    if (!section.contains(event.target) && !event.target.closest(".reveal") && event.target !== document.body) return;
    const near = outer(lineNear(point(event)));
    const el = near || objectAt(event.target);
    let text = near ? null : textAt(event.target);
    // A press on a member of the selected group moves the group; a click without a drag selects that
    // member (PowerPoint's second click); a group not entered is never typed in by a single click.
    const insideGroup = isGroup(selected) && el && el !== selected && selected.contains(el) && !also.length && !(event.ctrlKey || event.metaKey || event.shiftKey);
    if (text && el && isGroup(el)) text = null;
    const wanted = el ? list.indexOf(el) : -1, wantedText = text ? text.deckSrc : -1;
    event.preventDefault();
    if (insideGroup && !editing) {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      drag = { kind: "move", start: point(event), text: null, changed: false, enter: el, enterText: textAt(event.target), clicks: event.detail };
      return;
    }
    // Ctrl+press (as PowerPoint): a drag copies what is chosen (with this thing), the copies left where the
    // drop is and the originals where they were; a click without a drag adds this thing or takes it out.
    if ((event.ctrlKey || event.metaKey) && !event.shiftKey && wanted >= 0 && !editing && !insideGroup) {
      const el = list[wanted];
      const chosen = [selected, ...also].filter(Boolean);
      const nested = chosen.some((one) => one !== el && (one.contains(el) || el.contains(one)));
      if (!nested) {
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        drag = { kind: "move", many: chosen.includes(el) ? chosen : [...chosen, el], one: el, start: point(event), changed: false, copy: true };
        return;
      }
    }
    // (Shift pressed on the one thing selected: a drag locked across or down, below; on another thing it adds it.)
    const shiftDrag = event.shiftKey && !event.ctrlKey && !event.metaKey && wanted >= 0 && list[wanted] === selected && !also.length;
    if ((event.ctrlKey || event.metaKey || event.shiftKey) && selected && wanted >= 0 && !shiftDrag) {
      // One more thing chosen with the selected one (or taken out of them), to line up together:
      // Shift+click or Ctrl+click, as in PowerPoint. (Shift+click with nothing chosen yet chooses without starting to type.)
      endText();
      const el = list[wanted];
      if (selected && el && el !== selected && !el.contains(selected) && !selected.contains(el)) {
        also = also.includes(el) ? also.filter((other) => other !== el) : [...also, el];
        place();
        refresh();
      }
      return;
    }
    // A press on empty slide starts drag-to-select (a marquee): what the rectangle touches is
    // chosen, as in Google Slides; with Shift or Ctrl it is added to what was chosen.
    const noDrag = false; // (a finger on a phone moves and resizes things as any pointer does: Benjamin, 2026-12-27)
    if (wanted < 0 && !noDrag) {
      const add = event.ctrlKey || event.metaKey || event.shiftKey;
      const base = add ? [selected, ...also].filter(Boolean) : [];
      // (Typing ended and the slide shown anew: the selection goes too, nothing to drag from.)
      if (endText() && !add) { select(null); refresh(); return; }
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      if (!add) select(null);
      drag = { kind: "marquee", start: point(event), base: base.filter((one) => list.includes(one)), changed: false };
      return;
    }
    // A press on one of several chosen things moves them all (as in PowerPoint); a click without a drag chooses that one alone.
    const many = wanted >= 0 && also.length && [selected, ...also].includes(list[wanted]) && !editing;
    if (many && !noDrag) {
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
      drag = { kind: "move", many: [selected, ...also], one: list[wanted], start: point(event), changed: false };
      return;
    }
    // Typing ended with a change, the slide shown anew (its elements new): the thing now under the pointer is selected
    // (a first click, no drag). Ended without one, the click goes on as any click (a placeholder clicked types at once):
    // the list is the same in order, endText having drawn it anew if a text box's children were rewritten.
    if (endText()) {
      const now = outer(lineNear(point(event))) || objectAt(document.elementFromPoint(event.clientX, event.clientY));
      select(now && list.includes(now) ? now : null);
      refresh();
      return;
    }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    // Whether this press is on what was chosen already: a click then types in it, a first click only chooses (PowerPoint).
    const again = wanted >= 0 && selected === list[wanted] && !also.length;
    select(wanted >= 0 ? list[wanted] : null);
    // (A finger on a phone, the editor's reduced mode in workspace.js, chooses and types, never drags:
    // there a drag would fight the page's scrolling, and moving things wants a larger screen.)
    if (selected && !noDrag) drag = { kind: "move", start: point(event), text: wantedText >= 0 ? live[wantedText] : null, changed: false, again, clicks: event.detail };
    // On a phone a tap chooses, and a tap on what is chosen types (there is no drag to wait for).
    else if (selected && noDrag && wantedText >= 0 && (again || placeholderText(live[wantedText]))) startText(live[wantedText], event);
    else if (selected && noDrag && again && codeIn(selected)) startCode(codeIn(selected), event);
  }

  function pointerMove(event) {
    if (!drag) { hoverLine(event); return; }
    if (coding && !codeDraft.frame) codeDraft.frame = requestAnimationFrame(codeDraft); // (the Code view follows the drag)
    drag.lastPoint = { clientX: event.clientX, clientY: event.clientY };
    const now = point(event);
    let dx = now.x - drag.start.x, dy = now.y - drag.start.y;
    if (drag.kind === "marquee") { marquee(now); return; }
    // Shift held while moving: only across or down, whichever the drag goes along when Shift is pressed (as
    // PowerPoint, Google Slides, Figma and Canva); let go, it moves freely again (Benjamin, 2026-12-04).
    if (drag.kind === "move") {
      const shift = drag.shift !== undefined ? drag.shift : !!event.shiftKey;
      if (!shift) drag.axis = null;
      else if (Math.hypot(dx, dy) * scale() >= 4) {
        if (!drag.axis) drag.axis = Math.abs(dx) >= Math.abs(dy) ? "x" : "y";
        if (drag.axis === "x") dy = 0; else dx = 0;
      }
    }
    if (drag.many) { moveMany(event, dx, dy); return; }
    if (drag.several) { several.move(drag, event, now, dx, dy); return; }
    const shown = liveOf(selected);
    if (drag.kind === "turn") {
      if (!drag.changed && Math.hypot(dx, dy) * scale() < 2) return;
      drag.changed = true;
      root.classList.add("edit-dragging", "edit-turning");
      // The handle sits straight above the centre at 0°: the pointer's angle from the centre, a quarter turn on.
      let a = Math.atan2(now.y - drag.c.y, now.x - drag.c.x) * 180 / Math.PI + 90;
      a = event.shiftKey ? Math.round(a / 15) * 15 : Math.round(a);
      a = ((a % 360) + 360) % 360;
      if (a > 180) a -= 360;
      drag.angle = a;
      shown.style.rotate = a ? a + "deg" : "";
      sayAngle(a);
      place();
      return;
    }
    if (drag.kind === "end") {
      if (!drag.changed && Math.hypot(dx, dy) * scale() < 2) return;
      drag.changed = true;
      root.classList.add("edit-dragging");
      const snapped = snapPort(now, shown, !snapping());
      drag.snap = snapped;
      const p = snapped ? snapped.point : event.shiftKey ? window.SlideDraw.straight(drag.fixed, now) : now;
      const [a, b] = drag.which === "from" ? [p, drag.fixed] : [drag.fixed, p];
      drag.box = drawEnds(shown, a, b, drag.o || (drag.o = originOf(selected)));
      place();
      return;
    }
    if (!drag.changed) {
      if (Math.hypot(dx, dy) * scale() < 4) return;
      if (drag.edge && editing) {
        // The frame's edge dragged while typing: typing ends, and the thing is moved as a whole from the next move on.
        const k = list.indexOf(selected);
        endText();
        if (k >= 0 && list[k] && isObject(thingOf(list[k]))) select(thingOf(list[k]));
        if (!selected) drag = null;
        else drag.text = null;
        return;
      }
      drag.changed = true;
      root.classList.add("edit-dragging"); // (the floating toolbar hides while dragging or resizing)
      // A drag keeps the thing's mode (Benjamin, 2026-12-03, later; never changes it since 2026-12-04): one the
      // layout places (Auto) moves among the layout's places, the others moving aside, and drops into the layout;
      // one placed by hand (Manual) follows the pointer freely with the smart guides, and stays Manual wherever it lands.
      drag.movable = drag.kind === "move" && selected.parentNode === content() && liveOf(selected).parentElement.classList.contains("slide-body");
      drag.base = drag.movable && flowing(selected); // (Auto, before the drag lifts it to follow the pointer)
      drag.wasStyle = shown.getAttribute("style");
      drag.home0 = { parent: shown.parentElement, next: shown.nextSibling };
      if (drag.kind === "move" && drag.movable) {
        try {
          if (!localStorage.getItem("slide-deck-hint-drag-4")) {
            localStorage.setItem("slide-deck-hint-drag-4", "1");
            // (By touch there are no keys to name: the buttons under the thing are the way.)
            const keys = event.pointerType !== "touch";
            toast(drag.base ? "It moves within the layout. " + (keys ? `Tab while dragging (or Manual under it, ${placementKey()}) places it by hand.` : "Tap Manual under it to place it by hand.")
              : "Placed by hand. " + (keys ? "Shift: only across or down; Ctrl: no snapping; Tab: into the layout (Auto)." : "Tap Auto under it to put it back in the layout."));
          }
        } catch (error) { /* said again next time, then */ }
      }
    }
    if (drag.stack) { stackDrag(event, dx, dy, shown); return; }
    if (drag.kind === "move") {
      if (!drag.r) {
        lift(selected);
        drag.r = rectOf(shown);
        drag.lines = snapLines();
      }
      // In the layout's mode it still follows the pointer; a stand-in takes the layout's place nearest the
      // pointer, outlined, the other things moving aside for it.
      const wantAuto = autoWanted(event);
      if (wantAuto && !drag.auto) enterAuto(shown);
      else if (!wantAuto && drag.auto) leaveAuto();
      if (drag.auto) autoAt(placeAt(drag.slots, now));
    }
    const r = drag.r;
    let x = r.x, y = r.y, w = r.w, h = r.h;
    if (drag.kind === "move") {
      x += dx; y += dy;
      const lockX = drag.axis === "y", lockY = drag.axis === "x"; // (Shift: the locked direction does not snap away)
      const sx = !snapping(event) || lockX ? null : snap([x, x + w / 2, x + w], drag.lines.xs);
      const sy = !snapping(event) || lockY ? null : snap([y, y + h / 2, y + h], drag.lines.ys);
      if (sx) x += sx.by;
      if (sy) y += sy.by;
      // Equal spacing, on a direction nothing else snapped (smart guides, editor/areas.js).
      const even = snapping(event) && window.SlideAreas ? window.SlideAreas.gaps({ x, y, w, h }, !sx && !lockX, !sy && !lockY) : null;
      if (even) { x += even.x; y += even.y; }
      guides(sx, sy);
    } else {
      const k = drag.kind;
      // (turned: the pointer's move along the thing's own sides)
      const t = (drag.turn || 0) * Math.PI / 180;
      const ex = drag.turn ? dx * Math.cos(t) + dy * Math.sin(t) : dx, ey = drag.turn ? -dx * Math.sin(t) + dy * Math.cos(t) : dy;
      if (k.includes("e")) w = r.w + ex;
      if (k.includes("w")) w = r.w - ex;
      if (k.includes("s")) h = r.h + ey;
      if (k.includes("n")) h = r.h - ey;
      // Smart guides while resizing (Benjamin, 2026-12-03): the moving side snaps to the other things' and
      // the slide's lines, or the size to another thing's width or height (a guide drawn to what it lines up with, editor/areas.js).
      if (snapping(event) && !drag.turn && !drag.kids) {
        if (!drag.lines) { drag.lines = snapLines(); drag.sizes = window.SlideAreas ? window.SlideAreas.sizes([shown]) : { ws: [], hs: [] }; }
        // How much the size changes: the moving side onto a line (`far` the side's place, `sign` -1 for the
        // left or top side, which shrinks the size when it moves right or down), or the size onto another's.
        const grow = (far, size, sign, lines, sizes) => {
          const byLine = snap([far], lines), bySize = snap([size], sizes);
          if (byLine && (!bySize || Math.abs(byLine.by) <= Math.abs(bySize.by))) return byLine.by * sign;
          return bySize ? bySize.by : 0;
        };
        if (k.includes("e")) w += grow(r.x + w, w, 1, drag.lines.xs, drag.sizes.ws);
        else if (k.includes("w")) w += grow(r.x + r.w - w, w, -1, drag.lines.xs, drag.sizes.ws);
        if (k.length === 1 || drag.free || !event.shiftKey) {
          if (k.includes("s")) h += grow(r.y + h, h, 1, drag.lines.ys, drag.sizes.hs);
          else if (k.includes("n")) h += grow(r.y + r.h - h, h, -1, drag.lines.ys, drag.sizes.hs);
        }
      }
      // A picture or shape (Benjamin, 2026-12-11): a corner resizes freely; Shift keeps its proportions.
      // A side handle stretches it one way only. Text only has a width, its height follows.
      const shaped = (!drag.free || kindOf(selected) === "table") && k.length === 2 && event.shiftKey;
      if (shaped) h = w * r.h / r.w;
      w = Math.max(24, w); h = Math.max(24, h);
      if (shaped) { if (w / h > r.w / r.h) w = h * r.w / r.h; else h = w * r.h / r.w; }
      // A text box resized in height by hand gets that height and becomes Fixed (as Figma does); by its width alone it keeps fitting its text.
      const fixing = drag.free && (k.includes("n") || k.includes("s")) && (FITS.test(tagOf(selected)) || kindOf(selected) === "table") && !drag.kids;
      if (k.includes("w")) x = r.x + r.w - w;
      if (k.includes("n") && (!drag.free || fixing || drag.kids)) y = r.y + r.h - h;
      if (drag.kids) drag.height = h; // (a group: both ways, its members with it)
      else if (drag.free) drag.height = fixing ? h : drag.tall ? r.h : null;
      else drag.height = !shaped || drag.tall ? h : null;
      drag.fixing = fixing;
      shown.style.width = px(w);
      shown.style.height = drag.height ? px(drag.height) : "";
      if (drag.kids) scaleMembers(drag, w / r.w, h / r.h, false);
      redrawLive(shown);
      if (drag.turn) {
        // The side or corner across from the handle stays where it is on the slide: the new box's
        // centre moves by its shift along the thing's sides, turned onto the slide.
        const tall = drag.height || h;
        const lx = x + w / 2 - (r.x + r.w / 2), ly = y + tall / 2 - (r.y + r.h / 2);
        const cx = r.x + r.w / 2 + lx * Math.cos(t) - ly * Math.sin(t), cy = r.y + r.h / 2 + lx * Math.sin(t) + ly * Math.cos(t);
        x = cx - w / 2;
        y = cy - tall / 2;
      }
    }
    const o = drag.o || (drag.o = originOf(selected)); // (a member of a group: from the group's corner)
    shown.style.left = px(x - o.x);
    shown.style.top = px(y - o.y);
    drag.to = { x, y, w };
    if (window.SlideShapes && !isLineSvg(shown)) window.SlideShapes.connect(section); // connectors follow while it moves
    place();
  }

  // The angle said over the frame while turning.
  function sayAngle(a) {
    const said = ui.box.querySelector(".edit-angle");
    said.textContent = a + "°";
    said.hidden = false;
  }
  // A line on the page drawn from a to b (slide px; `o` the corner its place is measured from); its box, which writeEnds
  // puts in the file at the drop.
  function drawEnds(shown, a, b, o) {
    const box = window.SlideDraw.lineBox(a, b), svg = inner(shown);
    Object.assign(shown.style, { left: px(box.x - o.x), top: px(box.y - o.y), width: px(box.w), height: px(box.h) });
    svg.setAttribute("data-from", box.from);
    svg.setAttribute("data-to", box.to);
    const made = window.SlideDraw.geometry(svg);
    svg.setAttribute("viewBox", made.box);
    svg.innerHTML = made.inner;
    return box;
  }
  function writeEnds(el, b, o) {
    setStyle(el, { left: px(b.x - o.x), top: px(b.y - o.y), width: px(b.w), height: px(b.h) });
    sideOf(el, "data-from").setAttribute("data-from", b.from);
    sideOf(el, "data-to").setAttribute("data-to", b.to);
  }
  // Connectors changed together with both their ends' things stay attached; one changed without them comes loose.
  function loosen(els) {
    for (const one of els) if (isLineSvg(liveOf(one))) for (const attr of ["data-from-on", "data-to-on"]) {
      const side = sideOf(one, attr), id = (side.getAttribute(attr) || "").split(":")[0];
      if (id && !els.some((o) => o.id === id || o.querySelector(`[id="${CSS.escape(id)}"]`))) side.removeAttribute(attr);
    }
  }

  // Whether the drag lands in the layout: the thing's own mode (Benjamin, 2026-12-04: Shift locks the direction
  // instead), unless Tab was pressed during the drag: each press switches it, live, and the drop keeps it.
  function autoWanted(event, d = drag) {
    return !!d.movable && (d.tab ? !d.base : !!d.base);
  }

  // The Code view while something is dragged on the slide (code.js, draft): the file as it would be if let go now,
  // written from a copy of the source with what the drag has set on the page (place, size, turn, a line's ends, an
  // Auto thing's sizes) and with what the drag took out of the layout moved last, as the drop's layer() will. Nothing
  // is recorded; the drop's commit brings the real text.
  const DRAFT_STYLE = ["left", "top", "width", "height", "rotate"], DRAFT_ATTRS = ["data-from", "data-to", "data-w", "data-h"];
  function codeDraft() {
    codeDraft.frame = 0;
    if (!coding || !drag || !drag.changed || drag.kind === "marquee" || !window.SlideCode) return;
    const els = (drag.many || drag.several || [selected]).filter((one) => one && source.contains(one));
    const all = [...source.querySelectorAll("*")], at0 = els.map((one) => all.indexOf(one));
    const copy = source.cloneNode(true), mine = [...copy.querySelectorAll("*")];
    els.forEach((one, n) => {
      const shown = liveOf(one), el = mine[at0[n]];
      if (!shown || !el) return;
      const now = new Map();
      for (const part of (el.getAttribute("style") || "").split(";")) {
        const colon = part.indexOf(":");
        if (colon > 0) now.set(part.slice(0, colon).trim().toLowerCase(), part.slice(colon + 1).trim());
      }
      for (const name of DRAFT_STYLE) { const v = shown.style.getPropertyValue(name); if (v) now.set(name, v); else now.delete(name); }
      const names = [...STYLE_ORDER.filter((name) => now.has(name)), ...[...now.keys()].filter((name) => !STYLE_ORDER.includes(name))];
      const text = names.map((name) => `${name}:${now.get(name)}`).join("; ");
      if (text) el.setAttribute("style", text); else el.removeAttribute("style");
      for (const name of DRAFT_ATTRS) { const v = shown.getAttribute(name); if (v === null) el.removeAttribute(name); else el.setAttribute(name, v); }
      // Landing in the layout (an Auto thing): written without a place of its own,
      if (drag.auto) {
        const off = Object.keys(unplaced(one)), kept = names.filter((name) => !off.includes(name));
        if (kept.length) el.setAttribute("style", kept.map((name) => `${name}:${now.get(name)}`).join("; ")); else el.removeAttribute("style");
        // and its lines go where the drop will put them in the stack (moveTo): before the place's thing, or before the notes.
        const ref = drag.at && drag.at.ref, target = ref && ref.deckSrc !== undefined ? mine[all.indexOf(sourceOf(ref))] : null;
        const box = copy.children.length === 1 && copy.firstElementChild.localName === "section" ? copy.firstElementChild : copy;
        const before = target || [...box.children].find((c) => c !== el && isNotes(c));
        if (before && before !== el) before.before(el); else if (!before) box.append(el);
        if (plan && drag.at && drag.at.area) el.setAttribute("data-in-area", drag.at.area);
        return;
      }
      // Taken out of the layout by this drag: in front of the layout's things, last before the notes (layer()).
      if (rising.has(one) && el.parentElement) {
        const notes = [...el.parentElement.children].find(isNotes);
        if (notes) notes.before(el); else el.parentElement.append(el);
      }
    });
    if (plan) {
      // With layout areas the file gains their <div>s: the dragged things are found again by a mark, taken off after.
      els.forEach((_one, n) => mine[at0[n]] && mine[at0[n]].setAttribute("data-draft", n));
      const tree = parse(withAreas(copy, plan)), found = [...tree.querySelectorAll("*")];
      const ks = els.map((_one, n) => found.findIndex((node) => node.getAttribute("data-draft") === String(n))).filter((k) => k >= 0);
      tree.querySelectorAll("[data-draft]").forEach((node) => node.removeAttribute("data-draft"));
      window.SlideCode.draft(write(tree), ks);
      return;
    }
    const after = [...copy.querySelectorAll("*")];
    window.SlideCode.draft(write(copy), els.map((one, n) => after.indexOf(mine[at0[n]])).filter((k) => k >= 0));
  }

  // Esc in the middle of a drag (the Esc rule, 2026-12-02): what was moving goes back where it was
  // and nothing is recorded, since the file changes only on the drop; the things chosen stay chosen.
  // A rectangle being drawn goes, and the selection is what it was before the press.
  function cancelDrag() {
    const was = drag;
    drag = null;
    root.classList.remove("edit-dragging", "edit-turning");
    ui.box.querySelector(".edit-angle").hidden = true;
    guides(null, null);
    hideSlots();
    if (section) clearStands(); // (the stand-in Shift put in the layout)
    hidePorts();
    if (was.kind === "marquee") {
      ui.marquee.hidden = true;
      selected = was.base[0] || null;
      also = was.base.slice(1);
      place();
      refresh();
      return;
    }
    const keep = [selected, ...also].map((one) => list.indexOf(one));
    show(history[at]); // (lift() has written into the source tree; the text is still the one before the drag)
    const back = keep.filter((k) => k >= 0 && list[k]).map((k) => list[k]);
    if (back.length) { selected = back[0]; also = back.slice(1); place(); refresh(); }
  }

  // Drag-to-select: the rectangle from where the press was to the pointer, and every thing it touches chosen.
  function marquee(now) {
    const a = drag.start;
    if (!drag.changed && Math.hypot(now.x - a.x, now.y - a.y) * scale() < 4) return;
    if (!drag.changed && drag.name) endText(); // (begun on the slide's name: typing ends as a press on the room ends it)
    drag.changed = true;
    const x = Math.min(a.x, now.x), y = Math.min(a.y, now.y), w = Math.abs(now.x - a.x), h = Math.abs(now.y - a.y);
    Object.assign(ui.marquee.style, { left: x + "px", top: y + "px", width: w + "px", height: h + "px" });
    ui.marquee.style.setProperty("--k", String(1 / scale()));
    ui.marquee.hidden = false;
    const inside = things().filter(reachable).filter((one) => {
      const r = rectOf(liveOf(one));
      // Everything the rectangle touches, as Google Slides does (what lies wholly inside is touched too).
      return r.w + r.h > 0 && r.x <= x + w && r.x + r.w >= x && r.y <= y + h && r.y + r.h >= y;
    });
    const chosen = [...new Set([...drag.base, ...inside])];
    selected = chosen[0] || null;
    also = chosen.slice(1);
    place();
  }
  // Several chosen things dragged together: each lifted out of the layout once the drag starts, moved by the same amount;
  // the one under the pointer snaps to the guides and takes the others with it.
  function moveMany(event, dx, dy) {
    if (!drag.changed) {
      if (Math.hypot(dx, dy) * scale() < 4) return;
      drag.changed = true;
      root.classList.add("edit-dragging"); // (the floating toolbar hides while dragging, as for one thing)
      // Several things dragged into the layout together (Benjamin, 2026-12-04): all Auto at the start, the drop puts
      // them in the layout; Tab switches all of them (a mixed set starts Manual). Only things of the slide itself.
      drag.allAuto = drag.many.every(flowing);
      drag.manyMovable = drag.many.every((one) => one.parentNode === content() && liveOf(one) && liveOf(one).parentElement.classList.contains("slide-body"));
      drag.wasStyles = drag.many.map((one) => liveOf(one).getAttribute("style"));
      drag.rects0 = drag.many.map((one) => rectOf(liveOf(one)));
      // The order they go in: an all-Auto set in the file's order, else as they stand, top to bottom, then left to right.
      const k = (one) => drag.many.indexOf(one), row = (one) => Math.round(drag.rects0[k(one)].y / 8);
      drag.order = drag.allAuto ? drag.many.slice().sort((a, b) => list.indexOf(a) - list.indexOf(b))
        : drag.many.slice().sort((a, b) => row(a) - row(b) || drag.rects0[k(a)].x - drag.rects0[k(b)].x);
      liftAll(drag.many);
      drag.rects = drag.many.map((one) => rectOf(liveOf(one)));
      drag.origins = drag.many.map(originOf); // (members of a group are placed from its corner)
      drag.lines = snapLines(drag.many.map(liveOf));
    }
    const lead = drag.rects[drag.many.indexOf(drag.one)];
    const auto = manyWanted() && !drag.copy; // (Ctrl+drag copies: by hand, as before)
    let mx = dx, my = dy;
    const sx = auto || !snapping(event) || drag.axis === "y" ? null : snap([lead.x + dx, lead.x + dx + lead.w / 2, lead.x + dx + lead.w], drag.lines.xs);
    const sy = auto || !snapping(event) || drag.axis === "x" ? null : snap([lead.y + dy, lead.y + dy + lead.h / 2, lead.y + dy + lead.h], drag.lines.ys);
    if (sx) mx += sx.by;
    if (sy) my += sy.by;
    guides(sx, sy);
    drag.many.forEach((one, k) => { const s = liveOf(one), o = drag.origins[k]; s.style.left = px(drag.rects[k].x - o.x + mx); s.style.top = px(drag.rects[k].y - o.y + my); });
    drag.by = { x: mx, y: my };
    if (auto && !drag.stands) enterManyAuto();
    else if (!auto && drag.stands) leaveManyAuto();
    if (drag.stands) manyAt(placeAt(drag.slots, point(event)));
    if (window.SlideShapes) window.SlideShapes.connect(section);
    place();
  }
  // Whether several things dragged land in the layout: all Auto, unless Tab was pressed (each press switches all).
  const manyWanted = (d = drag) => !!d && !!d.many && !!d.manyMovable && (d.tab ? !d.allAuto : !!d.allAuto);
  // A second click on the same thing soon after the first is a double click (a pointer event's detail is 0 in Chromium).
  let lastClick = null;
  function clickedTwice(el) {
    const now = performance.now(), was = lastClick;
    lastClick = { el, t: now };
    return !!(was && was.el === el && now - was.t < 500);
  }
  // Ctrl+click: one thing added to what is chosen, or taken out of it (the first one too).
  function toggleChosen(el) {
    endText();
    const chosen = [selected, ...also].filter(Boolean);
    const now = chosen.includes(el) ? chosen.filter((one) => one !== el) : [...chosen, el];
    selected = now[0] || null;
    also = now.slice(1);
    place();
    refresh();
  }
  // Ctrl+drag: copies dropped where the pointer let go, the originals untouched; one step, the copies chosen.
  function dropCopies(done) {
    const copies = done.many.map((one, k) => {
      const o = done.origins[k];
      setStyle(one, { left: px(done.rects[k].x - o.x + done.by.x), top: px(done.rects[k].y - o.y + done.by.y) });
      return one.outerHTML;
    });
    const at0 = done.many.map((one) => list.indexOf(one));
    load(history[at]); // the originals as they were before the drag (lift() wrote into the source)
    const made = [];
    at0.forEach((k, n) => {
      const original = list[k];
      const copy = original && parse(copies[n]).firstElementChild;
      if (!copy) return;
      for (const one of [copy, ...copy.querySelectorAll("[id]")]) one.removeAttribute("id");
      copy.removeAttribute("data-from-on");
      copy.removeAttribute("data-to-on");
      // On top of the slide's things, before the speaker notes (a member of a group stays in its group, above it).
      const notes = [...content().children].find((child) => child.matches("aside.lecture-notes, aside.notes"));
      if (original.parentElement !== content()) original.parentElement.append(copy);
      else if (notes) notes.before(copy); else content().append(copy);
      made.push(copy);
    });
    if (!made.length) return;
    const numbers = made.map((el) => [...source.querySelectorAll("*")].indexOf(el));
    commit(true, numbers[0]);
    numbers.splice(0, numbers.length, ...numbers.map(commit.renumber)); // (moved if layer reordered)
    const now = numbers.map((n) => list[n]).filter(Boolean);
    if (now.length) { selected = now[0]; also = now.slice(1); place(); refresh(); }
  }
  // A move or resize let go (and a handle's double click, fitSide): the place and size written, one step.
  function placeDone(done) {
    const o = done.o || { x: 0, y: 0 };
    const changes = { left: px(done.to.x - o.x), top: px(done.to.y - o.y) };
    if (done.kind !== "move") Object.assign(changes, { width: px(done.to.w), height: done.height ? px(done.height) : null });
    setStyle(selected, changes);
    if (done.fixing && selected.getAttribute("data-fit") !== "shrink") { selected.setAttribute("data-fit", "fixed"); liveOf(selected).setAttribute("data-fit", "fixed"); }
    if (done.kids) scaleMembers(done, done.to.w / done.r.w, (done.height || done.r.h) / done.r.h, true);
    commit(done.kids ? true : false);
    place();
  }
  // A turn let go (and the turn handle's double click: back to 0°), one step.
  function turnDone(angle) {
    if (angle) lift(selected); // (turned, a thing the layout placed is placed by hand where it stands, the same step)
    setStyle(selected, { rotate: angle ? angle + "deg" : null });
    commit(false);
    place();
    refresh();
  }
  // A second press on the same handle soon after the first: a double click (pointer events do not count clicks).
  function handleTwice(handle, event) {
    const last = handleTwice.last, twice = !!last && last.h === handle && last.el === selected && event.timeStamp - last.t < 450;
    handleTwice.last = twice ? null : { h: handle, el: selected, t: event.timeStamp };
    return twice;
  }
  // A handle's double click (Benjamin, 2026-12-09): the box fits what it holds along that side, as a drag there would
  // have left it (placeDone: placed by hand, one step). Left and right fit the width, top and bottom the height, a corner
  // both. Text fits its words; a picture or video takes its own proportions along that side, keeping the other side.
  // Anything else (a shape, a table, a group, a turned thing) has no size of its own to fit: nothing happens.
  function fitSide(k) {
    const el = selected;
    if (!el || also.length || isGroup(el) || !liveOf(el) || turnOf(liveOf(el))) return;
    const tag = tagOf(el), media = tag === "img" || tag === "video", text = !media && (isBox(el) || FITS.test(tag));
    if (!media && !text) return;
    const across = /[ew]/.test(k), down = /[ns]/.test(k);
    const unlift = liftFor(el), shown = liveOf(el), r = rectOf(shown);
    let w = r.w, h = r.h;
    if (media) {
      const m = liveOf(el).localName === tag ? liveOf(el) : inner(liveOf(el));
      const nw = m.naturalWidth || m.videoWidth, nh = m.naturalHeight || m.videoHeight;
      if (!nw || !nh) { if (unlift) unlift(); return; }
      if (down) h = w * nh / nw; else w = h * nw / nh; // (a corner: the width kept, the height follows)
    } else {
      const was = shown.getAttribute("style");
      if (across) { shown.style.width = "max-content"; shown.style.maxWidth = px(Math.max(24, W - r.x)); w = rectOf(shown).w; shown.style.width = px(w); shown.style.maxWidth = ""; }
      if (down) { shown.style.height = "auto"; h = rectOf(shown).h; }
      if (was === null) shown.removeAttribute("style"); else shown.setAttribute("style", was);
    }
    w = Math.max(24, Math.round(w)); h = Math.max(24, Math.round(h));
    const tall = !!styleOf(el, "height");
    if (Math.abs(w - r.w) < 1 && (Math.abs(h - r.h) < 1 || (!down && !media))) { if (unlift) unlift(); return; } // (it fits already: no step)
    const done = { kind: k, to: { x: /w/.test(k) ? r.x + r.w - w : r.x, y: /n/.test(k) ? r.y + r.h - h : r.y, w },
      height: text ? (down ? h : tall ? r.h : null) : h, fixing: text && down };
    done.o = originOf(el);
    placeDone(done);
  }

  function pointerUp(event) {
    if (!drag) return;
    const done = drag;
    drag = null;
    if (done.changed) handleTwice.last = null; // (a drag is no first click of a double click)
    root.classList.remove("edit-dragging");
    guides(null, null);
    if (!done.changed && done.undoLift) done.undoLift(); // a handle pressed and let go: the file as it was
    if (done.kind === "marquee" && done.name && !done.changed) { done.name.focus(); getSelection().selectAllChildren(done.name); getSelection().collapseToEnd(); return; }
    if (done.kind === "marquee") { ui.marquee.hidden = true; refresh(); return; }
    if (done.kind === "turn") {
      root.classList.remove("edit-turning");
      ui.box.querySelector(".edit-angle").hidden = true;
      if (done.several) several.drop(done);
      else if (done.changed && done.angle !== undefined) turnDone(done.angle);
      return;
    }
    if (done.several) { several.drop(done); return; }
    if (done.many) {
      if (done.changed && done.stands && done.at && manyWanted(done) && !done.copy) { dropManyAuto(done); return; }
      if (done.changed && done.stands) { hideSlots(); clearStands(); }
      if (!done.changed && done.copy) { toggleChosen(done.one); return; }
      if (!done.changed && done.edge) {
        const under = document.elementsFromPoint(event.clientX, event.clientY).find((one) => !one.closest(".edit-box")), one = under && objectAt(under);
        if (!one || !done.many.includes(one)) return;
        if (event.ctrlKey || event.metaKey || event.shiftKey) toggleChosen(one); else select(one);
        return;
      }
      if (!done.changed) { select(done.one); return; }
      if (done.copy) { dropCopies(done); return; }
      loosen(done.many);
      done.many.forEach((one, k) => {
        const o = done.origins[k];
        setStyle(one, { left: px(done.rects[k].x - o.x + done.by.x), top: px(done.rects[k].y - o.y + done.by.y) });
      });
      const keep = [selected, ...also];
      commit(false);
      if (source.contains(keep[0])) { selected = keep[0]; also = keep.slice(1); } // (else drawn anew by commit, the same things selected)
      place();
      refresh();
      return;
    }
    if (done.kind === "end") {
      hidePorts();
      if (done.changed && done.box) {
        const attr = `data-${done.which}-on`;
        writeEnds(selected, done.box, done.o || { x: 0, y: 0 });
        // Let go on an element's place: attached there; anywhere else (or with Alt): loose.
        if (done.snap) sideOf(selected, attr).setAttribute(attr, `${idFor(done.snap.live)}:${done.snap.side}`); else sideOf(selected, attr).removeAttribute(attr);
        host.commitSelect(selected);
      }
      return;
    }
    if (done.stack) { if (done.changed) { stackDrop(done); place(); refresh(); } return; }
    if (done.stand) {
      hideSlots();
      if (done.auto && autoWanted(event, done) && done.at) {
        // Dropped in the layout's mode: placed by the layout (Auto) from now on where the outline was, gliding
        // there from where it was let go.
        const from = rectOf(liveOf(selected)), ref = done.at.ref;
        clearStands();
        setStyle(selected, unplaced(selected));
        commit(true, moveTo(selected, ref, done.at.area));
        const shown = liveOf(selected);
        if (shown && shown.animate) {
          const to = rectOf(shown);
          glide(shown, from.x - to.x, from.y - to.y, 180);
        }
        return;
      }
      // Let go in the free mode: the others come back, and it stays where it was let go, by hand (below).
      drag = done; aside(() => clearStands()); drag = null;
    }
    const twice = done.kind === "move" && !done.changed && !!selected && clickedTwice(selected);
    if (done.changed && done.to) {
      // A connector dragged as a whole comes loose from what it was attached to (as in PowerPoint).
      if (done.kind === "move" && isLineSvg(liveOf(selected))) { inner(selected).removeAttribute("data-from-on"); inner(selected).removeAttribute("data-to-on"); }
      placeDone(done);
    } else if (done.enter) {
      // A click on a member of the selected group: that member (a double click types in it).
      select(done.enter);
      if (done.clicks > 1 && done.enterText) startText(done.enterText, event);
      else if (done.clicks > 1 && codeIn(done.enter)) startCode(codeIn(done.enter), event);
    } else if (done.edge && editing) {
      // A click on the frame's edge while typing: the cursor moves to the nearest place in the text.
      const range = caretFrom(event, editing.live);
      if (range) { getSelection().removeAllRanges(); getSelection().addRange(range); }
    } else if (done.kind === "move" && !done.changed && !event.shiftKey && selected
      && opened([(done.again || done.clicks > 1) && "open", (twice || done.clicks > 1) && "double"], { event, word: twice || done.clicks === 2 })) {
      // What its type says a second click or a double click does (tools.js, type): a sound plays, a chart's data opens, …
    } else if (done.kind === "move" && done.text && !event.shiftKey && (done.again || done.clicks > 1 || placeholderText(done.text))) {
      // A click on a text box chosen already, a double click, or a click on a placeholder ("Click to add text"): typing, the cursor where the click was.
      // A double click also selects the word under the pointer, as everywhere (review item 12).
      if (startText(done.text, event) && (twice || done.clicks === 2) && !placeholderText(done.text)) selectWord();
    } else if (done.kind === "move" && !event.shiftKey && selected && isImage(selected) && inner(selected).hasAttribute("data-placeholder")) {
      // "Click to add picture": the click picks the file, and the picture goes in this place.
      ui.forSlot = inner(selected); // (the <img> takes the file, never its wrapper)
      host.pickFile("image/*", addFile);
    }
  }

  // What the selected thing's type says edits it (tools.js, type), the first of `ways` it has: true when that did something.
  const typeSays = () => window.SlideTools.type(typeOf(selected));
  function opened(ways, how = {}) {
    const says = typeSays(), way = ways.find((name) => name && says[name]);
    return !!way && says[way]({ el: inner(selected), ...how }) !== false;
  }

  // ------------------------------------------------------------------ keys, paste, drop

  async function go(step) {
    const where = Reveal.getIndices();
    Reveal.slide(where.h + step);
  }

  function keyDown(event) {
    if (!on) return;
    const key = event.key, mod = event.ctrlKey || event.metaKey;
    const stop = () => { event.preventDefault(); event.stopPropagation(); };
    if (ui.answer) {
      // A question is open: Enter is its first choice, Esc its last; a focused button answers for itself.
      event.stopPropagation();
      if (key === "Escape") { event.preventDefault(); ui.answer.escape(); }
      else if (key === "Enter" && !(event.target.dataset && event.target.dataset.choice)) { event.preventDefault(); ui.answer.enter(); }
      else if (key !== "Tab" && key !== "Enter" && key !== " ") event.preventDefault();
      return;
    }
    // Every shortcut is a named action with keys from the preferences (core.js, keys).
    const is = (action, options) => window.SlideCore.keys.is(event, action, options);
    if (event.target.closest && event.target.closest(".prefs-pop, .sd-menu, .hm, .edit-name-bar")) return; // the Preferences popup records keys; a menu (core/menu.js) takes its own keys; the clock's dropdown and the slide's name field have their own
    if ((/^Arrow/.test(key) || (key === "Escape" && window.SlidePicker.looking() !== null)) && !mod && !event.altKey && event.target.closest && event.target.closest(".sp-picker .sp-card")) return; // (a picker's tiles step with the arrows, and Esc takes their look back: core/picker.js)
    if (drag && is("editor.back", { held: true })) { stop(); cancelDrag(); return; } // (Alt or Shift may still be held for the drag) // a drag in mid-air is put back; the pointer still down does nothing more
    if (is("editor.save")) { stop(); if (!viewing) saveAndClose(); return; }
    if (is("editor.code")) { stop(); toggleCode(); return; } // works while typing too
    // A new slide after this one, and find (and replace) in the talk: from anywhere on the page, as in PowerPoint.
    if (is("editor.new-slide") && window.SlideOutline && deck.name) { stop(); endText(); window.SlideOutline.newSlide(); return; }
    if ((is("editor.find") || is("editor.replace")) && window.SlideFind && deck.name) { stop(); endText(); window.SlideFind.open(is("editor.replace")); return; }
    // Undo and Redo from a button of the floating toolbar (focus is left there after its menu closes by Esc): the slide's, as anywhere.
    if ((is("editor.undo") || is("editor.redo")) && event.target.closest && event.target.closest(".edit-float") && !/^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) {
      stop();
      if (is("editor.redo")) travel(1); else if (window.SlideWorkspace && window.SlideWorkspace.undo) window.SlideWorkspace.undo(); else travel(-1);
      return;
    }
    if (event.target.closest && event.target.closest(".ws-ui, .edit-gallery, .tb-menu, .tb-pop, .tb-shape-text, .edit-float, .ex-dialog, .tx-size, .cp-picker, .ask-dialog, .ask-grid, .edit-overflow-menu, dialog.core-ask, dialog.fonts-window, .mb-sheet")) return; // Help's sheets (menubar.js), the overflow menu, the tool's own questions (SlideCore.ask), the editor page's slide list and dialogs, the layout gallery, the bar's menus, a shape's words being typed, the Export dialog, the size box, the colour picker and ask.js's questions have their own keys
    if (ui.savePop && is("editor.back")) { stop(); closeSavePop(); return; } // (the save popup is a menu's layer: Esc closes it alone)
    if (is("editor.focus")) { stop(); setFocus(focusNow === "slide" ? "handout" : "slide"); return; }
    if (coding && event.target.closest && event.target.closest(".edit-code")) return; // the text area has its own keys (code.js)
    if (event.target.closest && event.target.closest(".edit-notes, .hd-doc")) return; // and so have the speaker notes and the handout (manuscript.js)
    if (viewing || ui.compare) {
      // An old version is on screen: Esc goes back to the current slide, the history key closes the panel.
      stop();
      if (is("editor.back")) { if (ui.compare) closeCompare(); else backToCurrent(); }
      else if (is("editor.history")) closeHistory();
      return;
    }
    if (window.SlideToolbar.keys(event)) return;
    if (is("editor.insert") && focusNow === "slide") {
      // The whole Insert menu, whatever is chosen (as PowerPoint's Alt, N): under the row's Insert, or at the slide's top left.
      stop();
      const r = section.getBoundingClientRect();
      window.SlideToolbar.openInsert({ getBoundingClientRect: () => ({ left: r.left + 12, bottom: r.top + 12, top: r.top }), focus() {} });
      return;
    }
    if (editing) {
      event.stopPropagation();
      if (is("editor.back")) { stop(); endText(); }
      else if ((editing.cell || editing.inCell) && window.SlideTables && window.SlideTables.typingKey(event)) stop(); // (a cell's Tab, arrows at its edges, Ctrl+A: editor/tables.js)
      else if (editing.code && !is("text.next-box") && !is("editor.undo") && !is("editor.redo")) { if (codeKey(event)) stop(); }
      else if (is("text.next-box")) { stop(); event.stopImmediatePropagation(); nextBox(); } // (before plain Enter; the page's Present key, workspace.js, never sees it)
      else if (key === "Enter" && !event.shiftKey && !mod) { stop(); if (editing.box) splitBox(); else splitText(); } // typing, not an action
      else if (key === "Enter" && event.shiftKey && !mod) { stop(); document.execCommand("insertLineBreak"); } // a new line in the same paragraph
      else if ((key === "Backspace" || key === "Delete") && !mod && !event.shiftKey && !event.altKey) {
        if (editing.box) { if (joinBox(key === "Backspace" ? -1 : 1)) stop(); return; }
        const place = caretPlace();
        if (place && (key === "Backspace" ? place.start : place.end) && joinText(key === "Backspace" ? -1 : 1)) stop();
      }
      else if (is("editor.undo") || is("editor.redo")) { stop(); travelTyping(is("editor.undo") ? -1 : 1); }
      else if (is("text.bold")) { stop(); format("bold"); }
      else if (is("text.italic")) { stop(); format("italic"); }
      else if (is("text.underline")) { stop(); format("underline"); }
      else if (is("text.strikethrough")) { stop(); format("strikeThrough"); }
      else if (is("text.link")) { stop(); format("createLink"); }
      else if ((is("text.level-in") || is("text.level-out")) && (editing.box || editing.source.localName === "li")) { stop(); listLevel(is("text.level-in") ? 1 : -1); }
      else if ((is("text.indent") || is("text.outdent")) && editing.box) { stop(); levelBox(is("text.indent") ? 1 : -1); }
      else if ((is("text.indent") || is("text.outdent")) && editing.source.localName === "li") { stop(); indent(is("text.indent") ? 1 : -1); }
      else if (key.length === 1 && !mod && !event.altKey) overPlaceholder(); // (then typed)
      return;
    }
    if (event.target.closest && event.target.closest(".edit-ui") && /^(INPUT|SELECT|TEXTAREA)$/.test(event.target.tagName)) {
      if (key === "Escape") event.target.blur();
      event.stopPropagation();
      return;
    }
    // One Undo: the slide's change or the list's, whichever came last (workspace.js).
    if (is("editor.undo")) { stop(); if (window.SlideWorkspace && window.SlideWorkspace.undo) window.SlideWorkspace.undo(); else travel(-1); return; }
    if (is("editor.redo")) { stop(); travel(1); return; }
    if (focusNow === "slide" && is("editor.select-all")) { stop(); selectAll(); return; }
    if (focusNow === "slide" && is("editor.paste-in-place")) { stop(); pasteInPlace(); return; }
    if (focusNow === "slide" && is("editor.group")) { stop(); group(); return; }
    // Manual ⇄ Auto for the one thing selected (the buttons under it; Placement ▸).
    if (focusNow === "slide" && is("editor.placement")) { stop(); const mode = chosenMode(); if (mode) setMode(mode === "manual" ? "auto" : "manual"); return; }
    if (focusNow === "slide" && is("editor.ungroup")) { stop(); if (!ungroup()) toast("Select a group to ungroup it."); return; }
    // Tab and Shift+Tab with something chosen: the next thing on the slide, or the one before (with nothing chosen, Tab moves the page's focus as usual).
    if (selected && focusNow === "slide" && (is("editor.next-object") || is("editor.prev-object"))) {
      stop();
      const all = things(), k = all.indexOf(selected), by = is("editor.next-object") ? 1 : -1;
      if (all.length) select(all[((k < 0 ? (by > 0 ? -1 : 0) : k) + by + all.length) % all.length]);
      return;
    }
    if (selected && !also.length) {
      const how = [["editor.bring-to-front", "front"], ["editor.bring-forward", 1], ["editor.send-backward", -1], ["editor.send-to-back", "back"]].find(([action]) => is(action));
      if (how) { stop(); order(how[1]); return; }
      const style = [["text.bold", "bold"], ["text.italic", "italic"], ["text.underline", "underline"], ["text.strikethrough", "strikeThrough"]].find(([action]) => is(action));
      if (style && formatAll(style[1])) { stop(); return; }
      // A letter typed with one text box chosen starts typing in it, over what it says, as in
      // PowerPoint (Enter does the same); the key itself is then typed. So with a text box, a table, a
      // shape or a line chosen a bare letter types; else it may insert (below).
      if (key.length === 1 && key !== " " && !mod && !event.altKey) {
        if (typeSays().letter) { opened(["enter", "open"]); return; } // (a table: in its cell last clicked; code: all of it chosen)
        if (typableNow(selected)) { // (a title: its heading)
          if (startText(liveOf(typedIn(selected)))) chooseAll();
          return;
        }
      }
    }
    // One key inserts, as in Figma (T a text box, R a rectangle…: keys.editor.insert-…), as the Insert menu's entry does.
    if (focusNow === "slide" && !drag) {
      const insert = window.SlideTools.inserts(event);
      if (insert) { stop(); if (!event.repeat) insert(); return; }
    }
    // Esc steps out: of the history panel, of the selection, then of editing (asking about
    // unsaved changes). E is just a letter in here; it only ever starts editing.
    if (is("editor.back") && stopPlaying()) { stop(); return; } // (a sound played in place: stopped, still selected)
    if (is("editor.back")) { stop(); window.SlideToolbar.closeMenu(); if (!ui.history.hidden) closeHistory(); else if (selected && !also.length && isGroup(selected.parentElement)) select(selected.parentElement); else if (selected) select(null); else if (!window.SlideCore.shutPresented()) done(); return; }
    if (is("editor.history")) { stop(); toggleHistory(); return; }
    if (is("editor.next-slide") || is("editor.prev-slide")) { stop(); go(is("editor.next-slide") ? 1 : -1); return; }
    if (selected && !also.length && (is("text.level-in") || is("text.level-out")) && listLevel(is("text.level-in") ? 1 : -1)) { stop(); return; }
    // Arrows: a thing placed by hand nudges (Shift: 10 px), several together (nudge); a thing the layout places, alone, moves among its places.
    const arrow = [["editor.left", [-1, 0]], ["editor.right", [1, 0]], ["editor.up", [0, -1]], ["editor.down", [0, 1]]].find(([action]) => is(action, { shift: true }));
    if (arrow) {
      stop();
      const step = event.shiftKey ? 10 : 1;
      if (selected && !also.length && flowing(selected)) stepInStack(arrow[1][0], arrow[1][1]);
      else if (selected) nudge(arrow[1][0] * step, arrow[1][1] * step); else if (arrow[1][0]) go(arrow[1][0]);
      return;
    }
    if (!selected) return;
    if (is("editor.delete")) { stop(); remove(); }
    // A line holding only an equation: typed in as any line, its equation selected with the small popup (Tab edits it).
    else if (is("editor.edit-text") && window.SlideMaths && window.SlideMaths.whole(selected)) { stop(); window.SlideMaths.openSelected({ type: null }); }
    else if (is("editor.edit-text") && !also.length && opened(["enter", "open"])) stop();
    else if (is("editor.edit-text")) {
      const shown = liveOf(typedIn(selected)); // (a title: its heading)
      if (shown && textAt(shown) === shown) { stop(); if (startText(shown)) chooseAll(); }
    }
  }
  // ---- the cell typed in, as a whole (the row's tools while typing in a cell: toolbar.js, the cell kind)
  // A look given to the cell (its alignment, its font, its own size or colour cleared): what is typed so far taken, `fn`
  // changes the cell in the file and the page, one step; typing goes on where it was.
  function styleCell(fn) {
    const cell = editing && (editing.cell || editing.inCell);
    if (!cell) return false;
    takeNow();
    fn(cell);
    commit(false);
    return true;
  }
  // A change of what the cell holds (Bullets, Numbering): typing ends, `fn` changes the cell in the file, one step drawn
  // anew, and typing goes on in the same cell, its cursor at the end (the table selected throughout).
  function anewInCell(fn) {
    const cell = editing && (editing.cell || editing.inCell);
    if (!cell) return false;
    const table = cell.closest("table"), keep = list.indexOf(table), at = [...table.querySelectorAll("td, th")].indexOf(cell);
    endText();
    const again = list[keep] && [...list[keep].querySelectorAll("td, th")][at];
    if (!again) return false;
    fn(again);
    commit(true, keep);
    const now = list[keep], next = now && [...now.querySelectorAll("td, th")][at];
    if (next && liveOf(next)) { select(now); startText(liveOf(next)); }
    refresh();
    return true;
  }
  // Bullets or Numbering in the cell typed in: its paragraphs (a cell of words: its lines) a list's points; the same
  // again, its points paragraphs (one: the cell's words); the other kind, the list made that kind.
  // A cell typed in as one (its words, paragraphs and lists): the units at the cursor, as in a text thing (relist).
  function cellList(kind) {
    if (editing && editing.box && editing.cell) return relist(kind);
    return anewInCell((cell) => {
      const had = cell.querySelector(":scope > ul, :scope > ol");
      if (had && had.localName === kind) {
        const items = [...had.children];
        if (items.length === 1) cell.replaceChildren(...items[0].childNodes);
        else cell.replaceChildren(...items.map((item) => { const p = document.createElement("p"); p.append(...item.childNodes); return p; }));
      } else if (had) {
        const made = document.createElement(kind);
        for (const name of ["class", "style"]) if (had.hasAttribute(name)) made.setAttribute(name, had.getAttribute(name));
        made.append(...had.childNodes);
        had.replaceWith(made);
      } else {
        const parts = [[]];
        if (cellParas(cell)) { parts.pop(); for (const p of cell.children) parts.push([...p.childNodes]); }
        else for (const node of [...cell.childNodes]) { if (node.localName === "br") parts.push([]); else parts[parts.length - 1].push(node); }
        const made = document.createElement(kind);
        for (const part of parts) { const item = document.createElement("li"); item.append(...part); made.append(item); }
        cell.replaceChildren(made);
      }
    });
  }

  // Enter, F2 or a letter with a table chosen: typing in the cell last clicked or typed in (editor/tables.js), else the
  // first, all its words chosen so that a letter replaces them, as a text box does. Not a chart's table (its data
  // has a form of its own). False when there is no cell to type in.
  function typeInCell() {
    const shown = liveOf(inner(selected));
    if (!shown || shown.localName !== "table" || inner(selected).closest("figure.chart")) return false;
    const T = window.SlideTables, at = T && T.lastCell();
    const g = at && at.which === [...section.querySelectorAll("table")].indexOf(shown) ? T.grid(shown).g : null;
    const one = g && g[at.r] && g[at.r][at.c];
    const cell = (one && one.cell) || shown.querySelector("td, th");
    if (!cell) return false;
    // (A cell holding paragraphs or a list, as an import writes it: its first one typed in, as a click there does.)
    const text = textAt(cell.querySelector("p, li") || cell);
    if (text && startText(text)) chooseAll();
    return true;
  }

  function paste(event) {
    if (!on) return;
    const files = [...(event.clipboardData ? event.clipboardData.files : [])].filter((f) => kindOfFile(f)); // (pictures, videos, sounds)
    if (files.length) { event.preventDefault(); endText(); addFiles(files); return; }
    const text = event.clipboardData ? event.clipboardData.getData("text/plain") : "";
    plainPaste = !!(window.SlideSmartPaste && window.SlideSmartPaste.plain && window.SlideSmartPaste.plain()); // (smart paste clears it)
    if (!editing) {
      if (!clipFor(event)) return;
      // Things copied on a slide (what this browser kept is what the clipboard holds), or else plain text as a new text box.
      const clip = clipped();
      if (clip && (clip.text === text || (!text && clip.html))) { event.preventDefault(); clipIn(); return; }
      if (window.SlideSmartPaste && window.SlideSmartPaste.paste(event, text, host)) return; // (an address that becomes a video, a picture… editor/smartpaste.js)
      // From Word, Docs, a page or an email: paragraphs, lists and tables as things of their own, their bold, links… kept (review item 7).
      // One address and nothing else: a new text box holding it as a link (editor/smartpaste.js, linkOf), placed as pasted text is.
      const href = !plainPaste && window.SlideSmartPaste && window.SlideSmartPaste.linkOf(text);
      if (href) {
        event.preventDefault();
        const p = document.createElement("p"), a = document.createElement("a");
        a.setAttribute("href", href);
        a.textContent = text.trim();
        p.append(a);
        if (insert(p)) toast(`Pasted as a link. ${window.SlideCore.keys.label("editor.paste-plain")} pastes it as plain text.`);
        return;
      }
      const rich = richOf(event);
      if (rich) { event.preventDefault(); insert(together(window.SlideRichPaste.elements(rich)), true); return; }
      if (text.trim()) {
        event.preventDefault();
        // Plain text with a shape (editor/smartpaste.js, shaped): lines parted by tabs a table, indented lines a code block;
        // by hand as plain text is. Not with Ctrl+Shift+V, which pastes the lines as the paragraphs below.
        const shape = !plainPaste && window.SlideSmartPaste && window.SlideSmartPaste.shaped(text);
        if (shape) { if (insert(shape.el)) window.SlideSmartPaste.shapedSaid(host, shape.said); return; }
        // (One text box, a paragraph per line, as lines pasted while typing become.)
        const lines = text.trim().slice(0, 4000).split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
          const p = document.createElement("p");
          p.textContent = line;
          return p;
        });
        if (lines.length === 1) { insert(lines[0]); return; }
        const box = document.createElement("div");
        box.className = "el el-text";
        box.append(...lines);
        insert(box);
      }
      return;
    }
    if (editing.code) { event.preventDefault(); if (text) codeInsert(text.replace(/\r\n?/g, "\n")); return; }
    // Text comes in as plain text, whatever it looked like where it was copied. Several lines in
    // a bullet or a paragraph become as many bullets or paragraphs, as in PowerPoint.
    if (window.SlideSmartPaste && window.SlideSmartPaste.paste(event, text, host)) return;
    event.preventDefault();
    // Formatting from elsewhere (review item 7): bold, italic, underline, strikethrough, links and a list's levels kept, the
    // rest (fonts, colours, sizes) left to the theme; a table comes in as a table of its own beside the text.
    const rich = richOf(event);
    // A range of cells pasted while typing in a table's cell: the table's cells filled from this one on (tables.js, fill).
    const range = (editing.cell || editing.inCell) && window.SlideTables ? cellsPasted(rich, text) : null;
    if (range) { window.SlideTables.fill(range); return; }
    if (rich && rich.some((b) => b.tag === "table")) { insert(together(window.SlideRichPaste.elements(rich)), true); return; }
    // Pasted over a placeholder ("Click to add text"), as a key typed over it: its words replaced whole, its grey and italic gone.
    const marked = () => (editing.live.hasAttribute("data-placeholder") ? 1 : 0) + editing.live.querySelectorAll("[data-placeholder]").length, was = marked();
    if (rich || text) overPlaceholder();
    // One address and nothing else: a link, on the words selected or else the address itself (editor/smartpaste.js), as one
    // step: what was typed before it is taken first, so Ctrl+Z comes back to the text before the paste.
    const href = !plainPaste && window.SlideSmartPaste && window.SlideSmartPaste.linkOf(text);
    if (href && editing.live.contains(event.target)) {
      takeNow();
      if (window.SlideSmartPaste.putLink(href, text.trim(), marked() < was)) { takeNow(); return; }
    }
    if (rich) {
      const said = window.SlideRichPaste.lines(rich);
      if (said.length > 1 && editing.box) { pasteBox(said, true); return; }
      if (said.length > 1 && /^(li|p)$/.test(editing.source.localName)) { pasteLines(said.map((line) => line.html), true); return; }
      document.execCommand("insertHTML", false, said.map((line) => line.html).join(" "));
      return;
    }
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length > 1 && editing.box) { pasteBox(lines); return; }
    if (lines.length > 1 && /^(li|p)$/.test(editing.source.localName)) { pasteLines(lines); return; }
    document.execCommand("insertText", false, text.replace(/\s*\n\s*/g, " "));
  }
  // The cells of a range pasted, each row's as HTML: a table and nothing else from a spreadsheet, a page or a document,
  // or plain text in rows and tab-parted columns (a spreadsheet's plain copy); else null.
  function cellsPasted(rich, text) {
    const blocks = rich ? rich.filter((b) => !(b.tag === "p" && !b.html.replace(/<br\s*\/?>|&nbsp;|\s/g, ""))) : [];
    if (blocks.length === 1 && blocks[0].tag === "table") return blocks[0].rows;
    if (rich || plainPaste || !text.includes("\t")) return null;
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return text.replace(/(\r?\n)+$/, "").split(/\r?\n/).map((line) => line.split("\t").map((one) => esc(one.trim())));
  }
  // The clipboard's formatting worth keeping (editor/richpaste.js), or null: plain text, or HTML this editor put there
  // itself (things copied on a slide come back by clipIn), or Ctrl+Shift+V (smart paste's plain paste, which keeps none).
  let plainPaste = false;
  function richOf(event) {
    if (!window.SlideRichPaste || !event.clipboardData || plainPaste) return null;
    return window.SlideRichPaste.read(event.clipboardData.getData("text/html"));
  }
  // Text pasted from Word, Docs or a page as things (step 4c): paragraphs, headings, quotes and lists next to each other
  // in one text thing; anything else (a table) a thing of its own between them. It goes into the slide's layout like the
  // text it is (insert's `flow`; RELAY for Benjamin, 2026-12-03), not placed by hand as a new text box or shape is.
  function together(els) {
    if (!window.SlideSource.THINGS.rules()) return els;
    const out = [];
    let into = null;
    for (const el of els) {
      if (BLOCK.test(el.localName) || isList(el)) { if (!into) { into = window.SlideSource.THINGS.make("text"); out.push(into); } into.append(el); } else { into = null; out.push(el); }
    }
    return out;
  }
  function pasteLines(lines, rich) {
    const { live: shown, source: el } = editing;
    document.execCommand(rich ? "insertHTML" : "insertText", false, lines[0]);
    const range = getSelection().getRangeAt(0);
    const tail = document.createRange();
    tail.selectNodeContents(shown);
    tail.setStart(range.endContainer, range.endOffset);
    const rest = document.createElement("div");
    rest.append(tail.extractContents());
    let before = el, last = el;
    for (const line of lines.slice(1)) {
      const next = document.createElement(el.localName);
      if (el.className) next.className = el.className;
      if (rich) next.innerHTML = line; else next.textContent = line;
      before.after(next);
      before = last = next;
    }
    const length = last.textContent.length;
    last.append(clean(rest));
    endText(last);
    const made = live[endText.found];
    if (made) {
      select(objectAt(made));
      startText(made);
      // The cursor after the last pasted line, before what was right of it.
      const walker = document.createTreeWalker(made, NodeFilter.SHOW_TEXT);
      let left = length, node = walker.nextNode();
      while (node && left > node.data.length) { left -= node.data.length; node = walker.nextNode(); }
      if (node) getSelection().collapse(node, left); else getSelection().collapse(made, made.childNodes.length);
    }
  }
  // Tab and Shift+Tab in a bullet typed alone (a list with a list inside it is not typed as one box): one level in or out, as a class on the bullet (level-2,
  // level-3), so that every bullet stays a line of text that is typed in place (deck.css indents it).
  function indent(by) {
    const { source: el } = editing;
    if (el.localName !== "li") return false;
    const now = el.classList.contains("level-3") ? 3 : el.classList.contains("level-2") ? 2 : 1;
    const to = Math.max(1, Math.min(3, now + by));
    if (to === now) return true;
    const sel = getSelection(), offset = sel.rangeCount ? (() => { const r = document.createRange(); r.selectNodeContents(editing.live); r.setEnd(sel.getRangeAt(0).endContainer, sel.getRangeAt(0).endOffset); return r.toString().length; })() : 0;
    const fresh = splitFresh === el;
    endText(el);
    const k = endText.found;
    const bullet = list[k] && list[k].localName === "li" ? list[k] : el; // (typing taken in draws the slide anew: the same bullet, a new element)
    bullet.classList.remove("level-2", "level-3");
    if (to > 1) bullet.classList.add("level-" + to);
    if (!bullet.classList.length) bullet.removeAttribute("class");
    commit(true, k);
    if (fresh) splitFresh = list[k] || null; // drawn anew: the same line, a new element
    const made = live[k];
    if (made) {
      select(objectAt(made));
      startText(made);
      // A placeholder stays chosen whole, so what is typed next replaces it.
      const walker = document.createTreeWalker(made, NodeFilter.SHOW_TEXT);
      let left = offset, node = walker.nextNode();
      while (node && left > node.data.length) { left -= node.data.length; node = walker.nextNode(); }
      if (node && !(list[k] || el).hasAttribute("data-placeholder")) getSelection().collapse(node, left);
    }
    return true;
  }
  function dragOver(event) {
    if (on && event.dataTransfer && [...event.dataTransfer.types].includes("Files")) event.preventDefault();
  }
  function drop(event) {
    if (!on || !event.dataTransfer || !event.dataTransfer.files.length) return;
    event.preventDefault();
    endText();
    addFiles([...event.dataTransfer.files], section.contains(event.target) ? { ...point(event) } : null);
  }
  function click(event) {
    // A link on the slide is text to edit here, not a place to go.
    if (on && section && section.contains(event.target) && event.target.closest("a")) event.preventDefault();
  }
  function focusOut(event) {
    if (editing && event.target === editing.live && !(event.relatedTarget && event.relatedTarget.closest && event.relatedTarget.closest(".edit-ui"))) {
      setTimeout(() => { if (editing && document.activeElement !== editing.live) endText(); }, 0);
    }
  }
  function leaving(event) {
    // Saving by itself, the change goes with the page (keepalive); asked only when it cannot (autosave off, a save under way, a linked slide not yet answered).
    if (on && dirty() && !(autosaving() && saveOnLeaving())) { event.preventDefault(); event.returnValue = ""; }
  }
  let switching = false; // a slide being saved on the way to another

  // ------------------------------------------------------------------ the bars

  function button(label, title, run, more) {
    const made = el("button", { type: "button", title, ...(more || {}) }, label);
    made.addEventListener("mousedown", (event) => event.preventDefault()); // keeps the text cursor where it is
    made.addEventListener("click", () => run());
    return made;
  }

  function build() {
    ui.file = el("span", { className: "edit-file" });
    ui.versions = el("div", { className: "edit-versions" });
    ui.versionActions = el("div", { className: "edit-version-actions", hidden: true },
      button("Restore this version", "Save this version as the slide; the current one stays in the history", () => restoreVersion(false), { className: "edit-done" }),
      button("Compare with current", "Show this version and the current slide side by side", compareVersion),
      button("Back to current", "Show the current slide again (Esc)", backToCurrent));
    // A side panel as the rail's others (layout.css .sp-panel): beside the slide, which makes room for it.
    const shut = el("button", { type: "button", className: "sp-close", title: "Close this slide's versions (Esc)" }, "×");
    shut.setAttribute("aria-label", "Close this slide's versions");
    shut.addEventListener("click", () => closeHistory());
    ui.history = el("div", { className: "edit-ui edit-history", hidden: true },
      el("div", { className: "sp-head" }, el("h3", {}, "This slide's versions"), shut),
      el("div", { className: "sp-body" }, el("p", { className: "sp-note edit-history-note" }, "Each slide keeps its own versions: one for each visit with changes."), ui.versionActions, ui.versions));
    ui.picker = el("input", { type: "file", accept: "image/*,video/mp4,video/webm", hidden: true });
    ui.picker.addEventListener("change", () => { const chosen = ui.picker.files[0]; ui.picker.value = ""; if (chosen) (ui.picked || addFile)(chosen); ui.picked = null; });


    ui.shared = button("", "", askDetach, { className: "edit-shared", hidden: true });
    // A small mark says which of the two texts beside the slide it has; a click goes to the handout.
    ui.has = button("", "", () => setFocus("handout"), { className: "edit-has", hidden: true });
    ui.save = button("", "Save into the slide's file (Ctrl+S)", () => saveAndClose(), { className: "tb-save" });
    ui.save.setAttribute("aria-label", "Save");
    ui.save.insertAdjacentHTML("afterbegin", window.SlideToolbar.svg("save"));
    // The bar: always-there tools at the left, the file's state at the right (editor/toolbar.js;
    // the editor page adds Present and Share). The tools for what is selected are a row of
    // their own under it, there in both focuses, so that nothing jumps when the selection changes.
    const zones = window.SlideToolbar.build(host);
    // "Saving…", "Saved": quiet, in the bar (saving by itself).
    ui.status = el("span", { className: "edit-status" });
    ui.status.setAttribute("role", "status");
    ui.status.addEventListener("click", () => { if (ui.status.classList.contains("ask")) save(); else if (!ui.status.classList.contains("bad")) savePop(); }); // (also before anything was changed: the popup has Version history and, when synced, Sync now)
    zones.right.append(ui.status, ui.file, ui.shared, ui.has, ui.save);
    // (The familiar layout: the bar holds the title and the menus, workspace.js
    // puts them in; zones.left, Lecture notes, Code and this slide's versions, goes on the side panel's rail.)
    ui.bar = el("div", { className: "edit-ui edit-bar" }, zones.left, el("span", { className: "tb-gap" }), zones.right, ui.picker);
    ui.context = el("div", { className: "edit-ui edit-context" }, zones.lead, zones.context);
    ui.context.setAttribute("role", "toolbar");
    ui.context.setAttribute("aria-label", "Tools for what is selected");

    ui.toast = el("div", { className: "edit-ui edit-toast", hidden: true });
    ui.toast.setAttribute("role", "status");
    ui.box = el("div", { className: "edit-box", hidden: true },
      // The frame's four edges: a press there moves it (the move cursor), also while its text is being typed in.
      ...["n", "e", "s", "w"].map((side) => { const edge = el("i", { className: "edit-edge", title: "Drag to move" }); edge.dataset.edge = side; return edge; }),
      // A line's two ends, in place of the eight handles: dragged, that end moves.
      ...["from", "to"].map((which) => { const dot = el("i", { className: "edit-end", title: which === "from" ? "Drag to move where it starts" : "Drag to move where it ends" }); dot.dataset.end = which; return dot; }),
      ...["nw", "n", "ne", "e", "se", "s", "sw", "w"].map((h) => { const dot = el("i", { className: "edit-handle", title: "Drag to resize. Double-click to fit the " + (/[ew]/.test(h) && h.length === 1 ? "width" : h.length === 1 ? "height" : "size") + " to what it holds" }); dot.dataset.h = h; return dot; }),
      // The turn handle above the frame, and the angle said while turning (rotate in the style).
      el("i", { className: "edit-rotate", title: "Drag to turn (Shift: steps of 15°). Double-click to turn it straight again" }),
      el("span", { className: "edit-angle", hidden: true }));
    ui.mode = el("div", { className: "edit-mode" }, ...MODES.map((mode) => {
      const part = el("button", { type: "button", title: mode.name });
      part.dataset.mode = mode.id;
      part.setAttribute("role", "radio");
      part.setAttribute("aria-label", mode.name);
      part.innerHTML = `<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">${mode.icon}</svg><span>${mode.id === "manual" ? "Manual" : "Auto"}</span>`;
      part.addEventListener("click", (event) => { event.stopPropagation(); setMode(mode.id); });
      // Before a mode is taken, the outline shows where it would put the element: once the pointer has moved onto it, not
      // when the button came under a pointer that was there already (after a drop: Benjamin, 2026-12-22).
      part.addEventListener("pointerenter", () => {
        const b = part.getBoundingClientRect(), came = pointerWas && pointerWas.x >= b.left && pointerWas.x <= b.right && pointerWas.y >= b.top && pointerWas.y <= b.bottom;
        if (!came && selected && !also.length && !drag && mode.preview && !mode.is(selected)) mode.preview();
      });
      part.addEventListener("pointerleave", () => { if (!drag) hideSlots(); }); // (a drag passing over it keeps its own outline)
      return part;
    }));
    ui.mode.setAttribute("role", "radiogroup");
    ui.mode.setAttribute("aria-label", "Who places this element");
    ui.box.append(ui.mode);
    // (Its two parts are the registry's Placement, contextmenu.js: Manual and Auto.)
    window.SlideTools.surface("badge", () => [{ id: "placement", path: ["Under the selection"] }]);
    // A connector's places on the element under its end: the middle of each side (connectors, 2026-12-02).
    ui.ports = el("div", { className: "edit-ports", hidden: true }, ...["top", "right", "bottom", "left"].map((side) => { const dot = el("i", { className: "edit-port" }); dot.dataset.side = side; return dot; }));
    ui.marquee = el("div", { className: "edit-marquee", hidden: true }); // drag-to-select's rectangle
    document.body.append(ui.bar, ui.context, ui.history, ui.toast);

    document.addEventListener("pointerdown", pointerDown, true);
    document.addEventListener("pointermove", pointerMove, true);
    for (const kind of ["pointermove", "pointerup"]) window.addEventListener(kind, (event) => { pointerWas = { x: event.clientX, y: event.clientY }; }, true);
    // Where the pointer is over the slide (slide px), for a paste there; null when it is elsewhere (pasteNow).
    document.addEventListener("pointermove", (event) => {
      if (!on || !section || event.pointerType === "touch") { hover = null; return; }
      const r = section.getBoundingClientRect();
      hover = event.clientX >= r.left && event.clientX <= r.right && event.clientY >= r.top && event.clientY <= r.bottom ? point(event) : null;
    }, true);
    document.documentElement.addEventListener("pointerleave", () => { hover = null; });
    // Shift (the direction locked) or Ctrl (no snapping) pressed or let go during a drag counts at once, without waiting for the pointer to move.
    // (and Ctrl, which turns snapping off while held)
    const shiftDuringDrag = (event) => {
      // Tab while dragging (Benjamin, 2026-12-04): Manual and Auto switched, live; never the page's focus moving mid-drag.
      if (drag && drag.kind !== "marquee" && (event.key === "Tab" || window.SlideCore.keys.is(event, "editor.drag-placement"))) {
        event.preventDefault();
        event.stopPropagation();
        if (event.type !== "keydown" || event.repeat || !window.SlideCore.keys.is(event, "editor.drag-placement")) return;
        if (drag.kind !== "move") return;
        if (drag.many) {
          if (drag.manyMovable === false) { toast("Only things of the slide itself go into the layout: these are placed by hand here."); return; }
          drag.tab = !drag.tab;
          if (drag.changed && drag.lastPoint) pointerMove({ ...drag.lastPoint, shiftKey: !!drag.shift, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, target: document.body });
          return;
        }
        if (!drag.movable) { toast("This one is placed by hand here: only things of the slide itself go into the layout."); return; }
        drag.tab = !drag.tab;
        if (drag.changed && drag.lastPoint) pointerMove({ ...drag.lastPoint, shiftKey: !!drag.shift, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, target: document.body });
        else place();
        return;
      }
      if (!(event.key === "Shift" || event.key === "Control" || event.key === "Meta") || !drag) return;
      // (Shift is taken from its own keys while dragging: Chromium's moves made by a change of layout report it stale)
      if (event.key === "Shift") drag.shift = event.type === "keydown";
      if (!drag.changed || !/^(move|n|s|e|w|ne|nw|se|sw)$/.test(drag.kind) || !drag.lastPoint) return;
      pointerMove({ ...drag.lastPoint, shiftKey: drag.shift !== undefined ? drag.shift : event.shiftKey, ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, target: document.body });
    };
    window.addEventListener("keydown", shiftDuringDrag, true);
    window.addEventListener("keyup", shiftDuringDrag, true);
    document.addEventListener("pointerup", pointerUp, true);
    document.addEventListener("keydown", keyDown, true);
    document.addEventListener("paste", paste, true);
    // Typing: its text is taken in after a pause (typedSoon), never in the middle of a composition.
    document.addEventListener("input", (event) => {
      if (!editing || !editing.live.contains(event.target)) return;
      if (editing.code && !composing) codePaint();
      typedSoon();
      markEmpty();
      if (ui.nameBar && !ui.nameBar.querySelector(".edit-name").textContent) showName(); // (called by its heading, as it is typed)
      // The box follows its text as it is typed: its height (fit to text), its text's size (shrink), its outline and handles.
      if (window.SlideShapes) window.SlideShapes.fit(section);
      place();
      window.SlideToolbar.placeFloat();
    }, true);
    // The placeholder's grey and italic go at the first key typed (the file loses the mark when the text is taken in).
    document.addEventListener("beforeinput", (event) => { if (editing && editing.live.contains(event.target) && editing.live.hasAttribute("data-placeholder")) editing.live.removeAttribute("data-placeholder"); }, true);
    // The row of tools and the floating toolbar say what is at the cursor (Bold lit, the size), as the cursor moves.
    let cursorTick = 0;
    document.addEventListener("selectionchange", () => {
      if (!editing || document.activeElement !== editing.live) return; // (not while the size box is typed in)
      cancelAnimationFrame(cursorTick);
      cursorTick = requestAnimationFrame(() => { if (editing && document.activeElement === editing.live) window.SlideToolbar.update(); });
    });
    document.addEventListener("compositionstart", () => { composing = true; }, true);
    document.addEventListener("compositionend", () => { composing = false; if (editing && editing.code) codePaint(); typedSoon(); }, true);
    document.addEventListener("copy", copyEvent, true);
    document.addEventListener("cut", cutEvent, true);
    document.addEventListener("contextmenu", contextMenu, true);
    document.addEventListener("dragover", dragOver);
    document.addEventListener("drop", drop);
    document.addEventListener("click", click, true);
    document.addEventListener("focusout", focusOut);
    window.addEventListener("beforeunload", leaving);
    window.addEventListener("resize", () => { if (on) place(); });
    // A picture of the slide that arrives after the slide was drawn (one fetched only when its slide came, theme/deck.js's
    // lazy pictures; in Firefox any): what its size moves is laid out and measured again, as show() does, its
    // connectors laid anew, and what a step committed before it arrived owes written into that step (payOwed).
    // One that fails counts as arrived.
    const arriving = (event) => {
      if (!on || drag || !section || event.target.localName !== "img" || !section.contains(event.target)) return;
      if (window.SlideShapes) { window.SlideShapes.fit(section); window.SlideShapes.connect(section); }
      payOwed();
      place();
      overflowSoon();
    };
    document.addEventListener("load", arriving, true);
    document.addEventListener("error", arriving, true);
    Reveal.on("slidechanged", async () => {
      if (!on || busy) return;
      // Another slide was opened while editing. With unsaved changes the talk first goes back
      // to the slide they are on and asks: save, discard, or stay. Then the new slide is edited.
      const to = Reveal.getIndices(), left = index;
      closeHistory();
      closeGallery();
      endText();
      // What was typed in a panel in the last instant counts as a change too.
      if (coding) window.SlideCode.flush();
      if (window.SlideManuscript) window.SlideManuscript.flush();
      if (dirty() && autosaving() && !(coding && window.SlideCode.broken(history[at]))) {
        // Saving by itself: the slide left is saved on the way, with no question; only if that
        // cannot be done (an outside change, a linked slide, answered Cancel) does the talk go back to it.
        if (switching) return;
        switching = true;
        const done = await save();
        switching = false;
        if (!done) { quietly(() => Reveal.slide(Reveal.getIndices(section).h)); return; }
        const now = Reveal.getIndices(); // (the slide may have moved on again meanwhile)
        quietly(() => { window.SlideDeck.render(left, deck.slides[left].text, false); Reveal.slide(now.h, now.v); });
        open();
        return;
      }
      if (dirty()) {
        quietly(() => Reveal.slide(Reveal.getIndices(section).h));
        if (!(await settle())) return;
      }
      quietly(() => { window.SlideDeck.render(left, deck.slides[left].text, false); Reveal.slide(to.h, to.v); });
      open();
    });
    // The tab is hidden or the page goes: what is not saved yet is saved now.
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden" && on && autosaving()) autosave(); });
    window.addEventListener("pagehide", () => { if (on && autosaving()) saveOnLeaving(); closeEntry(true); });
  }

  // ------------------------------------------------------------------ in and out

  function open() {
    const slide = Reveal.getCurrentSlide();
    const top = slide.closest(".slides > section");
    index = top.dataset.at === undefined ? -1 : Number(top.dataset.at); // the slide's place in the talk; the same file may stand at another place too
    const alone = index >= 0 && [...document.querySelectorAll(".reveal .slides > section")].filter((s) => s.dataset.at === top.dataset.at).length === 1;
    if (!alone || top.querySelector("section")) {
      if (on) leave(); else root.classList.remove("editing"); // (left paused: outline.js's refresh)
      ui.toast.hidden = true;
      toast("This slide's file holds several slides; it can only be changed as a file.", true);
      return false;
    }
    on = true;
    root.classList.add("editing");
    ui.bar.hidden = ui.context.hidden = false;
    restart(deck.slides[index].text);
    // A visit to a slide is a new entry of its version history: the last one closes.
    closeEntry();
    entry = newEntry();
    sharedOk = false;
    clearTimeout(saveTimer);
    pendingAt = -1;
    lastSaved = version = rule = lastVersion = null;
    entrySteps = 0;
    phaseTo("");
    show(history[0]);
    takeUpSteps(slideKey());
    return true;
  }

  // `paused`: the talk is only drawn again in place (outline.js's refresh) and editing opens again at
  // once, so the bar and the row of tools stay on screen (hiding them made the whole top blink).
  function leave(paused) {
    on = false;
    section = null;
    selected = editing = drag = viewing = null;
    if (coding) window.SlideCode.close();
    coding = false;
    closeCompare();
    // (Kept while paused: the class on the root styles every slide of the page again, twice in a row.)
    if (paused !== true) root.classList.remove("editing");
    for (const part of paused === true ? [ui.history] : [ui.bar, ui.context, ui.history]) part.hidden = true;
    root.classList.remove("slide-versions");
    ui.box.remove();
    // (Paused, editing opens again at once and turns the keys off again: reveal's configure costs a full
    // sync of every slide, a good part of a new slide's time in a long presentation.)
    if (paused !== true) Reveal.configure({ keyboard: true });
    document.dispatchEvent(new Event("deck-editing"));
  }

  async function toggle() {
    if (!ui.bar) build();
    if (!on) {
      window.SlideDeck.closeOverview();
      const keys = !open(); // (reveal's own keys only on a slide that cannot be edited here)
      if (Reveal.getConfig().keyboard !== keys) Reveal.configure({ keyboard: keys });
      document.dispatchEvent(new Event("deck-editing"));
      return;
    }
    done();
  }

  // Leaves editing: Esc, the Done button, or the pencil again. Unsaved changes are asked
  // about first (Save, Discard, or Cancel to stay); nothing is saved or lost silently.
  async function done() {
    if (!on || ui.answer) return;
    if (root.classList.contains("workspace")) return; // on the editor page there is nothing to leave to
    closeHistory();
    if (!(await settle())) return;
    quietly(() => window.SlideDeck.render(index, deck.slides[index].text, false));
    leave();
  }

  // ------------------------------------------------------------------ what the toolbar works through (editor/toolbar.js)

  // The reference of this slide at its place in the talk: its own hidden and transition.
  function occurrence() {
    if (!deck.name || !deck.outline || !window.SlideCore) return null; // a slide opened by itself has no place in a presentation
    let n = -1;
    for (const entry of window.SlideCore.outline.walk(deck.outline)) {
      if (window.SlideCore.outline.isChapter(entry.item)) continue;
      n += 1;
      if (n === index) return entry.item;
    }
    return null;
  }
  function setFocus(to) {
    if (to === focusNow || viewing || ui.answer || !window.SlideHandout) return;
    endText();
    // Leaving a focus saves what it changed (saving by itself), as leaving a slide does.
    if (autosaving() && dirty()) save().then(() => window.SlideHandout.focus(to));
    else window.SlideHandout.focus(to);
  }
  // Where the layout puts a thing, and a drag among its places (editor/placement.js).
  const { flowing, autoThing, flowIn, slotsFor, nearest, areasNow, areaAt, placeAt, reflow, areaIn, hideSlots, showSlots, lastUpTo, areaForNew, moveTo, autoPlace, slotName, enterAuto, leaveAuto, autoAt, clearStands, glide, enterManyAuto, leaveManyAuto, manyAt, dropManyAuto } = window.SlidePlacement({
    now: { get on() { return on; }, get plan() { return plan; }, get section() { return section; }, get worked() { return worked; }, get source() { return source; }, get drag() { return drag; }, get selected() { return selected; }, get also() { return also; }, get LOOKS() { return LOOKS; }, get index() { return index; } },
    el, ui, deck, scale, liveOf, sourceOf, rectOf, lifted, content, isObject, setStyle, unplaced, layoutNow, planLayout, place, guides, commitChosen });
  // The "Runs over ▾" marks (editor/overflow.js): what they measure read fresh each time, and the helpers they change the slide with.
  const overflow = window.SlideOverflow({ now: () => ({ on, index, plan, source, section, drag, LOOKS }), el, toast, ui, deck, liveOf, rectOf, sourceOf,
    setStyle, endText, commit, retext, scale, planLayout, whenPictures });
  // Several things selected: the box around them, resized and turned together (editor/several.js).
  const several = window.SlideSeveral({ drag: () => drag, section: () => section, liveOf, rectOf, boxOf, turnOf, frameOf, originOf, lifted, isGroup, isMedia, isLineSvg, inner, px, SNAP,
    hasHeight: (el) => FITS.test(tagOf(el)) || kindOf(el) === "table", styleOf, setStyle, membersOf, scaleMembers, fullOf, snapLines, snap, snapping, scale, place,
    fillGuides, drawEnds, writeEnds, loosen, liftAll, sayAngle, commitChosen });

  const host = {
    deck, el, button, toast, ui, get W() { return W; }, H, // (the slide's size: 1280 × 720 unless the presentation, or the slide itself, says another)
    get selected() { return selected; },
    get also() { return also; },
    get editing() { return editing; },
    get coding() { return coding; },
    // What a drag is doing once it moves ("move", "flow" for an Auto thing among the layout's places, "many", a handle's "e", "nw"…), else null (smart guides, areas.js).
    get snapping() { return snapping(); },
    get dragging() { return drag && drag.changed ? (drag.many ? "many" : drag.auto ? "flow" : drag.kind) : null; },
    // The layout's areas where they are drawn on this slide now (placement.js areasNow: the outlines, the layout panel,
    // a drop's hit-test all ask here), the area at a point of the slide, and, while a thing is dragged among the
    // layout's places, the area it lands in if let go now.
    areasNow: (fresh) => areasNow(fresh), areaAt: (p, areas) => areaAt(areas || areasNow(), p),
    get dropArea() { const at = drag && drag.changed && (drag.auto || drag.stands) ? drag.at : null; return at ? at.area || at.name || null : null; },
    // What the drag snapped to, for the guides areas.js draws: the lines it snaps to with whose each is (snapLines), the
    // line each direction snapped to ({ x, y }), an Auto thing's side at its area's edge ({ x, y }) and that area's box.
    get guide() {
      if (!drag || !drag.changed) return null;
      const full = drag.full;
      return { lines: drag.lines || null, hit: drag.hit || null, fill: drag.fill || null, area: full ? { x: full.left, y: full.top, w: full.w, h: full.h } : null };
    },
    // For editor/areas.js (Put in the layout's area): the layout's places as the drag measures them.
    areaKit: { slotsFor: (shown) => slotsFor(shown), reflow, moveTo: (el, ref, area) => moveTo(el, ref, area), unplaced: (el) => unplaced(el), content: () => content(),
      giveAreas: (els) => giveAreas(els), flowIn: (area) => flowIn(area),
      showSlots: (found, current) => showSlots(found, current), hideSlots: () => hideSlots(), get W() { return W; }, H, SNAP },
    state: () => ({ canUndo: at > 0 || Boolean(window.SlideOlder && window.SlideOlder.more(host)), canRedo: at < history.length - 1, history: !ui.history.hidden }),
    focus: () => focusNow,
    setFocus,
    // (smartpaste.js: the step just committed once its pictures are here and what it owes is written into it, payOwed)
    paid: async () => { await pictures(); payOwed(); },
    liveOf, rectOf, scale, isLineSvg, styleOf, setStyle, lift, lifted, whenPictures, place, refresh, endText, format, formatAll, order, resetPlace, setFit, slotted, inlineMaths, listLevel, fits: (el) => !!el && FITS.test(tagOf(el)),
    startText: (shown) => startText(shown),
    // For the types' own editing (tools/media.js, table.js, code.js): the selected sound played, a table's cell or code typed in.
    playInPlace: () => playInPlace(), typeInCell: () => typeInCell(),
    startCode: (event, word) => { const code = codeIn(selected); if (!code) return false; if (startCode(code, event) && word) selectWord(); return true; },
    // For editor/text.js: what is typed taken into the file as a step now (typing goes on), all of the text being typed chosen.
    takeNow: () => takeNow(), chooseAll: () => chooseAll(),
    // For toolbar.js, typing in a table's cell: a look given to the cell, Bullets or Numbering in it.
    styleCell: (fn) => styleCell(fn), cellList: (kind) => cellList(kind),
    // For tools/text.js: Bullets and Numbering per paragraph, the list at the cursor, a text's units, the typed text taken as a step.
    relist: (kind) => relist(kind), listAt: () => listAt(), unitsOf: (el) => unitsOf(el), stepBox: () => stepBox(),
    typableNow,
    remove, travel, save, openGallery, toggleCode, showCode: (el) => showCode(el === undefined ? selected : el), toggleHistory, addText, addFile,
    // For the clock's dropdown (core/history.js): this slide's versions, one shown in the slide's place, restored, or back to the current.
    versions: {
      list: () => window.SlideCore.get(address("/api/history")),
      async preview(version) {
        if (!viewing && !(await settle())) return false;
        if (coding) await toggleCode();
        if (!ui.history.hidden) closeHistory();
        select(null);
        await viewVersion(version);
        return !!viewing;
      },
      restore: () => restoreVersion(true),
      back: () => backToCurrent(),
      shown: () => (viewing ? viewing.id : null),
    },
    // For editor/older.js: the slide's file and first step, and an older text put before it as a
    // step of its own (shown, so Ctrl+Y comes forward again; saved by itself as any change is).
    slideFile: () => (index >= 0 && deck.slides[index] ? deck.slides[index].file : ""),
    steps: () => history.slice(), atFirst: () => at === 0,
    olderStep(text) { endText(); history.unshift(text); if (savedAt >= 0) savedAt += 1; at = 0; show(history[0]); refresh(); },
    // For the menu bar (menubar.js): the clipboard of things, Select all, the order of things.
    // Turning and flipping (Arrange → Rotate, the right-click menu; crop.js measures a turned picture by its own box).
    turn: (to, by) => turn(to, by), flip: (axis) => flip(axis), askTurn: () => askTurn(), turnOf: (shown) => turnOf(shown), boxOf: (shown) => boxOf(shown),
    clipOut: (cut) => clipOut(null, cut), clipIn: () => clipIn(), pasteInPlace: () => pasteInPlace(), duplicate: () => duplicate(), pasteFromMenu: () => pasteFromMenu(), clipped: () => !!clipped(), selectAll: () => selectAll(), changedAt: () => changedAt,
    // Groups (Ctrl+G, Ctrl+Shift+G): for the row, the floating toolbar and the menu bar.
    group: () => group(), ungroup: () => ungroup(), isGroup, originOf: (el) => originOf(el),
    // The layouts, for the row's Layout group (toolbar.js): their names, the slide's now, the name shown, and taking one as a step.
    layouts: () => LAYOUTS, layoutNow: () => layoutNow(), layoutLabel: (name) => layoutLabel(name), setLayout: (name) => setLayout(name),
    // For editor/draw.js: a new element into the slide (returns it as it is in the file), the
    // file's markup parsed, a pointer's place in slide px, the element in the file for one in
    // the page, the slide in the page.
    insert: (el, flow) => insert(el, flow), parse: (markup) => parse(markup), point: (event) => point(event), sourceOf: (el) => sourceOf(el),
    slideShown: () => section, select: (el) => { select(el); refresh(); },
    // For editor/matching.js (Select matching): the slide's things, and several selected at once (the first the main one).
    // For editor/layers.js (the Layers panel): the slide's (or a group's) things as layers, a parent's things written in a
    // new order (an old z-index dropped: the file's order decides), whether a thing is placed by hand.
    layersOf: (parent) => layersOf(parent || content()), content: () => content(), isObject: (el) => isObject(el), handLayer: (el) => handLayer(el),
    writeOrder: (parent, els) => { for (const one of els) if (styleOf(one, "z-index")) setStyle(one, { "z-index": null }); return writeLayers(parent, [{ els }]); },
    things: () => things(), selectThese: (els) => { endText(); const list = els.filter((one) => one && liveOf(one)); selected = list[0] || null; also = list.slice(1); place(); refresh(); },
    // For drawing connectors (draw.js): an element's place near a point, and an element's id for an attachment.
    snapPort: (p, except, loose) => snapPort(p, except, loose), hidePorts: () => hidePorts(), idFor: (shown) => idFor(shown),
    commit: (again) => commit(again),
    // For editor/tables.js: a press that became a selection of cells moves nothing (the drag begun on the table let go).
    dropDrag() { if (!drag) return; drag = null; root.classList.remove("edit-dragging"); guides(null, null); },
    // A change of structure, after which `el` (in the source) is what is selected.
    commitSelect(el) {
      let k = [...source.querySelectorAll("*")].indexOf(el);
      commit(true, k);
      k = commit.kept; // (moved if it went in front: layer)
      if (k >= 0 && list[k] && isObject(thingOf(list[k]))) select(thingOf(list[k]));
      refresh();
    },
    reselect() { place(); refresh(); },
    // The text thing a box's own settings go on (data-valign, data-fill, data-pad, the border, data-block: the wrapper's,
    // format/rules): the wrapper of a text thing, whatever it holds (a heading's too), for `el` the wrapper or what it
    // holds alone. Null for a paragraph among others, and for every other type.
    // A thing's attribute read from its side (the wrapper's own, or what it shows: slidetext.js THINGS.sideOf), and the helpers.
    attr: (el, name) => sideOf(el, name).getAttribute(name), inner, thingOf, isThing, typeOf, asThing,
    textThing(el) {
      if (!el) return null;
      const thing = thingOf(el);
      return isThing(thing) && typeOf(thing) === "text" ? thing : null;
    },
    oneLayer: LAYOUT_ONE_LAYER,
    // For the right-click menus (contextmenu.js): Manual or Auto for what is selected, and Move to area's choices (null without areas).
    modeOf: (el) => { const mode = placeable(el) && modeOf(el); return mode ? mode.id : ""; }, chosenMode: () => chosenMode(), setMode: (id) => setMode(id),
    areaChoices: (el) => (plan && el && el.parentElement === sectionIn(source) && !el.matches("aside, script, style, template") ? areaChoices(el) : null),
    stackSize, stackSizeOf,
    // A thing the layout places in the slide's stacks (not a group's member, not one placed by hand): it has a Size.
    inStack: (el) => !!el && el.parentNode === content() && isObject(el) && !lifted(el) && !el.matches("aside"),
    onTop(el) { if (lifted(el)) rising.add(el); }, // placed by hand: last in its parent's order at the next commit (layer)
    shrink: (img) => window.SlideCrop.shrinkAsked(img), folderUrl, // (crop.js: shrinking a large picture, the slide's folder for it)
    pickFile(accept, then) { ui.picker.accept = accept; ui.picked = then; ui.picker.click(); setTimeout(() => { ui.picker.accept = "image/*,video/mp4,video/webm"; }, 1000); },
    async uploadAs(blob) {
      try { return await upload(blob, blob.name || "picture.png"); } catch (error) { toast("Not added: " + error.message, true); return null; }
    },
    // Insert → Video… (cohesion audit 4): the tool's own question, titled, Esc cancels; a file instead by its left button.
    videoForm() {
      SlideCore.ask({ title: "Insert a video", text: "Paste the address of a YouTube video, or choose a video file on this computer (it is copied into the slide's folder).",
        fields: [{ name: "address", label: "YouTube address" }, { name: "start", label: "Start at (optional)", hint: "minutes:seconds, or hours:minutes:seconds, as 1:15:26" }],
        action: "Insert", check: (v) => (v.address ? "" : "Paste a YouTube address first, or choose a file."),
        aside: { label: "Choose a file…", run: () => ui.picker.click() } })
        .then((said) => { if (said) addYouTube(said.address, said.start); });
    },
    // Insert → Audio…: a sound file chosen on this computer, copied into the slide's folder, its player placed by hand.
    addAudio() { host.pickFile(AUDIO_ACCEPT, addFile); },
    addCode() {
      insert(window.SlideTools.type("code").make()); // (selected: a letter then types in it)
      // (coloured at once: in a talk that had no code the highlighter is fetched now, theme/deck.js needCode)
      window.SlideDeck.needCode().catch(() => toast("The code is coloured once the page is loaded again."));
    },
    // Insert → Equation (Benjamin via RELAY, 2026-12-03: equations are text). While typing: an inline formula, \( \),
    // at the cursor, its field open (the words selected its TeX). Else a new text box, placed as new things are,
    // holding one display formula, \[ \] (there is no equation thing: Benjamin (RELAY), 2026-12-10), its field open with
    // the example chosen to type over.
    async addMaths() {
      await window.SlideMaths.ready();
      if (editing) { inlineMaths(); return; }
      const { make, size } = window.SlideTools.type("equation"), p = make();
      if (!areaForNew()) p.setAttribute("style", `width:${size.w}px`); // (in an area: as wide as its words)
      const made = insert(p);
      const shown = made && liveOf(made);
      if (!shown || !startText(shown)) return;
      if (window.SlideMaths) window.SlideMaths.pickIn(shown, null, "all");
    },
    occurrence,
    background: () => { const now = wrapper(); return (now && [...now.classList].find((name) => name.startsWith("bg-"))) || ""; },
    // The slide's own background colour in its file (data-background-color, #rrggbb), or "".
    backgroundColour: () => { const now = wrapper(), v = now && now.getAttribute("data-background-color"); return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : ""; },
    // A theme background (a bg-* class), or with `colour` one of one's own (the colour picker, core/colour.js); one replaces the other.
    setBackground(name, all, colour) {
      retext(sectionText((now) => {
        now.classList.remove(...all.filter(Boolean));
        if (name) now.classList.add(name);
        if (colour) now.setAttribute("data-background-color", colour); else now.removeAttribute("data-background-color");
      }, !!(name || colour)));
    },
    // The picture behind the slide: its file, its size ("contain": all of it; "": it fills the slide) and how much of it shows
    // over the slide's colour (background.js, the veil). Set: only what is given changes; image "" takes all of it away,
    // and the colour the veil gave.
    backgroundPicture: () => {
      const now = wrapper(), get = (name) => (now && now.getAttribute("data-background-" + name)) || "", much = parseFloat(get("opacity"));
      return { image: get("image"), size: get("size"), opacity: much >= 0 && much < 1 ? much : 1 };
    },
    setBackgroundPicture({ image, size, opacity, veil }) {
      const VEILS = ["bg-dark", "bg-white"];
      retext(sectionText((now) => {
        const put = (name, value) => (value ? now.setAttribute("data-background-" + name, value) : now.removeAttribute("data-background-" + name));
        const veiled = now.hasAttribute("data-background-opacity");
        if (image !== undefined) put("image", image);
        if (size !== undefined || image === "") put("size", size);
        if (opacity !== undefined || image === "") put("opacity", opacity < 1 ? String(Math.round(opacity * 100) / 100) : "");
        if (veil || (veiled && (veil === "" || image === ""))) now.classList.remove(...VEILS);
        if (veil) { now.classList.remove(...[...now.classList].filter((name) => name.startsWith("bg-"))); now.classList.add(veil); put("color", ""); }
      }));
    },
    // A class on the slide's own <section> (the two columns' "top", say), on or off.
    sectionHas: (name) => { const now = wrapper(); return !!(now && now.classList.contains(name)); },
    setSectionClass(name, on) {
      retext(sectionText((now) => now.classList.toggle(name, !!on), true));
    },
    // Slide → Use the presentation's theme: the slide's own colours, text sizes, background and what a PowerPoint
    // file's master put on it taken away (slidetext.js themeOnly), one step that Ctrl+Z takes back. Answers how many
    // things changed (0: nothing to do, no step).
    useTheme() {
      endText();
      const tree = source.cloneNode(true);
      const n = window.SlideSource.themeOnly(tree);
      if (n) retext(withAreas(tree, plan));
      return n;
    },
    // Slide → Slide size… → Make it this page's size (workspace.js slideFit): the size the slide says it was made for
    // (data-size on its section; null: none said, which is 16:9), one step that Ctrl+Z takes back. The slide is laid
    // out at that size from now on, wherever it is shown; nothing on it is moved.
    setSize(name) {
      retext(sectionText((now) => { if (name) now.setAttribute("data-size", name); else now.removeAttribute("data-size"); }));
    },
    async setTransition(name) {
      if (!window.SlideOutline) return;
      window.SlideOutline.act("transition", index, index, name || null);
    },
    toggleHidden() { if (window.SlideOutline) window.SlideOutline.act("hide", index, [index]); },
  };

  // Ctrl+Enter while typing (review item 6, as PowerPoint): typing goes on in the next text on the slide, its words
  // selected so typing replaces them; after the last one a new text in the first empty area (a new slide holds only its
  // title), and with none empty, or from a text left empty, a new slide with the cursor in its title.
  const typableThing = (one) => typableNow(one);
  function nextBox() {
    const before = things(), k = before.indexOf(selected);
    endText();
    const all = things(), gone = all.length < before.length; // (a text left empty is gone)
    const next = all.slice(k + (gone ? 0 : 1)).find(typableThing), room = !next && !gone && areaForNew();
    if (room && room.empty) { addText(); return; }
    if (!next) {
      if (window.SlideOutline && deck.name) window.SlideOutline.newSlide();
      return;
    }
    select(next);
    if (startText(liveOf(typedIn(next)))) chooseAll();
  }

  // A new slide just made (outline.js): the cursor in its title, its placeholder words selected so typing replaces
  // them, the keyboard taken from the slide list (review item 3). Without a heading, the first text placeholder.
  // `words`: typed already, before the slide was there (outline.js, typedAhead).
  function typeTitle(words) {
    if (!on || !section || viewing) return false;
    const shown = [...section.querySelectorAll("h1, h2, h3, [data-placeholder]")].find((one) => {
      const src = sourceOf(one);
      return src && !src.hasAttribute("data-meta") && textAt(one) && !isMedia(src);
    });
    if (!shown) return false;
    const text = textAt(shown);
    select(objectAt(text) || sourceOf(text));
    if (!startText(text)) return false;
    if (placeholderText(text)) chooseAll();
    if (words) { overPlaceholder(); document.execCommand("insertText", false, words); }
    return true;
  }

  window.SlideEditor = {
    toggle, typeTitle, placeName, nameExtra,
    // The tools' view of the editor (toolbar.js, draw.js), for the checks to draw a shape without a pointer.
    host,
    save,
    // What code.js works through: the model's text, a preview of typed text, and an outline on the slide.
    internal: {
      el, done, toast, write, ask, settle, post: window.SlideCore.post, pause: () => leave(true), follow,
      text: () => history[at],
      // A new text of the slide file, as one step. `again` shows the slide from it (the speaker
      // notes and the handout text are written that way, so that a change made on the slide right
      // after is made to the same text and takes nothing back).
      setText(text, again) {
        if (text === history[at]) return;
        step(text);
        if (again) show(text); else refresh();
      },
      toggleCode, toggleHistory, setFocus, show, select, retext,
      // For the Theme and Layout modes (looks-mode.js): the slide's layout and the name shown for it.
      layoutNow: () => layoutNow(), layoutLabel: (name) => layoutLabel(name),
      // For the Layout panel (layout-panel.js): the slide's layout applied again from the library, as one step.
      applyLayout: (name) => setLayout(name, true),
      // (the Layout panel: this slide's text with its layout's areas written in, its things put in them; nothing changed by asking)
      areasText: (name) => layoutText(name, true),
      // (the Layout panel's look on pointing at a tile: what a click gives, `again` for the slide's own layout anew)
      layoutText: (name, again) => layoutText(name, again),
      // The selection by its number among the file's elements, so that it can be kept across showing the slide anew.
      selectedAt: () => (selected ? list.indexOf(selected) : -1),
      selectAt(k) { if (k >= 0 && list[k]) select(list[k]); },
      pickPicture: (then) => host.pickFile("image/*", then),
      uploadAs: (blob) => host.uploadAs(blob),
      get index() { return index; },
      setFocusState(to) { focusNow = to; refresh(); },
      preview(text) {
        try { show(text); return true; } catch (error) { return false; }
      },
      mark(k) {
        const one = k >= 0 ? numbered[k] : null;
        selected = one && liveOf(one) && liveOf(one) !== section ? one : null;
        place();
      },
      // Claude's suggestion for this slide shown in its place, read-only, as an old version is
      // (chat.js); Esc or unpeek() comes back to the slide being edited.
      peek(text) {
        if (ui.answer || index < 0) return false;
        closeCompare();
        endText();
        select(null);
        viewing = { id: "suggestion", date: new Date().toISOString(), text };
        show(text);
        return true;
      },
      unpeek() { if (viewing && viewing.id === "suggestion") backToCurrent(); },
      onRefresh(hook) { refreshHooks.push(hook); },
      // The layouts there are, read again (/api/looks).
      // For the code pane (code.js): one undo history for both panes, the element drawn for a
      // place in the file, and several chosen from the code at once.
      travel(step) { travel(step); refresh(); },
      // (The Code view counts the file's elements, areas too: numbered.)
      liveAt: (k) => (numbered[k] && liveOf(numbered[k])) || null,
      // The layers' rule for lines dragged in the code (any parsed element): placed by hand, and outside the layers (notes, scripts).
      handLayer: (el) => handLayer(el), unlayered: (el) => unlayered(el), parse: (text) => parse(text),
      // A source element's number in the file (its areas counted), as selectMany takes it.
      numberOf: (one) => numbered.indexOf(one),
      selectMany(ks) {
        const els = ks.map((k) => numbered[k]).filter((one) => one && liveOf(one) && one !== section);
        selected = els[0] || null;
        also = els.slice(1);
        place();
        refresh();
      },
      setLooks(looks) {
        if (!looks || !looks.layouts || !looks.layouts.length) return;
        LOOKS = looks.layouts;
        LAYOUTS = LOOKS.map((l) => l.name);
      },
      // A slide file's text written by someone else (an accepted suggestion): every place of this
      // talk that shows it takes it; the slide being edited too, when it has no changes of its own.
      fromDisk(slideFile, text) {
        let here = false;
        deck.slides.forEach((slide, place) => {
          if (slide.file !== slideFile) return;
          slide.text = text;
          if (place === index) { here = true; return; }
          quietly(() => window.SlideDeck.render(place, text, false));
        });
        if (here && !viewing) { restart(text); show(text); refresh(); }
      },
    },
    // For tests/editor-check.py: what the editor would write for a file's text, and its state.
    format: (text) => { const tree = parse(text); return withAreas(tree, flatten(tree)); },
    state: () => ({ on, file: index >= 0 ? file() : null, dirty: on && index >= 0 && dirty(), text: history[at], steps: history.length,
      // selected: what the thing shows (its tag inside the wrapper; "div" for a text of several or a group); thing: its type (format/rules), null without one
      selected: selected ? tagOf(selected) : null, thing: selected ? typeOf(selected) : null, wrapped: !!selected && isThing(selected), also: also.length, chosen: [selected, ...also].filter(Boolean).map((one) => one.outerHTML), typing: !!editing, focus: focusNow, asking: !!ui.answer, viewing: viewing ? viewing.id : null, coding, scripting: focusNow === "handout",
      shared: on && index >= 0 ? others().length : 0 }),
  };
})();
