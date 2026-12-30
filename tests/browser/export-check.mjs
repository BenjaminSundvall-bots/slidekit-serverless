// export-check: a presentation exported to one HTML file, opened from the disk with no server and no network
// (ported from the Python `export`, `viewer` and `filmthumbs` checks' file:// steps): the file is whole (no address
// of this tool in it, nothing fetched), shows every slide the presentation shows, steps, opens Read, and follows
// a link to a slide by its id.
import fs from 'node:fs';
import path from 'node:path';
import { setup, sleep, shot, tally, workdir, FIXTURES } from './lib.mjs';
// What the app is known to fail: {"the start of the step's name": "why"}.
const KNOWN = {};
const { ok, done } = tally('export', KNOWN);
const S = await setup(FIXTURES + '/talk');
const { page, BASE } = S;
try {
  const talk = await S.get('/api/talk/talk?all=1'), shownN = talk.slides.filter((s) => !s.hidden).length;
  const exp = await S.post('/api/export', { deck: 'talk', notes: 'none', copy: false });
  if (!ok('the export is made', exp.status === 200 && exp.json && !!exp.json.path, exp)) throw new Error('no export');
  const b64 = await page.evaluate(async (p) => { const bytes = new Uint8Array(await (await fetch('/tool/api/exported?path=' + encodeURIComponent(p))).arrayBuffer()); let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }, exp.json.path);
  const out = path.join(workdir('export'), 'talk.html'); fs.writeFileSync(out, Buffer.from(b64, 'base64'));
  const html = fs.readFileSync(out, 'utf8');
  ok(`the download is one HTML file (${Math.round(html.length / 1024)} kB)`, /^<!doctype html>/i.test(html) && html.length > 50000, html.slice(0, 120));
  ok('it names no address of this tool and loads no file beside it', !html.includes(BASE) && !/<script[^>]+src="(?!data:)/.test(html) && !/<link[^>]+rel="stylesheet"[^>]+href="(?!data:)/.test(html), (html.match(/<script[^>]+src="(?!data:)[^"]{0,80}|<link[^>]+rel="stylesheet"[^>]+href="(?!data:)[^"]{0,80}/g) || []).slice(0, 4));
  // from the disk: a browser of its own that has never met the tool, every request watched
  const ctx = await S.browser.newContext({ viewport: { width: 1300, height: 800 } }), asked = [], errors = [];
  await ctx.route(/^https?:/, (route) => { asked.push(route.request().url()); route.abort(); });
  const p = await ctx.newPage();
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text().slice(0, 200)); }); p.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 200)));
  const drawn = () => p.waitForFunction(() => window.Reveal && window.Reveal.isReady && window.Reveal.isReady(), null, { timeout: 30000 });
  const at = () => p.evaluate(() => window.Reveal.getIndices().h + 1);
  await p.goto('file://' + out); await drawn(); await sleep(800);
  const n = await p.evaluate(() => window.Reveal.getTotalSlides());
  ok(`opened from the disk it shows the presentation's ${shownN} slides`, n === shownN, n);
  ok('the first slide is drawn: its words, and a size', await p.evaluate(() => { const s = window.Reveal.getCurrentSlide(), r = s.getBoundingClientRect(); return s.textContent.trim().length > 3 && r.width > 300 && r.height > 150; }));
  await shot(p, 'export-from-disk');
  await p.keyboard.press('ArrowRight'); await sleep(400);
  ok('the right arrow steps to slide 2', await at() === 2, await at());
  await p.keyboard.press('End'); await sleep(400);
  ok('End goes to the last slide', await at() === shownN, await at());
  await p.goto('file://' + out + '#wide-data'); await p.reload(); await drawn(); await sleep(600);
  ok('#wide-data opens that slide (5)', await at() === 5, await at());
  await p.goto('file://' + out + '?read'); await drawn(); await sleep(1200);
  ok('?read opens Read from the disk: the contents list and the search field', await p.locator('.vw-ol-item').count() >= shownN - 1 && await p.locator('.st-search').count() === 1, [await p.locator('.vw-ol-item').count(), await p.locator('.st-search').count()]);
  await p.locator('.st-search').fill('Limits'); await sleep(400);
  ok('Read\'s search finds a slide by its words', await p.locator('.st-found li').count() >= 1, await p.locator('.st-found li').count());
  await p.locator('.st-found li').first().click(); await sleep(500);
  ok('and a click on the result goes there', /Limits/i.test(await p.evaluate(() => window.Reveal.getCurrentSlide().textContent)), await at());
  await shot(p, 'export-read');
  ok('nothing was asked of the network', !asked.length, asked.slice(0, 5));
  ok('no console errors from the file', !errors.length, errors.slice(0, 5));
  await ctx.close();
  ok('no console errors in the tool', !S.errors.length, S.errors);
  ok('no answers of 400 or more', !S.bad.length, S.bad);
} catch (e) { ok('the check ran to its end', false, String(e.stack || e)); }
await S.close();
done();
