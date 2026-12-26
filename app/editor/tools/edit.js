// tools/edit.js: the Edit menu's commands: undo and redo (and the slide's older saved version), cut, copy and paste
// (in place, without formatting), the format painter's Copy and Paste format (editor/painter.js), selecting, and find
// and replace.
(() => {
  const core = window.SlideCore;
  const { T, chosen, onSlide, ok, notLone } = window.SlideMenubar;
  // (While a layout is edited its draft has steps of its own: layout-edit.js.)
  const layout = () => { const panel = window.SlideLayoutPanel; return panel && panel.editing() ? panel : null; };
  window.SlideTools.register([
    // Edit
    T("undo", "Undo", { key: "editor.undo", icon: "undo", ppt: "Undo", gs: "Undo", state: (c) => ok(layout() || c.ws.canUndo()), run: (c) => (layout() ? layout().step(true) : c.ws.undo()) }),
    T("redo", "Redo", { key: "editor.redo", icon: "redo", ppt: "Redo", gs: "Redo", state: (c) => ok(layout() || c.host.state().canRedo), run: (c) => (layout() ? layout().step(false) : c.host.travel(1)) }),
    // At this session's first step, the slide's older saved versions (older.js); greyed before that.
    T("undo-older", "Undo older version", { icon: "history", state: (c) => ok(window.SlideOlder && c.host.atFirst && c.host.atFirst() && c.host.slideFile()), run: (c) => window.SlideOlder.goBack(c.host) }),
    T("cut", "Cut", { keysSaid: core.keys.say("Mod+X"), ppt: "Cut", gs: "Cut", state: (c) => ok(chosen(c)), run: (c) => c.host.clipOut(true) }),
    T("copy", "Copy", { keysSaid: core.keys.say("Mod+C"), icon: "duplicate", ppt: "Copy", gs: "Copy", state: (c) => ok(chosen(c)), run: (c) => c.host.clipOut(false) }),
    T("paste", "Paste", { keysSaid: core.keys.say("Mod+V"), ppt: "Paste", gs: "Paste", run: (c) => c.host.pasteFromMenu() }),
    T("paste-in-place", "Paste in place", { key: "editor.paste-in-place", state: (c) => ok(c.host.clipped() && onSlide(c)), run: (c) => c.host.pasteInPlace() }),
    T("paste-plain", "Paste without formatting", { key: "editor.paste-plain", ppt: "Keep Text Only", gs: "Paste without formatting", state: () => ok(window.SlideSmartPaste), run: () => window.SlideSmartPaste.pastePlain() }),
    // The format painter (editor/painter.js): the brush armed for one click (a double click on the row's keeps it).
    T("painter", "Copy format", { key: "editor.copy-format", icon: "brush", ppt: "Format Painter", gs: "Paint format",
      tip: "Format painter: copy the format of what is selected, then click something to give it the same (double-click to paint several; Esc stops)", state: (c) => ok(chosen(c) && window.SlidePainter), run: () => window.SlidePainter.toggle(false) }),
    T("paste-format", "Paste format", { key: "editor.paste-format", state: (c) => ok(chosen(c) && window.SlidePainter && window.SlidePainter.copied()), run: () => window.SlidePainter.paste() }),
    T("select-all", "Select all", { key: "editor.select-all", ppt: "Select All", gs: "Select all", state: (c) => ok(onSlide(c)), run: (c) => c.host.selectAll() }),
    T("select-matching", "Select matching", { icon: "aLeft", type: "choice", gs: "Select all matching", state: (c) => ok(chosen(c) && onSlide(c) && window.SlideMatching), options: () => window.SlideMatching.entries() }),
    T("find", "Find", { key: "editor.find", icon: "find", ppt: "Find", gs: "Find", state: notLone, run: () => window.SlideFind.open(false) }),
    T("replace-text", "Find and replace", { key: "editor.replace", ppt: "Replace", gs: "Find and replace", state: notLone, run: () => window.SlideFind.open(true) }),
    { id: "edit-text", name: "Edit text", key: "editor.edit-text", icon: "font", ppt: "Edit Text", state: (c) => (window.SlideToolbar.isText(c) && c.host.typableNow(c.host.selected) ? {} : null),
      run: (c) => { if (c.host.startText(c.host.liveOf(c.host.selected))) c.host.chooseAll(); } },
    { id: "show-code", name: "Show code", icon: "code", tip: "Show code: the Code view, at this thing's lines", gs: "HTML view", state: (c) => (c.el && !c.host.also.length ? {} : null), run: (c) => c.host.showCode(c.el) },
  ]);
})();
