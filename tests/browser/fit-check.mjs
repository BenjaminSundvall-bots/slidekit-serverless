// drive.mjs: a slide's own size (data-size) and "fit" through the viewer, the editor, thumbnails and the export.
import fs from 'node:fs';
import { setup, sleep, shot as snap, tally, FIXTURES } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('fit', KNOWN);
const S = await setup(FIXTURES + '/fit', { deviceScaleFactor: 2 });
const { page, BASE } = S;
const shot = (name) => snap(page, name);
// Each thing's box relative to the slide's box, the slide's box on the page, the footer's on the page.
const geo = () => page.evaluate(() => { const s = window.Reveal.getCurrentSlide(); const b = s.getBoundingClientRect(); const pg = (s.querySelector(':scope > .deck-chrome') || s).getBoundingClientRect();
  const rel = (el) => { const r = el.getBoundingClientRect(); return [(r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, r.height / b.height]; };
  return { fit: s.getAttribute('data-deck-fit'), size: s.getAttribute('data-size'), box: [b.x - pg.x, b.y - pg.y, b.width, b.height], page: [pg.width, pg.height], things: [...s.querySelectorAll('.slide-body .el')].map(rel),
    foot: [...s.querySelectorAll('.chrome-footer')].map((e) => { const r = e.getBoundingClientRect(); return [(r.x - pg.x) / pg.width, (r.y - pg.y) / pg.height, r.width / pg.width]; }) }; });
// The largest difference between two slides' things, in px of the second slide's box.
const apart = (a, b) => a.things.length === b.things.length ? Math.max(...a.things.map((t, i) => Math.max(...t.map((v, j) => Math.abs(v - b.things[i][j]) * (j % 2 ? b.box[3] : b.box[2]))))) : 9999;
const centred = (g) => Math.abs(g.box[0] - (g.page[0] - g.box[2]) / 2) < 1 && Math.abs(g.box[1] - (g.page[1] - g.box[3]) / 2) < 1;
const viewer = async (d, i, how = 'single') => { await page.goto(BASE + `presentations/${d}/?${how}#/${i}`); await page.reload(); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady() && window.Reveal.getCurrentSlide()); await sleep(700); return geo(); };
const editor = async (d, i = 0) => { await page.goto(BASE + `editor/?talk=${d}`); await page.waitForFunction(() => window.SlideDeck && window.Reveal && window.Reveal.isReady && window.Reveal.isReady() && window.SlideEditor && window.SlideEditor.internal && window.SlideWorkspace && window.SlideWorkspace.fitSaid, null, { timeout: 60000 }); await sleep(1500); if (i) { await page.evaluate((k) => window.Reveal.slide(k), i); await sleep(700); } return geo(); };
const text = () => page.evaluate(() => window.SlideEditor.internal.text());
const placeOf = (t, id) => { const m = new RegExp(`id="${id}" style="position:absolute; left:(-?\\d+)px; top:(-?\\d+)px`).exec(t); return m ? [+m[1], +m[2]] : null; };
const choose = async (label) => { await page.locator('.ft-fit').click(); await page.locator('dialog.core-ask').locator('.ws-fit-card', { hasText: label }).click(); await sleep(1200); };
try {
  // ---- (a) the same relative geometry, 16:9 and whole on the portrait page: viewer
  const wide = await viewer('wide', 0), tall = await viewer('tall', 0);
  ok('(a) wide: the 16:9 slide fills its 16:9 page', !wide.fit && Math.abs(wide.box[2] - wide.page[0]) < 1, wide);
  ok('(a) viewer: whole on the portrait page', tall.fit === 'whole' && centred(tall) && tall.box[1] > 20 && Math.abs(tall.box[2] - tall.page[0]) < 1, tall);
  ok(`(a) viewer: every thing where it is in 16:9 (off by ${apart(wide, tall).toFixed(2)} px)`, apart(wide, tall) <= 1, [wide.things, tall.things]);
  ok('(a) viewer: the footer is the page\'s, where it is on the next slide', JSON.stringify(tall.foot.map((f) => f.map((v) => v.toFixed(3)))) === JSON.stringify((await viewer('tall', 1)).foot.map((f) => f.map((v) => v.toFixed(3)))) && tall.foot.length === 1, tall.foot);
  for (const how of ['read', 'audience']) { const g = await viewer('tall', 0, how).catch((e) => ({ things: [], box: [0, 0, 1, 1], error: String(e) })); ok(`(a) ${how}: whole, every thing in place (off by ${apart(wide, g).toFixed(2)} px)`, g.fit === 'whole' && apart(wide, g) <= 1, g); }
  { await page.goto(BASE + 'presentations/tall/?print-pdf'); await sleep(2500);
    const pr = await page.evaluate(() => { const s = document.querySelector('.reveal .slides section[data-deck-fit]'); if (!s) return null; const b = s.getBoundingClientRect(), pg = (s.closest('.pdf-page') || s.parentElement).getBoundingClientRect();
      const rel = (el) => { const r = el.getBoundingClientRect(); return [(r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, r.height / b.height]; };
      return { fit: 'whole', box: [b.x - pg.x, b.y - pg.y, b.width, b.height], page: [pg.width, pg.height], things: [...s.querySelectorAll('.slide-body .el')].map(rel) }; });
    ok(`(a) printed (the exported file's Print): whole on its page (off by ${pr ? apart(wide, pr).toFixed(2) : '?'} px)`, pr && apart(wide, pr) <= 1 && Math.abs(pr.box[0] - (pr.page[0] - pr.box[2]) / 2) < 2 && pr.box[1] > 20 && pr.box[1] + pr.box[3] < pr.page[1] - 20, pr); }
  // ---- (e) 1920x1080 on the 1280x720 page: as a slide that says nothing
  const hd = await viewer('wide', 1), plain = await viewer('wide', 2);
  ok('(e) a 1920x1080 slide on the 16:9 page is not fitted and looks the same', !hd.fit && hd.size === '1920x1080' && apart(plain, hd) <= 0.01 && Math.abs(hd.box[2] - hd.page[0]) < 1, [hd, plain]);
  // ---- (h) a slide with no size that only portrait presentations show: the portrait page's own
  const old = await viewer('tall', 1);
  ok('(h) legacy: fills the portrait page, not fitted', !old.fit && Math.abs(old.box[2] - old.page[0]) < 1 && Math.abs(old.box[3] - old.page[1]) < 1, old);
  // ---- (f) thumbnail, a slide alone, the export
  const thumb = await viewer('tall', 0, 'thumb=1');
  ok(`(f) the presentation's picture of it: as the viewer (off by ${apart(tall, thumb).toFixed(2)} px)`, thumb.fit === 'whole' && centred(thumb) && apart(tall, thumb) <= 1, thumb);
  await page.goto(BASE + 'presentations/_slide/?thumb=1&slide=mixed-kite%2Fslide.html&theme=generic'); await sleep(1500);
  const alone = await geo();
  ok('(f) the slide alone (a library card\'s picture): its own 16:9 page, no bands', !alone.fit && Math.abs(alone.page[0] / alone.page[1] - 16 / 9) < 0.01 && apart(wide, alone) <= 1, alone);
  await page.goto(BASE + 'presentations/_slide/?thumb=1&slide=old-pine%2Fslide.html&theme=generic'); await sleep(1500);
  const aloneOld = await geo();
  ok('(f, h) the legacy slide alone: a portrait page', Math.abs(aloneOld.page[0] / aloneOld.page[1] - 0.8) < 0.01, aloneOld);
  const exp = await S.post('/api/export', { deck: 'tall', notes: 'none', copy: false });
  if (ok('(f) the export is made', exp.status === 200 && exp.json && exp.json.path, exp)) {
    await page.goto(BASE + `api/exported?open=1&path=${encodeURIComponent(exp.json.path)}`); await page.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady()); await sleep(1200);
    const out = await geo();
    ok(`(f) the exported file: whole, as the viewer (off by ${apart(wide, out).toFixed(2)} px)`, out.fit === 'whole' && centred(out) && apart(wide, out) <= 1, out);
  }
  // ---- the editor
  const ed = await editor('tall');
  ok(`(a) editor: whole, every thing where it is in 16:9 (off by ${apart(wide, ed).toFixed(2)} px)`, ed.fit === 'whole' && centred(ed) && apart(wide, ed) <= 1, ed);
  ok('the chip says it', (await page.locator('.ft-fit').innerText()).replace(/\s+/g, ' ') === '16:9 on a 4:5 page · shown whole ▾', await page.locator('.ft-fit').innerText().catch(() => 'no chip'));
  ok('the tools report no problems', await page.evaluate(() => JSON.stringify(window.SlideTools.problems())) === '[]');
  const before = await text();
  ok('the editor opened the slide as the file is', before === fs.readFileSync(FIXTURES + '/fit/slides/mixed-kite/slide.html', 'utf8'));
  await shot('editor-desktop');
  // (c) Outlines: on the fitted slide
  await page.evaluate(() => { const b = document.querySelector('[data-tool="layout-overlay"]'); if (b) b.click(); }); await sleep(500);
  const ov = await page.evaluate(() => { const s = window.Reveal.getCurrentSlide().getBoundingClientRect(), l = document.querySelector('.ov-layer'), r = l && !l.hidden ? l.getBoundingClientRect() : null;
    const list = window.Reveal.getCurrentSlide().querySelector('#mixed-kite--list').getBoundingClientRect();
    const boxes = r ? [...l.querySelectorAll('.ov-box')].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 2).map((b) => [b.left - s.left, b.top - s.top, s.right - b.right, s.bottom - b.bottom, b.left <= list.left + 1 && b.right >= list.right - 1 && b.top <= list.top + 1 && b.bottom >= list.bottom - 1]) : [];
    return { layer: r ? [r.left - s.left, r.top - s.top, r.width - s.width, r.height - s.height] : null, boxes }; });
  ok('(c) Outlines: the layer is the fitted slide\'s box, the areas inside it, one holds the list', ov.layer && ov.layer.every((v) => Math.abs(v) < 1) && ov.boxes.length >= 2 && ov.boxes.every((b) => b.slice(0, 4).every((v) => v > -1)) && ov.boxes.some((b) => b[4]), ov);
  await shot('editor-desktop-outlines');
  await page.evaluate(() => { const b = document.querySelector('[data-tool="layout-overlay"]'); if (b) b.click(); });
  // (c) drag a thing placed by hand by 100 slide px each way
  const at = await page.evaluate(() => { const s = window.Reveal.getCurrentSlide(), b = s.getBoundingClientRect(), r = s.querySelector('#mixed-kite--a').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, k: b.width / 1280 }; });
  await page.mouse.move(at.x, at.y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(at.x + 10 * i * at.k, at.y + 10 * i * at.k); await sleep(20); }
  await page.mouse.up(); await sleep(400);
  const moved = placeOf(await text(), 'mixed-kite--a');
  ok(`(c) dragged by 100 slide px: left and top ${JSON.stringify(moved)} (were 700, 300)`, moved && Math.abs(moved[0] - 800) <= 1 && Math.abs(moved[1] - 400) <= 1, moved);
  ok('(c) the slide still says no size after the drag', !/data-size/.test((await text()).split('\n')[0]));
  // saved: the file has the new place and no size
  await page.keyboard.press('Control+s'); await sleep(800);
  const forAll = async () => { const b = page.locator('.edit-dialog').getByRole('button', { name: /^Save for all/ }); if (await b.count()) await b.first().click(); };
  await forAll();
  await sleep(1500);
  const saved = await S.read('slides/mixed-kite/slide.html');
  ok('(c) saved: the file has the new place, and says no size (its design size is as it was)', saved && JSON.stringify(placeOf(saved, 'mixed-kite--a')) === JSON.stringify(moved) && !/data-size/.test(saved.split('\n')[0]), (saved || '').slice(0, 300));
  // ---- (b) adapt, and whole again
  await choose('Adapt');
  const adapted = await geo();
  ok('(b) Adapt to this page: laid out at the page\'s size, another geometry', !adapted.fit && Math.abs(adapted.box[2] - adapted.page[0]) < 1 && Math.abs(adapted.box[3] - adapted.page[1]) < 1 && apart(ed, adapted) > 20, adapted);
  ok('(b) the outline says "fit": "adapt", the slide file nothing', /"fit": "adapt"/.test(await S.read('presentations/tall/presentation.json')) && !/data-size|fit/.test((await S.read('slides/mixed-kite/slide.html')).split('\n')[0]), await S.read('presentations/tall/presentation.json'));
  ok('(b) the chip says adapted', /adapted/.test(await page.locator('.ft-fit').innerText().catch(() => '')));
  const adaptedView = await viewer('tall', 0);
  ok('(b) the viewer shows it adapted too (not as it is in 16:9)', !adaptedView.fit && Math.abs(adaptedView.box[3] - adaptedView.page[1]) < 1 && apart(tall, adaptedView) > 20, adaptedView);
  await editor('tall'); await choose('Show whole');
  const again = await geo();
  ok(`(b) Show whole again: as before (off by ${apart(ed, again).toFixed(2)} px but for the thing moved)`, again.fit === 'whole' && !/"fit"/.test(await S.read('presentations/tall/presentation.json')) && again.things.filter((t, i) => i !== 2).every((t, k) => { const j = k >= 2 ? k + 1 : k; return t.every((v, n) => Math.abs(v - ed.things[j][n]) * again.box[2] <= 1); }), again);
  // ---- (d) Make it this page's size: one step
  await page.locator('.ft-fit').click(); await sleep(300); await shot('slide-size-desktop');
  await page.locator('dialog.core-ask').locator('.ws-fit-card', { hasText: 'Resize slide' }).click(); await sleep(900);
  const made = await geo(), madeText = await text();
  ok('(d) Make it this page\'s size: the slide says 1080x1350 and fills the page', /^<section[^>]* data-size="1080x1350"/.test(madeText) && !made.fit && Math.abs(made.box[3] - made.page[1]) < 1, [madeText.split('\n')[0], made]);
  ok('(d) things placed by hand kept their places', JSON.stringify(placeOf(madeText, 'mixed-kite--a')) === JSON.stringify(moved));
  ok('(d) no chip on a slide of the page\'s size', await page.locator('.ft-fit').isHidden());
  await page.keyboard.press('Escape'); await page.keyboard.press('Control+z'); await sleep(900);
  const undone = await geo(), undoneText = await text();
  ok('(d) one undo: no size said, whole again, the thing where it was put', !/data-size/.test(undoneText.split('\n')[0]) && undone.fit === 'whole' && JSON.stringify(placeOf(undoneText, 'mixed-kite--a')) === JSON.stringify(moved), [undoneText.split('\n')[0], undone.fit]);
  await page.keyboard.press('Control+s'); await sleep(700);
  await forAll();
  await sleep(1200);
  // ---- (g) a new slide in the portrait presentation says the portrait size
  await page.evaluate(() => window.SlideOutline.newSlide()); await sleep(2500);
  const fresh = await page.evaluate(() => { const d = window.SlideDeck.deck, s = d.slides[window.SlideDeck.here()]; return { file: s.file, text: window.SlideEditor.internal.text() }; });
  const freshFile = await S.read('slides/' + fresh.file);
  const freshGeo = await geo();
  ok('(g) a new slide in the portrait presentation: data-size="1080x1350" in the editor and in its file, filling the page', /^<section[^>]* data-size="1080x1350"/.test(fresh.text) && /^<section[^>]* data-size="1080x1350"/.test(freshFile || '') && !freshGeo.fit && Math.abs(freshGeo.box[3] - freshGeo.page[1]) < 1, [fresh.file, fresh.text.split('\n')[0], (freshFile || '').split('\n')[0]]);
  // ---- (h) the legacy slide: told its size when saved, and when a 16:9 presentation takes it
  ok('(h) legacy: its file says no size yet', !/data-size/.test((await S.read('slides/old-pine/slide.html')).split('\n')[0]));
  const add = await S.post('/api/add-reference', { deck: 'wide', name: 'wide', slide: 'old-pine/slide.html' });
  const pinned = await S.read('slides/old-pine/slide.html');
  ok('(h) legacy: reused in a 16:9 presentation, the file is told the size it had (1080x1350), nothing else changed', add.status === 200 && pinned === fs.readFileSync(FIXTURES + '/fit/slides/old-pine/slide.html', 'utf8').replace('data-name="Legacy tall"', 'data-name="Legacy tall" data-size="1080x1350"'), [add, (pinned || '').split('\n')[0]]);
  const inWide = await viewer('wide', 3), inTall = await viewer('tall', 2);
  ok(`(h) legacy: whole in the 16:9 presentation with bands at its sides, as in the portrait one (off by ${apart(inTall, inWide).toFixed(2)} px)`, inWide.fit === 'whole' && centred(inWide) && inWide.box[0] > 20 && apart(inTall, inWide) <= 1 && !inTall.fit, inWide);
  // a 16:9 presentation's page changed: its own slide with no size is told 16:9 and stays as made
  const set = await S.post('/api/settings', { deck: 'wide', set: { size: '4:3' } });
  const oak = await S.read('slides/plain-oak/slide.html');
  ok('a page size changed: the presentation\'s slide is told the size it had (16:9), not laid out anew', set.status === 200 && /^<section[^>]* data-size="16:9"/.test(oak || ''), [set, (oak || '').split('\n')[0]]);
  const oak43 = await viewer('wide', 2);
  ok(`… and is whole on the 4:3 page (off by ${apart(plain, oak43).toFixed(2)} px)`, oak43.fit === 'whole' && centred(oak43) && apart(plain, oak43) <= 1, oak43);
  const all = await S.post('/api/slides-size', { deck: 'wide' });
  ok('Also make the presentation\'s own slides this size: plain-oak and big-hd changed, the two others shown elsewhere left', all.status === 200 && all.json.changed === 2 && all.json.left === 2 && /data-size="4:3"/.test(await S.read('slides/plain-oak/slide.html')), all);
  await S.post('/api/settings', { deck: 'wide', set: { size: null } });
  // ---- the review pictures: the editor and the viewer at three sizes, the dialogs
  for (const [name, w, h] of [['desktop', 1300, 800], ['tablet', 820, 1100], ['phone', 412, 915]]) {
    await page.setViewportSize({ width: w, height: h });
    const v = await viewer('tall', 0);
    ok(`${name} ${w}×${h}: the viewer shows it whole, things in place (off by ${apart(wide, v).toFixed(2)} px but for the thing moved)`, v.fit === 'whole' && centred(v) && v.things.filter((t, i) => i !== 2).every((t, k) => { const j = k >= 2 ? k + 1 : k; return t.every((x, n) => Math.abs(x - wide.things[j][n]) * v.box[2] <= 1); }), v);
    await shot('viewer-' + name);
    const e = await editor('tall');
    ok(`${name}: the editor shows it whole`, e.fit === 'whole' && centred(e) && e.things.filter((t, i) => i !== 2).every((t, k) => { const j = k >= 2 ? k + 1 : k; return t.every((x, n) => Math.abs(x - wide.things[j][n]) * e.box[2] <= 1); }), e);
    await shot('editor-' + name);
    if (name !== 'desktop') {
      if (await page.locator('.ft-fit').isVisible()) await page.locator('.ft-fit').click(); else await page.evaluate(() => { window.SlideWorkspace.slideFit(); });
      await sleep(400); ok(`${name}: Slide size opens`, await page.locator('dialog.core-ask').locator('.ws-fit-card', { hasText: 'Adapt' }).isVisible()); await shot('slide-size-' + name); await page.keyboard.press('Escape');
    }
    const opened = await page.evaluate(() => { try { window.SlideMenubar.open('File'); return true; } catch (e) { return false; } });
    await sleep(300);
    const item = page.getByText('Page size…', { exact: true }).first();
    if (opened && await item.isVisible().catch(() => false)) { await item.click(); await sleep(400); ok(`${name}: Page size offers the pages by name`, await page.locator('.ws-size-choice').count() === 8); await shot('page-size-' + name); }
    else console.log(`    (${name}: no File menu to open Page size from)`);
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  }
  // (New slide asks for the comments of the slide's name while it is being made, new-<id>/slide.html, and gets 404: so in a 16:9 presentation too, not this work's)
  const known = (x) => /api\/comments\?slide=new-/.test(x), bad = S.bad.filter((x) => !known(x)), errs = S.errors.filter((x, i) => !(/status of 404/.test(x) && S.bad.length - bad.length > 0 && S.errors.filter((y) => /status of 404/.test(y)).length <= S.bad.length - bad.length + bad.filter((y) => y.startsWith('404')).length && !bad.some((y) => y.startsWith('404'))));
  ok('(i) no console errors (but the 404 below)', !errs.length, errs);
  ok(`(i) no answers of 400 or more (but 410 pictures, and ${S.bad.length - bad.length} × 404 for a new slide's comments)`, !bad.length, bad);
} catch (e) { ok('the check ran to its end', false, String(e.stack || e).slice(0, 1200)); }
await S.close();
done();
