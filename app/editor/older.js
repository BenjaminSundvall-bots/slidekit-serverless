// Undo across reloads, per slide (0.2, Better than PowerPoint idea 3). A slide's recent steps
// already survive a reload for 7 days (editor.js, .cache/undo/). At the first of them Ctrl+Z stops
// (people press it until nothing happens, Benjamin 2026-12-02): a note says "That's everything from
// this session. Older saved versions: Go back further…". Only that button (or the menus' Edit → Undo
// older version, SlideOlder.goBack(host)) steps into the slide's own versions in git (app/backend/deck.py
// slide_history, one per visit), putting the next older one before the first step as a step of its
// own; from then on Ctrl+Z goes on one version at a time. Only this slide changes; the other slides
// and the presentation file are left alone. Ctrl+Y comes forward again, and the older text is saved
// by itself as any change is (a new version on top, so nothing in git is lost). A toast says which
// version it is; at the oldest one it says so.
(() => {
  "use strict";
  const core = window.SlideCore;
  const known = new Map(); // slide file -> { versions, next, asked, texts: Map(id -> text) }
  let busy = false;

  const same = (a, b) => String(a || "").replace(/\s+$/, "") === String(b || "").replace(/\s+$/, "");
  const when = (iso) => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    const today = new Date();
    const day = d.toDateString() === today.toDateString() ? "today" : d.toLocaleDateString(undefined, { day: "numeric", month: "short", ...(d.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
    return `${day}, ${d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}`;
  };

  // The slide's versions, asked once per slide and page (newest first).
  async function load(file) {
    let state = known.get(file);
    if (state && state.versions) return state;
    if (!state) { state = { versions: null, next: -1, asked: null, texts: new Map() }; known.set(file, state); }
    if (!state.asked) {
      state.asked = core.get("/api/history?file=" + encodeURIComponent(file))
        .then((answer) => { state.versions = answer.git ? answer.versions : []; state.uncommitted = Boolean(answer.uncommitted); })
        .catch(() => { state.versions = []; });
    }
    await state.asked;
    return state;
  }
  async function textOf(file, state, version) {
    if (!state.texts.has(version.id)) state.texts.set(version.id, (await core.get(`/api/version?file=${encodeURIComponent(file)}&id=${encodeURIComponent(version.id)}`)).text);
    return state.texts.get(version.id);
  }

  // Where to look from: past the newest version that is the first step's text (what this visit, or
  // the steps kept since a reload, started from). Versions newer than it were made from these steps.
  async function start(file, state, first) {
    for (let k = 0; k < state.versions.length; k += 1) {
      if (same(await textOf(file, state, state.versions[k]), first)) return k + 1;
    }
    return 0;
  }

  // (Before the first reach, the newest version is most likely the file as it is now.)
  const left = (state) => (state.next >= 0 ? state.next : (state.uncommitted ? 0 : 1)) < state.versions.length;

  // Whether Ctrl+Z may still reach something older (the Undo button's state): only once one has
  // chosen to go back further on this slide; at the edge of this session's steps Undo stops.
  function more(host) {
    const file = host.slideFile();
    const state = file && known.get(file);
    return Boolean(state && state.inside && state.versions && left(state));
  }

  // Ctrl+Z at the first step (editor.js travel). Inside the older versions it goes one further; at the
  // edge of this session's steps it does nothing but say so, with "Go back further…", which never takes
  // the focus (so typing and pressing Ctrl+Z again go on as before, and no press crosses the edge).
  async function reach(host) {
    const file = host.slideFile();
    if (!file || busy || !host.atFirst()) return;
    const state = known.get(file);
    if (state && state.inside && same(state.first, host.steps()[0])) return older(host);
    if (state) state.inside = false;
    edge(host, file);
  }
  let note = null;
  async function edge(host, file) {
    const state = await load(file).catch(() => null);
    if (host.slideFile() !== file) return;
    const further = Boolean(state && state.versions && state.versions.length && left(state));
    if (note) note.remove();
    const go = further ? host.button("Go back further…", "Step into this slide's older saved versions, one at a time (Ctrl+Z then goes on through them; Ctrl+Y comes forward)", () => { close(); goBack(host); }) : null;
    if (go) go.tabIndex = -1;
    note = host.el("div", { className: "edit-ui edit-large older-note", role: "status" },
      host.el("span", {}, further ? "That's everything from this session. Older saved versions:" : "That's everything from this session; this slide has no older saved versions."), go);
    document.body.append(note);
    const shown = note, steps = host.steps().length;
    const close = () => { if (shown.isConnected) shown.remove(); if (note === shown) note = null; };
    setTimeout(close, 9000);
    // (It goes as soon as anything is done on the slide.)
    const watch = setInterval(() => { if (!shown.isConnected || host.steps().length !== steps || !host.atFirst()) { clearInterval(watch); close(); } }, 400);
  }

  // "Go back further…", or the menus' Edit → Undo older version: into the older versions, one step.
  async function goBack(host) {
    const file = host.slideFile();
    if (!file || busy) return;
    if (!host.atFirst()) { host.toast("Undo this session's changes first (Ctrl+Z); then this goes back to the slide's older saved versions."); return; }
    const state = await load(file);
    state.inside = true;
    return older(host);
  }

  async function older(host) {
    const file = host.slideFile();
    if (!file || busy || !host.atFirst()) return;
    busy = true;
    try {
      const state = await load(file);
      if (!state.versions.length) { host.toast("This is the first step: this slide has no older versions (the library is not kept in git, or the slide is new)."); return; }
      const steps = host.steps();
      // (Looked for again when the first step is not the one left last time: "Forget them", a reload.)
      if (state.next < 0 || !same(state.first, steps[0])) { state.next = await start(file, state, steps[0]); state.first = steps[0]; }
      while (state.next < state.versions.length) {
        const version = state.versions[state.next];
        state.next += 1;
        const text = await textOf(file, state, version);
        if (steps.some((step) => same(step, text))) continue; // (the same as a step already here: nothing to go back to)
        if (host.slideFile() !== file || !host.atFirst()) return; // (the slide changed meanwhile)
        host.olderStep(text);
        state.first = text;
        host.toast(`Back to this slide's version of ${when(version.date)}, from its history. Only this slide changed; Ctrl+Y comes forward again.`);
        return;
      }
      host.toast("This is as far back as this slide goes: its oldest version.");
    } catch (error) {
      host.toast("Could not reach the slide's older versions: " + error.message, true);
    } finally {
      busy = false;
      if (window.SlideToolbar) window.SlideToolbar.update();
    }
  }

  window.SlideOlder = { reach, more, goBack };
})();
