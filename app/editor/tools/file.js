// tools/file.js: the File menu's commands: a new presentation, Open (the library page), Rename, Save now, the
// versions (the presentation's, this slide's, the library's), Export, Print, Slide size and the way back to all
// presentations, and those still to come.
(() => {
  const core = window.SlideCore;
  const { T, soon, notLone } = window.SlideMenubar;
  window.SlideTools.register([
    // File
    T("new-presentation", "New presentation", { icon: "insert", ppt: "New", gs: "New presentation", run: () => { location.href = core.urls.library() + "#new"; } }),
    // (Importing makes a new presentation, so it is on the library page, Import presentation… beside New (Benjamin,
    // 2026-12-09): Search the menus finds Open… by its old names, Open… going to that page, which a word cannot open by itself.)
    T("open", "Open", { icon: "box", ppt: "Open", gs: "Open", run: () => { location.href = core.urls.library(); },
      moved: ["Import presentation", "Import from PowerPoint, Google Slides or Beamer"], movedSay: "Import presentation… is on the library page it opens" }),
    T("rename", "Rename", { icon: "font", gs: "Rename", state: notLone, run: (c) => c.ws.rename() }),
    T("save", "Save now", { key: "editor.save", icon: "save", ppt: "Save", run: (c) => c.host.save() }),
    T("recent-versions", "Recent versions", { gs: "Version history", ppt: "Version History", run: () => window.SlidePanel.open("history") }),
    T("slide-history", "This slide's versions", { key: "editor.history", icon: "history", tip: "Version history of this slide: its earlier versions, to look at, compare or restore", run: (c) => c.host.toggleHistory() }),
    T("library-history", "The library's history and syncing", { run: (c) => c.ws.libraryHistory() }),
    // (PowerPoint and Beamer are formats in its dialog: the File menu's old Download as PowerPoint… is found here.)
    T("export", "Export", { key: "editor.export", icon: "share", ppt: ["Export", "Save As"], gs: ["Download", "Download: Microsoft PowerPoint (.pptx)"], state: notLone,
      tip: "One file to hand out, a PDF, a PowerPoint file or a Beamer file; opens with your last settings, Enter exports",
      moved: ["Download as PowerPoint", "Beamer"], movedSay: "Moved here", run: (c) => c.ws.exportNow() }),
    T("print", "Print", { key: "editor.print", ppt: "Print", gs: "Print", state: notLone, run: (c) => c.ws.printNow() }),
    soon("share", "Share with others", "Several people editing the same presentation at once, each seeing where the others are.", { ppt: "Share", gs: "Share" }),
    soon("open-web", "Open in the browser, from GitHub", "The tool as a web page: a library kept on GitHub, edited from any browser with nothing installed."),
    T("slide-size", "Page size", { ppt: "Slide Size", gs: "Page setup", state: notLone,
      tip: "This presentation's page: widescreen, 4:3, portrait, A4 or a size of your own. Slides keep the size they were made at", run: (c) => c.ws.slideSize() }),
    T("all-presentations", "Back to all presentations", { icon: "undo", run: (c) => { location.href = c.lone ? core.urls.library("slides") : core.urls.library(); } }),
  ]);
})();
