#!/usr/bin/env python3
"""Try comments on a slide's elements (editor/comments.js, app/backend/comments.py, /api/comments):
Ctrl+Alt+M on a chosen heading opens the Comments panel aimed at it; a comment "For Claude to do"
is written to the slide's comments.json keyed by the element's id (given to the element in
slide.html); a marker shows on the element and opens its comment; a comment on the whole slide;
Esc in the box keeps the draft; Resolve, Reopen and Delete; "Ask Claude to do this one" puts a
message ready in the Chat panel; the viewer and the presentation's data never carry a comment.
The library is validated at the end (fixture), comments.json included.

usage: comments-check.py [--shots DIR]
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect, read  # noqa: E402  (one copy for every check)


def main():
    slide = "examples/code/slide.html"
    s = fixture.session(viewport=(1400, 860), timeout=8000, url=f"/editor/?talk=check&slide={slide}", ready="html.deck-ready.editing", settle=800)
    page, base, work = s.page, s.base, s.work
    folder = os.path.join(work, "slides", "examples", "code")
    file = os.path.join(folder, "comments.json")
    stored = lambda: json.loads(read(file))["comments"] if os.path.isfile(file) else []  # noqa: E731

    # A heading chosen, then Ctrl+Alt+M: the panel opens aimed at it.
    page.locator("section.present h2").first.click()
    page.wait_for_timeout(200)
    page.keyboard.press("Control+Alt+m")
    page.wait_for_selector(".cm-panel:not([hidden])")
    expect(page.locator(".cm-on").inner_text().startswith("On: Heading"), f"the panel is not aimed at the heading: {page.locator('.cm-on').inner_text()!r}")
    expect(page.evaluate("() => document.activeElement.classList.contains('cm-box')"), "Ctrl+Alt+M did not put the cursor in the comment box")
    page.keyboard.type("Make this heading say what the code does")
    page.locator(".cm-kinds").get_by_role("button", name="For Claude to do").click()
    page.keyboard.press("Control+Enter")
    page.wait_for_selector(".cm-card")
    got = stored()
    expect(len(got) == 1 and got[0].get("kind") == "todo" and got[0].get("on"), f"comments.json holds {got}")
    on = got[0].get("on", "") if got else ""
    page.wait_for_timeout(2500)  # (the slide is saved by itself)
    expect(f'id="{on}"' in read(os.path.join(folder, "slide.html")), f"the heading's id {on!r} is not in slide.html:\n" + read(os.path.join(folder, "slide.html"))[:300])
    expect(page.locator(".cm-mark.todo").count() == 1, "no marker on the commented heading")
    expect(page.locator(".cm-button .cm-count").inner_text() == "1", "the bar's button does not count one open comment")
    s.shot("comments")

    # The marker: a click chooses the element and shows its comment.
    # (An empty spot of the slide, by its share of the slide: the Comments panel is beside the slide now, cohesion 9.)
    spot = page.locator("section.present").first.bounding_box()
    page.mouse.click(spot["x"] + spot["width"] * 0.78, spot["y"] + spot["height"] * 0.72)
    page.wait_for_timeout(200)
    page.locator(".cm-mark").click()
    page.wait_for_timeout(200)
    expect(page.locator(".cm-card.focus").count() == 1, "the marker did not show its comment")
    expect(page.evaluate("() => SlideEditor.state().selected") == "h2", f"the marker did not choose the heading: {page.evaluate('() => SlideEditor.state().selected')}")

    # Nothing chosen: a comment on the whole slide. Esc in the box keeps the draft.
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.locator(".cm-box").first.click()
    expect(page.locator(".cm-on").inner_text() == "On: the whole slide", f"with nothing chosen the panel says {page.locator('.cm-on').inner_text()!r}")
    page.keyboard.type("Check the colours")
    page.keyboard.press("Escape")
    expect(page.locator(".cm-box").first.input_value() == "Check the colours", "Esc threw the draft away")
    expect(page.locator(".cm-panel:not([hidden])").count() == 1, "Esc closed the panel (open side panels stay)")
    page.locator(".cm-kinds").get_by_role("button", name="Note to self").click()  # (the kind stays as last chosen)
    page.locator(".cm-new").get_by_role("button", name="Comment", exact=True).click()
    page.wait_for_function("() => document.querySelectorAll('.cm-card').length === 2")
    got = stored()
    expect(len(got) == 2 and "on" not in got[1] and got[1].get("kind") == "note", f"the whole slide's note is {got[1:] }")

    # Resolve, Reopen, Delete.
    note = page.locator(".cm-card", has_text="Check the colours")
    note.get_by_role("button", name="Resolve").click()
    page.wait_for_function("() => document.querySelector('.cm-done summary')")
    expect(stored()[1].get("resolved") is True, "Resolve did not mark it resolved in the file")
    expect(page.locator(".cm-button .cm-count").inner_text() == "1", "a resolved comment is still counted as open")
    page.locator(".cm-done summary").click()
    page.locator(".cm-card.resolved").get_by_role("button", name="Reopen").click()
    page.wait_for_function("() => !document.querySelector('.cm-done')")
    expect("resolved" not in stored()[1], "Reopen did not open it again")
    page.locator(".cm-card", has_text="Check the colours").get_by_role("button", name="Delete").click()
    page.wait_for_function("() => document.querySelectorAll('.cm-card').length === 1")
    expect(len(stored()) == 1, f"Delete left {len(stored())} comments")

    # Ask Claude: a message ready in the Chat panel, not sent.
    page.get_by_role("button", name="Ask Claude to do this one").click()
    page.wait_for_function("() => (document.querySelector('.chat-input') || {}).value", timeout=10000)  # (filled once the panel is up)
    ready = fixture.until(lambda: page.locator(".chat-input").input_value(), 10)  # (the panel may draw its box again after the prefill)
    expect("comments.json" in ready and "examples/code/slide.html" in ready, f"the chat's box holds {ready!r}")

    # Never shown when presenting, never in the presentation's data.
    bundle = fixture.get(f"{base}/api/deck/check", raw=True)
    expect("Make this heading" not in bundle, "the presentation's data carries a comment")
    page.goto(f"{base}/presentations/check/")
    page.wait_for_selector(".reveal .slides section[data-file]")
    expect("Make this heading" not in page.content() and page.locator(".cm-mark, .cm-panel").count() == 0, "the viewer shows a comment")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
