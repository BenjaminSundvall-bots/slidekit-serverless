# An example library in format 2.0

Format 2.0 written down (format/SPEC.md §3, Things and wrappers), as the tool writes it since 0.5: every thing
on a slide is a `<div class="el el-<type>">` holding what it shows. Its slides hold every type between
them: text (a title, a quote and an equation among it), picture, video, audio, table, chart, QR code, code, shape,
line, contents and groups inside groups, with placeholders, steps, ids, hidden and locked things.
`python format/validate.py format/examples/library-2.0` finds nothing wrong with it.
