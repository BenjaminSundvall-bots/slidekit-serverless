// outlines-check: Outlines, the one overlay over the slide (the Layout panel turns it on while it is open; Shift+F9
// anywhere); desktop, tablet and phone sizes by resizing, light and dark.
import { serve, launch, startHere, shot as snap, tally, VIEW, devices } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const T = tally('outlines', KNOWN);
const check = (name, good, detail) => T.ok(name, good, detail === undefined ? '' : detail);
const { BASE, stop } = await serve();

(async () => {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light' });
  const page = await ctx.newPage();
  const errors = [], bad = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 410/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 410 && /thumbnails|pictures/.test(r.url()))) bad.push(r.status() + ' ' + r.url()); });
  const wait = (ms) => page.waitForTimeout(ms);
  await startHere(page, BASE);
  await wait(1500);
  await page.evaluate(async () => (await fetch('api/tutorial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).text());
  const openEditor = async () => {
    await page.goto(BASE + 'editor/?talk=tutorial');
    await page.waitForFunction(() => window.SlideEditor && window.SlideOverlay && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 90000 });
    await wait(1200);
  };
  await openEditor();
  const goSlide = async (i) => { await page.evaluate((n) => SlideDeck.go(n), i); await wait(600); };
  const saved = async () => { await page.waitForFunction(() => !SlideEditor.state().dirty, null, { timeout: 15000 }).catch(() => {}); await wait(500); };
  const sourceOf = (file) => page.evaluate(async (f) => (await fetch('/slides/' + f, { cache: 'no-store' })).text(), file);
  // What is drawn over the slide, and what the editor itself says of each thing.
  const drawn = () => page.evaluate(() => {
    const layer = document.querySelector('.ov-layer'), rect = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map((v) => Math.round(v)); };
    const h = SlideEditor.host;
    return {
      shown: !!layer && !layer.hidden, hidden: !layer || layer.getAttribute('aria-hidden'),
      things: [...document.querySelectorAll('.ov-layer:not([hidden]) .ov-thing')].map((b) => ({ hand: b.classList.contains('ov-hand'), auto: b.classList.contains('ov-auto'), pin: !!b.querySelector('.ov-pin'), rect: rect(b), line: getComputedStyle(b).borderTopStyle, colour: getComputedStyle(b).borderTopColor })),
      editor: h.things().filter((el) => h.liveOf(el)).map((el) => ({ hand: h.lifted(el), rect: rect(h.liveOf(el)) })),
      areas: [...document.querySelectorAll('.lp-layer:not([hidden]) .lp-box')].map((b) => ({ name: b.dataset.area, empty: b.classList.contains('empty') })),
      margin: !!document.querySelector('.ov-layer:not([hidden]) .ov-margin'), tags: document.querySelectorAll('.ov-layer:not([hidden]) .ov-el, .ov-layer:not([hidden]) .ov-line').length,
      size: (document.querySelector('.ov-layer:not([hidden]) .ov-size > span') || {}).textContent || null, pad: document.querySelectorAll('.ov-layer:not([hidden]) .ov-pad').length, mar: document.querySelectorAll('.ov-layer:not([hidden]) .ov-mar').length,
      legend: [...document.querySelectorAll('.lp-legend li')].map((li) => li.textContent.replace('Select', '').trim()), box: (document.querySelector('.lp-legend input[data-tool=layout-overlay]') || {}).checked, slots: document.querySelectorAll('.ov-layer:not([hidden]) .ov-slot').length,
      on: SlideOverlay.on(), button: (document.querySelector('.ov-button') || { getAttribute: () => null }).getAttribute('aria-pressed'), corner: (document.querySelector('.ov-layer:not([hidden]) .ov-legend') || {}).textContent || null,
    };
  });
  const matches = (d) => d.things.length === d.editor.length && d.editor.every((e) => d.things.some((t) => t.hand === e.hand && t.auto === !e.hand && t.pin === e.hand && t.rect.every((v, i) => Math.abs(v - e.rect[i]) <= 2)));

  console.log('-- a slide with things in the layout\'s areas and two placed by hand');
  await goSlide(4);
  await page.evaluate(() => { const h = SlideEditor.host; const p = document.createElement('p'); p.textContent = 'A note placed by hand'; h.insert(p); });
  await wait(900);
  await page.evaluate(() => { const h = SlideEditor.host; if (!h.lifted(h.selected)) { h.lift(h.selected); h.commit(false); } h.setStyle(h.selected, { left: '760px', top: '470px', padding: '14px 28px' }); h.commit(false); h.reselect(); });
  await wait(500);
  // one more, dragged free with the pointer
  await page.evaluate(() => { const h = SlideEditor.host; const p = document.createElement('p'); p.textContent = 'Dragged free'; h.insert(p); });
  await wait(900);
  const from = await page.evaluate(() => { const r = SlideEditor.host.liveOf(SlideEditor.host.selected).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.move(from.x, from.y); await page.mouse.down(); await page.mouse.move(from.x + 40, from.y + 30, { steps: 6 }); await page.mouse.move(from.x + 150, from.y + 90, { steps: 8 }); await page.mouse.up();
  await wait(700);
  await page.evaluate(() => SlideEditor.host.select(null));
  await saved();
  const file = await page.evaluate(() => SlideEditor.state().file);
  let src0 = await sourceOf(file);
  let d = await drawn();
  console.log('   the editor\'s own answer:', d.editor.filter((e) => !e.hand).length, 'by the layout,', d.editor.filter((e) => e.hand).length, 'by hand');
  check('the slide has both kinds', d.editor.some((e) => e.hand) && d.editor.some((e) => !e.hand), d.editor.map((e) => (e.hand ? 'hand' : 'layout')).join(' '));
  check('before the panel opens nothing is drawn over the slide', !d.shown && d.things.length === 0);

  console.log('-- the Layout panel open');
  await page.evaluate(() => SlidePanel.open('layout'));
  await page.waitForFunction(() => SlidePanel.now() === 'layout' && document.querySelector('.lp-legend'), null, { timeout: 20000 });
  await wait(900);
  d = await drawn();
  check('each thing is outlined, by the layout or by hand as the editor itself says, where it stands', d.shown && matches(d), { drawn: d.things.map((t) => (t.hand ? 'hand' : 'layout')).join(' '), editor: d.editor.map((e) => (e.hand ? 'hand' : 'layout')).join(' ') });
  const auto = d.things.find((t) => t.auto), hand = d.things.find((t) => t.hand);
  check('the two differ in line as well as colour, and a thing by hand has its pin', !!auto && !!hand && auto.line === 'solid' && hand.line === 'dashed' && auto.colour !== hand.colour && hand.pin && !auto.pin, { auto: [auto.line, auto.colour], hand: [hand.line, hand.colour] });
  check('the layout\'s areas are drawn with their numbers, the slide\'s margins as a band', d.areas.length > 0 && d.margin, d.areas);
  check('no tag names and no line boxes (those are Details); margins and gaps said in the corner', d.tags === 0 && /margins [\d ]+/.test(d.corner || ''), d.corner);
  check('the areas are drawn once (by the panel), and the bar\'s button shows Outlines on', d.slots === 0 && d.button === 'true' && d.on === true, { slots: d.slots, button: d.button });
  check('the layer is hidden from screen readers', d.hidden === 'true');
  const nAuto = d.editor.filter((e) => !e.hand).length, nHand = d.editor.filter((e) => e.hand).length;
  check('the legend counts them as real text', d.legend.length === 3 && d.legend[0] === 'Placed by the layout' + nAuto && d.legend[1] === 'Placed by hand' + nHand && d.legend[2].startsWith('Layout areas' + d.areas.length) && d.box === true, d.legend);
  // hover
  const target = await page.evaluate(() => { const h = SlideEditor.host; const el = h.things().find((t) => h.liveOf(t).querySelector('[style*=padding]')) || h.things().find((t) => !h.lifted(t)); const r = h.liveOf(el).getBoundingClientRect(), s = getComputedStyle(h.liveOf(el).querySelector('[style*=padding]') || h.liveOf(el)); return { x: r.left + r.width / 2, y: r.top + r.height / 2, pad: [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].some((v) => parseFloat(v) > 0), mar: [s.marginTop, s.marginRight, s.marginBottom, s.marginLeft].some((v) => parseFloat(v) > 0) }; });
  await page.mouse.move(target.x, target.y);
  await wait(400);
  d = await drawn();
  check('the thing under the pointer shows its size, and its padding and margin where it has any', /^\d+ · \d+ × \d+ · (padding [\d ]+|no padding)/.test(d.size || '') && (d.pad > 0) === target.pad && (d.mar > 0) === target.mar, { label: d.size, bands: [d.pad, d.mar], has: [target.pad, target.mar] });
  await snap(page, `desktop-light`.replace(/\.png$/, ''));
  // a click on a thing placed by hand selects it as always
  const handAt = await page.evaluate(() => { const h = SlideEditor.host; const el = h.things().find((t) => h.lifted(t)); const r = h.liveOf(el).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
  await page.mouse.click(handAt.x, handAt.y);
  await wait(400);
  check('a click on a thing placed by hand selects it as always', await page.evaluate(() => !!SlideEditor.host.selected && SlideEditor.host.lifted(SlideEditor.host.selected)));
  await page.mouse.move(5, 300);
  await wait(300);
  d = await drawn();
  check('with nothing pointed at, the selected thing shows its size', /^\d+ · \d+ × \d+/.test(d.size || ''), d.size);
  await page.evaluate(() => SlideEditor.host.select(null));
  await page.locator('.lp-legend button', { hasText: 'Select' }).click();
  await wait(300);
  check('the legend\'s Select selects the things placed by hand', await page.evaluate(() => { const s = SlideEditor.state(); return 1 + s.also; }) === nHand, nHand);
  await page.evaluate(() => SlideEditor.host.select(null));
  // moving a thing: the outlines follow
  await page.evaluate(() => { const h = SlideEditor.host; const el = h.things().find((t) => h.lifted(t)); h.setStyle(el, { left: '700px' }); h.commit(false); });
  await wait(500);
  d = await drawn();
  check('after a thing moved the outlines are where the things are', matches(d));
  await saved();
  src0 = await sourceOf(file); // (the drive's own move is in the file now: nothing below changes the slide)

  console.log('-- tablet and phone (the window resized)');
  await page.mouse.move(target.x, target.y);
  for (const [name, w, h] of [['tablet-light.png', 820, 1100], ['phone-light.png', 412, 915]]) {
    await page.setViewportSize({ width: w, height: h });
    await wait(1200);
    const at = await page.evaluate(() => { const hh = SlideEditor.host; const el = hh.things().find((t) => hh.liveOf(t).querySelector('[style*=padding]')) || hh.things().find((t) => !hh.lifted(t)); const r = hh.liveOf(el).getBoundingClientRect(); const s = hh.slideShown().getBoundingClientRect(); const p = document.querySelector('.sp-panel').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, slide: [s.top, s.bottom].map(Math.round), panel: [p.top, p.bottom].map(Math.round), open: SlidePanel.now() }; });
    await page.mouse.move(at.x, at.y);
    await wait(500);
    d = await drawn();
    check(`${w}×${h}: the outlines are where the things are`, at.open === 'layout' && d.shown && matches(d), { slide: at.slide, panel: at.panel, things: d.things.length });
    if (w === 412) check('on a phone the slide stays in sight above the panel\'s sheet', at.slide[1] <= at.panel[0] + 2, { slideBottom: at.slide[1], sheetTop: at.panel[0] });
    await snap(page, `${name}`.replace(/\.png$/, ''));
  }
  await page.setViewportSize({ width: 1300, height: 800 });
  await wait(1000);

  console.log('-- a dark slide');
  await page.evaluate(() => { SlidePanel.ws().setTheme({ name: 'generic-dark' }); });
  await wait(800);
  console.log('   asked:', await page.evaluate(() => [...document.querySelectorAll('dialog[open], .edit-dialog, .ask-dialog')].map((x) => x.textContent.slice(0, 160))));
  await wait(3000);
  await page.waitForFunction(() => window.SlideEditor && window.SlideOverlay && window.SlidePanel && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 60000 });
  console.log('   theme now:', await page.evaluate(() => SlidePanel.ws().themeNow()), 'slide', await page.evaluate(() => SlideEditor.state().file));
  await goSlide(4);
  if ((await page.evaluate(() => SlidePanel.now())) !== 'layout') { await page.evaluate(() => SlidePanel.open('layout')); await wait(1200); }
  console.log('   things:', await page.evaluate(() => { const hh = SlideEditor.host; return hh.things().map((t) => t.outerHTML.slice(0, 90) + ' live:' + !!hh.liveOf(t) + ' pad:' + (hh.liveOf(t) ? getComputedStyle(hh.liveOf(t)).paddingLeft : '')); }));
  { const at = await page.evaluate(() => { const hh = SlideEditor.host; const el = hh.things().find((t) => hh.liveOf(t).querySelector('[style*=padding]')); const r = hh.liveOf(el).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }); await page.mouse.move(at.x, at.y); }
  await wait(500);
  d = await drawn();
  check('on a dark theme the outlines are drawn the same', d.shown && matches(d), await page.evaluate(() => getComputedStyle(SlideEditor.host.slideShown()).backgroundColor + ' / ' + getComputedStyle(document.querySelector('.reveal')).backgroundColor));
  await snap(page, `desktop-dark-slide`.replace(/\.png$/, ''));
  await page.evaluate(() => { SlidePanel.ws().setTheme({ name: 'generic' }); });
  await wait(3000);
  await page.waitForFunction(() => window.SlideEditor && window.SlideOverlay && window.SlidePanel && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 60000 });
  console.log('   theme now:', await page.evaluate(() => SlidePanel.ws().themeNow()), 'slide', await page.evaluate(() => SlideEditor.state().file));
  await goSlide(4);
  if ((await page.evaluate(() => SlidePanel.now())) !== 'layout') { await page.evaluate(() => SlidePanel.open('layout')); await wait(1200); }

  console.log('-- Details, the key, the layout editor, another panel');
  await page.locator('.lp-legend input[data-tool=outline-details]').click();
  await wait(600);
  d = await drawn();
  check('Details on: element names and text lines as well, the rest stays', d.tags > 0 && matches(d) && (await page.evaluate(() => SlideCore.pref('editor.outlines.details', false))) === true, { tags: d.tags });
  await page.mouse.move(target.x, target.y);
  await wait(400);
  await snap(page, `desktop-light-details`.replace(/\.png$/, ''));
  await page.mouse.move(5, 300);
  await page.locator('.lp-legend input[data-tool=outline-details]').click();
  await wait(600);
  d = await drawn();
  check('Details off again: only the outlines', d.tags === 0 && matches(d));
  await page.keyboard.press('Shift+F9');
  await wait(600);
  d = await drawn();
  check('Shift+F9 with the panel open turns them off, the panel\'s switch and the bar\'s button in step', !d.on && d.things.length === 0 && d.areas.length === 0 && d.box === false && d.button === 'false', { on: d.on, box: d.box, button: d.button });
  await page.keyboard.press('Shift+F9');
  await wait(600);
  d = await drawn();
  check('and on again', d.on && matches(d) && d.areas.length > 0 && d.box === true && d.button === 'true');
  await page.evaluate(() => SlideLayoutPanel.edit());
  await wait(900);
  d = await drawn();
  check('in the layout editor (the panel\'s second view) the outlines are gone', (await page.evaluate(() => SlideLayoutPanel.editing())) && d.things.length === 0, { things: d.things.length });
  await page.keyboard.press('Escape');
  await wait(600);
  for (let n = 0; n < 2 && (await page.evaluate(() => SlideLayoutPanel.editing())); n += 1) { const done = page.locator('.sp-panel button', { hasText: /Done|Back|←/ }).first(); if (await done.count()) await done.click(); await wait(600); }
  await page.evaluate(() => SlidePanel.open('layout'));
  await wait(700);
  d = await drawn();
  check('back on the first view they are there again', !(await page.evaluate(() => SlideLayoutPanel.editing())) && matches(d) && d.shown);
  await page.evaluate(() => SlidePanel.open('themes'));
  await wait(700);
  d = await drawn();
  check('another panel opened: none', d.things.length === 0 && !d.shown);
  await page.evaluate(() => SlidePanel.open('layout'));
  await wait(700);

  console.log('-- presenting, the slide\'s picture, the saved file');
  await page.locator('.ws-present').first().click();
  await wait(2500);
  const presenting = await page.evaluate(() => ({ cls: document.documentElement.classList.contains('presenting'), frame: !!document.querySelector('iframe.ws-presenter'), layer: (() => { const l = document.querySelector('.ov-layer'); return !l || l.hidden || !l.querySelector('.ov-thing'); })() }));
  let inFrame = null;
  for (const f of page.frames()) { if (f === page.mainFrame()) continue; try { const n = await f.evaluate(() => document.querySelectorAll('.ov-layer, .ov-thing, .lp-layer').length); inFrame = (inFrame || 0) + n; } catch (e) { /* a frame gone */ } }
  check('while presenting nothing of it shows, in the editor\'s page or in the presentation', (presenting.cls || presenting.frame) && presenting.layer && inFrame === 0, { presenting, inFrame });
  // (out of the presentation the plain way for a drive: the editor opened again)
  await openEditor();
  await goSlide(4);
  await page.evaluate(() => SlidePanel.open('layout'));
  await page.waitForFunction(() => SlidePanel.now() === 'layout' && document.querySelector('.lp-legend'), null, { timeout: 20000 });
  await wait(900);
  // The slide's picture, drawn while the view is on: by the viewer's ?thumb in a hidden frame, which never loads the editor.
  const frames = [];
  page.on('frameattached', (f) => frames.push(f));
  const pic = await page.evaluate(async () => {
    const before = [...document.querySelectorAll('iframe')].length;
    const image = new Image();
    const done = new Promise((r) => { image.onload = () => r('drawn ' + image.naturalWidth + '×' + image.naturalHeight); image.onerror = () => r('error'); setTimeout(() => r('timeout'), 20000); });
    image.src = '/thumbnails/tutorial/5.png?again=' + Date.now();
    document.body.append(image);
    const said = await done;
    image.remove();
    return said + ', frames before ' + before;
  });
  let thumbMarks = 0, thumbFrames = 0;
  for (const f of frames) { try { if (/thumb/.test(f.url())) { thumbFrames += 1; thumbMarks += await f.evaluate(() => document.querySelectorAll('.ov-layer, .ov-thing, .lp-layer, .lp-box').length); } } catch (e) { /* gone */ } }
  const viewerLoads = await page.evaluate(async () => { const t = await (await fetch('/viewer/', { cache: 'no-store' })).text().catch(() => ''); return /overlay\.js|editor\//.test(t); });
  check('a slide\'s picture drawn while the view is on has none of it (drawn by the viewer in a frame of its own, which loads nothing of the editor)', thumbMarks === 0 && viewerLoads === false, { pic, thumbFrames, thumbMarks, viewerLoadsEditorFiles: viewerLoads });
  await saved();
  check('the slide\'s saved file is as it was before the panel opened', (await sourceOf(file)) === src0 && !/ov-|lp-box|lp-layer/.test(src0));

  console.log('-- the panel closed; the key from anywhere');
  await page.evaluate(() => SlidePanel.close());
  await wait(600);
  d = await drawn();
  check('the panel closed: Outlines are as they were before it opened (off)', !d.on && !d.shown && d.things.length === 0 && d.areas.length === 0 && d.button === 'false');
  await page.keyboard.press('Shift+F9');
  await wait(900);
  d = await drawn();
  check('Shift+F9 with no panel: the same outlines, the areas from the layout, remembered', d.on && matches(d) && d.slots > 0 && d.tags === 0 && d.button === 'true' && (await page.evaluate(() => SlideCore.pref('editor.overlay', false))) === true, { slots: d.slots, on: d.on, shown: d.shown, things: d.things.length, tags: d.tags, button: d.button, cls: await page.evaluate(() => document.documentElement.className + ' | focus ' + (document.activeElement && document.activeElement.tagName)) });
  await page.evaluate(() => SlidePanel.open('layout'));
  await wait(900);
  d = await drawn();
  check('the panel opened on top: still on, the areas once', d.on && matches(d) && d.slots === 0 && d.areas.length > 0 && d.box === true);
  await page.evaluate(() => SlidePanel.close());
  await wait(600);
  d = await drawn();
  check('and closed again: still on, as before it opened', d.on && matches(d));
  await page.evaluate(() => document.querySelector('.ov-button').click()); // (the bar it sits in is not shown in this layout of the editor: pressed all the same)
  await wait(600);
  d = await drawn();
  check('the bar\'s button turns them off', !d.on && d.things.length === 0 && (await page.evaluate(() => SlideCore.pref('editor.overlay', false))) === false);
  check('View → Outlines is the same tool, by its old id', await page.evaluate(() => { const t = SlideTools.get('layout-overlay'); return !!t && t.name === 'Outlines' && !!SlideTools.get('outline-details'); }));

  console.log('-- the panel\'s switch');
  await page.evaluate(() => SlidePanel.open('layout'));
  await wait(900);
  await page.locator('.lp-legend input[data-tool=layout-overlay]').click();
  await wait(700);
  d = await drawn();
  check('Show outlines off: nothing over the slide, areas included', d.things.length === 0 && d.areas.length === 0 && d.box === false, { things: d.things.length, areas: d.areas.length });
  check('the preference editor.layout.outlines is false', (await page.evaluate(() => SlideCore.pref('editor.layout.outlines', true))) === false);
  await wait(1200);
  await openEditor();
  await goSlide(4);
  await page.evaluate(() => SlidePanel.open('layout'));
  await page.waitForFunction(() => SlidePanel.now() === 'layout' && document.querySelector('.lp-legend'), null, { timeout: 20000 });
  await wait(900);
  d = await drawn();
  check('after a reload the panel no longer turns them on', !d.on && d.things.length === 0 && d.areas.length === 0 && d.box === false);
  await page.locator('.lp-legend input[data-tool=layout-overlay]').click();
  await wait(700);
  d = await drawn();
  check('switched on again: drawn again, and the panel turns them on from now on', d.shown && matches(d) && d.box === true && (await page.evaluate(() => SlideCore.pref('editor.layout.outlines', true))) === true);
  await page.evaluate(() => SlidePanel.close());
  await wait(600);
  d = await drawn();
  check('the panel closed: the layer is gone', !d.shown && d.things.length === 0 && d.areas.length === 0);
  await wait(1200);
  const real = errors.filter((e) => !/Failed to load resource/.test(e));
  check('no console errors', real.length === 0, real.slice(0, 5));
  check('no answers of 400 or more (but 410 for pictures not drawn)', bad.length === 0, bad.slice(0, 5));
  await browser.close(); stop();
})().catch((error) => { check('the check ran to its end', false, error.stack.split('\n').slice(0, 4).join(' | ')); }).finally(() => T.done());
