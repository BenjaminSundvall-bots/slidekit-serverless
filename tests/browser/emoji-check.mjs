// emoji-check: the emoji popup (typed ":", the list, the keys, the phone's keyboard) and a pasted address made a
// link, in the editor with real keys; desktop and Pixel 7.   node tests/browser/emoji-check.mjs [desktop|"Pixel 7"]
import { serve, launch, startHere, shot as snap, tally, VIEW, devices, words } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const T = tally('emoji', KNOWN);
const check = (name, good, detail) => T.ok(name, good, detail === undefined ? '' : detail);
const { BASE, stop } = await serve();

async function run(browser, name, options) {
  console.log(`\n== ${name}`);
  const phone = name !== 'desktop';
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  const errors = [], bad = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 410/.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errors.push('pageerror ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400 && !(r.status() === 410 && /thumbnails|pictures/.test(r.url()))) bad.push(r.status() + ' ' + r.url()); });
  const wait = (ms) => page.waitForTimeout(ms);
  const type = (text) => page.keyboard.type(text, { delay: 35 });
  const key = (k) => page.keyboard.press(k);

  await startHere(page, BASE);
  await wait(1500);
  await page.evaluate(async () => (await fetch('api/tutorial', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).text());
  const talks = JSON.parse(await page.evaluate(async () => (await fetch('api/presentations')).text())).presentations;
  const talk = talks.find((t) => t.name === 'tutorial');
  const openEditor = async () => {
    await page.goto(BASE + 'editor/?talk=tutorial');
    await page.waitForFunction(() => window.SlideEditor && window.SlideEmoji && window.SlideSmartPaste && document.documentElement.classList.contains('deck-ready') && document.documentElement.classList.contains('editing'), null, { timeout: 90000 });
    await wait(1200);
  };
  await openEditor();

  // ---- helpers in the page
  const pop = () => page.evaluate(() => {
    const box = document.querySelector('.em-pop');
    if (!box) return null;
    const r = box.getBoundingClientRect();
    const rows = [...box.querySelectorAll('.em-row')];
    return { rows: rows.map((row) => row.textContent), at: rows.findIndex((row) => row.classList.contains('at')), rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, rowHeight: rows[0] ? rows[0].getBoundingClientRect().height : 0, said: box.querySelector('.em-said').textContent, list: box.querySelector('.em-list').getAttribute('role'), option: rows[0] && rows[0].getAttribute('role') };
  });
  const isEditing = () => page.evaluate(() => !!SlideEditor.host.editing);
  const editingText = () => page.evaluate(() => { const e = SlideEditor.host.editing; return e ? e.live.textContent.trimEnd() : null; });
  const focusText = () => page.evaluate(() => { const a = document.activeElement; return a ? (a.value !== undefined ? a.value : a.textContent) : null; });
  const goSlide = async (i) => { await page.evaluate((n) => SlideDeck.go(n), i); await wait(500); };
  const toEnd = () => page.evaluate(() => { const live = SlideEditor.host.editing.live; live.focus(); const w = document.createTreeWalker(live, NodeFilter.SHOW_TEXT); let last = null; for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.trim()) last = n; getSelection().collapse(last, last.data.length); });
  // One click selects, a second edits; the cursor to the end of the text.
  const edit = async (selector, nth = 0) => {
    const r = await page.evaluate(([sel, n]) => { const el = [...SlideEditor.host.slideShown().querySelectorAll(sel)].filter((e) => e.getClientRects().length)[n]; if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + Math.min(b.width / 2, 40), y: b.top + b.height / 2 }; }, [selector, nth]);
    if (!r) throw new Error('no ' + selector);
    for (let n = 0; n < 3 && !(await isEditing()); n += 1) {
      if (phone) await page.touchscreen.tap(r.x, r.y); else await page.mouse.click(r.x, r.y);
      await wait(500);
    }
    if (!(await isEditing())) throw new Error('not editing ' + selector);
    await toEnd();
    await wait(100);
  };
  const stop = async () => { for (let n = 0; n < 3 && (await isEditing()); n += 1) { await key('Escape'); await wait(250); } };
  const caretLine = () => page.evaluate(() => { const s = getSelection(); if (!s.rangeCount) return null; const r = s.getRangeAt(0).cloneRange(); const n = s.focusNode; if (n.nodeType === 3 && s.focusOffset > 0) r.setStart(n, s.focusOffset - 1); const b = [...r.getClientRects()].pop() || r.getBoundingClientRect(); return { left: b.left, top: b.top, right: b.right, bottom: b.bottom }; });
  const placed = async (label) => {
    const p = await pop(), line = await caretLine();
    const view = await page.evaluate(() => { const v = window.visualViewport; return { top: v.offsetTop, left: v.offsetLeft, right: v.offsetLeft + v.width, bottom: v.offsetTop + v.height }; });
    const inside = p && p.rect.left >= view.left - 0.5 && p.rect.top >= view.top - 0.5 && p.rect.right <= view.right + 0.5 && p.rect.bottom <= view.bottom + 0.5;
    const apart = p && line && (p.rect.top >= line.bottom - 0.5 || p.rect.bottom <= line.top + 0.5);
    check(`${label}: the popup is inside the part of the window seen`, !!inside, p && { pop: p.rect, view });
    check(`${label}: it does not cover the line being typed`, !!apart, p && line && { popTop: Math.round(p.rect.top), popBottom: Math.round(p.rect.bottom), lineTop: Math.round(line.top), lineBottom: Math.round(line.bottom) });
  };
  const paste = (text) => page.evaluate((t) => { const d = new DataTransfer(); d.setData('text/plain', t); const e = SlideEditor.host.editing; (e ? document.activeElement : document.body).dispatchEvent(SlideCore.pasteEvent(d)); }, text);
  const prefer = async (set) => { await page.evaluate((s) => SlideCore.post('/api/preferences', { set: s }).then(() => SlideCore.prefsChanged()), set); await wait(600); };
  const sourceOf = (file) => page.evaluate(async (f) => { const r = await fetch('/slides/' + f, { cache: 'no-store' }); return r.ok ? r.text() : 'HTTP ' + r.status; }, file);
  const fileNow = () => page.evaluate(() => SlideEditor.state().file);
  const saved = async () => { await page.waitForFunction(() => !SlideEditor.state().dirty, null, { timeout: 15000 }).catch(() => {}); await wait(400); };

  // ================================================================ emoji
  console.log('-- emoji: a slide\'s body text (a list item)');
  await goSlide(1);
  await edit('li');
  const before = await editingText();
  await type(' :t');
  await wait(250);
  check('":t" opens nothing', (await pop()) === null);
  await type('a');
  await wait(400);
  let p = await pop();
  check('":ta" opens the list', !!p && p.rows.length > 0 && p.rows.length <= 8, p && p.rows);
  check('its first row is chosen; listbox and options; a polite line says so', !!p && p.at === 0 && p.list === 'listbox' && p.option === 'option' && /emojis?, .+ chosen/.test(p.said), p && p.said);
  check(`rows are ${phone ? 'at least 44 px (touch)' : 'at least 28 px'}`, !!p && p.rowHeight >= (phone ? 44 : 28), p && p.rowHeight);
  await placed('at 100 %');
  const again = async () => { if (await pop()) return; if (!(await isEditing())) await edit('li'); await key('Backspace'); await type('a'); await wait(400); };
  if (!phone) {
    // The review pictures: one run, the window resized between shots.
    for (const [file, w, h] of [['desktop-light.png', 1300, 800], ['tablet-light.png', 820, 1100], ['phone-light.png', 412, 915]]) {
      await page.setViewportSize({ width: w, height: h });
      await wait(700);
      await again(); // (the layout changed under the text: typed again where it closed)
      await placed(`${w}×${h}`);
      await snap(page, `${file}`.replace(/\.png$/, ''));
    }
    await page.setViewportSize({ width: 1300, height: 800 });
    await wait(700);
    await again();
  }
  // (a fresh start after the pictures: the typed ":ta" taken out, the text clicked into again)
  await key('Escape');
  for (let n = 0; n < 4; n += 1) await key('Backspace');
  await stop();
  await edit('li');
  check('(the text is as it was before the pictures)', (await editingText()) === before, { before, now: await editingText() });
  await type(' :ta');
  await wait(400);
  p = await pop();
  const third = p.rows[2];
  await key('ArrowDown'); await key('ArrowDown');
  check('↓ ↓ chooses the third row', (await pop()).at === 2);
  await key('ArrowUp'); await key('ArrowUp'); await key('ArrowUp');
  check('↑ past the first wraps to the last', (await pop()).at === p.rows.length - 1);
  await key('ArrowDown'); await key('ArrowDown'); await key('ArrowDown');
  await key('Enter');
  await wait(300);
  let text = await editingText();
  const thirdChar = third.replace(/:.*$/, '');
  check('Enter inserts the third, the typed ":ta" gone, no popup left, still editing', text === before + ' ' + thirdChar && (await pop()) === null, { text: text && text.slice(-12), third });
  await key('Control+z');
  await wait(600);
  text = await editingText();
  check('Ctrl+Z brings back the typed ":ta"', text === before + ' :ta', text && text.slice(-12));
  await key('Control+z'); await wait(500);
  if (!(await isEditing())) await edit('li');
  await toEnd();
  const base = await editingText();
  await type(' :fire');
  await wait(350);
  p = await pop();
  await key('Tab');
  await wait(300);
  text = await editingText();
  check('Tab inserts the chosen one', !!p && text === base + ' ' + p.rows[0].replace(/:.*$/, '') && /🔥/.test(text), text && text.slice(-8));
  await type(' :smi');
  await wait(350);
  p = await pop();
  const row = await page.evaluate(() => { const b = document.querySelectorAll('.em-row')[1].getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
  if (phone) await page.touchscreen.tap(row.x, row.y); else await page.mouse.click(row.x, row.y);
  await wait(350);
  text = await editingText();
  check('a click on a row inserts it and the text keeps the focus', text !== null && text.endsWith(' ' + p.rows[1].replace(/:.*$/, '')) && (await page.evaluate(() => document.activeElement === SlideEditor.host.editing.live)) && (await pop()) === null, text && text.slice(-8));
  await type(' :tada:');
  await wait(350);
  text = await editingText();
  check('":tada:" typed whole becomes 🎉, no popup left', text.endsWith(' 🎉') && (await pop()) === null, text.slice(-8));
  await key('Backspace');
  await wait(250);
  text = await editingText();
  check('Backspace straight after it brings ":tada:" back (no popup)', text.endsWith(' :tada:') && (await pop()) === null, text.slice(-10));
  await type(' :notaname:');
  await wait(300);
  text = await editingText();
  check('":notaname:" stays as typed', /\s:notaname:$/.test(text) && (await pop()) === null, JSON.stringify(text.slice(-20)));
  for (const s of [' 10:30', ' Note:ta', ' http://ta']) {
    await type(s);
    await wait(300);
    check(`"${s.trim()}" opens nothing`, (await pop()) === null);
  }
  await type(' :ta');
  await wait(350);
  check('(open again)', !!(await pop()));
  await key('Escape');
  await wait(300);
  text = await editingText();
  check('Esc closes the list, keeps ":ta", and the text is still being typed in', (await pop()) === null && text !== null && text.endsWith(' :ta'), text && text.slice(-6));
  await type('d');
  await wait(300);
  check('(typing on opens it again)', !!(await pop()));
  await key('ArrowLeft');
  await wait(300);
  check('← closes it', (await pop()) === null);
  await key('End');
  await key('Backspace'); await type('d'); await wait(300);
  await type(' ');
  await wait(300);
  check('a space closes it', (await pop()) === null);
  if (!phone) {
    console.log('-- the first rows for sample queries');
    for (const q of ['ta', 'smi', 'hea', '+1', 'thumb', 'fire', 'rock']) {
      await type(' :' + q);
      await wait(350);
      const got = await pop();
      console.log(`   :${q}  →  ${got ? got.rows.join('  ') : '(nothing)'}`);
      check(`":${q}" lists emojis`, !!got && got.rows.length > 0);
      await key('Escape');
      for (let n = 0; n < q.length + 2; n += 1) await key('Backspace');
    }
  }
  const file1 = await fileNow();
  await stop();
  await saved();
  let src = await sourceOf(file1);
  check('the saved slide.html holds the emoji as a character, not an entity', /🔥/.test(src) && !/&#x?1F525|&#128293/i.test(src), src.slice(0, 4) === 'HTTP' ? src : undefined);

  console.log('-- emoji: a title');
  await edit('h2');
  const title = await editingText();
  await type(' :rocket');
  await wait(350);
  p = await pop();
  check('the list opens in a title', !!p && /🚀/.test(p.rows[0]), p && p.rows.slice(0, 3));
  await placed('title');
  await key('Enter');
  await wait(300);
  check('and inserts there', (await editingText()) === title + ' 🚀');
  await stop();
  await saved();

  if (!phone) {
    console.log('-- emoji: at another slide zoom');
    const w0 = await page.evaluate(() => Math.round(SlideEditor.host.slideShown().getBoundingClientRect().width));
    await page.evaluate(() => SlideZoom.zoomTo(SlideZoom.state().scale * 1.3));
    await wait(600);
    const w1 = await page.evaluate(() => Math.round(SlideEditor.host.slideShown().getBoundingClientRect().width));
    await edit('li', 0);
    await type(' :hea');
    await wait(400);
    p = await pop();
    check('the list opens with the slide zoomed', !!p && w1 > w0, { slideWidth: [w0, w1] });
    await placed('zoomed');
    await key('Escape');
    for (let n = 0; n < 5; n += 1) await key('Backspace');
    await stop();
    await page.evaluate(() => SlideZoom.fit());
    await wait(500);

    console.log('-- emoji: the editor\'s own zoom (ui.scale 1.25)');
    await prefer({ 'ui.scale': 1.25 });
    await edit('li', 0);
    await type(' :hea');
    await wait(400);
    check('the list opens', !!(await pop()));
    await placed('ui.scale 1.25');
    await key('Escape');
    for (let n = 0; n < 5; n += 1) await key('Backspace');
    await stop();
    await prefer({ 'ui.scale': 1 });

    console.log('-- emoji: inline code and a code block');
    await goSlide(2);
    const sel = await page.evaluate(() => (SlideEditor.host.slideShown().querySelector('li code') ? 'li' : SlideEditor.host.slideShown().querySelector('p code') ? 'p' : null));
    if (sel) {
      const n = await page.evaluate((s) => [...SlideEditor.host.slideShown().querySelectorAll(s)].filter((e) => e.getClientRects().length).findIndex((e) => e.querySelector('code')), sel);
      await edit(sel, n);
      await page.evaluate(() => { const code = SlideEditor.host.editing.live.querySelector('code'); const t = code.firstChild; getSelection().collapse(t, t.data.length); });
      await type(' :ta');
      await wait(350);
      const inCode = await page.evaluate(() => { const n = getSelection().focusNode; return !!(n.nodeType === 1 ? n : n.parentElement).closest('code'); });
      check('inside inline code nothing opens', inCode && (await pop()) === null, { inCode });
      for (let k = 0; k < 4; k += 1) await key('Backspace');
      await stop();
    } else check('inline code found on the slide', false);
    await goSlide(6);
    const pre = await page.evaluate(() => { const el = SlideEditor.host.slideShown().querySelector('pre code'); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.left + 30, y: b.top + 12 }; });
    if (pre) {
      for (let n = 0; n < 3 && !(await isEditing()); n += 1) { await page.mouse.click(pre.x, pre.y); await wait(500); }
      const coding = await page.evaluate(() => !!(SlideEditor.host.editing && SlideEditor.host.editing.code));
      await type(' :ta');
      await wait(350);
      check('inside a code block nothing opens', coding && (await pop()) === null, { coding });
      for (let k = 0; k < 4; k += 1) await key('Backspace');
      await stop();
    } else check('a code block found', false);
    await saved();

    console.log('-- emoji: a table cell');
    await goSlide(1);
    await page.evaluate(() => { const t = document.createElement('table'); t.className = 'deck-table'; t.innerHTML = '<tbody><tr><td>one</td><td>two</td></tr><tr><td>three</td><td>four</td></tr></tbody>'; SlideEditor.host.insert(t); });
    await wait(900);
    const cell = await page.evaluate(() => { const td = SlideEditor.host.slideShown().querySelector('table td'); if (!td) return null; const b = td.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; });
    if (cell) {
      for (let n = 0; n < 4 && !(await isEditing()); n += 1) { await page.mouse.click(cell.x, cell.y); await wait(450); }
      await key('End');
      await type(' :star');
      await wait(350);
      p = await pop();
      check('the list opens in a table cell', !!p && /⭐/.test(p.rows.join()), p && p.rows.slice(0, 3));
      await key('Tab');
      await wait(300);
      text = await editingText();
      check('Tab inserts (and does not go to the next cell)', text !== null && /⭐$/.test(text), text);
      await stop();
      await saved();
    } else check('a table cell found', false);
    await stop();

    console.log('-- emoji: the speaker notes');
    await goSlide(3);
    const notes = page.locator('.notes-area').first();
    await notes.click();
    await wait(400);
    await key('Control+End');
    await type(' :ta');
    await wait(400);
    p = await pop();
    check('the list opens in the speaker notes', !!p && p.rows.length > 0, p && p.rows.slice(0, 3));
    await placed('speaker notes');
    await key('Escape');
    await wait(200);
    check('Esc closes it and the notes keep the focus', (await pop()) === null && (await page.evaluate(() => document.activeElement.classList.contains('notes-area'))));
    await type('da:');
    await wait(400);
    let notesText = await focusText();
    check('":tada:" in the speaker notes becomes 🎉', /🎉$/.test(notesText.trimEnd()), notesText.slice(-10));
    await key('Control+z');
    await wait(300);
    notesText = await focusText();
    check('Ctrl+Z there takes the emoji away again', !/🎉/.test(notesText), notesText.slice(-10));
    await type(' :wave');
    await wait(350);
    await key('Enter');
    await wait(300);
    notesText = await focusText();
    check('Enter inserts in the speaker notes (no new line)', /👋$/.test(notesText), notesText.slice(-10));
    const file3 = await fileNow();
    await key('Escape');
    await wait(1500);
    await saved();
    src = await sourceOf(file3);
    check('the saved file\'s speaker notes hold the character', /<aside class="notes"[\s\S]*👋/.test(src));

    console.log('-- emoji: the slide notes');
    await page.evaluate(() => SlideEditor.host.setFocus && SlideEditor.host.setFocus('handout'));
    await wait(600);
    const hd = page.locator('.hd-text').nth(3);
    if (await hd.count()) {
      await hd.scrollIntoViewIfNeeded();
      await hd.click();
      await wait(700);
      await key('Control+End');
      await type(' :bulb');
      await wait(400);
      p = await pop();
      check('the list opens in the slide notes', !!p && /💡/.test(p.rows[0]), p && p.rows.slice(0, 3));
      await placed('slide notes');
      await key('Tab');
      await wait(300);
      const hdText = await focusText();
      check('Tab inserts there', /💡$/.test(hdText.trimEnd()), hdText.slice(-10));
      await key('Escape');
      await wait(1200);
      await saved();
      src = await sourceOf(file3);
      check('the saved file\'s slide notes hold the character', /lecture-notes[\s\S]*💡/.test(src));
    } else check('the slide notes found', false);
    await page.evaluate(() => SlideEditor.host.setFocus && SlideEditor.host.setFocus('slide'));
    await wait(500);

    console.log('-- emoji: the preference off');
    await prefer({ 'editor.emoji.names': false });
    await goSlide(1);
    await edit('li');
    await type(' :ta');
    await wait(350);
    check('with the preference off nothing opens', (await pop()) === null);
    await type('da:');
    await wait(300);
    check('and ":tada:" stays as typed', (await editingText()).endsWith(' :tada:'));
    for (let n = 0; n < 7; n += 1) await key('Backspace');
    await stop();
    await prefer({ 'editor.emoji.names': true });
    const found = await page.evaluate(async () => { SlideCore.openPrefs(); await new Promise((r) => setTimeout(r, 1500)); const box = document.querySelector('.prefs-pop'); const f = box && box.querySelector('input[type=search]'); if (!f) return 'no search'; f.value = 'emoji'; f.dispatchEvent(new Event('input', { bubbles: true })); await new Promise((r) => setTimeout(r, 600)); return [...box.querySelectorAll('*')].filter((e) => /^Emoji names while typing/.test(e.textContent) && e.getClientRects().length).length; });
    check('Preferences\' search ("emoji") finds the row', found > 0, found);
    for (let n = 0; n < 3 && (await page.locator('.prefs-pop').count()); n += 1) { await key('Escape'); await wait(400); }
  } else {
    console.log('-- emoji: the phone\'s keyboard up (visualViewport made shorter by hand)');
    await edit('li');
    await page.evaluate(() => {
      const vv = window.visualViewport, tall = Math.round(innerHeight * 0.55);
      Object.defineProperty(vv, 'height', { configurable: true, get: () => tall });
      vv.dispatchEvent(new Event('resize'));
    });
    await wait(400);
    await type(' :hea');
    await wait(400);
    check('the list opens', !!(await pop()));
    await placed('keyboard up');
    await snap(page, `pixel7-keyboard`.replace(/\.png$/, ''));
    await key('Escape');
    for (let n = 0; n < 5; n += 1) await key('Backspace');
    await page.evaluate(() => { delete window.visualViewport.height; window.visualViewport.dispatchEvent(new Event('resize')); });
    await stop();
    await saved();
  }

  // ================================================================ reload, the viewer
  console.log('-- after a reload, and in the viewer');
  await openEditor();
  await goSlide(1);
  const shown = await page.evaluate(() => SlideEditor.host.slideShown().textContent);
  check('after a reload the emojis are still on the slide', /🔥/.test(shown) && /🚀/.test(shown));
  const viewer = await ctx.newPage();
  viewer.on('pageerror', (e) => errors.push('viewer pageerror ' + e.message));
  await viewer.goto(`${BASE}presentations/${talk.id}/?single#/1`);
  await viewer.waitForTimeout(3000);
  const seen = await viewer.evaluate(() => document.body.innerText);
  check('the viewer shows them', /🔥/.test(seen) && /🚀/.test(seen), viewer.url());
  await viewer.close();
  await wait(7000); // (the editor notices that the viewer drew pictures, and reads the presentation again: before typing goes on)

  // ================================================================ a pasted address
  console.log('-- a pasted address (a paste event carrying the text, dispatched in the page)');
  const linksIn = () => page.evaluate(() => { const e = SlideEditor.host.editing; return e ? [...e.live.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent, a.attributes.length]) : null; });
  await goSlide(4);
  await edit('li');
  const t0 = await editingText();
  await type(' see ');
  await paste('https://example.org/a?b=1');
  await wait(400);
  let links = await linksIn();
  check('pasted with nothing selected: a link whose words are the address, a bare <a href>', !!links && links.some((l) => l[0] === 'https://example.org/a?b=1' && l[1] === 'https://example.org/a?b=1' && l[2] === 1), links);
  await type(' after');
  await wait(300);
  links = await linksIn();
  text = await editingText();
  check('typing on is outside the link', links.some((l) => l[1] === 'https://example.org/a?b=1') && /https:\/\/example\.org\/a\?b=1\safter$/.test(text), { links, tail: text.slice(-40) });
  await key('Control+z'); await wait(600);
  await key('Control+z'); await wait(600);
  text = await editingText();
  links = await linksIn();
  check('Ctrl+Z (the typing after, then the paste) gives the text before the paste', text === t0 + ' see' && !!links && links.every((l) => l[0] !== 'https://example.org/a?b=1'), { text: text && text.slice(-20), links });
  if (!(await isEditing())) await edit('li');
  await toEnd();
  await type(' these words');
  await key('Shift+Control+ArrowLeft'); await key('Shift+Control+ArrowLeft');
  const chosen = await page.evaluate(() => getSelection().toString());
  await paste('https://example.org/a?b=1');
  await wait(400);
  links = await linksIn();
  check('pasted on selected words: those words are the link', chosen === 'these words' && !!links && links.some((l) => l[0] === 'https://example.org/a?b=1' && l[1] === 'these words'), { chosen, links });
  await type('!');
  await wait(300);
  links = await linksIn();
  check('and typing on is outside it', links.some((l) => l[1] === 'these words') && (await editingText()).endsWith('these words!'), links);
  await key('Control+z'); await wait(600);
  await key('Control+z'); await wait(600);
  links = await linksIn();
  text = await editingText();
  check('Ctrl+Z takes the link off the words', !!links && !links.some((l) => l[1] === 'these words') && /these words$/.test(text), { links, tail: text && text.slice(-16) });
  if (!(await isEditing())) await edit('li');
  await toEnd();
  const count = async () => ((await linksIn()) || []).length;
  let n0 = await count();
  await type(' ');
  await paste('see https://example.org now');
  await wait(300);
  check('"see https://example.org now" pastes as plain text', (await count()) === n0 && (await editingText()).endsWith('see https://example.org now'));
  await type(' ');
  await paste('javascript:alert(1)');
  await wait(300);
  check('"javascript:alert(1)" pastes as text', (await count()) === n0 && (await editingText()).endsWith('javascript:alert(1)'));
  await type(' ');
  await paste('www.example.org');
  await wait(300);
  links = await linksIn();
  check('"www.example.org" becomes an https link', links.some((l) => l[0] === 'https://www.example.org' && l[1] === 'www.example.org'), links);
  await type(' ');
  await paste('anna@example.org');
  await wait(300);
  links = await linksIn();
  check('a bare e-mail address becomes a mailto: link', links.some((l) => l[0] === 'mailto:anna@example.org'), links);
  await type(' ');
  await paste('https://example.org/picture.png');
  await wait(600);
  links = await linksIn();
  console.log('   a picture address while typing →', JSON.stringify(links && links.filter((l) => /picture/.test(l[0]))), '(before: bare text)');
  await type(' ');
  await paste('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  await wait(600);
  links = await linksIn();
  if (!links) console.log('   NOT EDITING', await page.evaluate(() => [...document.querySelectorAll('[class*=toast]')].map((t) => t.textContent).join(' / ')));
  console.log('   a YouTube address while typing →', JSON.stringify(links && links.filter((l) => /youtube/.test(l[0]))), '(before: bare text)');
  n0 = await count();
  await type(' ');
  // (the real clipboard and the real keys here: the browser fires the paste itself)
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate(() => navigator.clipboard.writeText('https://plain.example.org/'));
  await key('Control+Shift+V');
  await wait(600);
  check('Ctrl+Shift+V pastes the bare address, no link', (await count()) === n0 && /https:\/\/plain\.example\.org\/$/.test(await editingText()), (await editingText()).slice(-30));
  await wait(1600);
  await type(' ');
  await page.evaluate(() => navigator.clipboard.writeText('https://real.example.org/'));
  await key('Control+V');
  await wait(600);
  links = await linksIn();
  check('Ctrl+V with the real clipboard makes the link', !!links && links.some((l) => l[0] === 'https://real.example.org/'), links && links.slice(-1));
  const file4 = await fileNow();
  await stop();
  await saved();
  src = await sourceOf(file4);
  check('the saved slide.html holds the <a href>', /<a href="https:\/\/www\.example\.org">www\.example\.org<\/a>/.test(src));
  if (!phone) {
    await snap(page, `link-inline`.replace(/\.png$/, ''));
    await goSlide(6);
    const pre = await page.evaluate(() => { const el = SlideEditor.host.slideShown().querySelector('pre code'); const b = el.getBoundingClientRect(); return { x: b.left + 30, y: b.top + 12 }; });
    for (let n = 0; n < 3 && !(await isEditing()); n += 1) { await page.mouse.click(pre.x, pre.y); await wait(500); }
    await paste('https://example.org/code');
    await wait(400);
    const codeLinks = await page.evaluate(() => { const e = SlideEditor.host.editing; return e ? { code: !!e.code, a: e.live.querySelectorAll('a').length, has: e.live.textContent.includes('https://example.org/code') } : null; });
    check('inside a code block the address pastes as text', !!codeLinks && codeLinks.code && codeLinks.a === 0 && codeLinks.has, codeLinks);
    await key('Control+z'); await wait(400);
    await stop();
    await saved();
  }
  await goSlide(5);
  await stop();
  await page.evaluate(() => { if (SlideEditor.host.selected) SlideEditor.host.select(null); });
  const things = () => page.evaluate(() => SlideEditor.host.slideShown().querySelectorAll('.el').length);
  const nThings = await things();
  const steps0 = await page.evaluate(() => SlideEditor.state().steps);
  await paste('https://example.org/a?b=1');
  await wait(1200);
  const made = await page.evaluate(() => { const s = SlideEditor.host.selected; const a = s && s.querySelector('a'); return s ? { cls: s.className, html: s.innerHTML.trim(), href: a && a.getAttribute('href'), editing: !!SlideEditor.host.editing } : null; });
  check('pasted with nothing being typed: a new text box holding the link, selected', (await things()) === nThings + 1 && !!made && made.href === 'https://example.org/a?b=1' && /el-text/.test(made.cls) && !made.editing, made);
  const steps = (await page.evaluate(() => SlideEditor.state().steps)) - steps0;
  console.log('   steps recorded by that paste:', steps);
  if (!phone) await snap(page, `link-box`.replace(/\.png$/, ''));
  await saved();
  const file5 = await fileNow();
  src = await sourceOf(file5);
  check('the saved slide.html holds the new box\'s <a href>', /<a href="https:\/\/example\.org\/a\?b=1">https:\/\/example\.org\/a\?b=1<\/a>/.test(src), (/<a href="https:\/\/example[^>]*>[^<]*<\/a>/.exec(src) || [])[0]);
  const viewer2 = await ctx.newPage();
  await viewer2.goto(`${BASE}presentations/${talk.id}/?single#/5`);
  await viewer2.waitForTimeout(3000);
  const a = await viewer2.evaluate(() => { const x = [...document.querySelectorAll('.reveal a')].find((y) => y.getAttribute('href') === 'https://example.org/a?b=1'); return x ? { href: x.href, target: x.target, rel: x.rel } : null; });
  check('the viewer shows a working link (a bare <a href>, as the Link tool\'s are)', !!a && a.href === 'https://example.org/a?b=1', a);
  await viewer2.close();
  await wait(7000);
  for (let n = 0; n < steps; n += 1) { await key('Control+z'); await wait(700); }
  check(`Ctrl+Z${steps > 1 ? ' ×' + steps : ''} takes the new box away`, (await things()) === nThings, await things());
  await saved();
  await paste('see https://example.org now');
  await wait(900);
  const plain = await page.evaluate(() => { const s = SlideEditor.host.selected; return s ? { a: s.querySelectorAll('a').length, text: s.textContent.trim() } : null; });
  check('"see https://example.org now" on the slide: a plain text box as before', !!plain && plain.a === 0 && plain.text === 'see https://example.org now', plain);
  await key('Control+z'); await wait(600); await key('Control+z'); await wait(600);
  await paste('javascript:alert(1)');
  await wait(900);
  const js = await page.evaluate(() => { const s = SlideEditor.host.selected; return s ? { a: s.querySelectorAll('a').length, text: s.textContent.trim() } : null; });
  check('"javascript:alert(1)" on the slide: plain text', !!js && js.a === 0 && js.text === 'javascript:alert(1)', js);
  await key('Control+z'); await wait(600); await key('Control+z'); await wait(600);
  if (!phone) {
    await paste('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    await wait(2500);
    const yt = await page.evaluate(() => { const s = SlideEditor.host.selected; return s ? s.className + ' | ' + s.innerHTML.slice(0, 120) : null; });
    console.log('   a YouTube address on the slide →', yt);
    check('a YouTube address on the slide still becomes the video', !!yt && /video|youtube/i.test(yt));
    for (let n = 0; n < 4; n += 1) { await key('Control+z'); await wait(500); }
    await paste('https://example.org/picture.png');
    await wait(3000);
    const pic = await page.evaluate(() => { const s = SlideEditor.host.selected; return (s ? s.className + ' | ' + s.innerHTML.slice(0, 120) : null) + ' | says: ' + [...document.querySelectorAll('[class*=toast]')].map((t) => t.textContent).join(' / '); });
    console.log('   a picture address on the slide →', pic);
    for (let n = 0; n < 4; n += 1) { await key('Control+z'); await wait(500); }
    await goSlide(7);
    const notes = page.locator('.notes-area').first();
    await notes.click();
    await wait(400);
    await key('Control+End');
    await type(' ');
    await page.evaluate(() => { const d = new DataTransfer(); d.setData('text/plain', 'https://example.org/notes'); document.activeElement.dispatchEvent(SlideCore.pasteEvent(d)); });
    await wait(400);
    const nl = await page.evaluate(() => [...document.activeElement.querySelectorAll('a')].map((x) => [x.getAttribute('href'), x.textContent]));
    check('pasted in the speaker notes: a link too', nl.some((l) => l[0] === 'https://example.org/notes'), nl);
    await key('Control+z'); await wait(300);
    await key('Escape');
    await wait(1200);
  }
  await saved();
  const stray = bad.filter((b) => !/example\.org|youtube|ytimg|doi\.org|fetch-picture/.test(b));
  const real = errors.filter((e) => !/Failed to load resource/.test(e));
  check('no console errors', real.length === 0, real.slice(0, 5));
  check('no answers of 400 or more (but 410 for pictures not drawn, and the fetch of the made-up picture address)', stray.length === 0, stray.slice(0, 5));
  if (bad.length) console.log('   (answers ≥ 400 seen: ' + bad.join(' ; ').slice(0, 600) + ')');
  if (errors.length) console.log('   (console errors seen: ' + errors.join(' ; ').slice(0, 600) + ')');
  await ctx.close();
}

(async () => {
  const browser = await launch();
  const only = words[0];
  for (const [name, options] of [['desktop', { viewport: { width: 1300, height: 800 }, deviceScaleFactor: 2, colorScheme: 'light' }], ['Pixel 7', { ...devices['Pixel 7'], colorScheme: 'light' }]]) {
    if (only && only !== name) continue;
    try { await run(browser, name, options); } catch (error) { check(name + ': ran to its end', false, error.stack.split('\n').slice(0, 4).join(' | ')); }
  }
  await browser.close(); stop();
  T.done();
})();
