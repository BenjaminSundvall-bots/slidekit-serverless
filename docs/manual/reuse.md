# Reusing slides, and several libraries

Part of [the manual](README.md).

## A slide in several presentations

Every presentation that names a slide shows the same file, so a change made from any of them shows
in all. The slide's pictures are beside it in the library, and every presentation finds them there,
in the browser, in the exported file and in the PDF.

In the editor a slide that other presentations show too carries a "shared · used in N presentations" mark;
hovering lists the presentations, and a click gives this presentation a copy of its own. Saving such a slide
asks first: it lists the other presentations with a "Preview" each (that presentation at that slide,
in a new tab, with the change not yet saved) and offers "Save for all N presentations",
"Save a copy just for this presentation" (a new file beside the slide, which this presentation then
names), or "Cancel". A slide has one history, its file's, whichever presentation it is opened from.

![The question before a slide that two presentations show is saved](../screenshots/shared-save.png)

The library page does the same with the mouse: "Use in…" under every slide makes another
presentation name it, "Duplicate…" on every presentation makes a new presentation with the same outline or
with copies of the slides, and slides that several presentations show carry a mark.

**A slide looks the same everywhere.** In the library, the editor's list, this dialog, the "used in" list and the
presenter view's filmstrip a slide is one tile: its picture, its title under it where there is room and always on hover.
Small marks stand on fixed corners, each only when true: bottom left the slide's number, then hidden, shown whole, runs
over; bottom right its open comments and a chain with how many presentations show it. The place's buttons show top right
under the pointer, and always on a touch screen.

## Several libraries

**Libraries** in the library page's bar opens a panel beside the open library, showing another one:
one of your other libraries (Add a library… names a folder), or the examples that come with the tool.
Every presentation, slide, theme and layout there has **Copy here** and **Move here**; for the
examples it is **Copy to my library**. A presentation brings its slides. A slide keeps its id unless
this library already has that id for another slide, in which case the copy gets a fresh one; the
very same slide is reused rather than copied twice. A copy is one commit in this library. A move is
that commit plus one in the library it left, and a slide another presentation there still shows
cannot be moved. **Open** makes the library beside the open one, and the one you leave goes beside
it, so everything works in both directions.

The examples are read only in an installed tool (its folder is not yours to write to). In a clone
of the tool they are a library like any other, marked "tool's own examples": what you change there
changes the tool's repository.
