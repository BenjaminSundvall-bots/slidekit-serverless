// builds.js: the slide's events (what happens on each click when presenting, and what follows by itself) and the
// Events panel that lists them, as PowerPoint's Animation pane. Slide → Events opens it.
//
// The file form is format/SPEC.md's Events, read and written with theme/events.js (SlideEvents). A slide whose events
// are only things shown on a click stays written as reveal.js's fragments, as before: `class="fragment"`, and
// `data-fragment-index` when the order is not the file's or several come on one click; nothing new is written and a
// slide of fragments opened and saved is the same file byte for byte. A slide that needs more (hide, highlight, play,
// an effect, a delay, a trigger that is not a click) gets its list, <aside class="events" hidden>, one <p> per event,
// its things named by id (one is given where there is none: editor.js idFor), and its fragments dropped.
//
// The panel: each event a row that reads as a sentence, the trigger as a menu ("On a click", "With the last one",
// "After the last one, 2s", …), each action a label with its own menu (the effect, another thing, Remove) and a "+"
// for one more. A click on a row selects it (and its thing on the slide) and shows the slide as it stands after that
// event; a second click edits (the trigger and labels answer only on a selected row). Rows are dragged to reorder, or
// moved with the slide list's keys (Ctrl+↑ ↓); a row's × takes the event off. Click events are numbered, and while the
// panel is open each click's number stands by its things on the slide (a layer over the page, never in the file);
// events that wait for something else sit below the numbered ones. "On a click on…" and a new action point at a thing
// on the slide. Esc takes one layer at a time: the pointing, then the row selected. Part 2 (format/SPEC.md, Events): a
// time on the slide, the pointer over a thing, a "[step auto]" cue in the speaker notes; a countdown, a text set, a
// counter, going to a slide; an event only in the Presenter view or only for the audience. Part 3 stands SOON.
window.SlideBuilds = (() => {
  const core = window.SlideCore;
  const host = () => window.SlideEditor.host;
  const h = core.h;
  core.load("/editor/builds.css");
  const E = () => window.SlideEvents; // theme/events.js, loaded at start()

  // ------------------------------------------------------------------ the model
  // The slide's <section> in the file, the one being edited.
  function sourceSection() {
    const shown = host().slideShown();
    return shown ? host().sourceOf(shown) : null;
  }
  // The slide's events, each action's thing (and a click-on trigger's) as `el` in the file.
  function model() {
    const root = sourceSection();
    if (!root || !E()) return { events: [], list: false };
    return E().read(root);
  }
  const clone = (events) => events.map((e) => (e.broken ? { ...e } : { ...e, trigger: { ...e.trigger }, actions: e.actions.map((a) => ({ ...a })) }));
  const isStep = (el) => !!(el && el.classList && el.classList.contains("fragment"));
  const isList = (el) => !!(el && /^(ul|ol)$/.test(el.localName));
  const TRIG = (kind, more) => ({ kind, ref: null, time: null, text: null, known: true, el: null, ...more });
  const ACT = (verb, el, more) => ({ verb, ref: el && el.id ? el.id : null, el: el || null, effect: null, time: null, text: null, known: true, ...more });
  const shows = (el, events) => events.some((e) => !e.broken && e.actions.some((a) => a.verb === "show" && a.el === el));
  const listInSteps = (el, events) => isList(el) && [...el.children].some((li) => li.localName === "li" && shows(li, events));
  // A head of a chain (a click, the slide opening, a video's end, …) and the lines after it that follow it (with, after).
  function chains(events) {
    const out = [];
    events.forEach((e, k) => { if (k === 0 || e.broken || !E().follows(e) || !out.length) out.push([k]); else out[out.length - 1].push(k); });
    return out;
  }
  // (a trigger made in the panel names its thing as `el` until the list is written: idOf gives it its ref then)
  const onThing = (e) => !e.broken && (e.trigger.kind === "click" || e.trigger.kind === "hover") && !!(e.trigger.ref || e.trigger.el);
  const waitsForClick = (e) => !e.broken && E().isClick(e) && !onThing(e);
  // Numbered clicks first, the events that wait for something else after them, and last those started by a thing on the
  // slide (a click on it, the pointer over it: its own sequence, in the list's order); lines at the top that follow the
  // slide opening stay at the top.
  function settle(events) {
    const all = chains(events), lead = all.length && !events[all[0][0]].broken && E().follows(events[all[0][0]]) ? [all.shift()] : [];
    const head = (c) => events[c[0]];
    const order = [...lead, ...all.filter((c) => head(c).broken || waitsForClick(head(c))),
      ...all.filter((c) => !head(c).broken && !waitsForClick(head(c)) && !onThing(head(c))), ...all.filter((c) => onThing(head(c)))];
    return order.flat().map((k) => events[k]);
  }
  // Each event's click number (null for one that waits for something else, the number of its click for one that follows).
  function numbers(events) {
    let n = 0, now = null;
    return events.map((e) => {
      if (e.broken) return null;
      if (E().follows(e)) return now;
      now = waitsForClick(e) ? ++n : null;
      return now;
    });
  }

  // ------------------------------------------------------------------ writing
  // One step of the editor's history: change the file, commit, keep `el` selected.
  function change(fn, select) {
    const h0 = host();
    if (h0.editing) h0.endText();
    fn();
    if (select && select.isConnected) h0.commitSelect(select); else h0.commit(true);
  }
  function setStep(el, on) {
    if (on) { if (!isStep(el)) el.classList.add("fragment"); return; }
    if (isStep(el)) el.classList.remove("fragment");
    el.removeAttribute("data-fragment-index");
    if (el.hasAttribute("class") && !el.classList.length) el.removeAttribute("class");
  }
  // Shows only, each thing once, on clicks: the plain fragments (format/SPEC.md: the list only where more is needed).
  function plain(events) {
    if (!E().plainOnly(events)) return false;
    const els = events.flatMap((e) => e.actions.map((a) => a.el));
    return new Set(els).size === els.length;
  }
  function writeFragments(root, events) {
    const list = E().listIn(root);
    if (list) list.remove();
    const groups = [];
    for (const e of events) if (e.trigger.kind === "with" && groups.length) groups[groups.length - 1].push(...e.actions.map((a) => a.el)); else groups.push(e.actions.map((a) => a.el));
    // (numbers only when needed: not when the order is the file's with one thing a click)
    const inOrder = groups.every((g, k) => g.length === 1 && (k === 0 || (groups[k - 1][0].compareDocumentPosition(g[0]) & Node.DOCUMENT_POSITION_FOLLOWING)));
    const keep = new Set(groups.flat());
    for (const el of [...root.querySelectorAll(".fragment")]) if (!el.closest("aside") && !keep.has(el)) setStep(el, false);
    groups.forEach((g, n) => g.forEach((el) => {
      setStep(el, true);
      if (inOrder) el.removeAttribute("data-fragment-index");
      else if (el.getAttribute("data-fragment-index") !== String(n)) el.setAttribute("data-fragment-index", String(n));
    }));
  }
  // An id for a thing an event names: its own, or one made from the slide's (editor.js idFor).
  function idOf(el) {
    if (el.id) return el.id;
    const shown = host().liveOf(el);
    if (shown && host().idFor(shown)) return el.id;
    const taken = new Set([...el.ownerDocument.querySelectorAll("[id]")].map((one) => one.id));
    const base = (sourceSection() && sourceSection().id) || "slide";
    el.setAttribute("id", core.freeName(`${base}--1`, taken, (n) => `${base}--${n}`));
    return el.id;
  }
  function writeList(root, events) {
    for (const e of events) {
      if (e.broken) continue;
      if (e.trigger.el) e.trigger.ref = idOf(e.trigger.el);
      for (const a of e.actions) if (a.el) a.ref = idOf(a.el);
    }
    // The list says every event: the fragments beside it go (format/SPEC.md).
    for (const el of [...root.querySelectorAll(".fragment")]) if (!el.closest("aside")) setStep(el, false);
    let list = E().listIn(root);
    if (!list) {
      list = root.ownerDocument.createElement("aside");
      list.setAttribute("class", "events");
      list.setAttribute("hidden", "");
      root.append(list);
    }
    list.replaceChildren(...events.map((e) => {
      const p = root.ownerDocument.createElement("p");
      p.textContent = e.broken ? e.broken : E().lineOf(e);
      return p;
    }));
  }
  // The events written back, as one step: fragments when they will do, the list otherwise.
  function write(events, select) {
    events = settle(events.filter((e) => e.broken || e.actions.length));
    change(() => {
      const root = sourceSection();
      if (!root) return;
      if (plain(events)) writeFragments(root, events); else writeList(root, events);
    }, select);
  }

  // ------------------------------------------------------------------ the quick ways (Format → Appear on a click, a list's items)
  // The selection (and the things selected with it) shown on a click each, at the end; or, when the first already is,
  // all of them shown from the start again.
  function toggle() {
    const h0 = host();
    const chosen = [h0.selected, ...h0.also].filter(Boolean);
    if (!chosen.length) { h0.toast("Select something on the slide first."); return; }
    let events = clone(model().events);
    const off = shows(chosen[0], events);
    if (off) events = withoutShows(events, new Set(chosen));
    else for (const el of chosen) if (!shows(el, events)) events.push({ trigger: TRIG("click"), condition: null, actions: [ACT("show", el)] });
    write(events, h0.selected);
    h0.toast(off ? "Shown from the start again." : chosen.length > 1 ? `${chosen.length} things now appear one click each.` : "It now appears on a click when presenting.");
  }
  const withoutShows = (events, els) => events.map((e) => (e.broken ? e : { ...e, actions: e.actions.filter((a) => !(a.verb === "show" && els.has(a.el))) }));
  // A selected list: each item on its own click, or the whole list at once again.
  function listByItem() {
    const h0 = host(), list = h0.selected && h0.inner(h0.selected);
    if (!isList(list)) return;
    let events = clone(model().events);
    const on = !listInSteps(list, events);
    const items = [...list.children].filter((li) => li.localName === "li");
    events = withoutShows(events, new Set([list, ...items]));
    if (on) for (const li of items) events.push({ trigger: TRIG("click"), condition: null, actions: [ACT("show", li)] });
    write(events, list);
    h0.toast(on ? "Each item now appears on its own click." : "The list is shown whole from the start.");
  }

  // ------------------------------------------------------------------ what a row says
  const NAMES = () => Object.fromEntries([...(window.SlideDraw ? window.SlideDraw.SHAPES : []), ...(window.SlideDraw ? window.SlideDraw.LINES : [])]);
  function describe(thing) {
    // (a thing is its wrapper: said by what it holds alone, host.inner)
    const el = host().inner ? host().inner(thing) : thing;
    const text = (el.textContent || "").replace(/\s+/g, " ").trim();
    const cut = text.length > 42 ? text.slice(0, 40) + "…" : text;
    let kind = "Text";
    if (host().isGroup && host().isGroup(thing)) kind = "Group";
    else if (el.matches("svg.shape")) kind = NAMES()[el.getAttribute("data-shape")] || "Shape";
    else if (el.localName === "li") kind = "Item";
    else if (/^h[1-6]$/.test(el.localName)) kind = "Heading";
    else if (isList(el)) kind = "List";
    else if (el.localName === "img" || (el.localName === "figure" && el.querySelector("img"))) kind = "Picture";
    else if (el.localName === "video" || el.localName === "youtube-video" || el.classList.contains("video-box")) kind = "Video";
    else if (el.localName === "audio") kind = "Audio";
    else if (el.localName === "table") kind = "Table";
    else if (el.localName === "pre") kind = "Code";
    const alt = el.getAttribute("alt") || (el.querySelector && el.querySelector("img[alt]") ? el.querySelector("img[alt]").getAttribute("alt") : "");
    // (a sound is said by its file's name: "Audio: talk.mp3")
    const file = kind === "Audio" ? decodeURIComponent((el.getAttribute("data-src") || el.getAttribute("src") || "").split(/[?#]/)[0].split("/").pop()) : "";
    return { kind, said: cut || alt || file || "" };
  }
  const thingSaid = (el, ref) => {
    if (!el) return ref ? `#${ref} (not on this slide)` : "a thing";
    const what = describe(el);
    return what.said ? `“${what.said}”` : what.kind.toLowerCase();
  };
  // (a thing said in a sentence: “its words”, or "the picture" for one without)
  const theThing = (el, ref) => { const said = thingSaid(el, ref); return /^[“#]|^a thing$/.test(said) ? said : "the " + said; };
  const isMedia = (el) => !!el && (/^(video|audio|youtube-video)$/.test(el.localName) || !!el.querySelector("video, audio, youtube-video, iframe"));
  const time = (t) => E().timeSaid(t);
  function triggerSaid(t, condition) {
    const said = !t.known ? `${t.kind}${t.text ? " " + t.text : ""}`
      : t.kind === "click" ? (t.ref || t.el ? `When ${theThing(t.el, t.ref)} is clicked` : "On a click")
        : t.kind === "with" ? "With the last one"
          : t.kind === "after" ? `After the last one, ${time(t.time || 0)}`
            : t.kind === "open" ? "When the slide opens"
              : t.kind === "end" ? `When ${thingSaid(t.el, t.ref)} ends`
                : t.kind === "at" && !t.ref && !t.el ? `${time(t.time || 0)} after the slide opens`
                  : t.kind === "at" ? `When ${thingSaid(t.el, t.ref)} reaches ${time(t.time || 0)}`
                    : t.kind === "hover" ? `When the pointer is over ${theThing(t.el, t.ref)}` : t.kind;
    return condition ? `${said}, ${CONDITION_SAID[condition] || "if " + condition}` : said;
  }
  const CONDITION_SAID = { presenter: "only in the Presenter view", audience: "only for the audience" };
  const whereSaid = (w) => ({ next: "the next slide", prev: "the slide before", first: "the first slide", last: "the last slide" })[w || "next"] || (/^\d+$/.test(w) ? `slide ${w}` : `the slide ${w}`);
  const EFFECT_SAID = { fade: "Fade", none: "No effect", slide: "Slide in", grow: "Grow" };
  function actionSaid(a) {
    if (!a.known) return a.text;
    const thing = thingSaid(a.el, a.ref);
    const effect = a.effect && a.effect !== "fade" ? `, ${EFFECT_SAID[a.effect].toLowerCase()}` : "";
    switch (a.verb) {
      case "show": return `Show ${thing}${effect}`;
      case "hide": return `Hide ${thing}${effect}`;
      case "highlight": return `Highlight ${thing}`;
      case "dim-rest": return `Dim all but ${thing}`;
      case "play": return `Play ${thing}`;
      case "pause": return `Pause ${thing}`;
      case "seek": return `Go to ${time(a.time || 0)} in ${thing}`;
      case "zoom": return a.text === "back" ? "Zoom back" : `Zoom to ${thing}`;
      case "countdown": return `Count down ${time(a.time || 0)} in ${thing}`;
      case "set": return `Set ${thing} to “${a.text || ""}”`;
      case "add": return `${(a.time || 0) < 0 ? "Take " + -a.time + " from" : "Add " + (a.time || 0) + " to"} ${thing}`;
      case "go": return `Go to ${whereSaid(a.text)}`;
      default: return a.verb;
    }
  }
  // The verbs a "+" offers, as the menu says them; `media`: a video or sound only; `none`: no thing.
  const VERBS = [
    ["show", "Show"], ["hide", "Hide"], ["highlight", "Highlight"], ["dim-rest", "Dim the rest"], ["play", "Play", "media"], ["pause", "Pause", "media"],
    ["seek", "Go to a time…", "media"], ["zoom", "Zoom to"], ["zoom-back", "Zoom back", "none"],
    ["countdown", "Start a countdown…"], ["set", "Set a text…"], ["add", "Add to a counter…"], ["go", "Go to a slide…", "none"],
  ];
  // Still to come (docs/archive/PLAN-0.4.md, part 3): stamped SOON, never greyed.
  const SOON_ACTIONS = [
    ["Next code lines", "the next lines of a code block lit up on a click"], ["Next data in a chart", "a chart's next series or bar on a click"],
    ["Choose where the talk goes", "branching: a choice of slides to go on with"],
  ];
  const SOON_TRIGGERS = [["If time allows", "left out when the talk runs late"], ["From the audience's phones", "a vote or a question from the audience"]];

  // ------------------------------------------------------------------ pointing at a thing on the slide
  let pointing = null, eat = false;
  // The thing a press on the page means: a list's item, or the nearest thing that can be moved as a whole.
  function thingAt(target) {
    const h0 = host(), section = h0.slideShown();
    if (!section || !target) return null;
    for (let node = target; node && node !== section; node = node.parentElement) {
      const el = h0.sourceOf(node);
      if (el && (el.localName === "li" || h0.isObject(el))) return el;
    }
    return null;
  }
  function point(said, done) {
    pointing = { done };
    document.documentElement.classList.add("edit-bo-pointing");
    host().toast(`${said} Esc stops.`);
  }
  function endPointing() {
    pointing = null;
    document.documentElement.classList.remove("edit-bo-pointing");
  }
  function pointDown(event) {
    if (!pointing) return;
    if (event.target.closest && event.target.closest(".tb-menu, dialog")) return;
    // (what is under the pointer on the slide, through the editor's frames and handles over it: they are drawn in the
    // slide too, the selection's Manual/Auto badge over the thing below it, so the first that is a thing of the slide)
    const section = host().slideShown();
    const el = section ? document.elementsFromPoint(event.clientX, event.clientY).filter((n) => n !== section && section.contains(n)).map(thingAt).find(Boolean) || null : null;
    const { done } = pointing;
    endPointing();
    if (!el) return; // (a press elsewhere stops the pointing, and does what it does)
    event.preventDefault();
    event.stopPropagation();
    eat = true;
    done(el);
  }
  // (the rest of that press is the pointing's too: the editor does not select or drag)
  // (no click comes when the slide was drawn anew under the press: the eating ends after the release's turn)
  const eatRest = (event) => { if (!eat) return; event.preventDefault(); event.stopPropagation(); if (event.type === "click") eat = false; else if (event.type === "pointerup") setTimeout(() => { eat = false; }, 0); };

  // ------------------------------------------------------------------ changing one row
  let chosen = null, chosenOn = null, previewed = null;
  const slideNow = () => window.SlideEditor.internal.index; // (the slide by its place: the page draws it anew at each change)
  const panelOpen = () => !!(window.SlidePanel && window.SlidePanel.now() === "builds" && document.documentElement.classList.contains("editing"));
  // A change to the events from the panel: the row `keep` stays selected (its new place after settling).
  // (`fn` may answer a new event, to be the row selected)
  function edit(fn, keep) {
    const events = clone(model().events);
    let one = keep != null ? events[keep] : null;
    one = fn(events) || one;
    const after = settle(events.filter((e) => e.broken || e.actions.length));
    chosen = one && after.includes(one) ? after.indexOf(one) : null;
    chosenOn = slideNow();
    write(events, one ? thingsOf(one)[0] || null : null);
  }
  const thingsOf = (e) => (e.broken ? [] : [...e.actions.map((a) => a.el), e.trigger.el].filter((el) => el && host().liveOf(el)));
  // Asks for a time ("2s", "1.5s", "1:20"): resolves to seconds, or null.
  async function askTime(title, text, now) {
    const answer = await core.ask({ title, text, fields: [{ name: "time", label: "Time", value: time(now == null ? 1 : now), hint: "2s, 1.5s or 1:20" }], action: "OK",
      check: (v) => (E().seconds(v.time.replace(/^(\d+(?:\.\d+)?)$/, "$1s")) === null ? "Write a time as 2s, 1.5s or 1:20." : "") });
    return answer ? E().seconds(answer.time.replace(/^(\d+(?:\.\d+)?)$/, "$1s")) : null;
  }
  function pointMedia(said, done) {
    point(said, (el) => { if (isMedia(el)) done(el); else host().toast("That is not a video or a sound: point at one."); });
  }
  const mediaOfRow = (e) => (e.actions.find((a) => isMedia(a.el)) || {}).el || null;
  function setTrigger(k, kind) {
    const e = model().events[k];
    if (!e || e.broken) return;
    const put = (trigger) => edit((events) => { events[k].trigger = trigger; }, k);
    if (kind === "after") askTime("After the last one", "How long after the event before it?", e.trigger.kind === "after" ? e.trigger.time : 1).then((t) => { if (t !== null) put(TRIG("after", { time: t })); });
    else if (kind === "click-on") point("Click the thing on the slide that is clicked.", (el) => put(TRIG("click", { el })));
    else if (kind === "end") { const m = mediaOfRow(e); if (m) put(TRIG("end", { el: m })); else pointMedia("Click the video or sound whose end it waits for.", (el) => put(TRIG("end", { el }))); }
    else if (kind === "at") {
      const ask = (el) => askTime("When it reaches a time", "At which time of the video or sound?", e.trigger.kind === "at" ? e.trigger.time : 1).then((t) => { if (t !== null) put(TRIG("at", { el, time: t })); });
      const m = mediaOfRow(e);
      if (m) ask(m); else pointMedia("Click the video or sound it waits for.", ask);
    } else if (kind === "time") askTime("A time on the slide", "How long after the slide opens?", e.trigger.kind === "at" && !e.trigger.ref ? e.trigger.time : 30).then((t) => { if (t !== null) put(TRIG("at", { time: t })); });
    else if (kind === "hover") point("Click the thing the pointer comes over.", (el) => put(TRIG("hover", { el })));
    else if (kind === "cue") { put(TRIG("click")); setTimeout(addCue, 0); }
    else put(TRIG(kind));
  }
  // "At a cue in the speaker notes": the click stays a click, and a "[step auto]" cue in the speaker notes does it as the
  // Teleprompter scrolls past: where the text cursor was in them (manuscript.js), else at their end (moved by hand).
  function addCue() {
    if (window.SlideManuscript && window.SlideManuscript.cue && window.SlideManuscript.cue("[step auto]")) {
      host().toast("A “⚡ auto” cue is in the speaker notes where the text cursor was: the Teleprompter does this click as it scrolls past it.");
      return;
    }
    change(() => {
      const root = sourceSection();
      if (!root) return;
      const doc = root.ownerDocument;
      let notes = root.querySelector(":scope > aside.notes");
      if (!notes) {
        notes = doc.createElement("aside");
        notes.setAttribute("class", "notes");
        const list = E().listIn(root);
        if (list) list.before(notes); else root.append(notes); // (the events list stays the last child)
      }
      const last = [...notes.querySelectorAll("p")].pop();
      if (last) last.append(doc.createTextNode(" [step auto]"));
      else if (notes.textContent.trim()) notes.append(doc.createTextNode(" [step auto]")); // (notes of one paragraph, written without its <p>)
      else notes.append(Object.assign(doc.createElement("p"), { textContent: "[step auto]" }));
    });
    host().toast("A “⚡ auto” cue is at the end of the speaker notes (there was no text cursor in them): move it to the word where the click should come.");
  }
  function triggerMenu(button, k) {
    const e = model().events[k], t = e.trigger;
    const kind = t.kind === "click" && (t.ref || t.el) ? "click-on" : t.kind === "at" && !t.ref && !t.el ? "time" : t.kind;
    const entry = (id, label, note) => ({ id, label, note, radio: true, on: kind === id, run: () => setTrigger(k, id) });
    window.SlideToolbar.openMenu(button, [
      entry("click", "On a click"), entry("with", "With the last one"), entry("after", "After the last one…", "a delay you set"), entry("open", "When the slide opens"),
      entry("click-on", "When a thing is clicked…", "point at it; apart from the numbered clicks, each click on it does its next event"),
      entry("time", "After a time on the slide…", "the slide moves on by itself"),
      entry("hover", "When the pointer is over…", "point at the thing; a tap on touch screens; apart from the numbered clicks"),
      entry("cue", "At a cue in the speaker notes", "a ⚡ auto cue where the text cursor is in them (else at their end): the Teleprompter does the click as it scrolls past"),
      entry("end", "When a video or sound ends"), entry("at", "When a video or sound reaches a time…"),
      "-", ...SOON_TRIGGERS.map(([label, soon]) => ({ id: label, label, soon })),
    ]);
  }
  function actionMenu(button, k, j) {
    const a = model().events[k].actions[j];
    const fx = a.verb === "show" || a.verb === "hide";
    const set = (fn) => edit((events) => fn(events[k].actions[j], events[k]), k);
    window.SlideToolbar.openMenu(button, [
      ...(fx ? ["fade", "none", "slide", "grow"].map((id) => ({ id: "effect-" + id, label: EFFECT_SAID[id], radio: true, on: (a.effect || "fade") === id, run: () => set((x) => { x.effect = id === "fade" ? null : id; }) })) : []),
      a.verb === "seek" || a.verb === "countdown" ? { id: "time", label: "Another time…", run: () => askTime(a.verb === "seek" ? "Go to a time" : "A countdown", a.verb === "seek" ? "Which time of the video or sound?" : "Counting down from?", a.time).then((t) => { if (t !== null) set((x) => { x.time = t; }); }) } : null,
      a.verb === "set" ? { id: "text", label: "Another text…", run: () => askText(a.text).then((v) => { if (v !== null) set((x) => { x.text = v; }); }) } : null,
      a.verb === "add" ? { id: "number", label: "Another number…", run: () => askNumber(a.time).then((v) => { if (v !== null) set((x) => { x.time = v; }); }) } : null,
      a.verb === "go" ? { id: "where", label: "Another slide…", run: () => askWhere(a.text).then((v) => { if (v !== null) set((x) => { x.text = v; }); }) } : null,
      a.known && a.verb !== "go" && !(a.verb === "zoom" && a.text === "back") ? { id: "thing", label: "Another thing…", note: "point at it on the slide",
        run: () => (/^(play|pause|seek)$/.test(a.verb) ? pointMedia : point)("Click the thing on the slide.", (el) => set((x) => { x.el = el; x.ref = el.id || null; })) } : null,
      fx || a.verb === "seek" || a.known ? "-" : null,
      { id: "remove", label: "Remove", run: () => set((x, e) => { e.actions.splice(e.actions.indexOf(x), 1); }) },
      "-", ...[["presenter", "presenter-only", "Only in the Presenter view", "this event's actions are seen only by the speaker"], ["audience", "audience-only", "Only for the audience", "left out of the Presenter view"]]
        .map(([cond, id, label, note]) => ({ id, label, note, radio: true, on: model().events[k].condition === cond,
          run: () => edit((events) => { events[k].condition = events[k].condition === cond ? null : cond; }, k) })),
    ]);
  }
  // Asks for a text, a number or where to go: resolves to it, or null.
  async function askText(now) {
    const answer = await core.ask({ title: "Set a text", text: "The thing's words become:", fields: [{ name: "text", label: "Text", value: now || "" }], action: "OK" });
    return answer ? answer.text : null;
  }
  async function askNumber(now) {
    const answer = await core.ask({ title: "Add to a counter", text: "The number in the thing's words goes up by (a minus takes away):", fields: [{ name: "n", label: "Number", value: String(now == null ? 1 : now) }],
      action: "OK", check: (v) => (Number.isFinite(Number(v.n.replace(",", "."))) && v.n.trim() ? "" : "Write a number, as 1 or -1.") });
    return answer ? Number(answer.n.replace(",", ".")) : null;
  }
  async function askWhere(now) {
    const answer = await core.ask({ title: "Go to a slide", text: "Where to: next, prev, first, last, a slide's number in the talk, or a slide's id. After a time on the slide, the talk moves on by itself.",
      fields: [{ name: "where", label: "Slide", value: now || "next", hint: "next, prev, 5 or a slide's id" }], action: "OK",
      check: (v) => (E().WHERE.test(v.where.trim()) ? "" : "Write next, prev, first, last, a number or a slide's id.") });
    return answer ? answer.where.trim() : null;
  }
  // A new action on row k (k null: a new event, on a click).
  function addAction(k, verb) {
    const put = (action) => {
      if (k == null) edit((events) => { const made = { trigger: TRIG("click"), condition: null, actions: [action] }; events.push(made); return made; });
      else edit((events) => { events[k].actions.push(action); }, k);
    };
    if (verb === "zoom-back") { put(ACT("zoom", null, { text: "back" })); return; }
    if (verb === "go") { askWhere("next").then((w) => { if (w !== null) put(ACT("go", null, { text: w })); }); return; }
    if (verb === "countdown") { point("Click the text on the slide that counts down.", (el) => askTime("A countdown", "Counting down from?", 60).then((t) => { if (t !== null) put(ACT("countdown", el, { time: t })); })); return; }
    if (verb === "set") { point("Click the text on the slide that changes.", (el) => askText("").then((v) => { if (v !== null) put(ACT("set", el, { text: v })); })); return; }
    if (verb === "add") { point("Click the counter on the slide (a text with a number).", (el) => askNumber(1).then((v) => { if (v !== null) put(ACT("add", el, { time: v })); })); return; }
    const said = (VERBS.find((v) => v[0] === verb) || [0, verb])[1].replace("…", "").toLowerCase();
    if (/^(play|pause|seek)$/.test(verb)) {
      pointMedia(`Click the video or sound to ${said.replace("go to a time", "go to a time in")}.`, (el) => {
        if (verb === "seek") askTime("Go to a time", "Which time of the video or sound?", 0).then((t) => { if (t !== null) put(ACT("seek", el, { time: t })); });
        else put(ACT(verb, el));
      });
    } else point(`Click the thing on the slide to ${said}.`, (el) => put(ACT(verb, el)));
  }
  function addMenu(button, k) {
    window.SlideToolbar.openMenu(button, [
      ...VERBS.map(([id, label]) => ({ id, label, run: () => addAction(k, id) })),
      "-", ...SOON_ACTIONS.map(([label, soon]) => ({ id: label, label, soon })),
    ]);
  }
  function removeEvent(k) { edit((events) => { events.splice(k, 1); }); }
  // The row k moved to place `target`; the first row waits for a click rather than following nothing.
  function moveTo(events, k, target) {
    events = clone(events);
    const [one] = events.splice(k, 1);
    events.splice(target, 0, one);
    if (target === 0 && !one.broken && one.trigger.kind === "with") one.trigger = TRIG("click");
    if (chosen === k) chosen = target;
    const thing = one.broken ? null : thingsOf(one)[0] || null;
    write(events, thing);
    setTimeout(() => { const r = listEl && listEl.querySelector(`.bo-row[data-k="${settle(events.filter((e) => e.broken || e.actions.length)).indexOf(one)}"]`); if (r) r.focus(); }, 0);
  }

  // ------------------------------------------------------------------ the panel
  let listEl = null;
  function draw(body) {
    const h0 = host(), { events } = model(), sel = h0.selected;
    const note = (text) => h("p", { className: "sp-note" }, text);
    body.append(note("What happens on each click when presenting, and what follows by itself, in order. Click a row to see the slide after it; drag a row to move it."));
    // The selection first: the quick ways.
    const tools = h("div", { className: "bo-tools" });
    const tool = (label, small, run, icon) => window.SlidePanel.row(label, small, false, run, icon);
    if (!sel) tools.append(note("Select something on the slide to make it appear on a click."));
    else {
      const what = describe(sel);
      tools.append(shows(sel, events)
        ? tool("Show from the start", `${what.kind}${what.said ? ": " + what.said : ""}`, toggle, "remove")
        : tool("Appear on a click", `${h0.also.length ? h0.also.length + 1 + " things, one click each" : what.kind + (what.said ? ": " + what.said : "")}`, toggle, "play"));
      const list = h0.inner ? h0.inner(sel) : sel; // (a list is a text thing holding it: its wrapper is what is selected)
      if (isList(list) && !h0.also.length) tools.append(listInSteps(list, events) ? tool("Whole list at once", "Shown from the start", listByItem, "bullets") : tool("Each item on its own click", "One bullet at a time", listByItem, "bullets"));
    }
    body.append(tools);
    const adder = h("button", { type: "button", className: "bo-add-event", "aria-haspopup": "menu" }, "+ Add an event");
    adder.addEventListener("click", () => addMenu(adder, null));
    if (!events.length) { body.append(h("h4", {}, "Events"), note("None yet: everything on this slide shows at once."), adder); listEl = null; return; }
    const nums = numbers(events), clicks = Math.max(0, ...nums.filter((n) => n != null));
    body.append(h("h4", {}, `Events · ${clicks} click${clicks === 1 ? "" : "s"}`));
    listEl = h("ol", { className: "bo-list", "aria-label": "Events, in the order they come" });
    events.forEach((e, k) => {
      // (the events a thing on the slide starts sit apart, under a line of their own: they are not among the clicks)
      if (onThing(e) && !events.slice(0, k).some(onThing)) listEl.append(h("li", { className: "bo-apart", role: "presentation" }, "Started by a thing on the slide, apart from the clicks"));
      listEl.append(row(e, k, events, nums));
    });
    body.append(listEl, adder);
  }
  function row(e, k, events, nums) {
    const h0 = host();
    if (e.broken) {
      const li = h("li", { className: "bo-row bo-broken", tabIndex: 0, "data-k": k, title: e.error }, h("span", { className: "bo-grip", ariaHidden: "true" }, "⋮⋮"),
        h("span", { className: "bo-num" }, "!"), h("span", { className: "bo-what" }, h("b", {}, e.broken), h("small", {}, "Not read: " + e.error)));
      const drop = h("button", { type: "button", className: "bo-drop", title: "Remove this line", "aria-label": "Remove" }, "×");
      drop.addEventListener("click", (event) => { event.stopPropagation(); removeEvent(k); });
      li.append(drop);
      li.addEventListener("pointerdown", (event) => startDrag(event, li, k, events));
      return li;
    }
    const follows = E().follows(e) && k > 0;
    const li = h("li", { className: "bo-row" + (chosen === k ? " on" : "") + (follows ? " with" : "") + (nums[k] == null && !follows ? " waits" : ""), tabIndex: 0, "data-k": k,
      "aria-label": `${triggerSaid(e.trigger, e.condition)}: ${e.actions.map(actionSaid).join(", ")}` });
    const grip = h("span", { className: "bo-grip", title: "Drag to move", ariaHidden: "true" }, "⋮⋮");
    const num = h("span", { className: "bo-num" }, follows || nums[k] == null ? "" : String(nums[k]));
    const when = h("button", { type: "button", className: "bo-when", "aria-haspopup": "menu", title: "When it happens" }, triggerSaid(e.trigger, e.condition));
    when.addEventListener("click", (event) => { event.stopPropagation(); triggerMenu(when, k); });
    const acts = e.actions.map((a, j) => {
      const b = h("button", { type: "button", className: "bo-act" + (a.el || !a.ref ? "" : " missing"), "aria-haspopup": "menu", "data-j": j, title: actionSaid(a) }, actionSaid(a));
      b.addEventListener("click", (event) => { event.stopPropagation(); actionMenu(b, k, j); });
      b.addEventListener("mouseenter", () => mark(a.el, true));
      b.addEventListener("mouseleave", () => mark(a.el, false));
      return b;
    });
    const plus = h("button", { type: "button", className: "bo-plus", "aria-haspopup": "menu", title: "One more action", "aria-label": "Add an action" }, "+");
    plus.addEventListener("click", (event) => { event.stopPropagation(); addMenu(plus, k); });
    const sentence = h("span", { className: "bo-sentence" }, when, h("span", { className: "bo-colon" }, ":"), ...acts, plus);
    const drop = h("button", { type: "button", className: "bo-drop", title: "Take this event off (its things shown from the start)", "aria-label": "Take this event off" }, "×");
    drop.addEventListener("click", (event) => { event.stopPropagation(); removeEvent(k); });
    li.append(grip, num, h("span", { className: "bo-what" }, sentence), drop);
    li.addEventListener("pointerdown", (event) => startDrag(event, li, k, events));
    li.addEventListener("mouseenter", () => thingsOf(e).forEach((el) => mark(el, true)));
    li.addEventListener("mouseleave", () => thingsOf(e).forEach((el) => mark(el, false)));
    return li;
  }
  // The thing on the slide outlined while its row is pointed at.
  function mark(el, on) {
    const shown = el && host().liveOf(el);
    if (shown && shown.classList) shown.classList.toggle("edit-bo-hover", on);
  }
  // A row selected: its thing selected on the slide, the slide shown after it (reconcile, below).
  function choose(k) {
    const e = model().events[k];
    if (!e) return;
    chosen = k;
    chosenOn = slideNow();
    const thing = thingsOf(e)[0] || null;
    if (thing) host().select(thing);
    else { host().select(null); if (window.SlidePanel) window.SlidePanel.draw(); }
  }
  function unchoose() {
    chosen = null;
    if (window.SlidePanel) window.SlidePanel.draw();
    later();
  }

  // Dragging a row: pointer or touch; a press without moving selects the row.
  function startDrag(event, li, k, events) {
    if (event.button !== 0 || event.target.closest("button, select")) return;
    const startY = event.clientY;
    let moved = false, to = k;
    const rows = [...listEl.querySelectorAll(":scope > .bo-row")];
    const line = h("div", { className: "bo-line" });
    const move = (e) => {
      if (!moved && Math.abs(e.clientY - startY) < 4) return;
      if (!moved) { moved = true; li.classList.add("dragging"); listEl.append(line); try { li.setPointerCapture(event.pointerId); } catch (error) { /* gone */ } }
      e.preventDefault();
      to = rows.length;
      for (let j = 0; j < rows.length; j++) { const r = rows[j].getBoundingClientRect(); if (e.clientY < r.top + r.height / 2) { to = j; break; } }
      const ref = rows[to] || rows[rows.length - 1], r = ref.getBoundingClientRect(), base = listEl.getBoundingClientRect();
      line.style.top = `${((rows[to] ? r.top : r.bottom) - base.top) / core.zoomOf(listEl) + listEl.scrollTop - 1}px`; // (the panel zoomed by ui.scale)
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      line.remove();
      li.classList.remove("dragging");
      if (!moved) { if (chosen !== k) choose(k); return; }
      const target = to > k ? to - 1 : to;
      if (target === k) return;
      moveTo(events, k, target);
    };
    const cancel = () => { moved = false; to = k; up(); };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  }
  // The slide list's keys on a focused row: ↑ ↓ between rows, Ctrl+↑ ↓ moves one, Delete takes it off, Enter
  // selects it. Taken at the window before the editor's own keys (which would nudge or delete the selected thing);
  // the others (Ctrl+Z) go on to the editor as anywhere. Esc: the pointing first, then the row selected.
  function rowKeys(event) {
    if (event.key === "Escape" && (pointing || chosen != null) && panelOpen() && !document.querySelector(".tb-menu, dialog[open]") && !host().editing) {
      event.preventDefault();
      event.stopPropagation();
      if (pointing) { endPointing(); host().toast("Stopped pointing."); return; }
      host().select(null); // (the row and its thing: one selection)
      unchoose();
      return;
    }
    const li = event.target && event.target.closest && event.target.closest(".sp-panel .bo-row");
    if (!li || event.target !== li) return;
    const { events } = model(), k = +li.dataset.k, is = (action) => core.keys.is(event, action);
    const stop = () => { event.preventDefault(); event.stopPropagation(); };
    if (!events[k]) return;
    if (is("outline.move-up")) { stop(); if (k > 0) moveTo(events, k, k - 1); }
    else if (is("outline.move-down")) { stop(); if (k < events.length - 1) moveTo(events, k, k + 1); }
    else if (is("outline.up")) { stop(); const r = listEl.querySelector(`.bo-row[data-k="${k - 1}"]`); if (r) r.focus(); }
    else if (is("outline.down")) { stop(); const r = listEl.querySelector(`.bo-row[data-k="${k + 1}"]`); if (r) r.focus(); }
    else if (is("outline.delete")) { stop(); removeEvent(k); }
    else if (event.key === "Enter" || event.key === " ") { stop(); choose(k); }
    else if (/^Arrow/.test(event.key)) stop();
  }

  // ------------------------------------------------------------------ the preview and the click numbers on the slide
  // After every refresh: the row selected still meant (the same slide, its thing still the one selected), the slide
  // shown after it; the numbers by the things.
  function reconcile() {
    const h0 = host(), sec = h0.slideShown(), open = panelOpen();
    if (!open || slideNow() !== chosenOn) chosen = null;
    const { events } = model();
    if (chosen != null) {
      const e = events[chosen], things = e ? thingsOf(e) : [];
      // (something else selected on the slide: the row gives way; nothing selected, as a list's item leaves it, it stays)
      if (!e || (h0.selected && things.length && !things.includes(h0.selected))) chosen = null;
    }
    if (previewed && (previewed !== sec || chosen == null || h0.editing)) { if (E()) E().clear(previewed); previewed = null; }
    if (chosen != null && sec && E() && !h0.editing) {
      const live = clone(events).map((e) => (e.broken ? e : { ...e, actions: e.actions.map((a) => ({ ...a, el: a.el ? h0.liveOf(a.el) : null })) }));
      E().preview(sec, live, chosen);
      previewed = sec;
    }
    if (listEl) listEl.querySelectorAll(":scope > .bo-row").forEach((r) => r.classList.toggle("on", +r.dataset.k === chosen));
    badges(open, events);
  }
  let layer = null;
  function badges(open, events) {
    if (!layer) { layer = h("div", { className: "bo-badges edit-ui", "aria-hidden": "true" }); document.body.append(layer); }
    layer.replaceChildren();
    if (!open || !E()) return;
    const seen = new Map(), done = new Map(), nums = numbers(events);
    events.forEach((e, k) => {
      if (e.broken || nums[k] == null) return;
      for (const a of e.actions) {
        const shown = a.el && host().liveOf(a.el);
        if (!shown || !shown.getBoundingClientRect || (done.get(shown) || new Set()).has(nums[k])) continue; // (a number once by each thing)
        done.set(shown, (done.get(shown) || new Set()).add(nums[k]));
        const r = shown.getBoundingClientRect();
        if (!r.width && !r.height) continue;
        const key = `${Math.round(r.left)},${Math.round(r.top)}`;
        const at = seen.get(key) || 0; // (two at one corner side by side)
        seen.set(key, at + 1);
        const b = h("span", { className: "bo-badge" + (a.el === host().selected ? " on" : "") }, String(nums[k]));
        b.style.left = `${r.left - 10 + at * 20}px`;
        b.style.top = `${r.top - 10}px`;
        layer.append(b);
      }
    });
  }
  const later = () => requestAnimationFrame(reconcile);

  function start() {
    if (!window.SlidePanel || !window.SlidePanel.add) return;
    window.SlidePanel.add("builds", {
      label: "Events", short: "Events", icon: "spreadY",
      tip: "Events (as PowerPoint's Animation pane): what happens on each click when presenting, what follows by itself, and in which order",
      draw: (body) => { draw(body); later(); },
    });
    // (theme/events.js reads and writes the list; the page draws the slide whole while it is edited)
    core.load("/theme/events.js").then(() => { if (panelOpen()) window.SlidePanel.draw(); later(); }, () => {});
    window.addEventListener("resize", later);
    window.addEventListener("keydown", rowKeys, true);
    window.addEventListener("pointerdown", pointDown, true);
    for (const name of ["mousedown", "pointerup", "mouseup", "click"]) window.addEventListener(name, eatRest, true);
    if (window.SlideEditor.internal.onRefresh) window.SlideEditor.internal.onRefresh(later);
    if (window.Reveal) window.Reveal.on("slidechanged", () => { endPointing(); later(); });
  }
  start();

  return { describe, toggle, listByItem, moveTo: (k, to) => moveTo(model().events, k, to), isStep: () => shows(host().selected, model().events), open: () => window.SlidePanel.open("builds") };
})();
