# How light it is

Part of [the manual](README.md).

*`./slide …` on this page is the command line of a clone of the tool, written since 2026-12-26 as `python3 -B app/cli/main.py slide …`; the tool in the browser has no command line.*

There is no build step, no node, no framework besides reveal.js, and no font or script from
the internet (a font is fetched only when you ask for one by name). A presentation loads reveal.js
and only the plugins its slides use: one without code or maths loads neither the highlighter nor
KaTeX. The pen is fetched when a tool is first taken in hand, the Preferences popup when the cog
is first clicked, and the Code panel when first opened. A presentation that is shown, the
audience's window while presenting, a thumbnail and an exported file fetch nothing of the editor,
and no page fetches another page's files; the checks look at what each page asked for.

The numbers are not written here, because they go out of date: `docs/BENCH-RESULTS.md` has the
latest from one laptop, made by the command below at a release, and a release's page shows a short
table against the release before it.

**Measure it yourself.** From a checkout of the tool (git clone), `./slide bench` takes about a minute and prints how fast and how light the
tool is on your computer: how long the library page, the editor and Read take to open, how soon a
key or a click is answered, how much memory a page holds and how large an exported talk is, on a
talk of 1, 30 and 300 slides and a library of 1,500 that the command makes itself. Each number comes
with a word (instant, smooth, noticeable). `./slide bench --compare v0.4.0` measures that version
too and shows before and after. `docs/BENCH.md` says what is measured and how.
