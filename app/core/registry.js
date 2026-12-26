// registry.js: the tools the pages show in their bars and menus, by namespace ("pen" now; 0.6 Toolbars and Menus,
// docs/PLAN-TOOL-CONTAINERS.md). A tool knows nothing of where it is shown: core/bar.js and core/menu.js draw it from here.
// The editor's own registry (editor/tools.js) joins it in a later step. An exported file holds it.
//
// A tool: { id, name (its plain name, in a menu), tip (its hover text: words, or (said) => words, said(key) giving a key's
// words), key (the name said() is asked for), icon (core/icons.js), text (a word drawn as its face), className, popup (true: it opens one of its own),
// run(ctx, button), state(ctx) -> { on, enabled, swatch (a colour drawn as the button), html (drawn in place of the icon) } }.
// ctx is what the bar's owner gives it: the tools of one namespace read what they need from it.
(() => {
  if (window.SlideRegistry) return;
  const all = new Map();
  const full = (ns, id) => (id.includes(".") ? id : ns + "." + id);
  window.SlideRegistry = {
    register: (ns, ...tools) => tools.forEach((t) => all.set(full(ns, t.id), { ...t, ns })),
    get: (ns, id) => all.get(full(ns, id)) || null,
    of: (ns) => [...all.values()].filter((t) => t.ns === ns),
  };
})();
