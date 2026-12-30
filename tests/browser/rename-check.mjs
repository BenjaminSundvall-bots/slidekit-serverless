// rename-check: a library renamed from its tab's menu, on a phone (Pixel 7): the field holds the name, the tab
// shows the new one, the folder keeps its own.
import { serve, launch, startHere, watch, shot, tally, VIEW } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('rename', KNOWN);
const { BASE, stop } = await serve();
const browser = await launch();
try {
  const ctx = await browser.newContext(VIEW.phone), { errors, bad } = await watch(ctx, BASE), p = await ctx.newPage();
  await startHere(p, BASE);
  await p.waitForSelector('.library-name', { timeout: 20000 });
  const before = await p.locator('.library-name').first().textContent();
  await p.locator('.library-name').first().click(); await p.waitForTimeout(400);
  if (!(await p.getByText('Rename…').count())) { await p.locator('.library-name').first().click(); await p.waitForTimeout(400); }
  ok('Rename… is in the tab menu', await p.getByText('Rename…').count() === 1);
  await p.getByText('Rename…').click();
  const field = p.locator('dialog input[type=text], dialog input:not([type])').first();
  ok('the field holds the name now', (await field.inputValue()) === before, await field.inputValue());
  await shot(p, 'rename-ask');
  await field.fill('Föreläsningar 2027'); await p.getByRole('button', { name: 'Rename', exact: true }).click();
  await p.waitForFunction(() => document.querySelector('.library-name') && document.querySelector('.library-name').textContent === 'Föreläsningar 2027', null, { timeout: 15000 }).catch(() => {});
  ok('the tab shows the new name', (await p.locator('.library-name').first().textContent()) === 'Föreläsningar 2027');
  const facts = await p.evaluate(async () => { const l = (await (await fetch('api/libraries')).json()); const list = l.libraries || l; const here = list.find((x) => x.open); return { name: here.name, folder: here.folder, path: here.path }; });
  ok('the library says its new name', facts.name === 'Föreläsningar 2027', JSON.stringify(facts));
  ok('the folder keeps its name', facts.folder === before && facts.path.endsWith('/' + before), JSON.stringify(facts));
  await p.reload(); await p.waitForSelector('.library-name', { timeout: 20000 });
  ok('and after the page is loaded again', (await p.locator('.library-name').first().textContent()) === 'Föreläsningar 2027');
  await shot(p, 'rename-done');
  ok('no console errors', errors.length === 0, errors.join(' | '));
  ok('no answers of 400 or more', bad.length === 0, bad.join(' | '));
} catch (e) { ok('the check ran to its end', false, e && e.stack || e); }
await browser.close().catch(() => {}); stop();
done();
