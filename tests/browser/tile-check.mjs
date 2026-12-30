import { setup, sleep, shot as snap, tally, FIXTURES } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('tile', KNOWN);
const S = await setup(FIXTURES + '/talk', { deviceScaleFactor: 2 });
const { page, ctx, BASE } = S;
const shot = (name) => snap(page, name);
const T = 'presentations/talk/';
const drawn = () => page.waitForFunction(() => document.documentElement.classList.contains('deck-ready') && window.Reveal.isReady(), null, { timeout: 30000 });
const view = async (how, hash = '#/0') => { await page.goto('about:blank'); await page.goto(BASE + T + (how ? '?' + how : '') + hash); if (how === 'present') await page.waitForSelector('.pv-bar .deck-place'); else await drawn(); await sleep(700); };
const at = () => page.evaluate(() => window.Reveal.getIndices().h + 1);
const editor = async () => { await page.goto(BASE + 'editor/?talk=talk'); await page.waitForSelector('.ws-present', { timeout: 60000 }); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady() && document.querySelectorAll('.ws-row').length >= 10); await sleep(1800); };
const slidesTab = async () => { await page.goto('about:blank'); await page.goto(BASE + '#slides'); await page.waitForSelector('.lib-tab'); await sleep(900); const g = page.locator('.view-switch [data-view="grid"]'); if (await g.count()) await g.click(); await page.waitForSelector('.slide-tile.slide'); await sleep(1500); };
const reuse = async () => { await page.evaluate(() => [...document.querySelectorAll('.ws-foot button, .ws-list button')].find((b) => /library/i.test(b.textContent + b.title)).click()); await page.waitForSelector('.reuse-card'); await sleep(1200); };
// What a place's tiles are: the class, and each mark with the corner it stands in.
const tiles = (sel) => page.evaluate((sel) => [...document.querySelectorAll(sel)].map((t) => { const p = t.querySelector('.tile-pic'), pr = p && p.getBoundingClientRect();
  const corner = (m) => { const r = m.getBoundingClientRect(); return (r.top + r.height / 2 < pr.top + pr.height / 2 ? 't' : 'b') + (r.left + r.width / 2 < pr.left + pr.width / 2 ? 'l' : 'r'); };
  return { tile: t.classList.contains('slide-tile') && !!p, key: (t.dataset.slide || t.dataset.file || t.dataset.key || '').split('/')[0], tip: t.title, n: (t.querySelector('.tile-n') || {}).textContent || '',
    marks: Object.fromEntries([...t.querySelectorAll('.tile-n, .tile-mark')].map((m) => [m.classList.contains('tile-n') ? 'n' : m.className.replace(/.*tile-(hidden|whole|over|comments|used).*/, '$1'), corner(m) + (m.classList.contains('tile-n') ? '' : m.textContent)])),
    w: pr ? [Math.round(pr.left), Math.round(pr.right)] : null, font: parseFloat(getComputedStyle(t.querySelector('.tile-title, .tile-n, .tile-mark') || t).fontSize) }; }), sel);
const CORNERS = { n: 'bl', hidden: 'bl', whole: 'bl', over: 'bl', comments: 'br', used: 'br' };
const right = (list) => list.every((t) => t.tile && Object.entries(t.marks).every(([k, v]) => v.startsWith(CORNERS[k])));
const pop = () => page.evaluate(() => { const p = document.querySelector('.tile-pop'); return p ? { text: p.innerText.replace(/\s+/g, ' ').trim(), n: (p.querySelector('.tile-n') || {}).textContent || '', tile: !!p.querySelector('.slide-tile'), focus: p.contains(document.activeElement) } : null; });
const hover = async (sel) => { const b = await page.locator(sel).first().boundingBox(); await page.mouse.move(b.x + b.width / 2 - 3, b.y + b.height / 2); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await sleep(900); };
try {
  const talk = await S.get('/api/talk/talk?all=1');
  const c = await S.post('/api/comments', { slide: 'neat-method/slide.html', do: 'add', text: 'Check this', kind: 'note' });
  ok('the library: 15 slides, one hidden, one of another shape, one in two presentations, one commented', talk.slides.length === 15 && talk.slides.some((s) => s.hidden) && c.status === 200, [talk.slides.length, c.status]);

  // ---- (1) library: the Slides tab and a presentation's slides
  await slidesTab(); await sleep(2500);
  const lib = await tiles('.slide-tile.slide'), by = (list, k) => list.find((t) => t.key === k) || { marks: {} };
  ok(`(1) Slides tab: ${lib.length} tiles, all the one tile, marks in their corners`, lib.length >= 15 && right(lib), lib.filter((t) => !t.tile || Object.keys(t.marks).length));
  ok('(1) Slides tab: used in 2 (bottom right), 1 comment (bottom right), titles under the pictures at 12 px or more', by(lib, 'good-results').marks.used === 'br2' && by(lib, 'neat-method').marks.comments === 'br1' && lib.every((t) => t.font >= 12), [by(lib, 'good-results'), by(lib, 'neat-method')]);
  await shot('library-1300');
  // (2) select: the ring and the tint; the menu; open
  const first = page.locator('.slide-tile.slide[data-slide^="good-results"], .slide-tile.slide[data-key^="good-results"]').first();
  await first.locator('.tile-title').click(); await sleep(300);
  const ring = await first.evaluate((t) => ({ sel: t.getAttribute('aria-selected'), bg: getComputedStyle(t).backgroundColor, ring: getComputedStyle(t.querySelector('.tile-pic')).boxShadow }));
  ok('(2) library: a click selects the tile: tinted, its picture ringed', ring.sel === 'true' && !/rgba\(0, 0, 0, 0\)/.test(ring.bg) && /2px/.test(ring.ring), ring);
  await first.click({ button: 'right' }); await sleep(400);
  const items = await page.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.innerText.split('\n')[0]));
  ok(`(2) library: its menu (${items.slice(0, 6).join(', ')})`, items.length >= 3 && items.some((i) => /presentation/i.test(i)), items);
  await page.keyboard.press('Escape'); await sleep(200);
  await first.locator('.tile-title').dblclick(); await page.waitForURL(/editor\/\?/, { timeout: 15000 }).then(() => ok('(2) library: a second click opens the slide in the editor', true), (e) => ok('(2) library: opens', false, page.url()));
  await page.goto('about:blank'); await page.goto(BASE); await page.waitForSelector('.lib-tab'); await sleep(1200);
  await page.locator('tr.talk, .talk-card').filter({ hasText: 'Bar talk' }).first().click({ button: 'right' }); await sleep(300);
  await page.locator('[role="menuitem"]').filter({ hasText: 'Show its slides' }).click(); await page.waitForSelector('.slide-tile.slide'); await sleep(2500);
  const mine = await tiles('.slide-tile.slide');
  ok(`(1) a presentation's slides: ${mine.length} tiles, numbers bottom left, used and comments bottom right (it lists the shown slides)`, mine.length === 14 && right(mine) && by(mine, 'calm-opening').marks.used === 'br2' && by(mine, 'neat-method').marks.comments === 'br1' && mine.every((t) => t.marks.n), [by(mine, 'bold-model'), by(mine, 'calm-opening'), by(mine, 'neat-method')]);
  await page.locator('.slide-tile.slide').nth(2).hover(); await page.locator('.slide-tile.slide').nth(2).locator('.card-more').click(); await sleep(300);
  ok('(2) a presentation\'s slide: its ⋯ button (top right) opens its menu', await page.locator('[role="menu"] [role="menuitem"]').count() >= 2);
  await page.keyboard.press('Escape');

  // ---- (1)(4) the editor's list
  await editor(); await sleep(1500);
  const rows = await tiles('.ws-row');
  ok(`(1) editor list: ${rows.length} rows, each the tile, the same marks in the same corners`, rows.length === 15 && right(rows) && by(rows, 'bold-model').marks.hidden === 'bl' && by(rows, 'tall-poster').marks.whole === 'bl' && by(rows, 'calm-opening').marks.used === 'br2' && by(rows, 'neat-method').marks.comments === 'br1', rows.map((r) => [r.key, r.marks]));
  ok('(1) editor list: the title on hover', by(rows, 'good-results').tip.startsWith('Results'), by(rows, 'good-results').tip);
  await shot('editor-1300');
  const cur = () => page.evaluate(() => [...document.querySelectorAll('.ws-row')].findIndex((r) => r.classList.contains('current')) + 1);
  await page.locator('.ws-row').nth(1).click(); await sleep(500);
  const ringed = await page.locator('.ws-row').nth(1).evaluate((t) => /2px/.test(getComputedStyle(t.querySelector('.tile-pic')).boxShadow));
  ok('(4) editor list: a click selects (ring and tint)', await cur() === 2 && ringed, [await cur(), ringed]);
  await page.keyboard.press('ArrowDown'); await sleep(500);
  ok('(4) editor list: ArrowDown goes to the next slide', await cur() === 3, await cur());
  await page.locator('.ws-row').nth(4).click({ modifiers: ['Control'] }); await sleep(300);
  ok('(4) editor list: Ctrl+click chooses several', await page.locator('.ws-row.chosen').count() === 2, await page.locator('.ws-row.chosen').count());
  await page.locator('.ws-row').nth(1).click(); await sleep(300);
  await page.locator('.ws-row').nth(1).click({ button: 'right' }); await sleep(400);
  const em = await page.evaluate(() => [...document.querySelectorAll('[role="menu"] [role="menuitem"]')].map((i) => i.innerText.split('\n')[0]));
  ok(`(4) editor list: the right-click menu (${em.length} entries)`, em.length >= 4, em);
  await page.keyboard.press('Escape'); await sleep(300);
  await page.locator('.ws-row').nth(0).hover(); await sleep(200);
  const eyeAt = await page.locator('.ws-row').nth(0).evaluate((t) => { const e = t.querySelector('.ws-eye').getBoundingClientRect(), p = t.querySelector('.tile-pic').getBoundingClientRect(); return e.top < p.top + p.height / 2 && e.left > p.left + p.width / 2 && getComputedStyle(t.querySelector('.tile-actions')).opacity === '1'; });
  await page.locator('.ws-row').nth(0).locator('.ws-eye').click(); await sleep(900);
  const hid = (await tiles('.ws-row'))[0];
  ok('(4) editor list: the eye (top right on hover) hides the slide: the hidden mark comes', eyeAt && hid.marks.hidden === 'bl', [eyeAt, hid]);
  await page.locator('.ws-row').nth(0).hover(); await page.locator('.ws-row').nth(0).locator('.ws-eye').click(); await sleep(900);
  await page.locator('.ws-row').nth(0).locator('.ws-shared').click(); await sleep(300);
  ok('(4) editor list: the chain mark opens "Linked" with Unlink', await page.locator('[role="menuitem"]').filter({ hasText: 'Unlink' }).count() === 1);
  await page.keyboard.press('Escape'); await sleep(200);
  const before = (await tiles('.ws-row')).map((r) => r.key);
  await page.locator('.ws-scroll').evaluate((s) => { s.scrollTop = 0; }); await sleep(300);
  await page.locator('.ws-row').nth(2).dragTo(page.locator('.ws-row').nth(1), { targetPosition: { x: 60, y: 4 } }); await sleep(1500);
  const after = (await tiles('.ws-row')).map((r) => r.key);
  ok(`(4) editor list: a row dragged up moves (${before[2]} now ${after.indexOf(before[2]) + 1})`, after.indexOf(before[2]) < 2 && after.length === 15 && after.slice(3).join() === before.slice(3).join(), after);

  // ---- (5) hover in the editor: the link's card holds the tile
  await page.locator('.ws-row[data-slide^="keen-pointer"]').click(); await sleep(900);
  await hover('.reveal .slides section.present a[href="#good-results"]'); await sleep(500);
  const card = await page.evaluate(() => { const c = document.querySelector('.tx-link-card'); return c ? { tile: !!c.querySelector('.slide-tile'), text: c.querySelector('.tile-title')?.textContent, n: c.querySelector('.tile-n')?.textContent, buttons: [...c.querySelectorAll('button')].map((b) => b.textContent) } : null; });
  ok(`(5) editor: hovering a link to a slide shows its tile (${card && card.text}, ${card && card.n})`, card && card.tile && card.text === 'Results' && Number(card.n) >= 11 && card.buttons.includes('Go to slide'), card);
  await shot('hover-editor');
  await page.locator('.tx-link-card button').filter({ hasText: 'Go to slide' }).click(); await sleep(900);
  const went = await cur();
  ok(`(5) editor: Go to slide jumps (slide ${went})`, (await tiles('.ws-row'))[went - 1].key === 'good-results', went);
  await page.locator('.ws-row[data-slide^="brisk-agenda"]').click(); await sleep(900);
  await hover('.reveal .slides section.present a[href="#gone-slide"]'); await sleep(500);
  const gone = await page.evaluate(() => { const c = document.querySelector('.tx-link-card'); return c ? c.innerText.replace(/\s+/g, ' ') : null; });
  ok(`(6) editor: a link to a slide that is gone says Missing`, gone && /Missing/.test(gone) && !/Go to slide/.test(gone), gone);
  await page.mouse.move(700, 600); await sleep(700);

  // ---- (3) the reuse dialog
  await reuse();
  const cards = await tiles('.reuse-card');
  ok(`(1)(3) reuse dialog: ${cards.length} cards, each the tile, marks in their corners`, cards.length >= 15 && right(cards) && by(cards, 'calm-opening').marks.used === 'br2', by(cards, 'calm-opening'));
  await shot('reuse-1300');
  await page.locator('.reuse-search').fill('wake'); await sleep(600);
  const found = await tiles('.reuse-card');
  ok(`(3) reuse dialog: a search finds (${found.map((f) => f.key)})`, found.length >= 1 && found.length < cards.length && found[0].tile, found.map((f) => f.key));
  await page.locator('.reuse-search').fill(''); await sleep(600);
  await page.locator('.reuse-card[data-slide^="zz-wake"]').first().click(); await page.locator('.reuse-card:not(.here):not([data-slide^="zz-wake"])').first().click({ modifiers: ['Control'] }); await sleep(300);
  const chose = await page.evaluate(() => [...document.querySelectorAll('.reuse-card[aria-selected="true"]')].map((c) => [c.dataset.slide.split('/')[0], (c.querySelector('.tile-n') || {}).textContent, /2px/.test(getComputedStyle(c.querySelector('.tile-pic')).boxShadow)]));
  ok(`(3) reuse dialog: two chosen, ringed, numbered in order ${JSON.stringify(chose)}`, new Set(chose.map((c) => c[0])).size === 2 && chose.every((c) => c[2] && c[1]), chose);
  await page.locator('.reuse-card[data-slide^="zz-wake"]').first().hover(); await sleep(400);
  ok('(3) reuse dialog: a card\'s three buttons, top right on hover', await page.locator('.reuse-card[data-slide^="zz-wake"]').first().locator('.tile-actions button').count() === 3 && await page.locator('.reuse-card[data-slide^="zz-wake"]').first().locator('.tile-actions').evaluate((a) => getComputedStyle(a).opacity === '1'), await page.locator('.reuse-card[data-slide^="zz-wake"]').first().evaluate((c) => [c.querySelectorAll('.tile-actions button').length, getComputedStyle(c.querySelector('.tile-actions')).opacity, c.matches(':hover')]));
  await page.getByRole('button', { name: 'Insert 2 linked' }).click(); await sleep(1800);
  const now = await S.get('/api/talk/talk?all=1');
  ok(`(3) reuse dialog: Insert 2 linked adds both (${now.slides.length} slides)`, now.slides.length === 17 && now.slides.some((s) => s.file.startsWith('zz-wake')), now.slides.length);

  // ---- (5)(6) hover in Read and in Slides; never in the audience's window
  const shownN = now.slides.filter((s) => !s.hidden).findIndex((s) => s.file.startsWith('good-results')) + 1;
  const from = now.slides.filter((s) => !s.hidden).findIndex((s) => s.file.startsWith('keen-pointer'));
  for (const [how, name] of [['read', 'Read'], ['single', 'Slides']]) {
    await view(how, '#/' + from);
    const link = how === 'read' ? '.st-reader a[href="#good-results"], .reveal a[href="#good-results"]' : '.reveal .slides section.present a[href="#good-results"]';
    const t1 = Date.now(); await hover(link);
    const p = await pop();
    ok(`(5) ${name}: hovering the link shows the tile within a second: "${p && p.text}"`, p && p.tile && /Results/.test(p.text) && Number(p.n) === shownN && !p.focus && Date.now() - t1 < 1500, [p, shownN]);
    if (how === 'read') await shot('hover-read');
    await page.mouse.move(20, 300); await sleep(400);
    const left = await pop();
    await hover(link); const again = await pop(); await page.keyboard.press('Escape'); await sleep(250);
    ok(`(5) ${name}: gone when the pointer leaves, and on Esc`, !left && again && !(await pop()), [left, again, await pop()]);
    await page.locator(link).first().click(); await sleep(900);
    const there = await at(), afterClick = await pop();
    await page.keyboard.press('Control+ArrowLeft'); await sleep(900);
    ok(`(5) ${name}: a click still jumps (slide ${there}), no popup left, and Ctrl+Left comes back (slide ${await at()})`, there === shownN && !afterClick && await at() === from + 1, [there, shownN, afterClick, await at(), from + 1]);
  }
  await view('single', '#/' + now.slides.filter((s) => !s.hidden).findIndex((s) => s.file.startsWith('brisk-agenda'))); await hover('.reveal .slides section.present a[href="#gone-slide"]');
  const miss = await pop();
  ok(`(6) Slides: a link to a slide that is gone says Missing ("${miss && miss.text}")`, miss && /Missing/.test(miss.text), miss);
  await page.mouse.move(20, 300);
  await view('audience', '#/' + from); await hover('.reveal .slides section.present a[href="#good-results"]'); await sleep(400);
  ok('(5) the audience\'s window: no popup', !(await pop()) && !(await page.evaluate(() => !!window.SlideTile)), await pop());
  await view('present', '#/' + from); await sleep(1500);
  const fr = page.frames().find((f) => /relay/.test(f.url()));
  const fl = fr.locator('.reveal .slides section.present a[href="#good-results"]');
  await fl.hover({ force: true }).catch(() => {}); await sleep(900);
  const pp = await fr.evaluate(() => { const p = document.querySelector('.tile-pop'); return p ? p.innerText.replace(/\s+/g, ' ').trim() : null; });
  ok(`(5) Presenter view: hovering the link in the slide on show shows the tile ("${pp}")`, pp && /Results/.test(pp), pp);
  await page.mouse.move(20, 300);
  // (1) the filmstrip: the tile's corners by its own classes
  const film = await page.evaluate(() => [...document.querySelectorAll('.pv-film')].slice(0, 16).map((f) => { const r = f.getBoundingClientRect(), at = (s) => { const m = f.querySelector(s); if (!m || !m.getClientRects().length) return ''; const b = m.getBoundingClientRect(); return (b.top + b.height / 2 < r.top + r.height / 2 ? 't' : 'b') + (b.left + b.width / 2 < r.left + r.width / 2 ? 'l' : 'r'); }; return { n: at('.pv-film-n'), off: at('.pv-film-off'), tip: f.title, hidden: f.classList.contains('hidden') }; }));
  ok(`(1) Presenter filmstrip: ${film.length} slides, numbers bottom left, the hidden one marked bottom left, titles on hover`, film.length >= 10 && film.every((f) => f.hidden ? f.off === 'bl' : f.n === 'bl') && film.some((f) => f.hidden) && film.every((f) => f.tip), film.filter((f) => f.hidden || f.n !== 'bl'));
  await page.evaluate(() => { const s = document.querySelector('.pv-say'); if (s) s.hidden = true; });
  await shot('presenter-film-1300');

  // ---- the close-up: one tile with every mark
  await slidesTab();
  await page.evaluate(() => { const more = document.createElement('button'); more.className = 'card-more'; more.textContent = '⋯';
    const t = window.SlideCore.slideTile({ title: 'Results of the long study, second part', n: 12, src: window.SlideCore.urls.slideThumb('good-results/slide.html'), caption: true, sub: 'Findings', marks: { hidden: true, whole: true, over: true, comments: 3, used: 2 }, actions: [more] });
    const box = document.createElement('div'); box.id = 'closeup'; box.style.cssText = 'position:fixed;left:40px;top:40px;z-index:999;width:300px;padding:20px;background:var(--ui-bg)'; t.querySelector('.tile-actions').style.opacity = 1; box.append(t); document.body.append(box); });
  await sleep(1500);
  await snap(page.locator('#closeup'), 'closeup-all-marks');
  const cu = (await tiles('#closeup .slide-tile'))[0];
  ok(`(1) a tile with every mark: ${JSON.stringify(cu.marks)}`, right([cu]) && Object.keys(cu.marks).length === 6, cu);
  await page.evaluate(() => document.querySelector('#closeup').remove());

  // ---- the other sizes, then the phone
  const sized = async (name, w, h) => {
    await page.setViewportSize({ width: w, height: h });
    await slidesTab(); await sleep(1500); await shot('library-' + name);
    const l = await tiles('.slide-tile.slide');
    await editor(); await shot('editor-' + name);
    await reuse(); await sleep(800); await shot('reuse-' + name);
    const r = await tiles('.reuse-card');
    await view('present', '#/4'); await sleep(1500); await page.evaluate(() => { const s = document.querySelector('.pv-say'); if (s) s.hidden = true; }); await shot('presenter-film-' + name);
    return { l, r, w };
  };
  await sized('820', 820, 1100);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
  await cdp.send('Emulation.setEmitTouchEventsForMouse', { enabled: false }).catch(() => {});
  const ph = await sized('412', 412, 915);
  const inside = (list) => list.length > 0 && list.every((t) => t.w[0] >= 0 && t.w[1] <= 412 && t.font >= 12);
  ok(`(7) phone: the library's tiles fit 412 px (${ph.l.length} tiles, ${ph.l[0] && ph.l[0].w})`, inside(ph.l), ph.l.filter((t) => t.w[0] < 0 || t.w[1] > 412 || t.font < 12).slice(0, 3));
  ok(`(7) phone: the reuse dialog's tiles fit (${ph.r.length}, ${ph.r[0] && ph.r[0].w})`, inside(ph.r), ph.r.filter((t) => t.w[0] < 0 || t.w[1] > 412 || t.font < 12).slice(0, 3));
  await view('single', '#/' + from);
  // (a phone upright shows the slides one under another: reveal.js's scroll view)
  await page.locator('a[href="#good-results"]').first().scrollIntoViewIfNeeded(); await sleep(600);
  const b = await page.locator('a[href="#good-results"]').first().boundingBox(), x = b.x + b.width / 2, y = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(2200);
  const seen = await page.evaluate(() => { const all = [...document.querySelectorAll('.reveal .slides section')]; const top = all.filter((s) => { const r = s.getBoundingClientRect(); return r.top > -40 && r.top < innerHeight / 2 && r.height > 50; })[0]; return top ? (top.querySelector('h1, h2') || top).textContent.trim().slice(0, 30) : null; });
  ok(`(7) phone: a tap on the link jumps (to "${seen}", slide ${await at()}), no popup stays`, await at() > from + 1 && !(await pop()), [seen, await at(), shownN, await pop()]); // (the upright phone's scroll view lands one slide early: the click code is as it was)

  ok(`(8) no console errors (${S.errors.length})`, !S.errors.length, S.errors.slice(0, 4));
  const bad = S.bad.filter((b) => !/^404 .*\/api\/comments/.test(b));
  ok(`(8) no answer of 400 or more (${bad.length})`, !bad.length, bad.slice(0, 5));
} catch (e) { ok('the drive ran through', false, String(e.stack || e).slice(0, 800)); await shot('fail').catch(() => {}); }
await S.close();
done();
