// present.js: the speaker view, the viewer's Present mode (/presentations/<name>/?present#/<slide>,
// or an exported file opened with ?present; viewer/viewer.js starts it). Everything it needs from
// outside comes through the viewer's adapter (window.SlideViewer), so the tool and an exported
// file run the same cockpit: the talk's own address for the frames and the audience's window,
// the filmstrip's data and pictures, preferences, and the links that only the tool has.
//
// The talk is shown to the audience in a window of its own (the same page, ?audience:
// the talk as it is shown, with no controls on it). This page is the speaker's cockpit, the
// window the speaker works in: a large preview of the slide on show, which is also where the
// speaker draws, the next slide, the speaker notes with the handout text folded under them,
// and one bar of controls along the bottom that is always there: previous and next, the
// slide's number, the chapter before and after, the overview, the marking tools, a black
// screen for the audience, the clock, and End. Along the top, the bar it shares with Study mode
// (shell.js): the talk's name, the contents and the cog. The switch between the modes is in the control bar (SlideControls, deck.js).
//
// This page and the audience's window find each other on the presenter channel, by the talk's
// name, so it does not matter which was opened first or by whom: the editor's Present opens
// the window and puts this page over itself in a frame; opened by its address, this page
// offers to open the window. The large preview is the talk itself in a frame
// (?receiver&relay). The controls and the keys pressed here are said to it; it moves, says
// where it now is, and this page tells the audience's window. Marks drawn in it travel the same
// road. Keys pressed in the audience's window (a clicker, as a fallback) come back the same
// way. Ending (End here, Q here or in the audience's window, which this page asks about first, E
// in the audience's window, or closing that window) is said
// on the channel too, with the slide the talk stopped on: the audience's window closes, and a
// page that embeds this one (the editor) takes over again; started from the library page, that
// page is back; on its own, this page becomes Read at that slide. All say how long it ran and offer Resume, which opens this page with ?clock=<seconds>:
// the clock goes on from there and the run's own shown and hidden slides are kept.
window.SlidePresent = { start() {
  const { h, channel } = window.SlideCore;
  const core = window.SlideCore;
  const viewer = window.SlideViewer;
  const params = new URLSearchParams(location.search);
  const talk = viewer.talk;
  const embedded = params.has("embedded") && window.parent !== window;
  const from = Math.max(0, Number((location.hash.match(/^#\/(\d+)/) || [])[1] || 0));
  document.title = "Presenter View"; // (with the presentation's name once it is read)
  if (!talk) {
    document.body.append(h("p", { className: "pv-fail" }, "No presentation is named. This page is opened as /presentations/<name>/?present, or with Present in the editor."));
    return;
  }

  const base = viewer.base;
  const button = core.button;
  const frame = (className, address) => { const made = h("iframe", { className, src: address, title: "" }); made.setAttribute("tabindex", "-1"); return made; };
  // Opened at a slide by its id (#formal-note): the previews are given the id, and find its place themselves.
  const linkedId = (/^#\/?([a-z0-9][a-z0-9-]*)$/i.exec(location.hash) || [])[1];
  const startAt = linkedId && !/^\d+$/.test(linkedId) ? linkedId : null;
  const now = frame("pv-now", `${base}?receiver&postMessageEvents=true&relay#${startAt || "/" + from}`);
  const next = frame("pv-next", `${base}?receiver#${startAt || "/" + (from + 1)}`);
  now.title = "The slide on show: draw on it with the pen";
  // The slide's proportions (the presentation's size, format SPEC) for this page's frames, the filmstrip's too: this
  // page draws no slide itself, so --slide-ratio is taken from the exported file's data or the slide on show (its
  // deck.js sets it); a file opened from the disk, whose frames cannot be read, has the data.
  const takeRatio = () => {
    const r = (window.SLIDE_DECK && window.SLIDE_DECK.reveal) || {};
    let ratio = r.width && r.height ? String(r.width / r.height) : "";
    try { ratio = getComputedStyle(now.contentDocument.documentElement).getPropertyValue("--slide-ratio").trim() || ratio; } catch (error) { /* (another origin: the data's) */ }
    if (!ratio || document.documentElement.style.getPropertyValue("--slide-ratio") === ratio) return;
    document.documentElement.style.setProperty("--slide-ratio", ratio);
    if (typeof placeStrip === "function") requestAnimationFrame(() => placeStrip(true));
  };
  takeRatio();
  const clock = h("span", { className: "pv-clock deck-said", title: "Time since the presentation started, and the time of day" }, "0:00");
  const notes = h("div", { className: "pv-notes" });
  const say = h("div", { className: "pv-say", hidden: true });
  const black = h("div", { className: "pv-black" }, "The audience sees a black screen (B)");
  const jump = h("div", { className: "pv-jump", hidden: true, role: "status" }); // "Go to slide 12: Enter", and short notes
  const pipe = channel(talk);
  const state = { attached: false, ended: false, file: "", n: 0, last: null, total: 0, began: Date.now() - (Number(params.get("clock")) || 0) * 1000, stopped: null, win: null, blank: false, overview: false,
    videos: [], vi: 0, videosAt: -1, // the videos of the slide on show, as the audience's window reports them, and the one chosen
    marking: { tool: null, colour: 0, width: 1, dash: 0, colours: ["#e5193c", "#ff8a00", "#ffd400", "#1faa59", "#1e6fff", "#111317"] } };

  function openWindow() {
    // Opened in the same instant as the click, or the browser takes it for an unasked-for pop-up.
    const at = state.last ? state.last.indexh : from;
    state.win = window.open(viewer.address("audience", at || "0"), "slide-deck-audience", "popup,width=1280,height=760");
    if (!state.win) told("The browser blocked the window. Allow pop-ups for this page (the icon in the address bar), then try again.", [button("Open the audience's window", "", openWindow, "pv-main")]);
    else say.hidden = true;
  }
  // The audience's window: one button in the bar that says what it is and whether it is open, closed or on the other
  // screen, in words; a click lists what can be done (show it, close it, open it). A key toggles it
  // (keys.presenter.audience-window). Closing it this way does not end the presentation (closing it by hand does).
  // The Checklist's item uses the same.
  let name = talk; // the presentation's title, once read (below)
  const windowSaid = h("span", { className: "pv-window-state deck-state" });
  const windowButton = window.SlideControls.button('<path d="M3.5 4.5h13v11h-13zM3.5 7.5h13"/>', "Audience window", () => {
    const open = state.attached && !state.closingOnPurpose;
    window.SlideShell.menu(windowButton, open ? [["Show window", `Bring “Audience View: ${name}” to the front`, () => { view.focus(); showWindow(); }], ["Close window", "The presentation goes on here", () => { toggleWindow(false); view.focus(); }]]
      : [["Open window", "For the projector, or to share in a meeting", () => { toggleWindow(true); view.focus(); }]]);
  }, "Audience window");
  windowButton.classList.add("pv-window");
  windowButton.dataset.tool = "window";
  windowButton.setAttribute("aria-haspopup", "menu");
  windowButton.append(windowSaid, h("span", { className: "deck-caret" }, "▾"));
  // The audience's window to the front. Opened by the editor, or by this page before it was loaded again, it is found by
  // its name; a window that is not this one's to reach gives a new empty one instead, closed at once.
  function showWindow() {
    let win = state.win && !state.win.closed ? state.win : null;
    if (!win) {
      win = window.open("", "slide-deck-audience", "popup,width=1280,height=760");
      let empty = !win;
      try { empty = !win || win.location.href === "about:blank"; } catch (error) { /* another origin (a file): it is there */ }
      if (empty) { if (win) win.close(); win = null; } else state.win = win;
    }
    if (win) win.focus();
    // A browser may refuse, and says nothing: this page then still has the keyboard.
    setTimeout(() => { state.refused = document.hasFocus(); windowState(); }, 400);
  }
  function windowState() {
    const open = state.attached && !state.closingOnPurpose;
    const away = open && state.placedAway;
    windowSaid.textContent = open ? (away ? "other screen" : "open") : "closed";
    windowSaid.classList.toggle("on", open);
    const key = core.keys.label("presenter.audience-window");
    windowButton.dataset.tip = open ? (state.refused ? `Find “Audience View: ${name}” in the taskbar` : `In a meeting, share “Audience View: ${name}”`) : "Audience window: closed" + (key ? ` (${key})` : "");
    windowButton.setAttribute("aria-label", `Audience window: ${windowSaid.textContent}`);
    if (!open) state.refused = false;
  }
  function toggleWindow(want) {
    const open = state.attached && !state.closingOnPurpose;
    if (want === undefined ? !open : want) {
      if (open && state.win && !state.win.closed) state.win.focus();
      else { state.closingOnPurpose = false; say.hidden = true; openWindow(); }
    } else {
      // Not "end", which the editor around this page hears too: only the window goes. It closes itself and says it was
      // asked to; one that does not is closed from here. The mark stays until a window is there again.
      state.closingOnPurpose = true;
      pipe.say("close");
      state.attached = false;
      const win = state.win;
      setTimeout(() => { if (state.closingOnPurpose && win && !win.closed) win.close(); }, 1000);
    }
    windowState();
  }
  function told(text, actions) {
    say.replaceChildren(h("p", {}, text), h("div", {}, ...actions));
    say.hidden = false;
  }

  // ---------------------------------------------------------------- the clock: started, paused, reset
  const elapsed = () => Math.floor(((state.stopped || Date.now()) - state.began) / 1000);
  function tick() {
    clock.replaceChildren(core.clockTime(elapsed()) + " ",
      h("small", {}, new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })));
    clock.classList.toggle("stopped", !!state.stopped);
  }
  function pauseClock() {
    if (state.stopped) { state.began += Date.now() - state.stopped; state.stopped = null; } else state.stopped = Date.now();
    tick(); refresh();
  }
  function resetClock() { state.began = Date.now(); if (state.stopped) state.stopped = state.began; tick(); }

  const send = (target, message) => { try { target.postMessage(typeof message === "string" ? message : JSON.stringify(message), "*"); } catch (error) { /* gone */ } };
  // What the controls ask of the preview of the current slide (deck.js, "deck-cockpit").
  const cockpit = (act, ...args) => send(now.contentWindow, { namespace: "deck-cockpit", act, args });
  // A [pause] cue's length: "[pause]" 2 s, "[pause 5s]", "[pause 1.5s]", "[pause 2m]", a bare number seconds (format/SPEC.md);
  // said as seconds, or as minutes when it is whole minutes.
  const PAUSE_MARK = /\[pause(?:\s+(\d+(?:\.\d+)?)\s*(s|m)?)?\]/gi;
  const pauseSeconds = (n, unit) => (n === undefined ? 2 : /m/i.test(unit || "") ? Number(n) * 60 : Number(n));
  const lengthSaid = (seconds) => (seconds >= 60 && seconds % 60 === 0 ? seconds / 60 + " min" : seconds + " s");
  const withoutPause = (shown) => { const { paused: _paused, ...rest } = shown || {}; return rest; };

  // ---------------------------------------------------------------- this run: shown and hidden
  // Which slides are shown this time, for this run only: the presentation file never changes. The
  // presenter hides slides or whole sections, shows hidden ones, or stops after a section, from the
  // filmstrip (and H for the slide on show); Reset goes back to the presentation's own hidden set.
  // It is kept for this tab, so loading the presenter view again keeps it, and so does Resume; a new run starts afresh.
  // Indices are places in the whole presentation (deck.js's `full`), the same in every window.
  const RUN = "slide-deck-run:" + talk;
  let run = (() => {
    const again = ((performance.getEntriesByType("navigation") || [])[0] || {}).type === "reload";
    try { if (!again && !params.has("clock")) sessionStorage.removeItem(RUN); return JSON.parse(sessionStorage.getItem(RUN) || "null") || { shown: {}, stop: -1 }; } catch (error) { return { shown: {}, stop: -1 }; }
  })();
  const runEmpty = () => !Object.keys(run.shown).length && run.stop < 0 && !(run.visit >= 0);
  function sendRun(where) {
    if (!where || where === "audience") pipe.say("run", { run });
    if (!where || where === "now") cockpit("run", run);
    if (!where || where === "next") send(next.contentWindow, { namespace: "deck-cockpit", act: "run", args: [run] });
  }
  function setRun(changed) {
    run = changed;
    try { sessionStorage.setItem(RUN, JSON.stringify(run)); } catch (error) { /* a private window: it holds while open */ }
    sendRun();
    if (state.last) setTimeout(() => pipe.say("go", { state: state.last }), 120); // the audience's window where the preview now is
    drawRun();
  }
  // Whether the slide at place i (of the whole presentation) is shown in this run.
  const shownAt = (i) => (Object.prototype.hasOwnProperty.call(run.shown, i) ? !!run.shown[i] : !(film[i] && film[i].baseHidden)) && !(run.stop >= 0 && i > run.stop);
  function toggleSlide(i) {
    const shown = { ...run.shown }, want = !shownAt(i);
    const base = !(film[i] && film[i].baseHidden);
    if (want === base) delete shown[i]; else shown[i] = want;
    setRun({ shown, stop: want && run.stop >= 0 && i > run.stop ? -1 : run.stop });
  }
  function toggleSection(items) {
    const want = !items.some((i) => shownAt(i)), shown = { ...run.shown };
    for (const i of items) { const base = !(film[i] && film[i].baseHidden); if (want === base) delete shown[i]; else shown[i] = want; }
    setRun({ shown, stop: want && run.stop >= 0 && Math.max(...items) > run.stop ? -1 : run.stop });
  }
  const stopAfter = (items) => setRun({ ...run, stop: run.stop === Math.max(...items) ? -1 : Math.max(...items) });
  const resetRun = () => setRun({ shown: {}, stop: -1 });
  // A black screen (B) or a white one (W) for the audience; the same key again brings the slide back,
  // the other one switches the colour.
  function blank(on, white) {
    const want = !!white;
    state.blank = on === undefined ? !(state.blank && !!state.white === want) : !!on;
    state.white = state.blank && want;
    pipe.say("blank", { on: state.blank, white: state.white });
    refresh();
  }
  // A slide's number typed, then Enter, goes there (as in PowerPoint); with a marking tool in hand
  // the digits are its colours instead. Esc with nothing to put away does nothing.
  let typed = "", typedTimer = null;
  function note(text, ms) {
    jump.textContent = text;
    jump.hidden = !text;
    clearTimeout(typedTimer);
    if (text) typedTimer = setTimeout(() => { typed = ""; jump.hidden = true; }, ms || 3000);
  }
  // Q asks, in a small card in this window only, and it stays until it is answered: Stop presenting has the focus, so
  // Enter ends, and so does Q again; Cancel or Esc goes back. Every other key does what it always does meanwhile, Space
  // too. (The End button asks nothing.)
  let asking = false;
  const stopIt = button("", "End the presentation", () => end(), "pv-main");
  const goOn = button("Cancel (Esc)", "Go on presenting", () => answered());
  const ask = h("div", { className: "pv-ask", hidden: true, role: "alertdialog" }, h("p", {}, "End the presentation?"), h("div", {}, goOn, stopIt));
  ask.setAttribute("aria-label", "End the presentation?");
  function askEnd() {
    if (asking) { end(); return; }
    asking = true;
    stopIt.textContent = `Stop presenting (${core.keys.label("presenter.end") || "Q"})`;
    ask.hidden = false;
    placeNote();
    pipe.say("asked", { on: true });
    stopIt.focus();
  }
  function answered() {
    asking = false;
    ask.hidden = true;
    placeNote();
    pipe.say("asked", { on: false });
    view.focus();
  }

  const parsed = (event) => { try { return JSON.parse(event.data); } catch (error) { return null; } }; // a message's JSON, or null
  // The preview of the current slide says what the speaker did.
  window.addEventListener("message", (event) => {
    if (!window.SlideSanitize.fromOurs(event, [now.contentWindow, next.contentWindow])) return; // (only its own previews: core/sanitize.js)
    if (event.source === next.contentWindow) {
      // The preview of the next slide is ready: the run in force reaches it.
      const said = parsed(event);
      if (said && said.kind === "ready" && !runEmpty()) sendRun("next");
      return;
    }
    if (event.source !== now.contentWindow || state.ended) return;
    const data = parsed(event);
    if (!data) return;
    if (data.namespace === "deck-annotate") { hasMarks(data); pipe.say("marks", { data }); }
    else if (data.namespace !== "deck-present") return;
    else if (data.kind === "state") {
      state.last = withoutPause(data.state);
      pipe.say("go", { state: state.last });
      send(next.contentWindow, { method: "slide", args: [data.state.indexh + 1, 0] }); // the other preview shows the slide that comes after
    } else if (data.kind === "at") {
      takeRatio();
      if (!state.runSent && !runEmpty()) { state.runSent = true; sendRun("now"); } // a run kept across a reload of this view
      state.full = typeof data.full === "number" ? data.full : state.full;
      // A step within the slide (a fragment shown or hidden) is not a new slide: the notes stay
      // where they are (Benjamin hit this: each list item sent the Teleprompter back to the top).
      // A step forward moves them on to the next "[step]" mark, if the notes have one; never back.
      const sameSlide = data.file === state.file && data.n === state.n && state.notesFor === data.n;
      const stepped = sameSlide && typeof data.step === "number" && data.step > (state.step ?? -1);
      state.step = typeof data.step === "number" ? data.step : -1;
      Object.assign(state, { file: data.file, n: data.n, total: data.total, chapters: !!data.chapters, first: !!data.first, final: !!data.last });
      Object.assign(state, { id: data.id || "", trail: data.trail || {} });
      if (sameSlide) {
        if (stepped) stepOn();
        refresh();
        return;
      }
      state.notesFor = data.n;
      // "[pause]", "[pause 5s]" or "[pause 2m]" in the notes: a mark the Teleprompter holds at (shown as a small chip elsewhere).
      // (A slide with handout text but no notes says so above the folded text: an export without the speaker notes has none at all.)
      const spoken = (data.notes || "").replace(/<details[\s\S]*$/i, "").replace(/<[^>]+>/g, "").trim();
      notes.innerHTML = ((spoken ? "" : '<p class="pv-none">No notes for this slide</p>') + (data.notes || "")).replace(PAUSE_MARK, (m, n, unit) => { const s = pauseSeconds(n, unit); return `<span class="tp-pause" data-seconds="${s}" title="Pause ${lengthSaid(s)}"><i class="tp-left">${lengthSaid(s)}</i></span>`; })
        .replace(/\[next\]/gi, '<span class="tp-next" title="Next slide: the Teleprompter holds here until you move on"></span>').replace(/\[step\s+auto\]/gi, '<span class="tp-step tp-auto"></span>').replace(/\[step\]/gi, '<span class="tp-step"></span>');
      // (titles here: the talk's own notes come with the marks made into spans already)
      notes.querySelectorAll(".tp-step").forEach((mark) => { mark.title = mark.classList.contains("tp-auto") ? "By itself: the Teleprompter does this click as it scrolls past" : "Click: the press that shows the slide's next item"; });
      // (The talk's own notes come with [pause] made into spans already: each gets its length, shown in the band.)
      notes.querySelectorAll(".tp-pause").forEach((mark) => { if (!mark.querySelector(".tp-left")) mark.append(h("i", { className: "tp-left" }, lengthSaid(Number(mark.dataset.seconds) || 2))); });
      notes.scrollTop = 0; // each slide's notes from their start
      if (tp.on) requestAnimationFrame(() => tpMeasure(true));
      pipe.say("at", { file: data.file, n: data.n, total: data.total, full: state.full });
      tellLive();
      placeStrip(); // the filmstrip glides to the slide on show
      refresh();
      afterAt();
    } else if (data.kind === "marking") { state.marking = data.state; refresh(); }
    else if (data.kind === "visit-left") { if (run.visit >= 0) setRun({ ...run, visit: -1 }); } // moved on from a hidden slide shown on demand
    else if (data.kind === "overview") { state.overview = !!data.open; state.searching = !!data.open && !!data.searching; refresh(); }
    // (A digit, Enter or Backspace pressed with the keyboard in the slide's frame: heard as if pressed on this page.)
    else if (data.kind === "typed") { if (/^([0-9]|Enter|Backspace)$/.test(data.key)) view.dispatchEvent(new KeyboardEvent("keydown", { key: data.key, repeat: !!data.repeat, bubbles: true, cancelable: true })); }
    else if (data.kind === "key") { if (data.key === "q") askEnd(); else if (data.key === "b" || data.key === "w") blank(undefined, data.key === "w"); else if (data.key === "v") video("toggle"); }
  });
  // The audience's window says where it is, what is marked on it, and when it goes.
  let leaving = null;
  pipe.hear((data) => {
    if (state.ended) return;
    if (data.kind === "here") {
      clearTimeout(leaving);
      state.attached = true;
      state.closingOnPurpose = false;
      pipe.say("where"); // which screen it is on (the window button says so)
      setTimeout(windowState, 0);
      say.hidden = true;
      // A window that has just opened is told where the talk is (the first one sets it), and whether it is black.
      if (!runEmpty()) pipe.say("run", { run }); // (before where to go: the places are the run's)
      if (state.last) pipe.say("go", { state: state.last });
      else if (data.state) send(now.contentWindow, { method: "setState", args: [withoutPause(data.state)] });
      if (state.blank) pipe.say("blank", { on: true, white: !!state.white });
      send(now.contentWindow, { namespace: "deck-annotate", op: "hello" }); // (the marks made so far, for a window opened again)
    } else if (data.kind === "quit") {
      // Q in the audience's window, or Enter or Esc there while this page asks.
      if (data.key === "q") askEnd(); else if (asking) { if (data.key === "Enter") end(); else answered(); }
    } else if (data.kind === "state") send(now.contentWindow, { method: "setState", args: [withoutPause(data.state)] });
    else if (data.kind === "blanked") { state.blank = !!data.on; state.white = !!data.on && !!data.white; refresh(); }
    else if (data.kind === "videos") {
      if (data.h !== state.videosAt) state.vi = 0; // another slide: its first video
      state.videosAt = data.h;
      state.videos = data.list || [];
      showVideos();
    }
    else if (data.kind === "marks") { hasMarks(data.data); send(now.contentWindow, data.data); }
    else if (data.kind === "placed") {
      // Where the audience's window is: on another screen than this one, the window button says so (and the Checklist hears it).
      state.placedAway = (data.screenLeft || 0) !== (screen.availLeft || 0) || data.left >= window.screenX + screen.width || data.left + 50 < window.screenX - screen.width;
      windowState();
      if (window.SlidePreflight) window.SlidePreflight.placed(data);
    }
    else if (data.kind === "edit") end(data.file, true);
    else if (data.kind === "closed") { clearTimeout(leaving); if (data.asked) { if (state.closingOnPurpose) windowState(); } else if (state.closingOnPurpose) { state.attached = false; windowState(); } else leaving = setTimeout(() => end(), 500); } // a window that is only loading again says "here" right after
    else if (data.kind === "end") end(data.file, false, true);
  });

  // The speaker view's keys are named actions ("keys.presenter.next" in the preferences; core.js,
  // keys). Those that are the talk's (moving, the overview, marking) reach the preview of the
  // current slide as the key the talk knows them by, whatever key was pressed: so a key rebound
  // here needs nothing of the talk's own code, which an exported file also runs.
  const AS_THE_TALK = {
    next: ["ArrowRight", 39], prev: ["ArrowLeft", 37], first: ["Home", 36], last: ["End", 35], overview: ["o", 79],
    laser: ["l", 76], pen: ["p", 80], arrow: ["a", 65], box: ["r", 82], circle: ["c", 67], number: ["n", 78], eraser: ["x", 88],
    "colour-1": ["1", 49], "colour-2": ["2", 50], "colour-3": ["3", 51], "colour-4": ["4", 52], "colour-5": ["5", 53], "colour-6": ["6", 54],
    thinner: ["[", 219], thicker: ["]", 221], dash: ["d", 68], "undo-mark": ["u", 85], "clear-marks": ["Delete", 46], away: ["Escape", 27],
  };
  // The keys the talk would take for one of those actions itself: one that is no longer bound to it here is not passed on.
  const THE_TALKS = new Set([...Object.values(AS_THE_TALK).map(([key]) => key), " ", "PageDown", "PageUp", "ArrowUp", "ArrowDown", "Enter", "Backspace", "b", "w", "q", "v", ".", ",", "?"]);
  function keys(event) {
    if (state.ended || event.target.closest(".prefs-pop")) return;
    const is = (action) => core.keys.is(event, "presenter." + action);
    const take = () => event.preventDefault();
    if (event.key === "Escape" && penBar.close()) { take(); return; } // (an open popup of the annotation bar first, then what is under it)
    if (asking && !state.overview) {
      if (event.key === "Escape") { take(); answered(); return; }
      if (event.key === "Enter" && event.target !== goOn && !typed) { take(); if (!event.repeat) end(); return; } // (a slide's number typed: Enter goes there)
    }
    if (event.target.closest("button, a") && !(typed && event.key === "Enter") && !(asking && event.target === stopIt) && (event.key === "Enter" || event.key === " ")) return;
    const plainKey = !event.ctrlKey && !event.metaKey && !event.altKey;
    const toolInHand = state.marking && state.marking.tool;
    // In the overview, typing searches it (theme/deck.js): a letter starts the search, and while
    // one is typed every key goes there (Esc clears it first). Only there: presenting keys are
    // untouched, and Space, the arrows and the digits keep their meaning until a letter is typed.
    // The audience's window is not told anything until Enter goes to a slide.
    if (state.overview && plainKey && !helpOpen()) {
      const letter = !toolInHand && event.key.length === 1 && /\p{L}/u.test(event.key); // O too: Esc closes the overview
      const typing = state.searching && (event.key.length === 1 || ["Backspace", "Escape", "Enter", "Home", "End"].includes(event.key) || event.key.startsWith("Arrow"));
      const grid = ["Home", "End"].includes(event.key) || event.key.startsWith("Arrow") || (event.key === "Enter" && !typed); // (the overview's own: its first and last slide, a row up or down, the marked one)
      if (letter || typing || grid) {
        take();
        typed = "";
        note("");
        // Said at once here, before the preview's answer comes back, so that fast typing is not split
        // between the search and the presenting keys; the preview's own report then corrects it.
        if (letter) state.searching = true;
        else if (event.key === "Enter") state.searching = false;
        cockpit("key", { key: event.key, keyCode: event.keyCode });
        return;
      }
    }
    // Back to where one jumped from, and forward again (the jump history is the preview's: theme/deck.js).
    if (event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) { take(); cockpit("travel", event.key === "ArrowLeft" ? -1 : 1); return; }
    if (is("end")) { take(); if (!event.repeat) askEnd(); return; }
    if (is("read")) { take(); toStudy(); return; } // Read here, over the cockpit: the audience sees nothing of it
    if (plainKey && !toolInHand && /^[0-9]$/.test(event.key)) { take(); typed = (typed + event.key).slice(0, 4); note(`Go to slide ${typed}: Enter`); return; }
    if (typed && event.key === "Enter") {
      take();
      const n = Math.max(1, Math.min(state.total || 1, Number(typed)));
      typed = "";
      note("");
      cockpit("goto", n);
      return;
    }
    if (typed && event.key === "Escape") { take(); typed = ""; note(""); return; }
    if (typed && event.key === "Backspace") { take(); typed = typed.slice(0, -1); note(typed ? `Go to slide ${typed}: Enter` : ""); return; }
    if (is("chapter-prev") || is("chapter-next")) { take(); cockpit("chapter", is("chapter-next") ? 1 : -1); return; }
    if (is("blank")) { take(); blank(undefined, false); return; } // black for the audience, and back
    if (is("white")) { take(); blank(undefined, true); return; } // white for the audience, and back
    if (is("video")) { take(); video("toggle"); return; } // the slide's video, for the audience
    // The help opens here only, never from a key pressed in the audience's window.
    if (is("help")) { take(); if (event.view === window) core.coach.toggle("present"); return; }
    // The notes: scrolled by a few lines, and their type a step larger or smaller.
    if (is("notes-down") || is("notes-up")) { take(); notes.scrollBy({ top: (is("notes-down") ? 1 : -1) * notes.clientHeight * 0.4, behavior: "smooth" }); return; }
    // The Teleprompter: on and off, and while it is on Space pauses it and + and - set its pace.
    if (is("teleprompter")) { take(); tpToggle(); return; }
    if (is("audience-window")) { take(); toggleWindow(); return; }
    if (is("hide-slide")) { take(); if (typeof state.full === "number") toggleSlide(state.full); return; }
    if (is("run-reset")) { take(); resetRun(); return; }
    if (tp.on) {
      const tele = (action) => core.keys.is(event, "teleprompter." + action);
      if (tele("pause")) { take(); tp.playing = !tp.playing; if (!tp.pausing) tp.hold = 0; drawPace(); return; } // (a [pause] in progress waits too, and goes on where it was)
      if (tele("faster") || tele("slower")) { take(); tpPace(tele("faster") ? 1 : -1); return; }
    }
    // The Pen's marks: undo and redo, step by step, with or without a tool in hand.
    if (is("undo-pen") || is("redo-pen")) { take(); cockpit("mark", is("redo-pen") ? "redo" : "undo"); return; }
    const action = Object.keys(AS_THE_TALK).find(is);
    if (action) {
      const [key, keyCode] = AS_THE_TALK[action];
      cockpit("key", { key, keyCode });
      take();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const plain = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (THE_TALKS.has(plain)) { take(); return; }
    // Any other key is the talk's: the preview of the current slide does what it means there
    // (Esc only puts a marking tool away or closes the overview, and never reaches the audience).
    cockpit("key", { key: event.key, keyCode: event.keyCode });
  }

  // The slide on show, told to the tool's server, so that Study mode elsewhere can follow the
  // lecture (viewer/study.js). Said again every 10 s while presenting; a presenter view that has
  // gone quiet for 30 s is no longer followed. An exported file has no server: nothing is said.
  function tellLive(gone) {
    if (!viewer.live || embedded) return;
    const body = gone ? { talk, gone: true } : { talk, file: state.file, n: state.n, total: state.total };
    fetch("/api/live", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: typeof window.SLIDE_BASE !== "string" }).catch(() => {});
  }
  const liveBeat = setInterval(() => { if (!state.ended && state.file) tellLive(); }, 10000);
  window.addEventListener("pagehide", () => tellLive(true));

  // `single`: the presentation goes on as Slides, on this screen, at slide `single` (from 0): the audience's window closes.
  function end(file, edit, heard, single) {
    if (state.ended) return;
    state.ended = true;
    clearInterval(liveBeat);
    tellLive(true);
    const stopped = file || state.file;
    clearInterval(state.clock);
    if (state.blank) pipe.say("blank", { on: false });
    if (!heard) pipe.say("end", { file: stopped, n: state.n, edit: !!edit, single: single !== undefined });
    try { if (state.win) state.win.close(); } catch (error) { /* already closed */ }
    leaveStudy();
    if (embedded) return; // the page around this one takes over
    if (single !== undefined) { location.replace(viewer.address("single", single || "0")); return; }
    if (edit && viewer.editor(stopped)) { location.href = viewer.editor(stopped); return; }
    // Read, at this slide (among the slides Read has: the presentation's own, whatever this run showed), says it has ended.
    const here = film.find((f) => f.i === state.full);
    const at = here ? Math.max(0, film.filter((f) => !f.baseHidden && f.i <= here.i).length - 1) : state.last ? state.last.indexh : from;
    const said = state.n ? `&ended=${elapsed()}&n=${state.n}` + (here && here.baseHidden ? "&shown=" + encodeURIComponent(here.file) : "") : "";
    // Started from the library page: back there, which says the same.
    if (params.get("from") === "library" && viewer.library()) {
      location.replace(viewer.library() + (said ? `?presented=${encodeURIComponent(decodeURIComponent(viewer.base.split("/").filter(Boolean).pop()))}&at=${at || 0}${said}` : ""));
      return;
    }
    location.replace(viewer.address("read" + said, at || "0"));
  }

  // ---------------------------------------------------------------- the bar of controls
  // The control bar every mode has (theme/deck.js, SlideControls), docked along the bottom: back and forward, previous, the
  // place, next, overview, pen, full screen, help, the switch Slides | Presenter | Read; then what only this view has.
  // Icons are lines on a 20 by 20 grid, drawn in the button's colour; no icon font.
  const ICONS = {
    up: '<path d="M5 9.5l5-5 5 5M5 15.5l5-5 5 5"/>',
    down: '<path d="M5 4.5l5 5 5-5M5 10.5l5 5 5-5"/>',
    blank: '<path d="M3.5 4.5h13v9h-13zM10 13.5v3M7 16.5h6"/><path d="M5.5 6.5h9v5h-9z" fill="currentColor"/>',
    white: '<path d="M3.5 4.5h13v9h-13zM10 13.5v3M7 16.5h6"/><path d="M5.5 6.5h9v5h-9z"/>',
    pause: '<path d="M7.5 5v10M12.5 5v10"/>',
    start: '<path d="M7 4.5l8 5.5-8 5.5z"/>',
    reset: '<path d="M4.6 10a5.4 5.4 0 1 0 1.6-3.9"/><path d="M4.5 3.5v3h3"/>',
    teleprompter: '<path d="M5 3.5h10v6H5z"/><path d="M7 5.8h6M7 7.6h4"/><path d="M10 9.5v4M6.5 16.5h7"/>',
    wait: '<path d="M6 3.5h8M6 16.5h8"/><path d="M7 3.5c0 3.5 6 4 6 6.5s-6 3-6 6.5M13 3.5c0 3.5-6 4-6 6.5s6 3 6 6.5"/>',
    again: '<path d="M5.5 4.5v11"/><path d="M15 4.5 8.5 10l6.5 5.5z"/>',
    sound: '<path d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z"/><path d="M13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9"/>',
    muted: '<path d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z"/><path d="M13.5 8l4 4M17.5 8l-4 4"/>',
  };
  const svg = (paths) => `<svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true">${paths}</svg>`;
  const tools = {};
  // A button over the slide (the video's): an icon or a word, its name on hover.
  function tool(id, icon, tip, run, className) {
    const b = h("button", { type: "button", title: tip, className: "pv-tool " + (className || "") });
    b.dataset.tool = id;
    b.setAttribute("aria-label", tip);
    b.innerHTML = typeof icon === "string" && ICONS[icon] ? svg(ICONS[icon]) : icon;
    // A click leaves the keys with the talk: the button does not keep the focus.
    b.addEventListener("click", (event) => { run(); if (event.detail > 0) view.focus(); });
    tools[id] = b;
    return b;
  }
  // A button of the control bar: the bar's own kind (SlideControls.button), known here by its name.
  function barTool(id, icon, tip, run, word) {
    const b = window.SlideControls.button(ICONS[icon], tip, (event) => { run(); if (event.detail > 0) view.focus(); }, word);
    b.dataset.tool = id;
    tools[id] = b;
    return b;
  }
  const keyed = (action) => { const key = core.keys.label("presenter." + action); return key ? ` (${key})` : ""; };
  const gap = (className) => h("i", { className: className || "deck-sep" });
  const endButton = window.SlideControls.button("", "End presentation", () => end(), "End");
  endButton.classList.add("pv-end", "deck-end");
  const controls = window.SlideControls.build({
    mode: "present", modes: true, compact: 1400, modeKeys: { read: core.keys.label("presenter.read") },
    run: {
      prev: () => cockpit("prev"), next: () => cockpit("next"), overview: () => cockpit("overview"), annotate: () => cockpit("mark", "tool", "pen"),
      fullscreen: () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {}); view.focus(); },
      help: () => core.coach.toggle("present"),
      number: (n) => { cockpit("goto", n); view.focus(); }, back: () => cockpit("travel", -1), forward: () => cockpit("travel", 1),
      // The slide on show by its id, in this view: the link holds when slides are moved about.
      link: () => location.href.split(/[?#]/)[0] + "?present#" + (state.id || "/" + Math.max(0, state.n - 1)),
      // Read opens here, over this view (the audience sees nothing of it); Slides ends this view and shows the talk on this screen.
      mode: (to) => (to === "read" ? toStudy() : end(undefined, false, false, Math.max(0, state.n - 1))),
    },
    extras: [
      barTool("chapter-up", "up", "Section before" + keyed("chapter-prev"), () => cockpit("chapter", -1)),
      barTool("chapter-down", "down", "Section after" + keyed("chapter-next"), () => cockpit("chapter", 1)),
      Object.assign(barTool("blank", "blank", "Black screen (B)", () => blank(undefined, false)), { className: "deck-black" }),
      barTool("white", "white", "White screen (W)", () => blank(undefined, true)),
      gap("pv-gap"),
      clock,
      barTool("clock", "pause", "Pause clock", pauseClock),
      barTool("reset", "reset", "Reset clock", resetClock),
      windowButton,
      endButton],
  });
  const bar = controls.el;
  bar.classList.add("pv-bar");
  bar.setAttribute("aria-label", "Presenting");
  document.addEventListener("fullscreenchange", () => controls.set({ full: !!document.fullscreenElement }));
  // ---------------------------------------------------------------- the Pen, in a row under the slide on show
  // Its tools have a row of their own between the slide and the filmstrip (2026-12-22, Benjamin): always in sight, never
  // over the slide. The keys are the same as ever (L P A R C N X, 1 to 6, [ ] D U Delete).
  // (The bar itself is theme/markbar.js, the same as in a presentation that is only shown.)
  const AS_ACTION = { rect: "box", ellipse: "circle", undo: "undo-pen", redo: "redo-pen", clear: "clear-marks" };
  const penBar = window.SlideMarkBar.build({ act: (what, value) => cockpit("mark", what, value), key: (name) => core.keys.label("presenter." + (AS_ACTION[name] || name)),
    room: () => pen.clientWidth - 12, scale: () => now.getBoundingClientRect().width / 1280,
    after: (event) => { if (event.detail > 0) view.focus(); } }); // a click leaves the keys with the talk
  const pen = penBar.el;
  pen.classList.add("pv-pen");
  pen.setAttribute("aria-label", "Pen: draw on the slide");
  // A short note goes above the question, never over it.
  const placeNote = () => { jump.style.bottom = ask.hidden ? "" : 22 + ask.offsetHeight + 6 + "px"; };
  // (The rows under the slide, for a stacked view's slide to leave them their height: present.css, --pv-under.)
  const rows = new ResizeObserver(() => {
    penBar.fit();
    view.style.setProperty("--pv-under", pen.offsetHeight + strip.offsetHeight + bar.getBoundingClientRect().height + "px");
  });
  requestAnimationFrame(() => [pen, strip, bar].forEach((row) => rows.observe(row)));
  function refresh() {
    const m = state.marking;
    controls.set({ n: state.n, total: state.total, first: !!state.first, last: !!state.final, overview: state.overview, marking: !!(m && m.tool),
      back: (state.trail || {}).back || null, forward: (state.trail || {}).forward || null });
    tools["chapter-up"].disabled = tools["chapter-down"].disabled = !state.chapters;
    if (m.busy) penBar.close();
    penBar.show(m);
    tools.blank.classList.toggle("on", state.blank && !state.white);
    tools.white.classList.toggle("on", state.blank && !!state.white);
    view.classList.toggle("pv-blanked", state.blank);
    view.classList.toggle("pv-whitened", state.blank && !!state.white);
    black.textContent = state.white ? "The audience sees a white screen (W)" : "The audience sees a black screen (B)";
    tools.clock.innerHTML = svg(ICONS[state.stopped ? "start" : "pause"]);
    tools.clock.dataset.tip = state.stopped ? "Start clock" : "Pause clock";
    tools.clock.setAttribute("aria-label", tools.clock.dataset.tip);
  }

  // ---------------------------------------------------------------- the slide's videos, played for the audience
  // The players are in the audience's window; this page says what to do over the presenter
  // channel and shows what the chosen video does there. The preview here is a still.
  const mmss = (s) => { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); };
  function video(op, by) {
    if (!state.videos.length || state.ended) return;
    pipe.say("video", { i: state.vi, op, by });
  }
  const picker = h("select", { className: "pv-pick", title: "Which of the slide's videos the buttons play" });
  picker.addEventListener("change", () => { state.vi = Number(picker.value) || 0; showVideos(); view.focus(); });
  const readout = h("span", { className: "pv-time" });
  const videoName = h("span", { className: "pv-vname" });
  const videoNote = h("span", { className: "pv-vnote" });
  const videoBar = h("div", { className: "pv-video", hidden: true },
    videoName, picker,
    tool("video-toggle", "start", "Play or pause the video for the audience (V)", () => video("toggle")),
    tool("video-restart", "again", "From the start the slide gives it", () => video("restart")),
    tool("video-back", "−10 s", "Back 10 seconds", () => video("seek", -10), "pv-wide"),
    tool("video-forward", "+10 s", "On 10 seconds", () => video("seek", 10), "pv-wide"),
    tool("video-mute", "sound", "Sound off or on", () => video("mute")),
    readout, videoNote);
  videoBar.setAttribute("role", "toolbar");
  videoBar.setAttribute("aria-label", "The slide's video, in the audience's window");
  function showVideos() {
    const list = state.videos;
    if (state.vi >= list.length) state.vi = 0;
    const v = list[state.vi];
    videoBar.hidden = !v;
    view.classList.toggle("pv-has-video", !!v);
    if (!v) return;
    picker.hidden = list.length < 2;
    if (picker.options.length !== list.length || [...picker.options].some((o, i) => o.textContent !== `${i + 1}: ${list[i].name}`)) {
      picker.replaceChildren(...list.map((item, i) => h("option", { value: String(i) }, `${i + 1}: ${item.name}`)));
    }
    picker.value = String(state.vi);
    videoName.textContent = list.length < 2 ? (v.kind === "youtube" ? "YouTube" : v.name) : "Video";
    const toggle = tools["video-toggle"];
    // Not ready yet (a YouTube player still loading): a press is kept and done when it is, and the button shows it waits.
    const icon = !v.ready ? "wait" : v.playing ? "pause" : "start";
    toggle.innerHTML = svg(ICONS[icon]);
    toggle.classList.toggle("waiting", !v.ready);
    toggle.classList.toggle("on", v.playing);
    toggle.title = !v.ready ? (v.waiting ? "Waiting for the player in the audience's window; it plays as soon as it is ready (V)" : "The player in the audience's window is still loading (V)")
      : v.playing ? "Pause the video for the audience (V)" : "Play the video for the audience (V)";
    toggle.dataset.state = !v.ready ? (v.waiting ? "waiting" : "loading") : v.playing ? "playing" : "paused";
    tools["video-mute"].innerHTML = svg(ICONS[v.muted ? "muted" : "sound"]);
    tools["video-mute"].classList.toggle("on", v.muted);
    readout.textContent = !v.ready ? (v.waiting ? "waiting for the player…" : "loading…") : `${mmss(v.time)} / ${v.duration ? mmss(v.duration) : "–:––"}`;
    videoNote.textContent = v.blocked ? "no sound until something is clicked or pressed in the audience's window" : "";
  }

  // The help (core/coach.js): ? outlines the view's areas a few at a time and lists its keys as the
  // preferences bind them. Only in this window: the audience's never shows it.
  const NICE = { ArrowRight: "→", ArrowLeft: "←", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc" };
  const said = (...actions) => actions.map((a) => core.keys.of("presenter." + a).map((k) => NICE[k] || core.keys.say(k)).join("  ")).filter(Boolean).join("   ") || "(none)";
  const helpOpen = () => core.coach.isOpen();
  core.coach.guide("present", {
    title: "The Presenter view",
    steps: [
      { title: "What you and they see", areas: [{ at: ".pv-now", say: "What the audience sees. Draw on it with the Pen: its tools are under it." },
        { at: ".pv-side", say: "Your speaker notes, only here. A− and A+ set their size." }] },
      { title: "Finding your way", areas: [{ at: ".pv-strip", say: "The slides before and after, by section. A click shows one; its eye hides it for this run." },
        { at: ".deck-modes", say: "Slides, Presenter view, Read. Read opens here only." },
        { at: ".pv-checklist", say: "A checklist before you start." }] },
      { title: "Running the talk", areas: [{ at: core.coach.span('.pv-bar [data-action="prev"]', '.pv-bar [data-action="help"]'), say: "Move through the talk, the overview, the pen." },
        { at: core.coach.span('.pv-bar [data-tool="chapter-up"]', '.pv-bar [data-tool="white"]'), say: "Sections, black or white screen." },
        { at: ".pv-clock", say: "Time since you started, and the time of day." },
        { at: ".pv-window", say: "The audience's window: show, open or close it." },
        { at: ".pv-end", say: "End the presentation." }] },
    ],
    keys: () => [["next", "Next"], ["prev", "Previous"], [["first", "last"], "First or last slide"], [["chapter-prev", "chapter-next"], "First slide of the section before or after"], ["overview", "Overview, in this window; a click on a slide takes the audience there"],
      [["laser", "pen", "arrow", "box", "circle", "number", "eraser"], "Laser, pen, arrow, box, circle, numbered marker, eraser (again, or Esc, puts it away)"],
      [null, "With the pen, while held: a straight segment in the stroke (let go: freehand again from its end)", "Shift"],
      [["colour-1", "colour-2", "colour-3", "colour-4", "colour-5", "colour-6", "thinner", "thicker", "dash"], "With a tool in hand: colour, line width, line type"],
      [["undo-pen", "redo-pen"], "Undo or redo the Pen's marks, step by step"], [["undo-mark", "clear-marks"], "Take away the last mark, or every mark on the slide"],
      ["blank", "Black screen for the audience, and back"], ["white", "White screen for the audience, and back"], [null, "Go to slide 12 (with no marking tool in hand)", "12  Enter"],
      [null, "Back from a jump, and forward", "Ctrl+←  Ctrl+→"],
      ["video", "Play or pause the slide's video for the audience"], [["notes-down", "notes-up"], "Scroll the notes"],
      ["teleprompter", "The Teleprompter on and off (while on: Space pauses it, + and - set its pace)"], ["hide-slide", "Hide the slide on show, for this run only"],
      [null, "Teams, Zoom or Meet: share the window named Audience View, not this one, Presenter View", "In a meeting"],
      ["read", "Read, here; the audience sees nothing of it (again: back)"], ["end", "End the presentation: asks first, again or Enter ends it"], ["help", "What is where, and these keys"]]
      .map(([actions, what, keys]) => ({ group: "Presenter view", what, keys: keys || said(...[].concat(actions)) })),
  });
  core.onPrefs(() => arrange());

  // The room for the notes, remembered in this browser: the side column's width (its left edge is
  // dragged), the height of the next slide's preview above the notes (the edge between them is
  // dragged; a double-click folds the preview away or brings it back), and the notes' type size.
  const SIZES = { least: 260, side: 360, font: 19, fonts: [14, 16, 19, 22, 26, 30, 36] };
  const ROOM = "slide-deck-speaker";
  // The notes' size and the side's width by default: the preferences presenter.notes.size and presenter.side.
  const notesSize = () => Number(core.pref("presenter.notes.size", SIZES.font)) || SIZES.font;
  const room = core.local.get(ROOM, {}) || {};
  const keepRoom = () => core.local.set(ROOM, room);
  const sideWidth = () => Math.round(Math.max(SIZES.least, Math.min(innerWidth * 0.6, room.side || core.pref("presenter.side", SIZES.side))));
  function arrange() {
    const width = sideWidth(), most = Math.round((width - 28) / core.slideRatio());
    const tall = room.folded ? 0 : Math.max(60, Math.min(most, room.next === undefined ? most : room.next));
    view.style.setProperty("--pv-side", width + "px");
    view.style.setProperty("--pv-next", tall + "px");
    view.style.setProperty("--pv-notes-size", (room.font || notesSize()) + "px");
    // (A larger or smaller font in the band: measured again, on the same word.)
    if (arrange.font !== (room.font || notesSize())) { arrange.font = room.font || notesSize(); requestAnimationFrame(() => { try { if (tp.on) tpMeasure(false); } catch (error) { /* (before the Teleprompter is made) */ } }); }
    view.classList.toggle("pv-next-folded", !!room.folded);
    larger.disabled = (room.font || notesSize()) >= SIZES.fonts[SIZES.fonts.length - 1];
    smaller.disabled = (room.font || notesSize()) <= SIZES.fonts[0];
  }
  function dragging(grip, moved) {
    grip.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      grip.setPointerCapture(event.pointerId);
      const move = (now) => { moved(now); arrange(); };
      const up = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", up); keepRoom(); view.focus(); };
      grip.addEventListener("pointermove", move);
      grip.addEventListener("pointerup", up);
    });
  }
  const step = (by) => {
    const at = SIZES.fonts.indexOf(room.font || notesSize()), was = at < 0 ? SIZES.fonts.indexOf(SIZES.font) : at;
    room.font = SIZES.fonts[Math.max(0, Math.min(SIZES.fonts.length - 1, was + by))];
    keepRoom(); arrange(); view.focus(); // the keys stay the talk's
  };
  const smaller = button("A−", "Smaller notes", () => step(-1), "pv-size");
  const larger = button("A+", "Larger notes", () => step(1), "pv-size");
  const edge = h("div", { className: "pv-grip pv-grip-side", title: "Drag to make the side with the notes wider or narrower; double-click for the usual width" });
  dragging(edge, (now) => { room.side = Math.round(innerWidth - now.clientX); });
  edge.addEventListener("dblclick", () => { delete room.side; keepRoom(); arrange(); });
  const between = h("div", { className: "pv-grip pv-grip-next", title: "Drag to give the notes more or less room; double-click to fold the next slide away or bring it back" });
  dragging(between, (now) => { room.folded = false; room.next = Math.round(now.clientY - next.getBoundingClientRect().top); });
  between.addEventListener("dblclick", () => { room.folded = !room.folded; keepRoom(); arrange(); });

  const notesHead = h("div", { className: "pv-notes-head" }, h("h3", {}, "Speaker notes"), h("span", { className: "pv-gap" }), smaller, larger);
  const side = h("div", { className: "pv-side" }, edge,
    h("h3", { className: "pv-next-head" }, "Next"), next, between, notesHead, notes);
  // ---------------------------------------------------------------- Teleprompter (an experiment, named so for now)
  // Off by default (the preference presenter.teleprompter turns it on by default; T, or the
  // button in the bar, turns it on and off here). The notes become a narrow band at the top centre,
  // right under a laptop's webcam, in big type, about 40 characters a line, so that reading them
  // looks like looking at the audience; the slides, the clock and the controls are below, smaller.
  // A reading line a third down marks the line to read, and the notes scroll past it at the pace of
  // presenter.teleprompter.wpm (words a minute; + and - change it, the bar shows it). Space pauses
  // and goes on; the wheel or Alt+arrows nudge, and the scroll goes on from there. A new slide starts
  // its notes from the top; when they run out, it waits. "[pause]" (2 s) or "[pause 5s]" in the notes
  // holds the scroll there. The band can be dragged by its head anywhere (it snaps to the top centre,
  // the top corners and the sides) and resized by its corner, remembered in the preferences; a
  // double-click on its head puts it back at the top centre.
  const band = h("div", { className: "pv-band" });
  const corner = h("div", { className: "pv-band-corner", title: "Drag to make the notes larger or smaller" });
  const pace = h("span", { className: "tp-pace deck-soft", title: "Words a minute (+ faster, - slower); Space pauses" });
  // In the band itself (2026-12-01), along its bottom: always there, quiet. − and + step the pace
  // (5 words, or 1 line, a minute); a click on the number types an exact one (Enter, Esc); the
  // opacity, the type's size, Pop out and Close. A pace changed while presenting is for this run
  // only, unless "Save as my pace" (the preference) or "For this presentation" (its meta) keeps it.
  const paceValue = h("button", { type: "button", className: "tp-pace-value", title: "Click to type an exact pace" });
  const paceDown = button("−", "Slower (−)", () => tpPace(-1), "tp-step-pace");
  const paceUp = button("+", "Faster (+)", () => tpPace(1), "tp-step-pace");
  const keepMine = button("Save as my pace", "Keep this pace as yours, for every presentation (Preferences → Teleprompter)", () => keepPace("mine"), "tp-keep");
  const keepHere = button("For this presentation", "Keep this pace for this presentation only", () => keepPace("here"), "tp-keep");
  const useDefault = button("Use my default", "Forget this presentation's own pace: your speaking pace again", () => keepPace("default"), "tp-keep");
  paceValue.addEventListener("click", () => editPace());
  const closeBand = button("✕", "Turn the Teleprompter off (T)", () => tpToggle(), "tp-close");
  const tpBar = h("div", { className: "tp-bar" }, paceDown, paceValue, paceUp, keepMine, keepHere, useDefault, h("span", { className: "pv-gap" }));
  // In its head (shown on hover): how see-through it is (remembered), and, where the browser has
  // Document Picture-in-Picture (Chrome, Edge; not Firefox), Pop out: a window of its own that
  // stays on top of other programs, over a video call next to the camera, say.
  const opacity = h("input", { type: "range", min: 0.35, max: 1, step: 0.05, className: "tp-opacity", title: "How see-through the Teleprompter is" });
  opacity.setAttribute("aria-label", "Teleprompter opacity");
  opacity.addEventListener("input", () => view.style.setProperty("--tp-opacity", opacity.value));
  opacity.addEventListener("change", () => { setPref({ "presenter.teleprompter.opacity": Number(opacity.value) }); view.focus(); });
  const popout = button("Pop out", "The Teleprompter in a window of its own, on top of other programs (Chrome and Edge)", () => popOut(), "tp-popout");
  let popped = null;
  async function popOut() {
    if (!window.documentPictureInPicture || popped) return;
    const box = band.getBoundingClientRect();
    popped = await window.documentPictureInPicture.requestWindow({ width: Math.round(box.width), height: Math.round(box.height) });
    for (const sheet of document.styleSheets) {
      const style = popped.document.createElement("style");
      try { style.textContent = [...sheet.cssRules].map((rule) => rule.cssText).join("\n"); } catch (error) { continue; }
      popped.document.head.append(style);
    }
    const root = popped.document.documentElement;
    root.dataset.ui = document.documentElement.dataset.ui;
    for (const name of ["--pv-notes-size", "--tp-opacity"]) root.style.setProperty(name, view.style.getPropertyValue(name));
    popped.document.body.className = "pv-tele pv-popped";
    popped.document.body.append(band);
    popped.document.addEventListener("keydown", keys);
    popped.addEventListener("pagehide", () => { popped = null; band.remove(); applyLayout(); requestAnimationFrame(() => tpMeasure(false)); });
    requestAnimationFrame(() => tpMeasure(false));
  }
  // For the checks alone (their init script sets it; no setting or button has it): the teleprompter's clock runs this many times fast.
  const tpClock = Number(window.SlideCheckClock) || 1, tpNow = () => performance.now() * tpClock;
  const tp = { on: core.pref("presenter.teleprompter", false) === true, playing: true, pos: 0, hold: 0, last: 0, pauses: [], wpm: Number(core.pref("presenter.teleprompter.wpm", 140)) || 140, ours: false,
    // The pacing (2026-12-01): "words" follows the words of the next lines; "steady" is a constant lines a minute.
    pacing: core.pref("presenter.teleprompter.pacing", "words") === "steady" ? "steady" : "words",
    lpm: Number(core.pref("presenter.teleprompter.lpm", 20)) || 20,
    lines: [], lineH: 30, speed: 0, set: -1, crossed: [] };
  // My speaking pace (the preference) is every presentation's, unless one has its own (its meta, teleprompter_wpm / _lpm).
  tp.baseWpm = tp.wpm;
  tp.baseLpm = tp.lpm;
  if (viewer.live) fetch(`/api/deck/${encodeURIComponent(talk)}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
    const meta = (d && d.meta) || {}, own = Number(meta.teleprompter_wpm), ownLines = Number(meta.teleprompter_lpm);
    if (own >= 60 && own <= 300) { tp.wpm = tp.baseWpm = own; tp.ownPace = true; }
    if (ownLines >= 6 && ownLines <= 60) { tp.lpm = tp.baseLpm = ownLines; tp.ownPace = true; }
    drawPace();
  }).catch(() => {});
  const custom = () => core.pref("presenter.teleprompter.place", "top") === "custom";
  function boxNow() {
    const parts = String(core.pref("presenter.notes.box", "") || "").split(",").map(Number);
    return parts.length === 4 && parts.every((n) => Number.isFinite(n)) ? parts : [0.3, 0, 0.4, 0.36];
  }
  function placeBand() {
    const [x, y, w, hgt] = boxNow();
    Object.assign(band.style, tp.on && custom()
      ? { left: x * 100 + "vw", top: y * 100 + "vh", width: w * 100 + "vw", height: hgt * 100 + "vh" }
      : { left: "", top: "", width: "", height: "" });
  }
  function applyLayout() {
    view.classList.toggle("pv-tele", tp.on);
    view.classList.toggle("pv-custom", tp.on && custom());
    if (!tp.on && popped) { popped.close(); popped = null; }
    if (!tp.on) {
      if (notes.parentElement !== side) side.append(notesHead, notes);
      if (smaller.parentElement !== notesHead) notesHead.append(smaller, larger);
      band.remove(); notes.style.paddingTop = notes.style.paddingBottom = "";
    } else {
      // The head is the side panel's; in the band its controls are in the bar along the bottom.
      if (notesHead.parentElement === band || notesHead.parentElement === side) notesHead.remove();
      tpBar.append(opacity, smaller, larger, popout, closeBand);
      band.append(notes, tpBar, corner);
      if (!band.isConnected && !popped) view.prepend(band);
    }
    opacity.value = String(Number(core.pref("presenter.teleprompter.opacity", 0.8)) || 0.8);
    view.style.setProperty("--tp-opacity", opacity.value);
    opacity.hidden = !tp.on;
    popout.hidden = !tp.on || !window.documentPictureInPicture || !!popped;

    placeBand();
    if (tools.teleprompter) {
      tools.teleprompter.classList.toggle("on", tp.on);
      tools.teleprompter.setAttribute("aria-pressed", String(tp.on));
    }
    pace.hidden = !tp.on;
    drawPace();
    requestAnimationFrame(() => tpMeasure(false));
  }
  function drawPace() {
    pace.textContent = paceValue.textContent = (tp.pacing === "steady" ? `${tp.lpm} lines/min` : `${tp.wpm} wpm`) + (tp.playing ? "" : " · paused");
    const base = tp.pacing === "steady" ? tp.baseLpm : tp.baseWpm, now = tp.pacing === "steady" ? tp.lpm : tp.wpm;
    keepMine.hidden = keepHere.hidden = now === base;
    useDefault.hidden = !tp.ownPace || now !== base;
    pace.title = tp.pacing === "steady" ? "Lines a minute, steady (+ faster, - slower); Space pauses" : "Words a minute (+ faster, - slower); Space pauses";
  }
  // The notes' text as lines, measured once per layout: where each line is (px from the first
  // line's top, as the scroll counts) and how many words it holds. The [pause] chips are not words.
  function tpLines() {
    const at = (parseFloat(notes.style.paddingTop) || 0) - (tp.extra || 0); // (the reading line's top)
    tp.lineH = parseFloat(getComputedStyle(notes).lineHeight) || 30;
    const base = notes.getBoundingClientRect().top + notes.clientTop + at - notes.scrollTop;
    const left = notes.getBoundingClientRect().left; // (the word cue's places, across the column)
    const lines = [], range = document.createRange();
    const walker = document.createTreeWalker(notes, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.parentElement || node.parentElement.closest(".tp-pause, .tp-next, .tp-step")) continue;
      const word = /\S+/g;
      for (let m = word.exec(node.data); m; m = word.exec(node.data)) {
        range.setStart(node, m.index);
        range.setEnd(node, m.index + m[0].length);
        const box = range.getClientRects()[0];
        if (!box) continue;
        const y = box.top - base - (tp.lineH - box.height) / 2; // the line's own top, whatever the font's box
        const last = lines[lines.length - 1];
        const word = { x: box.left - left, w: box.width };
        if (last && Math.abs(last.y - y) < tp.lineH / 2) { last.words += 1; last.boxes.push(word); }
        else lines.push({ y, words: 1, boxes: [word] });
      }
    }
    lines.forEach((l, i) => { l.span = Math.max(1, Math.min(tp.lineH, lines[i + 1] ? lines[i + 1].y - l.y : tp.lineH)); });
    tp.lines = lines;
    tp.average = lines.length ? lines.reduce((sum, l) => sum + l.words, 0) / lines.length : 6;
  }
  // Seconds a pixel of the notes takes to pass the reading line at `y`: a line's words at the pace
  // set, spread over its height; between paragraphs, as long as a line of average length (a breath).
  function tpSecondsPerPx(y) {
    if (tp.pacing === "steady") return 60 / (tp.lpm * tp.lineH);
    // Each line over its own measured height (the next line's top, at most one line-height: the room
    // between paragraphs beyond that holds about as long as an average line), so the pace is words a
    // minute whatever the font, the band or the window make of the lines.
    const line = tp.lines.find((l) => y >= l.y && y < l.y + l.span);
    return line ? (line.words * 60) / (tp.wpm * line.span) : (tp.average * 60) / (tp.wpm * tp.lineH);
  }
  // The speed now: the pixels of the next two and a half lines over the time they take.
  function tpTarget(y) {
    const span = tp.lineH * 2.5, step = 2;
    let seconds = 0;
    for (let d = 0; d < span; d += step) seconds += tpSecondsPerPx(y + d) * step;
    return seconds > 0 ? span / seconds : 0;
  }
  // Where the reading line is, and the notes' room so that their first line starts on it and their last can reach it.
  // Where the reading line is, as a word of the notes (a fraction of one): kept across a change of
  // size (the band dragged, the font larger or smaller, the window, ui.scale), so the pace stays in
  // words a minute and the reader stays on the same word.
  function wordAt(pos) {
    const lines = tp.lines || [];
    let k = -1;
    for (let i = 0; i < lines.length && lines[i].y <= pos + 0.5; i += 1) k = i;
    if (k < 0) return null;
    const before = lines.slice(0, k).reduce((sum, l) => sum + l.words, 0);
    const span = lines[k + 1] ? lines[k + 1].y - lines[k].y : tp.lineH || 30;
    return before + Math.max(0, Math.min(1, (pos - lines[k].y) / Math.max(1, span))) * lines[k].words;
  }
  function posOf(word) {
    let before = 0;
    const lines = tp.lines || [];
    for (let i = 0; i < lines.length; i += 1) {
      if (word < before + lines[i].words || i === lines.length - 1) {
        const span = lines[i + 1] ? lines[i + 1].y - lines[i].y : tp.lineH || 30;
        return lines[i].y + Math.max(0, Math.min(1, (word - before) / lines[i].words)) * span;
      }
      before += lines[i].words;
    }
    return 0;
  }
  function tpMeasure(fromTop) {
    if (!tp.on) return;
    const anchor = !fromTop && tp.lines && tp.lines.length && tp.pos > 0 ? wordAt(tp.pos) : null;
    const keepPause = !fromTop ? tp.pausing : null;
    const room = notes.clientHeight - (parseFloat(notes.style.paddingTop) || 0) - (parseFloat(notes.style.paddingBottom) || 0);
    const at = Math.round(notes.clientHeight / 3);
    const line = parseFloat(getComputedStyle(notes).lineHeight) || 30;
    // One line more above the text than the reading line needs: a [pause] on the very first line can
    // then stop with its middle on the reading line too (no scroll below 0 is needed for it).
    tp.extra = Math.round(line);
    // (Top and bottom together are the notes' height, never more: else the box grows each time it is measured.
    // The last line can still reach the reading line: the extra line above makes up for the one less below.)
    const height = notes.clientHeight;
    notes.style.paddingTop = at + tp.extra + "px";
    notes.style.paddingBottom = Math.max(0, Math.round(height - at - tp.extra)) + "px";
    // The reading line is where the text is brightest: the fade (present.css) is centred there. No bar, no line, no box.
    notes.style.setProperty("--tp-at", ((at + line / 2) / notes.clientHeight * 100).toFixed(1) + "%");
    // The one hard marker: a small triangle at the band's left edge, pointing at the reading line, so
    // one sees exactly when a pause line reaches it and starts.
    if (!centre.isConnected) band.append(centre);
    centre.style.top = (notes.offsetTop + at + line / 2).toFixed(1) + "px";
    notes.querySelectorAll(".tp-pause .tp-left").forEach((label) => { label.textContent = lengthSaid(Number(label.parentElement.dataset.seconds) || 2); });
    if (fromTop) notes.querySelectorAll(".tp-pause").forEach((mark) => { mark.classList.remove("filling", "filled"); mark.style.removeProperty("--fill"); });
    tp.pausing = null;
    // One reading coordinate for everything (2026-12-01): the middle of a line at the reading line,
    // at + line / 2 from the top of the notes. The fade is brightest there, the triangle points there,
    // and a pause line stops with its own middle there (its thickness and the triangle's height included).
    const reading = at + line / 2;
    tp.pauses = [...notes.querySelectorAll(".tp-pause, .tp-next")].map((mark) => ({ el: mark, y: mark.offsetTop - notes.offsetTop + mark.offsetHeight / 2 - reading, seconds: mark.classList.contains("tp-next") ? Infinity : Number(mark.dataset.seconds) || 2, done: false }))
      .sort((a, b) => a.y - b.y);
    tp.steps = [...notes.querySelectorAll(".tp-step")].map((mark) => mark.offsetTop - notes.offsetTop - at);
    // "[step auto]": the click done as the reading line passes the mark (tpFrame); one passed stays done.
    tp.autos = [...notes.querySelectorAll(".tp-auto")].map((mark) => ({ el: mark, y: mark.offsetTop - notes.offsetTop - at, done: !fromTop && (tp.autos || []).some((a) => a.el === mark && a.done) }));
    if (fromTop) { tp.pos = tp.extra; tp.speed = 0; tp.crossed = []; tp.hold = tpNow() + 1200; tp.autoStep = false; setScroll(tp.pos); }
    tpLines();
    tp.speed = 0; // (the speed in px a second starts again from what the lines as they are now ask for)
    if (anchor !== null) {
      // The same word at the reading line; the pauses already passed stay passed, one in progress goes on.
      tp.pos = posOf(anchor);
      setScroll(tp.pos);
      tp.pauses.forEach((p) => { if (p.y < tp.pos - 1) p.done = true; });
      if (keepPause) {
        const same = tp.pauses.find((p) => p.el === keepPause.pause.el);
        if (same) { same.done = true; tp.pausing = { pause: same }; }
      }
    }
    void room;
  }
  // Any change of the notes' size re-measures (the font keys, the band dragged, the window, ui.scale).
  if (window.ResizeObserver) {
    let size = "";
    new ResizeObserver(() => {
      const now = `${notes.clientWidth}x${notes.clientHeight}:${getComputedStyle(notes).fontSize}`;
      if (now !== size && tp.on) { size = now; requestAnimationFrame(() => tpMeasure(false)); }
    }).observe(notes);
  }
  // The scroll is kept as a fraction (tp.pos); the browser rounds what it shows. Only a scroll that
  // is not the one set here (the wheel, Alt+arrows) moves tp.pos: reading back the rounded value
  // after every step of our own lost the fraction each frame, which made the scroll far too slow.
  // A step forward within the slide: the notes move on to the next "[step]" mark below where they
  // are (the Teleprompter's reading line, or the top of the notes panel); never back.
  function stepOn() {
    if (tp.autoStep) { tp.autoStep = false; return; } // (the step a "[step auto]" did: the notes are at it already)
    if (tp.on) {
      const next = (tp.steps || []).find((y) => y > tp.pos + 2);
      if (next === undefined) return;
      tp.pos = next;
      tp.pauses.forEach((p) => { if (p.y < next) p.done = true; });
      (tp.autos || []).forEach((a) => { if (a.y <= next) { a.done = true; a.el.classList.add("tp-done"); } }); // (a press got there first: the mark does no second click)
      tp.hold = tpNow() + 600;
      setScroll(next);
      return;
    }
    const mark = [...notes.querySelectorAll(".tp-step")].find((m) => m.offsetTop - notes.offsetTop > notes.scrollTop + 2);
    if (mark) notes.scrollTo({ top: mark.offsetTop - notes.offsetTop - 8, behavior: "smooth" });
  }
  function setScroll(y) { tp.ours = true; notes.scrollTop = y; tp.set = notes.scrollTop; requestAnimationFrame(() => { tp.ours = false; }); }
  notes.addEventListener("scroll", () => {
    if (!tp.on || tp.ours || Math.abs(notes.scrollTop - tp.set) <= 1) return;
    tp.pos = notes.scrollTop;
    tp.set = notes.scrollTop;
    tp.pauses.forEach((p) => { if (p.y > tp.pos) p.done = false; });
  });
  // "Where I should be" (presenter.teleprompter.cue, off by default): the lines passed dimmer and the
  // current one a little stronger ("line"), or a faint underline moving along the words at the pace ("word").
  const centre = h("div", { className: "tp-centre", "aria-hidden": "true" });
  const cueWord = h("div", { className: "tp-cue-word", "aria-hidden": "true" });
  const cuePassed = h("div", { className: "tp-cue-passed", "aria-hidden": "true" });
  function drawCue() {
    const mode = tp.on ? core.pref("presenter.teleprompter.cue", "off") : "off";
    band.classList.toggle("tp-cue-line-on", mode === "line");
    cueWord.hidden = mode !== "word";
    cuePassed.hidden = true; // (Line is the steeper fade alone, present.css: an overlay read as a box)
    if (mode === "off") return;
    if (!cueWord.isConnected) band.append(cuePassed, cueWord);
    const at = (parseFloat(notes.style.paddingTop) || 0) - (tp.extra || 0);
    if (mode === "line") {
      Object.assign(cuePassed.style, { top: notes.offsetTop + "px", left: notes.offsetLeft + "px", width: notes.clientWidth + "px", height: Math.max(0, at - 6) + "px" });
      return;
    }
    // Which line is at the reading line, and how far through it the pace is: that word.
    const k = tp.lines.findLastIndex((l) => l.y <= tp.pos + 1);
    const line = tp.lines[k];
    if (!line || !line.boxes) { cueWord.hidden = true; return; }
    const next = tp.lines[k + 1];
    const span = next ? Math.max(1, next.y - line.y) : tp.lineH;
    const word = line.boxes[Math.min(line.boxes.length - 1, Math.floor(Math.max(0, tp.pos - line.y) / span * line.boxes.length))];
    const bandLeft = band.getBoundingClientRect().left, notesLeft = notes.getBoundingClientRect().left;
    cueWord.style.transform = `translate(${(notesLeft - bandLeft + word.x).toFixed(1)}px, ${(notes.offsetTop + at + tp.lineH - 3).toFixed(1)}px)`;
    cueWord.style.width = word.w.toFixed(1) + "px";
  }
  function tpFrame(now) {
    const time = now * tpClock, dt = tp.last ? Math.min(0.1 * tpClock, (time - tp.last) / 1000) : 0;
    tp.last = time;
    // Space during a [pause]: the pause waits too, and its line goes on filling from where it was.
    if (tp.on && !tp.playing && tp.pausing) tp.hold += dt * 1000;
    if (tp.pausing) {
      const { pause } = tp.pausing;
      const fill = Math.max(0, Math.min(1, 1 - (tp.hold - time) / (pause.seconds * 1000)));
      pause.el.style.setProperty("--fill", fill.toFixed(3));
      const label = pause.el.querySelector(".tp-left"); // its length, counting down while it fills
      if (label) label.textContent = Math.max(0, Math.ceil((tp.hold - time) / 1000)) + " s";
      if (time >= tp.hold && tp.playing) { pause.el.classList.remove("filling"); pause.el.classList.add("filled"); tp.pausing = null; }
    }
    if (tp.on && tp.playing && time >= tp.hold) {
      const end = notes.scrollHeight - notes.clientHeight;
      if (tp.lines.length && tp.pos < end) {
        // The speed eases towards what the next lines ask for (about half a second), so it never jerks.
        const target = tpTarget(tp.pos);
        tp.speed = tp.speed ? tp.speed + (target - tp.speed) * (1 - Math.exp(-dt / 0.5)) : target;
        const next = tp.pos + tp.speed * dt;
        const pause = tp.pauses.find((p) => !p.done && p.y <= next);
        if (pause) {
          pause.done = true;
          tp.pos = pause.y; // (exactly: its middle on the reading line, also for one on the very first line)
          tp.hold = time + pause.seconds * 1000;
          // A [pause]: its line across the column fills, left to right, over its seconds; then the scroll goes on.
          if (Number.isFinite(pause.seconds) && pause.el) { tp.pausing = { pause }; pause.el.classList.add("filling"); }
        }
        else tp.pos = Math.min(end, next); // run out: it waits there
        // For the checks: when each line reached the reading line (its clock, in ms).
        tp.lines.forEach((line, i) => { if (!tp.crossed[i] && tp.pos >= line.y) tp.crossed[i] = time; });
        setScroll(tp.pos);
        // A "[step auto]" reached: the Teleprompter does the click (the step that comes of it leaves the notes where they are).
        const auto = (tp.autos || []).find((a) => !a.done && a.y <= tp.pos);
        if (auto) { auto.done = true; auto.el.classList.add("tp-done"); tp.autoStep = true; cockpit("next"); }
      }
    }
    drawCue();
    (popped || window).requestAnimationFrame(tpFrame); // (popped out, its window draws on while this one may be hidden)
  }
  // What the checks read: the lines with their words, and when each reached the reading line.
  window.SlideTeleprompter = { state: () => ({ on: tp.on, pacing: tp.pacing, wpm: tp.wpm, lpm: tp.lpm, pos: tp.pos, speed: tp.speed, lineH: tp.lineH,
    lines: tp.lines.map((l) => ({ y: l.y, words: l.words })), crossed: [...tp.crossed], word: wordAt(tp.pos), extra: tp.extra || 0, pausing: !!tp.pausing, playing: tp.playing, steps: [...(tp.steps || [])], autos: (tp.autos || []).map((a) => ({ y: a.y, done: a.done })), next: tp.pauses.filter((p) => p.seconds === Infinity).map((p) => p.y) }) };
  requestAnimationFrame(tpFrame);
  const tpToggle = () => { tp.on = !tp.on; tp.playing = true; applyLayout(); requestAnimationFrame(() => tpMeasure(true)); };
  // The pace, stepped: 5 words a minute (60 to 300), or 1 line a minute when steady (6 to 60).
  const PACE = { words: [60, 300, 5], steady: [6, 60, 1] };
  function setPace(value) {
    const [least, most] = PACE[tp.pacing];
    const n = Math.round(Math.max(least, Math.min(most, Number(value) || 0)));
    if (tp.pacing === "steady") tp.lpm = n; else tp.wpm = n;
    drawPace();
  }
  const tpPace = (by) => setPace((tp.pacing === "steady" ? tp.lpm : tp.wpm) + Math.sign(by) * PACE[tp.pacing][2]);
  function editPace() {
    const [least, most, step] = PACE[tp.pacing];
    const field = h("input", { type: "number", min: least, max: most, step, value: tp.pacing === "steady" ? tp.lpm : tp.wpm, className: "tp-pace-edit" });
    field.setAttribute("aria-label", tp.pacing === "steady" ? "Lines a minute" : "Words a minute");
    paceValue.replaceWith(field);
    field.focus();
    field.select();
    let finished = false; // (replacing the field blurs it: done once)
    const done = (keep) => { if (finished) return; finished = true; if (keep) setPace(field.value); field.replaceWith(paceValue); view.focus(); };
    field.addEventListener("keydown", (event) => { event.stopPropagation(); if (event.key === "Enter") { event.preventDefault(); done(true); } else if (event.key === "Escape") { event.preventDefault(); done(false); } });
    field.addEventListener("blur", () => done(false));
  }
  async function keepPace(how) {
    const key = tp.pacing === "steady" ? "lpm" : "wpm", now = tp[key];
    if (how === "mine") { await setPref({ [`presenter.teleprompter.${key}`]: now }); tp[key === "wpm" ? "baseWpm" : "baseLpm"] = now; }
    else if (how === "here") { await core.post("/api/settings", { deck: talk, meta_merge: { [`teleprompter_${key}`]: String(now) } }).catch(() => {}); tp.ownPace = true; tp[key === "wpm" ? "baseWpm" : "baseLpm"] = now; }
    else {
      await core.post("/api/settings", { deck: talk, meta_merge: { teleprompter_wpm: null, teleprompter_lpm: null } }).catch(() => {});
      tp.ownPace = false;
      tp.baseWpm = Number(core.pref("presenter.teleprompter.wpm", 140)) || 140;
      tp.baseLpm = Number(core.pref("presenter.teleprompter.lpm", 20)) || 20;
      if (how === "default") { tp.wpm = tp.baseWpm; tp.lpm = tp.baseLpm; }
    }
    drawPace();
  }
  async function setPref(changes) {
    try { await viewer.setPrefs(changes); } catch (error) { /* stays as it was */ }
  }
  // Dragging the band: its head moves it, its corner resizes it; on letting go it snaps to the top
  // centre, the top corners and the sides when it is near them, and is remembered.
  function bandDrag(handle, resize) {
    handle.addEventListener("pointerdown", (event) => {
      // From anywhere on the band (2026-12-01), but never from a control or (for a move) the corner.
      if (!tp.on || event.button !== 0 || event.target.closest("button, input, select, a, .tp-pace-edit") || (!resize && event.target.closest(".pv-band-corner"))) return;
      event.preventDefault();
      handle.setPointerCapture(event.pointerId);
      const start = band.getBoundingClientRect(), x0 = event.clientX, y0 = event.clientY;
      let moved = false;
      const move = (now) => {
        if (!moved && Math.hypot(now.clientX - x0, now.clientY - y0) < 4) return;
        if (!moved) { moved = true; view.classList.add("pv-custom"); Object.assign(band.style, { left: start.left + "px", top: start.top + "px", width: start.width + "px", height: start.height + "px" }); }
        if (resize) Object.assign(band.style, { width: Math.max(220, start.width + now.clientX - x0) + "px", height: Math.max(120, start.height + now.clientY - y0) + "px" });
        else Object.assign(band.style, { left: Math.max(0, Math.min(innerWidth - 80, start.left + now.clientX - x0)) + "px", top: Math.max(0, Math.min(innerHeight - 60, start.top + now.clientY - y0)) + "px" });
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", up);
        view.focus();
        if (!moved) return;
        const r = band.getBoundingClientRect(), near = 48;
        let left = r.left, top = r.top;
        const centre = (innerWidth - r.width) / 2;
        if (Math.abs(left - centre) < near) left = centre; else if (left < near) left = 0; else if (innerWidth - r.right < near) left = innerWidth - r.width;
        if (top < near) top = 0;
        const box = [left / innerWidth, top / innerHeight, r.width / innerWidth, r.height / innerHeight].map((n) => Math.max(0, Math.min(1, Math.round(n * 1000) / 1000)));
        setPref({ "presenter.teleprompter.place": "custom", "presenter.notes.box": box.join(",") }).then(() => { applyLayout(); tpMeasure(false); });
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up);
    });
  }
  bandDrag(band, false);
  bandDrag(corner, true);
  band.addEventListener("dblclick", (event) => { if (tp.on && !event.target.closest("button, input, .tp-bar")) setPref({ "presenter.teleprompter.place": "top" }).then(applyLayout); });
  window.addEventListener("resize", () => tpMeasure(false));
  const teleTool = barTool("teleprompter", "teleprompter", "Teleprompter" + keyed("teleprompter"), tpToggle, "Teleprompter");
  bar.insertBefore(teleTool, windowButton);
  bar.insertBefore(pace, windowButton);

  // ---------------------------------------------------------------- the filmstrip
  // Below the slide on show: a few slides before and after it, the one on show in the middle,
  // larger and outlined in the accent; those before dimmed more than those after. It glides as the
  // slides change (not with reduced motion), and a click goes to a slide. Each chapter's slides sit
  // on a faint band with its title above (the innermost, with the chapters around it as a quiet
  // prefix), the bands alternate, and the chapter on show is the one lit. Hidden slides are there,
  // struck through, and are not gone to. The bar says the chapter and where in it ("Results · 3/7").
  // The pictures are the library page's (the server draws each once and keeps it); a slide whose
  // picture is not there yet shows its title. It takes the place of the "next slide" preview, which
  // is its right neighbour; the notes get that room. How many slides each side: presenter.strip.around (0: by the width).
  const strip = h("div", { className: "pv-strip" });
  const track = h("div", { className: "pv-track" });
  strip.append(track);
  const chapterInfo = h("span", { className: "pv-chapter deck-soft", title: "The section on show, and the slide's place in it" });
  clock.before(chapterInfo);
  let film = [];
  // The slides with marks from this run (their places in the presentation, as annotate.js tells of them): a pen badge on each in the filmstrip.
  const marked = new Set();
  function hasMarks(data) {
    if (data.op !== "marks") return;
    if (data.marks.length) marked.add(data.file); else marked.delete(data.file);
    for (const f of film) if (String(f.i) === data.file) f.el.querySelector(".pv-film-marks").hidden = !data.marks.length;
  }
  const stripOn = () => core.pref("presenter.strip", true) !== false;
  async function buildStrip() {
    let all = null, shown = null;
    try { const got = await viewer.strip(); all = { slides: got.all }; shown = { slides: got.shown }; } catch (error) { strip.hidden = true; return; }
    track.replaceChildren();
    if (!runBar.isConnected) strip.prepend(runBar); // (over the strip, not in its sliding track)
    film = [];
    let group = null, key = null, groups = 0, base = 0;
    all.slides.forEach((slide, i) => {
      const chapter = slide.chapter || "";
      if (!group || chapter !== key) {
        key = chapter;
        const parts = chapter ? chapter.split(" › ") : [];
        const items = [];
        const hideIt = h("button", { type: "button", className: "pv-chap-act", title: "Hide this section for this run, or show it again (the presentation file is not changed)" }, "hide");
        const stopIt = h("button", { type: "button", className: "pv-chap-act", title: "Stop after this section: the sections after it are not shown in this run" }, "stop after");
        hideIt.addEventListener("click", (event) => { event.stopPropagation(); toggleSection(items); view.focus(); });
        stopIt.addEventListener("click", (event) => { event.stopPropagation(); stopAfter(items); view.focus(); });
        group = h("div", { className: "pv-chap" + (chapter ? "" : " none") + (groups % 2 ? " odd" : "") },
          h("div", { className: "pv-chap-title", title: chapter },
            h("span", { className: "pv-chap-name" }, parts.length > 1 ? h("small", {}, parts.slice(0, -1).join(" › ") + " › ") : null, parts[parts.length - 1] || "\u00a0"),
            chapter ? h("span", { className: "pv-chap-acts" }, hideIt, stopIt) : null),
          h("div", { className: "pv-chap-row" }));
        group.dataset.chapter = chapter;
        group.items = items;
        group.hideIt = hideIt;
        group.stopIt = stopIt;
        groups += 1;
        track.append(group);
      }
      group.items.push(i);
      const baseN = slide.hidden ? 0 : (base += 1); // its number as the presentation shows it (its picture's)
      const eye = h("span", { className: "pv-film-eye", role: "button", title: "Hide for this run, or show (H for the slide on show)" });
      const badge = h("span", { className: "pv-film-marks", title: "Has marks from this run", hidden: !marked.has(String(i)) });
      badge.innerHTML = window.SlideMarkBar.icon("pen");
      const item = h("button", { type: "button", className: "pv-film" }, h("span", { className: "pv-film-title" }, slide.title), h("b", { className: "pv-film-n" }), eye, badge);
      const drawn = baseN && shown.slides[baseN - 1];
      if (drawn && viewer.thumb(baseN, drawn.thumb)) item.dataset.src = viewer.thumb(baseN, drawn.thumb);
      eye.addEventListener("click", (event) => { event.stopPropagation(); toggleSlide(i); view.focus(); });
      // A click goes there; on a slide this run does not show, it is shown to the audience now, as a
      // backup slide pulled up on demand, and stays hidden (→ and ← go on to the slides shown around it).
      item.addEventListener("click", () => { const f = film[i]; if (f.n) cockpit("goto", f.n); else setRun({ ...run, visit: i }); view.focus(); });
      item.tabIndex = -1; // the keys stay the talk's
      group.lastChild.append(item);
      film.push({ el: item, i, n: 0, baseHidden: !!slide.hidden, chapter, group, file: slide.file || "", id: slide.id || "", title: slide.title });
    });
    drawRun();
    drawContents(all.slides);
    placeStrip(true);
  }
  // The filmstrip as the run has it: each slide's number among those shown, or "hidden"; the sections' buttons; the bar with Reset.
  const runBar = h("div", { className: "pv-run", hidden: true });
  function drawRun() {
    let n = 0;
    for (const f of film) {
      const on = shownAt(f.i);
      f.n = on ? (n += 1) : 0;
      f.el.dataset.n = f.n;
      const changed = on === f.baseHidden || (run.stop >= 0 && f.i > run.stop && !f.baseHidden);
      f.el.classList.toggle("hidden", !on);
      f.el.classList.toggle("run-changed", changed);
      f.el.title = on ? `${f.n}. ${f.title}` + (f.baseHidden ? " (hidden in the presentation, shown in this run)" : "")
        : `Not shown in this run: ${f.title}` + (f.baseHidden ? " (hidden in the presentation)" : "") + ". A click shows it to the audience now, and it stays hidden; the eye shows it for the whole run.";
      f.el.querySelector(".pv-film-n").textContent = on ? String(f.n) : "hidden";
      const eye = f.el.querySelector(".pv-film-eye");
      eye.textContent = on ? "hide" : "show";
      eye.title = on ? "Hide this slide for this run (H for the slide on show)" : "Show this slide in this run";
    }
    for (const group of track.querySelectorAll(".pv-chap")) {
      if (!group.items || !group.hideIt) continue;
      const any = group.items.some((i) => shownAt(i));
      group.hideIt.textContent = any ? "hide" : "show";
      group.stopIt.classList.toggle("on", run.stop === Math.max(...group.items));
      group.classList.toggle("run-off", !any);
    }
    const hidden = film.filter((f) => !shownAt(f.i)).length, base = film.filter((f) => f.baseHidden).length;
    const stopped = run.stop >= 0 ? film.find((f) => f.i === run.stop) : null;
    runBar.hidden = runEmpty();
    runBar.replaceChildren(h("span", {}, `This run: ${film.length - hidden} of ${film.length} slides shown` + (stopped && stopped.chapter ? `, stopping after ${stopped.chapter.split(" › ")[0]}` : "")
      + (base ? ` (the presentation hides ${base})` : "") + ". The file is not changed."), button("Reset", "Back to the presentation's own hidden slides", () => { resetRun(); view.focus(); }, "pv-run-reset"));
  }
  function picture(item) {
    if (!item.dataset.src || item.querySelector("img")) return; // (none: the title shows)
    const drawer = viewer.live && core.pictures; // (the tool draws a missing picture when asked; an exported file's are in it)
    if (drawer && core.pictures.known() === false) return; // (none can be drawn here: the title shows)
    const image = h("img", { alt: "", decoding: "async" });
    image.addEventListener("load", () => item.classList.add("drawn"));
    item.prepend(image);
    // Asked again a little later each time until it is there, bounded (core.js, pictures.load).
    if (drawer) core.pictures.load(image, item.dataset.src, () => image.remove());
    else image.src = item.dataset.src;
  }
  function placeStrip(instant) {
    markContents();
    if (!film.length || !stripOn()) return;
    const around = Number(core.pref("presenter.strip.around", 0)) || (innerWidth >= 1600 ? 3 : 2);
    const width = Math.max(80, Math.min(170, innerHeight * 0.15 * core.slideRatio(), (strip.clientWidth - 24) / (2 * around + 1.7) - 10)); // (small enough to leave the slide its room)
    strip.style.setProperty("--film-w", Math.round(width) + "px");
    view.style.setProperty("--pv-strip-h", strip.offsetHeight + "px");
    const k = film.findIndex((f) => (typeof state.full === "number" ? f.i === state.full : f.n === state.n));
    film.forEach((f, i) => {
      f.el.classList.toggle("current", i === k);
      f.el.classList.toggle("past", k >= 0 && i < k);
      f.el.classList.toggle("future", k >= 0 && i > k);
      if (Math.abs(i - k) <= around + 3) picture(f.el);
    });
    const here = film[k];
    track.querySelectorAll(".pv-chap").forEach((g) => g.classList.toggle("here", !!here && g === here.group));
    if (here) {
      const middle = here.el.offsetLeft + here.el.offsetWidth / 2;
      track.classList.toggle("instant", !!instant);
      const shift = Math.round(strip.clientWidth / 2 - middle);
      track.style.transform = `translateX(${shift}px)`;
      // A chapter's title stays in sight while its band runs off the strip's left edge.
      for (const g of track.querySelectorAll(".pv-chap")) {
        const title = g.firstChild, left = g.offsetLeft + shift, room = g.offsetWidth - title.offsetWidth - 16;
        title.style.marginLeft = Math.max(0, Math.min(room, 40 - left)) + "px";
      }
      const same = film.filter((f) => f.chapter === here.chapter && f.n);
      const title = here.chapter ? here.chapter.split(" › ").pop() : "";
      chapterInfo.textContent = title ? `${title} · ${same.indexOf(here) + 1}/${same.length}` : "";
    } else chapterInfo.textContent = "";
  }

  // ---------------------------------------------------------------- the shell: the bar along the top, the contents, Study mode
  // The same bar along the top as Read's (shell.js): the talk's name, the Checklist and the cog. Read (S, or the
  // control bar's switch) opens Read here, over the cockpit, at the slide on show; the cockpit goes on underneath
  // (the clock, the audience's window, a clicker heard there), and the audience sees nothing of what is read. Presenter
  // (or S there) comes back to the slide the audience sees, and says how to go to the one being read.
  const shell = window.SlideShell;
  const contentsButton = shell.button("contents", "Contents: the sections and slides; a click takes the audience there too", () => showContents(!room.contents));
  const top = shell.bar({
    title: talk, contents: contentsButton,
    back: !embedded && viewer.library ? viewer.library() : null,
    right: [button("Checklist", "The checklist before you start: screens, the audience's window, sound, pictures, the clicker…", () => preflight(), "pv-checklist"), core.prefsButton()],
  });
  const contentsBox = h("div", { className: "pv-contents-box" });
  let contents = null;
  function drawContents(slides) {
    let n = 0;
    const items = slides.map((slide, k) => { const place = slide.hidden ? 0 : (n += 1); return { key: place || "h" + k, n: place, title: slide.title, chapter: slide.chapter || "", hidden: !!slide.hidden }; });
    contents = shell.outline({ items, label: "Contents", tip: "the audience goes there too", go: (place) => { cockpit("goto", place); view.focus(); } });
    contentsBox.replaceChildren(contents.el);
    markContents();
  }
  const seen = new Set();
  function markContents() {
    if (!contents || !state.n) return;
    seen.add(state.n);
    contents.mark(state.n, "seen", true);
    contents.here(state.n);
    contents.count(`${seen.size} shown`);
  }
  function showContents(on) {
    room.contents = !!on;
    keepRoom();
    view.classList.toggle("pv-contents", !!on);
    shell.press(contentsButton, !!on);
    if (on) markContents();
  }

  let studyFrame = null;
  const tellStudy = (message) => { if (studyFrame) send(studyFrame.contentWindow, { namespace: "viewer-shell", ...message }); };
  const titleAt = (n) => ((film.find((f) => f.n === n) || {}).title || "");
  const liveNow = () => tellStudy({ act: "live", n: state.attached ? state.n : 0, title: titleAt(state.n) });
  function toStudy() {
    if (state.ended) return;
    const at = state.last ? state.last.indexh : from;
    if (!studyFrame) {
      studyFrame = h("iframe", { className: "pv-study", src: viewer.address("read&inside", at), title: "Read" });
      document.body.append(studyFrame);
    } else tellStudy({ act: "go", file: state.file });
    document.documentElement.classList.add("pv-studying");
    liveNow();
    studyFrame.focus();
  }
  function leaveStudy() {
    document.documentElement.classList.remove("pv-studying");
    if (studyFrame && studyFrame.contains(document.activeElement)) studyFrame.blur();
  }
  window.addEventListener("message", (event) => {
    if (!studyFrame || !window.SlideSanitize.fromOurs(event, [studyFrame.contentWindow])) return;
    const data = parsed(event);
    if (!data ||data.namespace !== "viewer-shell") return;
    if (data.act === "ready") { tellStudy({ act: "go", file: state.file }); liveNow(); if (document.documentElement.classList.contains("pv-studying")) studyFrame.contentWindow.focus(); }
    else if (data.act === "single") end(undefined, false, false, Math.max(0, ((film.find((f) => (f.file === data.file || (f.id && f.id === data.file)) && f.n) || {}).n || Number(data.i) + 1 || 1) - 1));
    else if (data.act === "present") {
      leaveStudy();
      view.focus();
      const read = (film.find((f) => (f.file === data.file || (f.id && f.id === data.file)) && f.n) || {}).n || (Number(data.i) + 1) || 0;
      if (!read || read === state.n) return;
      // No one watching yet: the cockpit goes to the slide that was read. Someone watching: it stays where they are, and says how to go there.
      if (!state.attached) cockpit("goto", read);
      else { note(`Back at slide ${state.n}, which the audience sees. You were reading slide ${read}: ${read} Enter goes there.`, 7000); typed = String(read); }
    }
  });
  // Opened from Study mode (?slide=), the cockpit starts at the slide that was being read.
  let wantedFile = params.get("slide") || "";
  function afterAt() {
    if (wantedFile) {
      // (the slide's file, its id, or <topic>/<id>: format SPEC §1, a slide's folder is its id)
      const n = (film.find((f) => (f.file === wantedFile || f.file === wantedFile + "/slide.html" || (f.id && f.id === wantedFile)) && f.n) || {}).n;
      if (n || film.length) wantedFile = "";
      if (n && n !== state.n) cockpit("goto", n);
    }
    const here = film.find((f) => f.n === state.n);
    const chapter = here && here.chapter ? here.chapter.split(" › ").pop() + " · " : "";
    top.setWhere(`${chapter}${state.n} / ${state.total}`);
    liveNow();
  }

  const view = h("div", { className: "present-view", tabIndex: 0 },
    h("div", { className: "pv-stage" }, now, black, jump, ask, videoBar, say), pen,
    side,
    strip,
    bar);
  view.setAttribute("aria-label", "Presenter view");
  // ---------------------------------------------------------------- Pre-flight (viewer/preflight.js)
  // The checklist before a talk, over this view; what it needs of this page, through one object.
  let deckRead = null;
  function preflight() {
    if (!window.SlidePreflight) return;
    window.SlidePreflight.open({
      h, button, core, talk, state, pipe, live: !!viewer.live, exported: !viewer.live,
      openWindow: () => toggleWindow(true), resetClock, elapsed,
      tp: () => ({ on: tp.on, wpm: tp.wpm, lpm: tp.lpm, pacing: tp.pacing }),
      hidden: () => film.filter((f) => !f.n).map((f) => ({ title: f.title })),
      go: (n) => cockpit("goto", n),
      setPrefs: (changes) => viewer.setPrefs(changes),
      // The talk's slides as they are now: from the tool, or from the exported file itself.
      deck: () => (deckRead = deckRead || (viewer.live ? fetch(`/api/deck/${encodeURIComponent(talk)}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null)
        : Promise.resolve(window.SLIDE_DECK || null))),
      saveTalkItems: async (text) => {
        await core.post("/api/settings", { deck: talk, meta_merge: { preflight: text || null } });
        deckRead = null;
      },
      // Make a backup: the Export dialog, as in the editor (filled with the last settings, but the HTML file or a PDF
      // even when PowerPoint or Beamer was chosen last: something to present from); what was made, or null.
      exportDialog: async () => core.exportDialog({ name: talk, id: talk, title: await viewer.title().catch(() => talk) }, null, { backup: true }),
      // Ready: from the first slide, the clock at 0:00, the audience's window open.
      startNow: () => { if (!state.attached) toggleWindow(true); cockpit("goto", 1); resetClock(); view.focus(); },
    });
  }
  // (The Checklist is not offered when this view opens, 2026-12-01: its button is at the top right of the bar.)
  const stripLayout = () => { view.classList.toggle("pv-filmstrip", stripOn()); strip.hidden = !stripOn(); requestAnimationFrame(() => placeStrip(true)); };
  stripLayout();
  buildStrip();
  core.onPrefs(stripLayout);
  window.addEventListener("resize", () => placeStrip(true));
  applyLayout();
  core.onPrefs(applyLayout);
  arrange();
  refresh();
  window.addEventListener("resize", arrange);
  document.addEventListener("keydown", keys);
  // Shift, pressed or let go while the pen draws: the slide is a frame, and the keyboard is this page's.
  for (const type of ["keydown", "keyup"]) window.addEventListener(type, (event) => { if (event.key === "Shift" && !event.repeat && state.marking.tool === "pen") cockpit("mark", "shift", type === "keydown"); }, true);
  view.append(contentsBox);
  showContents(!!room.contents);
  document.body.append(top.el, view);
  state.clock = setInterval(tick, 500);
  tick();
  view.focus();

  // Is a window showing the talk already? If none answers, this page offers to open one.
  pipe.say("who");
  windowState();
  setTimeout(() => {
    if (state.attached || state.ended) return;
    // Presenting without an audience's window (rehearsing, one screen) was chosen on this computer: nothing is offered.
    if (core.pref("presenter.audience_window", true) === false) return;
    const without = button("Present without an audience window", "For rehearsing, or one screen: no window is opened, now or next time on this computer (the Audience button opens one any time)",
      () => { say.hidden = true; viewer.setPrefs({ "presenter.audience_window": false }); view.focus(); });
    told(embedded ? "Waiting for the window that shows the presentation…" : "No window is showing this presentation to the audience yet.",
      [button("Open the audience's window", "The presentation in a window of its own: move it to the projector and press F in it for full screen", () => toggleWindow(true), "pv-main"), without]);
  }, embedded ? 2500 : 500);
  viewer.title().then((title) => { top.setTitle(title); name = title; document.title = "Presenter View: " + title; windowState(); }, () => { /* the name stands */ });

  // For tests/workspace-check.py.
  window.SlidePresenter = {
    state: () => ({ attached: state.attached, ended: state.ended, file: state.file, n: state.n, total: state.total, blank: state.blank, marking: { ...state.marking }, clock: elapsed(), stopped: !!state.stopped,
      videos: state.videos.map((v) => ({ ...v })), vi: state.vi }),
    end, room: () => ({ ...room }),
  };
} };
