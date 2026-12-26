#!/usr/bin/env python3
"""Try smart paste (Better than PowerPoint ideas 2 and 5, editor/smartpaste.js) with the real
clipboard: a YouTube address pasted on a slide becomes the video, and Ctrl+Z and the chip's "Keep as
link" each leave the address as pasted; a picture's address becomes the picture, fetched into the
slide's folder (from a small web server of the check's own); a DOI a citation, alone and while
typing (doi.org stood in for by SLIDE_DECK_REFERENCE_STUB); a slide's id that slide shown small as
a link to it; Ctrl+Shift+V and Preferences → Smart paste off paste plain text; a plain address stays
text; the slide is valid in the format afterwards. On a throw-away copy of the library.

usage: smartpaste-check.py [--shots DIR]
"""
import http.server
import os
import subprocess
import sys
import threading

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402

from fixture import expect, png  # noqa: E402  (one copy for every check)


YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
DOI = "10.1145/359545.359563"
TEXT = "SlideEditor.internal.text()"


def setup(work):
    global pictures, picture_url
    scratch = os.path.dirname(work)
    # The web, as far as this check needs it: a picture on a server of its own, and doi.org's answer.
    web = os.path.join(scratch, "web")
    os.makedirs(web)
    with open(os.path.join(web, "red-square.png"), "wb") as f:
        f.write(png(40, 40, (220, 30, 30)))
    stub = os.path.join(scratch, "stub")
    os.makedirs(stub)
    with open(os.path.join(stub, "https_doi.org_10.1145_359545.359563"), "w", encoding="utf-8") as f:
        f.write("@article{Lamport_1978, title={Time, clocks, and the ordering of events}, DOI={10.1145/359545.359563}, journal={Communications of the ACM}, author={Lamport, Leslie}, year={1978} }")
    os.environ["SLIDE_DECK_REFERENCE_STUB"] = stub
    handler = lambda *a, **k: http.server.SimpleHTTPRequestHandler(*a, directory=web, **k)  # noqa: E731
    http.server.SimpleHTTPRequestHandler.log_message = lambda *a: None
    pictures = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=pictures.serve_forever, daemon=True).start()
    picture_url = f"http://127.0.0.1:{pictures.server_address[1]}/red-square.png"


def main():
    s = fixture.session(setup=setup, viewport=(1400, 860), permissions=["clipboard-read", "clipboard-write"], timeout=8000)
    work, base, page = s.work, s.base, s.page
    plain, other = deck.key_of("examples/plain"), deck.key_of("examples/two-col")
    other_id = deck.id_of(other)
    os.makedirs(os.path.dirname(deck.thumbnail_path(other)), exist_ok=True)
    with open(deck.thumbnail_path(other), "wb") as f:
        f.write(png(64, 36, (30, 90, 200)))
    plain_dir = os.path.dirname(deck.slide_path(plain))

    page.goto(f"{base}/editor/?talk=check&slide={plain}")
    page.wait_for_selector("html.deck-ready.editing")
    page.wait_for_timeout(600)
    text = lambda: page.evaluate(TEXT)  # noqa: E731

    def until(condition, what):
        """Waits for a condition on the page; when it never comes, a problem naming what the toast said."""
        try:
            page.wait_for_function(condition, timeout=10000)
            return True
        except Exception:  # noqa: BLE001 (playwright's TimeoutError)
            toast = page.locator(".edit-toast, .toast").last
            return expect(False, f"{what} (toast: {toast.inner_text() if toast.count() else '-'}; text: {text()[-400:]})")

    def paste(value, keys="Control+v"):
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
        page.evaluate("(t) => navigator.clipboard.writeText(t)", value)
        page.keyboard.press(keys)

    # ---- a YouTube address: the video; Ctrl+Z leaves the address as pasted
    paste(YOUTUBE)
    until(f"{TEXT}.includes('<youtube-video')", "the YouTube address did not become a video")
    chip = page.locator(".smartpaste-chip")
    expect(chip.count() == 1 and "Pasted as a video" in chip.inner_text() and "Keep as link" in chip.inner_text(), f"the chip after a video: {chip.all_inner_texts()}")
    expect(text().count(YOUTUBE) == 1, "the video does not keep the address")
    s.shot("smartpaste-video")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect("<youtube-video" not in text() and f">{YOUTUBE.replace('&', '&amp;')}</p>" in text(), f"Ctrl+Z did not leave the address as pasted: {text()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(YOUTUBE not in text(), "a second Ctrl+Z did not take the pasted address away")

    # ---- the chip's Keep as link does the same
    paste(YOUTUBE)
    until(f"{TEXT}.includes('<youtube-video')", "the YouTube address did not become a video the second time")
    page.locator(".smartpaste-chip button").click()
    page.wait_for_timeout(300)
    expect("<youtube-video" not in text() and YOUTUBE in text(), "Keep as link did not leave the address")
    expect(page.locator(".smartpaste-chip").count() == 0, "the chip stayed after Keep as link")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- Ctrl+Shift+V: plain text, no chip
    paste(YOUTUBE, "Control+Shift+v")
    page.wait_for_timeout(800)
    expect(YOUTUBE in text() and "<youtube-video" not in text() and page.locator(".smartpaste-chip").count() == 0, f"Ctrl+Shift+V did not paste plain text: {text()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- a plain web address stays text
    paste("https://example.org/a/page")
    page.wait_for_timeout(600)
    expect(">https://example.org/a/page</p>" in text() and page.locator(".smartpaste-chip").count() == 0, "a plain address did not stay text")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- a picture's address: fetched into the slide's folder
    paste(picture_url)
    until(f"{TEXT}.includes('red-square.png') && !{TEXT}.includes('127.0.0.1')", "the picture's address did not become the picture")
    expect('<img src="red-square.png"' in text(), f"the picture is not the slide's own file: {text()}")
    expect(os.path.isfile(os.path.join(plain_dir, "red-square.png")), "the picture was not fetched into the slide's folder")
    expect("Pasted as a picture" in page.locator(".smartpaste-chip").inner_text(), "no chip after a picture")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect("127.0.0.1" in text() and "<img src=\"red-square.png\"" not in text(), "Ctrl+Z did not leave the picture's address")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- a DOI alone: a citation on a line of its own, the entry added to references.bib
    paste(DOI)
    until(f"{TEXT}.includes('data-ref=')", "the DOI did not become a citation")
    expect('<cite data-ref="lamport1978">' in text(), f"the DOI did not become a citation: {text()}")
    bib = os.path.join(work, "references.bib")
    expect(os.path.isfile(bib) and "359545.359563" in open(bib, encoding="utf-8").read(), "the entry is not in references.bib")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(DOI in text() and "data-ref" not in text(), "Ctrl+Z did not leave the DOI as text")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- a DOI while typing: a citation where it was pasted
    words = page.locator("section.present p >> text=Centred text").first
    words.click()
    page.wait_for_timeout(150)
    if not page.evaluate("SlideEditor.state().typing"):
        words.click()
        page.wait_for_timeout(150)
    page.keyboard.press("End")
    page.keyboard.type(" see ")
    page.evaluate("(t) => navigator.clipboard.writeText(t)", DOI)
    page.keyboard.press("Control+v")
    until(f"{TEXT}.includes('data-ref=')", "the DOI typed into text did not become a citation")
    expect('Centred text see <cite data-ref="lamport1978"></cite>' in text() and DOI not in text(), f"the DOI typed into text did not become a citation in place: {text()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)
    expect(f"Centred text see {DOI}" in text(), f"Ctrl+Z did not leave the typed DOI as text: {text()}")
    page.keyboard.press("Control+z")
    page.wait_for_timeout(300)

    # ---- a slide's id: that slide shown small, a link to it, its picture copied here
    paste("#" + other_id)
    until(f"{TEXT}.includes('slide-link')", "the slide's id did not become a link to it")
    expect(f'<a href="#{other_id}"><img src="slide-{other_id}.png"' in text() and "<figcaption>" in text(), f"the slide's id did not become a link with its picture: {text()}")
    expect(os.path.isfile(os.path.join(plain_dir, f"slide-{other_id}.png")), "the slide's picture was not copied into this slide's folder")
    s.shot("smartpaste-slide")
    # (saved by itself, then the slide is valid in the format)
    page.wait_for_function("!SlideEditor.state().dirty", timeout=15000)
    checked = subprocess.run([sys.executable, "-B", os.path.join(deck.ROOT, "format", "validate.py"), work, "--quiet"], capture_output=True, text=True)
    expect(checked.returncode == 0, "the library is not valid after smart paste: " + (checked.stdout + checked.stderr)[-800:])
    # An id that names no slide stays text.
    paste("#no-such-slide")
    page.wait_for_timeout(1200)
    expect(">#no-such-slide</p>" in text(), "an unknown slide id did not stay text")

    # ---- Preferences → Smart paste off: always plain
    fixture.prefer(work, {"editor.paste.smart": False})
    page.wait_for_function("SlideCore.pref('editor.paste.smart', true) === false", timeout=10000)
    paste(YOUTUBE)
    page.wait_for_timeout(800)
    expect("<youtube-video" not in text().split("no-such-slide")[-1] and page.locator(".smartpaste-chip").count() == 0, "with Smart paste off an address was still converted")

    # ---- Edit → Paste with text copied in another app (review item 13): not greyed, and it pastes
    page.keyboard.press("Escape")
    page.keyboard.press("Escape")
    page.evaluate("(t) => navigator.clipboard.writeText(t)", "Words from another app")
    page.click('.mb-title[data-menu="Edit"]')
    expect(page.locator('.mb-item.off[data-label="Paste"]').count() == 0, "Edit → Paste is greyed with text from another app on the clipboard")
    page.click('.mb-item[data-label="Paste"]')
    until(f"{TEXT}.includes('>Words from another app</p>')", "Edit → Paste did not paste the other app's text")
    pictures.shutdown()
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
