#!/usr/bin/env python3
"""Try the slide's edge over what sticks out of it (editor/edge.js) on a throw-away copy of the library.

With nothing outside the slide nothing is drawn; a shape put across the slide's right edge gets a
thin line on that edge only, above the shape, and the part of it outside the slide is dimmed (it
can still be grabbed: the layer takes no pointer); taken back, the line goes. Presenting draws none
of it. Run by `./slide check --browser`.

usage: edge-check.py [--shots DIR]
"""
import os
import shutil
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def main():
    # The crop below puts robot.svg on the plain slide: its folder holds it too, as the format wants (seen when the save lands in time).
    robot = lambda work: shutil.copy(os.path.join(work, "slides", "examples", "two-col", "robot.svg"), os.path.join(work, "slides", "examples", "plain"))  # noqa: E731
    s = fixture.session(setup=robot, viewport=(1400, 860), url="/editor/?talk=check&slide=examples/plain/slide.html",
                        ready="html.deck-ready.editing .tb-context", settle=200)
    page = s.page
    shown = lambda: page.evaluate("SlideEdge.shown()")  # noqa: E731
    expect(shown() is None and page.locator(".edge-layer").is_hidden(), f"the edge is drawn with nothing outside the slide: {shown()}")
    # A rectangle from x 1100 to 1400 on a 1280 px slide: across the right edge only.
    page.evaluate("SlideDraw.place(SlideEditor.host, 'rect', { x: 1100, y: 300, w: 300, h: 160 })")
    page.wait_for_function("SlideEdge.shown() !== null")
    page.wait_for_timeout(150)
    now = shown()
    # Selected and across the edge: a thin red border round the whole slide (Benjamin, 2026-12-03).
    line = page.locator(".edge-border").bounding_box()
    slide = page.locator(".reveal .slides section.present").bounding_box()
    colour = page.evaluate("getComputedStyle(document.querySelector('.edge-border')).borderTopColor")
    expect(now["border"] and line and all(abs(line[k] - slide[k]) <= 2 for k in ("x", "y")) and abs(line["width"] - slide["width"]) <= 3 and abs(line["height"] - slide["height"]) <= 3
           and colour.startswith("rgb(224, 36, 36"), f"the selected shape across the edge drew no red border round the whole slide: {now}, {line} for {slide}, {colour}")
    # Nothing selected: no border, the outside still dimmed; selected again: the border again.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(150)
    expect(shown() is not None and not shown()["border"] and page.locator(".edge-border").is_hidden(), f"with nothing selected the border still shows: {shown()}")
    page.locator(".reveal .slides section.present svg.shape").first.click(position={"x": 40, "y": 40})
    page.wait_for_timeout(150)
    expect(shown() is not None and shown()["border"], f"selecting the shape across the edge did not draw the border: {shown()}")
    # Above the shape: at a point on the edge, inside the shape, the topmost thing is the line.
    top = page.evaluate("(([x, y]) => { const els = document.elementsFromPoint(x, y); return els[0] && els[0].className; })", [line["x"] + 0.5, slide["y"] + 380 * slide["width"] / 1280])
    # (the layer takes no pointer, so elementsFromPoint skips it: its z-order is checked instead)
    z = page.evaluate("getComputedStyle(document.querySelector('.edge-layer')).zIndex")
    expect(int(z) > 0 and page.evaluate("getComputedStyle(document.querySelector('.edge-layer')).pointerEvents") == "none", f"the edge layer is not above the slide and through to the pointer: z {z}, top {top!r}")
    # Outside the slide, dimmed: the frame casts the desk's colour over everything outside it.
    shadow = page.evaluate("getComputedStyle(document.querySelector('.edge-frame')).boxShadow")
    expect("200vmax" in shadow or "px" in shadow and shadow != "none", f"the outside of the slide is not dimmed: {shadow}")
    # Zoomed out the line follows the slide (the shape's outside part now in view).
    page.evaluate("SlideZoom.zoomTo(0.5)")
    page.wait_for_timeout(300)
    line = page.locator(".edge-border").bounding_box()
    slide = page.locator(".reveal .slides section.present").bounding_box()
    expect(line and abs(line["x"] + line["width"] - (slide["x"] + slide["width"])) <= 3, f"zoomed out, the border did not follow the slide's edge: {line} for {slide}")
    # The part outside the slide is drawn there (not clipped at the slide's edge), dimmed.
    outside = page.evaluate("(([x, y]) => !!document.elementsFromPoint(x, y).find((e) => e.closest && e.closest('svg.shape')))", [slide["x"] + slide["width"] + 20, slide["y"] + 380 * slide["width"] / 1280])
    expect(outside, "zoomed out, the part of the shape outside the slide is clipped away")
    s.shot("edge")
    page.evaluate("SlideZoom.fit()")
    # Taken back: nothing drawn.
    page.keyboard.press("Escape")
    page.keyboard.press("Control+z")
    page.wait_for_function("SlideEdge.shown() === null")
    expect(page.locator(".edge-layer").is_hidden(), "the edge stayed after the shape was taken back")
    # A cropped picture well inside the slide (Benjamin's screenshot): only the part shown counts, also while dragged,
    # and also drawn whole and clipped (deck.js's fallback where object-view-box is missing).
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    # (format 2.0, as ./slide migrate writes it: the place on the wrapper, the crop on the picture)
    page.evaluate("SlideEditor.internal.setText('<section>\\n<div class=\"el el-text\"><h2>Crop</h2></div>\\n<div class=\"el el-picture\" id=\"cp\" style=\"position:absolute; left:500px; top:250px; width:200px; height:150px\"><img src=\"robot.svg\" alt=\"\" style=\"object-view-box:inset(10% 45% 10% 45%)\"></div>\\n</section>\\n', true)")
    page.wait_for_timeout(300)
    pic = page.locator(".reveal .slides section.present #cp")
    b = pic.bounding_box()
    page.mouse.click(b["x"] + b["width"] / 2, b["y"] + b["height"] / 2)
    page.mouse.down()
    page.mouse.move(b["x"] + b["width"] / 2 + 30, b["y"] + b["height"] / 2 + 10, steps=6)
    page.wait_for_timeout(150)
    mid = shown()
    page.mouse.up()
    expect(mid is None, f"dragging a cropped picture inside the slide marked the edge: {mid}")
    page.evaluate("""(() => { const i = document.querySelector('.reveal .slides section.present #cp > img'); i.dataset.deckCrop = '1';
      i.style.clipPath = 'inset(10% 45% 10% 45%)'; i.style.transformOrigin = '0 0'; i.style.transform = 'translate(-450%, -12.5%) scale(10, 1.25)'; SlideEdge.draw(); })()""")
    expect(shown() is None, f"a cropped picture drawn whole and clipped is measured by its whole: {shown()}")
    # Presenting: the viewer has none of it.
    viewer = s.goto("/presentations/check/", "html.deck-ready", page=s.new_page(viewport=(1280, 720)))
    expect(viewer.locator(".edge-layer").count() == 0 and not viewer.evaluate("'SlideEdge' in window"), "the viewer draws the slide's edge")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
