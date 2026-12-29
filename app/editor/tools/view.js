// tools/view.js: the View menu's commands: presenting and reading, the Slide notes and speaker notes, the side panel,
// the layout's view and outlines, the code, comments, editing the theme and the layout, smart guides and snapping
// (each a preference, written to the preferences file), and zoom.
(() => {
  const core = window.SlideCore;
  const { T, soon, ok, notLone } = window.SlideMenubar;
  const toggleSetting = (key) => async () => { await core.post("/api/preferences", { set: { [key]: core.pref(key, true) === false } }); await core.prefsChanged(); };
  window.SlideTools.register([
    // View
    T("present", "Present with presenter view", { key: "editor.present", icon: "play", ppt: "From Beginning", gs: "Presenter view", state: notLone, run: (c) => c.ws.present(true) }),
    T("present-here", "Present with presenter view, from this slide", { key: "editor.present-here", ppt: "From Current Slide", gs: "Present from current slide", state: notLone, run: (c) => c.ws.presentHere() }),
    T("present-single", "Present on this screen only", { key: "editor.present-single", gs: "Present", state: notLone, run: (c) => c.ws.single() }),
    T("read", "Read", { key: "editor.read", icon: "handout", ppt: "Reading View", state: notLone, run: (c) => c.ws.read() }),
    soon("rehearse", "Rehearse timings", "Run through the talk with a clock on each slide, and see where the time went.", { ppt: "Rehearse Timings" }),
    soon("whiteboard", "Whiteboard while presenting", "A blank page pulled in for a moment while presenting, the talk carrying on where it was."),
    T("slide-notes", "Slide notes", { key: "editor.focus", icon: "handout", type: "toggle", ppt: "Notes Page", tip: "Slide notes: what readers get with each slide, written as one document for the whole presentation (like PowerPoint's Notes Page); the speaker notes are only for you",
      state: (c) => ({ on: c.host.focus() === "handout" }), run: (c) => c.host.setFocus(c.host.focus() === "handout" ? "slide" : "handout") }),
    T("speaker-notes", "Speaker notes", { icon: "notes", type: "toggle", ppt: "Notes", gs: "Show speaker notes", state: () => ({ on: !document.documentElement.classList.contains("notes-folded") }), run: (c) => c.ws.toggleNotes() }),
    T("side-panel", "Side panel", { type: "toggle", state: (c) => ({ on: c.ws.panelShown() }), run: (c) => c.ws.panel(c.ws.panelShown() ? null : "themes") }),
    T("layout-view", "Layout view", { icon: "layout", type: "toggle", state: (c) => ({ on: !!(c.ws.layoutViewOn && c.ws.layoutViewOn()), enabled: !!c.ws.layoutView }), run: (c) => c.ws.layoutView() }),
    // Outlines (overlay.js): one overlay, the same on and off as the bar's button and the Layout panel's switch. (The id is the one saved toolbars have.)
    T("layout-overlay", "Outlines", { key: "editor.layout-overlay", icon: "layout", type: "toggle", ppt: "Gridlines", tip: "Outlines: what the layout places and what is placed by hand, the layout's areas, margins, and the padding of the thing pointed at",
      state: () => ({ on: !!(window.SlideOverlay && window.SlideOverlay.on()) }), run: () => window.SlideOverlay && window.SlideOverlay.toggle() }),
    T("outline-details", "Outline details", { icon: "layout", type: "toggle", tip: "Outline details: with Outlines on, also every element's box with its name and the lines of the text",
      state: () => ({ on: !!(window.SlideOverlay && window.SlideOverlay.details()) }), run: () => window.SlideOverlay && window.SlideOverlay.setDetails(!window.SlideOverlay.details()) }),
    T("code-view", "Code", { key: "editor.code", icon: "code", type: "toggle", tip: "Code: the slide's HTML beside or under the slide, both edited at once", gs: "HTML view", state: (c) => ({ on: !!c.host.coding }), run: (c) => c.host.toggleCode() }),
    T("comments-view", "Comments", { icon: "chat", type: "toggle", ppt: "Comments", gs: "Comments", state: () => ({ enabled: !!window.SlideComments, on: document.documentElement.classList.contains("commenting") }), run: () => window.SlideComments.toggle() }),
    soon("slide-sorter", "Slide sorter", "Every slide of the presentation as a grid, reordered by dragging, as the Presenter view's overview.", { ppt: "Slide Sorter", gs: "Grid view" }),
    soon("ruler", "Ruler and gridlines", "A ruler along the slide's edges and a grid to snap to; smart guides line things up today.", { ppt: "Ruler", gs: "Show ruler" }),
    // As PowerPoint's View → Slide Master: a mode of this editor, this slide the live preview (looks-mode.js).
    T("edit-theme", "Edit the theme", { icon: "theme", ppt: "Slide Master", gs: "Edit theme", state: (c) => ok(!c.lone && window.SlideLooksMode), run: () => window.SlideLooksMode.enter("theme") }),
    // Add, remove and reorder the row's and the menus' tools, in place (customize.js), as Firefox's Customize toolbar.
    T("customize-bars", "Customize toolbars…", { icon: "customize", ppt: "Customize Ribbon", gs: "Customize toolbar", tip: "Customize toolbars: add, take off and reorder the tools in the row and the menus; Reset puts them back",
      state: () => ok(window.SlideCustomize), run: () => window.SlideCustomize.open() }),
    T("edit-layout", "Edit this slide's layout", { icon: "layout", ppt: "Slide Master: Layout", state: () => ok(window.SlidePanel), run: () => window.SlidePanel.later("layout-panel", "SlideLayoutPanel").then((panel) => panel.edit()) }),
    // Lines while dragging to every edge and middle it lines up with, equal gaps, the layout's area (areas.js); into the preferences file.
    T("smart-guides", "Smart guides", { icon: "aLeft", type: "toggle", ppt: "Smart Guides", gs: "Guides", state: () => ({ on: core.pref("editor.smart-guides", true) !== false }), run: toggleSetting("editor.smart-guides") }),
    // Snapping while dragging or resizing (editor.snap): the way to drag without it is Ctrl held (not Alt, which moves windows on many Linux desktops).
    T("snap", "Snap to guides", { icon: "aLeft", type: "toggle", ppt: "Snap objects to grid", gs: "Snap to: Guides", state: () => ({ on: core.pref("editor.snap", true) !== false }), run: toggleSetting("editor.snap") }),
    T("zoom-in", "Zoom in", { key: "editor.zoom-in", ppt: "Zoom In", gs: "Zoom in", state: () => ok(window.SlideZoom), run: () => window.SlideZoom.step(true) }),
    T("zoom-out", "Zoom out", { key: "editor.zoom-out", ppt: "Zoom Out", gs: "Zoom out", state: () => ok(window.SlideZoom), run: () => window.SlideZoom.step(false) }),
    T("zoom-fit", "Fit", { key: "editor.zoom-fit", type: "toggle", ppt: "Fit to Window", gs: "Fit", state: () => (window.SlideZoom ? { on: window.SlideZoom.state().isFit } : { enabled: false }), run: () => window.SlideZoom.fit() }),
  ]);
})();
