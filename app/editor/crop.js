// crop.js: cropping a picture or a shape, as in PowerPoint (2026-12-03, Benjamin). A double click on a
// selected picture, or Crop in the row of tools (a picture's or a shape's), shows the whole picture
// with the part that is shown framed and the rest dimmed. The frame's eight handles move its sides and
// corners; a drag inside the frame moves the picture under it. Enter, Esc or a click outside keeps the
// crop (the Esc rule: nothing done is thrown away), Ctrl+Z undoes it; Cancel in the small bar leaves it
// as it was.
//
// In the file (format/SPEC.md, shapes): the element's box is the part shown, so the picture does not
// move on the slide when it is cropped. A picture keeps its crop as object-view-box: inset(t% r% b% l%)
// with its width and height (theme/deck.js shows it in browsers without object-view-box), a shape as
// data-crop="t r b l", drawn whole and shown through its viewBox (SlideShapes.geometry).
window.SlideCrop = (() => {
  let now = null; // the crop being made: { el, shown, full, frame, start, layer, bar, … } in slide px
  const host = () => window.SlideEditor && window.SlideEditor.host;
  const isShape = (el) => !!el && el.localName === "svg" && el.classList.contains("shape") && !window.SlideShapes.isLine(el.getAttribute("data-shape") || "");
  const can = (el) => !!el && ((el.localName === "img" && !el.hasAttribute("data-placeholder")) || isShape(el));
  const insetOf = (el) => window.SlideShapes.cropOf(el.localName === "img" ? host().styleOf(el, "object-view-box") : el.getAttribute("data-crop"));
  const cropped = (el) => can(el) && insetOf(el).some(Boolean);
  const MIN = 12;

  function open() {
    const h = host();
    const el = h && h.selected && h.inner(h.selected); // (the picture or shape inside its wrapper)
    if (now || !can(el) || h.also.length || h.whenPictures(open, [])) return false;
    h.endText();
    const shown = h.liveOf(el);
    if (!shown) return false;
    // A turned picture or shape is cropped straight: not yet (the frame would have to turn with it).
    if (h.turnOf && h.turnOf(shown)) { h.toast("Straighten it first (Arrange → Rotate → Straighten), crop it, then turn it again."); return false; }
    const inset = insetOf(el), vis = h.rectOf(shown);
    const fw = vis.w / (1 - (inset[1] + inset[3]) / 100), fh = vis.h / (1 - (inset[0] + inset[2]) / 100);
    const full = { x: vis.x - inset[3] / 100 * fw, y: vis.y - inset[0] / 100 * fh, w: fw, h: fh };
    const section = h.slideShown();
    // The whole picture, drawn in place of the element while cropping (the element itself is hidden).
    let ghost;
    if (el.localName === "img") {
      ghost = document.createElement("img");
      ghost.src = shown.currentSrc || shown.src;
      ghost.alt = "";
    } else {
      ghost = shown.cloneNode(true);
      ghost.removeAttribute("id");
      ghost.removeAttribute("data-crop");
      ghost.setAttribute("viewBox", `0 0 ${fw} ${fh}`);
      ghost.setAttribute("preserveAspectRatio", "none");
    }
    ghost.removeAttribute("style");
    ghost.setAttribute("class", "crop-ghost");
    const whole = h.el("div", { className: "edit-ui crop-whole" });
    const frame = h.el("div", { className: "crop-frame" });
    for (const k of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) { const dot = h.el("i", { className: "crop-handle" }); dot.dataset.h = k; frame.append(dot); }
    whole.append(ghost, frame);
    section.append(whole);
    const bar = h.el("div", { className: "edit-ui tb-crop-bar crop-bar" }, h.el("span", {}, "Drag the frame's handles, or the picture inside it. Enter keeps the crop."));
    bar.append(
      h.button("No crop", "Show the whole picture again", () => { now.frame = { ...now.full }; draw(); }),
      h.button("Cancel", "Leave the crop as it was", () => close(false)),
      h.button("Done", "Keep this crop (Enter, Esc or a click outside)", () => close(true), { className: "edit-done" }));
    document.body.append(bar);
    now = { el, shown, full, frame: { ...vis }, start: { inset, vis }, whole, frameEl: frame, bar, visibility: shown.style.visibility };
    shown.style.visibility = "hidden";
    document.documentElement.classList.add("cropping");
    whole.addEventListener("pointerdown", press);
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("keydown", keys, true);
    draw();
    return true;
  }

  // The whole picture where it is, the frame over it, the bar under it (on screen).
  function draw() {
    const { full, frame, whole, frameEl, bar } = now;
    Object.assign(whole.style, { left: full.x + "px", top: full.y + "px", width: full.w + "px", height: full.h + "px" });
    // (--k undoes the slide's scaling, so the handles keep their size on screen at any zoom, as editor.css's do)
    const shown = host().slideShown();
    whole.style.setProperty("--k", String(1 / (shown.getBoundingClientRect().width / (shown.offsetWidth || 1280) || 1)));
    Object.assign(frameEl.style, { left: frame.x - full.x + "px", top: frame.y - full.y + "px", width: frame.w + "px", height: frame.h + "px" });
    const r = frameEl.getBoundingClientRect(), w = whole.getBoundingClientRect();
    bar.style.left = Math.max(8, Math.min(innerWidth - bar.offsetWidth - 8, r.left)) + "px";
    bar.style.top = Math.min(innerHeight - bar.offsetHeight - 8, Math.max(r.bottom, w.bottom) + 10) + "px";
  }

  // A press on a handle moves that side or corner of the frame; inside the frame it moves the picture under it.
  function press(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const h = host(), start = h.point(event), handle = event.target.closest(".crop-handle");
    const kind = handle ? handle.dataset.h : event.target.closest(".crop-frame") ? "pan" : null;
    if (!kind) return;
    const was = { full: { ...now.full }, frame: { ...now.frame } };
    now.whole.setPointerCapture(event.pointerId);
    const move = (e) => {
      const p = h.point(e), dx = p.x - start.x, dy = p.y - start.y;
      const full = { ...was.full }, f = { ...was.frame };
      if (kind === "pan") {
        // The picture moves under the frame, never leaving a part of the frame empty.
        full.x = Math.min(f.x, Math.max(f.x + f.w - full.w, full.x + dx));
        full.y = Math.min(f.y, Math.max(f.y + f.h - full.h, full.y + dy));
        now.full = full;
      } else {
        let left = f.x, top = f.y, right = f.x + f.w, bottom = f.y + f.h;
        if (kind.includes("w")) left = Math.max(full.x, Math.min(right - MIN, left + dx));
        if (kind.includes("e")) right = Math.min(full.x + full.w, Math.max(left + MIN, right + dx));
        if (kind.includes("n")) top = Math.max(full.y, Math.min(bottom - MIN, top + dy));
        if (kind.includes("s")) bottom = Math.min(full.y + full.h, Math.max(top + MIN, bottom + dy));
        now.frame = { x: left, y: top, w: right - left, h: bottom - top };
      }
      draw();
    };
    const up = () => { now.whole.removeEventListener("pointermove", move); now.whole.removeEventListener("pointerup", up); now.whole.removeEventListener("pointercancel", up); };
    now.whole.addEventListener("pointermove", move);
    now.whole.addEventListener("pointerup", up);
    now.whole.addEventListener("pointercancel", up);
  }
  // A click anywhere else keeps the crop (and does nothing more, as in PowerPoint's crop).
  function outside(event) {
    if (!now || now.whole.contains(event.target) || now.bar.contains(event.target)) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  }
  function keys(event) {
    if (!now) return;
    const mod = event.ctrlKey || event.metaKey;
    if (event.key === "Enter" || event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(true); }
    else if (mod && event.key.toLowerCase() === "z") { event.preventDefault(); event.stopPropagation(); close(false); }
    else if (/^(Arrow|Delete|Backspace|Tab)/.test(event.key)) { event.preventDefault(); event.stopPropagation(); } // (nothing else moves or goes while cropping)
  }

  // Ends cropping; `keep` writes the crop as one step (Ctrl+Z takes it back).
  function close(keep) {
    if (!now) return;
    const { el, shown, full, frame, start, whole, bar, visibility } = now;
    now = null;
    whole.remove();
    bar.remove();
    shown.style.visibility = visibility;
    document.documentElement.classList.remove("cropping");
    document.removeEventListener("pointerdown", outside, true);
    document.removeEventListener("keydown", keys, true);
    const h = host();
    const r1 = (n) => Math.max(0, Math.round(n * 10) / 10);
    const inset = [(frame.y - full.y) / full.h, (full.x + full.w - frame.x - frame.w) / full.w, (full.y + full.h - frame.y - frame.h) / full.h, (frame.x - full.x) / full.w].map((n) => r1(n * 100));
    const same = inset.every((n, k) => Math.abs(n - start.inset[k]) < 0.1) && Math.abs(frame.x - start.vis.x) < 0.5 && Math.abs(frame.y - start.vis.y) < 0.5;
    if (!keep || same) { h.reselect(); return; }
    set(el, inset, frame);
  }

  // Writes a crop: the part shown as the element's box, and the inset of the whole in the file.
  function set(el, inset, frame) {
    const h = host(), none = !inset.some(Boolean), px = (n) => Math.round(n) + "px";
    const changes = { width: px(frame.w), height: px(frame.h) };
    if (h.lifted(el)) { const o = h.originOf(el); Object.assign(changes, { left: px(frame.x - o.x), top: px(frame.y - o.y) }); }
    if (el.localName === "img") changes["object-view-box"] = none ? null : `inset(${inset.map((n) => n + "%").join(" ")})`;
    else if (none) el.removeAttribute("data-crop");
    else el.setAttribute("data-crop", inset.join(" "));
    h.setStyle(el, changes);
    h.commitSelect(el);
  }

  // ---------------------------------------------------------------- large pictures (editor.js offers it when one is added)
  // A picture is never made smaller by itself: a photo straight from a phone is offered a smaller
  // copy, once, in a note that goes by itself (Keep original is what happens if nothing is chosen).
  // "Shrink picture…" among a picture's tools does the same later. Shrinking replaces the file in
  // the slide's folder (its name stays, so the slide's text does not change); a version of its own.
  const SLIDE_PIXELS = 1280 * 720;
  const FIT = [2560, 1440]; // twice the slide each way: sharp on a high-density screen and a projector
  const mb = (bytes) => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + " MB" : Math.round(bytes / 1024) + " kB";
  const isLarge = (picture, bytes, type) => !/svg|gif/.test(type || "") && (bytes > 1048576 || picture.naturalWidth * picture.naturalHeight > 2 * SLIDE_PIXELS);
  function offerShrink(path, picture, bytes) {
    const { button, el } = host();
    document.querySelectorAll(".edit-large").forEach((old) => old.remove());
    const keep = button("Keep original", "Leave the picture as it is (also what happens if you choose nothing)", () => note.remove());
    const shrink = button("Shrink to fit slide", `Replace the file by a copy of at most ${FIT[0]}×${FIT[1]}, enough for the slide on any screen`, async () => { note.remove(); await shrinkPicture(path); });
    const note = el("div", { className: "edit-ui edit-large", role: "status" },
      el("span", {}, `Large picture (${picture.naturalWidth}×${picture.naturalHeight}, ${mb(bytes)}).`), shrink, keep);
    document.body.append(note);
    setTimeout(() => note.remove(), 12000);
  }
  async function shrinkPicture(path) {
    const { deck, toast, folderUrl } = host();
    try {
      const picture = new Image();
      picture.src = `${folderUrl()}${path}?v=${Date.now()}`;
      await picture.decode();
      const k = Math.min(1, FIT[0] / picture.naturalWidth, FIT[1] / picture.naturalHeight);
      if (k >= 1) { toast("This picture is no larger than the slide needs already."); return false; }
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(picture.naturalWidth * k);
      canvas.height = Math.round(picture.naturalHeight * k);
      canvas.getContext("2d").drawImage(picture, 0, 0, canvas.width, canvas.height);
      const type = /\.jpe?g$/i.test(path) ? "image/jpeg" : /\.webp$/i.test(path) ? "image/webp" : "image/png";
      const blob = await new Promise((done) => canvas.toBlob(done, type, 0.9));
      const response = await fetch(`/api/upload-asset?slide=${encodeURIComponent(deck.slides[window.SlideEditor.internal.index].file)}&name=${encodeURIComponent(path)}&replace=1`, {
        method: "POST", headers: { "X-Slide-Deck": "1", "Content-Type": type }, body: blob });
      const answer = await response.json();
      if (!response.ok) throw new Error(answer.error || response.statusText);
      // The page shows the new file (the name is the same: the browser is told it changed).
      document.querySelectorAll(`.reveal img[src="${CSS.escape(path)}"], .reveal img[src^="${CSS.escape(folderUrl() + path)}"]`).forEach((img) => { img.src = `${folderUrl()}${path}?v=${Date.now()}`; });
      toast(`Shrunk to ${canvas.width}×${canvas.height}, ${mb(blob.size)}.` + (answer.history ? ` No version was recorded: ${answer.history}` : ""), !!answer.history);
      return true;
    } catch (error) {
      toast("Not shrunk: " + error.message, true);
      return false;
    }
  }
  async function shrinkAsked(img) {
    const { toast, folderUrl } = host(), { ask } = window.SlideEditor.internal;
    const path = img.getAttribute("src") || "";
    if (/^(?:[a-z]+:|\/)/i.test(path)) { toast("Only a picture of this slide's own folder can be shrunk.", true); return; }
    const picture = new Image();
    picture.src = `${folderUrl()}${path}?v=${Date.now()}`;
    await picture.decode().catch(() => {});
    const choice = await ask("Shrink this picture?", [
      `${path} is ${picture.naturalWidth}×${picture.naturalHeight}. Its file is replaced by a copy of at most ${FIT[0]}×${FIT[1]}, which the slide shows the same on any screen.`,
      "Ctrl+Z cannot bring the original back: it is replaced on disk. The version history keeps it only if it was recorded before (in Automatic history, a version earlier than this visit).",
    ], [["cancel", "Cancel"], ["shrink", "Shrink"]], "cancel");
    if (choice === "shrink") await shrinkPicture(path);
  }

  return {
    can, cropped, open, isLarge, offerShrink, shrinkAsked,
    // For the checks: crop the selected element to `inset` (top right bottom left, percent of the whole) without a pointer.
    set(inset) {
      if (!now && !open()) return;
      const { full } = now;
      const [t, r, b, l] = inset;
      now.frame = { x: full.x + l / 100 * full.w, y: full.y + t / 100 * full.h, w: full.w * (1 - (l + r) / 100), h: full.h * (1 - (t + b) / 100) };
      close(true);
    },
    active: () => !!now,
  };
})();
