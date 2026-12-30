// accounts-check: the first screen, accounts and the migration from one access, driven against the stand-in for
// GitHub (tests/server/github-mock.mjs; made-up keys only).
//   node tests/browser/accounts-check.mjs [phone|desktop] [--shots <folder>] [review]   (phone when nothing is said;
//   "review" with --shots takes the review pictures at three sizes and checks nothing)
import fs from 'node:fs';
import { serve, launch, standIn, point as pointAt, watch, bare as bareIn, commits, git, key, sleep, shot as snap, tally, workdir, words, SHOTS, VIEW } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('accounts', KNOWN);
const THREE = key('three', 'THR3');
const size = words.includes('desktop') ? 'desktop' : 'phone', REVIEW = words.includes('review') && !!SHOTS;
const { BASE, stop } = await serve();
let mock = null, browser = null, API = '';
try {
  browser = await launch();
  const options = REVIEW ? { ...VIEW.desktop, deviceScaleFactor: 2, colorScheme: 'light' } : VIEW[size];
  const W = workdir('accounts');
  const bare = (owner, name) => bareIn(`${W}/remote`, owner, name);
  const NOTES = await bare('ada', 'notes'), SECOND = await bare('ada', 'second'), SLIDES = await bare('ada', 'slides'), APP = await bare('ada', 'app-slides'), TALKS = await bare('bea', 'talks');
  const ada = { login: 'ada', id: 7, name: 'Ada Lovelace' };
  mock = await standIn({ root: `${W}/remote`, token: key('owner', 'OWNR'), users: { [THREE]: { ...ada, repos: ['ada/slides', 'ada/second', 'ada/notes'] } },
    people: { cy: { login: 'cy', id: 21, name: 'Cy Twombly', installs: [] }, bea: { login: 'bea', id: 33, name: 'Bea Reader', installs: [{ id: 9100, repos: ['bea/talks'] }] } } });
  API = mock.url;
  mock.set({ callback: BASE, person: 'cy' });
  const errors = [], bad = [];
  const fresh = async (signin) => {
    const ctx = await browser.newContext(options), page = await ctx.newPage();
    await watch(ctx, BASE, { errors, bad, allow: (status, url) => status === 409 && url.startsWith(API) });
    const point = () => pointAt(page, API, signin);
    await page.goto(BASE); await page.waitForSelector('.first-run', { timeout: 60000 });
    ok('pointed at the stand-in', await point() === API);
    await page.reload(); await page.waitForSelector('.first-card[data-stage=choose]', { timeout: 60000 });
    await page.waitForFunction((n) => document.querySelectorAll('.first-ways button').length === n, signin ? 2 : 1, { timeout: 15000 }).catch(() => {});
    const api = (path, body) => page.evaluate(async ([path, body]) => { const r = await fetch(location.origin + window.SLIDE_BASE + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' }); return r.json(); }, [path, body]);
    return { ctx, page, point, api };
  };
  const shot = async (page, name, dir = 'shots') => { await page.waitForTimeout(SHOTS ? 400 : 0); await snap(page, (dir === 'review' ? '' : size + '-') + name); };
  const home = async (page) => { await page.waitForURL((u) => String(u).startsWith(BASE) && !/code=/.test(String(u)), { timeout: 30000 }).catch(() => {}); };
  const signed = (page) => page.waitForSelector('.first-card[data-stage=signed]', { timeout: 60000 });
  const backedUp = async (page) => { await page.waitForSelector('dialog.bk-ask', { timeout: 30000 }); await page.waitForFunction(() => /Backed up to/i.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 60000 }).catch(() => {}); const said = await page.locator('dialog.bk-ask').innerText(); await page.locator('dialog.bk-ask .core-ask-choices > button[type=submit]').click(); return said; };
  const pressed = (page, sel) => page.evaluate((sel) => { const b = document.querySelector(sel); b.click(); return { text: b.textContent, off: b.disabled }; }, sel);
  const menuRows = (page) => page.locator('.sd-menu').last().locator('.sd-row').allInnerTexts();

  if (REVIEW) {
    // ---- the review pictures: one context, resized
    const { page } = await fresh(true);
    for (const [name, w, hh] of [['first-desktop-1300x800', 1300, 800], ['first-tablet-820x1100', 820, 1100], ['first-phone-412x915', 412, 915]]) { await page.setViewportSize({ width: w, height: hh }); await shot(page, name, 'review'); }
    mock.set({ person: 'cy', grant: ['ada/app-slides', 'ada/notes'] });
    mock.people.cy.installs.push({ id: 9001, repos: ['ada/app-slides', 'ada/notes'] });
    await page.locator('.first-ways button').first().click(); await home(page); await signed(page);
    await page.locator('.first-panel input[type=radio]').first().waitFor({ timeout: 20000 });
    await shot(page, 'phone-signed-in-two-choices', 'review');
    await page.getByRole('tab', { name: 'New library' }).click();
    await page.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 20000 });
    await shot(page, 'phone-signed-in-new-library', 'review');
    await page.getByRole('button', { name: 'Add another account' }).click();
    await shot(page, 'phone-add-an-account', 'review');
    await page.locator('dialog.add-account-ask').getByRole('button', { name: 'Use a key instead' }).click();
    await page.locator('dialog.add-account-ask .bk-key').fill(THREE);
    await page.waitForFunction(() => /Connected:/.test(document.querySelector('.first-signed').textContent), null, { timeout: 20000 });
    await page.getByRole('tab', { name: 'Open a library from GitHub' }).click();
    await page.locator('.first-panel .bk-group').first().waitFor({ timeout: 20000 });
    await shot(page, 'phone-grouped-repositories', 'review');
    await page.getByRole('button', { name: 'Start on this device only' }).click();
    await shot(page, 'phone-on-this-device', 'review');
    await page.getByRole('button', { name: 'Create library' }).click();
    await page.waitForSelector('.lib-tab', { timeout: 60000 }); await page.waitForSelector('#account .account-initial', { timeout: 20000 });
    await page.locator('#account').click(); await page.waitForSelector('.sd-menu');
    await shot(page, 'phone-accounts-menu', 'review');
    await page.locator('.sd-menu .sd-row').first().click(); await page.waitForTimeout(300);
    await shot(page, 'phone-accounts-menu-one-account', 'review');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    await page.locator('.lib-add').click();
    await page.locator('dialog.add-library-ask').getByLabel('Back up to GitHub').check();
    await page.locator('dialog.add-library-ask .bk-group').first().waitFor({ timeout: 20000 });
    await shot(page, 'phone-add-library-grouped', 'review');
  } else {
    // ---- 1: the first screen; Start on this device only
    {
      const { ctx, page, api } = await fresh(true);
      const first = await page.evaluate(() => { const r = (e) => { const b = e.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height), bottom: Math.round(b.bottom) }; };
        const [go, alone] = document.querySelectorAll('.first-ways button'), key = document.querySelector('.first-key button');
        return { h2: document.querySelector('.first-run h2').textContent, lead: document.querySelector('.first-lead').textContent, go: go.textContent, primary: go.classList.contains('primary'), alone: alone.textContent, key: key.textContent, tag: alone.tagName,
          a: r(go), b: r(alone), k: r(key), vh: innerHeight, mark: !!document.querySelector('.first-run .start-mark svg, .first-run .start-mark *'), tick: !!document.querySelector('.first-run input[type=checkbox]') }; });
      ok('the first screen: Welcome to slidekit, one line, Continue with GitHub (primary), Start on this device only, Use a key instead', first.h2 === 'Welcome to slidekit' && first.lead === 'Make slides in your browser.' && first.go === 'Continue with GitHub' && first.primary && first.alone === 'Start on this device only' && first.key === 'Use a key instead' && first.mark, JSON.stringify(first));
      ok('"Start on this device only" is a full button of the same size, and everything is above the fold', first.tag === 'BUTTON' && first.a.w === first.b.w && first.a.h === first.b.h && first.k.bottom <= first.vh && !first.tick, JSON.stringify(first));
      await shot(page, '1-first-screen');
      await page.getByRole('button', { name: 'Start on this device only' }).click();
      const tick = page.getByLabel('Back up to GitHub');
      ok('on this device only: the name, Create library, the tick there and not ticked, a way back', await page.getByLabel("The library's name").count() === 1 && await tick.count() === 1 && !(await tick.isChecked()) && await page.getByRole('button', { name: 'Back' }).count() === 1);
      await page.getByRole('button', { name: 'Back' }).click();
      ok('Back: the first choice again', await page.locator('.first-card[data-stage=choose] .first-ways button').count() === 2);
      await page.getByRole('button', { name: 'Start on this device only' }).click();
      await shot(page, '1-on-this-device');
      const at = await pressed(page, '.first-card .button.primary');
      ok('Create library pressed: at once Creating… and off', at.text === 'Creating…' && at.off, JSON.stringify(at));
      await page.waitForSelector('.lib-tab', { timeout: 60000 });
      const got = await api('api/accounts');
      ok('the library is made, on this device only, with no account', got.accounts.length === 0 && await page.locator('.lib-tab.on').getAttribute('data-state') === 'device' && await page.locator('.first-run').count() === 0, JSON.stringify(got.accounts));
      await page.locator('#account').click(); await page.waitForSelector('.sd-menu');
      const rows = await menuRows(page);
      ok('the circle with no account: a person, and Add an account…', rows.length === 1 && /Add an account…/.test(rows[0]) && await page.locator('#account svg').count() === 1, rows.join(' | '));
      await page.keyboard.press('Escape');
      await page.reload(); await page.waitForSelector('.lib-tab', { timeout: 60000 });
      ok('a returning visitor never sees the first screen', await page.locator('.first-run').count() === 0);
      await ctx.close();
    }
    // ---- 3: Continue with GitHub → New library, backed up
    {
      const { ctx, page } = await fresh(true);
      mock.set({ person: 'cy', grant: ['ada/app-slides', 'ada/notes'] });
      const at = await pressed(page, '.first-ways .button.primary');
      ok('Continue with GitHub pressed: at once Opening GitHub… and off', at.text === 'Opening GitHub…' && at.off, JSON.stringify(at));
      await home(page); await signed(page);
      ok('back from GitHub: the same card says Signed in as Cy Twombly, with the two things to do', /Signed in as Cy Twombly/.test(await page.locator('.first-signed').innerText()) && (await page.getByRole('tab').allInnerTexts()).join('|') === 'Open a library from GitHub|New library', await page.locator('.first-card').innerText());
      ok('the first sign-in asks GitHub for no account chooser', mock.prompts().slice(-1)[0] === '', JSON.stringify(mock.prompts()));
      const choose = page.locator('.first-panel').getByRole('button', { name: 'Choose repositories on GitHub' });
      await choose.waitFor({ timeout: 20000 });
      ok('signed in with nothing granted: Choose repositories on GitHub', /may not use a repository/.test(await page.locator('.first-panel').innerText()));
      await choose.click(); await home(page); await signed(page);
      await page.locator('.first-panel input[type=radio]').first().waitFor({ timeout: 20000 });
      ok('then back here: the repositories listed', (await page.locator('.first-panel .bk-repo').count()) === 2, await page.locator('.first-panel').innerText());
      const fold = await page.evaluate(() => { const t = document.querySelector('.first-tabs').getBoundingClientRect(); return t.bottom <= innerHeight; });
      ok('the two choices are above the fold', fold);
      await shot(page, '3-signed-in');
      await page.getByRole('tab', { name: 'New library' }).click();
      await page.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 20000 });
      ok('New library: Back up to GitHub is ticked, since they are signed in', await page.getByLabel('Back up to GitHub').isChecked());
      await page.getByLabel("The library's name").fill('app-slides');
      await page.locator('.add-sync').getByRole('button', { name: 'Refresh' }).click();
      await page.waitForFunction(() => /app-slides/.test((document.querySelector('.add-sync input[type=radio]:checked') || { closest: () => ({ textContent: '' }) }).closest('label').textContent), null, { timeout: 20000 }).catch(() => {});
      ok('the repository of the library\'s name is the one chosen', /app-slides/.test(await page.locator('.add-sync input[type=radio]:checked').evaluate((r) => r.closest('label').textContent)));
      await page.getByRole('button', { name: 'Create library' }).click();
      const said = await backedUp(page);
      ok('Create library: made and sent; the stand-in\'s repository has the commits', commits(APP) !== '0' && /Backed up to/.test(said), said.slice(0, 200) + ' commits ' + commits(APP));
      ok('sent as cy', mock.writes().filter((w) => w.repo === 'ada/app-slides').length > 0 && mock.writes().filter((w) => w.repo === 'ada/app-slides').every((w) => w.login === 'cy'));
      await page.waitForSelector('.lib-tab.on', { timeout: 60000 });
      await page.waitForFunction(() => /cloud/.test(document.querySelector('.lib-tab.on').dataset.state || ''), null, { timeout: 20000 }).catch(() => {});
      await page.locator('.lib-tab.on').click(); await page.waitForSelector('.sd-menu');
      const head = await page.locator('.sd-menu .sd-head').first().innerText();
      ok('the tab\'s menu says which account: Backed up to ada/app-slides · … · as cy', /Backed up to ada\/app-slides/.test(head) && / · as cy$/.test(head), head);
      ok('with one account there is no Use another account…', !(await menuRows(page)).some((r) => /Use another account/.test(r)));
      await page.keyboard.press('Escape');
      await ctx.close();
    }
    // ---- 2: Continue with GitHub → Open a library from GitHub; 6: the same account again
    {
      const { ctx, page, api } = await fresh(true);
      mock.set({ person: 'cy' });
      await page.locator('.first-ways .button.primary').click(); await home(page); await signed(page);
      await page.locator('.first-panel input[type=radio]').first().waitFor({ timeout: 20000 });
      await page.waitForFunction(() => /slidekit library/.test(document.querySelector('.first-panel').textContent), null, { timeout: 20000 }).catch(() => {});
      const rows = await page.locator('.first-panel .bk-repo').allInnerTexts();
      ok('Open a library from GitHub: the repositories, the one that holds a library marked and chosen', rows.length === 2 && /app-slides[\s\S]*slidekit library/.test(rows[0]) && !/slidekit library/.test(rows[1]) && /app-slides/.test(await page.locator('.first-panel input[type=radio]:checked').evaluate((r) => r.closest('label').textContent)), rows.join(' | '));
      await shot(page, '2-open-from-github');
      mock.set({ fail: 'slow' });
      const at = await page.evaluate(() => { const b = document.querySelector('.first-panel .button.primary'); const was = b.textContent; b.click(); return { was, text: b.textContent, off: b.disabled, line: document.querySelector('.first-panel .add-busy').textContent }; });
      ok('Open library pressed: at once Opening… and off, and the line in the card says what is fetched', at.was === 'Open library' && at.text === 'Opening…' && at.off && /^Getting ada\/app-slides from GitHub…/.test(at.line), JSON.stringify(at));
      mock.set({ fail: '' });
      await page.waitForSelector('.lib-tab.on', { timeout: 90000 });
      await page.waitForFunction(() => /cloud/.test(document.querySelector('.lib-tab.on').dataset.state || ''), null, { timeout: 20000 }).catch(() => {});
      const libs = (await api('api/libraries')).libraries.filter((l) => !l.builtin);
      ok('opened: the library from ada/app-slides, synced through cy, its own (never asked about trust)', libs.length === 1 && libs[0].from === 'ada/app-slides' && libs[0].as === 'cy' && libs[0].own === true && /cloud/.test(await page.locator('.lib-tab.on').getAttribute('data-state')), JSON.stringify(libs));
      // ---- 6: the same account signed in twice
      await page.locator('#account').click(); await page.waitForSelector('.sd-menu');
      let menu = await menuRows(page);
      ok('the circle: the account as a row (name, GitHub · github.com), then Add an account…', menu.length === 2 && /Cy Twombly[\s\S]*GitHub · github\.com/.test(menu[0]) && /Add an account…/.test(menu[1]) && await page.locator('#account .account-initial').innerText() === 'C', menu.join(' | '));
      await page.locator('.sd-menu .sd-row').first().click(); await page.waitForTimeout(250);
      menu = await menuRows(page);
      ok('its entries: Manage on GitHub… and Sign out', menu.join('|') === 'Manage on GitHub…|Sign out', menu.join(' | '));
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      if (await page.locator('.sd-menu').count() === 0) { await page.locator('#account').click(); await page.waitForSelector('.sd-menu'); }
      await page.locator('.sd-menu').first().locator('.sd-row', { hasText: 'Add an account…' }).click();
      const dlg = page.locator('dialog.add-account-ask');
      await dlg.waitFor();
      const words = await dlg.innerText();
      ok('Add an account…: GitHub, Continue with GitHub, Use a key instead, and how GitHub chooses who signs in', /To add another account, switch accounts on GitHub when it asks\./.test(words) && /Continue with GitHub/.test(words) && /Use a key instead/.test(words), words);
      const fits = await dlg.evaluate((d) => { const r = d.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && d.scrollWidth <= d.clientWidth + 1; });
      ok('the dialog fits the screen', fits);
      await shot(page, '6-add-account');
      await dlg.getByRole('button', { name: 'Continue with GitHub' }).click(); await home(page);
      await page.waitForFunction(() => /Already connected/.test((document.getElementById('toast') || document.body).textContent), null, { timeout: 30000 }).catch(() => {});
      const toast = await page.evaluate(() => [...document.querySelectorAll('#toast, .toast')].map((t) => t.textContent).join(' '));
      const now = await api('api/accounts');
      ok('the same person again: "Already connected: cy", no duplicate', /Already connected: cy/.test(toast) && now.accounts.length === 1, toast + JSON.stringify(now.accounts.map((a) => a.login)));
      ok('adding another account asks GitHub for its account chooser (prompt=select_account)', mock.prompts().slice(-1)[0] === 'select_account', JSON.stringify(mock.prompts()));
      await ctx.close();
    }
    // ---- 5: two accounts: a key (ada) and a sign-in as another person (bea)
    {
      const { ctx, page, api } = await fresh(true);
      await page.getByRole('button', { name: 'Use a key instead' }).click();
      await page.locator('.first-card .bk-key').waitFor({ timeout: 15000 });
      ok('the key route from the first screen: the field, the link to make one, the code from another device, a way back', /Make a key on GitHub/.test(await page.locator('.first-card').innerText()) && /Use on another device/.test(await page.locator('.first-card').innerText()) && await page.getByRole('button', { name: 'Back' }).count() === 1);
      await page.locator('.first-card .bk-key').fill(THREE);
      await signed(page);
      await page.locator('.first-panel input[type=radio]').first().waitFor({ timeout: 20000 }).catch(() => {});
      ok('a key pasted: the card says whose it is', /Signed in as Ada Lovelace \(a key ending in …THR3\)/.test(await page.locator('.first-signed').innerText()), await page.locator('.first-signed').innerText());
      mock.set({ person: 'bea' });
      await page.getByRole('button', { name: 'Add another account' }).click();
      await page.locator('dialog.add-account-ask').getByRole('button', { name: 'Continue with GitHub' }).click(); await home(page); await signed(page);
      await page.waitForFunction(() => /Connected:/.test(document.querySelector('.first-signed').textContent), null, { timeout: 20000 }).catch(() => {});
      ok('a second account from the first screen: Connected: Ada Lovelace · Bea Reader', /Connected: Ada Lovelace · Bea Reader/.test(await page.locator('.first-signed').innerText()), await page.locator('.first-signed').innerText());
      await page.locator('.first-panel .bk-group').first().waitFor({ timeout: 20000 }).catch(() => {});
      const heads = await page.locator('.first-panel .bk-group').allInnerTexts();
      ok('the repositories are listed by account, under a small heading each (name · service)', heads.length === 2 && /^Ada Lovelace · GitHub · key …THR3$/.test(heads[0]) && /^Bea Reader · GitHub$/.test(heads[1]) && await page.locator('.first-panel .bk-repo').count() === 4, heads.join(' | '));
      ok('Not listed? Choose repositories on GitHub stands with the sign-in\'s part only', await page.locator('.first-panel .bk-group-more').count() === 1);
      await shot(page, '5-grouped');
      // a library through each: slides as ada (the key), talks as bea (the sign-in)
      await page.getByRole('tab', { name: 'New library' }).click();
      await page.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 20000 });
      ok('New library: the same list by account, ada/slides chosen for a library called slides', /^slides/.test(await page.locator('.add-sync input[type=radio]:checked').evaluate((r) => r.closest('label').textContent)) && await page.locator('.add-sync .bk-group').count() === 2);
      await page.getByRole('button', { name: 'Create library' }).click();
      await backedUp(page);
      await page.waitForSelector('.lib-tab.on', { timeout: 60000 });
      await page.locator('.lib-add').click();
      const dlg = page.locator('dialog.add-library-ask');
      await dlg.getByLabel("The library's name").fill('talks');
      await dlg.getByLabel('Back up to GitHub').check();
      await dlg.locator('.add-sync input[type=radio]').first().waitFor({ timeout: 20000 });
      await page.waitForFunction(() => /talks/.test((document.querySelector('dialog.add-library-ask .add-sync input[type=radio]:checked') || { closest: () => ({ textContent: '' }) }).closest('label').textContent), null, { timeout: 5000 }).catch(() => {});
      if (!/^talks/.test(await dlg.locator('.add-sync input[type=radio]:checked').evaluate((r) => r.closest('label').textContent))) await dlg.locator('.add-sync label.bk-repo', { hasText: 'talks' }).click();
      await shot(page, '5-add-library-dialog');
      await dlg.getByRole('button', { name: 'Create library' }).click();
      await backedUp(page);
      await page.waitForFunction(() => document.querySelectorAll('.lib-tab').length === 2, null, { timeout: 30000 }).catch(() => {});
      const by = (repo) => [...new Set(mock.writes().filter((w) => w.repo === repo).map((w) => w.login))].join(',');
      ok('each library was sent as its own account (the stand-in saw whose token wrote)', commits(SLIDES) !== '0' && commits(TALKS) !== '0' && by('ada/slides') === 'ada' && by('bea/talks') === 'bea', `${by('ada/slides')} / ${by('bea/talks')} commits ${commits(SLIDES)} ${commits(TALKS)}`);
      await page.waitForFunction(() => /cloud/.test((document.querySelector('.lib-tab.on') || { dataset: {} }).dataset.state || ''), null, { timeout: 20000 }).catch(() => {});
      await page.locator('#account').click(); await page.waitForSelector('.sd-menu');
      let menu = await menuRows(page);
      ok('the accounts menu lists both, the key marked as one', menu.length === 3 && /Ada Lovelace[\s\S]*GitHub · github\.com · key …THR3/.test(menu[0]) && /Bea Reader[\s\S]*GitHub · github\.com\s*▸?$/.test(menu[1].trim()) && /Add an account…/.test(menu[2]), menu.join(' | '));
      const fit = await page.locator('.sd-menu').first().evaluate((m) => { const r = m.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; });
      ok('the menu fits the screen', fit);
      await shot(page, '5-accounts-menu');
      await page.keyboard.press('Escape');
      await page.locator('.lib-tab.on').click(); await page.waitForSelector('.sd-menu');
      const head = await page.locator('.sd-menu .sd-head').first().innerText();
      menu = await menuRows(page);
      ok('the open library\'s tab: … · as bea, and Use another account…', / · as bea$/.test(head) && menu.some((r) => /Use another account…/.test(r)), head + ' || ' + menu.join(' | '));
      await page.keyboard.press('Escape');
      // remove bea: talks needs connecting again, slides still syncs
      await page.locator('#account').click(); await page.waitForSelector('.sd-menu');
      await page.locator('.sd-menu .sd-row', { hasText: 'Bea Reader' }).click(); await page.waitForTimeout(250);
      await page.locator('.sd-menu').last().locator('.sd-row', { hasText: 'Sign out' }).click();
      await page.waitForFunction(() => document.querySelector('.lib-tab.on').dataset.state === 'attention', null, { timeout: 20000 }).catch(() => {});
      const left = await api('api/accounts'), talks = await api('api/sync/now', {}), brief = await api('api/sync/brief');
      ok('Bea signed out: the other account stays', left.accounts.length === 1 && left.accounts[0].login === 'ada', JSON.stringify(left.accounts.map((a) => a.login)));
      ok('the removed account\'s library says it needs connecting again, and is not sent as another account', talks.ok === false && /no longer on this device/.test(talks.error) && brief.gone === true && await page.locator('.lib-tab.on').getAttribute('data-state') === 'attention' && /Needs connecting again/.test(await page.locator('.backup-offer').innerText().catch(() => page.locator('.lib-tab.on').getAttribute('title'))), JSON.stringify([talks, brief]).slice(0, 400));
      await shot(page, '5-needs-connecting');
      const before = mock.writes().length;
      await page.locator('.lib-tab', { hasText: 'slides' }).click();
      await page.waitForFunction(() => /slides/.test(document.querySelector('.lib-tab.on').textContent), null, { timeout: 30000 });
      const still = await api('api/sync/now', {}), b2 = await api('api/sync/brief');
      ok('the other library still syncs, as ada', still.ok === true && b2.as === 'ada' && b2.gone === false && mock.writes().slice(before).every((w) => w.login === 'ada'), JSON.stringify([still, b2]).slice(0, 400));
      await ctx.close();
    }
    // ---- 4: a device from before accounts (/config/github.json, no account recorded in the library)
    {
      const { ctx, page, api } = await fresh(false);
      const ways = await page.locator('.first-ways button').allInnerTexts(), link = await page.locator('.first-key button').innerText();
      ok('where the tool offers no sign-in: Start on this device only, and Use a GitHub key', ways.join('|') === 'Start on this device only' && link === 'Use a GitHub key', ways.join('|') + ' ' + link);
      await page.getByRole('button', { name: 'Use a GitHub key' }).click();
      await page.locator('.first-card .bk-key').fill(THREE);
      await signed(page);
      await page.getByRole('tab', { name: 'New library' }).click();
      await page.getByLabel("The library's name").fill('second');
      await page.locator('.add-sync').getByRole('button', { name: 'Refresh' }).click();
      await page.waitForFunction(() => /second/.test((document.querySelector('.add-sync input[type=radio]:checked') || { closest: () => ({ textContent: '' }) }).closest('label').textContent), null, { timeout: 20000 }).catch(() => {});
      await page.getByRole('button', { name: 'Create library' }).click();
      await backedUp(page);
      await page.waitForSelector('.lib-tab.on', { timeout: 60000 });
      // the device as it was before accounts: the one access in github.json, nothing recorded in the library
      const made = await page.evaluate(async (token) => {
        try {
          const top = await (await navigator.storage.getDirectory()).getDirectoryHandle('slide-deck');
          const config = await top.getDirectoryHandle('config');
          const put = async (dir, name, text) => { const w = await (await dir.getFileHandle(name, { create: true })).createWritable(); await w.write(text); await w.close(); };
          await put(config, 'github.json', JSON.stringify({ token, user: { login: 'ada', id: 7, name: 'Ada Lovelace' } }));
          await config.removeEntry('accounts.json');
          const git = await (await (await top.getDirectoryHandle('lib')).getDirectoryHandle('second')).getDirectoryHandle('.git');
          const text = await (await (await git.getFileHandle('config')).getFile()).text();
          await put(git, 'config', text.split('\n').filter((l) => !/slidekit-account/.test(l)).join('\n'));
          return /slidekit-account/.test(text) ? 'ok' : 'no account was recorded';
        } catch (e) { return String(e); }
      }, THREE);
      ok('(the device is put back as it was before accounts: github.json, no account in the library)', made === 'ok', made);
      await page.reload(); await page.waitForSelector('.lib-tab.on', { timeout: 60000 });
      const got = await api('api/accounts');
      ok('migration: the one access is the first account (a key, Ada, …THR3)', got.accounts.length === 1 && got.accounts[0].kind === 'key' && got.accounts[0].login === 'ada' && got.accounts[0].ending === 'THR3' && got.accounts[0].saved === true, JSON.stringify(got.accounts));
      const before = Object.values(mock.stats()).reduce((a, b) => a + b, 0);
      const now = await api('api/sync/now', {}), brief = await api('api/sync/brief');
      ok('and syncing still works, through that account, which the library now records', now.ok === true && brief.as === 'ada' && brief.account === got.accounts[0].id && brief.gone === false && Object.values(mock.stats()).reduce((a, b) => a + b, 0) > before, JSON.stringify([now, brief]).slice(0, 400));
      await page.waitForSelector('#account .account-initial', { timeout: 20000 }).catch(() => {});
      ok('the circle shows it', await page.locator('#account .account-initial').innerText().catch(() => '') === 'A');
      await ctx.close();
    }
    ok('no errors in the console', !errors.length, errors.join(' || '));
    ok('no answers of 400 or more', !bad.length, bad.join(' || '));
  }
} catch (e) { ok('the drive ran to its end', false, e && e.stack || e); }
finally { if (browser) await browser.close().catch(() => {}); if (mock) await mock.close(); stop(); }
done();
