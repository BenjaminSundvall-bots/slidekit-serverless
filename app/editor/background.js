// background.js: the Background panel (the rail's Background; panel.js loads it when first opened). The slide's colour
// (the one colour picker, tools/slide.js backgroundPick) and a picture behind everything on the slide: from the computer,
// from another slide of the library, or pasted; copied into the slide's own folder, as every picture is.
//
// The file form is reveal.js's own (format/SPEC.md, a slide's background): data-background-image, data-background-size
// "contain" for the whole picture (without it the picture fills the slide, its edges cut), and data-background-opacity,
// how much of the picture shows over the slide's background colour. The veil is that colour: Darken is the Dark
// background (class bg-dark, light text), Lighten the White one (bg-white, dark text), so the text's colour follows.
window.SlideBackground = (() => {
  const core = window.SlideCore, h = core.h;
  const host = () => window.SlideEditor.host;
  const { row } = window.SlidePanel;
  core.load("/editor/background.css");
  const VEILS = [["", "None", "The picture as it is"], ["bg-dark", "Darken", "Darker, with light text on it"], ["bg-white", "Lighten", "Lighter, with dark text on it"]];
  const FITS = [["", "Fill the slide", "The picture covers the slide; what does not fit is cut at its edges"], ["contain", "Whole picture", "All of the picture shows; the slide's colour shows beside it"]];
  const note = (text) => h("p", { className: "sp-note" }, text);
  const redraw = () => window.SlidePanel.draw();
  let listing = false, found = null, asked = "";

  // One of a few, as buttons side by side.
  function choice(name, items, now, pick) {
    return h("div", { className: "bg-choice", role: "radiogroup", "aria-label": name }, ...items.map(([value, label, tip]) => {
      const b = h("button", { type: "button", className: value === now ? "on" : "", role: "radio", "aria-checked": String(value === now), title: tip }, label);
      b.addEventListener("click", () => pick(value));
      return b;
    }));
  }
  async function take(blob) {
    if (!/^image\//.test(blob.type || "")) { host().toast("Only a picture can be the background.", true); return; }
    const path = await host().uploadAs(blob);
    if (!path) return;
    listing = false;
    host().setBackgroundPicture({ image: path });
  }
  async function paste() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const type = item.types.find((t) => t.startsWith("image/"));
        if (type) { const blob = await item.getType(type); await take(new File([blob], "pasted-background." + type.split("/")[1].replace("jpeg", "jpg").replace(/\+.*/, ""), { type })); return; }
      }
      host().toast("There is no picture on the clipboard: copy one first.");
    } catch (error) { host().toast("The browser did not let the page read the clipboard. Paste the picture on the slide with Ctrl+V, or choose it from a file.", true); }
  }
  // The pictures of the library's slides, newest first, searched by the slide's address and the file's name.
  function library() {
    const grid = h("div", { className: "bg-grid" });
    const field = h("input", { type: "search", placeholder: "Search by folder or file name", "aria-label": "Search the library's pictures", value: asked });
    const show = () => {
      const words = asked.toLowerCase().split(/\s+/).filter(Boolean);
      const all = (found || []).filter((p) => words.every((w) => p.path.toLowerCase().includes(w)));
      grid.replaceChildren(...all.slice(0, 60).map((p) => {
        const b = h("button", { type: "button", title: p.path }, h("img", { src: p.url, alt: p.path, loading: "lazy" }));
        b.addEventListener("click", async () => {
          try { const blob = await (await fetch(p.url)).blob(); await take(new File([blob], p.path.split("/").pop(), { type: blob.type })); } catch (error) { host().toast("Not added: " + error.message, true); }
        });
        return b;
      }));
      if (!all.length) grid.append(note(found ? "No picture found." : "Looking…"));
      else if (all.length > 60) grid.append(note(`The newest 60 of ${all.length}: search for the others.`));
    };
    field.addEventListener("input", () => { asked = field.value; show(); });
    show();
    core.get("/api/library-pictures").then((got) => { found = got.pictures; show(); }, () => { found = []; show(); });
    return [field, grid];
  }

  function draw(body) {
    const h0 = host(), cls = h0.background(), own = h0.backgroundColour(), picture = h0.backgroundPicture();
    const now = own || ((window.SlideSlideTools.BACKGROUNDS.find((x) => x[0] === cls) || [, "The layout's own"])[1]);
    const colour = row("Background colour…", "Now: " + now, false, () => window.SlideSlideTools.backgroundPick(colour));
    colour.prepend(h("i", { className: "tb-swatch " + (cls ? "bg " + cls : "bg none"), style: own ? `background:${own}` : "" }));
    body.append(note("This slide's background: its layout's own, a colour, or a picture behind everything on the slide."), h("h4", {}, "Colour"), colour, h("h4", {}, "Picture"));
    if (picture.image) body.append(h("div", { className: "bg-now" }, h("img", { src: h0.folderUrl() + picture.image, alt: "The background picture: " + picture.image })));
    const named = (name, b) => { b.dataset.bg = name; return b; };
    body.append(named("file", row("From this computer…", "", false, () => h0.pickFile("image/*", take))),
      named("library", row("From the library…", "A picture another slide has", listing, () => { listing = !listing; redraw(); })),
      ...(listing ? library() : []),
      named("paste", row("Paste a picture", "One copied from anywhere", false, paste)));
    if (!picture.image) return;
    body.append(named("remove", row("Remove the picture", "", false, () => h0.setBackgroundPicture({ image: "" }))));
    body.append(h("h4", {}, "Fit"), choice("Fit", FITS, picture.size === "contain" ? "contain" : "", (size) => h0.setBackgroundPicture({ size })));
    const veil = VEILS.some(([id]) => id === cls) ? cls : "", amount = Math.round((1 - picture.opacity) * 100);
    // (Darken and Lighten start at 40 %; None takes the colour a veil put there away with it.)
    body.append(h("h4", {}, "Veil, for text to be read on it"), choice("Veil", VEILS, amount ? veil : "", (id) => h0.setBackgroundPicture({ veil: id, opacity: id ? (amount ? picture.opacity : 0.6) : 1 })));
    if (!amount) return;
    const said = h("output", {}, amount + " %");
    const slider = h("input", { type: "range", min: 5, max: 95, step: 5, value: amount, "aria-label": "How strong the veil is" });
    // (While it is dragged only the slide drawn changes; let go, the file: one step for Ctrl+Z.)
    slider.addEventListener("input", () => {
      said.textContent = slider.value + " %";
      const drawn = window.Reveal.getCurrentSlide().slideBackgroundContentElement;
      if (drawn) drawn.style.opacity = String(1 - slider.value / 100);
    });
    slider.addEventListener("change", () => h0.setBackgroundPicture({ opacity: 1 - slider.value / 100 }));
    body.append(h("label", { className: "bg-veil" }, slider, said));
  }
  const spec = { label: "Background", short: "Back\u00ADground", icon: "background", tip: "Background: this slide's" };
  window.SlidePanel.add("background", { ...spec, draw });
  return { draw };
})();
