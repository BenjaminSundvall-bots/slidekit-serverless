// qr-check: Insert → QR code… in the editor: the form, what is refused, the code on the slide read back by a reader of
// its own (qr-decode.mjs), its caption, resizing, copy and paste, the saved file, the viewer and the slide's picture,
// dark, and a phone (Pixel 7). The tool's own tutorial.
import { serve, launch, startHere, watch, shot as snap, tally, VIEW, devices } from './lib.mjs';
import { decode as readCode } from './qr-decode.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const T = tally('qr', KNOWN);
const ok = (cond, what, extra) => T.ok(what, !!cond, extra === undefined ? '' : extra);
const { BASE, stop } = await serve();
let reader = null;   // (any open page: it turns a PNG into pixels for the reader)
const decode = (png) => readCode(reader, png);
async function open(opts = {}) {
  const browser = await launch();
  const ctx = await browser.newContext(opts.context || { ...VIEW.desktop, deviceScaleFactor: 2 });
  const errors = [], bad = [];
  await watch(ctx, BASE, { errors, bad });
  const page = await ctx.newPage();
  await startHere(page, BASE);
  await page.waitForTimeout(1500);
  await page.evaluate(async () => (await fetch('api/tutorial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).text());
  const list = await page.evaluate(async () => (await fetch('api/presentations')).json());
  reader = await ctx.newPage();
  return { browser, ctx, page, errors, bad, list, watch: () => {} };
}
const LONG = 'https://example.org/a/very/long/path/that/goes/on/and/on?' + Array.from({ length: 14 }, (_, i) => `key${i}=value${i}`).join('&');
const ADDR = { short: 'https://example.org/talk', long: LONG, uni: 'https://exempel.se/smörgåsbord/överblick?hälsa=😀', mail: 'mailto:someone@example.org?subject=Hello%20there' };

async function editor(page, talk, n) {
  await page.goto(BASE + 'editor/?talk=' + talk);
  await page.waitForSelector('.tb-context', { timeout: 30000 });
  await page.waitForFunction(() => window.SlideEditor && window.SlideEditor.host && window.SlideTools && window.SlideTools.get('qr-code'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  if (n) { await page.evaluate((k) => window.Reveal.slide(k), n); await page.waitForTimeout(1200); }
}
const qrs = (page) => page.locator('body > .reveal .slides section.present .el-qr');
async function openForm(page, ui) {
  if (ui) { await page.locator('.mb-menu, [role=menubar] *').getByText('Insert', { exact: true }).first().click(); await page.getByText('QR code…', { exact: true }).first().click(); }
  else await page.evaluate(() => { window.SlideTools.get('qr-code').run(window.SlideTools.ctx()); });
  await page.waitForSelector('.tb-qr-ask');
}
async function insert(page, address, { caption = false, ui = true } = {}) {
  const before = await qrs(page).count();
  await openForm(page, ui);
  await page.fill('.tb-qr-ask input[name=qr-address]', address);
  if (caption) await page.check('.tb-qr-ask input[name=qr-caption]');
  await page.waitForTimeout(150);
  const preview = await page.locator('.tb-qr-code svg').count();
  await page.click('.tb-qr-ask button[type=submit]');
  await page.waitForFunction((n) => document.querySelectorAll('body > .reveal .slides section.present .el-qr').length === n + 1, before, { timeout: 5000 });
  await page.waitForTimeout(500);
  return preview;
}
const info = (page, k = -1) => page.evaluate((k) => { const all = [...document.querySelectorAll('body > .reveal .slides section.present .el-qr')]; const e = all.at(k); if (!e) return null; const v = e.querySelector('svg').getBoundingClientRect(), r = e.getBoundingClientRect(); const h = window.SlideEditor && window.SlideEditor.host;
  return { n: all.length, w: v.width, h: v.height, ew: r.width, eh: r.height, text: e.querySelector('figure').getAttribute('data-qr'), cap: (e.querySelector('figcaption') || {}).textContent, plate: e.querySelector('rect').getAttribute('fill'), dark: e.querySelector('path').getAttribute('fill'), len: e.outerHTML.length,
    selected: !!(h && h.selected && h.selected.matches('.el-qr')), chosen: e.classList.contains('edit-chosen') }; }, k);
const read = async (page, k = -1) => { const all = qrs(page); const n = await all.count(); return await decode(await all.nth(k < 0 ? n + k : k).locator('svg').screenshot()); };
const fileText = (page) => page.evaluate(async () => { const s = window.SlideDeck.deck.slides[window.Reveal.getIndices().h]; const r = await fetch(new URL('../slides/' + s.file.replace(/^\/?slides\//, ''), location.href)); return { status: r.status, file: s.file, text: await r.text() }; });
const pick = async (page, k = 0) => { await page.evaluate((k) => { const h = window.SlideEditor.host; h.select(h.sourceOf(document.querySelectorAll('body > .reveal .slides section.present .el-qr')[k])); }, k); await page.waitForTimeout(300); };
const toastText = async (page, re) => { let all = ''; for (let i = 0; i < 30; i++) { const t = await page.evaluate(() => { const t = document.querySelector('.edit-toast'); return t && !t.hidden ? t.textContent : ''; }); if (t && !all.includes(t)) all += ' | ' + t; if (re && re.test(all)) break; await page.waitForTimeout(50); } return all; };
const saved = async (page) => { for (let i = 0; i < 40; i++) { const st = await page.evaluate(() => window.SlideSaveStatus && window.SlideSaveStatus.state().kind); if (st === 'saved') return true; await page.waitForTimeout(250); } return false; };

(async () => {
  // ================================================================ desktop
  const s = await open(); const { page } = s; await s.ctx.grantPermissions(['clipboard-read', 'clipboard-write']); await s.ctx.route('https://example.org/**', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: 'ok' }));
  await editor(page, 'tutorial', 1);
  ok((await page.evaluate(() => window.SlideTools.problems())).length === 0, 'tools registry has no problems');
  // -- the form
  await openForm(page, true);
  ok(await page.locator('.tb-qr-code.empty').count() === 1 && await page.locator('.tb-qr-code svg').count() === 0, 'form: empty address, no preview');
  await page.click('.tb-qr-ask button[type=submit]');
  ok(/Type the address/.test(await page.locator('.tb-qr-ask .core-ask-error').textContent()), 'form: empty address refused');
  await page.fill('.tb-qr-ask input[name=qr-address]', 'www.example.org/talk');
  ok(/https:\/\//.test(await page.locator('.tb-qr-note').textContent()), 'form: bare domain offers https://');
  await page.locator('.tb-qr-note button').click();
  ok(await page.inputValue('.tb-qr-ask input[name=qr-address]') === 'https://www.example.org/talk', 'form: Add https:// adds it');
  await page.fill('.tb-qr-ask input[name=qr-address]', LONG);
  ok(/dense code/.test(await page.locator('.tb-qr-note').textContent()), 'form: long address warns', LONG.length);
  await page.fill('.tb-qr-ask input[name=qr-address]', 'x'.repeat(2400));
  ok(/Too long for a QR code/.test(await page.locator('.tb-qr-note').textContent()) && await page.locator('.tb-qr-code svg').count() === 0, 'form: over the limit says so');
  await page.click('.tb-qr-ask button[type=submit]');
  ok(await page.locator('.tb-qr-ask').count() === 1, 'form: over the limit is not inserted');
  ok(await page.locator('.tb-qr-links').count() === 0, 'form: no link shortcuts without public_url');
  await page.keyboard.press('Escape');
  ok(await page.locator('.tb-qr-ask').count() === 0 && await qrs(page).count() === 0, 'form: Esc closes, nothing inserted');
  // -- the five addresses
  const decoded = {};
  for (const [name, address] of Object.entries(ADDR)) {
    const preview = await insert(page, address);
    const i = await info(page);
    decoded[name] = await read(page);
    ok(preview === 1, `${name}: preview shown`);
    ok(i && Math.abs(i.w - i.h) < 0.5 && i.selected, `${name}: square and selected`, i);
    ok(decoded[name] === address, `${name}: decodes to the address`, { got: decoded[name], bytes: i.len });
    console.log(`     ${name}: ${address.length} chars, element ${i.len} bytes of HTML, drawn ${i.w.toFixed(0)} px`);
    if (name !== 'short') { await page.keyboard.press('Delete'); await page.waitForTimeout(400); }
  }
  ok(await qrs(page).count() === 1, 'one code left on the slide');
  // -- one undo step for an insert
  await insert(page, 'https://example.org/undo-me');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  ok(await qrs(page).count() === 1, 'insert is one undo step');
  // -- select it again, change the address by a double click
  await page.keyboard.press('Escape'); await page.waitForTimeout(200); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  ok(!(await info(page)).selected, 'Esc lets the selection go');
  await qrs(page).first().locator('svg').dblclick(); 
  await page.waitForSelector('.tb-qr-ask', { timeout: 5000 });
  ok(await page.inputValue('.tb-qr-ask input[name=qr-address]') === ADDR.short, 'double click opens the form with the address');
  await page.fill('.tb-qr-ask input[name=qr-address]', 'https://example.org/changed');
  await page.click('.tb-qr-ask button[type=submit]'); await page.waitForTimeout(700);
  ok(await read(page) === 'https://example.org/changed', 'changed address decodes');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(700);
  ok(await read(page) === ADDR.short && (await info(page)).text === ADDR.short, 'one Ctrl+Z restores the old code');
  // -- Enter opens the form
  await pick(page);
  await page.keyboard.press('Enter');
  ok(await page.waitForSelector('.tb-qr-ask', { timeout: 3000 }).then(() => true, () => false), 'Enter opens the form');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // -- the row: caption switch
  await page.locator('.tb-context [data-tool="qr-caption"]').first().click(); await page.waitForTimeout(600);
  let i = await info(page);
  ok(i.cap === 'example.org/talk' && Math.abs(i.w - i.h) < 0.5 && i.eh > i.ew + 5, 'caption switch: address under a square code', i);
  ok(await read(page) === ADDR.short, 'still decodes with the caption');
  // (a click on the caption must not start typing in it)
  await qrs(page).first().locator('figcaption').click(); await page.waitForTimeout(500);
  const typing = await page.evaluate(() => !!document.querySelector('body > .reveal [contenteditable="true"], body > .reveal [contenteditable="plaintext-only"]'));
  const formOpen = await page.locator('.tb-qr-ask').count();
  ok(!typing && formOpen === 1, 'a click on the caption opens the form: it is not typed in', { formOpen });
  if (formOpen) await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  // -- colours: a pale code warns, light on dark is refused
  await pick(page);
  await page.locator('.tb-context [data-tool="qr-dark"]').first().click(); await page.waitForTimeout(300);
  await page.locator('.cp-swatch[title="#cccccc"], .cp-swatch[aria-label="#cccccc"]').first().click();
  const t1 = await toastText(page, /May not scan/); await page.waitForTimeout(500);
  i = await info(page);
  ok(i.dark === '#cccccc' && /May not scan: too little contrast/.test(t1), 'pale code colour: used, and warned', { dark: i.dark, t1 });
  ok(/May not scan/.test(await page.locator('.tb-context [data-tool="qr-dark"]').first().getAttribute('title') || ''), 'the warning stays on the Code colour tool');
  await page.locator('.tb-context [data-tool="qr-light"]').first().click(); await page.waitForTimeout(300);
  await page.locator('.cp-swatch[title="#000000"], .cp-swatch[aria-label="#000000"]').first().click();
  const t2 = await toastText(page, /light plate/); await page.waitForTimeout(500);
  i = await info(page);
  ok(i.plate === '#ffffff' && /dark squares on a light plate/.test(t2), 'light on dark refused with the reason', { plate: i.plate, t2 });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  i = await info(page);
  ok(i.dark === '#000000' && i.cap === 'example.org/talk', 'colour change is one undo step', i);
  // a dark blue is fine
  await pick(page);
  await page.locator('.tb-context [data-tool="qr-dark"]').first().click(); await page.waitForTimeout(300);
  await page.locator('.cp-swatch[title="#0000ff"], .cp-swatch[aria-label="#0000ff"]').first().click(); await page.waitForTimeout(600);
  i = await info(page);
  ok(i.dark === '#0000ff' && await read(page) === ADDR.short, 'a blue code on white decodes', i);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(600);
  // -- resize keeps it square
  await pick(page);
  const before = await info(page);
  const hb = await page.locator('.edit-handle[data-h="se"]').first().boundingBox();
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2); await page.mouse.down();
  await page.mouse.move(hb.x + 70, hb.y + 25, { steps: 6 }); await page.mouse.up(); await page.waitForTimeout(600);
  i = await info(page);
  ok(i.w > before.w + 20 && Math.abs(i.w - i.h) < 0.5, 'corner drag resizes and keeps the code square', { before: before.w, after: [i.w, i.h] });
  ok(await read(page) === ADDR.short, 'resized code decodes');
  // -- duplicate and copy/paste
  await page.keyboard.press('Control+d'); await page.waitForTimeout(700);
  ok(await qrs(page).count() === 2 && await read(page, 1) === ADDR.short, 'duplicate: a second code that decodes');
  await page.evaluate(() => window.SlideTools.get('copy').run(window.SlideTools.ctx())); await page.waitForTimeout(300);
  await page.evaluate(() => window.SlideTools.get('paste').run(window.SlideTools.ctx())); await page.waitForTimeout(1200);
  const n3 = await qrs(page).count();
  ok(n3 === 3 && await read(page, 2) === ADDR.short, 'copy and paste: a third code that decodes', n3);
  const dlg = await page.evaluate(() => [...document.querySelectorAll('.edit-dialog')].map((d) => d.innerText.slice(0, 500)));
  if (dlg.length) { console.log('     a dialog after paste:', JSON.stringify(dlg)); await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
  if (n3 === 3) { await page.keyboard.press('Control+z'); await page.waitForTimeout(500); }
  // -- right-click menu
  await qrs(page).first().locator('svg').click({ button: 'right', position: { x: 8, y: 8 } }); await page.waitForTimeout(400);
  ok(await page.getByText('Change address…', { exact: true }).count() >= 1 && await page.getByText('Open the address', { exact: true }).count() >= 1, 'right-click: Change address… and Open the address');
  ok(await page.getByText(/^Crop|^Replace picture|^Alt text/).count() === 0, 'right-click: no picture-only tools');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  // -- Open the address opens a tab
  await pick(page);
  const popup = s.ctx.waitForEvent('page', { timeout: 4000 }).catch(() => null);
  await page.locator('.tb-context [data-tool="qr-open"]').first().click();
  const tab = await popup; ok(!!tab, 'Open the address opens a new tab'); if (tab) await tab.close();
  // -- saved file
  ok(await saved(page), 'the slide is saved');
  const f1 = await fileText(page);
  ok(f1.status === 200 && /class="el el-qr"/.test(f1.text) && /data-qr="https:\/\/example.org\/talk"/.test(f1.text) && /<svg viewBox=/.test(f1.text) && !/<script|SlideQR|onload|foreignObject/i.test(f1.text), 'saved slide.html holds data-qr and the svg, no script', { status: f1.status, file: f1.file });

  // -- reload: the same, nothing drawn again
  await editor(page, 'tutorial', 1);
  const f2 = await fileText(page);
  const dirty = await page.evaluate(() => window.SlideSaveStatus.state().kind !== 'saved');
  ok(f2.text === f1.text && !dirty && await qrs(page).count() === 2, 'reload: the file is the same and nothing is changed');
  ok(await read(page, 0) === ADDR.short, 'reload: decodes');
  // -- prefill from a link in the selected thing; public_url shortcuts (the pitch has one)
  await editor(page, 'pitch', 0);
  const meta = await page.evaluate(() => ({ url: window.SlideDeck.deck.meta.public_url, id: window.SlideDeck.deck.slides[window.Reveal.getIndices().h].id }));
  await openForm(page, true);
  ok(await page.locator('.tb-qr-links button').count() === 2, 'form: two link shortcuts with public_url');
  await page.locator('.tb-qr-links button').nth(1).click();
  ok(await page.inputValue('.tb-qr-ask input[name=qr-address]') === meta.url + '#' + meta.id, 'form: Link to this slide', meta);
  await page.locator('.tb-qr-links button').nth(0).click();
  ok(await page.inputValue('.tb-qr-ask input[name=qr-address]') === meta.url, 'form: Link to this presentation');
  await page.click('.tb-qr-ask button[type=submit]'); await page.waitForTimeout(800);
  await snap(page, 'pitch');
  ok(await read(page) === meta.url, 'the presentation link decodes', [meta.url, await info(page)]);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(500);
  // -- viewer, thumb, export (tutorial)
  await page.goto(BASE + 'presentations/tutorial/?single#/1');
  await page.waitForSelector('.reveal .slides section.present .el-qr svg', { timeout: 30000 }); await page.waitForTimeout(1500);
  const vq = page.locator('.reveal .slides section.present .el-qr svg').first();
  ok(await decode(await vq.screenshot()) === ADDR.short, 'viewer ?single shows it and it decodes');
  ok(await page.evaluate(() => !window.SlideQR && !document.querySelector('script[src*="qr.js"]')), 'viewer: the generator is not loaded');
  ok(await page.evaluate(() => !document.querySelector('.reveal .el-qr a')), 'viewer: the code is not a link');
  await page.goto(BASE + 'presentations/tutorial/?read#/1').catch(() => {});
  await page.waitForTimeout(3000);
  const rq = page.locator('.el-qr svg').first();
  ok(await rq.count() === 1 && await page.evaluate(() => !window.SlideQR), 'Read shows it without the generator');
  await page.goto(BASE + 'presentations/tutorial/?thumb=2');
  await page.waitForSelector('html.deck-ready', { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  const tq = page.locator('.el-qr svg').first();
  ok(await tq.count() === 1 && await decode(await tq.screenshot()) === ADDR.short, 'the slide as its picture is drawn (?thumb) shows it and it decodes');
  await snap(page, 'thumb');
  await page.goto(BASE);
  await page.waitForTimeout(2500);
  const exp = await page.evaluate(async () => {
    const answer = await window.SlideCore.post('/api/export', { deck: 'tutorial' });
    const r = await fetch(`api/exported?path=${encodeURIComponent(answer.copy || answer.path)}`);
    const text = await r.text();
    return { status: r.status, size: text.length, hasQr: /class="el el-qr"/.test(text) && /data-qr=(?:"|&quot;|\\")https:\/\/example.org\/talk/.test(text), svg: /QR code: https:\/\/example.org\/talk/.test(text), gen: text.includes('SlideQR'), ecc: text.includes('0, 10, 16, 26, 18, 24, 16, 18, 22'), rs: text.includes('0x11d'), file: answer.file };
  }).catch((e) => ({ error: String(e) }));
  ok(exp.status === 200 && (exp.hasQr || exp.svg) && !exp.gen && !exp.ecc, 'exported HTML holds the code and not the generator', exp);
  // -- dark theme: the plate stays light
  await editor(page, 'tutorial', 1);
  await page.evaluate(() => window.SlideMenubar.ws().setTheme({ name: 'generic-dark' })); await page.waitForTimeout(2500);
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('body > .reveal .slides section.present')).getPropertyValue('--background') + ' / ' + getComputedStyle(document.querySelector('body > .reveal')).backgroundColor);
  i = await info(page, 0);
  ok(i.plate === '#ffffff' && i.dark === '#000000' && await read(page, 0) === ADDR.short, 'dark theme: the plate stays white and it decodes', { bg, i });
  await insert(page, 'https://example.org/in-the-dark');
  ok(await read(page) === 'https://example.org/in-the-dark', 'dark theme: a new code decodes');
  await snap(page, 'dark');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(400);
  await page.evaluate(() => window.SlideMenubar.ws().setTheme({ name: 'generic' })).catch(() => {}); await page.waitForTimeout(2000);

  // ================================================================ review pictures (light), one run
  await editor(page, 'tutorial', 1);
  await pick(page, 1); await page.keyboard.press('Delete'); await page.waitForTimeout(600); // (the duplicate, which lies over the first)
  await openForm(page, true);
  await page.fill('.tb-qr-ask input[name=qr-address]', 'https://example.org/talk');
  await page.check('.tb-qr-ask input[name=qr-caption]'); await page.waitForTimeout(200);
  await snap(page, 'form');
  await page.keyboard.press('Escape'); await page.waitForTimeout(200);
  await pick(page);
  await page.evaluate(() => window.SlideTools.get('format-options').run(window.SlideTools.ctx())); await page.waitForTimeout(900);
  await pick(page); await page.waitForTimeout(400);
  await snap(page, 'desktop-light');
  await page.setViewportSize({ width: 820, height: 1100 }); await page.waitForTimeout(1200); await pick(page); await page.waitForTimeout(400);
  await snap(page, 'tablet-light');
  await page.setViewportSize({ width: 412, height: 915 }); await page.waitForTimeout(1500); await pick(page); await page.waitForTimeout(400);
  await snap(page, 'phone-light');
  console.log('desktop console errors:', JSON.stringify(s.errors.filter((e) => !/status of 410/.test(e))), 'answers >= 400 (not 410):', JSON.stringify(s.bad));
  ok(s.errors.filter((e) => !/status of 410/.test(e)).length === 0, 'desktop: no console errors');
  ok(s.bad.length === 0, 'desktop: no answers of 400 or more but 410');
  await s.browser.close();

  // ================================================================ Pixel 7
  const p = await open({ context: { ...devices['Pixel 7'] } }); const ph = p.page;
  await editor(ph, 'tutorial', 2);
  for (const [name, address] of Object.entries(ADDR)) {
    await insert(ph, address, { ui: false });
    const j = await info(ph); let got = await read(ph), how = 'as drawn';
    if (got !== address) { // (the phone's slide is small: a dense code is under 2 device px a module there; the same drawing shown larger)
      await ph.evaluate(() => { const svg = [...document.querySelectorAll('body > .reveal .slides section.present .el-qr svg')].at(-1).cloneNode(true); const box = document.createElement('div'); box.id = 'qr-big'; box.style.cssText = 'position:fixed;left:0;top:0;width:380px;height:380px;z-index:99999'; svg.style.cssText = 'width:100%;height:100%;display:block'; box.append(svg); document.body.append(box); });
      got = await decode(await ph.locator('#qr-big').screenshot()); how = 'the same drawing shown at 380 px'; await ph.evaluate(() => document.getElementById('qr-big').remove());
    }
    console.log(`     phone ${name}: drawn ${j.w.toFixed(0)} px, decoded ${how}`);
    ok(j && Math.abs(j.w - j.h) < 0.5 && j.selected && got === address, `phone ${name}: square, selected, decodes`, { j, got });
    if (name !== 'short') { await ph.evaluate(() => window.SlideTools.get('delete').run(window.SlideTools.ctx())); await ph.waitForTimeout(400); }
  }
  // the selection's tools on the phone: Address… opens the form
  await pick(ph); await ph.waitForTimeout(500); await snap(ph, 'phone-selected');
  const addr = ph.locator('[data-tool="qr-address"]:visible').first();
  ok(await addr.count() === 1, 'phone: Address… among the selection\'s tools');
  if (await addr.count()) { await addr.tap(); await ph.waitForSelector('.tb-qr-ask', { timeout: 4000 }).catch(() => {}); }
  const fb = await ph.locator('.tb-qr-ask').boundingBox().catch(() => null);
  ok(fb && fb.x >= 0 && fb.x + fb.width <= 413, 'phone: the form fits the screen', fb);
  if (fb) { await ph.fill('.tb-qr-ask input[name=qr-address]', 'https://example.org/phone'); await snap(ph, 'phone-form'); await ph.locator('.tb-qr-ask button[type=submit]').tap(); await ph.waitForTimeout(700); }
  ok(await read(ph) === 'https://example.org/phone', 'phone: changed address decodes');
  await snap(ph, 'phone-pixel7');
  ok(p.errors.filter((e) => !/status of 410/.test(e)).length === 0, 'phone: no console errors', p.errors);
  ok(p.bad.length === 0, 'phone: no answers of 400 or more but 410', p.bad);
  await p.browser.close();
  stop();
})().catch((e) => { ok(false, 'the check ran to its end', String(e && e.stack || e)); }).finally(() => T.done());
