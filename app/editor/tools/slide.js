// tools/slide.js: the slide's tools, for nothing selected (the row's Theme, Background, Transition, Hide, Columns from
// the top, Layout) and the menu bar's Slide menu (Duplicate, Delete, Use the presentation's theme, Background,
// Transition, Move, Move to folder, Copy the path, Show in the library, Where is this slide used, Events, Audiences), the header and footer, and a thing's Appear on a
// click and animation effects (editor/builds.js). The Background and Transition panels (panel.js) use the same lists.
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, onSlide: onSlideState } = window.SlideToolbar;
  const { T, soon, chosen, onSlide, outline, ok, notLone } = window.SlideMenubar;
  const BACKGROUNDS = [["", "The layout's own"], ["bg-accent", "Accent"], ["bg-dark", "Dark"], ["bg-light", "Panel"], ["bg-white", "White"]];
  const TRANSITIONS = ["", "none", "fade", "slide", "convex", "concave", "zoom"];
  // Their names on screen (cohesion audit item 14; the file keeps reveal.js's), a word on each and an icon of its own.
  const TRANSITION_NAMES = {
    "": ["The presentation's default", "Whatever the presentation uses", "transition"],
    none: ["No transition", "The slide appears at once", "trNone"],
    fade: ["Fade", "The slide fades in over the last", "trFade"],
    slide: ["Slide in", "The slide pushes the last one out sideways", "trSlide"],
    convex: ["Cube", "The slides turn as the sides of a cube", "trCube"],
    concave: ["Cube, inside", "As Cube, seen from inside the cube", "trCubeIn"],
    zoom: ["Zoom", "The slide grows from the middle", "trZoom"],
  };
  const transitionSaid = (name) => TRANSITION_NAMES[name] || [name, "", "transition"];
  // The slide's background in the colour picker: Default (the layout's own), the theme's backgrounds (bg-accent with
  // white text, bg-light the panel colour, bg-dark, bg-white), a colour of one's own as data-background-color.
  function backgroundPick(anchor) {
    if (!window.SlideColour) return;
    const cls = host.background(), own = host.backgroundColour ? host.backgroundColour() : "";
    const value = own ? { kind: "hex", hex: own } : cls ? { kind: "role", role: cls } : { kind: "default" };
    const all = BACKGROUNDS.map((x) => x[0]);
    window.SlideColour.open(anchor, { title: "Background", value, defaultLabel: "Default",
      roles: [["bg-accent", "Accent", window.SlideColour.roleColour("accent")], ["bg-light", "Panel", window.SlideColour.roleColour("panel")], ["bg-dark", "Dark", "#111317"], ["bg-white", "White", "#ffffff"]],
      pick: (v) => host.setBackground(v.kind === "role" ? v.role : "", all, v.kind === "hex" ? v.hex : null) });
  }
  // Whether Two columns' text runs on from its left column into its right one (theme/deck.js marks the slide drawn).
  const flowsOn = (c) => (((c.host.slideShown() || {}).dataset || {}).flow || "").split(" ").includes("2>3");
  window.SlideTools.register([
    // Format
    T("appear-on-click", "Appear on a click", { icon: "play", type: "toggle", ppt: "Animations", gs: "Animation", state: (c) => ({ enabled: chosen(c) && !!window.SlideBuilds, on: !!(window.SlideBuilds && window.SlideBuilds.isStep()) }), run: () => window.SlideBuilds.toggle() }),
    // (the effects are an action's own, in the Events panel: a row's Show or Hide label, editor/builds.js)
    T("animation-effects", "Animation effects", { icon: "play", type: "panel", ppt: "Animation Pane", gs: "Motion", tip: "Fade, slide in or grow as a thing comes in: each Show or Hide in the Events panel has its effect", state: () => ok(!!window.SlideBuilds), run: () => window.SlideBuilds.open() }),
    // Slide
    T("duplicate-slide", "Duplicate slide", { icon: "duplicate", ppt: "Duplicate Slide", gs: "Duplicate slide", state: notLone, run: () => outline().run("duplicate") }),
    T("delete-slide", "Delete slide", { icon: "remove", ppt: "Delete Slide", gs: "Delete slide", state: notLone, run: () => outline().run("delete") }),
    // A slide made elsewhere (imported from PowerPoint with the file's own look) drawn in this presentation's theme:
    // its own colours, text sizes, background and the file's master's things taken away (slidetext.js themeOnly).
    T("use-theme", "Use the presentation's theme", { icon: "theme", tip: "Use the presentation's theme: take this slide's own colours, text sizes and background away, and what a PowerPoint file's master put on it (Ctrl+Z takes it back)",
      state: (c) => ok(onSlide(c)), run: (c) => {
        const n = c.host.useTheme(), own = !!(c.ws && c.ws.themeFromFile && c.ws.themeFromFile());
        // (In the presentation an import made, still in the theme made from its file, that theme is said too: workspace.js.)
        const also = own ? " This presentation's own theme was made from the imported file: choose another in the Themes panel for the slide to look like your other talks." : "";
        c.host.toast((n ? "This slide takes the presentation's theme now: its own colours, text sizes and background are gone. Ctrl+Z takes it back." : "This slide already takes the presentation's theme: it sets nothing of its own.") + also, false, also ? 9000 : 0);
      } }),
    T("use-theme-all", "Use the presentation's theme on every slide", { icon: "theme", tip: "Use the presentation's theme on every slide: each slide's own colours, text sizes and backgrounds taken away (asks first; one Ctrl+Z takes it back)",
      state: notLone, run: (c) => c.ws.useThemeAll() }),
    T("background-panel", "Change background", { icon: "background", ppt: "Format Background", gs: "Change background", state: (c) => ok(onSlide(c)), run: (c) => c.ws.panel("background") }),
    T("transition-panel", "Transition", { icon: "transition", ppt: "Transitions", gs: "Transition", state: notLone, run: (c) => c.ws.panel("transition") }),
    // The size this slide was made for beside this presentation's page (workspace.js slideFit; format SPEC §3).
    T("slide-fit", "Slide size", { state: notLone, tip: "The size this slide was made for, and how it is shown on this presentation's page: whole, adapted, or made this page's size", run: (c) => c.ws.slideFit() }),
    T("move-up", "Move slide up", { key: "outline.move-up", ppt: "Move Slide Up", gs: "Move slide up", state: notLone, run: () => outline().run("up") }),
    T("move-down", "Move slide down", { key: "outline.move-down", ppt: "Move Slide Down", gs: "Move slide down", state: notLone, run: () => outline().run("down") }),
    T("uses", "Where is this slide used", { icon: "slide", state: (c) => ok(c.ws.canUses && c.ws.canUses()), run: (c, anchor) => c.ws.uses(anchor) }),
    // Where the slide is kept (Benjamin, 2026-12-28; editor/footer.js place: the line under the slide opens the same three).
    T("move-to-folder", "Move to folder", { icon: "replace", tip: "Move this slide into a folder of the library, or out of one; presentations keep showing it",
      state: (c) => (window.SlideFooter.place.canMove() ? ok(onSlide(c) || true) : null), run: () => window.SlideFooter.place.move() }),
    T("copy-path", "Copy the path", { icon: "slide", tip: "Copy where this slide's file is in the library (slides/…/slide.html)", state: () => ok(!!window.SlideFooter.place.file()), run: () => window.SlideFooter.place.copyPath() }),
    T("show-in-library", "Show in the library", { icon: "slide", tip: "Open the library's Slides tab at this slide's folder, with the slide selected", state: () => ok(!!window.SlideFooter.place.file()), run: () => window.SlideFooter.place.showInLibrary() }),
    T("builds", "Events", { icon: "spreadY", type: "panel", ppt: "Animation Pane", state: (c) => ({ enabled: !!window.SlideBuilds, on: c.ws.panelShown() && window.SlidePanel.now() === "builds" }), run: () => window.SlideBuilds.open() }),
    soon("audiences", "Audiences", "Show a slide to every audience, to none, or to named ones (\"teachers\"), picked when presenting.", { ppt: "Custom Slide Show" }),
    // (The footer draws the slide number and the date: where a PowerPoint user looks for them.)
    T("header-footer", "Header and footer", { icon: "layout", ppt: ["Header & Footer", "Slide Number", "Date & Time"], gs: "Slide numbers",
      state: (c) => ok(onSlide(c) && window.SlideFooter && window.SlideFooter.editFooter), run: () => window.SlideFooter.editFooter() }),
    // Layout: one button opening the gallery, every layout drawn as this slide would be (Benjamin, 2026-12-02:
    // small schematics did not look like the real layouts).
    { id: "layout", name: "Layout", tip: "Layout: this slide in every layout", icon: "layout", text: "Layout", ppt: "Layout", gs: "Apply layout", state: onSlideState, run: (c) => c.host.openGallery() },
    // Nothing selected: the slide.
    { id: "theme-panel", name: "Theme", tip: "Theme: how the whole presentation looks", icon: "theme", text: "Theme", type: "panel", gs: "Theme", ppt: "Design", state: (c) => (c.host.deck.name ? {} : null),
      run: () => window.SlidePanel && window.SlidePanel.open("themes") },
    { id: "background", name: "Background", tip: "Background: the layout's own, a colour of the theme or one of your own (a picture: Slide → Change background…)", icon: "fillShape", text: "Background", type: "colour", ppt: "Format Background", gs: "Background", run: (c, b) => backgroundPick(b) },
    // Transition and Hide belong to the slide's place in a presentation: a slide opened by itself (in none) has neither.
    { id: "transition", name: "Transition", tip: "Transition to this slide, at this place in the presentation", icon: "transition", text: "Transition", type: "choice", ppt: "Transitions", gs: "Transition",
      state: (c) => (c.host.occurrence() ? {} : null),
      options: (c) => TRANSITIONS.map((name) => ({ id: "transition-" + (name || "default"), label: transitionSaid(name)[0], icon: transitionSaid(name)[2], tip: transitionSaid(name)[1], on: (c.host.occurrence().transition || "") === name, run: () => c.host.setTransition(name) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("transition").options(c)) },
    { id: "hide", name: "Hide slide", icon: "hide", type: "toggle", text: (s) => (s.on ? "Hidden" : "Hide"), ppt: "Hide Slide", gs: "Skip slide",
      state: (c) => { const o = c.host.occurrence(); return o ? { on: !!o.hidden, tip: o.hidden ? "Show this slide when presenting (at this place)" : "Hide this slide when presenting (at this place)" } : null; },
      run: (c) => c.host.toggleHidden() },
    // Two columns: both in the middle (the layout's own), or both from the top (a long list beside a short one; text
    // that runs on starts there anyway).
    { id: "columns-top", name: "Columns from the top", icon: "top", type: "toggle",
      state: (c) => (c.host.sectionHas("two-col") && !flowsOn(c) ? { on: c.host.sectionHas("top"), tip: c.host.sectionHas("top") ? "Columns from the top: on (click for the middle, the layout's own)" : "Columns from the top, instead of in the middle" } : null),
      run: (c) => c.host.setSectionClass("top", !c.host.sectionHas("top")) },
    // Two columns: text that runs past the bottom of the left column goes on in the right (data-continues on the area).
    { id: "columns-flow", name: "Text runs on into the right column", icon: "columnsFlow", type: "toggle",
      state: (c) => (c.host.sectionHas("two-col") ? { on: flowsOn(c), tip: flowsOn(c) ? "Text runs on into the right column: on (click to keep each column's text in its own)" : "Text that does not fit in the left column runs on into the right one" } : null),
      run: (c) => { const to = flowsOn(c) ? "" : "3"; window.SlidePanel.later("layout-panel", "SlideLayoutPanel").then((panel) => panel.setContinues("2", to)); } },
  ]);
  // The edges' commands in the registry (tools.js); the footer's pen is the menus' Header and footer (above). Their work
  // is editor/footer.js's (loaded after the tool files: read when the tool runs or is drawn).
  const editHeader = () => window.SlideFooter.editHeader(), slideShows = (part) => window.SlideFooter.slideShows(part), toggleShown = (part) => window.SlideFooter.toggleShown(part);
  window.SlideTools.register([
    { id: "edit-header", name: "Edit the header", icon: "header", tip: "Edit the header: the section bar at the top of the slide", run: () => editHeader() },
    ...["header", "footer"].map((part) => ({ id: part + "-shown", name: `Show the ${part} on this slide`, type: "toggle", state: () => ({ on: slideShows(part) }), run: () => toggleShown(part) })),
  ]);
  // For the Background and Transition panels (panel.js); a layout's own switches, shown with the layouts to choose from too.
  window.SlideSlideTools = { BACKGROUNDS, TRANSITIONS, transitionSaid, backgroundPick, LAYOUT_SWITCHES: ["columns-top", "columns-flow"] };
})();
