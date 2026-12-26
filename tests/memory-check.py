#!/usr/bin/env python3
"""The editor's memory: visiting every slide and making 50 small edits (a letter typed, then
Ctrl+Z) must not leave the page holding more DOM nodes, event listeners or documents than a small
bound over what it held before, counted after a full garbage collection (the count before one also
has the nodes that are garbage already, waiting for the collector). On a throw-away copy of the
library.

usage: memory-check.py
"""
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)

EDITS = 50
NODES = 300      # a floating toolbar or a menu made once on first use; a leak is ~1,000 a visit
LISTENERS = 60


def main():
    s = fixture.session(viewport=(1280, 760))
    base, page = s.base, s.page
    if not fixture.chromium(page.context):
        print("memory-check: skipped (the heap is counted through Chromium's DevTools)")
        return 0
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")

    def counts():
        for _ in range(2):
            cdp.send("HeapProfiler.collectGarbage")
            page.wait_for_timeout(150)
        m = {x["name"]: int(x["value"]) for x in cdp.send("Performance.getMetrics")["metrics"]}
        return {"nodes": m["Nodes"], "listeners": m["JSEventListeners"], "documents": m["Documents"]}

    def visit():
        rows = page.locator(".ws-row").count()
        for k in list(range(rows)) + [0]:
            page.locator(".ws-row").nth(k).click()
            page.wait_for_timeout(120)
        page.wait_for_timeout(800)
        return rows

    def grew(before, after):
        return {k: after[k] - before[k] for k in after}

    page.goto(f"{base}/editor/?talk=check")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_selector(".ws-list .ws-row.current")
    page.wait_for_timeout(1000)
    loaded = counts()
    rows = visit()
    first = counts()
    visit()
    second = counts()
    more = grew(first, second)
    expect(more["nodes"] <= NODES and more["listeners"] <= LISTENERS and more["documents"] <= 0,
           f"visiting all {rows} slides again kept more: {more} (on load {loaded}, after one visit {first})")

    heading = "body > .reveal section.present h1"
    typed = []
    for k in range(EDITS):
        page.locator(heading).first.click()
        page.wait_for_timeout(40)
        page.keyboard.press("x")
        page.wait_for_timeout(40)
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        if k == 0:
            page.wait_for_timeout(100)
            typed.append(page.evaluate("SlideEditor.state().text"))
        page.keyboard.press("Control+z")
        page.wait_for_timeout(80)
        if k == 9:
            ten = counts()
    page.wait_for_timeout(1500)
    after = counts()
    expect(">x<" in typed[0], f"the first edit did not change the slide (the check would measure nothing): {typed[0][:300]}")
    more = grew(ten, after)
    expect(more["nodes"] <= NODES and more["listeners"] <= LISTENERS and more["documents"] <= 0,
           f"40 more edits kept more: {more} (after 10 edits {ten}, after {EDITS} {after})")
    more = grew(second, after)
    expect(more["nodes"] <= NODES and more["listeners"] <= LISTENERS and more["documents"] <= 0,
           f"{EDITS} edits kept more: {more} (before {second}, after {after})")
    expect(page.locator(".edit-standin, .edit-slot").count() == 0, "the editor's helpers were left on the page")
    print(f"memory-check: on load {loaded}, after visiting {rows} slides {first}, again {second}, after {EDITS} edits {after}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
