// edit-check: words typed on a slide in the editor and saved by itself (ported from the Python `editor`, `autosave`
// and `typing` checks' first steps): one click selects, a second edits; the words are in the file once the status
// says saved, there after the page is loaded again, in the viewer, and nothing else in the file changed.
import { setup, sleep, shot, tally } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('edit', KNOWN);
const S = await setup('tutorial');
const { page, BASE } = S;
const ready = async () => { await page.waitForFunction(() => window.SlideEditor && window.SlideEditor.host && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 90000 }); await sleep(1200); };
const editing = () => page.evaluate(() => !!window.SlideEditor.host.editing);
const saved = () => page.waitForFunction(() => !window.SlideEditor.state().dirty, null, { timeout: 20000 }).then(() => sleep(500), () => {});
const file = () => page.evaluate(() => window.SlideEditor.state().file);
const text = (f) => page.evaluate(async (f) => (await fetch(new URL('../slides/' + f.replace(/^\/?slides\//, ''), location.href), { cache: 'no-store' })).text(), f);
// The middle of the first shown element of that kind on the slide.
const spot = (sel) => page.evaluate((sel) => { const el = [...window.SlideEditor.host.slideShown().querySelectorAll(sel)].filter((e) => e.getClientRects().length)[0]; if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2, words: el.textContent.trim() }; }, sel);
try {
  await page.goto(BASE + 'editor/?talk=tutorial'); await ready();
  await page.evaluate(() => window.SlideDeck.go(1)); await sleep(700);
  const f = await file(), before = await text(f), at = await spot('li');
  ok('the editor opens the tutorial at its second slide, which has a list', !!at && /<li/.test(before), [f, at]);
  ok('nothing is unsaved, nothing is edited before a click', !(await page.evaluate(() => window.SlideEditor.state().dirty)) && !(await editing()));
  await page.mouse.click(at.x, at.y); await sleep(500);
  ok('one click selects: not typing yet', !(await editing()) && await page.evaluate(() => !!window.SlideEditor.host.selected || !!document.querySelector('.edit-frame, .ed-frame, [class*="frame"]')));
  await page.mouse.click(at.x, at.y); await sleep(500);
  if (!(await editing())) { await page.mouse.click(at.x, at.y); await sleep(500); }
  ok('a second click edits: the cursor is in the words', await editing());
  await page.evaluate(() => { const live = window.SlideEditor.host.editing.live, w = document.createTreeWalker(live, NodeFilter.SHOW_TEXT); let last = null; for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim()) last = n; getSelection().collapse(last, last.data.length); });
  await page.keyboard.type(' Typed by edit-check åäö.', { delay: 25 });
  ok('the words appear on the slide as they are typed', /Typed by edit-check åäö\.$/.test(await page.evaluate(() => window.SlideEditor.host.editing.live.textContent.trimEnd())));
  ok('the file is not written while typing goes on', await text(f) === before);
  await shot(page, 'edit-typing');
  await page.keyboard.press('Escape'); await sleep(300);
  ok('Esc ends the typing and keeps the words', !(await editing()) && /Typed by edit-check åäö\./.test(await page.evaluate(() => window.SlideEditor.host.slideShown().textContent)));
  await saved();
  const after = await text(f);
  ok('saved by itself: the words are in the slide\'s file', after.includes('Typed by edit-check åäö.') && !(await page.evaluate(() => window.SlideEditor.state().dirty)), after.slice(0, 300));
  const kind = await page.evaluate(() => window.SlideSaveStatus && window.SlideSaveStatus.state().kind);
  ok('the save status says saved', kind === 'saved', kind);
  // nothing else changed: the file without the typed words is the file as it was
  ok('nothing else in the file changed', after.replace(' Typed by edit-check åäö.', '') === before, [after.length, before.length]);
  await page.reload(); await ready(); await page.evaluate(() => window.SlideDeck.go(1)); await sleep(700);
  ok('the page loaded again shows them', /Typed by edit-check åäö\./.test(await page.evaluate(() => window.SlideEditor.host.slideShown().textContent)));
  await page.goto(BASE + 'presentations/tutorial/?single#/1'); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(600);
  ok('the viewer shows them', /Typed by edit-check åäö\./.test(await page.evaluate(() => window.Reveal.getCurrentSlide().textContent)));
  const hist = await S.get('/api/history?file=' + encodeURIComponent(f));
  ok('the change is a version in the slide\'s history, named as an edit of its text', !hist.error && hist.versions.length === 2 && /^edit · .* · text$/.test(hist.versions[0].subject), JSON.stringify(hist).slice(0, 300));
  ok('no console errors', !S.errors.length, S.errors);
  ok('no answers of 400 or more', !S.bad.length, S.bad);
} catch (e) { ok('the check ran to its end', false, String(e.stack || e)); }
await S.close();
done();
