// presenter-check: the Presenter view's audience window toggle, a still row, the teleprompter's box; Esc, the end of full screen and E do not end a presentation, Edit does.
import { setup, sleep, shot as snap, tally, FIXTURES } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('presenter', KNOWN);
const S = await setup(FIXTURES + '/talk', { deviceScaleFactor: 1, viewport: { width: 1830, height: 1085 } });
const { page, ctx, BASE } = S;
const audiences = () => ctx.pages().filter((p) => !p.isClosed() && /\?audience/.test(p.url()));
try {
  // (1) the owner's way: Present (on this screen), then the bar's switch to Presenter, then the audience window
  await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1500);
  await page.locator('.ws-present').click(); await sleep(2500);
  const box = page.frameLocator('.ws-single-box:not(.ws-waiting) iframe');
  await page.mouse.move(600, 500); await page.mouse.move(620, 520); await sleep(400);
  await box.locator('.deck-controls [data-action="next"]').click(); await sleep(300);
  await box.locator('.deck-modes [data-mode="present"]').click();
  const pv0 = page.frameLocator('iframe.ws-presenter:not(.ws-single)');
  await pv0.locator('.pv-bar .deck-place').waitFor({ timeout: 30000 }); await sleep(3000);
  const lit0 = () => pv0.locator('.pv-window').evaluate((b) => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true');
  ok('(1) Slides → Presenter inside the editor: the editor\'s own Presenter view at slide 2, and no audience window opened by itself', await page.locator('.ws-single-box:not(.ws-waiting)').count() === 0 && audiences().length === 0 && ctx.pages().length === 1 && !(await lit0()) && (await pv0.locator('.pv-bar .deck-place').innerText()).startsWith('2 /'), [audiences().length, await pv0.locator('.pv-bar .deck-place').innerText().catch(String), S.errors]);
  ok('(1) nothing is said about a window that is not there', !/No window|Waiting for the window/.test(await pv0.locator('body').innerText()));
  await pv0.locator('.pv-window').click(); await sleep(3000);
  ok('(1) its button opens the audience window: the Presenter view is still there, the editor did not come back', audiences().length === 1 && await lit0() && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 1 && await page.evaluate(() => document.documentElement.classList.contains('presenting')), [audiences().length]);
  await pv0.locator('.pv-window').click(); await sleep(2000);
  ok('(1) a click again closes it; the Presenter view stays', audiences().length === 0 && !(await lit0()) && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 1, [audiences().length]);
  await pv0.locator('.pv-window').click(); await sleep(3000);
  ok('(1) and opens it once more', audiences().length === 1 && await lit0(), [audiences().length]);
  await pv0.locator('.pv-end').click(); await sleep(1500);
  ok('(1) End: back in the editor at slide 2, the audience window closed', audiences().length === 0 && await page.locator('iframe.ws-presenter').count() === 0 && await page.evaluate(() => window.Reveal.getIndices().h) === 1, [audiences().length]);
  // (1) from the editor's menu
  await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1500);
  await page.locator('.ws-present-more').click(); await sleep(300);
  const [aud0] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('menuitem', { name: /^Presenter view$/ }).click()]);
  const pv = page.frameLocator('iframe.ws-presenter:not(.ws-single)');
  await pv.locator('.pv-bar .deck-place').waitFor({ timeout: 30000 }); await sleep(2500);
  const lit = () => pv.locator('.pv-window').evaluate((b) => b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true');
  ok('(1) from the editor: the audience window is open and the button lit', audiences().length === 1 && await lit(), [audiences().length, await lit().catch(String)]);
  ok('(2) no menu on it, no chip', await pv.locator('.pv-window').getAttribute('aria-haspopup') === null && !/closed|open|▾/.test(await pv.locator('.pv-window').innerText()), await pv.locator('.pv-window').innerText());
  await pv.locator('.pv-window').click(); await sleep(2000);
  ok('(1) a click closes it; the Presenter stays', audiences().length === 0 && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 1 && !(await lit()) && await pv.locator('.vw-menu').count() === 0, [audiences().length, await page.locator('iframe.ws-presenter').count()]);
  await pv.locator('.pv-window').click(); await sleep(3000);
  ok('(1) a click opens it again: a new audience window, the Presenter still there, the editor not back', audiences().length === 1 && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 1 && await lit() && await page.evaluate(() => document.documentElement.classList.contains('presenting')), [audiences().length, await page.locator('iframe.ws-presenter').count(), ctx.pages().map((p) => p.url())]);
  await sleep(1500);
  ok('(1) still so a moment later', audiences().length === 1 && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 1);
  await snap(page, 'presenter-editor-1830');
  await pv.locator('.pv-end').click(); await sleep(1200);

  // (1) from the address
  await page.goto('about:blank'); await page.goto(BASE + 'presentations/talk/?present#/0'); await page.waitForSelector('.pv-bar .deck-place'); await sleep(2500);
  const lit2 = () => page.locator('.pv-window').evaluate((b) => b.classList.contains('on'));
  ok('(1) by its address: no window yet, the button not lit', audiences().length === 0 && !(await lit2()), audiences().length);
  const [aud] = await Promise.all([ctx.waitForEvent('page'), page.locator('.pv-window').click()]); await sleep(3000);
  ok('(1) a click opens the audience window; this page is still the Presenter', /\?present/.test(page.url()) && audiences().length === 1 && await lit2(), [page.url(), audiences().length]);
  // (3) a still row
  const xs = () => page.evaluate(() => ['.pv-clock', '[data-tool="clock"]', '[data-tool="reset"]', '[data-tool="teleprompter"]', '.pv-window', '.pv-end'].map((s) => { const e = document.querySelector('.deck-dock ' + s); return e ? Math.round(e.getBoundingClientRect().left) : null; }));
  const go = async (n) => { await page.locator('.deck-controls [data-action="place"]').click(); await page.locator('.deck-go input').fill(String(n)); await page.locator('.deck-go input').press('Enter'); await page.waitForFunction((n) => (document.querySelector('.pv-bar .deck-place') || {}).textContent.startsWith(n + ' /'), n); await sleep(500); };
  await go(1); const out = await xs();
  await go(5); const inside = await xs();
  await snap(page, 'presenter-1830');
  await page.locator('[data-tool="teleprompter"]').click(); await sleep(1200);
  const withTp = await xs();
  const same = (a, b) => a.every((v, i) => v !== null && Math.abs(v - b[i]) <= 1);
  ok('(3) clock, pause, reset, Teleprompter, Audience window, End stay put: outside a section, inside one, teleprompter on', same(out, inside) && same(out, withTp), [out, inside, withTp]);
  ok('(3) no section label in the bottom row', await page.locator('.deck-dock .pv-chapter').count() === 0);
  // (4) the teleprompter's box
  const tp = await page.evaluate(() => { const box = [...document.querySelectorAll('[class*="tp-"], .pv-tele, .pv-prompter')].filter((e) => e.getClientRects().length).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
    if (!box) return null; const r = box.getBoundingClientRect(), cs = getComputedStyle(box);
    const row = box.querySelector('.tp-bar, .tp-controls, [class*="tp-tools"]') || [...box.querySelectorAll('*')].find((e) => /wpm/.test(e.textContent) && e.children.length > 3);
    const kids = row ? [...row.querySelectorAll('button, input, span')].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect()) : [];
    return { cls: box.className, radius: parseFloat(cs.borderTopLeftRadius), box: [r.left, r.top, r.right, r.bottom].map(Math.round), row: row ? row.className : null, kids: kids.length, out: kids.filter((k) => k.left < r.left - 0.5 || k.right > r.right + 0.5 || k.top < r.top - 0.5 || k.bottom > r.bottom + 0.5).length, win: [innerWidth, innerHeight] }; });
  ok('(4) the teleprompter is a rectangle (radius ≤ 12), its controls inside it, it inside the window', tp && tp.radius <= 12 && tp.kids > 4 && tp.out === 0 && tp.box[0] >= 0 && tp.box[1] >= 0 && tp.box[2] <= tp.win[0] && tp.box[3] <= tp.win[1], tp);
  await snap(page, 'presenter-teleprompter-1830');
  await page.setViewportSize({ width: 1300, height: 800 }); await sleep(800);
  await snap(page, 'presenter-teleprompter-1300');
  await page.locator('[data-tool="teleprompter"]').click(); await sleep(600);
  await snap(page, 'presenter-1300');
  await page.locator('.pv-window').click(); await sleep(2000);
  ok('(1) a click again closes the audience window; the Presenter stays', audiences().length === 0 && /\?present/.test(page.url()) && !(await lit2()), [audiences().length, page.url()]);
  // (5) Esc and the end of full screen do not end a presentation opened from the editor; only the bar's Edit does (2026-12-30)
  await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1500);
  await page.locator('.ws-present').click(); await sleep(2500);
  const boxes = () => page.locator('.ws-single-box:not(.ws-waiting)').count(), single = page.frameLocator('.ws-single-box:not(.ws-waiting) iframe');
  const presenting = () => page.evaluate(() => document.documentElement.classList.contains('presenting'));
  ok('(5) Present from the editor: the slides on this screen', await boxes() === 1 && await presenting());
  await single.locator('body').press('ArrowRight'); await sleep(500);
  await page.evaluate(() => document.fullscreenElement ? document.exitFullscreen() : null); await sleep(800);
  ok('(5) full screen left: the presentation is still there', await boxes() === 1 && await presenting());
  await single.locator('body').press('Escape'); await sleep(600); await single.locator('body').press('Escape'); await sleep(600);
  ok('(5) Esc twice: still there', await boxes() === 1 && await presenting());
  await single.locator('body').press('e'); await sleep(800);
  ok('(5) the key E does nothing', await boxes() === 1 && await presenting());
  await page.mouse.move(700, 500); await page.mouse.move(720, 520); await sleep(400);
  ok('(5) the bar has Edit, saying so', await single.locator('.deck-edit').count() === 1 && /^Edit$/.test(await single.locator('.deck-edit').evaluate((b) => b.dataset.tip || b.title || b.getAttribute('aria-label') || '')), await single.locator('.deck-edit').evaluate((b) => b.outerHTML.slice(0, 200)).catch(String));
  await single.locator('.deck-edit').click(); await sleep(1500);
  ok('(5) Edit: back in the editor, at the slide that was shown (2)', await boxes() === 0 && !(await presenting()) && await page.evaluate(() => window.Reveal.getIndices().h) === 1, [await boxes(), await page.evaluate(() => window.Reveal.getIndices().h)]);
  // (6) the browser's Back while presenting comes back to the editor, at the slide on show; no step is left behind
  const lenWas = await page.evaluate(() => history.length);
  await page.locator('.ws-present').click(); await sleep(2500);
  await page.mouse.move(600, 500); await page.mouse.move(620, 520); await sleep(400);
  const startedAt = await page.frameLocator('.ws-single-box:not(.ws-waiting) iframe').locator('body').evaluate(() => window.Reveal.getIndices().h);
  await page.frameLocator('.ws-single-box:not(.ws-waiting) iframe').locator('body').press('ArrowRight'); await sleep(500);
  const shownAt = await page.frameLocator('.ws-single-box:not(.ws-waiting) iframe').locator('body').evaluate(() => window.Reveal.getIndices().h);
  await page.goBack(); await sleep(1500);
  ok('(6) Slides, Back: the editor, at the slide that was shown (one on from where it began)', /\/editor\//.test(page.url()) && await boxes() === 0 && !(await presenting()) && shownAt === startedAt + 1 && await page.evaluate(() => window.Reveal.getIndices().h) === shownAt, [startedAt, shownAt, page.url(), await boxes(), await page.evaluate(() => window.Reveal.getIndices().h)]);
  await page.locator('.ws-present').click(); await sleep(2500);
  await page.mouse.move(600, 500); await page.mouse.move(620, 520); await sleep(400);
  await page.frameLocator('.ws-single-box:not(.ws-waiting) iframe').locator('.deck-modes [data-mode="present"]').click();
  await page.frameLocator('iframe.ws-presenter:not(.ws-single)').locator('.pv-bar .deck-place').waitFor({ timeout: 30000 }); await sleep(2500);
  await page.goBack(); await sleep(1500);
  ok('(6) Slides, Presenter, Back: the editor', /\/editor\//.test(page.url()) && await boxes() === 0 && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 0 && !(await presenting()), page.url());
  await page.locator('.ws-present').click(); await sleep(2500);
  await page.mouse.move(600, 500); await page.mouse.move(620, 520); await sleep(400);
  await page.frameLocator('.ws-single-box:not(.ws-waiting) iframe').locator('.deck-edit').click(); await sleep(1500);
  ok('(6) ended by Edit: no step left in the history', await page.evaluate(() => history.state) === null && await page.evaluate(() => history.length) <= lenWas + 1, [lenWas, await page.evaluate(() => history.length)]);
  ok('no console errors', S.errors.length === 0, S.errors);
  ok('no answers ≥ 400', S.bad.filter((b) => !/api\/comments/.test(b)).length === 0, S.bad);
} catch (e) { ok('ran to the end', false, String(e.stack || e)); }
await S.close();
done();
