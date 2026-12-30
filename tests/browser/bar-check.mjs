// drive.mjs: the one control bar in Slides, the Presenter view and Read; the mode switch; Present's default; the jump history.
import { setup, sleep, shot as snap, tally, FIXTURES } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('bar', KNOWN);
const S = await setup(FIXTURES + '/talk', { deviceScaleFactor: 2 });
const { page, ctx, BASE } = S;
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
const shot = (name, p = page) => snap(p, name);
const T = 'presentations/talk/';
const drawn = (p = page) => p.waitForFunction(() => document.documentElement.classList.contains('deck-ready') && window.Reveal.isReady(), null, { timeout: 30000 });
const cockpitAt = (n, p = page) => p.waitForFunction((n) => (document.querySelector('.pv-bar .deck-place') || {}).textContent === `${n} / 14`, n, { timeout: 30000 });
const open = async (how, hash = '#/0') => { await page.goto('about:blank'); await page.goto(BASE + T + (how ? '?' + how : '') + hash); if (how === 'present') await page.waitForSelector('.pv-bar .deck-place'); else await drawn(); await sleep(500); };
const wake = async (f = page) => { const b = await f.locator('.reveal, .pv-now').first().boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.move(b.x + b.width / 2 + 9, b.y + b.height / 2 + 9); await sleep(350); };
const at = (f = page) => f.evaluate(() => window.Reveal.getIndices().h + 1);
const firsts = (f = page) => f.evaluate(() => [...document.querySelectorAll('.deck-controls > button, .deck-controls > .deck-modes button')].filter((b) => !b.hidden && !b.closest('.deck-go')).map((b) => b.dataset.action || 'mode:' + b.dataset.mode + ':' + b.textContent.trim()).slice(0, 10));
// The pill's right and bottom edges from the window's, and its size.
const corner = (f = page) => f.evaluate(() => { const b = document.querySelector('.deck-controls').getBoundingClientRect(); return [innerWidth - b.right, innerHeight - b.bottom, b.width, b.height].map((v) => Math.round(v * 10) / 10); });
const near = (a, b, by = 2) => a.every((v, i) => Math.abs(v - b[i]) <= by);
const common = (f = page) => f.evaluate(() => [...document.querySelectorAll('.deck-controls > button, .deck-controls > .deck-modes button')].filter((b) => !b.hidden && b.getClientRects().length && !b.closest('.deck-go')).map((b) => b.dataset.action || 'mode:' + b.dataset.mode));
const tip = (name, f = page) => f.evaluate((name) => { const b = document.querySelector(`.deck-controls [data-action="${name}"]`); return b.hidden ? null : b.dataset.tip; }, name);
const byNumber = async (n, f = page) => { await f.locator('.deck-controls [data-action="place"]').click(); await f.locator('.deck-go input').fill(String(n)); await f.locator('.deck-go input').press('Enter'); await sleep(300); };
const fits = (f = page) => f.evaluate(() => { const bar = document.querySelector('.deck-controls'), r = bar.getBoundingClientRect();
  const kids = [...bar.querySelectorAll(':scope > button, :scope > .deck-modes, :scope > .pv-clock')].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect());
  let over = 0; kids.forEach((a, i) => kids.slice(i + 1).forEach((b) => { if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) over++; }));
  return { left: Math.round(r.left), right: Math.round(r.right), kids: kids.length, out: kids.filter((k) => k.left < -0.5 || k.right > innerWidth + 0.5).length, over, scroll: document.documentElement.scrollWidth, w: innerWidth }; });
try {
  // ---- (1) the bar in the three modes
  const hist0 = await page.evaluate(() => history.length);
  await open('single', '#/4'); await wake();
  const one = await firsts(), cs = await corner();
  await shot('desktop-slides');
  await open('read', '#/4'); await wake();
  const three = await firsts(), cr = await corner();
  await page.mouse.move(5, 300); await sleep(3200);
  const stay = await page.evaluate(() => { const bar = document.querySelector('.deck-controls'), r = document.querySelector('.st-reader'); return { shown: getComputedStyle(bar).opacity === '1' && getComputedStyle(bar).visibility === 'visible', room: parseFloat(getComputedStyle(r).paddingBottom), need: innerHeight - bar.getBoundingClientRect().top }; });
  ok(`(1) Read: the bar stays shown with the pointer away, and the page ends with room for it (${stay.room} px for ${stay.need})`, stay.shown && stay.room >= stay.need, stay);
  await shot('desktop-read');
  await open('present', '#/4'); await cockpitAt(5); await sleep(1200);
  await page.evaluate(() => { const s = document.querySelector('.pv-say'); if (s) s.hidden = true; });
  const two = await firsts(), cp = await corner();
  await shot('desktop-presenter');
  const WANT = ['prev', 'place', 'next', 'overview', 'annotate', 'fullscreen', 'help', 'mode:single:Slides', 'mode:present:Presenter', 'mode:read:Read'];
  ok('(1) the same first buttons in the same order in Slides, Presenter view and Read', [one, two, three].every((l) => JSON.stringify(l) === JSON.stringify(WANT)), [one, two, three]);
  ok(`(1) the pill is at the window's bottom right corner in all three modes, the same size (right, bottom, width, height: Slides ${JSON.stringify(cs)}, Presenter ${JSON.stringify(cp)}, Read ${JSON.stringify(cr)})`, near(cs, cp) && near(cs, cr) && cs[0] > 4 && cs[0] < 30 && cs[1] > 4 && cs[1] < 30, [cs, cp, cr]);
  const pb = await page.evaluate(() => { const d = document.querySelector('.deck-dock').getBoundingClientRect(), pill = document.querySelector('.deck-dock > .deck-controls').getBoundingClientRect();
    const extras = [...document.querySelectorAll('.deck-dock > button, .deck-dock > .pv-clock')].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect());
    return { left: Math.round(d.left), right: Math.round(d.right), h: Math.round(d.height), under: Math.round(innerHeight - d.bottom), extras: extras.length, leftOf: extras.every((k) => k.right <= pill.left + 0.5), oneRow: extras.every((k) => k.bottom > pill.top && k.top < pill.bottom) }; });
  ok(`(1) Presenter view: a row along the bottom (${pb.h} px), its ${pb.extras} own buttons left of the pill, one row at 1300 px`, pb.left === 0 && pb.right === 1300 && pb.under === 0 && pb.h < 76 && pb.extras >= 8 && pb.leftOf && pb.oneRow, pb);
  const said = () => page.evaluate(() => [document.querySelector('.pv-window').innerText.replace(/\s+/g, ' ').trim(), document.querySelector('[data-tool="teleprompter"]').innerText.trim(), document.querySelector('.pv-window').dataset.tip, document.querySelector('[data-tool="teleprompter"]').dataset.tip.replace(/ \(.*/, '')].join('|'));
  ok('(1) at 1300 px the audience\'s window and the Teleprompter are icons with their names on hover, the window one toggle', await said() === '||Open audience window|Teleprompter', await said());
  await page.setViewportSize({ width: 1600, height: 800 }); await sleep(500);
  ok('(1) with room (1600 px) they say what they are', await said() === 'Audience window|Teleprompter|Open audience window|Teleprompter', await said());
  await page.setViewportSize({ width: 1300, height: 800 }); await sleep(500);
  ok('(1) it is one toggle, not pressed while the window is closed, and opens no menu', await page.evaluate(() => { const b = document.querySelector('.pv-window'); return b.getAttribute('aria-pressed') === 'false' && !b.getAttribute('aria-haspopup'); }));

  // ---- (2) the mode switch: Slides → Presenter → Read → Slides, at the same slide
  await open('single', '#/4'); await wake();
  await page.locator('.deck-modes [data-mode="present"]').click(); await page.waitForURL(/\?present/); await cockpitAt(5);
  ok('(2) Slides → Presenter view at slide 5', true);
  ok('(2) no Read / Present switch at the top', await page.locator('.vw-modes, .vw-mode').count() === 0);
  await page.locator('.deck-modes [data-mode="read"]').click();
  const inner = page.frameLocator('iframe.pv-study'); await inner.locator('.deck-controls').waitFor({ state: 'attached', timeout: 30000 }); await sleep(1200);
  const frame = page.frames().find((f) => /read&inside/.test(f.url()));
  ok('(2) Presenter view → Read (over it) at slide 5, no switch at the top there', await at(frame) === 5 && await frame.locator('.vw-modes').count() === 0, await at(frame));
  await wake(frame);
  await frame.locator('.deck-modes [data-mode="single"]').click(); await page.waitForURL(/\?single/); await drawn(); await sleep(300);
  ok('(2) Read → Slides at slide 5', await at() === 5 && /\?single#\/4$/.test(page.url()), page.url());
  await open('read', '#/6'); await wake();
  ok('(2) Read by itself: no switch at the top, its ? is the bar\'s', await page.locator('.vw-modes').count() === 0 && await page.locator('.vw-bar [title^="What is where"]').count() === 0);
  await page.locator('.deck-modes [data-mode="single"]').click(); await page.waitForURL(/\?single/); await drawn();
  ok('(2) Read (by itself) → Slides at slide 7', await at() === 7, await at());
  await open('read', '#/6'); await page.keyboard.press('s'); await page.waitForURL(/\?present/); await cockpitAt(7);
  ok('(2) S in Read still opens the Presenter view, at slide 7', true);
  await page.keyboard.press('s'); await page.waitForSelector('iframe.pv-study');
  ok('(2) S in the Presenter view still opens Read', await page.evaluate(() => document.documentElement.classList.contains('pv-studying')));

  // ---- (3) the editor's Present
  await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1500);
  ok('(3) Present says what it opens', /^Present on this screen \(F5( or Ctrl\+Enter)?\)$/.test(await page.locator('.ws-present').getAttribute('title')), await page.locator('.ws-present').getAttribute('title'));
  await page.locator('.ws-present-more').click(); await sleep(300);
  const menu = await page.evaluate(() => [...document.querySelectorAll('[role="menuitem"]')].map((b) => b.innerText.replace(/\s+/g, ' ').trim()).slice(9));
  ok('(3) the menu: on this screen first (F5), then the Presenter view', /^On this screen F5( or Ctrl\+Enter)?$/.test(menu[0]) && menu.some((m) => /^Presenter view$/.test(m)) && menu.some((m) => /^Presenter view, from this slide Shift\+F5$/.test(m)), menu);
  await shot('editor-present-menu');
  await page.keyboard.press('Escape'); await sleep(200);
  await page.locator('.ws-present').click();
  await page.waitForFunction(() => { const f = document.querySelector('.ws-single-box:not(.ws-waiting) iframe'); return f && /\?single/.test(f.src || f.contentWindow.location.href); }, null, { timeout: 15000 }).then(() => ok('(3) a click on Present opens the slides on this screen', true), (e) => ok('(3) a click on Present opens the slides on this screen', false, String(e)));
  ok('(3) no audience window, no Presenter view', ctx.pages().length === 1 && await page.locator('iframe.ws-presenter:not(.ws-single)').count() === 0, ctx.pages().length);

  // (3b) the Presenter view from the menu, inside the editor, and its switch to Slides
  await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1500);
  await page.locator('.ws-present-more').click(); await sleep(300);
  const [aud0] = await Promise.all([ctx.waitForEvent('page'), page.getByRole('menuitem', { name: /^Presenter view$/ }).click()]);
  const pv = page.frameLocator('iframe.ws-presenter:not(.ws-single)');
  await pv.locator('.pv-bar .deck-place').waitFor({ timeout: 30000 }); await sleep(2500);
  ok('(3) the menu\'s Presenter view: the cockpit here, the audience\'s window open', !aud0.isClosed() && await pv.locator('.pv-window').getAttribute('aria-pressed') === 'true', await pv.locator('.pv-window').getAttribute('aria-pressed'));
  await pv.locator('.deck-controls [data-action="next"]').click(); await sleep(600);
  await pv.locator('.deck-modes [data-mode="single"]').click();
  await page.waitForFunction(() => { const f = document.querySelector('.ws-single-box:not(.ws-waiting) iframe'); return f && /\?single#\/1$/.test(f.contentWindow.location.href) && !document.querySelector('iframe.ws-presenter:not(.ws-single)'); }, null, { timeout: 15000 }).then(() => ok('(2) Presenter view → Slides inside the editor: the slides on this screen at slide 2', true), (e) => ok('(2) Presenter view → Slides inside the editor', false, String(e)));
  await sleep(800);
  ok('(2) and the audience\'s window is closed', aud0.isClosed());

  // ---- (4, 5) the jump history, in Slides
  await open('single', '#/0'); await wake();
  const h1 = await page.evaluate(() => history.length);
  ok('(5) no Back or Forward button before a jump', await tip('back') === null && await tip('forward') === null);
  await byNumber(9);
  ok('(4) by number: slide 9', await at() === 9, await at());
  ok(`(5) Back is there and names its slide: "${await tip('back')}"`, await tip('back') === 'Back to 1: Opening (Ctrl+←)' && await tip('forward') === null, await tip('back'));
  await wake(); await page.locator('.deck-controls [data-action="back"]').hover(); await sleep(400); await shot('bar-after-jump');
  await page.keyboard.press('Control+ArrowLeft'); await sleep(200);
  ok('(4) Ctrl+← returns to slide 1; Forward names slide 9', await at() === 1 && await tip('forward') === 'Forward to 9: Poster (Ctrl+→)' && await tip('back') === null, [await at(), await tip('forward')]);
  await page.keyboard.press('Control+ArrowRight'); await sleep(200);
  ok('(4) Ctrl+→ goes forward to slide 9', await at() === 9 && await tip('forward') === null, await at());
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowLeft'); await wake(); await page.locator('.deck-controls [data-action="next"]').click(); await page.locator('.deck-controls [data-action="prev"]').click(); await sleep(200);
  ok('(4) next and previous (keys and the bar\'s arrows) add nothing', await at() === 10 && await tip('back') === 'Back to 1: Opening (Ctrl+←)', [await at(), await tip('back')]);
  await page.keyboard.press('o'); await sleep(500); await page.locator('.overview-cell[data-place="5"]').dblclick(); await sleep(400);
  ok('(4) by the overview: slide 6', await at() === 6 && await tip('back') === 'Back to 10: Baselines (Ctrl+←)', [await at(), await tip('back')]);
  await page.keyboard.press('Control+ArrowLeft'); await sleep(200);
  ok('(4) Ctrl+← returns to slide 10', await at() === 10, await at());
  await byNumber(3); await page.locator('#keen-pointer--link').click(); await sleep(400);
  ok('(4) a link on slide 3 goes to slide 11 (dropping the forward part)', await at() === 11 && await tip('back') === 'Back to 3: See the results (Ctrl+←)' && await tip('forward') === null, [await at(), await tip('back'), await tip('forward')]);
  await wake(); await page.locator('.deck-controls [data-action="back"]').click(); await sleep(200);
  ok('(4) the Back button returns to slide 3', await at() === 3, await at());
  await page.keyboard.press('Control+ArrowLeft'); await page.keyboard.press('Control+ArrowLeft'); await sleep(200);
  ok('(4) and back again to 10, then 1', await at() === 1 && await tip('back') === null, await at());
  ok('(4) the browser\'s history did not grow by jumping', await page.evaluate(() => history.length) === h1, [h1, await page.evaluate(() => history.length)]);
  // a section's title in the slide's own header, and Read's contents and search
  await open('read', '#/0'); await wake();
  ok('(5) Read: no Back before a jump', await tip('back') === null);
  await page.locator('.vw-ol-item[data-key="7"]').click(); await sleep(300);
  ok('(4) Read, the contents: slide 8, Back names slide 1', await at() === 8 && await tip('back') === 'Back to 1: Opening (Ctrl+←)', [await at(), await tip('back')]);
  await page.locator('.st-search').fill('Limits'); await sleep(300); await page.locator('.st-found li').first().click(); await sleep(400);
  ok('(4) Read, a search result: slide 13', await at() === 13 && await tip('back') === 'Back to 8: Checks (Ctrl+←)', [await at(), await tip('back')]);
  await page.keyboard.press('Escape'); await page.locator('.reveal').click({ position: { x: 30, y: 30 } }); await page.keyboard.press('Control+ArrowLeft'); await sleep(300);
  ok('(4) Read: Ctrl+← returns to slide 8', await at() === 8, await at());

  // ---- (6) copy link
  await open('single', '#/4'); await wake();
  await page.locator('.deck-controls [data-action="place"]').click(); await page.locator('.deck-go [data-action="link"]').click(); await sleep(300);
  const link = await page.evaluate(() => navigator.clipboard.readText());
  ok(`(6) Copy link gives the slide's id: ${link.replace(BASE, '/')}`, link === BASE + T + '?single#wide-data', link);
  for (const how of ['single', 'read', 'audience', '']) { await open(how, '#wide-data'); ok(`(6) #wide-data opens slide 5 in ${how || 'the plain address'}`, await at() === 5, await at()); }
  await open('present', '#wide-data'); await cockpitAt(5).then(() => ok('(6) #wide-data opens slide 5 in the Presenter view', true), () => ok('(6) #wide-data opens slide 5 in the Presenter view', false));
  await page.locator('.deck-controls [data-action="place"]').click(); await page.locator('.deck-go [data-action="link"]').click(); await sleep(300);
  ok('(6) the Presenter view\'s link', await page.evaluate(() => navigator.clipboard.readText()) === BASE + T + '?present#wide-data', await page.evaluate(() => navigator.clipboard.readText()));
  await open('read', '#/4'); await page.locator('.st-link').click(); await sleep(300);
  ok('(6) Read\'s link button gives the same kind', await page.evaluate(() => navigator.clipboard.readText()) === BASE + T + '?read#wide-data', await page.evaluate(() => navigator.clipboard.readText()));
  await open('single', '#/4'); await page.evaluate(() => { location.hash = '#/3'; }); await sleep(400);
  ok('(6) the number form #/3 still works', await at() === 4, await at());

  // ---- (7) the audience's window follows a jump and a jump back
  await open('present', '#/0'); await cockpitAt(1);
  const [aud] = await Promise.all([ctx.waitForEvent('page'), page.locator('.pv-window').click()]);
  await drawn(aud); await sleep(800);
  ok('(7) the audience\'s window says so', await page.evaluate(() => document.querySelector('.pv-window').getAttribute('aria-pressed')) === 'true', await page.evaluate(() => document.querySelector('.pv-window').dataset.tip));
  await byNumber(12); await cockpitAt(12); await sleep(500);
  ok('(7) a jump by number: the audience sees slide 12; Back names slide 1', await at(aud) === 12 && await tip('back') === 'Back to 1: Opening (Ctrl+←)', [await at(aud), await tip('back')]);
  await page.locator('.present-view').focus(); await page.keyboard.press('Control+ArrowLeft'); await cockpitAt(1); await sleep(500);
  ok('(7) Ctrl+← in the Presenter view: the audience sees slide 1 again', await at(aud) === 1, await at(aud));
  await page.locator('.deck-controls [data-action="forward"]').click(); await cockpitAt(12); await sleep(500);
  ok('(7) the Forward button: slide 12 again, there too', await at(aud) === 12, await at(aud));
  await page.locator('.deck-modes [data-mode="single"]').click(); await page.waitForURL(/\?single#\/11/); await drawn(); await sleep(1200);
  ok('(2) Presenter view → Slides at slide 12; the audience\'s window is closed', await at() === 12 && aud.isClosed(), [await at(), aud.isClosed()]);

  // ---- review pictures at the tablet's size, then (8) a phone
  const sized = async (name, w, h) => { await page.setViewportSize({ width: w, height: h }); const at3 = [], order = []; let under = {};
    for (const [how, file] of [['single', 'slides'], ['present', 'presenter'], ['read', 'read']]) { await open(how, '#/4'); if (how === 'present') { await cockpitAt(5); await sleep(900); await page.evaluate(() => { const s = document.querySelector('.pv-say'); if (s) s.hidden = true; }); } await wake(); await shot(`${name}-${file}`); at3.push(await corner()); order.push((await common()).join(' '));
      if (how === 'present') under = await page.evaluate(() => { const r = document.querySelector('.deck-dock > .deck-controls').getBoundingClientRect(), own = [...document.querySelectorAll('.deck-dock > button')].filter((k) => k.getClientRects().length).map((k) => k.getBoundingClientRect()); return { rows: own.length > 3, above: own.every((k) => k.bottom <= r.top + 0.5) }; });
      if (name === 'phone') { const f = await fits(); ok(`(8) phone, ${file}: the bar fits ${f.w} px (${f.left}..${f.right}, ${f.kids} parts), nothing overlaps, no sideways scroll`, f.left >= 0 && f.right <= f.w && !f.out && !f.over && f.scroll <= f.w, f); } }
    ok(`(8) ${name}: the pill at the same corner and the same size in Slides, Presenter and Read ${JSON.stringify(at3)}`, near(at3[0], at3[1]) && near(at3[0], at3[2]), at3);
    ok(`(8) ${name}: the same buttons in the same order in the three (${order[0]})`, order[0] === order[1] && order[0] === order[2] && order[0].startsWith('prev place next overview'), order);
    if (name === 'phone') ok(`(8) phone, Presenter view: the common pill is the bottom row, its own buttons above it`, under.rows && under.above, under); };
  await sized('tablet', 820, 1100);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: false }).catch(() => {});
  await sized('phone', 412, 915);
  ok('(8) the phone is a touch screen here', await page.evaluate(() => matchMedia('(any-pointer: coarse)').matches));
  await byNumber(9); await wake(); const fj = await fits();
  ok(`(8) phone, Read after a jump (Back in the bar): still fits (${fj.left}..${fj.right})`, await at() === 9 && await tip('back') !== null && fj.left >= 0 && fj.right <= fj.w && !fj.over && fj.scroll <= fj.w, fj);
  await shot('phone-read-after-jump');

  // ---- (9)
  const known = (x) => /api\/comments\?slide=new-/.test(x), bad = S.bad.filter((x) => !known(x));
  ok('(9) no console errors', !S.errors.filter((x) => !/status of 404/.test(x) || bad.length).length, S.errors);
  ok(`(9) no answers of 400 or more (but 410 pictures, and ${S.bad.length - bad.length} × 404 for a new slide's comments)`, !bad.length, bad);
} catch (error) { ok('the drive ran to its end', false, String(error.stack || error).slice(0, 900)); }
await S.close();
done();
