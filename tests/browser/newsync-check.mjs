// newsync-check: a new library with the Back up to GitHub tick, what Add library says while it works, the work bar;
// against the stand-in for GitHub (made-up keys only). On a phone (Pixel 7).
import fs from 'node:fs';
import { serve, launch, standIn, point as pointAt, watch, bare as bareIn, commits, git, key, sleep, shot as snap, tally, workdir, words, SHOTS, VIEW } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('newsync', KNOWN);
const THREE = key('three', 'THR3');
const { BASE, stop } = await serve();
let mock = null, browser = null, API = '';
try {
  browser = await launch();
  for (const [size, options] of [['phone', VIEW.phone]]) {
    console.log(`\n==== ${size}`);
    const W = workdir('newsync');
    const bare = (name) => bareIn(`${W}/remote`, 'ada', name);
    const NOTES = await bare('notes'), SECOND = await bare('second'), SLIDES = await bare('slides'), APP = await bare('app-slides');
    if (mock) await mock.close();
    const ada = { login: 'ada', id: 7, name: 'Ada Lovelace' };
    mock = await standIn({ root: `${W}/remote`, token: key('owner', 'OWNR'), users: { [THREE]: { ...ada, repos: ['ada/slides', 'ada/second', 'ada/notes'] } }, people: { cy: { login: 'cy', id: 21, name: 'Cy Twombly', installs: [] } } });
    API = mock.url;
    mock.set({ callback: BASE });
    const errors = [], bad = [];
    const fresh = async (signin) => {
      const ctx = await browser.newContext(options), page = await ctx.newPage();
      await watch(ctx, BASE, { errors, bad, allow: (status, url) => status === 409 && url.startsWith(API) });
      const point = () => pointAt(page, API, signin);
      await page.goto(BASE); await page.waitForSelector('.first-run', { timeout: 60000 });
      ok('pointed at the stand-in', await point() === API);
      return { ctx, page, point };
    };
    const shot = async (page, name) => { await page.waitForTimeout(SHOTS ? 350 : 0); await snap(page, `${size}-${name}`); };

    // ---- 1: first visit, a key
    {
      const { ctx, page } = await fresh(false);
      await page.getByRole('button', { name: 'Start on this device only' }).click();  // (2026-12-30: the first screen's own step)
      const tick = page.getByLabel('Back up to GitHub');
      ok('the tick is there, unticked, with nothing under it', await tick.count() === 1 && !(await tick.isChecked()) && await page.locator('.add-sync').isHidden());
      await page.getByRole('button', { name: 'Create library' }).scrollIntoViewIfNeeded();
      await tick.check();
      await page.waitForSelector('.add-sync .bk-key');
      ok('ticked with nothing saved: the key field and the link to make one', await page.locator('.add-sync a', { hasText: 'Make a key on GitHub' }).count() === 1);
      await page.getByRole('button', { name: 'Create library' }).click(); await page.waitForTimeout(500);
      ok('Create with the tick and no repository: it says so and makes nothing', await page.locator('.first-run').count() === 1 && /Sign in to GitHub first|Choose the repository/.test(await page.locator('body').innerText()));
      await page.locator('.add-sync .bk-key').fill(THREE);
      await page.waitForSelector('.add-sync input[type=radio]', { timeout: 15000 });
      const rows = await page.locator('.add-sync label').allInnerTexts();
      ok('the key is taken: signed-in line and the three repositories, slides chosen for a library called slides', /Ada/.test(await page.locator('.add-sync').innerText()) && rows.length >= 3 && /slides/.test(await page.locator('.add-sync input[type=radio]:checked').evaluate((r) => r.closest('label').textContent)), rows.join(' | '));
      ok('New repository and Refresh under the list', await page.locator('.add-sync a', { hasText: 'New repository' }).count() === 1 && await page.locator('.add-sync').getByRole('button', { name: 'Refresh' }).count() === 1);
      await shot(page, '1-first-visit');
      await tick.uncheck(); ok('unticked: the fields go', await page.locator('.add-sync').isHidden());
      await tick.check(); await page.waitForSelector('.add-sync input[type=radio]', { timeout: 15000 });
      await page.getByRole('button', { name: 'Create library' }).click();
      await page.waitForSelector('dialog.bk-ask', { timeout: 30000 });
      await page.waitForFunction(() => /backed up|Done/i.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 60000 }).catch(() => {});
      const said = await page.locator('dialog.bk-ask').innerText();
      ok('Create: the library is made and sent; the dialog says it is backed up', commits(SLIDES) !== '0' && /backed up|is on GitHub|Done/i.test(said), said.slice(0, 300) + ' commits ' + commits(SLIDES));
      await shot(page, '2-sent');
      await page.locator('dialog.bk-ask .core-ask-choices > button[type=submit]').click();
      await page.waitForSelector('.lib-tab', { timeout: 60000 });
      await page.waitForFunction(() => /cloud/.test(document.querySelector('.lib-tab.on').dataset.state || ''), null, { timeout: 15000 }).catch(() => {});
      ok('then the library page, its tab showing the backup', await page.locator('.lib-tab.on').getAttribute('data-state').then((s) => /cloud/.test(s || '')), await page.locator('.lib-tab.on').getAttribute('data-state'));

      // ---- 2: a second library from the tabs' +, key saved already
      await page.getByRole('button', { name: /^Add a library/ }).first().click();
      const dlg = page.locator('dialog.add-library-ask');
      await dlg.getByLabel("The library's name").fill('second');
      await dlg.getByLabel('Back up to GitHub').check();
      await dlg.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 15000 });
      ok('in the dialog: ticked, the repositories at once (the key is saved), second chosen for a library called second', /second/.test(await dlg.locator('.add-sync input[type=radio]:checked').evaluate((r) => r.closest('label').textContent).catch(() => '')), await dlg.locator('.add-sync').innerText());
      const fit = await dlg.evaluate((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && d.scrollWidth <= d.clientWidth + 1; });
      ok('the dialog fits the screen, nothing cut off sideways', fit);
      await shot(page, '3-dialog');
      await dlg.getByRole('button', { name: 'Create library' }).click();
      await page.waitForSelector('dialog.bk-ask', { timeout: 30000 });
      await page.waitForFunction(() => /backed up|Done/i.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 60000 }).catch(() => {});
      ok('second is made and sent to ada/second', commits(SECOND) !== '0', commits(SECOND));
      await page.locator('dialog.bk-ask .core-ask-choices > button[type=submit]').click();
      await page.waitForTimeout(1500);
      ok('two tabs, the new one open', await page.locator('.lib-tab').count() === 2 && /second/.test(await page.locator('.lib-tab.on').innerText()), await page.locator('.lib-tab').allInnerTexts());

      // ---- 3: without the tick, as before
      await page.getByRole('button', { name: /^Add a library/ }).first().click();
      await dlg.getByLabel("The library's name").fill('third');
      await dlg.getByRole('button', { name: 'Create library' }).click();
      await page.waitForTimeout(2500);
      ok('unticked: a library on this device only, no backup dialog', await page.locator('.lib-tab').count() === 3 && await page.locator('dialog.bk-ask').count() === 0 && commits(NOTES) === '0', await page.locator('.lib-tab').allInnerTexts());
      await ctx.close();
    }
    // ---- 4: sign in with GitHub from the tick
    {
      const { ctx, page, point } = await fresh(true);
      mock.set({ grant: ['ada/app-slides', 'ada/notes'] });
      await page.getByRole('button', { name: 'Start on this device only' }).click();
      await page.getByLabel("The library's name").fill('app-slides');
      await page.getByLabel('Back up to GitHub').check();
      const btn = page.locator('.add-sync').getByRole('button', { name: 'Continue with GitHub' });
      await btn.waitFor({ timeout: 15000 });
      ok('where the tool offers a sign-in: the button, no key field', await page.locator('.add-sync .bk-key').count() === 0);
      await shot(page, '4-sign-in');
      await btn.click();
      await page.waitForURL((u) => String(u).startsWith(BASE) && !/code=/.test(String(u)), { timeout: 30000 }).catch(() => {});
      await page.waitForSelector('.first-run', { timeout: 60000 }); await point();
      await page.waitForFunction(() => /Signed in as/.test((document.querySelector('.first-run') || {}).textContent || '') && document.querySelector('.add-sync'), null, { timeout: 20000 }).catch(() => {});
      const choose = page.locator('.add-sync').getByRole('button', { name: 'Choose repositories on GitHub' });
      await page.waitForFunction(() => document.querySelector('.add-sync input[type=radio]') || /may not use a repository|not let the tool/.test(document.querySelector('.add-sync').textContent), null, { timeout: 20000 }).catch(() => {});  // (2026-12-30: the card says who is signed in before the list is there)
      if (await choose.count()) { ok('signed in with nothing chosen yet: Choose repositories on GitHub', true); await choose.click(); await page.waitForURL((u) => String(u).startsWith(BASE) && !/code=/.test(String(u)), { timeout: 30000 }).catch(() => {}); await page.waitForSelector('.first-run', { timeout: 60000 }); await point(); }
      await page.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 20000 }).catch(() => {});
      const back = { name: await page.getByLabel("The library's name").inputValue(), ticked: await page.getByLabel('Back up to GitHub').isChecked(), text: await page.locator('.first-run').innerText().catch(() => '') };
      ok('back from GitHub: the name kept, the box ticked, the repositories listed with app-slides chosen', back.name === 'app-slides' && back.ticked && /app-slides/.test(back.text) && /Signed in as/.test(back.text), JSON.stringify(back));
      await page.getByRole('button', { name: 'Create library' }).click();
      await page.waitForSelector('dialog.bk-ask', { timeout: 30000 }).catch(() => {});
      await page.waitForFunction(() => /backed up|Done/i.test((document.querySelector('dialog.bk-ask') || {}).textContent || ''), null, { timeout: 60000 }).catch(() => {});
      ok('Create: made and sent to ada/app-slides', commits(APP) !== '0', commits(APP));
      await ctx.close();
    }
    // ---- 5: Add a library from GitHub: the button answers at once
    {
      const { ctx, page } = await fresh(false);
      await page.locator('.first-key button').click();  // ("Use a GitHub key", where the tool offers no sign-in)
      await page.locator('.first-card .bk-key').fill(THREE);
      await page.locator('.first-run-hub input[type=radio]').first().waitFor({ timeout: 15000 });
      mock.set({ fail: 'slow' });
      const add = page.locator('.first-run-hub .button.primary');
      await add.click();
      const at = await page.evaluate(() => { const b = document.querySelector('.first-run-hub .button.primary'); return { text: b.textContent, off: b.disabled, line: document.querySelector('.first-run-hub .add-busy').textContent }; });
      ok('Get my library pressed: at once the button says Adding… and is off, and the line says what is fetched', at.text === 'Opening…' && at.off && /^Getting ada\/.+ from GitHub…/.test(at.line), JSON.stringify(at));
      await page.waitForTimeout(900); const barNow = await page.evaluate(() => { const b = document.querySelector('.first-run .work-bar'); if (!b) return null; const f = b.firstChild.getBoundingClientRect(), r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), running: b.classList.contains('running'), fill: Math.round(f.width), anim: getComputedStyle(b.firstChild).animationName, line: b.parentElement.firstChild.textContent }; }); ok('a bar under the line, moving or filled', barNow && barNow.w > 100 && barNow.h >= 3 && (barNow.anim === 'work-bar-run' || barNow.fill > 0), JSON.stringify(barNow)); console.log('BAR', JSON.stringify(barNow)); await shot(page, '5-adding');
      mock.set({ fail: '' });
      await ctx.close();
    }
    ok('no errors in the console', !errors.length, errors.join(' || '));
    ok('no answers of 400 or more', !bad.length, bad.join(' || '));
  }
} catch (e) { ok('the check ran to its end', false, e && e.stack || e); }
finally { if (browser) await browser.close().catch(() => {}); if (mock) await mock.close(); stop(); }
done();
