// tools/picture.js: a picture's tools, the row's Picture and Details groups: crop, fit or fill, its corners, replace,
// shrink, alt text and its own size again. A crop is the image's object-view-box (editor/crop.js).
(() => {
  const host = window.SlideEditor.host;
  const { openMenu, changed, ask, attribute, tagOf } = window.SlideToolbar;
  // (`size`: the most a dropped picture takes, either way; its height where the file does not say its size)
  window.SlideTools.type("picture", { size: { w: 480, h: 300 }, make: (src) => { const el = document.createElement("img"); el.setAttribute("src", src); el.setAttribute("alt", ""); return el; } });
  function crop() { if (window.SlideCrop) window.SlideCrop.open(); } // the crop frame on the slide, for pictures and shapes: editor/crop.js
  // (a double click on a picture crops it: Benjamin, 2026-12-03)
  window.SlideTools.type("picture", { double: (c) => { if (c.el.localName !== "img" || !window.SlideCrop || !window.SlideCrop.can(c.el)) return false; crop(); return true; } });
  function fitOrFill() {
    if (host.whenPictures(fitOrFill, [])) return; // (measures: not before the slide's pictures are here, editor.js)
    const el = host.selected, shown = host.liveOf(el);
    host.endText();
    // Filling needs a box of its own: the picture keeps the size it has now and is cut to fill it.
    if (host.styleOf(el, "object-fit") === "cover") host.setStyle(el, { "object-fit": null });
    else {
      const r = host.rectOf(shown);
      host.lift(el);
      host.setStyle(el, { width: Math.round(r.w) + "px", height: Math.round(r.h) + "px", "object-fit": "cover" });
    }
    changed(true);
    host.reselect(el);
  }
  function resetSize() {
    const el = host.selected;
    host.setStyle(el, { width: null, height: null, "object-fit": null, "object-view-box": null, "object-position": null });
    changed(true);
    host.reselect(el);
  }
  window.SlideTools.register([
    { id: "crop", name: "Crop", icon: "crop", type: "toggle", ppt: "Crop", gs: "Crop image",
      state: (c) => (c.kind === "line" ? null : { on: !!(window.SlideCrop && window.SlideCrop.cropped(c.el)), enabled: c.kind === "shape" || tagOf(c) === "img", tip: c.kind === "picture" ? "Crop (double-click the picture too)" : undefined }), run: crop },
    { id: "fit", name: "Fill", icon: (s) => (s.on ? "fit" : "fill"), type: "toggle",
      state: (c) => { const filled = !!c.el && c.host.styleOf(c.el, "object-fit") === "cover"; return { on: filled, enabled: tagOf(c) === "img", tip: filled ? "Fit: show the whole picture" : "Fill: fill its box, cutting what is over" }; }, run: fitOrFill },
    // A picture's own corners (data-radius on its wrapper; the reader draws them on the <img>): the theme's without it.
    { id: "picture-corners", name: "Corners", icon: "corners", type: "choice", ppt: "Crop to Shape: Rounded Rectangle",
      state: (c) => { if (tagOf(c) !== "img") return null; const r = c.host.attr(c.el, "data-radius"); const said = r === null ? "the theme's" : r === "0" ? "square" : r + " px";
        return { on: r !== null, value: said, tip: `Corners: ${said} (how round the picture's corners are; the theme's unless set here)` }; },
      options: (c) => [["", "The theme's corners"], ["0", "Square"], ["6", "6 px"], ["18", "18 px"], ["30", "30 px"]].map(([v, label]) => ({ id: "picture-corners-" + (v || "theme"), label, radio: true,
        on: v ? c.host.attr(c.el, "data-radius") === v : c.host.attr(c.el, "data-radius") === null, run: () => attribute("data-radius", v || null) })),
      run: (c, b) => openMenu(b, window.SlideTools.get("picture-corners").options(c)) },
    { id: "replace", name: "Replace picture", tip: "Replace the picture", icon: "replace", ppt: "Change Picture", gs: "Replace image", state: (c) => ({ enabled: tagOf(c) === "img" }),
      run: () => host.pickFile("image/*", async (blob) => { const path = await host.uploadAs(blob); if (path) attribute("src", path); }) },
    { id: "shrink", name: "Shrink picture…", tip: "Shrink picture…: replace its file by a copy just large enough for the slide (asks first; cannot be undone)", icon: "smaller", ppt: "Compress Pictures", state: (c) => ({ enabled: tagOf(c) === "img" }), run: (c) => c.host.shrink(c.el) },
    { id: "alt", name: "Alt text", tip: "Alt text: what the picture shows, for those who cannot see it", icon: "alt", ppt: "Alt Text", gs: "Alt text", state: (c) => ({ enabled: tagOf(c) === "img" }),
      run: (c) => ask("What the picture shows (its alt text):", c.el.getAttribute("alt")).then((said) => { if (said !== null) attribute("alt", said); }) },
    { id: "reset-size", name: "Reset size", tip: "Its own size again (no crop, no fixed size)", icon: "reset", ppt: "Reset Picture & Size", gs: "Reset image", run: resetSize },
  ]);
})();
