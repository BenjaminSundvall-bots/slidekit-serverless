// toolbar.js: the editor's top bar and the row of tools under it. Three zones of icon buttons;
// editor.js puts left and right in the bar and the context zone in a row of its own beneath:
//
//   left    what is always there: undo and redo, the slide's focus (Slide or Handout), Code, History
//   context (the row under the bar) Insert and Layout, always (never in Lecture notes), then the
//           tools for what is selected. Nothing
//           selected: the slide (background, transition and hiding at this place). Text:
//           bold, italic, link, lists, alignment, size, colour, font. A picture: crop,
//           fit or fill, replace, alt text, size. A video: start, end, address, playing.
//           Code: language, size, lines. Maths: the TeX with its rendering. Several things
//           (Ctrl+click on the slide): aligning and distributing them.
//   right   the file's state and Save (workspace.js adds Present and Share after them)
//
// The tools stand in named groups and take as much of the row as there is; when the row is too
// narrow, the groups used least fold into one button each (see fill). Insert and Layout fold
// first and step by step (all their common tools, fewer, then "Insert ▾" and "Layout ▾"), and
// never go under "…". A button that cannot act
// now is disabled rather than hidden, so a context keeps its shape.
// Every change goes through the editor's own model (editor.js: host), so it is one step that
// Ctrl+Z undoes and is saved like any other. What a button writes is meant to read well in
// the file: sizes, colours and fonts are classes of the theme's scale and palette
// (size-l, tone-accent, font-mono), not free pixel sizes or colour codes, so slides stay
// alike across talks and a theme can change them all. A crop is the image's object-view-box (editor/crop.js).
(() => {

  // Icons: 20x20, drawn with the button's text colour.
  const I = {
    undo: '<path d="M7 5 3.5 8.5 7 12"/><path d="M3.5 8.5h8a4.5 4.5 0 0 1 0 9H9"/>',
    redo: '<path d="M13 5l3.5 3.5L13 12"/><path d="M16.5 8.5h-8a4.5 4.5 0 0 0 0 9H11"/>',
    customize: '<path d="M3.5 6.5h13M3.5 13.5h13"/><path d="M7.5 4.5v4M12.5 11.5v4"/>',
    insert: '<path d="M10 4v12M4 10h12"/>',
    layout: '<path d="M3.5 4.5h13v11h-13zM3.5 8h13M9 8v7.5"/>',
    slide: '<path d="M3 5h14v9H3z"/><path d="M8 17h4"/>',
    handout: '<path d="M5.5 3h7l3 3v11h-10z"/><path d="M8 9h5M8 11.5h5M8 14h3"/>',
    code: '<path d="M7.5 6 3.5 10l4 4M12.5 6l4 4-4 4"/>',
    history: '<path d="M10 4.5a5.5 5.5 0 1 1-5.2 3.7"/><path d="M4 4.5v3.7h3.7M10 7v3.2l2.2 1.6"/>',
    save: '<path d="M4 4h10l2 2v10H4z"/><path d="M7 4v4h6V4M7 16v-5h6v5"/>',
    bold: '<path d="M6.5 4h4.5a3 3 0 0 1 0 6H6.5zM6.5 10h5.3a3 3 0 0 1 0 6H6.5z"/>',
    italic: '<path d="M9 4h6M5 16h6M12 4 8 16"/>',
    underline: '<path d="M6 3.5v6a4 4 0 0 0 8 0v-6M5 16.5h10"/>',
    strike: '<path d="M13.5 5.5c-.6-1.3-1.9-2-3.6-2-2.2 0-3.6 1.2-3.6 2.8 0 1.2.8 2 2.2 2.5M6.3 14c.6 1.5 2 2.5 3.9 2.5 2.3 0 3.8-1.3 3.8-3 0-.9-.4-1.6-1.1-2.1"/><path d="M3.5 10h13"/>',
    caps: '<path d="M2.5 15.5 6 5l3.5 10.5M3.7 12h4.6M11 15.5V5h3.2a2.6 2.6 0 0 1 0 5.2H11m0 0h3.6a2.65 2.65 0 0 1 0 5.3H11"/>',
    marker: '<path d="m11.5 4.5 4 4-6 6H5.5v-4z"/><path d="M3.5 17h13" stroke-width="2.6" opacity=".55"/>',
    find: '<circle cx="8.5" cy="8.5" r="5"/><path d="M12.2 12.2 16.5 16.5"/>',
    link: '<path d="M8.5 11.5a3 3 0 0 0 4.2 0l2.6-2.6a3 3 0 0 0-4.2-4.2l-1 1"/><path d="M11.5 8.5a3 3 0 0 0-4.2 0l-2.6 2.6a3 3 0 0 0 4.2 4.2l1-1"/>',
    bullets: '<path d="M8 5.5h9M8 10h9M8 14.5h9"/><circle cx="4.2" cy="5.5" r=".9"/><circle cx="4.2" cy="10" r=".9"/><circle cx="4.2" cy="14.5" r=".9"/>',
    marks: '<path d="M9 5.5h8M9 10h8M9 14.5h8M2.5 4l3 1.5-3 1.5zM2.5 8.5h3v3h-3zM4 13v3"/>',
    block: '<rect x="3" y="3.5" width="14" height="13" rx="1.5"/><path d="M3 7.5h14M6 11h8M6 13.5h5"/>',
    numbered: '<path d="M8 5.5h9M8 10h9M8 14.5h9"/><path d="M3.5 4.5l1-.6v3.2M3.3 9.2c.6-.7 1.9-.5 1.9.4 0 .8-1.9 1.4-1.9 2.2h2M3.4 13.2h1.8l-1 1.2c.8 0 1.2.4 1.2.9s-.5.9-1.1.9-1-.2-1.1-.5"/>',
    "level-out": '<path d="M9 5h8M9 10h8M9 15h8M6 7.5L3.5 10 6 12.5"/>',
    "level-in": '<path d="M9 5h8M9 10h8M9 15h8M3.5 7.5L6 10 3.5 12.5"/>',
    left: '<path d="M3.5 5h13M3.5 8.5h8M3.5 12h13M3.5 15.5h8"/>',
    center: '<path d="M3.5 5h13M6 8.5h8M3.5 12h13M6 15.5h8"/>',
    right: '<path d="M3.5 5h13M8.5 8.5h8M3.5 12h13M8.5 15.5h8"/>',
    smaller: '<path d="M3 15l3.5-9 3.5 9M4.3 12h4.4M12.5 10.5h5"/>',
    larger: '<path d="M3 15l3.5-9 3.5 9M4.3 12h4.4M12.5 10.5h5M15 8v5"/>',
    colour: '<path d="M6 14l4-10 4 10M7.4 10.5h5.2"/><path d="M4 17h12" stroke-width="2.4"/>',
    font: '<path d="M2.5 15l3.7-10 3.7 10M3.8 11.5h4.8M12 10.2c.8-1.5 4-1.5 4 .8V15M16 12.5c-3-.6-4.5.4-4.5 1.5s1.6 1.5 4.5-.3"/>',
    clear: '<path d="M8.5 15.5 4 11l7-7 4.5 4.5-6.7 6.7M7 15.5h9"/>',
    more: '<circle cx="5" cy="10" r="1.2"/><circle cx="10" cy="10" r="1.2"/><circle cx="15" cy="10" r="1.2"/>',
    crop: '<path d="M6 2.5V14h11.5M2.5 6H14v11.5"/>',
    fit: '<path d="M3.5 5h13v10h-13z"/><path d="M7 8h6v4H7z"/>',
    fill: '<path d="M3.5 5h13v10h-13z"/><path d="M3.5 5l13 10M16.5 5l-13 10"/>',
    replace: '<path d="M4 7.5h10l-2.5-2.5M16 12.5H6l2.5 2.5"/>',
    alt: '<path d="M2.5 13.5l2.5-7 2.5 7M3.4 11.3h3.2M9.5 6.5v7h3M13.5 6.5h4M15.5 6.5v7"/>',
    reset: '<path d="M4.5 10a5.5 5.5 0 1 0 1.6-3.9M4.5 4v3.7h3.7"/>',
    start: '<path d="M10 3.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM10 6.5V10l2.5 1.5"/>',
    end: '<path d="M4 4v12M7 6l8 4-8 4z"/>',
    play: '<path d="M6.5 4.5v11l9-5.5z"/>',
    mute: '<path d="M3.5 8h3l4-3.5v11l-4-3.5h-3zM13.5 8l4 4M17.5 8l-4 4"/>',
    loop: '<path d="M5 8.5V7a2.5 2.5 0 0 1 2.5-2.5h7l-2-2M15 11.5V13a2.5 2.5 0 0 1-2.5 2.5h-7l2 2"/>',
    sound: '<path d="M3.5 7.5h3l4-3.5v12l-4-3.5h-3z"/><path d="M13.5 7.5a3.5 3.5 0 0 1 0 5M15.5 5.5a6.5 6.5 0 0 1 0 9"/>',
    poster: '<path d="M3.5 4.5h13v11h-13zM3.5 12.5l4-4 4 4 2-2 3 3"/><circle cx="13" cy="8" r="1.2"/>',
    language: '<path d="M7 4.5c-1.5 0-2 .8-2 2v1.5c0 1-.6 1.5-1.5 2 .9.5 1.5 1 1.5 2V14c0 1.2.5 2 2 2M13 4.5c1.5 0 2 .8 2 2v1.5c0 1 .6 1.5 1.5 2-.9.5-1.5 1-1.5 2V14c0 1.2-.5 2-2 2"/>',
    lines: '<path d="M7.5 5h9M7.5 10h9M7.5 15h9M3.5 4.3v1.4M3.5 9.3v1.4M3.5 14.3v1.4"/>',
    spacing: '<path d="M9 5h8M9 10h8M9 15h8M4.5 3.5v13M2.5 5.5l2-2 2 2M2.5 14.5l2 2 2-2"/>',
    highlight: '<path d="M3.5 6h13M3.5 14h13"/><path d="M3 8.3h14v3.4H3z" fill="currentColor" stroke="none" opacity=".35"/>',
    tex: '<path d="M4.5 10.5l2 4.5 3.5-11.5h7"/><path d="M11 9l4 5M15 9l-4 5"/>',
    background: '<path d="M3.5 4.5h13v11h-13z"/><path d="M3.5 12l13-7.5M3.5 15.5l13-7.5M9 15.5l7.5-4.3" opacity=".7"/>',
    transition: '<path d="M3.5 5.5h6v9h-6z"/><path d="M11 10h6M14.5 7.5 17 10l-2.5 2.5"/>',
    hide: '<path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/><path d="M3.5 16.5l13-13"/>',
    eye: '<path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z"/><circle cx="10" cy="10" r="2.2"/>',
    eyeDim: '<path d="M2.5 10s2.8-5 7.5-5 7.5 5 7.5 5-2.8 5-7.5 5-7.5-5-7.5-5z" stroke-dasharray="2 2"/><circle cx="10" cy="10" r="2.2"/>',
    lock: '<rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 6 0V9"/>',
    unlock: '<rect x="4.5" y="9" width="11" height="8" rx="1.5"/><path d="M7 9V6.5a3 3 0 0 1 5.8-1"/>',
    layers: '<path d="M10 3 17 7 10 11 3 7z"/><path d="M3 10.5 10 14.5 17 10.5"/><path d="M3 14 10 18 17 14" opacity=".6"/>',
    top: '<path d="M3.5 3.5h13"/><path d="M5 6.5h4v9H5zM11 6.5h4v5h-4z"/>',
    columnsFlow: '<path d="M3 4.5h5M3 7.5h5M3 10.5h5M12 4.5h5M12 7.5h5"/><path d="M5.5 13v2.5h6V11"/><path d="M9.5 12.8l2-2 2 2"/>',
    forward: '<path d="M3.5 8.5h8v8h-8z" opacity=".55"/><path d="M8.5 3.5h8v8h-8z"/>',
    backward: '<path d="M8.5 3.5h8v8h-8z" opacity=".55"/><path d="M3.5 8.5h8v8h-8z"/>',
    duplicate: '<path d="M7 7h9.5v9.5H7z"/><path d="M13 7V3.5H3.5V13H7"/>',
    newChat: '<path d="M3.5 4.5h8M3.5 4.5v8.5h2v3l3.5-3h7.5V10"/><path d="M15.5 2.5v5M13 5h5"/>',
    up: '<path d="M10 16V4.5M5.5 9 10 4.5 14.5 9"/>',
    down: '<path d="M10 4v11.5M5.5 11 10 15.5 14.5 11"/>',
    collapse: '<path d="M6 8l4 4 4-4" transform="rotate(-90 10 10)"/><path d="M3.5 16.5h13" opacity=".55"/>',
    expand: '<path d="M6 8l4 4 4-4"/><path d="M3.5 16.5h13" opacity=".55"/>',
    collapseAll: '<path d="M7.5 5h9M7.5 10h9M7.5 15h9" opacity=".55"/><path d="M3 3.5l2 1.5-2 1.5M3 8.5l2 1.5-2 1.5M3 13.5l2 1.5-2 1.5"/>',
    remove: '<path d="M4 6h12M8 6V4h4v2M5.5 6l.8 10.5h7.4L14.5 6"/>',
    aTop: '<path d="M3.5 3.5h13M6 6h3v10H6zM11 6h3v6h-3z"/>',
    aMiddle: '<path d="M3.5 10h13M6 4h3v12H6zM11 7h3v6h-3z"/>',
    aBottom: '<path d="M3.5 16.5h13M6 4h3v10H6zM11 8h3v6h-3z"/>',
    aLeft: '<path d="M3.5 3.5v13M6 6h10v3H6zM6 11h6v3H6z"/>',
    aCenter: '<path d="M10 3.5v13M5 6h10v3H5zM7 11h6v3H7z"/>',
    aRight: '<path d="M16.5 3.5v13M4 6h10v3H4zM8 11h6v3H8z"/>',
    spreadX: '<path d="M3.5 3.5v13M16.5 3.5v13M8.5 7h3v6h-3z"/>',
    spreadY: '<path d="M3.5 3.5h13M3.5 16.5h13M7 8.5h6v3H7z"/>',
    figure: '<path d="M3.5 5h13v10h-13zM3.5 12.5l4-3.5 3 2.5 2-1.5 4 2.5"/>',
    newSlide: '<path d="M3 5.5h10v8H3z"/><path d="M15 11v6M12 14h6"/>',
    notes: '<path d="M4 4h12v9l-3 3H4z"/><path d="M13 16v-3h3M6.5 7.5h7M6.5 10h5"/>',
    heading: '<path d="M5 4v12M13 4v12M5 10h8"/><path d="M16 11.5l1.5-1v5.5"/>',
    quote: '<path d="M5.5 7.5c-1.5.5-2 1.7-2 3V13h3.5v-3H5M12.5 7.5c-1.5.5-2 1.7-2 3V13H14v-3h-1.5"/>',
    // A reference: an open book (a quote's marks are the quote's own).
    reference: '<path d="M10 5.5c-1.6-1.2-3.9-1.6-6.5-1.3v11c2.6-.3 4.9.1 6.5 1.3 1.6-1.2 3.9-1.6 6.5-1.3v-11c-2.6-.3-4.9.1-6.5 1.3zM10 5.5v11"/>',
    // The Insert menu's three to come, so their names stand in line with the others: an omega, a QR code's corners, a question.
    symbol: '<path d="M4.5 15.5h3.4v-1.3C6.4 13.3 5.4 11.7 5.4 9.8 5.4 7.1 7.4 5 10 5s4.6 2.1 4.6 4.8c0 1.9-1 3.5-2.5 4.400v1.3h3.4"/>',
    qr: '<path d="M4 4h4.500v4.500H4zM11.5 4H16v4.500h-4.500zM4 11.500h4.500V16H4z"/><path d="M11.5 13v-1.500H13M16 11.500V13M13.7 14.500H16V16M11.5 15v1"/>',
    quiz: '<circle cx="10" cy="10" r="6.5"/><path d="M7.9 8.300c.2-1 1-1.7 2.1-1.7 1.2 0 2.1.8 2.1 1.9 0 1.5-2.1 1.6-2.1 3.100M10 13.700v.2"/>',
    box: '<path d="M3.5 4.5h13v11h-13z"/><path d="M3.5 7.5h13"/>',
    share: '<path d="M10 3v10M6.5 6.5 10 3l3.5 3.5M4 11v5h12v-5"/>',
    feedback: '<path d="M3.5 4.5h13v8.5H9l-3.5 3v-3h-2z"/><path d="M10 6.6v2.6M10 11v.2"/>',
    chat: '<path d="M3.5 4.5h13v8.5H9l-3.5 3v-3h-2z"/><path d="M6.5 8h7M6.5 10.5h4.5"/>',
    shape: '<path d="M3.5 6.5h7v7h-7z"/><circle cx="13" cy="8.5" r="3.5"/>',
    line: '<path d="M4 16 16 4"/><path d="M10.5 4H16v5.5"/>',
    table: '<path d="M3.5 4.5h13v11h-13zM3.5 8.5h13M3.5 12h13M8 4.5v11M12.5 4.5v11"/>',
    stroke: '<path d="M12.5 3.5 16.5 7.5 7.5 16.5h-4v-4z"/><path d="M10.5 5.5l4 4"/>', // a pencil: every border and line colour (Google Slides' set)
    fillShape: '<path d="M8.5 4 15 10.5 10 15.5 3.5 9z"/><path d="M3.5 9h11"/><path d="M6 1.5 8.5 4"/><path d="M16.5 12.5s1.6 2 1.6 3a1.6 1.6 0 0 1-3.2 0c0-1 1.6-3 1.6-3z" fill="currentColor"/>', // a paint bucket: every fill
    pad: '<path d="M3.5 4.5h13v11h-13z"/><path d="M7 8h6M7 10h6M7 12h4" stroke-width="1.3"/><path d="M5.5 6.5v7M14.5 6.5v7" stroke-dasharray="1 1.4" stroke-width="1"/>',
    width: '<path d="M3.5 5h13" stroke-width="1"/><path d="M3.5 9.5h13" stroke-width="2"/><path d="M3.5 14.5h13" stroke-width="3.4"/>',
    dash: '<path d="M3 7h3M8.5 7h3M14 7h3M3 13h1M7 13h1M11 13h1M15 13h1"/>',
    corners: '<path d="M4 16V9a5 5 0 0 1 5-5h7"/>',
    // A fill going from colour to colour; a thing with its shadow; a thing whose edges fade.
    gradient: '<path d="M3.5 4.5h13v11h-13z"/><path d="M7 4.5v11" opacity=".25"/><path d="M10 4.5v11" opacity=".5"/><path d="M13 4.5v11" opacity=".8"/>',
    shadow: '<path d="M3.5 3.5h10v10h-10z"/><path d="M13.5 6.5h3v10h-10v-3" opacity=".5"/>',
    softEdge: '<path d="M3.5 3.5h13v13h-13z" stroke-dasharray="1.2 2" opacity=".6"/><path d="M6.5 6.5h7v7h-7z"/>',
    ends: '<path d="M3.5 10h13M12.5 6.5 16.5 10l-4 3.5M7.5 6.5 3.5 10l4 3.5"/>',
    textInShape: '<path d="M3.5 4.5h13v11h-13z"/><path d="M7 8h6M10 8v5"/>',
    rowAdd: '<path d="M3.5 4.5h13v6h-13zM3.5 7.5h13"/><path d="M10 12.5v5M7.5 15h5"/>',
    // The transitions (TRANSITION_NAMES): no transition, fade, slide in, cube, cube inside, zoom.
    trNone: '<path d="M4.5 5.5h11v9h-11z"/>',
    trFade: '<path d="M3.5 4.5h9v8h-9z" opacity=".45" stroke-dasharray="2 2"/><path d="M7.5 7.5h9v8h-9z"/>',
    trSlide: '<path d="M2.5 5.5h7v9h-7z" opacity=".45"/><path d="M10.5 5.5h7v9h-7z"/><path d="M12 10h4M14.5 8.5L16 10l-1.5 1.5"/>',
    trCube: '<path d="M3.5 5.5l6 -2v13l-6 -2zM9.5 3.5l7 2v9l-7 2z"/>',
    trCubeIn: '<path d="M3.5 3.5l6 2v9l-6 2zM9.5 5.5l7 -2v13l-7 -2z"/>',
    trZoom: '<path d="M3.5 3.5h13v13h-13z" opacity=".45"/><path d="M7.5 7.5h5v5h-5z"/><path d="M5 5l2 2M15 5l-2 2M5 15l2-2M15 15l-2-2"/>',
    // The format painter's brush.
    brush: '<path d="M4.5 3.5h9v4h-9z"/><path d="M13.5 5.5h2v4h-6v2.5"/><path d="M8.5 12h3v5h-3z"/>',
    // Merge cells: two cells' arrows meeting in one; Split cell: one cell with a divider and arrows apart.
    cellMerge: '<path d="M3.5 5.5h13v9h-13z"/><path d="M5.5 10h3M7 8.5l1.5 1.5L7 11.5M14.5 10h-3M13 8.5L11.5 10l1.5 1.5"/>',
    cellSplit: '<path d="M3.5 5.5h13v9h-13zM10 5.5v9"/><path d="M8.5 10h-3M7 8.5L5.5 10 7 11.5M11.5 10h3M13 8.5l1.5 1.5-1.5 1.5"/>',
    colsEven: '<path d="M3.5 4.5h13v11h-13zM7.8 4.5v11M12.2 4.5v11"/>',
    rowsEven: '<path d="M3.5 4.5h13v11h-13zM3.5 8.2h13M3.5 11.8h13"/>',
    colAdd: '<path d="M3.5 3.5h6v13h-6zM6.5 3.5v13"/><path d="M12.5 10h5M15 7.5v5"/>',
    rowDel: '<path d="M3.5 4.5h13v6h-13zM3.5 7.5h13"/><path d="M7.5 15h5"/>',
    colDel: '<path d="M3.5 3.5h6v13h-6zM6.5 3.5v13"/><path d="M12.5 10h5"/>',
    header: '<path d="M3.5 4.5h13v11h-13z"/><path d="M3.5 4.5h13v3.5h-13z" fill="currentColor" opacity=".45"/>',
    // Align text vertically (PowerPoint's Align Text): the box's top and bottom faint, the lines of text where they sit.
    vTop: '<path d="M3.5 3.5h13M3.5 16.5h13" opacity=".4"/><path d="M6 6.5h8M6 9.5h8"/>',
    vMiddle: '<path d="M3.5 3.5h13M3.5 16.5h13" opacity=".4"/><path d="M6 8.5h8M6 11.5h8"/>',
    vBottom: '<path d="M3.5 3.5h13M3.5 16.5h13" opacity=".4"/><path d="M6 10.5h8M6 13.5h8"/>',
    // Text direction: an A on its side with the way it reads; Columns: lines in two columns.
    textDir: '<path d="M4 6l8 2.5L4 11M6.5 7v3"/><path d="M15.5 4v12M13.5 14l2 2 2-2"/>',
    textCols: '<path d="M3.5 5h5M3.5 8h5M3.5 11h5M3.5 14h3.5M11.5 5h5M11.5 8h5M11.5 11h5M11.5 14h3"/>',
    // A chart: three bars on a base line.
    chart: '<path d="M3 16.5h14"/><path d="M5 16.5v-6h2.5v6M8.75 16.5v-10h2.5v10M12.5 16.5v-4h2.5v4"/>',
    theme: '<path d="M10 3.5a6.5 6.5 0 1 0 0 13c1 0 1.5-.6 1.5-1.4 0-.9-.8-1.3-.8-2.1 0-.8.7-1.3 1.6-1.3h1.6c1.6 0 2.6-1.2 2.6-2.8C16.5 5.6 13.6 3.5 10 3.5z"/><circle cx="6.8" cy="9" r=".9"/><circle cx="9" cy="6.4" r=".9"/><circle cx="12.4" cy="6.8" r=".9"/>',
  };
  const svg = (name) => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${I[name] || (/^shape-/.test(name) && window.SlideShapes && window.SlideShapes.icon ? window.SlideShapes.icon(name.slice(6)) : "")}</svg>`;

  let host, ui = {}, lastKind = "";
  // The faint outlines a tool shows while pointed at, taken away when the pointer leaves it (tools/arrange.js).
  const unpreview = () => window.SlideArrangeTools && window.SlideArrangeTools.unpreview();

  // A tool: { id, name, keys, icon, run, enabled, on, tip }. Its button says its name (or its tip,
  // a longer hover text) and keys on hovering.
  function toolButton(tool) {
    // A tool that is not a button (the size box, editor/text.js): its own element, found by its id.
    if (tool.widget) { const own = tool.widget(); own.dataset.tool = tool.id; own.title = own.title || tool.name; return own; }
    const made = document.createElement("button");
    made.type = "button";
    made.className = "tb";
    made.dataset.tool = tool.id;
    made.title = (tool.tip || tool.name) + (tool.keys ? ` (${tool.keys})` : "");
    made.setAttribute("aria-label", tool.name);
    made.innerHTML = svg(tool.icon);
    if (tool.text) made.append(Object.assign(document.createElement("span"), { textContent: tool.text }));
    made.disabled = tool.enabled === false;
    if (tool.on) made.classList.add("on");
    if (typeof tool.on === "boolean") made.setAttribute("aria-pressed", String(tool.on)); // (a toggle says whether it is on)
    made.addEventListener("mousedown", (event) => event.preventDefault()); // the text cursor stays where it is
    // A tool still to come (menubar.js says how they look): greyed with a SOON stamp; a click says what it will do.
    if (tool.soon) {
      made.classList.add("soon");
      made.title = `${tool.name}: coming soon. ${tool.soon}`;
      made.setAttribute("aria-label", `${tool.name}, coming soon: ${tool.soon}`);
      made.append(Object.assign(document.createElement("span"), { className: "soon-tag", textContent: "Soon" }));
      made.addEventListener("click", (event) => { event.stopPropagation(); closeMenu(); host.toast(`${tool.name}: coming soon. ${tool.soon}`); });
      return made;
    }
    // The row is kept when it would look the same (fill): a click runs the tool as it is now, for what is selected now.
    // (A tool whose menu is open closes it on a second click, as a ▾ does.)
    if (/^(choice|colour)$/.test(tool.type)) { made.setAttribute("aria-haspopup", "menu"); made.setAttribute("aria-expanded", "false"); }
    made.addEventListener("click", (event) => {
      event.stopPropagation();
      const again = menuOpener() === made;
      closeMenu();
      if (!again) ((ui.liveTools && ui.liveTools.get(tool.id)) || tool).run(made);
    });
    // A tool that moves things shows where they will land while the pointer or the focus is on it.
    if (tool.preview) {
      const show = () => { const now = (ui.liveTools && ui.liveTools.get(tool.id)) || tool; if (now.preview && !made.disabled) now.preview(); };
      made.addEventListener("pointerenter", show);
      made.addEventListener("focus", show);
      made.addEventListener("pointerleave", unpreview);
      made.addEventListener("blur", unpreview);
    }
    return made;
  }

  // ---------------------------------------------------------------- menus (core/menu.js, the one menu)
  // The row's class names on the one menu's parts, kept for the checks that find them so.
  const NAMES = { menu: "edit-ui tb-menu", head: "tb-menu-head", tick: "tb-check", preview: "tb-preview", aside: "tb-aside", named: "tb-named", card: "tb-card", tool: false };
  let held = null, rows = null; // the row's open menu (its handle); choices side by side (openRows), a small form
  function closeMenu() {
    unpreview();
    if (held) held.close();
    held = null;
    if (rows) { rows.remove(); rows = null; }
  }
  const menuOpener = () => (held && window.SlideMenu.anchor()) || (rows && rows.opener) || null;
  // A line drawn as a weight or dash menu's entry shows it (Google Slides' previews): {width (px), dash ("", dash, dot,
  // double, none)}.
  function lineSample({ width = 2, dash = "" }) {
    const w = Math.min(8, Math.max(1, width));
    const look = dash === "dash" ? ` stroke-dasharray="${w * 3} ${w * 2}"` : dash === "dot" ? ` stroke-dasharray="0 ${w * 2}" stroke-linecap="round"` : "";
    const lines = dash === "none" ? "" : dash === "double" ? `<line x1="2" y1="4" x2="46" y2="4" stroke-width="1.5"/><line x1="2" y1="10" x2="46" y2="10" stroke-width="1.5"/>`
      : `<line x1="2" y1="7" x2="46" y2="7" stroke-width="${w}"${look}/>`;
    return `<svg class="tb-sample sd-sample" viewBox="0 0 48 14" width="48" height="14" aria-hidden="true" style="stroke:currentColor; fill:none">${lines}</svg>`;
  }
  // A menu's entry as the one menu draws it: its icon by name, a swatch by its classes (editor.css .tb-swatch), a weight or
  // dash drawn. The one adapter from a tool's entries to a menu's rows: the menu bar's and the right-click menus' too
  // (menubar.js rowsOf).
  const rowOf = (e) => (!e || e === "-" || e.heading ? e : { ...e, icon: e.icon ? svg(e.icon) : "", swatch: undefined,
    swatchClass: e.swatch !== undefined ? "tb-swatch " + e.swatch : undefined, sample: e.sample ? lineSample(e.sample) : undefined });
  // A dropdown under its button (a tool's choices, New slide ▾, a panel's tile): entries as rowOf takes them, each run().
  // A ▾ pressed again while its menu is open closes it.
  function openMenu(anchor, entries, how = {}) {
    if (rows) { rows.remove(); rows = null; }
    const list = entries.filter(Boolean).map((e) => (e === "-" || e.heading ? e : { ...rowOf(e), run: e.run && (() => e.run()) }));
    held = window.SlideMenu.open(anchor, list, { names: NAMES, focus: true, columns: how.columns, unpreview,
      soon: (e) => host.toast(`${e.label}: coming soon. ${e.soon}`), closed: () => { held = null; } });
    return held;
  }
  // Choices set side by side: a row each, its name left and its few parts in one control right, the one that holds
  // tinted (the entries' row and part, their tip each part's tooltip). It stays open while they are set. `choices`
  // gives the entries as they stand now, or nothing when there is no more to choose for. (A small form, not a list of
  // commands: placed and closed as a menu is, with its own keys across and down.)
  function openRows(anchor, name, choices) {
    if (rows && rows.opener === anchor) { closeMenu(); return; }
    closeMenu();
    const mine = rows = host.el("div", { className: "edit-ui tb-menu tb-rows" });
    rows.setAttribute("role", "dialog");
    rows.setAttribute("aria-label", name);
    const fill = () => {
      const entries = (choices() || []).filter((entry) => entry && entry !== "-");
      if (!entries.length) { closeMenu(); return; }
      mine.replaceChildren(...[...new Set(entries.map((entry) => entry.row))].map((row) => {
        const parts = host.el("div", { className: "tb-parts", role: "radiogroup", ariaLabel: row });
        for (const entry of entries.filter((e) => e.row === row)) {
          const b = host.el("button", { type: "button", className: entry.on ? "on" : "", title: entry.tip || "" }, entry.part);
          b.setAttribute("role", "radio");
          b.setAttribute("aria-checked", String(!!entry.on));
          b.dataset.item = entry.id;
          b.addEventListener("mousedown", (event) => event.preventDefault());
          b.addEventListener("click", (event) => {
            event.stopPropagation();
            entry.run();
            if (rows !== mine) return;
            fill();
            const again = mine.querySelector(`[data-item="${entry.id}"]`);
            if (again) again.focus({ preventScroll: true });
          });
          parts.append(b);
        }
        return host.el("div", { className: "tb-row" }, host.el("span", {}, row), parts);
      }));
    };
    fill();
    if (rows !== mine) return;
    document.body.append(mine);
    window.SlideMenu.place(mine, anchor);
    if (anchor instanceof Element) { mine.opener = anchor; window.SlideCore.opened(anchor, mine); }
    (mine.querySelector("button.on") || mine.querySelector("button")).focus({ preventScroll: true });
    mine.addEventListener("keydown", (event) => {
      const at = document.activeElement, all = [...mine.querySelectorAll(".tb-parts")], r = all.indexOf(at.parentElement), k = r < 0 ? 0 : [...all[r].children].indexOf(at);
      if (event.key === "Escape") { closeMenu(); anchor.focus(); }
      else if (event.key === "ArrowRight" || event.key === "ArrowLeft") { const n = all[r].children.length; all[r].children[(k + (event.key === "ArrowRight" ? 1 : n - 1)) % n].focus(); }
      else if (event.key === "ArrowDown" || event.key === "ArrowUp") all[(r + (event.key === "ArrowDown" ? 1 : all.length - 1)) % all.length].children[k].focus();
      else return;
      event.preventDefault();
      event.stopPropagation();
    });
  }

  // ---------------------------------------------------------------- what is selected
  const T = () => window.SlideSource.THINGS; // (slidetext.js, loaded after this file: asked when used)
  // What the row is for: the one tools rule (tools.js) reads it from the selected thing's type and the groups it sits in.
  // kindOf: a context (slide, multi, handout) or the nearest type (typing in a table's cell: text); typesNow: the whole
  // chain, nearest first (a cell's text: text, then table; a picture in a group: picture, then group).
  const kindOf = () => window.SlideTools.selection(host).kind;
  const typesNow = () => { const now = window.SlideTools.selection(host); return now.chain.length ? now.chain.map((x) => x.type) : [now.kind]; };
  // The types whose tools are the text's: text (a display formula's line among it: its own tools are in its popup,
  // editor/maths.js: Benjamin via RELAY, 2026-12-04); a contents list; a thing of no type (an element in no wrapper).
  const TEXT_TYPES = ["text", "contents", "other"];
  const isText = (kind) => TEXT_TYPES.includes(typeof kind === "string" ? kind : kind && kind.kind);

  // ---------------------------------------------------------------- changes, all through the editor's model
  const classOf = (el, list) => list.find((name) => name && el.classList.contains(name)) || "";
  // (A class of formatting goes on what a thing shows, inside its wrapper: THINGS.inner.)
  function setClass(el, list, name) {
    el = T().inner(el);
    for (const target of [el, host.liveOf(el)]) {
      if (!target) continue;
      target.classList.remove(...list.filter(Boolean));
      if (name) target.classList.add(name);
      if (!target.classList.length) target.removeAttribute("class");
    }
  }
  function changed(again) { host.commit(again); host.place(); host.refresh(); }
  // Asked in the page (ask.js), not the browser's prompt box; resolves to the answer, trimmed, or null.
  const ask = (question, now) => window.SlideAsk.text(question, now || "");
  function attribute(name, value, on) { attributes([[name, value]], on); }
  // Several attributes set (null or false: taken away) as one step.
  function attributes(pairs, on) {
    const el = on || host.selected;
    for (const [name, value] of pairs) {
      // (each on its side: the thing's own on the wrapper, what it shows inside; slidetext.js THINGS.sideOf, format/rules)
      const side = T().sideOf(el, name);
      for (const target of [side, host.liveOf(side)]) {
        if (!target) continue;
        if (value === null || value === false) target.removeAttribute(name); else target.setAttribute(name, value === true ? "" : value);
      }
    }
    host.commit(true);
    host.reselect(el);
  }

  // The one colour picker (core/colour.js) for a setting kept as a role name, "none", #rrggbb or nothing (the default):
  // `now` the setting as the file has it, `write(setting)` with null for the default; one call, one step for Ctrl+Z.
  // From a menu (no button to stand under): under the row's button `tool`, or at the top of the slide.
  function pickColour(anchor, { title, now, none, defaultLabel = "Default", roles, tool, write, extras }) {
    if (!window.SlideColour) return;
    const value = now === null ? null : !now ? { kind: "default" } : now === "none" ? { kind: "none" } : /^#/.test(now) ? { kind: "hex", hex: now } : { kind: "role", role: now };
    let near = null;
    if (!anchor || !anchor.getBoundingClientRect || !anchor.getBoundingClientRect().width) {
      const own = tool && document.querySelector(`.tb-context [data-tool="${tool}"]`), slide = host.slideShown && host.slideShown();
      near = own && own.getBoundingClientRect().width ? own.getBoundingClientRect() : slide ? slide.getBoundingClientRect() : null;
    }
    window.SlideColour.open(anchor, { title, value, near, defaultLabel, noneLabel: none || false, roles, extras,
      pick: (v) => write(v.kind === "default" ? null : v.kind === "none" ? "none" : v.kind === "role" ? v.role : v.hex) });
  }

  // ---------------------------------------------------------------- the contexts
  // Coming soon (menubar.js): shown unless Preferences → Editor → Coming soon is off.
  const soonOk = (tool) => !tool.soon || window.SlideCore.pref("editor.soon", true) !== false;
  // Insert and Layout, in the row whatever is selected (Benjamin, 2026-12-02: out of the bar, as
  // PowerPoint keeps them in its ribbon). Insert: the common things as buttons, everything in its
  // menu (Video, Quote, Link, a new slide too); Layout: the layouts used most as small schematics,
  // every layout as pictures of this slide in the gallery (their tools: tools/insert.js, tools/slide.js).
  // A tool's state where it acts on the slide only (the tool files' Insert tools, Layout, Equation).
  const onSlide = (c) => ({ enabled: c.host.focus() === "slide" });
  const INSERT_ROW = ["ins-text", "ins-picture", "ins-shape", "ins-line", "ins-table", "ins-maths", "ins-code"];
  // Whether a text box's look may be set on it (tools/box.js; the right-click menu asks too, contextmenu.js).
  const boxCan = (el = host && host.selected) => !!el && isText(kindOf()) && !!host.textThing(el);
  // ---------------------------------------------------------------- the row's tools, in the registry (tools.js)
  // Each defined once, in its type's file (editor/tools/); KINDS below says which a kind of thing has, in their order
  // (the Format panel's), GROUPS how the row groups them. state(c) null: not for this one now (a list's levels outside
  // a list). The helpers several types' tools share:
  const tagOf = (c) => (c.el ? T().inner(c.el).localName : "");
  const tableChange = (how) => (c) => window.SlideDraw.tableChange(c.host, how);
  const isLine = (c) => c.kind === "line";
  // Each type's tools (and each context's: tools.js CONTEXTS), in groups as the row shows them: [name, how much it is used
  // (a group used less folds first), its tools' ids, more]. The one list per type: the row, the Format panel and Format
  // menu show a selection's types' lists folded in this order (the one tools rule, tools.js fold), KINDS below is made
  // from it, and the floating toolbar (FLOAT) picks a few of them.
  const ARRANGE = ["stack-size", "forward", "backward", "duplicate", "reset-place", "delete", "format-options"];
  const TEXT_GROUPS = [["Style", 5, ["text-style", "font-family", "bold", "italic", "underline", "strike", "link", "inline-maths", "cite"]],
    ["Paragraph", 4, ["bullets", "numbered", "list-marks", "level-out", "level-in", "align-left", "align-center", "align-right", "valign"]],
    ["Box", 1, ["box-fill", "box-stroke", "box-width", "box-dash", "box-radius", "box-pad", "spacing", "box-block", "text-direction", "text-columns", "shadow", "soft-edge"], { bare: true }],
    ["Size", 3, ["smaller", "size", "larger", "box-fit"]], ["Colour", 2, ["colour", "text-highlight"]], ["Clear", 1, ["clear"]],
    // (Arrange, the first to fold, is its icon and ▾ alone when folded, as Box is: the room the Text style box takes,
    // given back, so Size and Box stay open at the widths they did before it: 2026-12-09.)
    ["Arrange", 0, ARRANGE, { bare: true }]];
  const GROUPS = {
    slide: [["Slide", 2, ["theme-panel", "background", "columns-top", "columns-flow", "transition"]], ["This place", 2, ["hide"]]],
    ...Object.fromEntries(TEXT_TYPES.map((type) => [type, TEXT_GROUPS])),
    picture: [["Picture", 4, ["crop", "fit", "picture-corners", "replace"]], ["Details", 3, ["alt", "shrink", "reset-size"]], ["Effects", 2, ["shadow", "soft-edge"]], ["Arrange", 0, ARRANGE]],
    chart: [["Chart", 4, ["chart-data"]], ["Arrange", 0, ARRANGE]],
    qr: [["QR code", 4, ["qr-address", "qr-dark", "qr-light", "qr-caption", "qr-open"]], ["Arrange", 0, ARRANGE]],
    group: [["Group", 4, ["ungroup", "fit-text"]], ["Arrange", 0, ARRANGE]],
    video: [["Playback", 4, ["start", "end", "autoplay", "muted", "loop"]], ["Source", 3, ["replace-video", "poster"]], ["Arrange", 0, ARRANGE]],
    audio: [["Playback", 4, ["audio-start", "audio-loop"]], ["Arrange", 0, ARRANGE]],
    code: [["Code", 5, ["language", "code-colours", "line-numbers", "highlight", "code-reset"]], ["Size", 3, ["smaller", "larger"]], ["Arrange", 0, ARRANGE]],
    shape: [["Draw", 5, ["shape-fill", "shape-gradient", "shape-picture", "shape-stroke", "shape-width", "shape-dash", "shape-corners"]], ["Effects", 2, ["shadow", "soft-edge"]], ["Shape", 4, ["shape-text", "shape-kind", "crop"]], ["Text", 3, ["font-family", "valign"]], ["Arrange", 0, ARRANGE]],
    line: [["Draw", 5, ["shape-stroke", "shape-width", "shape-dash", "line-ends"]], ["Text", 4, ["shape-text"]], ["Arrange", 0, ARRANGE]],
    multi: [["Align", 3, ["a-left", "a-center", "a-right", "a-top", "a-middle", "a-bottom"]], ["Distribute", 2, ["spread-x", "spread-y"]], ["Arrange", 2, ["tidy", "column", "row", "group"]], ["Delete", 4, ["delete"]]],
    table: [["Style", 4, ["bold", "italic"]], ["Rows & columns", 5, ["row-above", "row-below", "col-left", "col-right", "row-delete", "col-delete"]], ["Table", 3, ["table-header", "table-stripes", "table-look"]],
      ["Column", 2, ["align-left", "align-center", "align-right"]], ["Cells", 2, ["cell-text", "cell-fill", "cell-border", "cell-sides", "cell-width", "cell-dash", "valign", "merge-cells", "split-cell", "cols-even", "rows-even"]], ["Size", 1, ["smaller", "larger"]],
      ["Words", 0, ["underline", "strike", "text-highlight", "text-style"]], ["Arrange", 0, ARRANGE]], // (Words: with cells selected, tools/text.js cellsPicked; the first group to fold)
    // (Typing in a table's cell is no kind of its own: its text is text, then the table's groups follow, folded: tools.js.)
    // The Slide notes' row: the notes strip's own tools (manuscript.js).
    handout: [["Text", 4, ["notes-heading", "notes-bold", "notes-italic", "notes-link", "notes-quote"]], ["Lists", 3, ["notes-bullets", "notes-numbered"]],
      ["Maths & figures", 2, ["notes-maths", "notes-display", "notes-figure"]], ["Boxes", 1, ["notes-box"]], ["View", 0, ["notes-speaker"]]],
  };
  const KINDS = Object.fromEntries(Object.entries(GROUPS).map(([kind, groups]) => [kind, groups.flatMap((g) => g[2])]));
  window.SlideTools.groups(GROUPS); // (held to the rule by SlideTools.problems: every type has its groups, and only types)
  // One's own arrangement of a kind's row (View → Customize toolbars…, customize.js; core/bar.js SlideArrange), the
  // preference "bars.row.<kind>", a kind whose groups are another's (a contents list's: the text's) sharing its name.
  // Its sections stand for the groups: each takes the name and fold of the default group its first tool came from
  // (a section of tools from no group: "More", folded early). Only the row reads it: the Format panel and menu, the
  // right-click menu and the docs keep the defaults, so a tool taken off the row is still there.
  const rowName = (type) => "row." + Object.keys(GROUPS).find((k) => GROUPS[k] === GROUPS[type]);
  const rowDefaults = (type) => (GROUPS[type] || []).map((g) => [...g[2]]);
  function arrangedGroups(type) {
    const groups = GROUPS[type];
    if (!groups || !window.SlideArrange || !window.SlideArrange.mine(rowName(type))) return groups;
    const home = new Map(groups.flatMap((g) => g[2].map((id) => [id, g])));
    return window.SlideArrange.apply(rowName(type), rowDefaults(type)).map((ids) => {
      const g = ids.map((id) => home.get(id)).find(Boolean) || ["More", 1, ids];
      return [g[0], g[1], ids, g[3]];
    });
  }
  // A selection's groups: each of its types' in turn, nearest first, folded (tools.js fold); `own`: the row's, as one
  // arranged it.
  const groupsFor = (types, own) => window.SlideTools.fold(types, (type) => (own ? arrangedGroups(type) : GROUPS[type]), (type) => kindSaid(type));
  // Each tool the row shows names the types it serves (tools.js dump, the docs, problems), once the tool files have
  // registered (build); a tool that names its own (the Slide notes' row) keeps them.
  function kindsOfTools() {
    for (const def of window.SlideTools.all()) {
      const kinds = Object.keys(KINDS).filter((k) => k !== "other" && KINDS[k].includes(def.id));
      if (kinds.length && !def.kinds) def.kinds = kinds;
    }
  }
  // A registered tool as the row draws it, for what is selected now (ctx `c`); null where it does not apply.
  function asTool(def, c) {
    const s = def && window.SlideTools.state(def, c);
    if (!s) return null;
    const shown = s.value === undefined || s.value === "" ? def.name : `${def.name}: ${s.value}`;
    return { id: def.id, label: def.name, value: s.value, name: shown, tip: s.tip || (s.why ? `${def.name}. ${s.why}` : def.tip), keys: window.SlideTools.keys(def),
      icon: typeof def.icon === "function" ? def.icon(s) : def.icon, text: typeof def.text === "function" ? def.text(s) : def.text, on: s.on, enabled: s.enabled, soon: s.soon,
      run: (b) => def.run(c, b), preview: def.preview && (() => def.preview(c)), widget: def.widget && (() => def.widget(c)) };
  }
  // The tools for a selection's types (typesNow: what is selected now), in the row's order; null ones left out.
  function contextTools(types = typesNow(), own = false) {
    const c = { ...window.SlideTools.ctx(), kind: types[0] };
    return groupsFor(types, own).flatMap((g) => g[2]).map((id) => asTool(window.SlideTools.get(id), c)).filter(Boolean);
  }
  // Insert and Layout lead every row but Lecture notes' and the code's.
  // Insert and Layout lead only the slide's own row (nothing chosen, or its background clicked): they act on
  // the slide (Benjamin, 2026-12-02); with something chosen the whole Insert menu is on the right-click menu and Alt+N.
  // Since the familiar layout Insert leads every row but Lecture notes', as
  // Google Slides keeps its inserting tools; Layout leads only the slide's own row.
  const leads = (kind) => kind !== "handout";
  // Each kind as the row's label says it: a type by its label in format/rules (several things: "3 things"); a chain says
  // where the nearest sits ("Text in a table", "Picture in a group").
  const CONTEXT_SAID = { slide: "Slide", other: "Element", multi: "Several things", handout: "Slide notes" };
  const kindSaid = (kind) => CONTEXT_SAID[kind] || ((((window.SLIDE_RULES || {}).things || {}).types || {})[kind] || {}).label || "";
  // A parent's folded tools (tools.js fold) under the icon of what it is: a table's, a group's (its layers).
  const PARENT_ICON = { table: "table", group: "layers", shape: "shape", chart: "chart", text: "font" };
  const chainSaid = (types) => [kindSaid(types[0]), ...types.slice(1).map((type) => "in a " + kindSaid(type).toLowerCase())].join(" ");

  function groupsOf(types, tools) {
    const kind = types[0], byId = new Map(tools.map((tool) => [tool.id, tool]));
    const out = groupsFor(types, true).map(([name, use, ids, more]) => ({ name, use, tools: ids.map((id) => byId.get(id)).filter(Boolean), ...(more || {}) }))
      .filter((group) => group.tools.length);
    if (!leads(kind)) return out;
    // Insert: `steps` are how many of its buttons show as the row narrows, then the group is its
    // one button (`own`: Insert's full menu); it folds before any other group (use below 0) and is
    // never put under "…" (keep). When open, its own button stands last as the ▾ for the rest.
    // Layout is one "Layout ▾" button (always folded).
    const c = window.SlideTools.ctx(), tool = (id) => asTool(window.SlideTools.get(id), c);
    return [
      { name: "Insert", use: -1, keep: true, lead: true, own: tool("insert"), tools: INSERT_ROW.map(tool), steps: [7, 4] },
      kind === "slide" && { name: "Layout", use: -2, keep: true, lead: true, own: tool("layout"), tools: [], folded: true },
      ...out,
    ].filter(Boolean);
  }
  // A tool as a menu entry, as it is now (the row may have been kept from an earlier selection: fill).
  const asEntry = (given, b) => { const tool = (ui.liveTools && ui.liveTools.get(given.id)) || given; return { id: tool.id, label: tool.name, keys: tool.keys, icon: tool.icon, on: tool.on, enabled: tool.enabled, soon: tool.soon, run: () => tool.run(b), preview: tool.preview }; };

  // The context zone shows as many tools as its row has room for. When they do not all fit,
  // first the group names go, then the groups used least fold, from the end, each into one
  // button named after the group that opens its tools; only if that is not enough do whole
  // groups go under "…". Laid out again when the window changes size.
  function fill(types) {
    const kind = types.join(" ");
    const groups = groupsOf(types, contextTools(types, true).filter(Boolean).filter(soonOk));
    const label = kind === "multi" ? `${host.also.length + 1} things` : chainSaid(types);
    // Nothing redrawn when the row would look the same (a click on the slide's background again,
    // or another element of the same kind in the same state): no flicker; the buttons find the
    // tools as they are now by id (toolButton, asEntry).
    const all = groups.flatMap((group) => [...group.tools, ...(group.own ? [group.own] : [])]);
    ui.liveTools = new Map(all.map((tool) => [tool.id, tool]));
    const row0 = ui.context.parentElement;
    const signature = [kind, label, row0 ? row0.clientWidth : 0, ...groups.map((group) => group.name + ":" + [...group.tools, group.own].filter(Boolean)
      .map((t) => [t.id, t.on ? 1 : 0, t.enabled === false ? 0 : 1, t.name, t.tip || "", t.text || "", t.icon].join("~")).join(","))].join("|");
    if (signature === ui.signature && ui.context.childElementCount) return;
    ui.signature = signature;
    const how = groups.map((group) => (group.folded ? "folded" : "open")); // open, a step (a number of buttons), folded, or under "…"
    const draw = (named) => {
      ui.context.textContent = "";
      ui.context.classList.toggle("tb-unnamed", !named);
      const hidden = [];
      // No labels over the groups (INSERT, SLIDE, THIS PLACE went with the familiar layout): a thin rule
      // between groups, as Google Slides and PowerPoint's simplified ribbon have; the kind is said to
      // screen readers by the row's label.
      ui.context.setAttribute("aria-label", label ? `Tools for what is selected: ${label}` : "Tools");
      groups.forEach((group, g) => {
        if (how[g] === "more") { hidden.push(...group.tools); return; }
        const box = host.el("span", { className: "tb-group" + (group.lead ? " tb-lead" : "") });
        box.dataset.group = group.name;
        if (/^(folded|tiny)$/.test(how[g]) && group.own) {
          // "tiny": its icon and ▾ only, the last step before the selection's own tools go under "…".
          const fold = toolButton(how[g] === "tiny" ? { ...group.own, text: "" } : group.own);
          fold.classList.add("tb-fold");
          fold.setAttribute("aria-haspopup", "true");
          box.append(fold);
        } else if (how[g] === "folded") {
          const fold = toolButton({ id: "group-" + group.name.toLowerCase().replace(/[^a-z]+/g, "-"), name: `${group.name}: ${group.tools.map((t) => t.label || t.name).join(", ")}`,
            icon: (group.parent && PARENT_ICON[group.parent]) || group.tools[0].icon, text: group.bare ? "" : group.name, run: (b) => openMenu(b, group.tools.map((tool) => asEntry(tool, b))) });
          fold.classList.add("tb-fold");
          fold.dataset.holds = group.tools.map((t) => t.id).join(" ");
          box.append(fold);
        } else {
          box.append(...group.tools.slice(0, typeof how[g] === "number" ? how[g] : group.tools.length).map(toolButton));
          if (group.own) {
            // The ▾ for the rest: Insert's whole menu, or every layout.
            const rest = toolButton({ ...group.own, text: "" });
            rest.classList.add("tb-rest");
            rest.setAttribute("aria-haspopup", "true");
            box.append(rest);
          }
        }
        ui.context.append(box);
      });
      if (hidden.length) {
        const more = toolButton({ id: "more", name: "More for this", icon: "more", run: (b) => openMenu(b, hidden.map((tool) => asEntry(tool, b))) });
        more.dataset.holds = hidden.map((t) => t.id).join(" ");
        ui.context.append(more);
      }
    };
    const row = ui.context.parentElement;
    // The room is the row's less what stands beside the zone (the row's start: Search, Undo, Redo, New slide), not the
    // whole row: at 800 px the zone, which shrinks and hides what overflows, cut its last groups off (review item 23).
    const room = () => {
      // (Measured exactly: the row's padding, and each other child's margins with its width.)
      const look = getComputedStyle(row), gap = parseFloat(look.columnGap) || 0, others = [...row.children].filter((kid) => kid !== ui.context && kid.offsetParent);
      const inner = row.clientWidth - (parseFloat(look.paddingLeft) || 0) - (parseFloat(look.paddingRight) || 0);
      const zone = getComputedStyle(ui.context), own = (parseFloat(zone.marginLeft) || 0) + (parseFloat(zone.marginRight) || 0);
      const free = inner - own - others.reduce((sum, kid) => { const s = getComputedStyle(kid); return sum + kid.getBoundingClientRect().width + (parseFloat(s.marginLeft) || 0) + (parseFloat(s.marginRight) || 0) + gap; }, 0) - 8;
      // (A phone's row scrolls sideways, phone.css: the zone may run past the screen's edge, folded to a button a group.)
      return document.documentElement.classList.contains("ws-phone") ? Math.max(free, Math.round(row.clientWidth * 1.4)) : free;
    };
    const fits = () => !row || !row.clientWidth || ui.context.scrollWidth <= room();
    draw(true);
    if (!fits()) {
      draw(false);
      // The least used first, and of those the one furthest along; a group with steps narrows step by step first.
      const order = groups.map((group, g) => g).sort((a, b) => groups[a].use - groups[b].use || b - a);
      let small = false;
      for (const g of order) {
        // Once Insert and Layout are folded, they go down to their icons before the selection's own groups fold.
        if (!groups[g].lead && !small && groups.some((group) => group.own)) {
          small = true;
          if (fits()) break;
          groups.forEach((group, k) => { if (group.own) how[k] = "tiny"; });
          draw(false);
        }
        for (const n of (groups[g].steps || []).slice(1)) {
          if (fits()) break;
          if (n < groups[g].tools.length) { how[g] = n; draw(false); }
        }
        if (fits()) break;
        if (groups[g].tools.length < 2 && !groups[g].own) continue; // a fold of one tool is no narrower than the tool
        // (A fold no narrower than the group open, "Colour ▾" for its two buttons, is undone: it would cost room.)
        const was = how[g], before = ui.context.scrollWidth;
        how[g] = "folded";
        draw(false);
        if (ui.context.scrollWidth >= before) { how[g] = was; draw(false); }
      }
      for (const g of order) {
        if (fits()) break;
        if (groups[g].keep) continue; // Insert and Layout stay in the row
        how[g] = "more";
        draw(false);
      }
    }
    ui.context.dataset.kind = types[0];
    if (kind !== lastKind) {
      // The zone changes a little visibly, so that the change is noticed.
      ui.context.classList.remove("tb-changed");
      void ui.context.offsetWidth;
      ui.context.classList.add("tb-changed");
      lastKind = kind;
    }
  }

  // ---------------------------------------------------------------- the bar
  const LEAD = ["menu-search", "undo", "redo", "painter"];
  // A registered tool's button in a fixed place (the row's start, Slide notes): its name, tip, keys and icon from the
  // registry, run with what is selected when pressed; update() greys and lights it.
  function fixed(id, text) {
    const def = window.SlideTools.get(id);
    const made = toolButton({ id, name: def.name, tip: def.tip, keys: window.SlideTools.keys(def), icon: def.icon, text, run: (b) => def.run(window.SlideTools.ctx(), b) });
    ui.tools[id] = made;
    return made;
  }
  window.SlideTools.surface("rail", () => [{ id: "slide-notes", path: [] }]);
  // The row's start as a container: its defaults, and what is drawn for each id (New slide is its button and its ▾).
  const START = [LEAD, ["new-slide"]];
  function newSlideButtons() {
    const layouts = () => ((window.SLIDE_LOOKS || {}).layouts || []).filter((l) => l.name);
    const reuse = window.SlideTools.get("reuse-slides");
    const more = toolButton({ id: "new-slide-layout", name: "New slide in a layout, or slides from the library", icon: "", text: "▾", run: (b) => openMenu(b, [
      ...layouts().map((l) => { window.SlideOutline.starter(l.name); /* (drawn at once when chosen: outline.js quickNew) */ return { id: "new-" + l.name, label: l.label || l.name, run: () => window.SlideOutline.newSlide(l.name) }; }),
      "-", { id: reuse.id, label: reuse.name + "…", icon: reuse.icon, run: () => reuse.run(window.SlideTools.ctx(), b) }]) });
    more.setAttribute("aria-haspopup", "menu");
    more.classList.add("tb-split-more");
    const fresh = fixed("new-slide", "New slide");
    fresh.classList.add("tb-split");
    return host.el("span", { className: "tb-new" }, fresh, more);
  }
  let leadSaid = "", leadIds = [];
  function drawLead() {
    const secs = window.SlideArrange ? window.SlideArrange.apply("row.start", START) : START;
    const sign = JSON.stringify(secs);
    if (sign === leadSaid && ui.lead.childElementCount) return;
    leadSaid = sign;
    for (const id of leadIds) delete ui.tools[id]; // (the buttons of the last arrangement: update() lights only what shows)
    leadIds = secs.flat();
    const parts = [];
    secs.forEach((ids) => {
      const made = ids.map((id) => (id === "new-slide" ? (host.deck.name ? newSlideButtons() : null) : window.SlideTools.get(id) ? fixed(id) : null)).filter(Boolean);
      if (made.length) parts.push(...(parts.length ? [host.el("span", { className: "tb-sep" })] : []), ...made);
    });
    ui.lead.replaceChildren(...parts, host.el("span", { className: "tb-sep" }));
    if (ui.tools.painter) ui.tools.painter.addEventListener("dblclick", (event) => { event.preventDefault(); if (window.SlidePainter) window.SlidePainter.toggle(true); });
  }
  function build(given) {
    host = given;
    kindsOfTools();
    ui.tools = {};
    // The row's start, the same whatever is selected (as Google Slides' toolbar): Search the menus, Undo and Redo
    // (the one Undo: the slide's change or the list's, whichever came last), the format painter (a double click keeps
    // the brush: painter.js), New slide ▾. Registered tools (menubar.js), greyed and lit as the menus have them: update().
    // Its arrangement is one's own where there is one (the preference "bars.row.start": START, drawLead).
    ui.lead = host.el("div", { className: "tb-zone tb-start" });
    drawLead();
    // One's own arrangement changed (Customize toolbars…, the settings file, another window): the row drawn again.
    if (window.SlideCore.onPrefs) window.SlideCore.onPrefs(() => { drawLead(); ui.signature = ""; if (lastKind) update(); });
    // Slide notes (a toggle: pressed again, back to the slide), which the side panel's rail takes in (workspace.js, panel.js).
    ui.left = host.el("div", { className: "tb-zone tb-left" }, fixed("slide-notes", "Slide notes"));
    ui.context = host.el("div", { className: "tb-zone tb-context" });
    ui.context.setAttribute("aria-label", "Tools for what is selected");
    ui.right = host.el("div", { className: "tb-zone tb-right" });
    // A click elsewhere closes the side-by-side choices (a menu closes itself: core/menu.js).
    document.addEventListener("pointerdown", (event) => { if (rows && !rows.contains(event.target) && !(rows.opener && rows.opener.contains(event.target))) closeMenu(); }, true);
    // A double-click on a drawn shape or line edits its words, as in PowerPoint (a line's end handles keep theirs).
    document.addEventListener("dblclick", (event) => {
      const shown = event.target.closest && event.target.closest(".reveal svg.shape");
      const el = shown && host.sourceOf(shown);
      if (el && !window.SlideShapeTools.wordField()) { event.preventDefault(); window.SlideShapeTools.shapeText(el); } // (open already: by the second press, editor.js)
    });
    // The row is laid out again for its new width.
    let pending = 0;
    window.addEventListener("resize", () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { if (lastKind) update(); }); });
    return ui;
  }
  function update() {
    if (!host || !ui.context) return;
    const c = window.SlideTools.ctx();
    // (Before the menu bar has started, the workspace's commands are not there yet: the buttons as they were made.)
    if (c.ws) for (const [id, made] of Object.entries(ui.tools)) {
      const s = window.SlideTools.state(id, c);
      if (!s) continue;
      made.disabled = !s.enabled;
      if (s.on === undefined) continue;
      made.classList.toggle("on", !!s.on);
      made.setAttribute("aria-pressed", String(!!s.on));
    }
    // (With the code pane open the slide is edited as always: the code follows.)
    fill(typesNow());
    floatBar();
  }
  // ---------------------------------------------------------------- the floating toolbar
  // A few of the tools used most for what is chosen, just above it (below when there is no room),
  // never over it and always inside the slide's area; it hides while dragging and fades when the
  // pointer is far away. On by default for now (Preferences → Editor → Floating toolbar); the row
  // of tools stays as it is. Alt+F10 (editor.float-focus) moves the keys into it.
  // Area (areas.js) for a thing selected, not while typing in it; Size (Fit, Fill, Fixed) for one the layout places.
  const FLOAT = {
    // (font-family: an Aa button here, the row's box's list: layout.css)
    text: ["font-family", "bold", "italic", "underline", "smaller", "size", "larger", "colour", "link", "area", "stack-size"],
    picture: ["replace", "crop", "reset-place", "area", "stack-size"], audio: ["audio-start", "audio-loop"],
    video: ["replace-video", "poster", "autoplay", "reset-place", "area", "stack-size"], shape: ["shape-fill", "shape-stroke", "shape-text", "area"], line: ["shape-stroke", "shape-width", "line-ends"],
    multi: ["line-up", "distribute", "group", "area"], group: ["ungroup", "area"], qr: ["qr-address", "qr-open", "reset-place", "area", "stack-size"], table: ["bold", "italic", "row-below", "col-right", "area", "stack-size"], code: ["language", "smaller", "larger", "area", "stack-size"],
  };
  for (const type of TEXT_TYPES) FLOAT[type] = FLOAT.text; // (the nearest type's: a cell's text, the text's)
  // Where the row, the floating toolbar and the Format panel show each tool, by type (tools.js: surfaces); a type whose
  // groups are another's (an equation's, a contents list's: the text's) is said once, and so is a thing of no type.
  const kindsShown = () => Object.keys(KINDS).filter((k, n, all) => k !== "other" && all.findIndex((o) => GROUPS[o] === GROUPS[k]) === n);
  window.SlideTools.surface("row", () => [...LEAD, "new-slide", "reuse-slides"].map((id) => ({ id, path: ["Always there"] })).concat(kindsShown().flatMap((kind) => [
    ...(leads(kind) ? [...INSERT_ROW, "insert"] : []).map((id) => ({ id, path: [kindSaid(kind), "Insert"] })), ...(kind === "slide" ? [{ id: "layout", path: ["Slide", "Layout"] }] : []),
    ...GROUPS[kind].flatMap(([name, , ids]) => ids.map((id) => ({ id, path: [kindSaid(kind), name] })))])));
  window.SlideTools.surface("float", () => kindsShown().flatMap((kind) => (FLOAT[kind] || []).map((id) => ({ id, path: [kindSaid(kind)] }))));
  window.SlideTools.surface("panel", () => kindsShown().flatMap((kind) => KINDS[kind].filter((id) => id !== "format-options").map((id) => ({ id, path: ["Format options", kindSaid(kind)] }))));
  function floatTools(types) {
    const c = { ...window.SlideTools.ctx(), kind: types[0] };
    return (FLOAT[types[0]] || []).map((id) => asTool(window.SlideTools.get(id), c)).filter((tool) => tool && soonOk(tool));
  }
  function floatBar() {
    if (!ui.float) {
      ui.float = host.el("div", { className: "edit-ui edit-float", hidden: true });
      ui.float.setAttribute("role", "toolbar");
      ui.float.setAttribute("aria-label", "Tools for what is selected, beside it");
      // Left and right go from button to button, Esc gives the keys back to the slide.
      ui.float.addEventListener("keydown", (event) => {
        const buttons = [...ui.float.querySelectorAll("button:not(:disabled)")], k = buttons.indexOf(document.activeElement);
        if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); const next = buttons[(k + (event.key === "ArrowRight" ? 1 : -1) + buttons.length) % buttons.length]; if (next) next.focus(); }
        else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); document.activeElement.blur(); if (host.editing) host.editing.live.focus({ preventScroll: true }); }
      });
      document.addEventListener("pointermove", (event) => {
        if (ui.float.hidden) return;
        const f = ui.float.getBoundingClientRect(), dx = Math.max(f.left - event.clientX, 0, event.clientX - f.right), dy = Math.max(f.top - event.clientY, 0, event.clientY - f.bottom);
        ui.float.classList.toggle("far", Math.hypot(dx, dy) > 180);
      }, { passive: true });
      window.addEventListener("resize", () => placeFloat());
      // A theme switched in place (SlideDeck.retheme) moves what is on the slide, at once and again as its fonts
      // come in: the free spot is picked anew each time, as after any other change.
      // (Also while typing: the side kept so as not to jump as the text grows is chosen again.)
      document.addEventListener("deck-themed", () => {
        const again = () => placeFloat(true);
        again();
        requestAnimationFrame(again); // (after the selection's frame is placed again over the new look)
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(again);
      });
      document.body.append(ui.float);
    }
    const types = typesNow(), kind = types.join(" ");
    const on = window.SlideCore.pref("editor.float", true) !== false;
    const tools = on && host.selected && host.focus() !== "handout" && !host.coding && !window.SlideShapeTools.wordField() ? floatTools(types) : []; // (a shape's words typed: their own bar)
    if (!tools.length) { ui.float.hidden = true; ui.floatSig = ""; return; }
    const signature = [kind, ...tools.map((t) => [t.id, t.on ? 1 : 0, t.enabled === false ? 0 : 1, t.text || "", t.name].join("~"))].join("|");
    if (signature !== ui.floatSig) {
      ui.floatSig = signature;
      ui.float.replaceChildren(...tools.map((tool) => { const b = toolButton(tool); b.addEventListener("click", () => { if (!ui.liveTools || !ui.liveTools.get(tool.id)) { /* (its own: run by toolButton) */ } }); return b; }));
    }
    ui.float.hidden = false;
    placeFloat();
  }
  // `anew`: the side chosen again even while typing (after a change of theme).
  function placeFloat(anew) {
    if (anew === true) ui.floatSide = null;
    if (!ui.float || ui.float.hidden || !host.selected) return;
    const shown = [host.selected, ...host.also].map(host.liveOf).filter(Boolean).map((one) => one.getBoundingClientRect());
    // The Auto / Manual badge under the selection is part of it: the bar never covers it.
    // (Beside the thing, pillPlace, it takes the place to its right: the bar may stand there over it.)
    const badge = document.querySelector(".edit-mode"), beside = !!badge && badge.offsetParent && badge.classList.contains("beside") ? badge.getBoundingClientRect() : null;
    if (shown.length && badge && badge.offsetParent && !badge.hidden && !beside) shown.push(badge.getBoundingClientRect());
    // So is the turn handle above the frame (and the angle said over it while turning).
    const knob = document.querySelector(".edit-box:not(.also) .edit-rotate");
    if (shown.length && knob && knob.offsetParent) shown.push(knob.getBoundingClientRect());
    const slide = host.slideShown() && host.slideShown().getBoundingClientRect();
    if (!shown.length || !slide) return;
    const r = { left: Math.min(...shown.map((x) => x.left)), top: Math.min(...shown.map((x) => x.top)), right: Math.max(...shown.map((x) => x.right)), bottom: Math.max(...shown.map((x) => x.bottom)) };
    const f = ui.float.getBoundingClientRect(), gap = 12;
    const fit = (x, y) => ({ left: Math.max(slide.left, Math.min(x, slide.right - f.width)), top: Math.max(slide.top, Math.min(y, slide.bottom - f.height)) });
    const middle = r.left + (r.right - r.left) / 2 - f.width / 2;
    // Where it may go, in this order: above the selection, below it, to its right, to its left. It takes the first that
    // stays clear of the slide's other things (a new slide's "Click to add text" under its title is clicked next), else
    // the one that covers least (familiar-check, 2026-12-03).
    const spots = {
      above: { fits: r.top - f.height - gap >= slide.top, ...fit(middle, r.top - f.height - gap) },
      below: { fits: r.bottom + gap + f.height <= slide.bottom, ...fit(middle, r.bottom + gap) },
      right: { fits: r.right + gap + f.width <= slide.right, ...fit(r.right + gap, beside ? Math.min(r.top, beside.top - 4 - f.height) : r.top) },
      left: { fits: r.left - gap - f.width >= slide.left, ...fit(r.left - gap - f.width, r.top) },
    };
    const mine = [host.selected, ...host.also].map(host.liveOf).filter(Boolean);
    // A thing of words counts by its words, not its box: a paragraph's box runs the area's whole width, and the bar may
    // stand on the empty end of it (as the Manual and Auto buttons do, pillPlace). Anything else, a table or code with
    // its words, and a text box still empty (its "Click to add text"), counts by its box.
    const parts = [...host.slideShown().querySelectorAll("*")].filter((el) => el.deckSrc !== undefined && !el.closest("aside")
      && !mine.some((one) => one === el || one.contains(el) || el.contains(one)));
    const worded = (el) => !!el.textContent.trim() && !el.closest("table, pre, figure, svg") && !el.querySelector("img, video, audio, iframe, canvas, svg, table, pre, figure");
    const wordsOf = (el) => { const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), out = [], range = document.createRange();
      while (walk.nextNode()) if (walk.currentNode.nodeValue.trim()) { range.selectNodeContents(walk.currentNode); out.push(...range.getClientRects()); }
      return out; };
    const others = parts.filter((el) => !parts.some((inner) => inner !== el && el.contains(inner))).flatMap((el) => (worded(el) ? wordsOf(el) : [el.getBoundingClientRect()]))
      .filter((o) => o.width > 1 && o.height > 1);
    const covers = (s) => others.reduce((sum, o) => sum + Math.max(0, Math.min(s.left + f.width, o.right) - Math.max(s.left, o.left)) * Math.max(0, Math.min(s.top + f.height, o.bottom) - Math.max(s.top, o.top)), 0);
    // While typing, it stays on the side it took (no jumping as the text grows).
    const keep = host.editing && spots[ui.floatSide] ? ui.floatSide : null;
    const order = ["above", "below", "right", "left"].filter((name) => spots[name].fits);
    const side = keep || order.find((name) => covers(spots[name]) === 0) || (order.length ? order.reduce((best, name) => (covers(spots[name]) < covers(spots[best]) ? name : best)) : "above");
    ui.floatSide = side;
    Object.assign(ui.float.style, { left: Math.round(spots[side].left) + "px", top: Math.round(spots[side].top) + "px" });
  }

  // The keys for what the context zone does: sizes, alignment, duplicating.
  function keys(event) {
    // (Named actions with keys from the preferences: core.js, keys.)
    const el = host.selected && T().inner(host.selected);
    if (!el || host.focus() === "handout") return false;
    const is = (action) => window.SlideCore.keys.is(event, action), kind = kindOf();
    const run = (act) => { event.preventDefault(); event.stopPropagation(); act(); return true; };
    if (is("editor.float-focus") && ui.float && !ui.float.hidden) return run(() => { const first = ui.float.querySelector("button:not(:disabled)"); if (first) first.focus(); });
    if ((isText(kind) || kind === "code") && (is("editor.larger") || is("editor.smaller"))) return run(() => window.SlideTools.get(is("editor.larger") ? "larger" : "smaller").run(window.SlideTools.ctx())); // (tools/text.js)
    const side = [["editor.align-left", "left"], ["editor.align-center", "center"], ["editor.align-right", "right"]].find(([action]) => is(action));
    if (isText(kind) && side) return run(() => window.SlideTools.get("align-" + side[1]).run(window.SlideTools.ctx())); // (tools/text.js: the text's, or the cell typed in)
    if (is("editor.duplicate") && !host.editing) return run(() => window.SlideTools.get("duplicate").run(window.SlideTools.ctx())); // (tools/arrange.js)
    // A drawn shape or line selected: Enter opens its words, a letter typed starts them anew with that letter (review item 10).
    if ((kind === "shape" || kind === "line") && !host.editing && !host.also.length && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === "Enter" && !event.shiftKey) return run(() => window.SlideShapeTools.shapeText(el));
      if (event.key.length === 1 && event.key !== " ") return run(() => window.SlideShapeTools.shapeText(el, event.key));
    }
    return false;
  }

  // The whole Insert menu from anywhere (the right-click menu, Alt+N): under the row's Insert button when it shows, else at `anchor`.
  function openInsert(anchor) {
    const button = ui.context.querySelector('[data-tool="insert"]');
    window.SlideTools.get("insert").run(window.SlideTools.ctx(), button && button.offsetParent ? button : anchor); // (tools/insert.js)
  }
  window.SlideToolbar = { build, update, closeMenu, rowOf, svg, kindOf, typesNow, isText, TEXT_TYPES, keys, openMenu, openRows, toolButton, placeFloat, openInsert, boxCan,
    // For the menu bar (menubar.js) and the Format panel (panel.js): the tools for what is selected (or for one type), as
    // the row has them; a type's own tools' ids; a kind as the row says it.
    toolsFor: (kind) => contextTools(kind ? [kind] : undefined).filter(Boolean), toolIds: (kind) => [...(KINDS[kind] || [])], kindSaid,
    // For Customize toolbars… (customize.js): the row's containers, each { name (its preference, after "bars."), label,
    // kind, defaults (sections of ids) }: the start, then each kind's row; and the kind's row for what is selected now.
    containers: () => [{ name: "row.start", label: "Always there", defaults: START.map((s) => [...s]) },
      ...kindsShown().map((kind) => ({ name: rowName(kind), label: kindSaid(kind), kind, defaults: rowDefaults(kind) }))],
    rowName, kindNow: () => typesNow()[0],
    // For the tool files (editor/tools/): the helpers tools of several types share, and a tool as the row draws it.
    asTool, asEntry, classOf, setClass, changed, ask, attribute, attributes, pickColour, tagOf, tableChange, isLine, onSlide,
    floatEl: () => ui.float, // (the floating toolbar, hidden while a shape's words are typed: tools/shape.js)
    // For tests/toolbar-check.py.
    tools: () => [...ui.context.querySelectorAll("[data-tool]")].map((b) => b.dataset.tool),
    crop: (inset) => { if (window.SlideCrop) window.SlideCrop.set(inset); } };
})();
