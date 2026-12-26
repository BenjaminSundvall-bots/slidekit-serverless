// looks-mode.js: what opens the theme and layout editors from a menu or an address. Both are side
// panels now (theme-panel.js in the Themes panel, layout-panel.js the Layout panel and layout-edit.js its layout editor), as Google Slides'
// and PowerPoint's design panes are; the Theme and Layout modes with their own bar, Back and form are
// gone (0.2's cohesion review). SlideLooksMode stays as the one name the menus and the
// layout gallery call.
//
// Opened from the library page's Themes or Layouts gallery: &look=theme:<name> or &look=layout:<name>
// (with &slide=, the slide to show it on). The panel opens once the editor is ready; the address loses it.
(() => {
  const root = document.documentElement;
  // (Both panels' files are loaded on first use: SlidePanel.later.)
  function enter(kind, name) {
    if (kind === "layout") { const at = name || window.SlideEditor.internal.layoutNow(); window.SlidePanel.later("layout-panel", "SlideLayoutPanel").then((m) => m.edit(at)); return; }
    window.SlidePanel.later("theme-panel", "SlideThemePanel").then((m) => m.edit(name));
  }
  async function leave() {
    if (window.SlideThemePanel && window.SlideThemePanel.editing()) { if (await window.SlideThemePanel.stop()) window.SlidePanel.draw(); }
  }

  const asked = new URLSearchParams(location.search).get("look");
  if (asked && /^(theme|layout):[a-z0-9][a-z0-9-]*$/.test(asked)) {
    const url = new URL(location.href);
    url.searchParams.delete("look");
    history.replaceState(history.state, "", url);
    const [kind, name] = asked.split(":");
    const started = Date.now();
    const wait = setInterval(() => {
      if (root.classList.contains("editing") && document.querySelector(".edit-bar") && window.SlideEditor && window.SlideEditor.internal && window.SlidePanel) {
        clearInterval(wait);
        setTimeout(() => enter(kind, name), 50);
      } else if (Date.now() - started > 15000) clearInterval(wait);
    }, 100);
  }

  // (`active` answers null: no mode covers the editor any more.)
  window.SlideLooksMode = { enter, leave, active: () => null };
})();
