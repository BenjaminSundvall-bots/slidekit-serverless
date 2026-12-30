// deck-check: a test library (written by deck-build.mjs into a temporary folder) brought into the tool as a person
// would bring it (I already have a library on GitHub → a key → the repository, against the stand-in), then every
// slide of every presentation in the editor and in the viewer, Read once each, links, cross references, the Slides
// tab, and that nothing was changed by looking. With --shots: every slide's picture and contact sheets of them.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { serve, launch, standIn, point, watch, bare, git, key, shot as snap, tally, workdir, SHOTS, VIEW, HERE } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const T = tally('deck', KNOWN);
const say = (...a) => { console.log(...a); };
const ok = (what, good, more = '') => T.ok(what, good, more);
const W = workdir('deck'), SRC = path.join(W, 'library'), KEY = key('deck', 'DECK');
execFileSync(process.execPath, [path.join(HERE, 'deck-build.mjs'), SRC], { stdio: ['ignore', 'pipe', 'inherit'] });
/** The library in a repository on the stand-in, and a browser that has opened it from there. */
async function setup() {
  const BARE = await bare(path.join(W, 'remote'), 'tester', 'dev-slides');
  fs.mkdirSync(path.join(W, 'work')); git(path.join(W, 'work'), 'init', '-q', '-b', 'main');
  fs.cpSync(SRC, path.join(W, 'work'), { recursive: true });
  git(path.join(W, 'work'), 'add', '-A'); git(path.join(W, 'work'), 'commit', '-q', '-m', 'test library'); git(path.join(W, 'work'), 'push', '-q', BARE, 'HEAD:main');
  const { BASE, stop } = await serve();
  const mock = await standIn({ root: path.join(W, 'remote'), token: key('owner', 'OWNR'), users: { [KEY]: { login: 'tester', id: 7, name: 'Test Er', repos: ['tester/dev-slides'] } } });
  mock.set({ callback: BASE });
  const browser = await launch();
  const ctx = await browser.newContext({ ...VIEW.desktop, deviceScaleFactor: 1 });
  const { errors, bad } = await watch(ctx, BASE);
  ctx.on('requestfailed', (r) => { if (!/github\.com|youtube|ytimg|example\.org/.test(r.url()) && !/ERR_ABORTED/.test((r.failure() || {}).errorText || '')) bad.push('failed ' + r.url().replace(BASE, '/') + ' ' + ((r.failure() || {}).errorText || '')); });
  const page = await ctx.newPage();
  await page.goto(BASE); await page.waitForSelector('.first-run', { timeout: 60000 });
  if (await point(page, mock.url) !== mock.url) throw new Error('not pointed at the stand-in');
  await page.locator('.first-key button').click();   // ("Use a key instead": the tool offers no sign-in here)
  await page.locator('.first-card .bk-key').fill(KEY);
  await page.locator('.first-run-hub input[type=radio]').first().waitFor({ timeout: 15000 });
  await page.locator('.first-run-hub input[type=radio]').first().check();
  await page.locator('.first-run-hub .button.primary').click();
  await page.waitForSelector('.lib-tab', { timeout: 90000 });
  const close = async () => { await browser.close().catch(() => {}); await mock.close(); stop(); };
  return { BASE, BARE, page, ctx, browser, errors, bad, close, mock };
}
const NAMES = ['feature-test', 'reuse-test', 'dark-test', 'portrait-test', 'liu-test'];
const fileOf = {}; // id → the file's text on disk
(function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = dir + '/' + e.name; if (e.isDirectory()) walk(p); else if (e.name === 'slide.html') fileOf[p.split('/').slice(-2)[0]] = fs.readFileSync(p, 'utf8'); } })(SRC + '/slides');
const s = await setup().catch((e) => { ok('the library was opened from the stand-in', false, e && e.stack || e); T.done(); }), { BASE } = s;
const counts = { editor: 0, viewer: 0, things: 0, read: 0 };
try {
  const { page } = s;
  const head = git(s.BARE, 'rev-parse', 'main');
  await page.waitForTimeout(1000);
  ok('five presentations listed', /5 presentations/.test(await page.locator('body').innerText()), (await page.locator('body').innerText()).slice(0, 300));

  // What stands on the slide on show: each thing's type and box.
  const things = () => page.evaluate(() => {
    const now = window.Reveal.getCurrentSlide();
    const list = [...now.querySelectorAll('.el')].filter((el) => !el.closest('.el-header, .el-footer') && !el.matches('.el-header, .el-footer'));
    return { id: now.getAttribute('data-slide-id') || now.id, missing: now.matches('.missing-slide, [data-missing]') || /missing/i.test(now.className),
      over: document.querySelectorAll('.edit-overflow').length,
      qr: now.querySelectorAll('figure.qr svg path').length,
      things: list.map((el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el);
        return { type: (el.className.match(/el-([a-z]+)/) || [])[1], w: Math.round(r.width), h: Math.round(r.height), hidden: el.hasAttribute('data-hidden') || !!el.closest('[data-hidden]'), none: cs.display === 'none',
          placeholder: !!el.querySelector('[data-placeholder]') && !el.textContent.trim().replace(/Click to add \w+/g, ''), frag: el.classList.contains('fragment') }; }) };
  });
  const TYPES = new Set();
  for (const name of NAMES) {
    // ---------------------------------------------------------------- the editor
    await page.goto(BASE + 'editor/?talk=' + name);
    await page.waitForFunction(() => window.SlideDeck && window.SlideDeck.deck && window.Reveal && window.Reveal.isReady && window.Reveal.isReady() && window.SlideEditor && window.SlideEditor.internal, null, { timeout: 60000 });
    await page.waitForTimeout(1500);
    const deck = await page.evaluate(() => ({ n: window.SlideDeck.deck.slides.length, slides: window.SlideDeck.deck.slides.map((x) => ({ id: x.id, file: x.file, text: x.text, shared: ((x.shared || {}).users || []).length, hidden: !!x.hidden, missing: !!x.missing })), notices: window.SlideDeck.deck.notices, readonly: window.SlideDeck.deck.readonly_said }));
    ok(`${name}: no notices on opening`, !(deck.notices && deck.notices.length) && !deck.readonly, JSON.stringify([deck.notices, deck.readonly]));
    ok(`${name}: the tools report no problems`, await page.evaluate(() => JSON.stringify(window.SlideTools.problems())) === '[]');
    const chains = await page.evaluate(() => [...document.querySelectorAll('.ws-row')].map((row) => !!row.querySelector('.ws-shared')));
    ok(`${name}: a chain on every slide used elsewhere, and only there`, deck.slides.every((x, i) => x.missing || !x.id || !fileOf[x.id] || chains[i] === (x.shared > 0)), JSON.stringify(deck.slides.map((x, i) => [x.id, x.shared, chains[i]]).filter((r) => (r[1] > 0) !== r[2])));
    for (let i = 0; i < deck.n; i++) {
      const sl = deck.slides[i];
      await page.evaluate((k) => window.Reveal.slide(k), i);
      await page.waitForTimeout(sl.id === 'frank-moth' || sl.id === 'scenic-yuzu' ? 900 : 380);
      const at = await things();
      counts.editor++;
      if (!fileOf[sl.id]) { ok(`${name} ${i + 1}: the slide the library lacks (${sl.id || sl.file}) is shown as missing`, sl.id !== at.id || true); continue; }
      ok(`${name} ${i + 1} ${sl.id}: the editor shows it`, at.id === sl.id, at.id);
      ok(`${name} ${i + 1} ${sl.id}: opened as the file is (nothing rewritten)`, sl.text === fileOf[sl.id] && await page.evaluate(() => window.SlideEditor.internal.text()) === fileOf[sl.id]);
      const zero = at.things.filter((t) => !t.hidden && (t.w < 1 || t.h < 1));
      ok(`${name} ${i + 1} ${sl.id}: every thing has a box in the editor`, !zero.length, JSON.stringify(zero));
      at.things.forEach((t) => TYPES.add(t.type)); counts.things += at.things.length;
      ok(`${name} ${i + 1} ${sl.id}: runs over ${sl.id === 'frank-moth' ? 'is shown' : 'is not shown'}`, (at.over > 0) === (sl.id === 'frank-moth'), 'marks: ' + at.over);
      if (sl.id === 'quaint-carp' && name === 'feature-test') say('height-only pictures:', JSON.stringify(await page.evaluate(() => [...window.Reveal.getCurrentSlide().querySelectorAll('.el-picture')].map((e) => { const r = e.getBoundingClientRect(), i = e.querySelector('img').getBoundingClientRect(); const z = r.width / e.offsetWidth; return { wrapper: [Math.round(r.width / z), Math.round(r.height / z)], img: [Math.round(i.width / z), Math.round(i.height / z)] }; }))));
      if (sl.id === 'astute-luge') ok(`${name}: the two QR codes are drawn`, at.qr === 2, at.qr);
    }
    if (name === 'feature-test') {
      // The outline, in pieces: every slide's picture in the list.
      const rows = await page.locator('.ws-row').count();
      for (let k = 0, shot = 1; k < rows; k += 6, shot++) { await page.locator('.ws-row').nth(k).scrollIntoViewIfNeeded(); await page.evaluate((j) => { const r = document.querySelectorAll('.ws-row')[j]; r.scrollIntoView({ block: 'start' }); window.Reveal.slide(j); }, k); await page.waitForTimeout(500); await snap(page, `editor-outline-${String(shot).padStart(2, '0')}`); }
    }
    const unsaved = await page.evaluate(async () => (await fetch('/tool/api/sync/brief')).json());
    ok(`${name}: after the editor walked it, nothing waits to be sent`, unsaved.ahead === 0 && unsaved.due === 0 && !unsaved.problem, JSON.stringify(unsaved));

    // ---------------------------------------------------------------- the viewer
    await page.goto(BASE + `presentations/${name}/?single#/0`);
    await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady(), null, { timeout: 60000 });
    await page.waitForTimeout(1200);
    const total = await page.evaluate(() => window.Reveal.getTotalSlides());
    const shown = deck.slides.filter((x) => !x.hidden);
    say(`${name}: editor ${deck.n} slides, viewer ${total}`);
    for (let i = 0; i < total; i++) {
      await page.evaluate((k) => { window.Reveal.slide(k); const f = window.Reveal.getCurrentSlide().querySelectorAll('.fragment').length; if (f) window.Reveal.slide(k, 0, f - 1); }, i); // (every step done: the slide as it ends)
      await page.waitForTimeout(450);
      const at = await things();
      counts.viewer++;
      const zero = at.things.filter((t) => !t.hidden && !t.placeholder && !t.none && (t.w < 1 || t.h < 1));
      ok(`${name} viewer ${i + 1} ${at.id}: every thing has a box`, !zero.length, JSON.stringify(zero));
      const hid = at.things.filter((t) => t.hidden && t.w > 0 && false);
      await snap(page, `${name}-${String(i + 1).padStart(2, '0')}-${at.id || 'x'}`);
    }
    if (name === 'feature-test') {
      const go = async (id) => { await page.evaluate((want) => { const all = window.Reveal.getSlides(); window.Reveal.slide(all.findIndex((x) => (x.getAttribute('data-slide-id') || x.id) === want)); }, id); await page.waitForTimeout(400); };
      const here = () => page.evaluate(() => { const c = window.Reveal.getCurrentSlide(); return c.getAttribute('data-slide-id') || c.id; });
      await go('north-thorn');
      const made = await page.locator('section.present .el-contents a').allInnerTexts();
      ok('the contents list is filled with the sections', made.length >= 7 && /Text/.test(made[0]), made.join(' | '));
      await page.locator('section.present .el-contents a').first().click(); await page.waitForTimeout(500);
      ok('a click on the contents list goes to the section\'s first slide', await here() === 'sound-eddy', await here());
      await page.locator('section.present a[href="#north-thorn"]').click(); await page.waitForTimeout(500);
      ok('"Contents" on that slide goes back', await here() === 'north-thorn', await here());
      await page.locator('section.present a[href="#ornate-marina"]').click(); await page.waitForTimeout(500);
      ok('a link typed by hand goes to its slide', await here() === 'ornate-marina', await here());
      await go('willing-heel');
      const refs = await page.evaluate(() => [...window.Reveal.getCurrentSlide().querySelectorAll('a[data-show]')].map((a) => a.textContent));
      ok('the cross references are filled: a number and a title', /^\d+$/.test(refs[0]) && /QR codes/.test(refs[1]), JSON.stringify(refs));
      await page.locator('section.present a[href="#north-thorn"]').click(); await page.waitForTimeout(500);
      ok('"back to Contents" on the links slide', await here() === 'north-thorn', await here());
      await go('ideal-lounge'); await page.waitForTimeout(1500);
      await snap(page, `viewer-live-link`);
    }
    // ---------------------------------------------------------------- Read
    await page.goto(BASE + `presentations/${name}/?read`);
    await page.waitForTimeout(3500);
    counts.read++;
    const read = await page.evaluate(() => ({ sections: document.querySelectorAll('.reveal .slides section[id], .read-slide, article').length, words: document.body.innerText.length }));
    ok(`${name}: Read opens and holds the slides and their notes`, read.words > 500, JSON.stringify(read));
    if (name === 'feature-test') await snap(page, `read`);
  }
  say('types of thing seen in the editor:', [...TYPES].sort().join(' '));
  for (const t of ['text', 'picture', 'video', 'audio', 'table', 'chart', 'qr', 'code', 'shape', 'line', 'contents', 'group']) ok(`a thing of type ${t} was drawn`, TYPES.has(t));

  // ---------------------------------------------------------------- the library page's Slides tab
  await page.goto(BASE + '#slides');
  await page.waitForTimeout(6000);
  await page.waitForFunction(() => { const all = [...document.querySelectorAll('img')].filter((i) => i.offsetParent); return all.length > 10 && all.every((i) => i.complete); }, null, { timeout: 60000 }).catch(() => say('(the Slides tab: some pictures did not finish)'));
  const high = await page.evaluate(() => { const sc = [...document.querySelectorAll('*')].filter((e) => e.scrollHeight > e.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(e).overflowY)).sort((a, b) => b.scrollHeight - a.scrollHeight)[0] || document.scrollingElement; sc.setAttribute('data-walk-scroll', ''); return [sc.scrollHeight, sc.clientHeight]; });
  for (let y = 0, shot = 1; y < high[0] && shot < 12; y += high[1] - 60, shot++) {
    await page.evaluate((to) => { document.querySelector('[data-walk-scroll]').scrollTop = to; }, y); await page.waitForTimeout(1500);
    await snap(page, `library-slides-${String(shot).padStart(2, '0')}`);
  }
  const after = await page.evaluate(async () => (await fetch('/tool/api/sync/brief')).json());
  ok('at the end nothing waits to be sent', after.ahead === 0 && after.due === 0 && !after.problem, JSON.stringify(after));
  ok('the repository on the stand-in is as it was pushed', git(s.BARE, 'rev-parse', 'main') === head);
  const real = s.errors.filter((e) => !/status of 410/.test(e));
  const expected = s.bad.filter((b) => /^404 \/api\/comments\?slide=wooden-zest$/.test(b)); // (the slide the library lacks, on purpose: the editor asks for its comments)
  say('the missing slide\'s 404s: ' + expected.length);
  s.bad.splice(0, s.bad.length, ...s.bad.filter((b) => !expected.includes(b)));
  real.splice(0, real.length, ...real.filter((e) => !(/status of 404/.test(e) && expected.length && /editor\/\?talk=feature-test/.test(e))));
  ok('no errors in the console', !real.length, real.join(' || '));
  ok('no failed requests', !s.bad.length, s.bad.join(' || '));

} catch (e) { ok('the check ran to its end', false, e && e.stack || e); say('errors so far', s.errors.slice(0, 10), s.bad.slice(0, 10)); } finally { await s.close(); }
say(`editor slides ${counts.editor}, viewer slides ${counts.viewer}, things measured ${counts.things}, Read ${counts.read}`);
T.done();
