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
  };
  const svg = (name, size = 20) => `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true">${PATHS[name] || ""}</svg>`;
  window.SlideIcons = { svg, has: (name) => name in PATHS, add: (more) => Object.assign(PATHS, more) };
})();
