// comments.js: comments on a slide's elements (0.2, the Library track). Notes to self ("check
// this number") and instructions for Claude ("make this two columns"), kept in comments.json in
// the slide's folder, keyed by the element's id (format/SPEC.md 3, Comments; app/backend/comments.py;
// /api/comments). Never on the slide itself: the viewer and exports never load this file.
//
// On the page: a small marker at the top right of each commented element (a click chooses the
// element and shows its comments), and the Comments panel (the button in the bar, or
// Ctrl+Alt+M, which starts a comment on what is chosen, else on the whole slide). In the panel:
// add, edit, resolve, reopen, delete, and "Ask Claude to do these", which puts a message ready in
// the Chat panel. Esc in the panel's box leaves it, keeping what was typed; the panel stays open
// (open side panels stay, CLAUDE.md's Conventions) and closes with its × or the bar's button.
(() => {
  "use strict";
  const core = window.SlideCore;
  const KEY = "editor.comments.open"; // (the panel as it was left: a preference, kept by core.choose)
  const ICON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M3.5 4.5h13v9h-7l-4 3v-3h-2z"/></svg>';
  const icon = (d) => `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const DRAW_ICONS = {
    pen: icon('<path d="M3.5 14c2-4 4-6 5.5-5s-1 4 1 4.5 3-3.5 6.5-5"/>'),
    arrow: icon('<path d="M4 16 15.5 4.5M9.5 4.5h6v6"/>'),
    box: icon('<path d="M4 5h12v10H4z"/>'),
    area: icon('<path d="M4 7V4h3M13 4h3v3M16 13v3h-3M7 16H4v-3"/><circle cx="10" cy="10" r="1.3"/>'),
  };
  let panel = null, list = null, box = null, kindBox = null, onLabel = null, button = null, layer = null;
  let slide = "", comments = [], frame = 0, timer = 0, focusId = "", target = null; // target: {id, label} or null (the whole slide)
  // Marks drawn with a new comment (format/SPEC.md 3: "marks", "area"; drawn by theme/comment-marks.js):
  // the tool in hand, the new comment's marks and place, the stroke being drawn, the layer they are drawn on.
  let tool = null, draft = { marks: [], area: null }, stroke = null, sheet = null, drawRow = null, hovered = "";
  const MARKS = () => window.SlideCommentMarks;

  const host = () => window.SlideEditor && window.SlideEditor.host;
  const api = () => window.SlideEditor && window.SlideEditor.internal;
  const root = document.documentElement;
  const remembered = () => core.pref(KEY, false) === true;
  const remember = (on) => core.choose(KEY, on);
  const h = core.h;
  function btn(label, title, run, cls) {
    const b = h("button", { type: "button", title, className: cls || "" }, label);
    b.addEventListener("mousedown", (event) => event.preventDefault());
    b.addEventListener("click", (event) => { event.stopPropagation(); run(event); });
    return b;
  }

  // ---------------------------------------------------------------- the slide's elements
  const shown = () => { const x = host(); return (x && x.slideShown && x.slideShown()) || document.querySelector(".reveal .slides section.present"); };
  function liveById(id) {
    const section = shown();
    if (!section || !id) return null;
    try { return section.querySelector("#" + CSS.escape(id)); } catch (error) { return null; }
  }
  // A name for an element a person recognises: its kind and the start of its words.
  function describe(el) {
    if (!el) return "The whole slide";
    // (Format 2.0: a thing is its wrapper; it is named by what it holds: a heading, a picture.)
    if (el.classList.contains("el") && el.children.length === 1) el = el.firstElementChild;
    const words = (el.textContent || "").replace(/\s+/g, " ").trim();
    const quote = words ? ` “${words.length > 28 ? words.slice(0, 27) + "…" : words}”` : "";
    const t = el.localName;
    if (/^h[1-6]$/.test(t)) return "Heading" + quote;
    if (t === "ul" || t === "ol") return "List" + quote;
    if (t === "img" || t === "figure" || t === "picture") return "Picture";
    if (t === "video" || t === "youtube-video") return "Video";
    if (t === "audio") return "Audio";
    if (t === "table") return "Table";
    if (t === "pre" || t === "code") return "Code";
    if (t === "svg") return el.classList.contains("line") || el.querySelector("line, polyline") ? "Line" : "Shape" + quote;
    if (t === "blockquote") return "Quote" + quote;
    return "Text" + quote;
  }

  // ---------------------------------------------------------------- talking to the server
  async function load(force) {
    const x = host();
    const file = (x && x.slideFile && x.slideFile()) || "";
    if (!file) { slide = ""; comments = []; draw(); return; }
    if (!force && file === slide) return;
    const was = slide;
    slide = file;
    if (was !== file) { comments = []; target = null; }
    try {
      const got = await core.get("/api/comments?slide=" + encodeURIComponent(file));
      if (slide === file) comments = Array.isArray(got.comments) ? got.comments : [];
    } catch (error) { comments = []; }
    draw();
  }
  async function send(body, said) {
    const a = api();
    try {
      const got = await a.post("/api/comments", { slide, ...body });
      comments = got.comments || [];
      draw();
      if (said) a.toast(said);
      return got;
    } catch (error) { a.toast("The comment was not saved: " + error.message, true); return null; }
  }

  // ---------------------------------------------------------------- adding
  // The element chosen on the slide (its id given now when it has none, as one step of the slide),
  // or the whole slide.
  function chosen() {
    const x = host();
    const el = x && x.selected;
    if (!el) return null;
    const live = x.liveOf(el);
    return live ? { live, label: describe(live) } : null;
  }
  function aim() {
    const c = draft.area ? null : chosen();
    target = c ? { live: c.live, label: c.label } : null;
    if (onLabel) onLabel.textContent = "On: " + (draft.area ? "a place on the slide" : target ? target.label : "the whole slide");
  }
  async function add() {
    const text = box.value.trim();
    if (!text) { box.focus(); return; }
    const x = host();
    let on = "";
    if (!draft.area && target && target.live && target.live.isConnected) {
      const had = target.live.id;
      on = had || x.idFor(target.live);
      if (on && !had) x.commit(); // (the id written into the slide as a step, saved by itself)
    }
    const kind = kindBox.querySelector("button.on").dataset.kind;
    const got = await send({ do: "add", text, on, kind, marks: draft.marks, area: draft.area });
    if (got) { box.value = ""; focusId = got.comment && got.comment.id; setTool(null); draft = { marks: [], area: null }; drafted(); draw(); }
  }
  function startComment() {
    open(true);
    aim();
    box.focus();
  }

  // ---------------------------------------------------------------- the panel
  function build() {
    box = h("textarea", { className: "cm-box", rows: 3, placeholder: "Add a comment…", spellcheck: true, "aria-label": "A new comment" });
    box.cmKeys = (event) => {
      if (event.key === "Escape") { event.preventDefault(); box.blur(); return; } // leaves the box; what was typed stays
      if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) { event.preventDefault(); add(); }
    };
    box.addEventListener("focus", aim);
    const kind = (k, label, title, on) => { const b = btn(label, title, () => { for (const o of kindBox.children) { o.classList.toggle("on", o === b); o.setAttribute("aria-pressed", String(o === b)); } }, on ? "on" : ""); b.dataset.kind = k; b.setAttribute("aria-pressed", String(on)); return b; };
    kindBox = h("div", { className: "cm-kinds", role: "group" },
      kind("note", "Note to self", "A note for yourself; Claude leaves it alone", true),
      kind("todo", "For Claude to do", "An instruction Claude carries out when asked to do the comments", false));
    onLabel = h("div", { className: "cm-on" }, "On: the whole slide");
    // Drawing on the slide with the comment: one tool at a time, pressed again (or Esc) to put it down.
    // (Icon buttons, as the row of tools: cohesion audit item 9.)
    const pick = (k, label, title) => {
      const b = btn("", label + ": " + title, () => setTool(tool === k ? null : k), "cm-tool");
      b.innerHTML = DRAW_ICONS[k];
      b.dataset.draw = k;
      b.setAttribute("aria-label", label);
      b.setAttribute("aria-pressed", "false");
      return b;
    };
    drawRow = h("div", { className: "cm-draw", role: "group", "aria-label": "Draw on the slide with the comment" }, h("span", { className: "cm-draw-said" }, "Draw on the slide"),
      pick("pen", "Pen", "Draw freehand on the slide; hold Shift while drawing for a straight segment; the drawing is kept with the comment"),
      pick("arrow", "Arrow", "Draw an arrow pointing at something"),
      pick("box", "Box", "Draw a box round something"),
      pick("area", "A place", "Point at a place on the slide instead of a thing (\"put something here\"): drag over it"),
      btn("Clear", "Take this comment's drawing away", () => { draft = { marks: [], area: null }; drafted(); }, "cm-draw-clear"));
    list = h("div", { className: "cm-list" });
    const shut = btn("×", "Close the comments", () => open(false), "sp-close cm-close");
    shut.setAttribute("aria-label", "Close the comments");
    // A side panel as Themes or Format (panel.js, layout.css .sp-panel): its place, width, header and ×
    // (cohesion audit item 9; it was a card floating over the slide).
    panel = h("div", { className: "edit-ui cm-panel", role: "complementary", "aria-label": "Comments", hidden: true },
      h("div", { className: "sp-head cm-head" }, h("h3", {}, "Comments"), shut),
      h("div", { className: "cm-new" },
        h("p", { className: "sp-note cm-note", title: "PowerPoint keeps comments in the file; here they are in comments.json beside the slide, so the slide stays clean." }, "Never shown when presenting or in an export."),
        onLabel, box, drawRow, h("div", { className: "cm-row" }, kindBox, btn("Comment", "Add it (Ctrl+Enter)", add, "cm-primary"))),
      list);
    document.body.append(panel);
    drafted();
  }

  // ---------------------------------------------------------------- drawing with a comment
  function setTool(k) {
    tool = k || null;
    stroke = null;
    root.classList.toggle("cm-drawing", !!tool);
    if (drawRow) for (const b of drawRow.querySelectorAll("[data-draw]")) { b.classList.toggle("on", b.dataset.draw === tool); b.setAttribute("aria-pressed", String(b.dataset.draw === tool)); }
    marks();
  }
  // The new comment's drawing changed: the Clear button, the "On:" line, the layer.
  function drafted() {
    if (drawRow) drawRow.querySelector(".cm-draw-clear").hidden = !draft.marks.length && !draft.area;
    aim();
    marks();
  }
  // A pointer's place in the slide's own coordinates (the layer lies exactly over the slide).
  function at(event) {
    const r = sheet.getBoundingClientRect(), { W, H } = MARKS().size();
    const round = (v) => Math.round(v * 10) / 10;
    return [round(Math.max(0, Math.min(W, (event.clientX - r.left) / r.width * W))), round(Math.max(0, Math.min(H, (event.clientY - r.top) / r.height * H)))];
  }
  function down(event) {
    if (!tool || event.button !== 0 || !MARKS()) return;
    event.preventDefault();
    event.stopPropagation();
    try { sheet.setPointerCapture(event.pointerId); } catch (error) { /* gone */ }
    stroke = { kind: tool === "area" ? "box" : tool, points: [at(event)], area: tool === "area" };
    paint();
  }
  function move(event) {
    if (!stroke) return;
    const p = at(event);
    if (stroke.kind === "pen") window.SlideShapes.penTo(stroke, p, event.shiftKey, 3);
    else stroke.points = [stroke.points[0], p];
    paint();
  }
  // Shift pressed or let go with the pointer still: a straight segment begins or is fixed, there.
  function shifted(event) {
    if (event.key !== "Shift" || !stroke || stroke.kind !== "pen") return;
    window.SlideShapes.penTo(stroke, stroke.at || stroke.points[0], event.type === "keydown", 3);
    paint();
  }
  function up(event) {
    if (stroke && stroke.kind === "pen") window.SlideShapes.penTo(stroke, stroke.at || stroke.points[0], event.shiftKey, 3);
    const s = stroke;
    stroke = null;
    if (!s) return;
    const [a, b] = [s.points[0], s.points[s.points.length - 1]];
    const big = s.kind === "pen" ? s.points.length >= 2 : Math.hypot(b[0] - a[0], b[1] - a[1]) >= 8;
    if (big && s.area) { draft.area = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]; setTool(null); }
    else if (big) draft.marks.push({ kind: s.kind, points: s.points });
    drafted();
  }

  // ---------------------------------------------------------------- the marks on the slide
  // The open comments' marks and areas, the new comment's drawing and the stroke under way, drawn over
  // the slide; only while the comments are shown.
  function paint() {
    if (!sheet) return;
    const section = shown();
    const visible = !!(MARKS() && section && panel && !panel.hidden && root.classList.contains("editing") && !root.classList.contains("presenting") && !root.classList.contains("handout-focus"));
    sheet.hidden = !visible;
    if (!visible) { sheet.replaceChildren(); return; }
    const r = section.getBoundingClientRect(), { W, H } = MARKS().size();
    // (The section's box may be taller than the slide; the slide is W × H at the section's scale.)
    const k = r.width / W;
    Object.assign(sheet.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: H * k + "px" });
    const svg = MARKS().svg(comments.filter((c) => !c.resolved && MARKS().hasMarks(c)));
    const mine = MARKS().group({ id: "new", ...draft }, { numbers: false });
    if (mine) { mine.classList.add("cmk-draft"); svg.append(mine); }
    if (stroke) svg.append(stroke.area ? MARKS().group({ id: "new", area: [Math.min(stroke.points[0][0], stroke.points[stroke.points.length - 1][0]), Math.min(stroke.points[0][1], stroke.points[stroke.points.length - 1][1]), Math.abs(stroke.points[stroke.points.length - 1][0] - stroke.points[0][0]), Math.abs(stroke.points[stroke.points.length - 1][1] - stroke.points[0][1])] }, { numbers: false }) : MARKS().mark(stroke));
    if (hovered) { svg.classList.add("cmk-dim"); const g = svg.querySelector(`[data-comment="${CSS.escape(hovered)}"]`); if (g) g.classList.add("cmk-on"); }
    sheet.replaceChildren(svg);
  }
  // Esc puts down the tool in hand (a stroke under way is dropped first): one layer at a time.
  function escape(event) {
    if (event.key !== "Escape" || (!tool && !stroke)) return;
    event.preventDefault();
    event.stopPropagation();
    if (stroke) { stroke = null; paint(); } else setTool(null);
  }
  const when = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
  function card(c) {
    const live = liveById(c.on);
    const where = c.area && !c.on ? "A place on the slide" : c.on && !live ? "An element no longer on the slide" : describe(live);
    const drawn = MARKS() && MARKS().hasMarks(c);
    const text = h("p", { className: "cm-text" }, c.text);
    const head = h("div", { className: "cm-card-head" },
      btn(where, live ? "Choose it on the slide" : "On the whole slide", () => { if (live) { host().select(host().sourceOf(live)); } }, "cm-where"),
      drawn ? h("span", { className: "cm-drawn", title: "Drawn on the slide; shown while the comments are" }, `${c.id.replace(/^c/, "")} · drawn`) : null,
      h("span", { className: "cm-kind cm-" + (c.kind === "todo" ? "todo" : "note") }, c.kind === "todo" ? "For Claude" : "Note"));
    const meta = h("div", { className: "cm-meta" }, [c.by, when(c.made)].filter(Boolean).join(" · "));
    const actions = h("div", { className: "cm-actions" });
    if (c.resolved) {
      actions.append(btn("Reopen", "Not done after all", () => send({ do: "change", id: c.id, resolved: false })),
        btn("Delete", "Take it away for good", () => send({ do: "delete", id: c.id })));
    } else {
      actions.append(...[btn("Resolve", "Done, or no longer needed (kept below)", () => send({ do: "change", id: c.id, resolved: true }, "Resolved.")),
        btn("Edit", "Change what it says", () => edit(c, text)),
        btn(c.kind === "todo" ? "Make it a note" : "Make it for Claude", "Switch between a note to self and an instruction for Claude", () => send({ do: "change", id: c.id, kind: c.kind === "todo" ? "note" : "todo" })),
        drawn ? btn("Remove drawing", "Take its marks off the slide (the words stay)", () => send({ do: "change", id: c.id, marks: [], area: null })) : null,
        btn("Delete", "Take it away", () => send({ do: "delete", id: c.id }))].filter(Boolean));
    }
    const made = h("div", { className: "cm-card" + (c.resolved ? " resolved" : "") + (c.id === focusId ? " focus" : ""), "data-id": c.id }, head, text,
      c.answer ? h("p", { className: "cm-answer" }, c.answer) : null, meta, actions);
    made.addEventListener("pointerenter", () => { if (live) live.classList.add("cm-hover"); if (drawn) { hovered = c.id; paint(); } });
    made.addEventListener("pointerleave", () => { if (live) live.classList.remove("cm-hover"); if (hovered) { hovered = ""; paint(); } });
    return made;
  }
  function edit(c, text) {
    const field = h("textarea", { className: "cm-box", rows: 3, value: c.text });
    // Ctrl+Enter, Esc or a click elsewhere keeps what was typed (Esc never throws typing away).
    let ended = false;
    const done = async () => {
      if (ended) return;
      ended = true;
      if (field.value.trim() && field.value.trim() !== c.text) await send({ do: "change", id: c.id, text: field.value }); else draw();
    };
    field.cmKeys = (event) => {
      if (event.key === "Escape" || (event.key === "Enter" && (event.ctrlKey || event.metaKey))) { event.preventDefault(); done(); }
    };
    field.addEventListener("blur", done);
    text.replaceWith(field);
    field.focus();
  }
  function draw() {
    marks();
    count();
    if (!panel || panel.hidden) return;
    const open = comments.filter((c) => !c.resolved), done = comments.filter((c) => c.resolved);
    const todos = open.filter((c) => c.kind === "todo");
    const parts = [];
    if (!open.length) parts.push(h("p", { className: "cm-empty" }, done.length ? "No open comments on this slide." : "No comments on this slide yet. Choose something on it and write one above, or write one on the whole slide."));
    parts.push(...open.map(card));
    const chat = window.SlideChat && host() && host().deck && host().deck.name;
    if (todos.length && chat) parts.push(btn(todos.length === 1 ? "Ask Claude to do this one" : `Ask Claude to do these ${todos.length}`, "Puts a message ready in the Chat panel; you send it", askClaude, "cm-claude"));
    if (done.length) {
      const fold = h("details", { className: "cm-done" }, h("summary", {}, `Resolved (${done.length})`), ...done.map(card),
        btn("Delete all resolved", "Take every resolved comment of this slide away", () => send({ do: "delete", id: "resolved" }), "cm-clear"));
      parts.push(fold);
    }
    list.replaceChildren(...parts);
    const focused = focusId && list.querySelector(`.cm-card[data-id="${CSS.escape(focusId)}"]`);
    if (focused) focused.scrollIntoView({ block: "nearest" });
  }
  function askClaude() {
    const x = host();
    const here = x.deck.slides.findIndex((s) => s.file === slide);
    const drawn = comments.some((c) => !c.resolved && c.kind === "todo" && MARKS() && MARKS().hasMarks(c));
    const id = (x.deck.slides[here] && x.deck.slides[here].id) || slide.replace(/\/slide\.html$/, "");
    const message = `Do the comments for Claude on this slide (${slide}, slide ${here + 1}): carry out each open "todo" in its comments.json, then mark it resolved with a one-sentence answer.`
      + (drawn ? ` Some are drawn on the slide (marks, or a place they are about): look first with ./slide shot ${x.deck.name} ${id} --comments (each comment's marks carry its number).` : "");
    window.SlideChat.prefill(message);
  }

  // ---------------------------------------------------------------- markers on the slide
  function marks() {
    if (!layer) return;
    if (!frame) frame = requestAnimationFrame(placeMarks);
  }
  function placeMarks() {
    frame = 0;
    paint();
    layer.replaceChildren();
    const section = shown();
    const visible = section && root.classList.contains("editing") && !root.classList.contains("presenting") && !root.classList.contains("handout-focus");
    layer.hidden = !visible;
    if (!visible) return;
    const by = {};
    for (const c of comments) if (!c.resolved && c.on) (by[c.on] = by[c.on] || []).push(c);
    const box = section.getBoundingClientRect();
    // A comment on a place: its marker at the place's top right corner, as if the place were a thing.
    const places = comments.filter((c) => !c.resolved && !c.on && Array.isArray(c.area) && c.area.length === 4);
    for (const [id, some] of [...Object.entries(by), ...places.map((c) => ["", [c]])]) {
      const live = id ? liveById(id) : null;
      if (id && !live) continue;
      const k = box.width / (section.offsetWidth || (MARKS() && MARKS().size().W) || 1280), a = id ? null : some[0].area;
      const r = live ? live.getBoundingClientRect() : { left: box.left + a[0] * k, top: box.top + a[1] * k, right: box.left + (a[0] + a[2]) * k, width: a[2] * k, height: a[3] * k };
      if (!r.width && !r.height) continue;
      const m = h("button", { type: "button", className: "cm-mark" + (some.some((c) => c.kind === "todo") ? " todo" : ""), title: some.map((c) => c.text).join("\n"),
        "aria-label": `${some.length} comment${some.length > 1 ? "s" : ""} on ${live ? describe(live) : "a place on the slide"}` });
      m.innerHTML = ICON;
      if (some.length > 1) m.append(h("span", {}, String(some.length)));
      Object.assign(m.style, { left: Math.min(r.right, box.right) - 6 + "px", top: Math.max(r.top, box.top) - 10 + "px" });
      m.addEventListener("mousedown", (event) => event.preventDefault());
      m.addEventListener("click", (event) => {
        event.stopPropagation();
        if (live) host().select(host().sourceOf(live));
        focusId = some[0].id;
        open(true);
        draw();
      });
      layer.append(m);
    }
  }
  function count() {
    if (!button) return;
    const n = comments.filter((c) => !c.resolved).length;
    button.querySelector(".cm-count").textContent = n ? String(n) : "";
    button.title = `Comments on this slide: ${n ? n + " open" : "none open"} (${core.keys.label("editor.comment")} adds one)`;
  }

  // ---------------------------------------------------------------- opening and starting
  function open(on) {
    if (!panel) build();
    const want = on === undefined ? panel.hidden : Boolean(on);
    panel.hidden = !want;
    const was = root.classList.contains("commenting");
    root.classList.toggle("commenting", want);
    if (was !== want) window.dispatchEvent(new Event("resize"));
    if (button) { button.classList.toggle("on", want); button.setAttribute("aria-pressed", String(want)); }
    remember(want);
    if (!want && tool) setTool(null);
    clearInterval(timer);
    // Claude (or a hand in the file) may change the comments meanwhile: read again while the panel is open.
    if (want) { timer = setInterval(() => { if (!document.hidden) load(true); }, 4000); load(true); aim(); }
    draw();
  }

  function start() {
    layer = h("div", { className: "edit-ui cm-layer" });
    document.body.append(layer);
    // The marks' layer, under the markers: takes the pointer only while a drawing tool is in hand.
    sheet = h("div", { className: "edit-ui cm-sheet", hidden: true });
    sheet.addEventListener("pointerdown", down);
    sheet.addEventListener("pointermove", move);
    sheet.addEventListener("pointerup", up);
    sheet.addEventListener("pointercancel", () => { stroke = null; paint(); });
    layer.before(sheet);
    window.addEventListener("keydown", escape, true);
    for (const type of ["keydown", "keyup"]) window.addEventListener(type, shifted, true);
    if (!window.SlideCommentMarks) core.load("/theme/comment-marks.js").then(() => marks(), () => {});
    const bar = document.querySelector(".edit-bar");
    button = h("button", { type: "button", className: "tb cm-button", "data-tool": "comments", "aria-label": "Comments" });
    button.innerHTML = ICON;
    button.append(h("span", { className: "cm-count" }));
    button.addEventListener("mousedown", (event) => event.preventDefault());
    button.addEventListener("click", () => open());
    if (bar) { const gap = bar.querySelector(".tb-gap"); if (gap) gap.before(button); else bar.append(button); }
    // Keys typed in the panel's boxes are theirs, before the editor's own (which listen on the
    // document, some in its capture): Ctrl+Enter adds, Esc leaves the box keeping the words.
    window.addEventListener("keydown", (event) => {
      if (!panel || !panel.contains(event.target) || !event.target.matches("textarea")) return;
      event.stopPropagation();
      if (event.target.cmKeys) event.target.cmKeys(event);
    }, true);
    document.addEventListener("keydown", (event) => {
      if (!core.keys.is(event, "editor.comment")) return;
      if (event.target.closest && event.target.closest("input, textarea, [contenteditable=true]") && !event.target.closest(".reveal")) return;
      event.preventDefault();
      event.stopPropagation();
      startComment();
    }, true);
    const x = api();
    if (x && x.onRefresh) x.onRefresh(() => { load(false); marks(); if (panel && !panel.hidden && document.activeElement !== box) aim(); });
    if (window.Reveal) { window.Reveal.on("slidechanged", () => load(false)); window.Reveal.on("resize", marks); }
    addEventListener("resize", marks);
    new MutationObserver(marks).observe(document.querySelector(".reveal .slides") || document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
    new MutationObserver(marks).observe(root, { attributes: true, attributeFilter: ["class", "style"] });
    load(true);
    if (remembered()) open(true);
    core.onPrefs(() => { if (remembered() !== root.classList.contains("commenting")) open(remembered()); }); // (switched in another window, or in the file)
  }

  // For the menus (Editor core): Insert → Comment (Ctrl+Alt+M) is startComment(); View → Comments is toggle().
  // tool() and draft() for the checks: drawing with a new comment.
  window.SlideComments = { start, toggle: (on) => open(on), startComment, comments: () => comments.slice(), reload: () => load(true),
    tool: () => tool, draft: () => JSON.parse(JSON.stringify(draft)) };
})();
