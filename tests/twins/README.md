# tests/twins

The format 1 twins of `format/examples/library-2.0`: the same slides, ids and presentation, with every thing
written as format 1 writes it (a bare heading, paragraph, picture, table, `svg.shape`; `div.text-box`,
`div.group`) instead of in its wrapper (`<div class="el el-…">`). `migrate-check` migrates a copy of it with
`./slide migrate` (docs/PLAN-0.5.md, step 3).

Until step 6 the reader drew a slide and its twin alike, pixel for pixel (`scripts/parity.py twins
format/examples/library-2.0 tests/twins <folder>`). Since step 6 the reader draws format 2.0 only, so this library
is no longer drawn as 0.4 drew it; to compare its pictures, draw it with a 0.4 tool (`parity.py shoot … --tool`).

Where format 1 has no exact form for a 2.0 slide, the twin writes what draws the same: the data slide's table has
`size-s` on its wrapper in 2.0, a size that multiplies with the table's own 0.85em, so its twin sets
`font-size: 0.68em` on the table; a video's `data-w="fill"` is on the bare `<youtube-video>`. Edit both libraries
together; the format check validates library-2.0, not this one.
