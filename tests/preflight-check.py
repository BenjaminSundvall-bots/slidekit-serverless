#!/usr/bin/env python3
"""Pre-flight in the presenter view (queue item 5b, 2026-12-01), with stubbed devices:

- offered when the presenter view opens; opened from it (and from the bar's button);
- the automatic checks report a state: a second screen (stubbed Window Management), battery
  (stubbed), fonts, pictures and videos, hidden slides, the audience's window (none, then opened),
  microphone and camera (Chromium's fake devices), the clicker (a key that arrives, the talk not moving);
- the boxes to tick by hand; Fine as is; everything ready says Ready, and Start presenting starts;
- the list edited is kept in the preferences; a presentation's own items in its file (meta);
- a browser without the APIs gets boxes to tick, never a guess.

usage: uv run --with playwright==1.64.1 python -B tests/preflight-check.py [--shots DIR]
"""
import json
import os
import sys

sys.dont_write_bytecode = True
import paths  # noqa: E402,F401  (tests/paths.py: the tool's own Python on the import path)
import deck  # noqa: E402
import fixture  # noqa: E402
from fixture import expect  # noqa: E402  (one copy for every check)
STUBS = """
Object.defineProperty(screen, 'isExtended', { value: true, configurable: true });
navigator.getBattery = async () => ({ level: 0.81, charging: true, addEventListener() {} });
"""
NO_APIS = "delete Screen.prototype.isExtended; navigator.getBattery = undefined;"


def main():
    # (Chromium with fake devices: flags of its own, the session's args. `s` below is the checklist's status.)
    session = fixture.session(args=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"], viewport=(1366, 860),
                              permissions=["microphone", "camera"], init_script=STUBS)
    work, base, page = session.work, session.base, session.page
    context = page.context
    status = lambda: page.evaluate("SlidePreflight.status()")  # noqa: E731
    page.goto(f"{base}/presentations/check/?present#/0")
    # (Since 2026-12-01 nothing pops up: the Checklist opens from its button at the top right of the bar.)
    page.wait_for_selector("button.pv-checklist")
    page.wait_for_timeout(800)
    page.click("button.pv-checklist")
    page.wait_for_selector(".pf")
    page.wait_for_function("(() => { const s = SlidePreflight.status(); return s.media !== 'wait' && s.fonts !== 'wait' && s.battery !== 'wait'; })()", timeout=30000)
    s = status()
    expect(s["screens"] == "ok" and s["battery"] == "ok" and s["fonts"] == "ok" and s["hidden"] == "info" and s["offline"] == "info", f"the automatic checks: {s}")
    expect(s["media"] in ("ok", "warn"), f"the talk's pictures and videos: {s['media']}")
    expect(s["audience"] == "bad" and page.locator('.pf-row[data-id="audience"] button', has_text="Open it").count() == 1, f"no audience's window is not said with a fix: {s['audience']}")
    # Microphone and camera: boxes to tick, or Test (Chromium's fake devices).
    expect(s["mic"] == "manual" and s["camera"] == "manual", f"microphone and camera do not start as boxes to tick: {s['mic']}, {s['camera']}")
    page.click('.pf-row[data-id="mic"] button:has-text("Test")')
    page.wait_for_function("SlidePreflight.status().mic === 'ok'", timeout=15000)
    page.click('.pf-row[data-id="camera"] button:has-text("Test")')
    page.wait_for_function("SlidePreflight.status().camera === 'ok'", timeout=15000)
    expect(page.locator(".pf-meter").count() == 1 and page.locator(".pf-camera").count() == 1, "no level meter or camera preview")
    # The clicker: its key arrives, the talk does not move.
    at = page.evaluate("SlidePresenter.state().file")
    page.click('.pf-row[data-id="clicker"] button:has-text("Test")')
    page.keyboard.press("PageDown")
    page.wait_for_function("SlidePreflight.status().clicker === 'ok'", timeout=5000)
    page.wait_for_timeout(400)
    expect(page.evaluate("SlidePresenter.state().file") == at and "PageDown" in page.inner_text('.pf-row[data-id="clicker"]'), "the clicker test moved the talk, or did not say the key")
    # By hand: the boxes; a warning accepted; then Ready, and Start presenting.
    expect(not page.locator(".pf.pf-ready").count(), "Ready before the boxes are ticked")
    for box in page.locator(".pf-manual-list .pf-tick").all():
        box.check()
    # (Each Fine as is goes when pressed: offline the videos' warning has one too, beside the audience's window.)
    while page.locator(".pf-accept").count():
        page.locator(".pf-accept").first.click()
    remaining = {k: v for k, v in status().items() if v not in ("ok", "info")}
    expect(not remaining and page.locator(".pf.pf-ready").count() == 1 and page.inner_text(".pf-sum") == "Ready", f"not ready after ticking and accepting: {remaining}")
    fixture.shot(page, "preflight")
    with context.expect_page() as audience:
        page.click(".pf-start")
    audience.value.wait_for_load_state()
    page.wait_for_function("!document.querySelector('.pf') && SlidePresenter.state().attached", timeout=15000)
    expect(page.evaluate("SlidePresenter.state().clock") <= 2, "Start presenting did not start the clock from 0:00")
    remembered = json.loads(page.evaluate("localStorage.getItem('slide-deck-preflight:check')") or "{}")
    expect(remembered.get("ready") is True and remembered.get("at"), f"the last run is not remembered: {remembered}")
    # The audience's window now: open (headless: not full screen; said so).
    page.click("button.pv-checklist")
    page.wait_for_function("SlidePreflight.status().audience !== 'bad' && SlidePreflight.status().audience !== 'wait'", timeout=10000)
    expect(status()["audience"] in ("warn", "ok", "manual") and "Last run" in page.inner_text(".pf-last"), f"the open audience's window: {status()['audience']}")
    # The list, edited, is kept in the preferences; this presentation's own items in its file.
    page.click('.pf-edit button:has-text("Edit the list")')
    page.fill(".pf-pop textarea", "Water\nMicrophone batteries")
    page.click(".pf-pop .pf-keep")
    page.wait_for_function("document.querySelectorAll('.pf-manual-list .pf-row').length === 2", timeout=10000)
    kept = json.load(open(os.path.join(fixture.config_dir(work), "settings.json"), encoding="utf-8"))
    expect(kept.get("presenter.preflight.items") == ["Water", "Microphone batteries"], f"the edited list is not kept: {kept.get('presenter.preflight.items')}")
    page.click('.pf-edit button:has-text("own")')
    page.fill(".pf-pop textarea", "Demo video unmuted")
    page.click(".pf-pop .pf-keep")
    page.wait_for_function("document.querySelectorAll('.pf-manual-list .pf-row').length === 3", timeout=10000)
    meta = json.load(open(deck.presentation_path("check"), encoding="utf-8")).get("meta", {})
    expect(meta.get("preflight") == "Demo video unmuted" and meta.get("date") == "auto" and "(this presentation)" in page.inner_text(".pf-manual-list"),
           f"this presentation's item is not kept in its file, or meta changed: {meta}")
    page.keyboard.press("Escape")
    expect(not page.locator(".pf").count(), "Esc does not close Pre-flight")

    # A browser without Window Management or Battery: boxes to tick, never a guess.
    other = session.new_page(viewport=(1366, 860), init_script=NO_APIS)
    other.goto(f"{base}/presentations/check/?present#/0")
    other.wait_for_selector("button.pv-checklist")
    other.click("button.pv-checklist")
    other.wait_for_selector(".pf")
    other.wait_for_function("SlidePreflight.status().battery !== 'wait'")
    s2 = other.evaluate("SlidePreflight.status()")
    expect(s2["screens"] == "manual" and s2["battery"] == "manual" and other.locator('.pf-row[data-id="screens"] .pf-tick').count() == 1,
           f"without the APIs the checks guess instead of asking: {s2}")
    return fixture.report()


if __name__ == "__main__":
    sys.exit(main())
