# format/

The slide-deck format: what a library of slides and presentations is, written down so that any
tool can read and write it. It binds the slide-deck tools together: the editor, the viewer and
future sister tools depend on it, and on nothing else of each other.

- [SPEC.md](SPEC.md): the specification (prose, with reference sections made from the schemas).
- [schemas/](schemas/): JSON Schemas for presentation.json, theme.json, a layout, library.json and
  a slide's comments.json.
- [rules/slide-html.json](rules/slide-html.json): what a slide.html may hold.
- [version.json](version.json): the format's one version, and the major versions read (`reads`).
- [validate.py](validate.py): `python format/validate.py <library>` (standard library only).
- [docs.py](docs.py): writes SPEC.md's reference sections (`--check`: are they up to date?).
- [fontfile.py](fontfile.py): what family, weight and style a font file of a library's `fonts/` is.
- [sanitize.py](sanitize.py): a slide's HTML without what a reader must not run (SPEC §6); the tool's
  export writes slides through it, the validator tests addresses with it, and `app/core/sanitize.js`
  is the same rules in the browser.
- [examples/library](examples/library/): a small valid library;
  [examples/library-2.0](examples/library-2.0/): one holding every type of thing;
  [examples/invalid](examples/invalid/): libraries with one thing wrong each, for the validator's own
  checks (`wrap-*`: a thing written wrong).
- [CHANGELOG.md](CHANGELOG.md): the format's own changes.

How a change to the format flows: change the schema or the rules (the source), the code that reads
or writes it and SPEC.md's prose in one commit; run `./slide format-docs` to regenerate the
reference sections; format-check then validates the examples, the tool's tutorial and the fixtures,
round-trips the examples through the tool, checks that every library the checks write is valid,
and that the version is the same everywhere. A change that breaks readers bumps the version and adds
a line to CHANGELOG.md.

How it talks to the others: nothing in this folder imports the tool. The tool reads and writes what
is described here (`app/backend/deck.py` the files, `app/theme/deck.js` the drawing of a slide's HTML,
`app/backend/references.py` with `bibtex.py` the references, `app/backend/fonts.py` with `fontfile.py` the
library's fonts, `app/convert/html_out.py` with `sanitize.py` the export's slides), and `./slide validate` runs `validate.py`
on a library; the Claude skill in `plugin/` teaches the same format in plain words.
