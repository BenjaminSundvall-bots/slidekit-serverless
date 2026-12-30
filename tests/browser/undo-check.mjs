// undo-check: Ctrl+Z and Ctrl+Y in the editor (ported from the Python `editor` and `older` checks' undo steps):
// two changes made one after the other (words typed, a thing deleted) are taken back one at a time, newest first,
// and put back in order; the file follows each step once saved; the Edit menu's Undo and Redo do the same.
import { setup, sleep, shot, tally } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('undo', KNOWN);
const S = await setup('tutorial');
const { page, BASE } = S;
const ready = async () => { await page.waitForFunction(() => window.SlideEditor && window.SlideEditor.host && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 90000 }); await sleep(1200); };
const editing = () => page.evaluate(() => !!window.SlideEditor.host.editing);
const saved = () => page.waitForFunction(() => !window.SlideEditor.state().dirty, null, { timeout: 20000 }).then(() => sleep(500), () => {});
const text = (f) => page.evaluate(async (f) => (await fetch(new URL('../slides/' + f.replace(/^\/?slides\//, ''), location.href), { cache: 'no-store' })).text(), f);
const shown = () => page.evaluate(() => window.SlideEditor.host.slideShown().textContent);
const things = () => page.evaluate(() => window.SlideEditor.host.slideShown().querySelectorAll('.slide-body .el').length);
const spot = (sel) => page.evaluate((sel) => { const el = [...window.SlideEditor.host.slideShown().querySelectorAll(sel)].filter((e) => e.getClientRects().length)[0]; if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2 }; }, sel);
const key = async (k) => { await page.keyboard.press(k); await sleep(600); };
try {
  await page.goto(BASE + 'editor/?talk=tutorial'); await ready();
  await page.evaluate(() => window.SlideDeck.go(1)); await sleep(700);
  const f = await page.evaluate(() => window.SlideEditor.state().file), before = await text(f), n0 = await things(), at = await spot('li');
  // change 1: words typed
  await page.mouse.click(at.x, at.y); await sleep(500);
  for (let i = 0; i < 2 && !(await editing()); i++) { await page.mouse.click(at.x, at.y); await sleep(500); }
  await page.evaluate(() => { const live = window.SlideEditor.host.editing.live, w = document.createTreeWalker(live, NodeFilter.SHOW_TEXT); let last = null; for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim()) last = n; getSelection().collapse(last, last.data.length); });
  await page.keyboard.type(' UNDOME', { delay: 25 });
  await key('Escape'); await saved();
  const one = await text(f);
  ok('change 1: words typed and saved', /UNDOME/.test(await shown()) && one.includes('UNDOME'));
  // change 2: the selected thing deleted
  if (!(await page.evaluate(() => !!window.SlideEditor.host.selected))) { await page.mouse.click(at.x, at.y); await sleep(400); }
  await key('Delete'); await saved();
  const two = await text(f);
  ok('change 2: the selected thing deleted and saved', await things() === n0 - 1 && !two.includes('UNDOME'), [n0, await things()]);
  await shot(page, 'undo-two-changes');
  // undo, newest first
  await key('Control+z'); await saved();
  ok('Ctrl+Z once: the thing is back, with the typed words', await things() === n0 && /UNDOME/.test(await shown()), [await things()]);
  ok('and the file is as after change 1', await text(f) === one);
  await key('Control+z'); await saved();
  ok('Ctrl+Z again: the typed words are gone', !/UNDOME/.test(await shown()) && await things() === n0);
  ok('and the file is as it was at the start', await text(f) === before);
  await key('Control+z'); await sleep(300);
  ok('Ctrl+Z with nothing left to undo changes nothing', !/UNDOME/.test(await shown()) && await things() === n0 && await text(f) === before);
  // redo, in order
  await key('Control+y'); await saved();
  ok('Ctrl+Y: the typed words are back', /UNDOME/.test(await shown()) && await text(f) === one);
  await key('Control+Shift+z'); await saved();
  ok('Ctrl+Shift+Z: the thing is deleted again', await things() === n0 - 1 && await text(f) === two);
  await key('Control+y'); await sleep(300);
  ok('Ctrl+Y with nothing left to redo changes nothing', await things() === n0 - 1 && await text(f) === two);
  // the Edit menu
  const menu = async (item) => { await page.locator('[role=menubar] *').getByText('Edit', { exact: true }).first().click(); await sleep(300); await page.getByRole('menuitem', { name: item }).first().click(); await sleep(700); };
  await menu(/^Undo/); await saved();
  ok('Edit → Undo takes the delete back', await things() === n0 && await text(f) === one, [await things()]);
  await menu(/^Redo/); await saved();
  ok('Edit → Redo deletes it again', await things() === n0 - 1 && await text(f) === two, [await things()]);
  // a new change after an undo drops what could be redone
  await key('Control+z'); await saved();
  const again = await spot('li'); await page.mouse.click(again.x, again.y); await sleep(500);
  for (let i = 0; i < 2 && !(await editing()); i++) { await page.mouse.click(again.x, again.y); await sleep(500); }
  await page.keyboard.type('X', { delay: 25 }); await key('Escape'); await saved();
  const three = await text(f);
  await key('Control+y'); await saved();
  ok('a new change after an undo: Ctrl+Y has nothing to put back', await things() === n0 && await text(f) === three, [await things()]);
  ok('no console errors', !S.errors.length, S.errors);
  ok('no answers of 400 or more', !S.bad.length, S.bad);
} catch (e) { ok('the check ran to its end', false, String(e.stack || e)); }
await S.close();
done();
