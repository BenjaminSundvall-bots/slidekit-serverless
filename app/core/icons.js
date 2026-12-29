// icons.js: the one set of icons the pages draw their tools with (0.6 Toolbars and Menus, docs/PLAN-TOOL-CONTAINERS.md).
// Lines on a 20 by 20 grid, drawn in the button's colour. A tool names its icon and svg(name) draws it. The pen's
// are here now; the other pages' tables move in as their bars move onto core/bar.js. An exported file holds it.
(() => {
  if (window.SlideIcons) return;
  const PATHS = {
    // the pen (theme/markbar.js)
    laser: '<circle cx="10" cy="10" r="2.6"/><path d="M10 2.5v3M10 14.5v3M2.5 10h3M14.5 10h3"/>',
    pen: '<path d="M11.5 3.5l5 5-6.3 6.3H7.4l-1.9-1.9v-2.8zM5.5 12.9l-2 3.6h3.9"/><path d="M12.5 16.5h4"/>',
    arrow: '<path d="M4 16 15.5 4.5M9 4.5h6.5V11"/>',
    box: '<path d="M3.5 5.5h13v9h-13z"/>',
    circle: '<ellipse cx="10" cy="10" rx="7" ry="5.5"/>',
    number: '<circle cx="10" cy="10" r="7"/><path d="M8.6 7.8 10.4 6.6V13.4"/>',
    eraser: '<path d="M8 16.5h8.5M3.8 12.2l7.5-7.5a1.5 1.5 0 0 1 2.1 0l2.9 2.9a1.5 1.5 0 0 1 0 2.1l-6.4 6.4H8.1zM7.6 8.4l5 5"/>',
    undo: '<path d="M7.5 5.5 4 9l3.5 3.5"/><path d="M4 9h8a4 4 0 0 1 0 8h-2"/>',
    redo: '<path d="M12.5 5.5 16 9l-3.5 3.5"/><path d="M16 9H8a4 4 0 0 0 0 8h2"/>',
    trash: '<path d="M4.5 6h11M8 6V4h4v2M6 6l.8 10.5h6.4L14 6"/>',
    // a bar's own
    more: '<path d="M5 10h.01M10 10h.01M15 10h.01" style="stroke-width:3"/>',
    fold: '<path d="M5.5 8 10 12.5 14.5 8"/>',
    plus: '<path d="M10 5v10M5 10h10"/>',
    // the library page (library/library.js, shared.js): its bars, its sections, a library's backup on its tab
    menu: '<path d="M3.5 5.5h13M3.5 10h13M3.5 14.5h13"/>',
    search: '<circle cx="8.5" cy="8.5" r="5"/><path d="M12.2 12.2 16.5 16.5"/>',
    person: '<circle cx="10" cy="7" r="3.2"/><path d="M3.8 16.5a6.2 6.2 0 0 1 12.4 0"/>',
    presentations: '<path d="M2.5 4h15v9.5h-15zM10 13.5v3M6.5 16.5h7"/>',
    slides: '<path d="M6 3.5h11.5v8H6z"/><path d="M14 11.5v5H2.5v-8H6"/>',
    layouts: '<path d="M3.5 4.5h13v11h-13zM3.5 8h13M9 8v7.5"/>',
    themes: '<path d="M10 3a7 7 0 1 0 0 14c1.1 0 1.6-.8 1.3-1.7-.4-1.2.3-2.2 1.6-2.2H15a2.5 2.5 0 0 0 2-2.6C17 6.3 13.9 3 10 3z"/><path d="M6.3 10h.01M8 6.7h.01M12 6.5h.01" style="stroke-width:2.4"/>',
    fonts: '<path d="M2.5 15.5 6.5 4.5h1l4 11M4 12h6"/><path d="M17 15.5v-5.2M17 12.9a2.3 2.6 0 1 1-4.6 0 2.3 2.6 0 0 1 4.6 0z"/>',
    list: '<path d="M7 5.5h10M7 10h10M7 14.5h10M3.2 5.5h.01M3.2 10h.01M3.2 14.5h.01"/>',
    grid: '<path d="M3.5 3.5h5.5v5.5H3.5zM11 3.5h5.5v5.5H11zM3.5 11h5.5v5.5H3.5zM11 11h5.5v5.5H11z"/>',
    sort: '<path d="M3 5.5h8.5M3 10h6M3 14.5h3.5M14.5 5v10M12 12.5l2.5 2.5 2.5-2.5"/>',
    filter: '<path d="M3 5h14M5.5 10h9M8 15h4"/>',
    folder: '<path d="M2.5 5.6c0-.8.6-1.4 1.4-1.4h3.6l1.8 1.9h6.8c.8 0 1.4.6 1.4 1.4v7.1c0 .8-.6 1.4-1.4 1.4H3.9c-.8 0-1.4-.6-1.4-1.4z"/>',
    options: '<path d="M3 6h7M14 6h3M3 14h3M10 14h7"/><circle cx="12" cy="6" r="2"/><circle cx="8" cy="14" r="2"/>',
    feedback: '<path d="M3.5 4.5h13v8.5H9l-3.5 3v-3h-2z"/><path d="M10 6.6v2.6M10 11v.2"/>',
    help: '<circle cx="10" cy="10" r="7"/><path d="M7.8 8a2.3 2.3 0 1 1 3.3 2.1c-.7.4-1.1.8-1.1 1.6M10 14.3v.2"/>',
    // (a library's backup, on its tab at 16 px: a laptop for one kept on this device only; a cloud for one with a copy, holding a
    // tick (all sent), an arrow up (versions waiting) or an exclamation mark (something to do), each drawn a little bolder)
    device: '<path d="M4 4.5h12v8.5H4zM2 15.5h16"/>',
    cloud: '<path d="M5.1 15.2a4 4 0 0 1-.7-7.9 5.3 5.3 0 0 1 10.2-.8 4.35 4.35 0 0 1-.3 8.7z"/>',
    "cloud-ok": '<path d="M5.1 15.2a4 4 0 0 1-.7-7.9 5.3 5.3 0 0 1 10.2-.8 4.35 4.35 0 0 1-.3 8.7z"/><path d="M7 10.4 9.2 12.6 13.1 8.3" style="stroke-width:2"/>',
    "cloud-up": '<path d="M5.1 15.2a4 4 0 0 1-.7-7.9 5.3 5.3 0 0 1 10.2-.8 4.35 4.35 0 0 1-.3 8.7z"/><path d="M10 12.9V8.3M7.7 10.2 10 7.9l2.3 2.3" style="stroke-width:2"/>',
    "cloud-warn": '<path d="M5.1 15.2a4 4 0 0 1-.7-7.9 5.3 5.3 0 0 1 10.2-.8 4.35 4.35 0 0 1-.3 8.7z"/><path d="M10 7.6v3.1M10 13v.1" style="stroke-width:2.2"/>',
    lock: '<path d="M5 9h10v7.5H5zM7 9V6.5a3 3 0 0 1 6 0V9"/>',
    shield: '<path d="M10 2.8 16 5v4.5c0 3.6-2.5 6.3-6 7.7-3.5-1.4-6-4.1-6-7.7V5z"/>',
  };
  const svg = (name, size = 20) => `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  window.SlideIcons = { svg, has: (name) => name in PATHS, add: (more) => Object.assign(PATHS, more) };
})();
