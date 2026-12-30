// areas-check: the layout's areas where they really are, drops into them by mouse and by touch, the order numbers,
// the outlines; the tool's own tutorial, desktop, tablet and phone.
import { serve, launch, startHere, shot as snap, tally, VIEW, devices } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const T = tally('areas', KNOWN);
const check = (name, good, detail) => T.ok(name, good, detail === undefined ? '' : detail);
const { BASE, stop } = await serve();
const errors = [], bad = [];

async function session(browser, opts) {
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light', ...opts });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 410/.test(m.text())) errors.push(m.text().slice(0, 300)); });
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message + ' ' + (e.stack || '').split('\n').slice(0, 3).join(' | ')));
  page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 410 && /thumbnails|pictures/.test(r.url()))) bad.push(r.status() + ' ' + r.url()); });
  const wait = (ms) => page.waitForTimeout(ms);
  await startHere(page, BASE);
  await wait(1500);
  await page.evaluate(async () => (await fetch('api/tutorial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).text());
  const ready = () => page.waitForFunction(() => window.SlideEditor && window.SlideOverlay && window.SlidePanel && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 90000 });
  await page.goto(BASE + 'editor/?talk=tutorial#/4');
  await ready(); await wait(1500);
  await page.evaluate(() => { try { localStorage.setItem('slide-deck-hint-drag-4', '1'); } catch (e) {} });
  const S = { ctx, page, wait, ready };
  S.goSlide = async (i) => { await page.evaluate((n) => SlideDeck.go(n), i); await wait(600); };
  S.saved = async () => { await page.waitForFunction(() => !SlideEditor.state().dirty, null, { timeout: 15000 }).catch(() => {}); await wait(400); };
  S.source = async () => { await S.saved(); return page.evaluate(async () => (await fetch('/slides/' + SlideEditor.state().file, { cache: 'no-store' })).text()); };
  // The slide as the editor has it: its things (area, by hand, rect in slide px), the areas (areasNow), what is drawn.
  S.geo = () => page.evaluate(() => {
    const h = SlideEditor.host, s = h.slideShown(), sr = s.getBoundingClientRect(), k = sr.width / h.W;
    const rel = (el) => { const r = el.getBoundingClientRect(); return { x: (r.left - sr.left) / k, y: (r.top - sr.top) / k, w: r.width / k, h: r.height / k }; };
    const body = s.querySelector(':scope > .slide-body'), cs = getComputedStyle(body);
    return { k, layout: h.layoutNow(), areas: h.areasNow(true),
      things: h.things().map((el, n) => ({ n: n + 1, area: h.liveOf(el).dataset.flowed || el.getAttribute('data-in-area'), hand: !!h.lifted(el), r: rel(h.liveOf(el)), text: el.textContent.trim().slice(0, 14) })),
      lp: [...document.querySelectorAll('.lp-layer:not([hidden]) .lp-box')].map((b) => ({ name: b.dataset.area, tag: b.querySelector('.lp-tag').textContent, ...rel(b) })),
      ov: [...document.querySelectorAll('.ov-layer:not([hidden]) .ov-slot')].map((b) => ({ tag: (b.querySelector('span') || {}).textContent || '', ...rel(b) })),
      ord: [...document.querySelectorAll('.ov-layer:not([hidden]) .ov-thing')].map((b) => ({ n: Number(b.dataset.order), chip: b.querySelector('.ov-ord b').textContent, pin: !!b.querySelector('.ov-pin'), hand: b.classList.contains('ov-hand'), ...rel(b) })),
      pad: ['Top', 'Right', 'Bottom', 'Left'].map((x) => Math.round(parseFloat(cs['padding' + x]))), corner: (document.querySelector('.ov-layer:not([hidden]) .ov-legend') || {}).textContent || '',
      size: (document.querySelector('.ov-layer:not([hidden]) .ov-size > span') || {}).textContent || '', target: (document.querySelector('.ov-layer:not([hidden]) .ov-target') || { dataset: {} }).dataset.area || null };
  });
  S.toPage = (x, y) => page.evaluate(([x, y]) => { const sr = SlideEditor.host.slideShown().getBoundingClientRect(), k = sr.width / SlideEditor.host.W; return { x: sr.left + x * k, y: sr.top + y * k }; }, [x, y]);
  S.grab = (n, fx = 0.3, fy = 0.5) => page.evaluate(([n, fx, fy]) => { const h = SlideEditor.host; const r = h.liveOf(h.things()[n]).getBoundingClientRect(); return { x: r.left + r.width * fx, y: r.top + r.height * fy }; }, [n, fx, fy]);
  S.find = (text) => page.evaluate((t) => SlideEditor.host.things().findIndex((el) => el.textContent.includes(t)), text);
  S.select = async (n) => { await page.evaluate((n) => { const h = SlideEditor.host; h.select(h.things()[n]); }, n); await wait(250); };
  S.insert = async (text) => { await page.evaluate((t) => { const h = SlideEditor.host; const p = document.createElement('p'); p.textContent = t; h.insert(p); }, text); await wait(900); };
  S.layout = async (name) => { if ((await page.evaluate(() => SlideEditor.host.layoutNow())) !== name) { await page.evaluate((n) => SlideEditor.host.setLayout(n), name); await wait(1100); } };
  S.theme = async (name) => { if ((await page.evaluate(() => SlidePanel.ws().themeNow())) === name) return; await page.evaluate((n) => { SlidePanel.ws().setTheme({ name: n }); }, name); await wait(3500); await ready(); await wait(800); await S.goSlide(4); };
  S.panel = async (name) => { if ((await page.evaluate(() => SlidePanel.now())) !== name) { await page.evaluate((n) => SlidePanel.open(n), name); await wait(1300); } };
  S.undo = async () => { await page.evaluate(() => SlideEditor.host.select(null)); await page.keyboard.press('Control+z'); await wait(900); };
  return S;
}
const inside = (r, a, e = 1) => r.x >= a.x - e && r.y >= a.y - e && r.x + r.w <= a.x + a.w + e && r.y + r.h <= a.y + a.h + e;
const near = (p, q, e = 1) => ['x', 'y', 'w', 'h'].every((n) => Math.abs(p[n] - q[n]) <= e);
const R = (r) => r && [r.x, r.y, r.w, r.h].map(Math.round).join(' ');
// A: every thing the layout places lies in its area's rectangle; what is drawn is that rectangle.
function contained(label, g, table) {
  const auto = g.things.filter((t) => !t.hand);
  const out = auto.filter((t) => { const a = g.areas.find((o) => o.name === t.area); return !a || !inside(t.r, a); });
  check(`${label}: each thing the layout places lies inside its area (1 px)`, out.length === 0 && (g.layout === 'blank' ? g.areas.length === 0 : auto.length > 0 && g.areas.length > 0), { out: out.map((t) => t.area + ': ' + R(t.r)), areas: g.areas.map((a) => a.name + ': ' + R(a)) });
  const drawn = g.lp.length ? g.lp : g.ov;
  const off = g.areas.filter((a, i) => !drawn[i] || !near(drawn[i], a, 1.5 / g.k));
  check(`${label}: the areas drawn are those rectangles`, off.length === 0 && drawn.length === g.areas.length, { drawn: drawn.map(R), areas: g.areas.map(R) });
  if (table) table.push(`${label}: ${g.areas.map((a) => `A${a.name} [${R(a)}]${a.empty ? ' empty' : ''}${a.strip ? ' strip' : ''}`).join('  ') || 'no areas'} | things ${auto.map((t) => `${t.area}:[${R(t.r)}]`).join(' ')}`);
}
const CUSTOM = (id) => `<section id="${id}" data-layout="plain">
  <div data-area="1" data-box="0 0 1 0.2"><div class="el el-text"><h2>A layout of its own</h2></div></div>
  <div data-area="2" data-box="0 0.2 0.5 0.8"><div class="el el-text"><ul><li>One thing in a box</li><li>Second point</li></ul></div></div>
  <div data-area="3" data-box="0.5 0.2 0.5 0.45"><div class="el el-text"><p>First of two</p></div><div class="el el-text"><p>Second of two</p></div></div>
  <div data-area="4" data-box="0.5 0.65 0.5 0.35"></div>
</section>
`;

(async () => {
  const browser = await launch();
  const table = [];
  // ------------------------------------------------------------------ desktop
  let S = await session(browser, {});
  let { page, wait } = S;
  console.log('== A: the areas where they really are (desktop context)');
  await S.panel('layout');
  let g = await S.geo();
  check('slide 5 (plain, LiU): the list starts where area 2 starts, not above it', (() => { const list = g.things[1], a2 = g.areas.find((a) => a.name === '2'); return list && a2 && Math.abs(list.r.y - a2.y) <= 1 && inside(list.r, a2); })(), { list: R(g.things[1].r), area2: R(g.areas[1]) });
  check('the corner says the margins as measured', g.corner.includes(`margins ${g.pad.join(' ')}`) && g.pad.join(' ') !== '36 64 36 64', g.corner);
  check('the panel names the areas "Area 1", "Area 2"', g.lp.map((b) => b.tag).join() === 'Area 1,Area 2', g.lp.map((b) => b.tag));
  const src0 = await S.source();
  const id = (src0.match(/<section id="([^"]+)"/) || [])[1];
  // two columns first, with a third thing: one thing in each of its three areas
  await S.layout('two-col'); await S.insert('Note right');
  await page.evaluate(() => SlideEditor.host.select(null));
  for (const theme of ['liu', 'generic', 'generic-dark']) {
    await S.theme(theme); await S.panel('layout');
    // (one thing in each of Two columns' three areas, also after the round of layouts before)
    await S.layout('two-col'); await S.select(await S.find('Note right')); await page.evaluate(() => SlideAreas.putIn('3')); await wait(900); await page.evaluate(() => SlideEditor.host.select(null));
    for (const layout of ['two-col', 'plain', 'title', 'section', 'statement', 'blank', 'custom']) {
      let before = null;
      if (layout === 'custom') { before = await page.evaluate(() => SlideEditor.internal.text()); await page.evaluate((t) => SlideEditor.internal.setText(t, true), CUSTOM(id)); await wait(1000); }
      else if (layout === 'blank') { before = await page.evaluate(() => SlideEditor.internal.text()); await S.layout(layout); }
      else await S.layout(layout);
      for (const frame of theme === 'generic-dark' ? ['as the layout has them'] : ['as the layout has them', 'header and footer off']) {
        if (frame !== 'as the layout has them') { for (const part of ['header', 'footer']) { const box = page.locator(`.lp-ticks input[data-frame=${part}]`); if (await box.isChecked()) { await box.click(); await wait(500); } } await wait(400); }
        for (const [w, h] of [[1300, 800], [820, 1100]]) {
          await page.setViewportSize({ width: w, height: h }); await wait(700);
          await S.panel('layout'); await wait(200);
          contained(`${theme} / ${layout} / ${frame} / ${w}×${h}`, await S.geo(), w === 1300 ? table : null);
          if (w === 1300 && frame === 'as the layout has them') {
            await page.evaluate(() => SlideZoom.zoomTo(1.5)); await wait(700);
            const z = await S.geo();
            contained(`${theme} / ${layout} / zoom ${Math.round(z.k * 100)} %`, z);
            await page.evaluate(() => SlideZoom.fit()); await wait(500);
          }
        }
        await page.setViewportSize({ width: 1300, height: 800 }); await wait(500);
        if (frame !== 'as the layout has them') { for (const part of ['header', 'footer']) { await page.keyboard.press('Control+z'); await wait(500); } }
      }
      if (before) { await page.evaluate((t) => SlideEditor.internal.setText(t, true), before); await wait(900); }
    }
    if (theme === 'liu') {
      // the custom layout's areas, by kind
      await page.evaluate((t) => SlideEditor.internal.setText(t, true), CUSTOM(id)); await wait(1000);
      g = await S.geo();
      check('a layout with boxes of its own: four areas, the empty one worked out, its box where deck.js would draw it', g.areas.length === 4 && g.areas[3].empty && g.areas.every((a) => a.boxed) && near(g.areas[3], { x: g.areas[2].x, y: g.areas[2].y + g.areas[2].h + 48, w: g.areas[2].w, h: g.areas[3].h }, 1.5), g.areas.map(R));
      await page.keyboard.press('Control+z'); await wait(900);
      // an empty area between others: a strip
      await S.layout('plain');
      const txt = await page.evaluate(() => SlideEditor.internal.text());
      await page.evaluate((t) => SlideEditor.internal.setText(t.replace(/<div class="el el-text"><h2>[^]*?<\/h2><\/div>/, ''), true), txt); await wait(900);
      g = await S.geo();
      check('an empty area with no height of its own is a strip that can be seen and hit', g.areas[0].empty && g.areas[0].strip && g.areas[0].h >= 40 && g.lp[0] && near(g.lp[0], g.areas[0], 2), g.areas.map((a) => R(a) + (a.strip ? ' strip' : '')));
      await page.evaluate((t) => SlideEditor.internal.setText(t, true), txt); await wait(900);
      await S.layout('two-col');
    }
  }
  await S.theme('liu'); await S.layout('two-col'); await S.panel('layout');

  console.log('== B: dropping into an area with the mouse');
  const drag = async (n, to, { tab = false, shot = null } = {}) => {
    const a = await S.grab(n), b = await S.toPage(to[0], to[1]);
    await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 8, a.y + 8, { steps: 3 });
    if (tab) await page.keyboard.press('Tab');
    await page.mouse.move(b.x, b.y, { steps: 12 }); await wait(350);
    const mid = await S.geo();
    if (shot) await snap(page, `${shot}`.replace(/\.png$/, ''));
    await page.mouse.up(); await wait(900);
    return mid.target;
  };
  const areaOfText = async (text) => { const g2 = await S.geo(); const t = g2.things.find((x) => x.text.startsWith(text.slice(0, 10))); return t ? (t.hand ? 'hand' : t.area) : null; };
  const inFile = async (text, area) => { const src = await S.source(); const at = src.indexOf(text), m = at < 0 ? [] : [...src.slice(0, at).matchAll(/<div data-area="(\d+)"/g)]; return (m.length ? m[m.length - 1][1] : null) === area; };
  const NOTE = 'Note right';
  for (const [to, want, label] of [[[300, 560], '2', 'the left column'], [[620, 100], '1', 'the area over the columns'], [[950, 300], '3', 'the right column, high up'], [[300, 200], '2', 'the left column, high up']]) {
    const start = await areaOfText(NOTE);
    const lit = await drag(await S.find(NOTE), to, { shot: want === '2' && to[1] === 560 ? 'drag.png' : null });
    const now = await areaOfText(NOTE);
    check(`mouse: a thing the layout places, dragged over ${label}, lands in area ${want}; the area lit while over it is that one`, now === want && lit === want && await inFile(NOTE, want), { from: start, lit, now });
    if (start !== want) {
      await S.undo();
      check(`mouse: one Ctrl+Z puts it back in area ${start}`, (await areaOfText(NOTE)) === start && await inFile(NOTE, start));
      await page.keyboard.press('Control+y'); await wait(900);
    }
  }
  // (it stands in area 2 above the list now) order in the area by where it is dropped
  await drag(await S.find(NOTE), [300, 600]);
  g = await S.geo();
  check('mouse: dropped low in an area it goes after what is there, dropped high before it', (() => { const n = g.things.find((t) => t.text.startsWith('Note right')), l = g.things.find((t) => t.text.startsWith('The slide')); return n.area === '2' && l.area === '2' && n.n > l.n && n.r.y > l.r.y; })(), g.things.map((t) => t.area + ':' + t.text));
  // by hand: Tab while dragging; the Auto button afterwards
  await S.select(await S.find(NOTE));
  await page.locator('.edit-mode [data-mode=manual]').click(); await wait(600);
  let lit = await drag(await S.find(NOTE), [950, 520], { tab: true });
  check('mouse: a thing by hand with Tab pressed while dragging lands in the area under the pointer', (await areaOfText(NOTE)) === '3' && lit === '3' && await inFile(NOTE, '3'), { lit });
  await S.undo();
  check('mouse: one Ctrl+Z and it is by hand again', (await areaOfText(NOTE)) === 'hand');
  await drag(await S.find(NOTE), [950, 300]);
  check('mouse: a thing by hand dragged without Tab stays by hand where it is let go', (await areaOfText(NOTE)) === 'hand');
  await page.locator('.edit-mode [data-mode=auto]').click(); await wait(800);
  check('mouse: Auto under it then puts it in the area it lies over (the right column), not the first', (await areaOfText(NOTE)) === '3' && await inFile(NOTE, '3'));
  await S.undo();
  check('mouse: one Ctrl+Z undoes that', (await areaOfText(NOTE)) === 'hand');
  await page.keyboard.press('Control+y'); await wait(800);
  await page.evaluate(() => SlideEditor.host.select(null));
  await page.mouse.move(700, 250); await wait(300);
  await snap(page, `two-columns`.replace(/\.png$/, ''));

  console.log('== C: the order numbers');
  await S.layout('plain');
  for (const [text, x, y] of [['Hand one', 500, 330], ['Hand two', 540, 345], ['Hand three', 800, 500]]) {
    await S.insert(text);
    await page.evaluate(([x, y]) => { const h = SlideEditor.host; if (!h.lifted(h.selected)) { h.lift(h.selected); h.commit(false); h.reselect && h.reselect(); } h.setStyle(h.selected, { left: x + 'px', top: y + 'px' }); h.commit(false); }, [x, y]); await wait(500);
  }
  const numbers = async (label) => {
    await S.panel('layout'); await page.evaluate(() => SlideEditor.host.select(null)); await page.mouse.move(5, 400); await wait(400);
    const g2 = await S.geo();
    const byRect = (r) => g2.ord.find((o) => near(o, r, 2 / g2.k));
    check(`${label}: every thing has its number, 1…N in the file's order; by hand a pin before it`, g2.ord.length === g2.things.length && g2.things.every((t) => { const o = byRect(t.r); return o && o.n === t.n && o.chip === String(t.n) && o.pin === t.hand; }), g2.ord.map((o) => o.chip + (o.pin ? 'p' : '')));
    // the Layers panel: front (frontmost first), the layout (in order), behind
    await S.panel('layers'); await wait(400);
    const rows = [];
    for (let i = 0, n = await page.locator('.sp-panel .ly-row').count(); i < n; i++) {
      await page.locator('.sp-panel .ly-row').nth(i).locator('.ly-name').click(); await wait(250);
      rows.push(await page.evaluate((i) => { const h = SlideEditor.host, li = document.querySelectorAll('.sp-panel .ly-row')[i]; return { part: li.closest('.ly-list').dataset.part, n: h.things().indexOf(h.selected) + 1, on: li.classList.contains('on') }; }, i));
    }
    const part = (p) => rows.filter((r) => r.part === p).map((r) => r.n);
    const order = [...part('behind').reverse(), ...part('layout'), ...part('front').reverse()];
    check(`${label}: the Layers panel's order is the numbers' order (its top row the highest)`, rows.length === g2.things.length && order.every((n, i) => n === i + 1) && rows[0].n === g2.things.length, rows.map((r) => r.part[0] + r.n).join(' '));
    // what is on top where two overlap is the higher number
    const top = await page.evaluate(() => { const h = SlideEditor.host, ts = h.things(), a = ts.findIndex((t) => t.textContent.includes('Hand one')), b = ts.findIndex((t) => t.textContent.includes('Hand two'));
      const ra = h.liveOf(ts[a]).getBoundingClientRect(), rb = h.liveOf(ts[b]).getBoundingClientRect(); const x = (Math.max(ra.left, rb.left) + Math.min(ra.right, rb.right)) / 2, y = (Math.max(ra.top, rb.top) + Math.min(ra.bottom, rb.bottom)) / 2;
      const hit = document.elementsFromPoint(x, y).find((e) => h.liveOf(ts[a]).contains(e) || h.liveOf(ts[b]).contains(e)); return { a: a + 1, b: b + 1, top: hit ? (h.liveOf(ts[a]).contains(hit) ? a + 1 : b + 1) : 0 }; });
    check(`${label}: of two things that overlap, the one with the higher number is drawn on top`, top.top === Math.max(top.a, top.b), top);
    return g2;
  };
  await numbers('as inserted');
  await S.select(await S.find('Hand one')); await page.evaluate(() => SlideEditor.host.order('front')); await wait(700);
  g = await numbers('after Bring to front');
  check('Hand one has the highest number now', g.things.find((t) => t.text === 'Hand one').n === g.things.length);
  await S.select(await S.find('Hand three')); await page.evaluate(() => SlideEditor.host.order('back')); await wait(700);
  g = await numbers('after Send to back');
  check('Hand three is number 1 now, under the layout\'s things (2, 3…)', g.things.find((t) => t.text === 'Hand three').n === 1 && g.things.filter((t) => !t.hand).every((t) => t.n > 1), g.things.map((t) => t.n + ':' + t.text));
  await S.panel('layout');
  const at = await S.grab(await S.find('Hand two'), 0.5, 0.85); await page.mouse.move(at.x, at.y); await wait(400);
  g = await S.geo();
  check('the label of the thing pointed at begins with its number, then its size and padding', new RegExp(`^${g.things.find((t) => t.text === 'Hand two').n} · \\d+ × \\d+ · (padding [\\d ]+|no padding)`).test(g.size), g.size);
  check('the legend explains the numbers', await page.evaluate(() => (document.querySelector('.lp-legend .lp-order') || {}).textContent) === 'Numbers: drawing order, higher is on top');

  console.log('== review pictures');
  await page.evaluate(() => SlideEditor.host.select(null));
  for (const [name, w, h] of [['desktop-light.png', 1300, 800], ['tablet-light.png', 820, 1100], ['phone-light.png', 412, 915]]) {
    await page.setViewportSize({ width: w, height: h }); await wait(1200);
    await S.panel('layout'); await page.mouse.move(2, 2); await wait(400);
    g = await S.geo();
    contained(`review ${w}×${h}`, g);
    await snap(page, `${name}`.replace(/\.png$/, ''));
  }
  await S.ctx.close();

  // ------------------------------------------------------------------ touch
  for (const [label, opts] of [['Pixel 7', { ...devices['Pixel 7'] }], ['tablet 820×1100 with touch', { viewport: { width: 820, height: 1100 }, hasTouch: true }]]) {
    console.log('== B by touch: ' + label);
    S = await session(browser, opts); ({ page, wait } = S);
    const cdp = await S.ctx.newCDPSession(page);
    const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    const tdrag = async (n, to, fx = 0.3) => {
      const a = await S.grab(n, fx, 0.5), b = await S.toPage(to[0], to[1]);
      await touch('touchStart', a.x, a.y); await wait(80);
      for (let i = 1; i <= 14; i++) { await touch('touchMove', a.x + (b.x - a.x) * i / 14, a.y + (b.y - a.y) * i / 14); await wait(30); }
      await wait(300); const mid = await S.geo();
      await touch('touchEnd'); await wait(900);
      return mid.target;
    };
    const areaOfText = async (text) => { const g2 = await S.geo(); const t = g2.things.find((x) => x.text.startsWith(text.slice(0, 10))); return t ? (t.hand ? 'hand' : t.area) : null; };
    const inFile = async (text, area) => { const src = await S.source(); const at = src.indexOf(text), m = at < 0 ? [] : [...src.slice(0, at).matchAll(/<div data-area="(\d+)"/g)]; return (m.length ? m[m.length - 1][1] : null) === area; };
    await S.layout('two-col'); await S.insert(NOTE); await page.evaluate(() => { SlideEditor.host.select(null); SlideOverlay.toggle(true); }); await wait(500);
    contained(`${label} / liu / two-col`, await S.geo());
    await S.layout('plain'); await wait(300); contained(`${label} / liu / plain`, await S.geo());
    await S.undo(); await page.evaluate(() => SlideOverlay.toggle(false));
    check(`${label}: the note starts in area 3`, (await areaOfText(NOTE)) === '3', (await S.geo()).things.map((t) => t.area + (t.hand ? 'h' : '') + ':' + t.text + ' ' + R(t.r)));
    const LIST = 'The slide on show';
    let lit2 = await tdrag(await S.find(LIST), [950, 520], 0.5);
    check(`${label}: the list dragged by a finger over the right column lands in area 3 (the area lit is 3)`, (await areaOfText(LIST)) === '3' && lit2 === '3' && await inFile(LIST, '3'), { lit: lit2, now: await areaOfText(LIST) });
    await S.undo();
    check(`${label}: one undo puts it back in area 2`, (await areaOfText(LIST)) === '2' && await inFile(LIST, '2'));
    lit2 = await tdrag(await S.find(LIST), [600, 100], 0.5);
    check(`${label}: dragged over the area across the top it lands in area 1`, (await areaOfText(LIST)) === '1' && lit2 === '1', { lit: lit2 });
    await S.undo();
    // by hand, then Auto under it
    await S.select(await S.find(LIST));
    await page.locator('.edit-mode [data-mode=manual]').tap(); await wait(700);
    check(`${label}: Manual under it (a tap) places it by hand`, (await areaOfText(LIST)) === 'hand');
    await tdrag(await S.find(LIST), [940, 420], 0.5);
    check(`${label}: by hand it stays by hand where the finger lets go`, (await areaOfText(LIST)) === 'hand');
    await page.locator('.edit-mode [data-mode=auto]').tap(); await wait(900);
    check(`${label}: Auto under it (a tap) puts it in the area it lies over, the right column`, (await areaOfText(LIST)) === '3' && await inFile(LIST, '3'), await areaOfText(LIST));
    await S.undo();
    check(`${label}: one undo and it is by hand again`, (await areaOfText(LIST)) === 'hand');
    // the Area menu: every area by its name
    await S.select(await S.find(LIST));
    await page.locator('.edit-float [data-tool=area]').tap(); await wait(600);
    const offered = await page.evaluate(() => [...document.querySelectorAll('[role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], .tb-menu button, .menu button')].filter((b) => b.offsetParent && /^Area \d/.test(b.textContent.trim())).map((b) => b.textContent.trim()));
    check(`${label}: the Area button under the thing lists every area by its name`, ['Area 1', 'Area 2', 'Area 3'].every((n) => offered.some((o) => o.startsWith(n))), offered);
    await page.getByText('Area 3', { exact: true }).last().tap(); await wait(900);
    check(`${label}: a tap on Area 3 puts it in area 3`, (await areaOfText(LIST)) === '3' && await inFile(LIST, '3'));
    await S.undo();
    check(`${label}: one undo undoes it`, (await areaOfText(LIST)) === 'hand');
    await S.ctx.close();
  }

  check('no errors in the console', errors.length === 0, errors.slice(0, 6));
  check('no answers of 400 or more (but 410 for pictures not drawn)', bad.length === 0, bad.slice(0, 6));
  console.log('\n-- the areas measured (1300×800, slide px [x y w h])');
  for (const line of table) console.log('   ' + line);
  await browser.close(); stop();
})().catch((e) => { check('the check ran to its end', false, String(e && e.stack || e)); }).finally(() => T.done());
