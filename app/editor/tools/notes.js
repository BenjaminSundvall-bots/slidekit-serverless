// tools/notes.js: the Slide notes' row (toolbar.js GROUPS.handout), ids "notes-…": a heading, bold, italic, a link,
// lists, maths, a box, the speaker notes in the document, a quote, a picture. Their definitions stay in manuscript.js
// (SlideManuscript.noteTools): each acts on its own state there, the field being typed in and the view's settings.
(() => {
  window.SlideTools.register(window.SlideManuscript.noteTools());
})();
