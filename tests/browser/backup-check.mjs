// backup-check: the Back up to GitHub dialog from its three doors, the chooser, a wrong key, a repository that has
// files, a clash, a second device, and Sign in with GitHub; against the stand-in for GitHub (made-up keys only).
//   node tests/browser/backup-check.mjs [desktop|phone] [--shots <folder>]   (both sizes when nothing is said)
import fs from 'node:fs';
import { serve, launch, standIn, point as pointAt, watch, bare as bareIn, commits, git, key, sleep, shot as snap, tally, workdir, words, SHOTS, VIEW } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('backup', KNOWN);
const KEYWAY = key('keyway', 'KWAY'), NONE = key('none', 'NNNN'), ONE = key('one', 'ONE1'), THREE = key('three', 'THR3'), NOLIST = key('nolist', 'NOLI'), WRONG = key('wrong', 'WRNG');
const only = words[0] || '';
const want = (n) => !words[1] || words[1].split(',').includes(String(n));
const { BASE, stop } = await serve();
let API = '';
const PLACE = 'https://github.com/new?name=slides&visibility=private&description=My+slides+%28slidekit+library%29';
const KEYPAGE = 'https://github.com/settings/personal-access-tokens/new?name=slidekit+slides&description=For+slidekit.+1%29+Under+%22Repository+access%22+choose+%22Only+select+repositories%22+and+pick+slides.+2%29+Leave+%22Contents%22+on+%22Read+and+write%22.+3%29+Press+%22Generate+token%22%2C+copy+it+and+paste+it+into+slidekit.&expires_in=90&contents=write';

let mock = null, browser = null;
try {
  browser = await launch();
  for (const [size, options] of [['desktop', VIEW.desktop], ['phone', VIEW.phone]]) {
    if (only && only !== size) continue;
    console.log(`\n==== ${size}`);
    const W = workdir('backup');
    const bare = (name) => bareIn(`${W}/remote`, 'ada', name);
    const OLD = await bare('old-talks'), NOTES = await bare('notes'), SLIDES = await bare('slides');
    fs.mkdirSync(`${W}/work`); git(`${W}/work`, 'init', '-q', '-b', 'main');
    fs.writeFileSync(`${W}/work/old-notes.md`, '# Old talks\n');
    git(`${W}/work`, 'add', '-A'); git(`${W}/work`, 'commit', '-q', '-m', 'Initial commit'); git(`${W}/work`, 'push', '-q', OLD, 'main');
    // (one made on GitHub with a README: the library has a README.md of its own, so the two cannot be joined unasked)
    const CLASH = await bare('clash');
    fs.writeFileSync(`${W}/work/README.md`, '# Made on GitHub\n');
    git(`${W}/work`, 'add', '-A'); git(`${W}/work`, 'commit', '-q', '-m', 'A README'); git(`${W}/work`, 'push', '-q', CLASH, 'main');
    const APPSLIDES = await bare('app-slides'), KEYREPO = await bare('keyway');
    if (mock) await mock.close();
    const ada = { login: 'ada', id: 7, name: 'Ada Lovelace' };
    mock = await standIn({ root: `${W}/remote`, token: key('owner', 'OWNR'), users: {
      [NONE]: { ...ada, repos: [] }, [ONE]: { ...ada, repos: ['ada/slides'] }, [THREE]: { ...ada, repos: ['ada/slides', 'ada/old-talks', 'ada/notes'] }, [NOLIST]: { ...ada, repos: ['ada/notes', 'ada/clash'], list: false }, [KEYWAY]: { ...ada, repos: ['ada/keyway'] } },
      people: { cy: { login: 'cy', id: 21, name: 'Cy Twombly', installs: [] } } });
    API = mock.url;
    mock.set({ callback: BASE });

    const errors = [], bad = [], opened = [], tabs = [];
    // A fresh browser (a device): its page, with the worker pointed at the stand-in; GitHub's own pages are never loaded.
    const fresh = async (signin = false) => {
      const ctx = await browser.newContext(options), page = await ctx.newPage();
      await ctx.route(/^https:\/\/(www\.)?github\.com\//, (route) => { opened.push(route.request().url()); route.abort(); });
      ctx.on('page', (p) => { tabs.push(p); });
      page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 300)); });
      page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
      ctx.on('response', (r) => { if (r.status() >= 400) bad.push(r.status() + ' ' + r.url().replace(BASE, '/')); });
      const point = async () => {
        await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 30000 });
        return page.evaluate(([api, signin]) => new Promise((done) => { const c = new MessageChannel(); c.port1.onmessage = (e) => done(e.data.api); navigator.serviceWorker.controller.postMessage({ type: 'slide-deck:github-api', api, signin }, [c.port2]); setTimeout(() => done('no answer'), 5000); }), [API, signin]);
      };
      await page.goto(BASE);
      await page.waitForSelector('.first-run', { timeout: 60000 });
      ok('the worker is pointed at the stand-in for GitHub', await point() === API);
      const shot = async (name) => { await page.waitForTimeout(SHOTS ? 350 : 0); await snap(page, `${size}-${name}`); };
      const dialog = page.locator('dialog.bk-ask');
      const create = async () => { await page.getByRole('button', { name: 'Start on this device only' }).click(); await page.getByRole('button', { name: 'Create library' }).click(); await page.waitForSelector('.library-switch', { timeout: 60000 }); };
      const offer = async () => { await page.waitForSelector('.backup-offer', { state: 'attached' }); if (await page.locator('.backup-offer').isVisible()) await page.locator('.backup-offer button', { hasText: 'Back up to GitHub…' }).click(); else { await page.locator('.lib-tab.on').click(); await page.locator('.sd-menu').getByText('Back up to GitHub…').click(); } await page.waitForSelector('dialog.bk-ask[open]'); };
      const paste = async (text) => {
        if (size === 'desktop') {
          await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
          await page.evaluate((t) => navigator.clipboard.writeText(t), text);
          await page.locator('.bk-key').focus();
          await page.keyboard.press('Control+V');
        } else await page.locator('.bk-key').fill(text);
      };
      return { ctx, page, point, shot, dialog, create, offer, paste };
    };
    const body = (d) => d.dialog.evaluate((el) => el.textContent);

    // ================================================================ 1: the whole way, a key that reaches one repository
    if (want(1)) {
      const d = await fresh(), { page, shot, dialog } = d;
      await d.create();
      await page.locator('.welcome >> text=New presentation').click();
      await page.waitForURL(/\/editor\/\?talk=/, { timeout: 60000 });
      await page.waitForSelector('.edit-status .ss-cloud', { timeout: 60000 });
      await page.waitForTimeout(1500);
      await page.keyboard.type('Winter talk');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1500);
      // ---- the editor's cloud popup offers the same dialog
      await page.evaluate(() => window.SlideSaveStatus.ask());
      await page.waitForTimeout(600);
      await page.locator('.edit-status').click();
      await page.waitForSelector('.edit-save-pop');
      ok('the editor: the save popup says On this device only, with Back up to GitHub…', /On this device only\./.test(await page.locator('.edit-save-pop').innerText()) && await page.locator('.edit-save-pop button', { hasText: 'Back up to GitHub…' }).count() === 1, await page.locator('.edit-save-pop').innerText());
      await shot('01-editor-cloud-popup');
      await page.locator('.edit-save-pop button', { hasText: 'Back up to GitHub…' }).click();
      await page.waitForSelector('dialog.bk-ask[open]');
      ok('the editor: it opens the same dialog, the popup gone, the library named', await page.locator('.edit-save-pop').count() === 0 && /Back up slides to GitHub/.test(await dialog.innerText()) && await dialog.locator('.bk-step').count() === 3, await body(d));
      await shot('02-editor-dialog');
      await dialog.getByRole('button', { name: 'Close' }).click();
      // ---- back to the library: the status line
      await page.goto(BASE);
      await page.waitForSelector('.backup-offer', { state: 'attached' });
      await d.point();
      ok('the library page: On this device only · Back up to GitHub…', /^On this device only · Back up to GitHub…$/.test((await page.locator('.backup-offer').innerText()).trim()), await page.locator('.backup-offer').innerText());
      await shot('03-library-status-before');
      await d.offer();
      const hrefs = await dialog.locator('.bk-step a.button').evaluateAll((all) => all.map((a) => [a.textContent, a.href, a.target, a.rel]));
      ok('step 1 would open GitHub\'s new-repository page, filled in, in a new tab', hrefs[0][0] === 'Create on GitHub' && hrefs[0][1] === PLACE && hrefs[0][2] === '_blank' && /noopener/.test(hrefs[0][3]), JSON.stringify(hrefs[0]));
      ok('step 2 would open GitHub\'s new-key page, filled in, in a new tab', hrefs[1][0] === 'Make a key on GitHub' && hrefs[1][1] === KEYPAGE && hrefs[1][2] === '_blank', JSON.stringify(hrefs[1]));
      ok('three steps, none done, nothing to type but the one field', await dialog.locator('.bk-step').count() === 3 && await dialog.locator('.bk-step.done').count() === 0 && await dialog.locator('input').count() === 1);
      const fits = await dialog.evaluate((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1; });
      ok('the dialog is inside the window and does not scroll sideways', fits);
      await shot('04-step-1');
      const before = tabs.length;
      await dialog.locator('.bk-step a.button').nth(0).click();
      await page.waitForFunction(() => document.querySelectorAll('dialog.bk-ask .bk-step.done').length === 1);
      await page.waitForTimeout(500);
      await page.bringToFront();
      ok('step 1 clicked: a new tab asking for that address, and its tick', tabs.length === before + 1 && opened.at(-1) === PLACE && /^Create a private repository\s*\(done\)$/.test(await dialog.locator('.bk-step.done h3').first().textContent()), JSON.stringify([tabs.length - before, opened, await dialog.locator('.bk-step.done h3').first().textContent()]));
      await shot('05-step-2');
      await dialog.locator('.bk-step a.button').nth(1).click();
      await page.waitForFunction(() => document.querySelectorAll('dialog.bk-ask .bk-step.done').length === 2);
      await page.bringToFront();
      ok('step 2 clicked: its tick, and the field has the focus', await page.evaluate(() => document.activeElement.className) === 'bk-key', await page.evaluate(() => document.activeElement.className));
      await shot('06-step-3');
      // closed and opened again (as after coming back from GitHub): the same state
      await dialog.getByRole('button', { name: 'Close' }).click();
      await d.offer();
      ok('opened again: steps 1 and 2 still ticked, the field focused', await dialog.locator('.bk-step.done').count() === 2 && await page.evaluate(() => document.activeElement.className) === 'bk-key');
      // a wrong key first
      await d.paste(WRONG);
      await page.waitForSelector('dialog.bk-ask .bk-bad');
      ok('a wrong key: said in words, step 2 open again, nothing saved', /GitHub did not accept that key: it is wrong or has expired\. Make a new one \(step 2\)\./.test(await body(d)) && await dialog.locator('.bk-step.done').count() === 1
        && (await page.evaluate(() => fetch('/api/github/token', { cache: 'no-store' }).then((r) => r.json()))).saved === false, await body(d));
      await shot('07-wrong-key');
      // the key that reaches exactly one repository: no question is asked
      mock.set({ fail: 'slow' });
      await d.paste(ONE);
      await page.waitForFunction(() => /Signed in as Ada Lovelace/.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 30000 });
      await page.waitForFunction(() => /Sending your library…/.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 30000 });
      ok('Signed in as …, three ticks, then Sending your library…', await dialog.locator('.bk-step.done').count() === 3 && await dialog.locator('input').count() === 0);
      await shot('08-sending'); const t0 = Date.now(); const watchT = setInterval(async () => { console.log('   ', Math.round((Date.now() - t0) / 1000), (await page.locator('dialog.bk-ask').innerText().catch(() => '-')).replace(/\n/g, ' / ').slice(-260)); }, 5000);
      mock.set({ fail: '' });
      await page.waitForFunction(() => /Backed up to ada\/slides\./.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 120000 }).finally(() => clearInterval(watchT));
      console.log('   sent in', Date.now() - t0, 'ms');
      ok('it ends with a tick, Backed up to ada/slides. and Done', /✓ Backed up to ada\/slides\./.test(await body(d)) && await dialog.getByRole('button', { name: 'Done' }).count() === 1 && await dialog.locator('.bk-done a').getAttribute('href') === 'https://github.com/ada/slides', await body(d));
      ok('the stand-in\'s repository holds the library (real git: fsck clean, the presentation is there)', (() => { try { git(SLIDES, 'fsck', '--strict', '--no-dangling'); return git(SLIDES, 'ls-tree', '-r', '--name-only', 'main').includes('presentations/'); } catch (e) { return false; } })());
      ok('the key is nowhere on the page', !(await page.content()).includes(ONE));
      await shot('09-done');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await page.waitForFunction(() => /Backed up to/.test((document.querySelector('.backup-offer') || {}).textContent || ''));
      ok('the status line: Backed up to ada/slides · just now, the repository a link to GitHub', /^Backed up to ada\/slides · just now$/.test((await page.locator('.backup-offer').innerText()).trim()) && await page.locator('.backup-offer a').getAttribute('href') === 'https://github.com/ada/slides' && await page.locator('.backup-offer a').getAttribute('target') === '_blank', await page.locator('.backup-offer').innerText());
      await shot('10-library-status-after');
      // ---- the History panel: one line, then the versions; More holds the old controls
      await page.evaluate(() => window.SlideCore.openHistory());
      await page.waitForSelector('.hp .hp-backup');
      await page.waitForSelector('.hp .hp-commit, .hp .hp-run');
      const hp = page.locator('.hp');
      const order = await hp.locator('.hp-body > *').evaluateAll((all) => all.slice(0, 3).map((e) => e.className || e.localName));
      ok('History: one line (Backed up to ada/slides · when, Sync now, More), then Versions', /Backed up to ada\/slides · /.test(await hp.locator('.hp-backup').innerText()) && await hp.getByRole('button', { name: 'Sync now' }).count() === 1 && order[0] === 'hp-row hp-backup' && order[1] === 'h4'
        && await hp.locator('h4').allInnerTexts().then((t) => t.join('|')) === 'Versions' && await hp.locator('input').count() === 0, JSON.stringify(order) + await hp.locator('h4').allInnerTexts());
      ok('History: no Try it, no Start syncing', await hp.getByRole('button', { name: 'Try it' }).count() === 0 && await hp.getByRole('button', { name: 'Start syncing' }).count() === 0);
      await shot('11-history-closed');
      await hp.getByRole('button', { name: /^More/ }).click();
      await page.waitForSelector('.hp .hp-more-body');
      ok('More: the sync address, the key\'s row (ending, Replace…, Use on another device…, Remove), Automatic or Manual, Sync by itself', await hp.locator('.hp-more-body h4').allInnerTexts().then((t) => t.join('|')) === 'Sync address|GitHub key|Settings'
        && await hp.locator('.hp-more-body input.hp-url').inputValue() === 'https://github.com/ada/slides' && /A key ending in …ONE1 is saved on this device\./.test(await hp.locator('.hp-more-body').innerText())
        && await hp.getByRole('button', { name: 'Replace…' }).count() === 1 && await hp.getByRole('button', { name: 'Use on another device…' }).count() === 1 && await hp.getByRole('button', { name: 'Remove' }).count() === 1
        && /Automatic history/.test(await hp.locator('.hp-more-body').innerText()) && /Sync by itself/.test(await hp.locator('.hp-more-body').innerText()) && !/token/i.test(await hp.innerText()), await hp.locator('.hp-more-body').innerText());
      await shot('12-history-more');
      await hp.getByRole('button', { name: 'Sync now' }).click();
      await page.waitForFunction(() => /In step with GitHub\./.test((document.querySelector('.hp-said') || {}).textContent || ''), null, { timeout: 60000 });
      ok('Sync now works', true);
      // A version made now waits: the line says when it goes, then that it went.
      await page.evaluate(async () => { await fetch('api/new', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fresh: true }) }); });
      await page.reload(); await page.waitForSelector('.backup-offer', { timeout: 30000, state: 'attached' });
      const waiting = await page.locator('.backup-offer').innerText();
      ok('a version that waits says when it is sent', /\d+ versions? saved here, sent in under a minute|sending \d+ versions? now/.test(waiting) && /Send now/.test(waiting), waiting);
      await shot('40-waiting');
      await page.waitForFunction(() => !/version/.test((document.querySelector('.backup-offer') || {}).textContent || 'version'), null, { timeout: 120000 });
      ok('and it is sent by itself, the line back to when', /Backed up to ada\/slides · /.test(await page.locator('.backup-offer').innerText()), await page.locator('.backup-offer').innerText());
      await d.ctx.close();
    }

    // ================================================================ 2: a key that reaches three: the chooser; one that has files
    if (want(2)) {
      const d = await fresh(), { page, shot, dialog } = d;
      await d.create();
      await d.offer();
      await d.paste(THREE);
      await page.waitForSelector('dialog.bk-ask .bk-repo');
      const rows = await dialog.locator('.bk-repo').evaluateAll((all) => all.map((r) => [r.querySelector('.bk-repo-name').textContent, r.querySelector('input').checked, r.querySelector('.bk-repo-facts').textContent]));
      ok('three repositories by name: the one named as the library first and chosen, then the empty one, then the rest; tags', JSON.stringify(rows) === JSON.stringify([['slides', true, 'ada · private'], ['notes', false, 'ada · private · empty'], ['old-talks', false, 'ada · private']])
        && /Choose a repository:/.test(await body(d)) && await dialog.locator('.bk-filter').count() === 0, JSON.stringify(rows));
      await shot('13-chooser');
      await dialog.locator('.bk-repo', { hasText: 'old-talks' }).click();
      await dialog.getByRole('button', { name: 'Back up' }).click();
      await page.waitForFunction(() => /already has files/.test(document.querySelector('dialog.bk-ask').textContent));
      ok('a repository that has files: said before anything is sent', /ada\/old-talks already has files\. The two are joined: nothing is deleted, and you choose where both hold the same file\./.test(await body(d)) && git(OLD, 'rev-list', '--count', 'main').trim() === '1', await body(d));
      await shot('14-has-files');
      await dialog.getByRole('button', { name: 'Join them' }).click();
      await page.waitForFunction(() => /Backed up to ada\/old-talks\./.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 120000 });
      const names = git(OLD, 'ls-tree', '-r', '--name-only', 'main');
      ok('joined: GitHub\'s file and the library\'s are both there (real git: fsck clean)', names.includes('old-notes.md') && names.includes('library.json') && (() => { try { git(OLD, 'fsck', '--strict', '--no-dangling'); return true; } catch (e) { return false; } })(), names.slice(0, 300));
      await dialog.getByRole('button', { name: 'Done' }).click();
      await d.ctx.close();
    }

    // ================================================================ 3: no repository (the help), a refused list (the address), a saved key
    if (want(3)) {
      const d = await fresh(), { page, shot, dialog } = d;
      await d.create();
      await d.offer();
      await d.paste(NONE);
      await page.waitForFunction(() => /cannot write to any repository/.test(document.querySelector('dialog.bk-ask').textContent));
      ok('a key that reaches none: the help in plain words, step 2\'s button again, the field again', /This key cannot write to any repository\. Make it again on GitHub with your repository and Contents: Read and write\./.test(await body(d))
        && await dialog.locator('a.button', { hasText: 'Make a key on GitHub' }).getAttribute('href') === KEYPAGE && await dialog.locator('.bk-key').count() === 1 && /Signed in as Ada Lovelace/.test(await body(d)), await body(d));
      await shot('15-no-repository');
      await d.paste(NOLIST);
      await page.waitForSelector('dialog.bk-ask .bk-typed input');
      ok('a refused list: one address field', /GitHub does not let this key list its repositories\. Type the address/.test(await body(d)) && await dialog.locator('input').count() === 1 && await dialog.locator('.bk-repo').count() === 0, await body(d));
      await shot('16-address-field');
      await dialog.locator('.bk-typed input').fill('ada/nothing');
      await dialog.locator('.bk-typed input').press('Enter');
      await page.waitForSelector('dialog.bk-ask .bk-bad');
      ok('an address that is not there: said, the field stays', /no repository ada\/nothing/.test(await body(d)) && await dialog.locator('.bk-typed input').count() === 1, await body(d));
      await dialog.locator('.bk-typed input').fill('ada/notes');
      await dialog.getByRole('button', { name: 'Back up' }).click();
      await page.waitForFunction(() => /Backed up to ada\/notes\./.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 120000 });
      ok('the typed address works', git(NOTES, 'rev-list', '--count', 'main').trim() >= '1');
      await dialog.getByRole('button', { name: 'Done' }).click();
      // a second library on this device: the key is saved already
      await page.locator('.library-switch').click();
      await page.getByText('Add a library…', { exact: true }).click();
      await page.waitForSelector('dialog.add-library-ask[open]');
      await page.locator('dialog.add-library-ask').getByLabel("The library's name").fill('teaching');
      await page.locator('dialog.add-library-ask').getByRole('button', { name: 'Create library' }).click();
      await page.waitForFunction(() => (document.querySelector('.library-switch .library-name') || {}).textContent === 'teaching', null, { timeout: 30000 });
      await d.point();
      await d.offer();
      ok('a key is saved already: said with its ending, Use it and Make another key', /A key is saved on this device \(ending …NOLI\)\./.test(await body(d)) && await dialog.getByRole('button', { name: 'Use it' }).count() === 1 && await dialog.getByRole('button', { name: 'Make another key' }).count() === 1 && await dialog.locator('.bk-step').count() === 0, await body(d));
      await shot('17-saved-key');
      await dialog.getByRole('button', { name: 'Make another key' }).click();
      ok('Make another key: the three steps, for this library', await dialog.locator('.bk-step').count() === 3 && /name=teaching&/.test(await dialog.locator('.bk-step a.button').first().getAttribute('href')));
      await dialog.getByRole('button', { name: 'Close' }).click();
      // the saved key, and a repository whose files clash with the library's: nothing is joined unasked
      await d.offer();
      ok('opened again after Make another key: the steps, with the way back to the saved key', await dialog.locator('.bk-step').count() === 3 && await dialog.getByRole('button', { name: 'Use the key that is saved (ending …NOLI)' }).count() === 1);
      await dialog.getByRole('button', { name: 'Use the key that is saved (ending …NOLI)' }).click();
      await page.waitForSelector('dialog.bk-ask .bk-typed input');
      await dialog.locator('.bk-typed input').fill('ada/clash');
      await dialog.getByRole('button', { name: 'Back up' }).click();
      await page.waitForFunction(() => /already has files/.test(document.querySelector('dialog.bk-ask').textContent));
      await dialog.getByRole('button', { name: 'Join them' }).click();
      await page.waitForFunction(() => /nothing was joined/.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 60000 });
      ok('files that clash: nothing joined, said, with the way to choose', /ada\/clash holds different versions of some files, so nothing was joined\. Your library is safe here/.test(await body(d)) && await dialog.getByRole('button', { name: 'Choose in Version history' }).count() === 1
        && git(CLASH, 'rev-list', '--count', 'main').trim() === '2', await body(d));
      await shot('17b-clash');
      await dialog.getByRole('button', { name: 'Choose in Version history' }).click();
      await page.waitForSelector('.hp .hp-conflict');
      ok('Version history lists the file with keep mine or take theirs', /Syncing is paused\./.test(await page.locator('.hp-conflict').innerText()) && /README\.md/.test(await page.locator('.hp-conflict').innerText()) && await page.locator('dialog.bk-ask').count() === 0, await page.locator('.hp-conflict').innerText());
      await shot('17c-clash-history');
      await page.locator('.hp-conflict label', { hasText: 'keep mine' }).first().click();
      await page.locator('.hp-conflict').getByRole('button', { name: 'Apply and go on' }).click();
      await page.waitForFunction(() => !document.querySelector('.hp .hp-conflict') && /Backed up to/.test((document.querySelector('.hp .hp-backup') || {}).textContent || ''), null, { timeout: 60000 });
      await page.locator('.hp').getByRole('button', { name: 'Sync now' }).click();
      await page.waitForFunction(() => /In step with GitHub\./.test((document.querySelector('.hp-said') || {}).textContent || ''), null, { timeout: 60000 });
      ok('chosen: the two are joined and in step (real git: both histories on GitHub)', Number(git(CLASH, 'rev-list', '--count', 'main').trim()) >= 4 && git(CLASH, 'rev-list', '--merges', '--count', 'main').trim() === '1', git(CLASH, 'log', '--oneline', 'main'));
      await d.ctx.close();
    }

    // ================================================================ 4: the second device
    if (want(4)) {
      const d = await fresh(), { page, shot } = d;
      await page.locator('.first-key button').click();  // (2026-12-30: "Use a GitHub key" on the first screen)
      await page.waitForSelector('.first-run .bk-key');
      ok('the second device: one field for the key, nothing to type', await page.locator('.first-card input').count() === 1 && /Make a key on GitHub/.test(await page.locator('.first-card').innerText()));
      await shot('18-second-device-key');
      await d.paste(ONE);
      await page.waitForSelector('.first-run .bk-repo');
      ok('the repositories the key reaches, by name, the one chosen already', await page.locator('.first-run .bk-repo').count() === 1 && await page.locator('.first-run .bk-repo input').isChecked() && /Signed in as Ada Lovelace/.test(await page.locator('.first-card').innerText())
        && await page.locator('.first-card input[type=text]:visible').count() === 0, await page.locator('.first-card').innerText());
      await shot('19-second-device-pick');
      await page.getByRole('button', { name: 'Open library' }).click();
      await page.waitForSelector('.library-switch', { timeout: 120000 });
      await page.waitForSelector('.talk-card, tr.talk');
      ok('the library arrives, with the presentation made on the first device', (await page.locator('.library-switch .library-name').innerText()) === 'slides' && /Winter talk/.test(await page.locator('main').innerText()), await page.locator('main').innerText().then((t) => t.slice(0, 300)));
      await page.waitForFunction(() => /Backed up to/.test((document.querySelector('.backup-offer') || {}).textContent || ''), null, { timeout: 20000 }).catch(() => {});
      await shot('20-second-device-library');
      await d.ctx.close();
    }
    // ================================================================ 5: Sign in with GitHub
    if (want(5)) {
      const d = await fresh(true), { page, shot, dialog } = d;
      const asked = [];
      page.on('request', (q) => { if (/\/login\/oauth\/authorize|\/installations\/new/.test(q.url())) asked.push(q.url()); });
      const toast = () => page.locator('#toast').innerText().catch(() => '');
      const hubNow = () => page.evaluate(() => fetch('/api/github/token', { cache: 'no-store' }).then((r) => r.json()));
      await d.create();
      await page.locator('.welcome >> text=New presentation').click();
      await page.waitForURL(/\/editor\/\?talk=/, { timeout: 60000 });
      await page.waitForSelector('.edit-status .ss-cloud', { timeout: 60000 });
      await page.waitForTimeout(1500);
      await page.keyboard.type('Spring talk');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(1500);
      // ---- a code that answers no sign-in begun here: refused in words, nothing sent
      const before = mock.exchanges();
      await page.goto(BASE + '?code=code_from_elsewhere&state=0123456789abcdef0123456789abcdef');
      await page.waitForFunction(() => /That sign-in did not start here: try again\./.test((document.getElementById('toast') || {}).textContent || ''), null, { timeout: 30000 });
      ok('a code with a state that is not ours: refused in plain words, nothing sent, the address forgets it', mock.exchanges() === before && !/code=/.test(page.url()) && (await hubNow()).saved === false, page.url());
      await shot('21-signin-refused');
      await page.evaluate(() => { document.getElementById('toast').textContent = ''; });
      await page.goto(BASE + '?code=' + mock.code('cy') + '&installation_id=9000&setup_action=install');
      await page.waitForSelector('.backup-offer', { state: 'attached' });
      await page.waitForTimeout(800);
      ok('a code from GitHub\'s repository page that was not opened from here: ignored, nothing said', mock.exchanges() === before && !/code=/.test(page.url()) && (await hubNow()).saved === false && !/sign/i.test(await toast()), await toast());
      // ---- the dialog's first screen
      await d.offer();
      ok('the first screen: one main button Sign in with GitHub, one line, and Use a key instead under it', await dialog.locator('.button.primary').allInnerTexts().then((t) => t.join('|')) === 'Continue with GitHub' && !/Nothing else is shared/.test(await body(d))
        && await dialog.getByRole('button', { name: 'Use a key instead' }).count() === 1 && await dialog.locator('.bk-step').count() === 0 && await dialog.locator('input').count() === 0, await body(d));
      await shot('22-signin-first-screen');
      await dialog.getByRole('button', { name: 'Continue with GitHub' }).click();
      await page.waitForSelector('dialog.bk-ask[open] .bk-steps', { timeout: 60000 });
      const went = new URL(asked.find((u) => /authorize/.test(u)));
      ok('it went to GitHub\'s sign-in page with the app\'s id, a word of our own and the tool\'s address to come back to', went.pathname === '/login/oauth/authorize' && went.searchParams.get('client_id') === 'Iv23libsH496ggKpmhHL' && /^[0-9a-f]{32}$/.test(went.searchParams.get('state')) && went.searchParams.get('redirect_uri') === BASE, went.href);
      ok('back from GitHub: the address is clean, the device signed in (kind app), the dialog open again', !/[?&](code|state)=/.test(page.url()) && (await hubNow()).kind === 'app' && (await hubNow()).name === 'Cy Twombly' && (await hubNow()).ending === '');
      const where = await dialog.locator('.bk-step a.button, .bk-step button').evaluateAll((all) => all.map((a) => [a.textContent, a.href || '']));
      ok('signed in, nothing chosen yet: Choose where to keep it, with the two ways (the new-repository page; GitHub\'s page for choosing repositories)', /Signed in as Cy Twombly/.test(await body(d)) && /Create a private repository/.test(await body(d))
        && JSON.stringify(where) === JSON.stringify([['Create on GitHub', PLACE], ['Choose on GitHub', '']]) && /Give this tool access to it/.test(await body(d)) && (await hubNow()).signin.install === API + '/apps/slidekit-serverless/installations/new', JSON.stringify(where) + await body(d));
      await shot('23-signin-choose-where');
      // ---- the person lets the app use a repository (the script grants it on the stand-in), and GitHub comes back
      mock.set({ grant: ['ada/app-slides'] });
      await dialog.getByRole('button', { name: 'Choose on GitHub' }).click();
      await page.waitForFunction(() => /Backed up to ada\/app-slides\./.test((document.querySelector('dialog.bk-ask') || {}).textContent || ''), null, { timeout: 120000 });
      ok('back from GitHub\'s repository page (code, installation_id, setup_action, no state): the one repository is used at once, and the library is backed up', asked.some((u) => /\/apps\/slidekit-serverless\/installations\/new$/.test(u)) && !/code=/.test(page.url())
        && (() => { try { git(APPSLIDES, 'fsck', '--strict', '--no-dangling'); return git(APPSLIDES, 'ls-tree', '-r', '--name-only', 'main').includes('presentations/'); } catch (e) { return false; } })() && /New versions are sent/.test(await body(d)), await body(d));
      await shot('24-signin-done');
      await dialog.getByRole('button', { name: 'Done' }).click();
      await page.waitForFunction(() => /Backed up to/.test((document.querySelector('.backup-offer') || {}).textContent || ''));
      ok('the status line: Backed up to ada/app-slides', /^Backed up to ada\/app-slides · /.test((await page.locator('.backup-offer').innerText()).trim()), await page.locator('.backup-offer').innerText());
      await shot('25-signin-status');
      // ---- History → More: who is signed in, Sign out; no "Use on another device"
      await page.evaluate(() => window.SlideCore.openHistory());
      const hp = page.locator('.hp');
      await page.waitForSelector('.hp .hp-backup');
      await hp.getByRole('button', { name: /^More/ }).click();
      await page.waitForSelector('.hp .hp-more-body');
      ok('More: Signed in to GitHub as Cy Twombly, Sign out, where to manage it; no key words, no Use on another device', /Signed in to GitHub as Cy Twombly/.test(await hp.locator('.hp-more-body').innerText()) && await hp.getByRole('button', { name: 'Sign out' }).count() === 1
        && await hp.getByRole('button', { name: 'Use on another device…' }).count() === 0 && await hp.locator('.hp-more-body a').getAttribute('href') === 'https://github.com/settings/installations' && !/\bkey\b|token/i.test(await hp.locator('.hp-more-body').innerText()), await hp.locator('.hp-more-body').innerText());
      await shot('26-signin-history-more');
      // ---- the sign-in ends (GitHub takes neither token any more): said plainly, with the way back in
      mock.expire(); mock.forget();
      await hp.getByRole('button', { name: 'Sync now' }).click();
      await page.waitForFunction(() => /Signed out of GitHub/.test((document.querySelector('.hp .hp-backup') || {}).textContent || ''), null, { timeout: 60000 });
      ok('a sign-in that ended: History says Signed out of GitHub, with Sign in again', await hp.getByRole('button', { name: 'Sign in again' }).count() === 1 && /Signed out of GitHub: sign in again/.test(await hp.locator('.hp-said').innerText()), await hp.innerText().then((t) => t.slice(0, 300)));
      await shot('27-signed-out-history');
      await hp.getByRole('button', { name: 'Close (Esc)' }).click().catch(() => page.keyboard.press('Escape'));
      await page.reload();
      await page.waitForFunction(() => /Signed out of GitHub/.test((document.querySelector('.backup-offer') || {}).textContent || ''), null, { timeout: 30000 });
      ok('the status line: Signed out of GitHub · Sign in again', /^Signed out of GitHub · Sign in again$/.test((await page.locator('.backup-offer').innerText()).trim()), await page.locator('.backup-offer').innerText());
      await shot('28-signed-out-status');
      await page.locator('.backup-offer button', { hasText: 'Sign in again' }).click();
      await page.waitForFunction(() => /^Backed up to/.test(((document.querySelector('.backup-offer') || {}).textContent || '').trim()), null, { timeout: 60000 });
      ok('Sign in again: to GitHub and back, and the library is in step again', (await hubNow()).kind === 'app' && !/code=/.test(page.url()));
      // ---- Sign out
      await page.evaluate(() => window.SlideCore.openHistory());
      await page.waitForSelector('.hp .hp-backup');
      await hp.getByRole('button', { name: /^More/ }).click().catch(() => {});
      if (!(await hp.locator('.hp-more-body').count())) await hp.getByRole('button', { name: /^More/ }).click();
      await hp.getByRole('button', { name: 'Sign out' }).click();
      await page.waitForFunction(() => /Not signed in to GitHub/i.test((document.querySelector('.hp .hp-more-body') || {}).textContent || ''), null, { timeout: 30000 });
      ok('Sign out: the access is gone from this device, and More offers Sign in with GitHub (and a key instead)', (await hubNow()).saved === false && (await hubNow()).signed_out === false && await hp.getByRole('button', { name: 'Sign in with GitHub' }).count() === 1 && await hp.getByRole('button', { name: 'Use a key instead' }).count() === 1);
      await shot('29-signed-out-by-hand');
      await d.ctx.close();
    }

    // ================================================================ 6: the second device signs in
    if (want(6)) {
      const d = await fresh(true), { page, shot } = d;
      await page.reload(); await page.waitForFunction(() => document.querySelectorAll('.first-ways button').length === 2, null, { timeout: 60000 });  // (2026-12-30: the first card asks once what the tool offers)
      ok('the second device: Sign in with GitHub first, Use a key instead under it, no field yet', await page.locator('.first-ways .button.primary').innerText() === 'Continue with GitHub' && await page.locator('.first-card input:visible').count() === 0 && await page.getByRole('button', { name: 'Use a key instead' }).count() === 1);
      await shot('30-second-device-signin');
      await page.locator('.first-ways .button.primary').click();
      await page.waitForSelector('.first-run .bk-repo', { timeout: 60000 });
      ok('back from GitHub on a first visit: signed in, the repository the app may use listed and chosen, no address to type', /Signed in as Cy Twombly\. This key reaches one repository:|Signed in as Cy Twombly/.test(await page.locator('.first-card').innerText()) && await page.locator('.first-run .bk-repo-name').innerText() === 'app-slides'
        && await page.locator('.first-run .bk-repo input').isChecked() && await page.getByRole('button', { name: 'Not listed? Choose repositories on GitHub' }).count() === 1 && await page.getByRole('button', { name: 'Not in the list? Type its address' }).count() === 0 && !/code=/.test(page.url()), await page.locator('.first-card').innerText());
      await shot('31-second-device-signin-pick');
      await page.getByRole('button', { name: 'Open library' }).click();
      await page.waitForSelector('.library-switch', { timeout: 120000 });
      await page.waitForSelector('.talk-card, tr.talk');
      ok('the library arrives, with the presentation made on the first device', (await page.locator('.library-switch .library-name').innerText()) === 'app-slides' && /Spring talk/.test(await page.locator('main').innerText()), await page.locator('main').innerText().then((t) => t.slice(0, 300)));
      await shot('32-second-device-signin-library');
      await d.ctx.close();
    }

    // ================================================================ 7: where sign-in is offered, a key instead still works end to end
    if (want(7)) {
      const d = await fresh(true), { page, shot, dialog } = d;
      await d.create();
      await d.offer();
      await dialog.getByRole('button', { name: 'Use a key instead' }).click();
      ok('Use a key instead: the three steps, with the way back to signing in', await dialog.locator('.bk-step').count() === 3 && await dialog.getByRole('button', { name: 'Continue with GitHub instead' }).count() === 1);
      await shot('33-key-instead');
      await d.paste(KEYWAY);
      await page.waitForFunction(() => /Backed up to ada\/keyway\./.test(document.querySelector('dialog.bk-ask').textContent), null, { timeout: 120000 });
      ok('the key way works end to end where sign-in is offered', git(KEYREPO, 'ls-tree', '-r', '--name-only', 'main').includes('library.json') && /New versions are sent/.test(await body(d)));
      await dialog.getByRole('button', { name: 'Done' }).click();
      await page.evaluate(() => window.SlideCore.openHistory());
      await page.waitForSelector('.hp .hp-backup');
      await page.locator('.hp').getByRole('button', { name: /^More/ }).click();
      ok('with a key, More keeps the key\'s row and Use on another device…', /A key ending in …KWAY/.test(await page.locator('.hp-more-body').innerText()) && await page.locator('.hp').getByRole('button', { name: 'Use on another device…' }).count() === 1);
      await d.ctx.close();
    }
    const real = errors.filter((e) => !/Failed to load resource/.test(e)); if (real.length) console.log('     console:', JSON.stringify(real));
    // (expected: a name taken; a picture not drawn yet (410, the page then draws it); the stand-in saying empty (409), a wrong or ended key (401), no listing (403), not there (404))
    const provoked = (u) => /^400 \/api\/libraries\/new|^410 \/thumbnails\/|^(409|401|403|404) http:\/\/127\.0\.0\.1:\d+\//.test(u) && (!/^4\d\d http/.test(u) || u.includes(API));
    console.log('     answers of 400 and above:', JSON.stringify([...new Set(bad)]));
    console.log('     tabs opened:', JSON.stringify([...new Set(opened)]));
    ok(`no console errors, no answer of 400 or more (${size})`, real.length === 0 && bad.every(provoked), real.join(' | ') + ' ' + bad.join(' | '));
  }
} catch (e) { ok('the drive ran to its end', false, e && e.stack || e); try { const pg = browser.contexts().at(-1).pages()[0]; await snap(pg, 'failure'); console.log('dialog:', await pg.locator('dialog[open]').first().evaluate((el) => el.innerText).catch(() => '')); } catch (x) {} }
if (browser) await browser.close().catch(() => {});
if (mock) await mock.close();
stop();
done();
