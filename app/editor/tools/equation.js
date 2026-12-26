// tools/equation.js: Insert → Equation (a new text box holding one display formula, \[ \], its TeX typed; editor/maths.js
// draws it: there is no equation thing, an equation is text) and, while typing, an equation in the line of text at the cursor.
(() => {
  const host = window.SlideEditor.host;
  const { onSlide } = window.SlideToolbar;
  // (half the slide wide, not the example's own width, so that what is typed and a display line have room)
  window.SlideTools.type("equation", { size: { w: Math.round(host.W / 2) }, make: () => host.el("p", {}, "\\[x\\]") });
  window.SlideTools.register([
    { id: "ins-maths", name: "Equation", key: "editor.insert-equation", tip: "Equation (TeX)", icon: "tex", ppt: "Equation", gs: "Equation", state: onSlide, run: (c) => c.host.addMaths() },
    // While typing: an equation in the text, at the cursor (its TeX between \( and \), drawn when typing ends).
    { id: "inline-maths", name: "Equation at the cursor", tip: "Equation at the cursor, in the line of text", icon: "tex", state: (c) => (c.host.editing ? {} : null), run: (c) => c.host.inlineMaths() },
  ]);
})();
