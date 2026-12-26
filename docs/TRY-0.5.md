# Trying 0.5

What to try by hand in 0.5.0 (released 2026-12-23), one line each, grouped by area. It covers what came after the
version was bumped on 2026-12-11; the release's whole list is `CHANGELOG.md`. Reload the editor's page first
(restart `./run` where a line says so).

## Saving and syncing

1. Open a slide and change nothing: beside the title there is a disk with a green check and a cloud.
2. Move something: the disk shows a grey dot for a moment, then the check again; nothing spins or fades.
3. In a library that syncs, press Ctrl+S after a change: the cloud's badge shows 1, then a green check once it is sent.
4. Hover the two pictures (one line with both times), then click them: two times, Version history and Sync now.
5. In a library without a remote the cloud is faint, and hovering it says why.

## Selecting and editing

6. Click a text, then click it again: the frame goes from solid with filled handles to thin, dashed, with small hollow handles.
7. Click a table, click a cell, wait, click the same cell: the table, then the cell, then the cursor in it. Esc three times goes back out.
8. While typing in a cell, press the arrows (they stay in the cell) and click another cell (it is selected, not typed in).
9. Shift+click three things, pull a corner with Shift, turn them, then click one to be back to one.
10. Select a heading with a list right under it: Manual and Auto stand clear of the list, and a double click types.

## Table cells

11. Drag over four cells and press Ctrl+U, then pick Text style → Subheading in the row's Words group.
12. Select four cells, Ctrl+C, click another cell, Ctrl+V; then copy cells in a spreadsheet and paste them the same way.
13. Select four cells and press Ctrl+X: they are emptied, the rows and columns stay.
14. Double click the right edge of a column that holds a very long line: it stops at the area's width.
15. Drag a table's bottom handle far up and let go, then open Size: the height it says is the table's own.

## Layouts and dragging

16. In Two columns, drag a tall thing to the top of the other column: it lands where the outline stands. Do it once with the Code panel open.
17. Change a slide from Two columns to Plain and back: the things keep their area's number.
18. Put too much in the left column with "Text runs on into the right column": whole things move over, in order. Export that slide to PowerPoint and Beamer: the right column holds what the slide shows there.
19. Layout panel → Edit layout… on a Two columns slide: drag the divider, press Later on area 2, Save as new layout…, then Ctrl+Z. Afterwards ⋯ on the new layout's tile renames and deletes it.
20. Put a picture from the clipboard as a slide's background (Background panel) and darken it.
21. Make a new slide without a name: its first words are its name in the list.

## Inserting

22. Insert → Chart on a slide with a title and text, with Preferences → New things are at "placed by the layout" and at "placed by hand where they land".
23. Drag a chart's corner, then its bottom handle: it is drawn again at each size.
24. Select a video file and press Enter, then Esc; its floating toolbar has Replace video, Poster frame and Play by itself.
25. Insert a code block, type in it and press Tab in it; in a presentation that has no code yet it is coloured at once.
26. Paste rows copied as plain text from a spreadsheet (a table), then the same with Ctrl+Shift+V (paragraphs).
27. Open Insert: Reference has an open book as its icon.

## Presenting

28. Draw with each pen tool, and hold Shift for a straight segment.
29. Press N for numbered markers, Q to stop, then Resume from the small message.
30. Present a slide with a sound and click its bar: it looks and plays as in the editor.

## Menus

31. Click a command stamped SOON: the message says what it will do and names no version.

## What only a real tag shows

The two Linux packages are built and linked by CI at a version tag, first at v0.5.0.

32. Whether the package registry is on at gitlab.liu.se and takes the job token. If it is off, the release job fails with the two package jobs; turn the setting on and run the jobs again, which is enough.
33. Whether the release page's download links open without signing in.
34. Whether release-cli's permanent links work: README's links to the latest .deb and Arch package go through them.
35. The name the download is saved under (likely `slide-deck_0.5.0_all.deb` and `slide-deck-0.5.0-1-any.pkg.tar.zst`); install that file.
