// tools/help.js: the Tools and Help menus' commands (Search the menus, Chat, All themes and layouts, What is where,
// Keyboard shortcuts, How this differs from PowerPoint, Send feedback, About, and those still to come), Preferences,
// and Help's own dialogs. Search the menus itself is the menu bar's (menubar.js), as is the keys' list (keyRows).
(() => {
  const core = window.SlideCore;
  const { T, soon, ok, search } = window.SlideMenubar;
  function sheet(title, rows) {
    document.querySelectorAll(".mb-sheet").forEach((old) => old.remove());
    const box = document.createElement("div");
    box.className = "edit-ui edit-dialog mb-sheet";
    const inner = document.createElement("div");
    inner.className = "edit-sheet";
    const h2 = document.createElement("h2");
    h2.textContent = title;
    const shut = document.createElement("button");
    shut.type = "button";
    shut.textContent = "Close";
    shut.className = "edit-done";
    const done = () => box.remove();
    shut.addEventListener("click", done);
    inner.append(h2, ...rows, shut);
    box.append(inner);
    box.addEventListener("keydown", (event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); done(); } });
    box.addEventListener("pointerdown", (event) => { if (event.target === box) done(); });
    document.body.append(box);
    shut.focus();
  }
  // Keyboard shortcuts: the coach's list of keys (core/coach.js), searched as one types.
  function shortcuts() { core.coach.open("editor", { keys: true }); }
  function differences() {
    const p = (text) => Object.assign(document.createElement("p"), { textContent: text });
    sheet("How this differs from PowerPoint", [
      p("Your slides are plain files you own: each slide a folder of its own, a presentation a short list of slides. They open without this tool."),
      p("A slide can be in several presentations at once (linked): a change shows everywhere it is used. Slides from the library… adds one."),
      p("Slide notes are what readers get with each slide, in Read and the handout; speaker notes under the slide are only for you."),
      p("Sizes, colours and fonts are steps of the theme's own, so slides stay alike and a theme can change them all."),
      p("Every change is saved by itself, and kept in a version history (git) you can go back in: History on the rail at the right."),
      p("Code shows the slide's HTML under it, both edited at once (View → Code, or right-click → Show code); Chat asks Claude Code to make or change slides."),
    ]);
  }
  async function about() {
    let version = "";
    try { version = (await core.get("/api/about")).version || ""; } catch (error) { /* said without it */ }
    const p = (text) => Object.assign(document.createElement("p"), { textContent: text });
    sheet(`About ${core.product}`, [p(`Version ${version || "unknown"}.`), p("Free software under the MIT licence. What changed in each version: CHANGELOG.md.")]);
  }
  window.SlideTools.register([
    // Tools
    T("menu-search", "Search the menus", { key: "menu.search", icon: "find", ppt: "Tell me", gs: "Search the menus", run: () => search() }),
    T("chat", "Chat with Claude Code", { icon: "chat", state: (c) => ok(!c.lone && window.SlideChat), run: () => window.SlideChat.toggle(true) }),
    T("all-looks", "All themes and layouts", { icon: "layout", run: () => { location.href = core.urls.library("themes"); } }),
    soon("translate", "Translate", "Slides and slide notes in several languages, drafted with AI and checked by hand.", { ppt: "Translate", gs: "Translate" }),
    soon("spelling", "Spelling", "Check the spelling of every slide and its notes, one word at a time, in the presentation's language.", { ppt: "Spelling", gs: "Spelling" }),
    soon("voice-typing", "Voice typing in the notes", "Draft the speaker notes by saying them aloud.", { ppt: "Dictate", gs: "Voice type speaker notes" }),
    soon("add-ons", "Add-ons", "Plugins that add tools, and themes and layouts shared by others.", { ppt: "Add-ins", gs: "Extensions" }),
    // Help
    T("help", "What is where", { key: "editor.help", icon: "layout", run: () => core.coach.open("editor") }),
    T("shortcuts", "Keyboard shortcuts", { icon: "font", ppt: "Keyboard Shortcuts", gs: "Keyboard shortcuts", run: () => shortcuts() }),
    T("differences", "How this differs from PowerPoint", { icon: "notes", run: () => differences() }),
    soon("tips", "Tips as you go", "A quiet hint when a feature would help, one at a time, gone for good once dismissed."),
    // A new issue on GitLab, prefilled (core/feedback.js; slide-home's).
    T("feedback", "Send feedback", { icon: "feedback", tip: "Report a problem or an idea (opens GitLab; you need an account in the project)", ppt: "Feedback", gs: "Help Slides improve", run: () => window.SlideFeedback.open({ page: "editor" }) }),
    T("about", `About ${core.product}`, { icon: "notes", run: () => about() }),
    T("preferences", "Preferences", { icon: "theme", ppt: "Options", gs: "Settings", run: (c) => c.ws.preferences() }),
  ]);
})();
