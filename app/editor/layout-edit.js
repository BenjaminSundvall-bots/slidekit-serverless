// layout-edit.js: the layout editor (areas rework, 2026-12-22): the Layout panel's second view, "Editing: Two columns", and
// the areas on the slide while it is on (layout-panel.js is the first view, choosing a layout, and the library's side).
// Areas are changed here only. What is edited is a draft of the layout, never the slide's file: the slide is drawn with
// its own things in the draft's areas (transplant), or with something in every area (Sample content); Save changes to X
// and Save as new layout… (layout-panel.js) keep it, Done or Esc leaves it, asked first when something was changed. It has
// its own Ctrl+Z. An area is a region with a number, its place in the layout's order: drawn with the number in its corner,
// chosen by a click on it, its edges dragged (an edge two areas share moves both); the panel then shows what a new slide
// has there, where its overflow goes on, its place in the order, Split and Delete. Boxes are proportional (data-box="x y w h",
// fractions of the room inside the theme's margins, theme/deck.js draws them in every theme).
window.SlideLayoutEdit = (() => {
  const core = window.SlideCore;
  const root = document.documentElement;
  const h = core.h;
  const internal = () => window.SlideEditor.internal;
  const host = () => window.SlideEditor.host;
  const looks = () => window.SLIDE_LOOKS || { layouts: [] };
  const toast = (text, bad) => internal().toast(text, bad);
  const label = (name) => internal().layoutLabel(name);
  // The slide's size (the presentation's: 1280 × 720 at 16:9, narrower at 4:3, format SPEC). A box written in px is
  // the 1280 px slide's: its left and width times W() / 1280 here, as theme/deck.js draws it.
  const W = () => (host() && host().W) || 1280, H = () => (host() && host().H) || 720;
  const isOpen = () => !!(window.SlidePanel && window.SlidePanel.now() === "layout") && root.classList.contains("editing");

  // The draft: { name (its layout), text (a section with the areas, empty), start, undo, redo, mine (the slide
  // on show has this layout, and takes it when saved), filled (Sample content: something in every area) }.
  let draft = null;
  let kit = {}; // (layout-panel.js: how the library keeps a draft)
  const source = () => (draft ? draft.text : internal().text());

  // ---------------------------------------------------------------- the slide's areas, from its file
  const parse = (text) => internal().parse(text);
  const sectionOf = window.SlidePanel.sectionOf;
  const lookOf = (name) => (looks().layouts || []).find((l) => l.name === name) || null;
  const slotOf = (look, name) => ((look && look.boxes) || []).find((b) => b.name === name) || null;
  // The slide as the panel sees it: panel.js layoutOf() (its section, layout, whether that is outdated; the layout
  // from the text, not from the slide drawn: a tile looked at draws the slide in another for a moment; a slide
  // without areas in its file drawn and edited as if they were there, written with the first change, one Ctrl+Z),
  // and its areas ({name (the number), el, continues}), in the file's order.
  // The draft while one is edited, else the slide; of a text given, as the slide's own when `own`.
  function read(text, own) {
    const slide = window.SlidePanel.layoutOf(text === undefined ? source() : text, draft && !own ? draft.name : "");
    if (!slide) return null;
    const { sec } = slide;
    slide.areas = [...sec.children].filter((c) => c.hasAttribute("data-area")).map((el) => ({ name: el.getAttribute("data-area"), el, continues: el.getAttribute("data-continues") || "" }));
    return slide;
  }

  // ---------------------------------------------------------------- boxes: fractions of the room inside the margins
  // The room inside the theme's margins and its gap, in slide px, as the slide on show has them (--pad-*, --gap).
  function room(section) {
    const s = section || host().slideShown();
    const cs = s ? getComputedStyle(s) : null;
    const v = (name, fallback) => { const n = cs ? parseFloat(cs.getPropertyValue(name)) : NaN; return Number.isFinite(n) ? n : fallback; };
    const l = v("--pad-left", 64), r = v("--pad-right", 64), t = v("--pad-top", 36), b = v("--pad-bottom", 36);
    return { x: l, y: t, w: W() - l - r, h: H() - t - b, gap: v("--gap", 48) };
  }
  const DEFAULT_ROOM = { x: 64, y: 36, w: 1152, h: 648, gap: 48 }; // (what a layout's px boxes are written for: looks.py PADS)
  // A box of fractions drawn in px (theme/deck.js proportional()'s sum).
  function toPx(f, R) {
    const e = 0.001, half = R.gap / 2;
    const side = (o, size, at, len) => {
      const near = at > e && at < 1 - e, far = at + len > e && at + len < 1 - e;
      return [o + size * at + (near ? half : 0), size * len - (near ? half : 0) - (far ? half : 0)];
    };
    const [x, w] = side(R.x, R.w, f[0], f[2]), [y, hh] = side(R.y, R.h, f[1], f[3]);
    return { x, y, w, h: hh };
  }
  const round4 = (v) => Math.round(v * 10000) / 10000;
  const write4 = (f) => f.map((v) => String(round4(v))).join(" ");
  // Px boxes made fractions, all at once so that the edges two areas share become one edge: edges close
  // together (within the theme's gap and a little) are one, at their middle; edges near the room's edges are on them.
  function fromPx(boxes, R) {
    const fr = boxes.map((b) => ({ l: (b.x - R.x) / R.w, r: (b.x + b.w - R.x) / R.w, t: (b.y - R.y) / R.h, b: (b.y + b.h - R.y) / R.h }));
    // Along one axis: the edges in clusters (each within the gap and a little of the next), each cluster one
    // edge at its middle; the room's own edges (0 and 1) win their cluster.
    const join = (keys, size) => {
      const near = (R.gap + 24) / size;
      const edges = [];
      fr.forEach((f, i) => keys.forEach((k) => edges.push({ i, k, v: f[k] })));
      edges.sort((a, b) => a.v - b.v);
      let group = [];
      const settle = () => {
        if (!group.length) return;
        const ends = group.filter((e) => Math.abs(e.v) < 0.012 || Math.abs(e.v - 1) < 0.012);
        const v = ends.length ? Math.round(ends[0].v) : group.reduce((s, e) => s + e.v, 0) / group.length;
        // (two edges of one area never become one: a cluster takes one edge per area)
        const seen = new Set();
        for (const e of group) if (!seen.has(e.i)) { seen.add(e.i); fr[e.i][e.k] = v; }
        group = [];
      };
      for (const e of edges) { if (group.length && e.v - group[group.length - 1].v > near) settle(); group.push(e); }
      settle();
    };
    join(["l", "r"], R.w);
    join(["t", "b"], R.h);
    return fr.map((f) => [round4(f.l), round4(f.t), round4(Math.max(0.02, f.r - f.l)), round4(Math.max(0.02, f.b - f.t))]);
  }
  const fracOf = (el) => { const f = (el.getAttribute("data-box") || "").trim().split(/\s+/).map(Number); return f.length === 4 && f.every(Number.isFinite) ? f : null; };
  const pxOf = (el) => {
    const s = el.getAttribute("style") || "", v = (k) => { const m = s.match(new RegExp(`(?:^|;)\\s*${k}\\s*:\\s*(-?[\\d.]+)px`)); return m ? +m[1] : null; };
    const b = { x: v("left"), y: v("top"), w: v("width"), h: v("height") };
    return Object.values(b).every((n) => n !== null) ? b : null;
  };
  // Every area's box as fractions: its own (data-box), its px box, or its layout's (the slot's box, or its px box
  // written for the default margins), else the whole room; worked out together so shared edges stay shared.
  function fractions(slide) {
    const R = room(), out = new Array(slide.areas.length), measured = [];
    slide.areas.forEach((a, k) => {
      const own = fracOf(a.el);
      if (own) { out[k] = own; return; }
      const slot = slotOf(slide.look, a.name);
      if (slot && Array.isArray(slot.box)) { out[k] = slot.box.slice(); return; }
      const px = pxOf(a.el), across = W() / 1280;
      if (px) { measured.push({ k, b: { ...px, x: px.x * across, w: px.w * across }, R }); return; }
      if (slot && ["x", "y", "w", "h"].every((n) => typeof slot[n] === "number")) { measured.push({ k, b: slot, R: DEFAULT_ROOM }); return; }
      out[k] = [0, 0, 1, 1];
    });
    // (the slots' px boxes are the default margins'; a box of the slide's own is this theme's)
    const groups = new Map();
    for (const m of measured) { if (!groups.has(m.R)) groups.set(m.R, []); groups.get(m.R).push(m); }
    for (const [R, list] of groups) fromPx(list.map((m) => m.b), R).forEach((f, j) => { out[list[j].k] = f; });
    return out;
  }
  const hasBoxes = (slide) => slide.areas.some((a) => fracOf(a.el) || pxOf(a.el));

  // ---------------------------------------------------------------- changing it (one step each)
  // The draft's text (without a draft, the slide's) with `fn(slide)` made to its parsed copy; `live`: shown only (a drag).
  function change(fn, live) {
    const slide = read();
    if (!slide) return null;
    fn(slide);
    const text = internal().write(slide.tree);
    if (draft) { if (live) show(text); else keep(text); return text; }
    if (live) internal().preview(text); else if (text !== internal().text()) internal().setText(text, true);
    return text;
  }
  function setBoxes(boxes, live) {
    return change((slide) => slide.areas.forEach((a, k) => {
      if (!boxes[k]) return;
      a.el.setAttribute("data-box", write4(boxes[k]));
      // (a px box of its own gives way to the proportional one)
      const style = (a.el.getAttribute("style") || "").split(";").map((s) => s.trim()).filter((s) => s && !/^(left|top|width|height)\s*:/.test(s)).join("; ");
      if (style) a.el.setAttribute("style", style); else a.el.removeAttribute("style");
    }), live);
  }
  // Linked areas (theme/flow.js flow()): what runs past `name`'s bottom goes on in `to` ("" for nowhere). One area
  // takes from one other only, and a chain never comes back round to where it started.
  const linkOf = (slide) => new Map(slide.areas.map((a) => [a.name, a.el.getAttribute("data-continues") || ""]));
  function loops(links, from, to) {
    for (let x = to, n = 0; x && n < 50; x = links.get(x) || "", n++) if (x === from) return true;
    return false;
  }
  function setContinues(name, to) {
    const slide = read();
    if (!slide) return;
    const links = linkOf(slide);
    if (to) {
      const other = [...links].find(([from, onto]) => onto === to && from !== name);
      if (other) { toast(`Area ${to} already takes what runs over from area ${other[0]}.`, true); draw(); return; }
      if (loops(links, name, to)) { toast(`Area ${to} runs on into area ${name} itself, so the text would go round in a circle.`, true); draw(); return; }
    }
    change((s) => {
      const a = s.areas.find((x) => x.name === name);
      if (!a) return;
      if (to) a.el.setAttribute("data-continues", to); else a.el.removeAttribute("data-continues");
    });
    if (!draft) toast(to ? `What runs over in area ${name} now goes on in area ${to}.` : `What runs over in area ${name} stays there now.`);
    draw();
    later();
  }
  // The header and footer on this slide: the layout's say, or the slide's own ("show" or "none", editor/footer.js's too).
  const layoutShows = (look, part) => !look || look[part] !== false;
  function shows(slide, part) {
    const said = slide.sec.getAttribute("data-" + part);
    return said === "show" ? true : said === "none" ? false : layoutShows(slide.look, part);
  }
  function setShown(part, on) {
    change((slide) => {
      if (on === layoutShows(slide.look, part)) slide.sec.removeAttribute("data-" + part);
      else slide.sec.setAttribute("data-" + part, on ? "show" : "none");
    });
  }

  // ---------------------------------------------------------------- building the areas: split, delete, mirror
  // The areas' numbers made `to(n)`, in the links too.
  function renumber(slide, to) {
    const now = (n) => String(to(Number(n)));
    for (const a of slide.areas) {
      const onto = a.el.getAttribute("data-continues");
      a.el.setAttribute("data-area", now(a.name));
      if (onto) a.el.setAttribute("data-continues", now(onto));
    }
  }
  // Split an area in two, side by side (across) or one above the other (down), halves; the new one is empty and has the
  // next number, those after it one more, its divider dragged afterwards.
  function split(name, how) {
    let made = "";
    change((slide) => {
      const boxes = fractions(slide), k = slide.areas.findIndex((a) => a.name === name);
      if (k < 0) return;
      const a = slide.areas[k], f = boxes[k], g = f.slice();
      if (how === "across") { f[2] = f[2] / 2; g[0] = f[0] + f[2]; g[2] = f[2]; } else { f[3] = f[3] / 2; g[1] = f[1] + f[3]; g[3] = f[3]; }
      made = String(Number(a.name) + 1);
      renumber(slide, (n) => (n > Number(a.name) ? n + 1 : n));
      const el = slide.tree.ownerDocument.createElement("div");
      el.setAttribute("data-area", made);
      a.el.after(el);
      slide.areas.forEach((x, j) => x.el.setAttribute("data-box", write4(boxes[j])));
      el.setAttribute("data-box", write4(g));
      for (const x of slide.areas) dropPx(x.el);
    });
    if (made) chosen = made;
    draw();
    later();
  }
  // Delete an area: a neighbour sharing a whole edge with it grows into its place and takes what was in it.
  function merge(name) {
    const slide = read();
    if (!slide) return;
    const boxes = fractions(slide), k = slide.areas.findIndex((a) => a.name === name);
    if (k < 0) return;
    if (slide.areas.length < 2) { toast("A layout's last area cannot be deleted.", true); return; }
    const f = boxes[k], e = 0.004, same = (a, b) => Math.abs(a - b) < e;
    const fits = (g) => (same(g[1], f[1]) && same(g[3], f[3]) && (same(g[0] + g[2], f[0]) || same(f[0] + f[2], g[0])))
      || (same(g[0], f[0]) && same(g[2], f[2]) && (same(g[1] + g[3], f[1]) || same(f[1] + f[3], g[1])));
    const j = boxes.findIndex((g, i) => i !== k && fits(g));
    if (j < 0) { toast(`No area beside area ${name} shares a whole edge with it, so none can grow into its place. Drag its edges first.`, true); return; }
    const into = slide.areas[j].name;
    change((s) => {
      const b = fractions(s), A = s.areas[k], B = s.areas[j];
      const x0 = Math.min(b[k][0], b[j][0]), y0 = Math.min(b[k][1], b[j][1]);
      const x1 = Math.max(b[k][0] + b[k][2], b[j][0] + b[j][2]), y1 = Math.max(b[k][1] + b[k][3], b[j][1] + b[j][3]);
      b[j] = [x0, y0, x1 - x0, y1 - y0];
      // Linked areas: what ran on into the deleted area runs on into the one that grew (unless that is itself);
      // the deleted one's own link passes to it when it has none and no circle comes of it.
      const onward = A.el.getAttribute("data-continues") || "";
      A.el.remove();
      s.areas.forEach((x, i) => {
        if (i === k || x.el.getAttribute("data-continues") !== A.name) return;
        if (i === j) x.el.removeAttribute("data-continues"); else x.el.setAttribute("data-continues", B.name);
      });
      const links = new Map(s.areas.filter((x, i) => i !== k).map((x) => [x.name, x.el.getAttribute("data-continues") || ""]));
      const taken = [...links.values()].includes(onward);
      if (onward && onward !== B.name && !links.get(B.name) && !taken && !loops(links, B.name, onward)) B.el.setAttribute("data-continues", onward);
      s.areas.forEach((x, i) => { if (i !== k) { x.el.setAttribute("data-box", write4(b[i])); dropPx(x.el); } });
      renumber({ areas: s.areas.filter((x, i) => i !== k) }, (n) => (n > Number(name) ? n - 1 : n));
    });
    const now = (n) => String(Number(n) > Number(name) ? Number(n) - 1 : Number(n)); // (the numbers after it one less)
    chosen = chosen === name ? now(into) : chosen && now(chosen);
    draw();
    later();
  }
  // Its number one earlier or later: the area there takes this one's. The number is the order things keep on a layout change.
  function move(name, by) {
    const me = Number(name), to = me + by;
    change((slide) => {
      if (to < 1 || to > slide.areas.length) return;
      renumber(slide, (n) => (n === me ? to : n === to ? me : n));
      slide.areas.map((a) => a.el).sort((a, b) => a.getAttribute("data-area") - b.getAttribute("data-area")).forEach((el) => slide.sec.append(el));
      chosen = String(to);
    });
    draw();
    later();
  }
  // What a new slide has in an area: a heading (in one area only: another's goes), text, a picture, or nothing.
  const defaultOf = (a) => a.el.getAttribute("data-default") || "";
  function setDefault(name, kind) {
    change((slide) => {
      for (const a of slide.areas) {
        if (a.name !== name && !(kind === "heading" && defaultOf(a) === "heading")) continue;
        const now = a.name === name ? kind : "";
        if (now) a.el.setAttribute("data-default", now); else a.el.removeAttribute("data-default");
      }
    });
    draw();
    later();
  }
  // Mirror: every area flipped left to right (a picture on the left comes to the right).
  function mirror() {
    change((slide) => {
      const boxes = fractions(slide);
      slide.areas.forEach((a, k) => { const f = boxes[k]; a.el.setAttribute("data-box", write4([1 - f[0] - f[2], f[1], f[2], f[3]])); dropPx(a.el); });
    });
    draw();
    later();
  }
  // An area's box in px on this slide (Advanced): as drawn, and from px back to fractions (toPx's inverse).
  function pxToFrac(p, R) {
    const e = 0.001, half = R.gap / 2;
    const side = (o, size, at, len) => {
      let f0 = (at - o) / size, f1 = (at + len - o) / size;
      if (f0 > e && f0 < 1 - e) f0 = (at - half - o) / size;
      if (f1 > e && f1 < 1 - e) f1 = (at + len + half - o) / size;
      return [f0, f1 - f0];
    };
    const [x, w] = side(R.x, R.w, p.x, p.w), [y, hh] = side(R.y, R.h, p.y, p.h);
    return [x, y, Math.max(0.02, w), Math.max(0.02, hh)];
  }
  function setPx(name, p) {
    change((slide) => {
      const boxes = fractions(slide), k = slide.areas.findIndex((a) => a.name === name);
      if (k < 0) return;
      boxes[k] = pxToFrac(p, room());
      slide.areas.forEach((a, j) => { a.el.setAttribute("data-box", write4(boxes[j])); dropPx(a.el); });
    });
    draw();
    later();
  }
  function dropPx(el) {
    const style = (el.getAttribute("style") || "").split(";").map((s) => s.trim()).filter((s) => s && !/^(left|top|width|height)\s*:/.test(s)).join("; ");
    if (style) el.setAttribute("style", style); else el.removeAttribute("style");
  }

  // ---------------------------------------------------------------- the draft
  const PIC = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 400"><rect width="640" height="400" fill="#cfe3f1"/><circle cx="500" cy="96" r="44" fill="#f6d36b"/><path d="M0 400 L210 170 L330 300 L430 210 L640 400 Z" fill="#6f9a7c"/><path d="M0 400 L120 290 L260 400 Z" fill="#4f7a5f"/></svg>');
  // Sample content in area n: a title where a new slide has its heading, else text and pictures in turn.
  function sampleContent(first, layout, n) {
    if (first === "heading") return `<div class="el el-text">${layout === "title" ? "<h1>A title for the presentation</h1>" : "<h2>A title for the slide</h2>"}</div>`;
    if (first === "picture" || (first !== "text" && n % 2 === 1)) return `<div class="el el-picture"><img src="${PIC}" alt="A sample picture"></div>`;
    return '<div class="el el-text"><ul><li>A first point, said in a few words</li><li>A second point</li><li class="level-2">with a point under it</li><li>A third point</li></ul></div>';
  }
  // The draft of a layout: its areas as the library has them (or as `from`, a slide's own copy, has
  // them), each boxed and filled with something.
  function draftOf(name, from) {
    const look = lookOf(name), cls = name === "plain" ? "" : ` class="${name}"`;
    let areas;
    if (from && from.name === name && from.areas.length) {
      const boxes = fractions(from);
      areas = from.areas.map((a, k) => ({ name: a.name, box: boxes[k], continues: a.continues }));
    } else {
      const empty = `<section${cls} data-layout="${name} ${look ? look.version : ""}">${((look && look.slots) || []).map((n) => `<div data-area="${n}"></div>`).join("")}</section>`;
      const shell = read(empty), boxes = shell ? fractions(shell) : [];
      areas = shell ? shell.areas.map((a, k) => ({ name: a.name, box: boxes[k], continues: ((look && look.continues) || {})[a.name] || "" })) : [];
    }
    if (!areas.length) areas = [{ name: "1", box: [0, 0, 1, 1], continues: "" }]; // (Blank: its first area)
    const given = (look && look.defaults) || {};
    const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `<section${cls} data-layout="${name} ${look ? look.version : ""}">\n${areas.map((a) =>
      `  <div data-area="${a.name}" data-box="${write4(a.box)}"${a.continues ? ` data-continues="${esc(a.continues)}"` : ""}${given[a.name] ? ` data-default="${given[a.name]}"` : ""}></div>`).join("\n")}\n</section>`;
  }
  // The editing begins, on layout `name` (the slide's by default): the slide's own copy of its areas when that differs from
  // the library's (an older slide), else the library's.
  function start(name) {
    const here = read(internal().text(), true);
    if (!here) { toast("This slide is not one <section>, so its layout cannot be edited on it.", true); return; }
    const layout = name || here.name, mine = layout === here.name;
    const text = draftOf(layout, mine && !here.outdated ? here : null);
    const said = ["header", "footer"].map((part) => (mine && here.sec.getAttribute("data-" + part) ? ` data-${part}="${here.sec.getAttribute("data-" + part)}"` : "")).join("");
    draft = { name: layout, text: text.replace(/^<section/, "<section" + said), undo: [], redo: [], mine, filled: !mine };
    draft.start = draft.text;
    chosen = "";
    root.classList.add("lp-editing");
    show();
    window.SlidePanel.draw();
    later();
  }
  // (a layout of one's own takes the changes itself; a built-in one is never changed)
  const saves = (name) => looks().editable !== false && (lookOf(name) || {}).source !== "built-in";
  const touched = () => !!draft && draft.text !== draft.start;
  // … and ends: the slide drawn as it is; `ask`: first asked when the draft has changes that no layout has.
  async function stop(ask) {
    if (!draft) return true;
    if (ask && touched()) {
      const own = saves(draft.name);
      const said = await core.ask({ title: "Save the changes?", text: `The changes to ${label(draft.name)} are not saved yet.`,
        choices: [{ key: "leave", label: "Leave without saving" }, { key: "save", label: own ? "Save changes…" : "Save as new layout…", safe: true }] });
      if (said === "save") { if (own) kit.saveInto(draft.name); else kit.saveAsNew(); }
      if (said !== "leave") return false;
    }
    drop();
    if (isOpen()) window.SlidePanel.draw();
    return true;
  }
  function drop(draws = true) {
    draft = null;
    chosen = "";
    root.classList.remove("lp-editing");
    if (draws) try { internal().preview(internal().text()); } catch (error) { /* the page is going */ }
    later();
  }
  function keep(text) {
    if (text !== draft.text) { draft.undo.push(draft.text); draft.redo = []; draft.text = text; }
    show();
  }
  function step(back) {
    const from = back ? draft.undo : draft.redo, to = back ? draft.redo : draft.undo;
    if (!from.length) { toast(back ? "Nothing to take back in this layout." : "Nothing to do again in this layout."); return; }
    to.push(draft.text);
    draft.text = from.pop();
    show();
    draw();
  }
  // The draft with something in each area: what a new slide has there, else text and pictures by turns.
  function filledIn(text) {
    const slide = read(text);
    for (const a of slide.areas) a.el.innerHTML = sampleContent(defaultOf(a), slide.name, Number(a.name));
    return internal().write(slide.tree);
  }
  // What is drawn: the slide's own things in the draft's areas, or the draft with its sample content.
  let showing = false; // (the editor's refresh after our own preview is not another reason to draw it)
  function show(text = draft.text) {
    showing = true;
    try { internal().preview(draft.filled ? filledIn(text) : transplant(read(internal().text(), true), read(text))); } finally { showing = false; }
    later();
  }
  // The text of the slide `theirs` with `slide`'s areas: each thing in the area of its number, the heading in the area made
  // for it, what was in an area `slide` lacks last in its last one (as saving the layout and giving it to the slide does).
  function transplant(theirs, slide) {
    const { tree, sec } = theirs;
    const doc = tree.ownerDocument || document;
    const own = new Map([...sec.children].filter((c) => c.hasAttribute("data-area")).map((el) => [el.getAttribute("data-area"), el]));
    const heading = own.get(window.SlideSource.headingArea(theirs.name)), title = heading && [...heading.children].find((c) => c.matches("h1, h2, h3") || c.querySelector(":scope > :is(h1, h2, h3)"));
    // (the areas go where the first of them stood, in this slide's order; notes and the rest stay put)
    const mark = doc.createComment("");
    const first = [...own.values()][0];
    if (first) first.before(mark); else sec.append(mark);
    const ATTRS = ["data-box", "data-continues", "style"];
    const made = slide.areas.map((a) => {
      let el = own.get(a.name);
      if (!el) { el = doc.createElement("div"); el.setAttribute("data-area", a.name); }
      for (const at of ATTRS) { const v = a.el.getAttribute(at); if (v === null) el.removeAttribute(at); else el.setAttribute(at, v); }
      return { a, el };
    });
    for (const [n, el] of own) {
      if (slide.areas.some((a) => a.name === n)) continue;
      const to = (made.reduce((last, m) => (!last || Number(m.a.name) > Number(last.a.name) ? m : last), null) || {}).el;
      if (to) to.append(...el.childNodes);
      el.remove();
    }
    const over = made.find((m) => defaultOf(m.a) === "heading");
    if (title && over && !over.el.contains(title)) over.el.prepend(title);
    for (const m of made) mark.before(m.el);
    mark.remove();
    for (const part of ["header", "footer"]) { const v = slide.sec.getAttribute("data-" + part); if (v) sec.setAttribute("data-" + part, v); else sec.removeAttribute("data-" + part); }
    return internal().write(tree);
  }

  // ---------------------------------------------------------------- the panel's view
  let chosen = ""; // the area chosen on the slide (its number), "" for none
  let advancedOpen = false; // (Advanced stays open while the panel is drawn again)
  let body = null;
  const button = (text, tip, run, cls) => { const b = h("button", { type: "button", className: "lp-btn" + (cls ? " " + cls : ""), title: tip }, text); b.addEventListener("click", run); return b; };
  const choice = (cls, title, options, value, run) => {
    const pick = h("select", { className: cls, title }, ...options.map(([v, said]) => h("option", { value: v }, said)));
    pick.value = value;
    pick.addEventListener("change", () => run(pick.value));
    return pick;
  };
  const row = (words, ...what) => h("label", { className: "lp-row" }, h("span", {}, words), ...what);
  // The panel's head while a layout is edited (panel.js draw): back, the layout's name, Done.
  function head() {
    if (!draft) return null;
    const back = h("button", { type: "button", className: "lp-back", title: "Back to the layouts", ariaLabel: "Back to the layouts" }, "←");
    const done = h("button", { type: "button", className: "lp-done" }, "Done");
    for (const b of [back, done]) b.addEventListener("click", () => stop(true));
    return h("div", { className: "sp-head lp-head" }, back, h("h3", {}, `Editing: ${label(draft.name)}`), done);
  }
  function draw(into) {
    if (into) body = into; // (handed over before the panel puts it in the page)
    else if (!body || !body.isConnected) { if (!draft) kit.redraw(); return; }
    if (!draft) { kit.redraw(); return; }
    const slide = read(), name = draft.name, areas = slide.areas;
    if (chosen && !areas.some((a) => a.name === chosen)) chosen = "";
    const rows = [], mine = areas.find((a) => a.name === chosen);
    if (mine) {
      const n = Number(chosen), others = areas.filter((a) => a !== mine).map((a) => a.name).sort((a, b) => a - b);
      rows.push(h("h4", {}, `Area ${chosen}`),
        row("A new slide has", choice("lp-default", "What a new slide in this layout has in the area", [["", "Nothing"], ["heading", "A heading"], ["text", "Text"], ["picture", "A picture"]], defaultOf(mine), (v) => setDefault(chosen, v))),
        row("Continues into", choice("lp-continues", "Where what does not fit goes on, each text, list or picture whole", [["", "Nowhere"], ...others.map((o) => [o, `Area ${o}`])], mine.continues, (v) => setContinues(chosen, v))));
      const earlier = button("Earlier", "The number before: things keep their area's number when a slide's layout changes", () => move(chosen, -1), "lp-earlier");
      const after = button("Later", "The next number", () => move(chosen, 1), "lp-later");
      earlier.disabled = n < 2;
      after.disabled = n >= areas.length;
      rows.push(h("div", { className: "lp-row" }, h("span", {}, `Order: ${n} of ${areas.length}`), h("span", { className: "lp-pair" }, earlier, after)));
      const del = button("Delete", "The area beside it grows into its place", () => merge(chosen), "lp-delete");
      del.disabled = areas.length < 2;
      rows.push(h("div", { className: "lp-build" }, button("Split across", "Into two side by side", () => split(chosen, "across"), "lp-split-across"), button("Split down", "Into two, one above the other", () => split(chosen, "down"), "lp-split-down"), del));
    } else {
      rows.push(h("p", { className: "sp-note" }, "Click an area on the slide; drag its edges."), ticks(slide, "in this layout"),
        h("div", { className: "lp-build" }, button("Mirror", "Left and right swapped", mirror, "lp-mirror"),
          (slide.look || {}).source === "customised" && looks().editable !== false ? button("Back to built-in…", "The tool's own layout again", () => kit.resetBuiltIn(name)) : null));
    }
    rows.push(advanced(slide, mine && chosen));
    const editable = looks().editable !== false, own = saves(name);
    const filled = h("input", { type: "checkbox", className: "lp-filled", checked: draft.filled, disabled: !draft.mine });
    filled.addEventListener("change", () => { draft.filled = filled.checked; show(); });
    const save = own ? button(`Save changes to ${label(name)}`, "The layout in your library; slides using it are asked about", () => kit.saveInto(name), "lp-save-changes") : null;
    if (save) save.disabled = !touched() && !kit.differs();
    const fresh = button("Save as new layout…", "A layout of your own with these areas", () => kit.saveAsNew(), "lp-save-new");
    fresh.disabled = !editable;
    rows.push(h("div", { className: "lp-foot" }, h("label", { className: "lp-tick", title: draft.mine ? "Something in every area, in place of this slide's own things" : "This slide has another layout" }, filled, " Sample content"), save, fresh));
    // (drawn anew under the keyboard: the control it was on has it again)
    const was = body.contains(document.activeElement) ? document.activeElement : null, same = was && (was.dataset.frame ? `[data-frame=${was.dataset.frame}]` : was.dataset.px ? `[data-px=${was.dataset.px}]` : [...was.classList].filter((c) => c.startsWith("lp-") && c !== "lp-btn").map((c) => "." + c)[0]);
    body.replaceChildren(...rows.filter(Boolean));
    const again = same && body.querySelector(same);
    if (again && !again.disabled) again.focus();
  }
  // Header and Footer, on the draft or (the first view) on the slide.
  function ticks(slide, where) {
    const tick = (part, text) => {
      const box = h("input", { type: "checkbox", checked: shows(slide, part) });
      box.dataset.frame = part;
      box.addEventListener("change", () => { setShown(part, box.checked); draw(); });
      return h("label", { className: "lp-tick", title: `The ${text.toLowerCase()} shows ${where}` }, box, " " + text);
    };
    return h("div", { className: "lp-ticks" }, tick("header", "Header"), tick("footer", "Footer"));
  }
  // Advanced, folded: the chosen area's box in pixels (in this theme; kept as proportions); with none chosen the
  // layout's own CSS in the library (for a layout placed to the pixel, or rules the areas cannot say).
  function advanced(slide, which) {
    const box = h("details", { className: "lp-advanced", open: advancedOpen }, h("summary", {}, "Advanced"));
    if (which) {
      const k = slide.areas.findIndex((a) => a.name === which), p = toPx(fractions(slide)[k], room());
      const fields = ["x", "y", "w", "h"].map((key) => {
        const input = h("input", { type: "number", step: "1", value: String(Math.round(p[key])), className: "lp-px" });
        input.dataset.px = key;
        return input;
      });
      const apply = () => { const v = Object.fromEntries(fields.map((f) => [f.dataset.px, +f.value])); if (Object.values(v).every(Number.isFinite) && v.w > 0 && v.h > 0) setPx(which, v); };
      fields.forEach((f) => { f.addEventListener("change", apply); f.addEventListener("keydown", (event) => { if (event.key === "Enter") { event.preventDefault(); apply(); } }); });
      box.addEventListener("toggle", () => { advancedOpen = box.open; });
      box.append(h("div", { className: "lp-px-row", title: "In pixels; kept as proportions, so it fits other themes too" },
        ...fields.map((f, i) => h("label", {}, ["Left", "Top", "Width", "Height"][i], f))));
      return box;
    }
    const css = h("textarea", { className: "lp-css", rows: 6, spellcheck: false, placeholder: "The layout's own CSS, a rule a line" });
    const saveCss = button("Save CSS", "The layout's CSS in the library: every slide in the layout follows it", async () => {
      let base;
      try { base = (await core.get(`/api/look?kind=layout&name=${encodeURIComponent(slide.name)}`)).data || {}; } catch (error) { toast("Not saved: " + error.message, true); return; }
      const sent = await kit.post("/api/look/save", { kind: "layout", name: slide.name, data: { ...base, css: css.value.split("\n").map((l) => l.trimEnd()).filter(Boolean) } });
      if (!sent.ok) { toast("Not saved: " + (sent.answer.error || "the library said no"), true); return; }
      await kit.reload();
      show();
      toast(`Saved the CSS of ${label(slide.name)} in the library.`);
    });
    saveCss.disabled = looks().editable === false;
    box.addEventListener("toggle", async () => {
      advancedOpen = box.open;
      if (!box.open || css.dataset.read) return;
      css.dataset.read = "1";
      try { css.value = (((await core.get(`/api/look?kind=layout&name=${encodeURIComponent(slide.name)}`)).data || {}).css || []).join("\n"); } catch (error) { css.value = ""; }
    });
    css.title = "The layout's own CSS in the library, for what the areas cannot say: every slide in the layout follows it";
    box.append(css, saveCss);
    return box;
  }


  // ---------------------------------------------------------------- the areas on the slide
  let layer = null, frame = 0, drag = null;
  const later = () => { if (!frame) frame = requestAnimationFrame(paint); };
  function paint() {
    frame = 0;
    if (!layer) return;
    const open = isOpen();
    // (the panel closed, or the editor left: the draft goes with it, the real slide back)
    if (!open && draft) { if (touched()) toast("Left the layout editor: its changes were not saved."); drop(); return; }
    // (the panel open on its picker: the slide's own layout's areas, only to look at, Benjamin 2026-12-23; not while a
    // card under the pointer shows another layout on the slide)
    // (and only with Outlines on: overlay.js, which draws the things and the margins; opening this panel turns them on)
    if (window.SlideOverlay) window.SlideOverlay.redraw();
    const viewing = open && !draft && !root.classList.contains("sp-looking") && (!window.SlideOverlay || window.SlideOverlay.on());
    layer.hidden = !draft && !viewing;
    layer.classList.toggle("lp-viewing", viewing);
    window.SlidePanel.markLayout(); // (the rail's dot: panel.js)
    if (layer.hidden) { layer.replaceChildren(); return; }
    const section = host().slideShown();
    const slide = read(drag ? drag.text : undefined);
    if (!section || !slide) { layer.replaceChildren(); return; }
    const rect = section.getBoundingClientRect(), k = rect.width / W();
    Object.assign(layer.style, { left: rect.left + "px", top: rect.top + "px", width: rect.width + "px", height: rect.height + "px" });
    const R = room(section), boxes = drag ? drag.boxes : fractions(slide);
    // To look at: each area where it really is on this slide (placement.js areasNow: a flow layout's areas are where
    // its things stand under this theme, not where the layout's numbers say; Benjamin, 2026-12-29). While the layout
    // is edited the draft's own boxes are drawn: they are what is being changed.
    let real = null;
    if (viewing) { try { real = host().areasNow(); } catch (error) { real = null; } }
    const boxOf = (a, i) => (real && real.find((r) => r.name === a.name)) || toPx(boxes[i], R);
    // Which areas run over (as the editor's own overflow mark, editor.js overflowing(): what runs past its area's bottom)
    const over = new Set();
    slide.areas.forEach((a, i) => {
      const p = boxOf(a, i), limit = rect.top + (p.y + p.h) * k + 2;
      if (p.strip) return; // (an empty area's strip holds nothing that could run over)
      const slot = section.querySelector(`.deck-slot[data-in-area="${a.name}"]`), many = section.querySelector(`.deck-area[data-area="${a.name}"]`);
      // (its text's own extent: a heading's underline drawn below it by the theme is not running over)
      const bottomOf = (el) => {
        if (!el.childNodes.length) return el.getBoundingClientRect().bottom;
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect().bottom;
      };
      const bottom = slot ? bottomOf(slot) : many ? Math.max(...[...many.children].map(bottomOf), 0) : 0;
      if (bottom > limit) over.add(a.name);
    });
    const parts = slide.areas.map((a, i) => {
      const p = boxOf(a, i);
      const box = h("div", { className: "lp-box" + (!viewing && chosen === a.name ? " on" : "") + (drag && drag.moving.has(i) ? " moving" : "") + (over.has(a.name) ? " over" : "") + (p.strip ? " strip" : "") });
      box.dataset.area = a.name;
      Object.assign(box.style, { left: p.x * k + "px", top: p.y * k + "px", width: p.w * k + "px", height: p.h * k + "px" });
      // (to look at, beside the things' order numbers: "Area 2", so that the two numberings are not taken for one)
      box.append(h("span", { className: "lp-tag" }, viewing ? `Area ${a.name}` : a.name));
      // (to look at: an area that holds nothing says so, faintly)
      if (viewing && !host().things().some((one) => !host().lifted(one) && one.getAttribute("data-in-area") === a.name)) { box.classList.add("empty"); box.append(h("span", { className: "lp-empty" }, "empty")); }
      if (viewing) return box;
      // (the whole area chooses it: the slide underneath is not edited meanwhile; chosen again, let go of)
      box.addEventListener("pointerdown", (event) => { if (event.button === 0) { event.preventDefault(); chosen = chosen === a.name ? "" : a.name; draw(); later(); } });
      for (const side of ["l", "r", "t", "b"]) {
        const grip = h("i", { className: "lp-edge " + side, title: "Drag to move this edge (an edge shared with another area moves both)" });
        grip.addEventListener("pointerdown", (event) => startDrag(event, i, side));
        box.append(grip);
      }
      return box;
    });
    // While dragging: the theme's margins, which edges catch at.
    if (drag) {
      const m = h("div", { className: "lp-room" });
      Object.assign(m.style, { left: R.x * k + "px", top: R.y * k + "px", width: R.w * k + "px", height: R.h * k + "px" });
      parts.unshift(m);
    }
    layer.replaceChildren(...parts);
  }

  // Dragging an edge: the slide's areas get boxes of their own; an edge another area shares (the same line, side by
  // side) moves with it, a divider; edges catch at halves, thirds and quarters and at the other areas' edges.
  const SIDES = { l: ["x", 0, -1], r: ["x", 0, 1], t: ["y", 1, -1], b: ["y", 1, 1] };
  const edgeOf = (f, side) => (side === "l" ? f[0] : side === "r" ? f[0] + f[2] : side === "t" ? f[1] : f[1] + f[3]);
  const across = (f, axis) => (axis === "x" ? [f[1], f[1] + f[3]] : [f[0], f[0] + f[2]]);
  function startDrag(event, i, side) {
    if (event.button !== 0 || !draft) return;
    event.preventDefault();
    event.stopPropagation();
    const slide = read();
    if (!slide) return;
    const start = fractions(slide), axis = SIDES[side][0], at = edgeOf(start[i], side);
    const span = across(start[i], axis);
    const opposite = { l: "r", r: "l", t: "b", b: "t" }[side];
    // What moves: this edge, and the facing edges of areas beside it along the same line.
    const moves = [[i, side]];
    start.forEach((f, j) => {
      if (j === i) return;
      const s = across(f, axis), meet = Math.min(span[1], s[1]) - Math.max(span[0], s[0]) > 0.01;
      if (meet && Math.abs(edgeOf(f, opposite) - at) < 0.03) moves.push([j, opposite]);
      else if (meet && Math.abs(edgeOf(f, side) - at) < 0.002) moves.push([j, side]);
    });
    const R = room(), section = host().slideShown(), rect = section.getBoundingClientRect(), k = rect.width / W();
    const size = axis === "x" ? R.w : R.h;
    // (the theme's margins are 0 and 1; the slide's own edges lie outside them, for a picture to the edge)
    const others = [0, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1, axis === "x" ? -R.x / R.w : -R.y / R.h, axis === "x" ? (W() - R.x) / R.w : (H() - R.y) / R.h];
    start.forEach((f, j) => { if (!moves.some(([m]) => m === j)) for (const s of ["l", "r", "t", "b"]) if (SIDES[s][0] === axis) others.push(edgeOf(f, s)); });
    drag = { from: axis === "x" ? event.clientX : event.clientY, i, side, moves, start, boxes: start.map((f) => f.slice()), text: source(), before: source(), moving: new Set(moves.map(([m]) => m)), changed: false };
    root.classList.add("lp-dragging");
    // (on the window: the areas are drawn anew while dragging, so the handle pressed is soon another element)
    const target = window;
    const move = (now) => {
      if (!drag) return;
      let v = at + ((axis === "x" ? now.clientX : now.clientY) - drag.from) / k / size;
      const near = others.find((o) => Math.abs(o - v) < 0.012);
      if (near !== undefined && core.pref("editor.snap", true) !== false) v = near;
      // Each moved area keeps at least a little room.
      for (const [j, s] of moves) {
        const f = start[j], lo = s === "l" || s === "t";
        const far = lo ? edgeOf(f, s === "l" ? "r" : "b") : edgeOf(f, s === "r" ? "l" : "t");
        v = lo ? Math.min(v, far - 0.04) : Math.max(v, far + 0.04);
      }
      drag.boxes = start.map((f) => f.slice());
      for (const [j, s] of moves) {
        const f = drag.boxes[j];
        if (s === "l") { f[2] = f[0] + f[2] - v; f[0] = v; } else if (s === "r") f[2] = v - f[0];
        else if (s === "t") { f[3] = f[1] + f[3] - v; f[1] = v; } else f[3] = v - f[1];
      }
      drag.changed = Math.abs(v - at) > 0.0005;
      drag.text = setBoxes(drag.boxes, true) || drag.text;
      later();
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
      const done = drag;
      drag = null;
      root.classList.remove("lp-dragging");
      if (!done) return;
      if (done.changed) keep(done.text); else show();
      draw();
      later();
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  }
  // Esc during a drag puts the areas back, nothing changed (CLAUDE.md's Esc rule: only what is unfinished).
  window.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !drag) return;
    event.preventDefault();
    event.stopImmediatePropagation(); // (the editor's own Esc below would leave it)
    const was = drag;
    drag = null;
    root.classList.remove("lp-dragging");
    show(was.before);
    later();
  }, true);
  // While a layout is edited the keys are its own: Ctrl+Z and Ctrl+Y step its changes, Esc lets go of the chosen area and
  // then leaves it (asked when changed), and nothing else reaches the slide underneath (fields in the panel and dialogs type as ever).
  window.addEventListener("keydown", (event) => {
    if (!draft || drag || !isOpen()) return;
    const t = event.target;
    if (t && t.closest && t.closest("input:not([type=checkbox]), textarea, dialog, [contenteditable=true]")) return;
    if (core.keys.is(event, "editor.undo") || core.keys.is(event, "editor.redo")) {
      event.preventDefault();
      event.stopPropagation();
      step(core.keys.is(event, "editor.undo"));
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      if (chosen) { chosen = ""; draw(); later(); } else stop(true);
      return;
    }
    // (a number chooses the area that has it, for the keyboard)
    if (/^[1-9]$/.test(event.key) && !event.ctrlKey && !event.metaKey && !event.altKey && !(t && t.closest && t.closest("select")) && read().areas.some((x) => x.name === event.key)) {
      event.preventDefault();
      event.stopPropagation();
      chosen = event.key;
      draw();
      later();
      return;
    }
    if (t && t.closest && t.closest(".sp-panel, .sp-rail, .mb-bar, .mb-menu, .edit-bar")) return;
    if (["Tab", "F1", "F5"].includes(event.key) || ((event.ctrlKey || event.metaKey) && /^[sp]$/i.test(event.key))) return;
    event.preventDefault();
    event.stopPropagation();
  }, true);

  function begin(given) {
    kit = given;
    layer = h("div", { className: "edit-ui lp-layer", hidden: true });
    document.body.append(layer);
    if (window.Reveal) window.Reveal.on("slidechanged", () => { if (!draft) return; const lost = touched(); drop(false); if (isOpen()) window.SlidePanel.draw(); if (lost) toast("Left the layout editor for another slide: its changes were not saved."); });
    addEventListener("resize", later);
    new MutationObserver(later).observe(root, { attributes: true, attributeFilter: ["class"] });
    // The zoom and the room around the slide move it without a resize of the window.
    new MutationObserver(later).observe(document.querySelector(".reveal") || document.body, { attributes: true, attributeFilter: ["style"], subtree: true });
    later();
  }

  return { begin, start, stop, draw, head, step, later, read, fractions, fracOf, pxOf, write4, hasBoxes, room, shows, layoutShows, change, setContinues, ticks, slotOf, lookOf, defaultOf, label, isOpen,
    draft: () => draft, dragging: () => !!drag, showing: () => showing, refresh: () => { show(); draw(); } };
})();
