// main.js: where the editor page starts. It says which presentation (or which single slide)
// theme/deck.js is to draw, and when that is drawn it fetches the editor's own parts, in this
// folder, and starts them: editor.js (the slide editor, after slidetext.js: the file's text and tree, placement.js: the layout's places, overflow.js: the Runs over marks, and several.js: several things selected), maths.js (maths edited in place),
// outline.js (the outline at the left)
// workspace.js (the frame around them, and Present) and looks-mode.js (what opens the theme and layout editors from an address or a menu).
// Loaded when first opened instead (panel.js `later`): layout-panel.js with layout-edit.js, background.js, theme-panel.js, layers.js and chat.js (the
// Chat panel, an add-on for Claude Code; with the rest when it was left open, as it opens at once then).
(() => {
  const params = new URLSearchParams(location.search);
  const talk = params.get("talk") || "", slide = params.get("slide") || "";
  // The editor's own parts, in the order they run (start() below).
  // The tools, a file per type of thing (tools/): after editor.js (the host they act through) and the surfaces whose
  // helpers they use (toolbar.js, menubar.js); each registers its own (tools.js).
  const tools = ["file", "edit", "view", "insert", "slide", "text", "box", "shape", "picture", "media", "table", "chart", "qr", "equation", "code", "group", "arrange", "help", "notes"].map((name) => `tools/${name}.js`);
  // (core/colour.js first: the one colour picker, shared with Preferences.)
  // (emoji.js before the rest of the editor: its keys, while its list is open, come before every other file's.)
  const FILES = ["/core/colour.js", "/core/picker.js", "/core/looks-forms.js", "/core/registry.js", "/core/icons.js", "/core/bar.js", "/core/menu.js", ...["emoji.js", "ask.js", "tools.js", "toolbar.js","text.js", "fontpick.js", "draw.js", "tables.js", "painter.js", "maths.js", "slidetext.js", "placement.js", "overflow.js", "savestatus.js", "several.js", "editor.js", "manuscript.js", "outline.js", "cite.js", "menubar.js", "contextmenu.js", "customize.js", ...tools, "matching.js", "panel.js", "zoom.js", "workspace.js", "phone.js", "overlay.js", "edge.js","footer.js", "comments.js", "uses.js", "older.js", "smartpaste.js", "richpaste.js", "live.js", "builds.js", "areas.js", "crop.js", "quickinsert.js", "fittext.js", "looks-mode.js", ...(talk ? [] : ["alone.js"])].map((file) => "/editor/" + file)];
  // Fetched from now on (2026-12-29), while the presentation is asked for and drawn: they are there when start() runs them.
  for (const file of FILES) document.head.append(Object.assign(document.createElement("link"), { rel: "preload", as: "script", href: file }));
  window.SLIDE_HOST = {
    app: "editor",
    talk,
    slide,
    // With hidden slides too, marked as such; or one slide of the library as a presentation of its own.
    api: talk ? `/api/deck/${encodeURIComponent(talk)}?edit=1&editor=1` : `/api/slide?slide=${encodeURIComponent(slide)}`,
    async start() {
      const core = window.SlideCore;
      // The themes and layouts there are, built-in and the library's (the layout gallery, the theme picker).
      // And the format's rules (format/rules/slide-html.json): what a thing's wrapper is and what goes on which side (slidetext.js).
      const [looks, rules] = await Promise.all([core.get("/api/looks").catch(() => null), core.get("/format/rules/slide-html.json").catch(() => null)]);
      window.SLIDE_LOOKS = looks;
      window.SLIDE_RULES = rules;
      // All asked for at once and run in this order (async false), not one after the other: the page stays the bare
      // desk until they have run (editor.css), so their loading is time looked at.
      const ordered = (src) => core.load(src, true);
      // (chat.js's start opens it as it was left: the preference editor.chat.open.)
      const chatOpen = talk && core.pref("editor.chat.open", false) === true;
      await Promise.all(FILES.flatMap((file) => (file === "/editor/cite.js" && chatOpen ? ["/editor/chat.js", file] : [file])).map(ordered));
      await window.SlideWorkspace.start();
    },
  };
})();
