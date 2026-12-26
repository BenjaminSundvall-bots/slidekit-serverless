#!/usr/bin/env python3
"""The History panel (5e, 2026-12-01), on a copy of the fixture with a local bare repository as
its upstream:

- the upstream set from the panel, tested, and the first push with tracking;
- ahead/behind and the last fetch shown;
- auto-sync pushes a few seconds after a commit (SLIDE_DECK_PUSH_DELAY, shortened here);
- a change on the upstream to the same lines pauses syncing with a notice naming the file; the
  local work stays committed; "take theirs" resolves it as one merge, and syncing goes on;
- the tool's automatic versions are marked "auto", one's own "yours"; the "Yours only" filter;
- restoring a slide to a version is a new commit, nothing rewritten.

usage: uv run --with playwright==1.64.1 python -B tests/history-check.py [--shots DIR]
"""
import os
import re
import subprocess
import sys
import time

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)


def run(*arguments, where):
    return fixture.git(where, *arguments)


def main():
    def setup(work):
        fixture.start(work)
        fixture.own_library(work)  # (a library in the tool's format: else read only)
        run("add", "-A", where=work)
        run("commit", "-qm", "a library of its own", where=work)
        subprocess.run(["git", "init", "-q", "--bare", os.path.join(os.path.dirname(work), "upstream.git")], check=True)
        os.environ["SLIDE_DECK_PUSH_DELAY"] = "3"

    # (the session is "session": s is the sync status below)
    session = fixture.session(setup=setup, commit=False, viewport=(1366, 900), init_script=fixture.LIST_VIEW,  # (the List's rows; Grid is the default)
                              url="/", ready="table.talks tr.talk")
    page, work, scratch = session.page, session.work, session.scratch
    upstream = os.path.join(scratch, "upstream.git")
    get = lambda path: fixture.get(session.base + path)  # noqa: E731
    post = lambda path, body: session.post(path, body, raw=True)  # noqa: E731  (an error status raises)
    wait = lambda what, seconds=20: next((True for _ in range(int(seconds * 5)) if what() or time.sleep(0.2)), False)  # noqa: E731

    # --- the upstream, set from the panel: tested, then the first push with tracking
    # (The clock opens a dropdown of recent versions first; the whole panel is behind Show all versions.)
    page.click(".ui-history")
    page.wait_for_selector(".hm .hm-all")
    page.wait_for_function("document.querySelector('.hm h4') && document.querySelector('.hm h4').textContent === 'This library'")
    expect(page.locator(".hm .hm-row").count() >= 1 and page.get_attribute(".ui-history", "aria-expanded") == "true",
           "the clock's dropdown lists the library's recent versions")
    page.keyboard.press("Escape")
    expect(page.locator(".hm").count() == 0 and page.get_attribute(".ui-history", "aria-expanded") == "false", "Esc closes the dropdown")
    page.click(".ui-history")
    page.click(".hm .hm-all")
    page.wait_for_selector(".hp .hp-url")
    expect(page.locator(".hm").count() == 0, "Show all versions opens the whole panel in the dropdown's place")
    expect("Not synced" in page.locator(".hp-line").inner_text(), "without an upstream the panel says so")
    expect(get("/api/sync/brief") == {"upstream": False}, f"the save status's answer without an upstream: {get('/api/sync/brief')}")
    page.fill(".hp .hp-url", os.path.join(scratch, "nowhere.git"))
    page.click(".hp button:has-text('Start syncing')")
    page.wait_for_selector(".hp-said.bad")
    expect("not found" in page.locator(".hp-said").inner_text(), f"a wrong address is said plainly: {page.locator('.hp-said').inner_text()!r}")
    page.fill(".hp .hp-url", upstream)
    page.click(".hp button:has-text('Start syncing')")
    page.wait_for_function("document.querySelector('.hp-line') && document.querySelector('.hp-line').textContent.includes('Synced with') && document.querySelector('.hp-line').title.includes('origin/')", timeout=20000)
    branch = run("rev-parse", "--abbrev-ref", "HEAD", where=work).strip()
    expect(run("rev-parse", f"refs/heads/{branch}", where=upstream).strip() == run("rev-parse", "HEAD", where=work).strip()
           and run("rev-parse", "--abbrev-ref", "@{u}", where=work).strip() == f"origin/{branch}",
           "the first push went to the upstream, with tracking")

    # --- ahead and last fetch shown; auto-sync pushes a few seconds after a commit
    post("/api/new-slide", {"slide": "examples/fresh", "title": "Fresh"})
    s = get("/api/sync/status")
    expect(s["ahead"] == 1 and s["behind"] == 0 and s["fetched"] > 0, f"the status counts what is not pushed, and when it was fetched: {s['ahead']} {s['behind']} {s['fetched']}")
    b = get("/api/sync/brief")
    expect(b["upstream"] and b["ahead"] == 1 and not b["problem"] and not b["paused"] and b["auto"], f"the save status's answer counts the version not sent: {b}")
    page.click(".hp button[title='Read again']")
    page.wait_for_function("document.querySelector('.hp-counts') && document.querySelector('.hp-counts').textContent.includes('↑1')")
    expect("not sent yet" in page.locator(".hp-body").inner_text() and "Last looked" in page.locator(".hp-body").inner_text(), "the panel shows ahead/behind and the last fetch")
    expect(wait(lambda: get("/api/sync/status")["ahead"] == 0, 20), "auto-sync pushed the commit a few seconds later")
    b = get("/api/sync/brief")
    expect(b["ahead"] == 0 and b["pushed"] > time.time() - 60, f"sent, the save status's answer counts none and says when: {b}")
    # Sync now with auto-sync off: one's own commit is sent at once, and the answer carries the new count.
    post("/api/sync/settings", {"auto": False})
    with open(os.path.join(work, "now.txt"), "w") as f:
        f.write("now\n")
    run("add", "now.txt", where=work)
    run("commit", "-qm", "Sent by Sync now", where=work)
    waiting = get("/api/sync/brief")
    sent = post("/api/sync/now", {})
    expect(waiting["ahead"] == 1 and not waiting["auto"] and sent["ok"] and sent["brief"]["ahead"] == 0
           and run("rev-parse", f"refs/heads/{branch}", where=upstream).strip() == run("rev-parse", "HEAD", where=work).strip(),
           f"Sync now sends what waits: before {waiting}, answer {sent}")
    post("/api/sync/settings", {"auto": True})

    # --- markers and filters: the tool's versions are "auto", one's own "yours"
    with open(os.path.join(work, "notes.txt"), "w") as f:
        f.write("mine\n")
    run("add", "notes.txt", where=work)
    run("commit", "-qm", "My own commit", where=work)
    log = get("/api/sync/log?what=all")["commits"]
    expect(log[0]["subject"] == "My own commit" and not log[0]["auto"] and any(c["auto"] and c["subject"].startswith("auto slide/") for c in log),
           f"the list tells the tool's versions from one's own: {[(c['subject'], c['auto']) for c in log[:3]]}")
    mine = get("/api/sync/log?what=manual")["commits"]
    expect(mine and all(not c["auto"] for c in mine), "Yours only lists no automatic version")
    page.click(".hp button[title='Read again']")
    page.wait_for_selector(".hp-commit.mine")
    expect(page.locator(".hp-commit.mine .hp-badge.mine").first.inner_text() == "yours" and page.locator(".hp-commit.auto .hp-badge").count() + page.locator(".hp-run").count() > 0,
           "the panel marks automatic versions and one's own")
    tags = page.locator(".hp-items a, .hp-items span[title]").all_inner_texts()
    expect(tags and not any(re.fullmatch(r"[a-z]+-[a-z]+", t) for t in tags), f"the versions name slides by their titles, not their ids: {tags[:4]}")
    page.click(".hp-filters button:has-text('Yours only')")
    page.wait_for_function("document.querySelector('.hp-filters .on') && document.querySelector('.hp-filters .on').textContent === 'Yours only'")
    page.wait_for_timeout(500)
    expect(page.locator(".hp-commit.auto").count() == 0 and page.locator(".hp-commit.mine").count() >= 1, "the filter shows one's own only")
    page.click(".hp-filters button:has-text('All')")
    expect(wait(lambda: get("/api/sync/status")["ahead"] == 0, 20), "one's own commit is pushed by auto-sync too")

    # --- a conflicting change on the upstream pauses syncing, with a notice
    other = os.path.join(scratch, "other")
    subprocess.run(["git", "clone", "-q", upstream, other], check=True)
    for where in (other,):
        run("config", "user.name", "Other", where=where)
        run("config", "user.email", "other@localhost", where=where)
    slide = "slides/examples/plain/slide.html"
    theirs_text = open(os.path.join(other, slide), encoding="utf-8").read().replace("</h2>", " (theirs)</h2>", 1)
    with open(os.path.join(other, slide), "w", encoding="utf-8") as f:
        f.write(theirs_text)
    run("commit", "-qam", "Their heading", where=other)
    run("push", "-q", where=other)
    mine_text = open(os.path.join(work, slide), encoding="utf-8").read().replace("</h2>", " (mine)</h2>", 1)
    post("/api/save-slide", {"deck": "check", "file": "examples/plain/slide.html", "text": mine_text, "all": True})
    expect(wait(lambda: get("/api/sync/status")["sync"]["paused"], 30), "a pull that would conflict pauses syncing")
    expect(get("/api/sync/brief")["paused"], f"paused, the save status's answer says so: {get('/api/sync/brief')}")
    s = get("/api/sync/status")
    expect(s["sync"]["conflict"] and slide in s["sync"]["conflict"]["files"] and open(os.path.join(work, slide), encoding="utf-8").read() == mine_text
           and not deck.git_busy(work) and s["ahead"] >= 1,
           f"the notice names the file; the local work stays committed and nothing is half merged: {s['sync']}")
    page.click(".hp button[title='Read again']")
    page.wait_for_selector(".hp-conflict")
    expect("Syncing is paused" in page.locator(".hp-conflict").inner_text() and slide in page.locator(".hp-conflict").inner_text(), "the panel shows the notice with the file")
    session.shot("history-panel")
    page.check(".hp-file input[value='theirs']")
    page.click(".hp button:has-text('Apply and go on')")
    # (Waited for together: syncing is no longer paused a moment before the merged file is written.)
    merged = lambda: open(os.path.join(work, slide), encoding="utf-8").read() == theirs_text  # noqa: E731
    resolved = wait(lambda: not get("/api/sync/status")["sync"]["paused"] and merged(), 20)
    heading = next((line.strip() for line in open(os.path.join(work, slide), encoding="utf-8") if "<h2" in line or "<<<<" in line or ">>>>" in line), "")
    expect(resolved, f"take theirs resolves it as one merge, and syncing goes on: {get('/api/sync/status')['sync']}, the file theirs {merged()}"
           f" (its heading {heading!r}; said {page.locator('.hp-said').all_inner_texts()}; log {run('log', '-4', '--format=%h %p %s', where=work).splitlines()};"
           f" status {run('status', '--porcelain', where=work).splitlines()}; stash {run('stash', 'list', where=work).splitlines()})")
    expect(wait(lambda: get("/api/sync/status")["ahead"] == 0, 20), "and the merge is pushed")

    # --- restoring a slide to a version is a new commit; nothing is rewritten
    head = run("rev-parse", "HEAD", where=work).strip()
    before = get("/api/sync/log?what=slide&value=examples/plain/slide.html")["commits"][-1]  # (its oldest version)
    answer = post("/api/sync/restore", {"commit": before["id"], "kind": "slide", "id": "examples/plain/slide.html"})
    expect(answer["ok"] and run("rev-parse", "HEAD~1", where=work).strip() == head and run("log", "-1", "--format=%s", where=work).strip().endswith(": restore"),
           f"restore made a new commit on top, nothing rewritten: {answer} {run('log', '-1', '--format=%s', where=work)!r}")

    # --- the editor's save status, a disk and a cloud with a badge each (editor/savestatus.js), there from the first
    # paint. With an upstream: the cloud's badge a dot while a change is on disk and not yet a version; the dot with the
    # number of versions not sent; a check once sent; an exclamation mark in the warning colour when the upstream is not
    # reached, and Sync now in the popup once it is back. Its words stay the status's only text, out of sight.
    expect(wait(lambda: get("/api/sync/status")["ahead"] == 0, 20), "the restore is pushed before the editor opens")
    session.goto("/editor/?talk=check&slide=examples/section/slide.html", "html.deck-ready.editing", 400)
    status = lambda: page.evaluate("""() => { const e = document.querySelector('.edit-status'), b = e.querySelector('.ss-cloud .ss-badge');
      return { ...SlideSaveStatus.state(), title: e.title, said: e.textContent.trim(), pics: e.querySelectorAll('.ss-pic').length, badge: b ? getComputedStyle(b).backgroundColor : '' }; }""")  # noqa: E731
    # (The page asks the server again only every 20 s while versions wait; the waits here ask at once, SlideSaveStatus.ask.
    # Waiting on that clock made this check 107 s, where about 60 s do. That the page asks by itself every 20 s is not checked.)
    asked = lambda: page.evaluate("SlideSaveStatus.ask()")  # noqa: E731
    became = lambda want, seconds=25: wait(lambda: (asked() or True) and all(status()[k] == v for k, v in want.items()), seconds)  # noqa: E731

    def change():
        page.locator("body > .reveal .slides section.present h1, body > .reveal .slides section.present h2").first.click()
        page.keyboard.press("Escape") if page.evaluate("!!document.querySelector('.edit-typing')") else None
        page.keyboard.press("Control+b")

    first = status()
    expect(first["pics"] == 2 and first["disk"] == "check" and first["said"] == "" and first["title"].startswith("Saved"),
           f"before anything is changed the pictures are there, the disk saved: {first}")
    change()
    open_visit = became({"kind": "saved", "cloud": "dot", "count": ""})
    seen = status()
    expect(open_visit and seen["disk"] == "check" and seen["said"].startswith("Saved on disk") and "not a version yet" in seen["title"],
           f"a change on disk and not yet a version is the disk with a check and the cloud with a dot: {seen}")
    page.keyboard.press("Control+s")
    counted = became({"kind": "saved", "cloud": "dot", "count": "1"}, 8)
    seen = status()
    expect(counted and "1 version to send" in seen["title"], f"a version not sent yet is counted on the cloud's badge: {seen}")
    sent = became({"kind": "synced"})
    seen, calm = status(), status()["badge"]
    session.shot("save-status-synced", clip={"x": 0, "y": 0, "width": 520, "height": 120})
    expect(sent and seen["disk"] == "check" and seen["cloud"] == "check" and not seen["count"] and re.fullmatch(r"Saved \S+( [AP]M)? · synced \S+( [AP]M)?", seen["title"]),
           f"sent, both have a check, and hover says both times in one line: {seen}")
    os.rename(upstream, upstream + ".away")
    change()
    page.wait_for_timeout(800)
    page.keyboard.press("Control+s")
    troubled = became({"kind": "trouble"}, 50)
    seen = status()
    session.shot("save-status-trouble", clip={"x": 0, "y": 0, "width": 520, "height": 120})
    expect(troubled and seen["disk"] == "check" and seen["cloud"] == "bad" and seen["badge"] != calm and "not synced" in seen["title"] and seen["said"].startswith("Saved on disk"),
           f"the upstream not reached is the cloud with an exclamation mark in another colour, the disk still saved: {seen}")
    os.rename(upstream + ".away", upstream)
    page.click(".edit-status")
    page.wait_for_selector(".edit-save-pop .ss-now")
    said = page.locator(".edit-save-pop .ss-line").inner_text()
    page.click(".edit-save-pop .ss-now")
    again = became({"kind": "synced"}, 15)
    expect("Not synced" in said and again and page.locator(".edit-save-pop .ss-line").inner_text().startswith("Synced")
           and run("rev-parse", f"refs/heads/{branch}", where=upstream).strip() == run("rev-parse", "HEAD", where=work).strip(),
           f"the popup says what is wrong, and Sync now sends once the upstream is back: {said!r}, then {page.locator('.edit-save-pop .ss-line').inner_text()!r}, {status()}")
    page.keyboard.press("Escape")

    # Manual history with an upstream: a change is on disk and no version is made of it, so the cloud keeps its dot
    # without a number and the hover says why. Back to Automatic, what waited is a version and is sent.
    editor = "/editor/?talk=check&slide=examples/section/slide.html"
    post("/api/history-mode", {"mode": "manual"})
    session.goto(editor, "html.deck-ready.editing", 400)
    change()
    by_hand = became({"kind": "saved", "cloud": "dot", "count": ""})
    seen = status()
    expect(by_hand and seen["disk"] == "check" and "not a version yet" in seen["title"] and get("/api/sync/brief")["ahead"] == 0,
           f"Manual history with an upstream: the disk saved, the cloud a dot with no number, and why on hover: {seen}")
    post("/api/history-mode", {"mode": "automatic"})
    session.goto(editor, "html.deck-ready.editing", 400)
    expect(became({"kind": "synced"}, 30), f"back to Automatic, what Manual left is a version and is sent: {status()}")

    # Syncing paused by a conflict, seen from the editor: the cloud with the exclamation mark, the disk still saved,
    # and the hover naming the pause and where to settle it.
    run("pull", "-q", where=other)
    for where, word in ((other, "theirs again"), (None, "mine again")):
        path = os.path.join(where or work, slide)
        changed = open(path, encoding="utf-8").read().replace("</h2>", f" ({word})</h2>", 1)
        if where:
            with open(path, "w", encoding="utf-8") as f:
                f.write(changed)
            run("commit", "-qam", "Their heading again", where=other)
            run("push", "-q", where=other)
        else:
            post("/api/save-slide", {"deck": "check", "file": "examples/plain/slide.html", "text": changed, "all": True})
    expect(wait(lambda: get("/api/sync/brief")["paused"], 30), "a second conflict pauses syncing")
    session.goto(editor, "html.deck-ready.editing", 400)
    paused = became({"kind": "trouble", "cloud": "bad"}, 30)
    seen = status()
    session.shot("save-status-paused", clip={"x": 0, "y": 0, "width": 520, "height": 120})
    expect(paused and seen["disk"] == "check" and "syncing is paused" in seen["title"] and "History" in seen["title"],
           f"paused by a conflict, the cloud has the exclamation mark and the hover says where to settle it: {seen}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
