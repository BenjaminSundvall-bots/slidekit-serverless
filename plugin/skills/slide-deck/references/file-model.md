# The file model

The format is written down in the tool: **`<tool>/format/SPEC.md`** (the slide-deck format, with
reference tables made from its JSON Schemas). Read it for anything about the files: the library's
layout, what a slide.html may hold (elements, attributes, classes, markers, shapes), the
presentation JSON, themes and layouts, ids. This page only orients; it does not repeat the spec, so
it cannot drift from it.

**After every change, validate**: `<tool>/slide validate` (or `python <tool>/format/validate.py
<library>`). It says `file:line: error|warning: …`; fix every error before saying you are done.
`<tool>/format/examples/library` is a small valid library to copy the form from.

In short:

- A slide is a folder, `slides/<topic>/<id>/slide.html`, one `<section id="quiet-otter" class="<layout>">`,
  with every file it uses beside it, named relative to the folder. Never change or copy an id. Its folder is
  its id; its name is `data-name="…"` on the section (else its first heading, else its first words).
- A presentation is a folder, `presentations/<name>/presentation.json` (with its own `"id"`), naming
  slides by id in an outline of sections; its `brief.md` beside it. Read the brief before writing.
- `./slide new <name>` writes the presentation with the theme `generic` unless told
  otherwise, and the brief from a template (or the source's, marked `UPDATE ME`, with `--from`).
- Write files as the tools do: one element (or one outline item) per line, two spaces of indentation.
- Themes and layouts: the library's `themes/<name>/` and `layouts/<name>.json` first, then the
  tool's own (`<tool>/app/theme/themes/`, `<tool>/app/theme/layouts/`). Copy the form of `generic` and
  `generic-dark` (`"extends"`).
