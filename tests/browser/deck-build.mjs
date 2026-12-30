// deck-build.mjs <folder>: writes the test library deck-check.mjs walks into <folder> (made empty first): every kind
// of thing the file format holds, five presentations sharing slides (four themes, three slide sizes), a layout and a
// theme of the library's own, references, fonts. The tool's own backend (run in Node, tests/server/harness.mjs)
// then writes each presentation.json and the library's layout, so those are in the tool's own form.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const WT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = path.resolve(process.argv[2]);
const require = createRequire(WT + '/');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
// (what the tool writes into a new library)
fs.writeFileSync(OUT + '/library.json', JSON.stringify({ formatVersion: '2.0', merge_minutes: 10, media: { max_mb: 10, patterns: ['*.mp4', '*.mov', '*.m4v', '*.webm', '*.mkv', '*.avi'] } }, null, 2) + '\n');
fs.writeFileSync(OUT + '/.gitignore', ['# Drawn again when missing: the library page\'s pictures of slides.', '.cache/', '# Each slide\'s own picture: drawn again when missing, never in git.', 'slides/**/thumbnail.png', '# Each presentation\'s exported copy: made again by Export, never in git.', 'presentations/*/exports/', '# Written by ./slide export; made again from the slides.', 'exports/', '# >>> heavy media (written by slide-deck; listed in media.json)', '*.mp4', '*.mov', '*.m4v', '*.webm', '*.mkv', '*.avi', '# <<< heavy media', ''].join('\n'));
fs.writeFileSync(OUT + '/README.md', `# Slide library

Slides (a folder each, \`slides/<id>/slide.html\` with the slide's own files beside it, in folders of your own if you like) and presentations (\`presentations/<name>/presentation.json\`, naming slides by id) for slidekit.
This folder is a git repository of its own: its history is the history of the slides.
The files' format is written down in the tool's \`format/SPEC.md\`.

Videos and other files larger than the limit in \`library.json\` are NOT in git. \`media.json\` lists them
(size and sha256), so a missing or changed one is reported by \`./slide check\`, but they need a backup of their own.
`);
const w = (rel, data) => { fs.mkdirSync(path.dirname(OUT + '/' + rel), { recursive: true }); fs.writeFileSync(OUT + '/' + rel, data); };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const attr = (s) => esc(s).replace(/"/g, '&quot;');

// ---------------------------------------------------------------- the QR drawing, by the tool's own code
globalThis.window = globalThis;
require(WT + '/app/core/qr.js');
const toolQr = fs.readFileSync(WT + '/app/editor/tools/qr.js', 'utf8');
const cut = (from, to) => toolQr.slice(toolQr.indexOf(from), toolQr.indexOf(to));
const QUIET = 4, SHOWN = 44; // (as tools/qr.js says them)
// eslint-disable-next-line no-eval
const { pathOf, shownAs } = eval(`(() => { ${cut('function pathOf(code)', '/** The address as it is shown')} ${cut('function shownAs(text)', '/** The figure of a code')} return { pathOf, shownAs }; })()`);
function qr(text, { dark = '#000000', light = '#ffffff', caption = false } = {}) {
  const code = globalThis.SlideQR.make(text), side = code.size + 2 * QUIET;
  return [`<figure class="qr" data-qr="${attr(text)}"${dark !== '#000000' ? ` data-dark="${dark}"` : ''}${light !== '#ffffff' ? ` data-light="${light}"` : ''}>`,
    `  <svg viewBox="0 0 ${side} ${side}" role="img" aria-label="QR code: ${attr(text)}" shape-rendering="crispEdges">`,
    `    <rect width="${side}" height="${side}" fill="${light}"></rect>`,
    `    <path fill="${dark}" d="${pathOf(code)}"></path>`,
    '  </svg>',
    ...(caption ? [`  <figcaption>${esc(shownAs(text))}</figcaption>`] : []),
    '</figure>'];
}

// ---------------------------------------------------------------- pictures and a sound, made here
function png(width, height, pixel) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; for (let x = 0; x < width; x++) { const [r, g, b] = pixel(x, y); raw.set([r, g, b], y * (width * 3 + 1) + 1 + x * 3); } }
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const body = Buffer.concat([Buffer.from(type), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body)); return Buffer.concat([len, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
const HILLS = png(480, 300, (x, y) => {
  if ((x - 380) ** 2 + (y - 70) ** 2 < 38 ** 2) return [250, 204, 21];
  if (y > 300 - (90 + 60 * Math.abs(((x + 120) % 240) - 120) / 120)) return [22, 101, 52];
  if (y > 300 - (150 + 90 * Math.abs(((x + 40) % 320) - 160) / 160)) return [74, 222, 128];
  return y < 100 ? [186, 230, 253] : y < 180 ? [224, 242, 254] : [240, 249, 255];
});
const CHECKS = png(240, 240, (x, y) => ((Math.floor(x / 30) + Math.floor(y / 30)) % 2 ? [15, 118, 110] : [204, 251, 241]));
function wav(seconds, hz) {
  const rate = 8000, n = Math.floor(rate * seconds), buf = Buffer.alloc(44 + n);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate, 28); buf.writeUInt16LE(1, 32); buf.writeUInt16LE(8, 34); buf.write('data', 36); buf.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) { const fade = Math.min(1, i / 400, (n - i) / 400); buf[44 + i] = 128 + Math.round(70 * fade * Math.sin(2 * Math.PI * (i < n / 2 ? hz : hz * 1.5) * i / rate)); }
  return buf;
}
const ROBOT = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320" role="img" aria-label="A small robot">
  <rect width="320" height="320" rx="24" fill="#e0f2fe"/>
  <line x1="160" y1="40" x2="160" y2="78" stroke="#334155" stroke-width="8" stroke-linecap="round"/>
  <circle cx="160" cy="36" r="12" fill="#f59e0b"/>
  <rect x="80" y="78" width="160" height="110" rx="22" fill="#0f766e"/>
  <circle cx="125" cy="128" r="18" fill="#ffffff"/><circle cx="195" cy="128" r="18" fill="#ffffff"/>
  <circle cx="129" cy="130" r="8" fill="#0f172a"/><circle cx="199" cy="130" r="8" fill="#0f172a"/>
  <rect x="128" y="160" width="64" height="10" rx="5" fill="#99f6e4"/>
  <rect x="100" y="200" width="120" height="84" rx="16" fill="#334155"/>
  <rect x="58" y="206" width="30" height="64" rx="12" fill="#0f766e"/><rect x="232" y="206" width="30" height="64" rx="12" fill="#0f766e"/>
  <circle cx="160" cy="242" r="16" fill="#f59e0b"/>
</svg>
`;
const LANDSCAPE = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720" role="img" aria-label="Hills under a low sun">
  <defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1e3a8a"/><stop offset="0.6" stop-color="#f59e0b"/><stop offset="1" stop-color="#fde68a"/></linearGradient></defs>
  <rect width="1280" height="720" fill="url(#sky)"/>
  <circle cx="930" cy="400" r="90" fill="#fff7ed"/>
  <path d="M0 720 L0 470 L260 300 L470 450 L640 350 L900 520 L1090 410 L1280 500 L1280 720 Z" fill="#14532d"/>
  <path d="M0 720 L0 590 L210 500 L520 620 L800 540 L1280 640 L1280 720 Z" fill="#052e16"/>
</svg>
`;
const POSTER = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360" role="img" aria-label="A still standing in for the video">
  <rect width="640" height="360" fill="#0f172a"/>
  <rect x="40" y="40" width="560" height="280" rx="16" fill="#1e293b"/>
  <text x="320" y="190" text-anchor="middle" font-family="sans-serif" font-size="34" fill="#e2e8f0">Poster picture (poster.svg)</text>
  <text x="320" y="236" text-anchor="middle" font-family="sans-serif" font-size="22" fill="#94a3b8">shown until the video plays</text>
</svg>
`;
const SMALL = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180" role="img" aria-label="A stand-in for a slide's picture">
  <rect width="320" height="180" fill="#ffffff" stroke="#94a3b8" stroke-width="2"/>
  <rect x="20" y="18" width="150" height="16" rx="3" fill="#0f172a"/>
  <rect x="20" y="52" width="130" height="100" rx="8" fill="#e0f2fe"/><rect x="170" y="52" width="130" height="100" rx="8" fill="#bbf7d0"/>
</svg>
`;

// ---------------------------------------------------------------- writing a slide
const slides = {}; // id → folder
const at = (l, t, wd, h) => `position:absolute; left:${l}px; top:${t}px; width:${wd}px${h == null ? '' : `; height:${h}px`}`;
/** A thing: its wrapper's lines. `inner`: one line (a string) or several (an array). */
function el(type, inner, attrs = '') {
  let more = '';
  attrs = attrs.replace(/(^|\s)class="([^"]*)"/, (_all, _sp, names) => { more = ' ' + names; return ''; }).trim();
  const id = /(^|\s)id="[^"]*"/.exec(attrs);  // (the tool writes class first; an id after it)
  const open = `<div class="el el-${type}${more}"${attrs ? ' ' + attrs : ''}>`;
  return Array.isArray(inner) ? [open, ...inner.map((l) => '  ' + l), '</div>'] : [open + inner + '</div>'];
}
const text = (inner, attrs) => el('text', inner, attrs);
const h2 = (words) => text(`<h2>${words}</h2>`);
const tryIt = (words, attrs) => text(`<p class="size-s tone-muted"><b>Try:</b> ${words}</p>`, attrs);
const shape = (kind, l, t, wd, h, more = '', wrap = '') => el('shape', `<svg class="shape" data-shape="${kind}"${more ? ' ' + more : ''}></svg>`, `${wrap ? wrap + ' ' : ''}style="${at(l, t, wd, h)}"`);
const line = (kind, l, t, wd, h, more = '', wrap = '') => el('line', `<svg class="shape" data-shape="${kind}"${more ? ' ' + more : ''}></svg>`, `${wrap ? wrap + ' ' : ''}style="${at(l, t, wd, h)}"`);
const VERSIONS = { title: 'f00f', plain: '7e55', section: 'b4c5', 'two-col': 'c888', statement: '1270' };
function slide(id, folder, o) {
  const layout = o.layout || 'plain', cls = [layout === 'plain' ? '' : layout, o.cls || ''].filter(Boolean).join(' ');
  const lines = [];
  const head = `<section id="${id}"${cls ? ` class="${cls}"` : ''}${o.attrs ? ' ' + o.attrs : ''}${o.areas ? ` data-layout="${layout} ${o.version || VERSIONS[layout]}"` : ''}${o.name ? ` data-name="${attr(o.name)}"` : ''}>`;
  const put = (things, pad) => { for (const thing of things || []) for (const l of thing) lines.push(pad + l); };
  put(o.before, '  ');
  for (const [n, things, more] of o.areas || []) {
    if (!things.length) { lines.push(`  <div data-area="${n}"${more ? ' ' + more : ''}></div>`); continue; }
    lines.push(`  <div data-area="${n}"${more ? ' ' + more : ''}>`); put(things, '    '); lines.push('  </div>');
  }
  put(o.after, '  ');
  if (o.slideNotes) { lines.push('  <aside class="lecture-notes">'); for (const p of [].concat(o.slideNotes)) lines.push(`    ${/^<(ul|ol|p)\b/.test(p) ? p : `<p>${p}</p>`}`); lines.push('  </aside>'); }
  if (o.notes) { lines.push('  <aside class="notes">'); for (const p of [].concat(o.notes)) lines.push(`    <p>${p}</p>`); lines.push('  </aside>'); }
  if (o.events) { lines.push('  <aside class="events" hidden>'); for (const p of o.events) lines.push(`    <p>${p}</p>`); lines.push('  </aside>'); }
  const dir = `slides/${folder ? folder + '/' : ''}${id}`;
  w(`${dir}/slide.html`, [head, ...lines, '</section>', ''].join('\n'));
  for (const [name, data] of Object.entries(o.files || {})) w(`${dir}/${name}`, data);
  slides[id] = dir;
}
const R = String.raw;
const REPO = 'https://github.com/BenjaminSundvall-bots/slidekit-serverless';

// ================================================================ the start
slide('tidy-door', '', { layout: 'title', areas: [
  [1, [text('<h1 data-meta="title"></h1>')]],
  [2, [text('<p class="subtitle">Every slide says what it shows and what to try</p>'), text('<p data-meta="author"></p>'), text('<p data-meta="date"></p>'), text('<p data-meta="event"></p>')]]],
slideNotes: ['<b>Shows:</b> the Title layout. The title, the author, the date and the event are not typed on the slide: they are the presentation\'s own values, so this one slide is the first slide of all five presentations in this library and reads differently in each.',
  '<b>Try:</b> open Reuse test, Dark theme test, Portrait test and LiU theme test: the same slide, another title. Change the presentation\'s title or author and watch this slide follow. Edit the subtitle here and see it change in every presentation.'],
notes: 'Welcome. This slide is shared by every presentation in the library. [pause 2s] [next]' });

slide('north-thorn', '', { layout: 'two-col', cls: 'top', name: 'Contents', areas: [
  [1, [h2('Contents')]],
  [2, [text('<p class="size-xs tone-muted">Made by the tool from the sections:</p>'), el('contents', '', 'class="size-s" data-contents')]],
  [3, [text('<p class="size-xs tone-muted">Links typed by hand, each to a slide\'s id:</p>'),
    text(['<ul>', '  <li><a href="#sound-eddy">Text</a></li>', '  <li><a href="#serene-iamb">Layouts</a></li>', '  <li><a href="#quaint-carp">Media</a></li>', '  <li><a href="#ornate-marina">Data</a></li>',
      '  <li><a href="#vaulted-route">Presenting</a></li>', '  <li><a href="#useful-caster">Reuse</a></li>', '  <li><a href="#knotty-print">Edge cases</a></li>', '</ul>'], 'class="size-s"')]]],
slideNotes: ['<b>Shows:</b> a contents list (left), which the tool fills with the sections of whichever presentation shows the slide, and ordinary links to slides by id (right). The section\'s class <code>two-col top</code> starts both columns at the top.',
  '<b>Try:</b> present and click an entry on either side: it goes to that section\'s first slide. Each of those slides has a "Contents" link back here. Rename or move a section in the outline: the left list follows, the right one does not. In Reuse test and LiU theme test the same slide lists those presentations\' sections; a link on the right to a slide they lack does nothing there.'],
notes: 'Two ways to get around: the list the tool makes, and links by hand.' });

const back = text('<p class="size-xs"><a href="#north-thorn">↑ Contents</a></p>', `style="${at(1110, 34, 120)}"`);

// ================================================================ Text
slide('sound-eddy', 'Text', { name: 'Text styles', areas: [
  [1, [h2('Text styles: Heading (this line)')]],
  [2, [text(['<h1>Title</h1>', '<p class="subtitle">Subtitle</p>', '<h3>Subheading</h3>', '<h4>Small heading</h4>', '<p>Normal text, in a paragraph.</p>', '<blockquote>Quote: plain files outlive their tools.</blockquote>', '<p class="caption">Caption: eight text styles in one text box.</p>'], 'class="size-s"')]]],
after: [back, tryIt('put the cursor in a line and pick another text style.', `style="${at(760, 300, 440)}"`)],
slideNotes: ['<b>Shows:</b> the eight text styles: Title, Subtitle, Heading, Subheading, Small heading, Normal text, Quote and Caption, all in one text box under the slide\'s heading.',
  '<b>Try:</b> change a line\'s text style from the toolbar; press Enter after a heading; open the same slide under another theme (LiU theme test does not use it, so change this presentation\'s theme for a moment and change it back).'],
notes: 'Eight styles. A theme says how each looks.' });

slide('vast-pastel', 'Text', { name: 'Inline formatting', areas: [
  [1, [h2('Bold, italic and the rest')]],
  [2, [text(['<p><b>Bold</b>, <i>italic</i>, <u>underline</u>, <s>strikethrough</s>, <b><i>bold italic</i></b>, <strong>strong</strong>, <em>emphasis</em>, <code>inline code</code>, <kbd>Ctrl</kbd>+<kbd>S</kbd>.</p>',
    '<p>H<sub>2</sub>O and E = mc<sup>2</sup>; <small>small print</small>; <abbr title="For example">e.g.</abbr> an abbreviation; <q>a short quotation</q>; <time>2026-12-29</time>.</p>',
    '<p><mark>Highlight</mark>, <mark class="mark-accent">theme highlight</mark>, <mark style="background-color: #fde68a">own colour</mark>; a link to <a href="https://example.org/">example.org</a>.</p>',
    '<p><span class="size-xs">xs</span> <span class="size-s">small</span> normal <span class="size-l">large</span> <span class="size-xl">xl</span> <span class="size-xxl">xxl</span> <span style="font-size: 20px">20 px</span></p>',
    '<p><span class="tone-accent">accent</span> <span class="tone-muted">muted</span> <span class="tone-alert">alert</span> <span class="tone-ok">ok</span> <span class="tone-heading">heading</span> <span style="color: #9333ea">#9333ea</span> <span style="color: #ea580c; font-size: 40px">both</span></p>',
    '<p><span class="font-serif">Serif</span>, <span class="font-mono">mono</span>, <span class="font-heading">heading font</span>, <span style="font-family: \'Caladea\'">Caladea (this library\'s fonts/ folder)</span>, <span style="text-transform: uppercase">all caps</span>, <span style="font-variant: small-caps">Small Caps</span>.</p>'], 'class="size-s"'),
    tryIt('select words; use Bold, colour, size, Highlight, Clear formatting.')]]],
slideNotes: ['<b>Shows:</b> every inline format the file format has: bold, italic, underline, strikethrough, code, keys, subscript and superscript, small, abbreviation, short quotation, time, three kinds of highlight, a link, the five size steps and a size in px, theme colours and colours of one\'s own, the font classes, a font from the library\'s own <code>fonts/</code> folder (Caladea), capitals and small capitals.',
  '<b>Try:</b> select part of a line and switch each format on and off; undo and redo. Check that the Caladea words are drawn in a serif face of their own on a device that does not have the font installed.'],
notes: 'Everything a few words can carry.' });

slide('faint-kilt', 'Text', { layout: 'two-col', cls: 'top', name: 'Lists', areas: [
  [1, [h2('Lists')]],
  [2, [text(['<ul>', '  <li>A bullet', '    <ul>', '      <li>nested once', '        <ul>', '          <li>nested twice</li>', '        </ul>', '      </li>', '    </ul>', '  </li>',
    '  <li style="--mark: #dc2626">a red mark of its own</li>', '  <li style="list-style-type: \'→ \'">a mark typed as text</li>', '  <li style="list-style-type: none">no mark at all</li>', '</ul>'], 'class="size-s"'),
    text(['<dl>', '  <dt>Term</dt>', '  <dd>its description (a definition list)</dd>', '</dl>'], 'class="size-s"')]],
  [3, [text(['<ol>', '  <li>Numbered', '    <ol type="a">', '      <li>with letters</li>', '      <li>inside</li>', '    </ol>', '  </li>', '  <li>Second</li>', '</ol>'], 'class="size-s"'),
    text(['<ol start="7" type="I">', '  <li>Roman, from seven</li>', '  <li>eight</li>', '</ol>'], 'class="size-s"'),
    tryIt('Tab and Shift+Tab on a point; bullets to numbers.')]]],
slideNotes: ['<b>Shows:</b> bullets nested three deep, a mark in its own colour, a mark typed as text, an item without a mark, a definition list, a numbered list with letters inside, and a list numbered in roman numbers from seven.',
  '<b>Try:</b> indent and outdent points, turn bullets into numbers and back, drag the text boxes between the two columns.'],
notes: 'Lists, nested and numbered.' });

slide('rapid-wadi', 'Text', { name: 'Alignment and spacing', areas: [
  [1, [h2('Alignment and spacing')]],
  [2, [text(['<p>Left (nothing said in the file).</p>', '<p style="text-align: center">Centred.</p>', '<p style="text-align: right">Right.</p>'], 'class="size-s" data-w="fill"'),
    text('<p style="text-align: justify; line-height: 1.7" class="size-s">Justified, with a line height of 1.7: the words are spread so that both edges are straight, which only shows when a paragraph runs over several lines, as this one does.</p>', 'data-w="fill"'),
    text(['<p style="margin-left: 80px; text-indent: -40px" class="size-s">A hanging indent: the first line starts 40 px before the rest, which is indented 80 px.</p>', '<p style="margin-top: 24px; margin-bottom: 0px" class="size-s">24 px of space before this paragraph.</p>'], 'data-w="fill"'),
    tryIt('change the alignment and the line spacing.')]]],
slideNotes: ['<b>Shows:</b> left, centred, right and justified paragraphs, a line height, a hanging indent, and space before a paragraph. The text boxes are set to Fill across, so the alignment has a width to act in.',
  '<b>Try:</b> the alignment buttons and the spacing controls on each paragraph.'],
notes: 'Alignment and spacing live on the paragraph.' });

slide('floral-depot', 'Text', { name: 'Emoji and other alphabets', areas: [
  [1, [h2('Emoji 🎉 and other alphabets')]],
  [2, [text(['<p>Emoji as real characters: 😀 🚀 🧪 ✅ ❤️ 👩‍💻 🇸🇪 👍🏽</p>', '<p>Swedish: å ä ö Å Ä Ö. Räksmörgås på en öde ö.</p>', '<p>Ελληνικά, Кириллица, 日本語, 中文, 한국어, हिन्दी, ไทย</p>',
    '<p dir="rtl" lang="ar">هذا سطر يُكتب من اليمين إلى اليسار.</p>', '<p dir="rtl" lang="he">שורה זו נכתבת מימין לשמאל.</p>', '<p>Symbols: → ← ≤ ≥ ≠ ± × ÷ ° µ € £ … – — “quotes” ‘single’</p>'], 'class="size-s"'),
    tryIt('type in each line on every device; sync; compare.')]]],
after: [text('<p>縦書きの例です</p>', `data-direction="vertical" data-fill="panel" style="${at(1130, 150, 80, 330)}"`)],
slideNotes: ['<b>Shows:</b> emoji written as characters (some made of several code points: a flag, a skin tone, a joined pair), Swedish letters, seven other scripts, two right-to-left lines (Arabic and Hebrew, with <code>dir="rtl"</code>), common symbols, and at the right a text box whose lines run top to bottom (East Asian vertical writing).',
  '<b>Try:</b> edit each line, sync to another device and compare. A device without a font for a script shows boxes there; that is the device, not the file.'],
notes: 'Unicode end to end.' });

slide('merry-emblem', 'Text', { layout: 'blank', name: 'Text boxes and their look', after: [
  text('<h2>Text boxes and their look</h2>', `style="${at(64, 70, 900)}"`), back,
  text('<p>Fill: panel, padding m</p>', `data-fill="panel" data-pad="m" style="${at(64, 160, 340)}"`),
  text('<p>Border: accent, 4 px, dashed, corners 24</p>', `data-stroke="accent" data-width="4" data-dash="dash" data-radius="24" style="${at(440, 160, 380)}"`),
  text('<p>Own fill, dotted border</p>', `class="size-s" data-fill="#fef3c7" data-stroke="#b45309" data-dash="dot" data-pad="l" style="${at(856, 160, 360)}; color: #111317"`),
  text(['<p>Block.</p>', '<p>A titled block: its first paragraph is the title.</p>'], `class="size-s" data-block="block" style="${at(64, 330, 340)}"`),
  text(['<p>Alert.</p>', '<p>In the theme\'s alert colour.</p>'], `class="size-s" data-block="alert" style="${at(440, 330, 380)}"`),
  text(['<p>Example.</p>', '<p>In the theme\'s ok colour.</p>'], `class="size-s" data-block="example" style="${at(856, 330, 360)}"`),
  text('<p>Middle of a box of fixed height</p>', `class="size-s" data-fill="panel" data-valign="middle" data-fit="fixed" style="${at(64, 490, 250, 140)}"`),
  text('<p>Bottom, with a shadow</p>', `class="size-s" data-fill="background" data-stroke="muted" data-valign="bottom" data-fit="fixed" data-shadow="4 6 12 #000000 30%" style="${at(340, 490, 250, 140)}"`),
  text('<p>Shrink: this text is made smaller by the tool until all of it fits the fixed box it stands in, however much is typed here.</p>', `data-fill="panel" data-fit="shrink" style="${at(616, 490, 250, 140)}"`),
  text(['<p>Two columns: the text runs down the first and goes on at the top of the second.</p>', '<p>A second paragraph.</p>'], `class="size-xs" data-columns="2" data-stroke="muted" data-pad="s" style="${at(892, 490, 324)}"`),
  text('<p>Turned text</p>', `class="size-s" data-direction="up" data-fill="accent" style="${at(1226, 330, 44, 200)}; color: #ffffff"`)],
slideNotes: ['<b>Shows:</b> the look a text box can carry: a fill, a border (its colour, width, dashes, corners), padding, the three titled blocks (Block, Alert, Example), text in the middle or at the bottom of a box of fixed height, a shadow, Shrink text to fit, text in two columns, and text turned a quarter (reading upwards) at the right edge. The layout is Blank: everything is placed by hand.',
  '<b>Try:</b> select a box and change its fill, border and padding; type more into the Shrink box and watch the text get smaller; resize the fixed boxes.'],
notes: 'A text box is more than its words.' });

const LONG = ['This slide holds more text than fits, on purpose. The editor should say that the slide runs over, here and on no other slide of this presentation except where a slide\'s notes say so.',
  'A slide is 1280 by 720 px whatever the screen, and the tool never makes text smaller to make it fit (only a box set to Shrink does that). So text that is too long simply goes on past the bottom edge.',
  'When that happens the editor marks the slide, so that it is noticed before it is presented, and offers ways out: a smaller size, less text, a second slide, or two linked columns as on the next slide.',
  'This paragraph is here only to make sure the text is long enough on every theme and every slide size, including the portrait one, where the lines are much shorter and the text therefore much taller.',
  'And one more paragraph for good measure. If you can read this line on the slide while presenting, something is different from what this test expects.'];
slide('frank-moth', 'Text', { name: 'Runs over (on purpose)', areas: [
  [1, [h2('Too much text: this slide runs over on purpose')]],
  [2, [text(LONG.map((p) => `<p>${p}</p>`))]]],
slideNotes: ['<b>Shows:</b> what happens when a slide holds more than fits: the text runs past the bottom edge and the editor marks the slide as running over. It is the only slide meant to.',
  '<b>Try:</b> look for the "runs over" mark in the editor and in the list of slides; use what the editor offers to put it right, then undo.'],
notes: 'Deliberately too long.' });

const FLOW = ['The left column is linked to the right one.', 'Each paragraph here is a text box of its own, all written in the left column.', 'What does not fit in the left column goes on at the top of the right column by itself.', 'A box is never split: it moves whole.',
  'Add a line and the later boxes move along.', 'The file keeps every box in the left column.'];
slide('scenic-yuzu', 'Text', { layout: 'two-col', name: 'Linked columns', areas: [
  [1, [h2('Linked columns: text that runs on')]],
  [2, FLOW.map((p) => text(`<p>${p}</p>`, 'class="size-s"')), 'data-continues="3"'],
  [3, []]],
after: [back],
slideNotes: ['<b>Shows:</b> linked areas. The left column says it continues in the right one, so the text boxes that do not fit on the left are drawn on the right, in order. All six boxes are written in the left column in the file.',
  '<b>Try:</b> type more into an early box and watch later boxes move to the right column; open the Layout panel and see the link between the two areas.'],
notes: 'Columns that pass text on.' });

// ================================================================ Layouts
slide('serene-iamb', 'Layouts', { layout: 'section', cls: 'bg-accent', areas: [
  [1, [h2('Layouts')]],
  [2, [text('<p>This is the Section header layout, on the theme\'s accent colour.</p>'), text('<p class="size-s"><a href="#north-thorn">↑ Contents</a></p>')]]],
slideNotes: ['<b>Shows:</b> the Section header layout: a heading in the middle and a line under it, no footer. The slide\'s background is the theme\'s accent colour, with light text (the class <code>bg-accent</code> on the section).',
  '<b>Try:</b> open the Layout panel and switch this slide to another layout and back; the heading and the text keep their areas.'],
notes: 'A new section starts here.' });

slide('crafted-kelp', 'Layouts', { name: 'Layout: Plain', areas: [
  [1, [h2('Layout: Plain')]],
  [2, [text(['<ul>', '  <li>A heading in the first area</li>', '  <li>Everything else in the second, one thing after another</li>', '  <li>The default for a new slide</li>', '</ul>'], 'id="crafted-kelp--1"'),
    text('<p class="size-s">This slide also has three comments (in <code>comments.json</code> beside it): a note on the list, an instruction that is done, and one that points at a place with marks drawn on the slide.</p>'),
    tryIt('add a text box, a picture and a table: each lands under the last. Open the comments.')]]],
files: { 'comments.json': JSON.stringify({ comments: [
  { id: 'c1', on: 'crafted-kelp--1', text: 'A note to self about the list: check the wording of the second point.', kind: 'note', by: 'Test author', made: '2026-12-29T10:00:00Z' },
  { id: 'c2', text: 'Make the heading shorter.', kind: 'todo', resolved: true, answer: 'Shortened to "Layout: Plain".', by: 'Test author', made: '2026-12-29T10:05:00Z' },
  { id: 'c3', area: [760, 420, 400, 200], marks: [{ kind: 'box', points: [[760, 420], [1160, 620]] }, { kind: 'arrow', points: [[600, 330], [750, 430]], colour: '#dc2626' }, { kind: 'pen', points: [[300, 600], [340, 615], [390, 605], [430, 620]] }],
    text: 'Put a picture in this corner.', kind: 'todo', by: 'Test author', made: '2026-12-29T10:10:00Z' }] }, null, 2) + '\n' },
slideNotes: ['<b>Shows:</b> the Plain layout, and comments on a slide: one on an element (the list), one resolved instruction with its answer, and one on a place of the slide with a box, an arrow and a pen stroke drawn on it. Comments are never presented or exported.',
  '<b>Try:</b> open the comments, add one, resolve one, delete one; sync and see them arrive on another device.'],
notes: 'Plain: heading, then whatever follows.' });

slide('dry-torch', 'Layouts', { layout: 'two-col', name: 'Layout: Two columns', areas: [
  [1, [h2('Layout: Two columns')]],
  [2, [text(['<ul>', '  <li>The heading across the top</li>', '  <li>Left: the second area</li>', '  <li>Right: the third</li>', '</ul>']), tryIt('drag the picture into the left column and the list into the right.')]],
  [3, [el('picture', '<img src="robot.svg" alt="A small robot, drawn for this test">', 'style="height:340px"')]]],
files: { 'robot.svg': ROBOT },
slideNotes: ['<b>Shows:</b> the Two columns layout with text on the left and a picture on the right, both placed by the layout.', '<b>Try:</b> move things between the columns; add a second thing to a column; change to Plain and back.'],
notes: 'Two columns.' });

slide('pewter-swing', 'Layouts', { layout: 'statement', name: 'Layout: Statement', areas: [
  [1, [text('<p>Layout: Statement. One large line in the middle of the slide.</p>')]],
  [2, [text('<p class="size-s tone-muted">A smaller line under it. <b>Try:</b> type a longer statement, or turn it into a quote.</p>')]]],
slideNotes: ['<b>Shows:</b> the Statement layout: a large line centred on the slide and a smaller one under it. It has no heading, so the slide is listed by its name (set on the slide: "Layout: Statement").', '<b>Try:</b> make the statement a Quote text style; rename the slide above it.'],
notes: 'One statement.' });

slide('flying-bonfire', 'Layouts', { layout: 'blank', name: 'Layout: Blank', after: [
  text('<h2>Layout: Blank</h2>', `style="${at(80, 70, 600)}"`),
  text('<p>No areas: every thing is placed by hand, at a left, top and width in px of the 1280 × 720 slide.</p>', `style="${at(80, 170, 520)}"`),
  el('picture', '<img src="robot.svg" alt="A small robot">', `style="${at(700, 150, 300, 300)}; rotate: -6deg"`),
  shape('star', 1020, 80, 160, 160, 'data-fill="accent" data-text="by hand"'),
  tryIt('drag, resize and turn each thing; align two of them; use the arrow keys to nudge.', `style="${at(80, 520, 900)}"`)],
files: { 'robot.svg': ROBOT },
slideNotes: ['<b>Shows:</b> the Blank layout. A heading, a paragraph, a turned picture and a star, each placed by hand. In a presentation of another size (Portrait test, LiU theme test) things placed by hand that would run past the right edge are drawn smaller, the others stay where they are.', '<b>Try:</b> move and resize everything; select several and align them.'],
notes: 'Blank: all by hand.' });

// (ripe-coyote, the library's own layout, is written after the layout is saved by the tool: below)

slide('lucid-rain', 'Layouts', { layout: 'two-col', name: 'Layers: by the layout and by hand', before: [
  shape('rounded', 700, 130, 520, 500, 'data-fill="panel" data-stroke="muted" data-dash="dash" data-text="Behind the layout (locked, named Backdrop)" data-valign="bottom" data-size="18" data-weight="normal"', 'data-locked data-name="Backdrop"')],
areas: [
  [1, [h2('Layers: the layout\'s things and things by hand')]],
  [2, [text(['<ul>', '  <li>This list is placed by the layout</li>', '  <li>The dashed box is before it in the file: behind it</li>', '  <li>The three shapes are after it: in front</li>', '  <li>Later in the file is on top: 1, 2, 3</li>', '</ul>'], 'class="size-s"'),
    tryIt('Bring forward and Send backward on shape 2; open the list of layers.')]],
  [3, []]],
after: [
  shape('rect', 760, 200, 220, 160, 'data-fill="#dc2626" data-text="1" data-color="#ffffff"', 'data-name="Red, lowest"'),
  shape('ellipse', 860, 270, 220, 160, 'data-fill="#2563eb" data-text="2" data-color="#ffffff"', 'data-name="Blue, middle"'),
  shape('triangle', 960, 340, 220, 160, 'data-fill="#16a34a" data-text="3" data-color="#ffffff"', 'data-name="Green, top"'),
  text('<p>Hidden on the slide: shown only in the editor\'s list of layers.</p>', `data-hidden data-name="Hidden note" style="${at(720, 540, 480)}"`)],
slideNotes: ['<b>Shows:</b> drawing order. A thing placed by hand before the layout\'s things in the file is behind them (the dashed backdrop, which is also locked and named); those after are in front, the last on top (the red rectangle, the blue ellipse over it, the green triangle over both). One text box is hidden on the slide and keeps its place.',
  '<b>Try:</b> change the order of the three shapes; lock and unlock; hide and show; rename a thing in the list of layers.'],
notes: 'Lower in the file is further back.' });

// ================================================================ Media
slide('quaint-carp', 'Media/Pictures', { layout: 'two-col', name: 'Pictures: SVG and PNG', areas: [
  [1, [h2('Pictures: an SVG and a PNG')]],
  [2, [el('picture', '<img src="robot.svg" alt="A small robot (an SVG file)">', 'style="width:280px"'), text('<p class="caption">robot.svg, 1 KB: sharp at any size</p>')]],
  [3, [el('picture', '<img src="hills.png" alt="Green hills under a yellow sun (a PNG file)">', 'style="width:420px"'), text('<p class="caption">hills.png, 480 × 300 px</p>')]]],
after: [back],
files: { 'robot.svg': ROBOT, 'hills.png': HILLS },
slideNotes: ['<b>Shows:</b> two pictures placed by the layout, one SVG and one PNG, each a file in the slide\'s own folder with a description (alt text) for those who cannot see it. Both were drawn for this test.',
  '<b>Try:</b> replace a picture (drop a file on it, paste one, or take a photo on a phone); resize it; check that it arrives on another device after syncing. This slide\'s folder is two folders deep: Media / Pictures.'],
notes: 'Pictures are files beside the slide.' });

slide('slim-flax', 'Media/Pictures', { name: 'Picture options', areas: [
  [1, [h2('Picture options')]],
  [2, []]],
after: [
  el('picture', ['<figure data-credit="Drawing: made for this test library, CC0">', '  <img src="hills.png" alt="Hills, with a caption">', '  <figcaption>A caption, and a credit</figcaption>', '</figure>'], `style="${at(64, 150, 250)}"`),
  el('picture', '<img src="hills.png" alt="Hills, cropped to the sun" style="object-view-box: inset(5% 5% 55% 60%)">', `style="${at(430, 150, 240, 172)}"`),
  el('picture', '<img src="robot.svg" alt="Robot with round corners">', `data-radius="80" style="${at(710, 150, 180, 180)}"`),
  el('picture', '<img src="robot.svg" alt="Robot with a shadow">', `data-shadow="8 10 16 #000000 40%" style="${at(930, 150, 180, 180)}"`),
  el('picture', '<img src="hills.png" alt="Hills with soft edges">', `data-soft-edge="30" style="${at(64, 440, 300, 188)}"`),
  el('picture', '<img src="robot.svg" alt="Robot, mirrored">', `style="${at(430, 440, 180, 180)}; scale: -1 1"`),
  el('picture', '<img src="robot.svg" alt="Robot, turned 20 degrees">', `style="${at(680, 440, 180, 180)}; rotate: 20deg"`),
  text(['<p>Top: caption and credit, cropped, round corners, shadow.</p>', '<p>Bottom: soft edges, mirrored, turned.</p>', '<p><b>Try:</b> crop, turn and mirror a picture; change its corners.</p>'], `class="size-xs tone-muted" style="${at(900, 440, 316)}"`)],
files: { 'robot.svg': ROBOT, 'hills.png': HILLS },
slideNotes: ['<b>Shows:</b> what a picture can carry: a caption and a credit, a crop (only the sun\'s corner of the hills is shown), round corners, a shadow, soft edges, a mirror image and a turn. All placed by hand over an empty second area.',
  '<b>Try:</b> double-click the cropped picture to change its crop; set the corners and the shadow on another; turn one with its handle.'],
notes: 'Crop, corners, shadow, soft edges, mirror, turn.' });

slide('snug-skate', 'Media', { layout: 'two-col', name: 'Video and sound', areas: [
  [1, [h2('Video and sound')]],
  [2, [el('video', '<youtube-video src="https://www.youtube.com/watch?v=aqz-KE-bpKQ" start="0:10" poster="poster.svg"></youtube-video>', 'data-w="fill"'), text('<p class="caption">A YouTube video (Big Buck Bunny, from 0:10) behind a poster picture of the slide\'s own</p>')]],
  [3, [el('audio', '<audio data-src="beep.wav" controls></audio>', 'id="beep" data-w="fill"'), text('<p class="caption">A sound: beep.wav, two tones, under a second</p>'),
    text('<p class="size-s"><b>Left to test by hand:</b> a video file. Insert one from a device; note that video files are kept out of git by this library\'s <code>.gitignore</code>, so they do not sync.</p>')]]],
files: { 'poster.svg': POSTER, 'beep.wav': wav(0.8, 440) },
slideNotes: ['<b>Shows:</b> a YouTube video with a start time and a poster picture (nothing is fetched from YouTube until it is played, and it needs a network), and a short sound file with its player.',
  '<b>Try:</b> play the sound in the editor and while presenting; play the video while presenting with and without a network. Then insert a short video file of your own: it plays in place, but .gitignore keeps *.mp4, *.webm and the like out of git, so check what the other device shows for it after syncing.'],
notes: 'Play the beep. [pause 2s] Then the video if there is a network.' });

slide('ideal-lounge', 'Media', { layout: 'two-col', name: 'A slide shown small', areas: [
  [1, [h2('A slide, and a presentation, shown small')]],
  [2, [el('picture', ['<figure class="slide-link" data-embed="live">', '  <a href="#quaint-carp"><img src="slide-quaint-carp.svg" alt="The slide Pictures: SVG and PNG"></a>', '  <figcaption>Pictures: SVG and PNG</figcaption>', '</figure>']),
    text('<p class="caption">A live link to a slide: drawn as it is now</p>')]],
  [3, [el('picture', ['<figure class="slide-link" data-presentation="nodding-panther">', '  <a href="#tidy-door"><img src="slide-tidy-door.svg" alt="The presentation Reuse test"></a>', '  <figcaption>Reuse test</figcaption>', '</figure>']),
    text('<p class="caption">A link to a presentation: its stored picture (here a stand-in drawing)</p>'), tryIt('click the left one while presenting; paste a slide\'s link from the library page to make a new one.')]]],
files: { 'slide-quaint-carp.svg': SMALL, 'slide-tidy-door.svg': SMALL },
slideNotes: ['<b>Shows:</b> a slide shown small as a way to it. The left one is live: the tool draws the linked slide as it is now in place of the stored picture. The right one names a presentation (Reuse test) and shows the stored picture, which here is a stand-in drawing made for this test, not a real picture of that slide.',
  '<b>Try:</b> click each while presenting; copy a slide\'s link on the library page and paste it on a slide to see the picture the tool itself stores.'],
notes: 'Slides inside slides.' });

// ================================================================ Data
slide('ornate-marina', 'Data', { name: 'Table', areas: [
  [1, [h2('A table')]],
  [2, [el('table', ['<table class="deck-table" style="--cell-pad: 8px 14px">', '  <thead>', '    <tr><th>Device</th><th>Screen</th><th style="text-align: right">Width, px</th><th>Notes</th></tr>', '  </thead>', '  <tbody>',
    '    <tr><td>Desktop</td><td rowspan="2" style="vertical-align: middle">landscape</td><td style="text-align: right">1920</td><td><b>Bold</b>, <i>italic</i> and a <a href="https://example.org/">link</a> in a cell</td></tr>',
    '    <tr><td>Tablet</td><td style="text-align: right">1180</td><td style="background-color: #fef3c7; color: #111317">a cell with a fill of its own</td></tr>',
    '    <tr><td>Phone</td><td>portrait</td><td style="text-align: right">390</td><td><ul><li>a list</li><li>in a cell</li></ul></td></tr>',
    '    <tr class="fragment"><td colspan="3" style="border-top: 3px double #0f766e">A row across three columns, shown on a click</td><td><p class="caption">a caption style</p></td></tr>',
    '  </tbody>', '</table>'], 'class="size-s"'),
    tryIt('click a cell, then again to type; add a row; select a range.')]]],
after: [back],
slideNotes: ['<b>Shows:</b> a table with a header row, a cell over two rows, a cell over three columns with a line of its own, right-aligned numbers, a filled cell, formatting, a link, a list and a text style in cells, its own cell padding, and a last row that appears on a click.',
  '<b>Try:</b> type in cells, add and delete rows and columns, drag a column\'s edge, select a range of cells and format it, paste cells from a spreadsheet.'],
notes: 'The last row comes on a click. [step]' });

const chart = (kind, title, l, t, more = '', rows) => el('chart', [`<figure class="chart" data-chart="${kind}"${more}>`, `  <figcaption>${title}</figcaption>`, '  <table>', ...rows.map((r, i) => `    <tr>${r.map((c, j) => (i === 0 || j === 0 ? `<th>${c}</th>` : `<td>${c}</td>`)).join('')}</tr>`), '  </table>', '</figure>'], `style="${at(l, t, 560, 255)}"`);
const DATA = [['', 'Desktop', 'Tablet', 'Phone'], ['Mon', 12, 5, 20], ['Tue', 15, 7.5, 18], ['Wed', 9, '', 25], ['Thu', 14, 6, 22]];
slide('sunny-shield', 'Data', { name: 'Charts', areas: [
  [1, [h2('Charts: the four kinds')]],
  [2, []]],
after: [
  chart('bar', 'Bar', 64, 140, ' data-x="Day" data-y="Edits"', DATA), chart('stacked', 'Stacked', 656, 140, ' data-y="Edits"', DATA),
  chart('line', 'Line (Wednesday\'s tablet value is empty)', 64, 410, ' data-x="Day"', DATA), chart('pie', 'Pie (the first series, a slice per day)', 656, 410, '', DATA.map((r) => r.slice(0, 2)))],
slideNotes: ['<b>Shows:</b> the four kinds of chart, bar, stacked, line and pie, each drawn from a small table kept in the slide, with a title, axis labels on two of them, a decimal value and an empty cell.',
  '<b>Try:</b> double-click a chart to change its numbers or its kind; resize one; open this slide in Dark theme test to see the charts in a dark theme\'s colours.'],
notes: 'Four charts from the same numbers.' });

slide('amused-truck', 'Data', { name: 'Maths', areas: [
  [1, [h2('Maths')]],
  [2, [text(R`<p>In a line: \( x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a} \) and \( e^{i\pi} + 1 = 0 \).</p>`),
    text(R`<p>\[ \int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi} \]</p>`),
    text([R`<p>\[ \mathbf{A} = \begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix}, \qquad \sum_{k=1}^{n} k = \frac{n(n+1)}{2} \]</p>`]),
    ]]],
after: [tryIt('change a formula; insert a new one. A single $ is just text: it costs $5.', `style="${at(880, 300, 336)}"`)],
slideNotes: ['<b>Shows:</b> maths written as TeX: two formulas in a line of text, a display equation alone in its text box, and one with a matrix and a sum (the file writes its <code>&amp;</code> as <code>&amp;amp;</code>). A single dollar sign stays text.',
  '<b>Try:</b> edit a formula in place; insert one from the Insert menu; check the drawing on a phone.'],
notes: 'Maths is text between backslash-parentheses.' });

slide('spiral-fig', 'Data', { layout: 'two-col', cls: 'top', name: 'Code', areas: [
  [1, [h2('Code, with a language')]],
  [2, [el('code', ['<pre><code class="language-python" data-trim data-line-numbers="2-3">', 'def greet(name: str) -&gt; str:', '    if len(name) &lt; 1:  # &lt; &gt; &amp;', '        return "never"', '    return f"Hello, {name}!"', '', 'print(greet("slidekit"))', '</code></pre>'].map((l, i, a) => l), ''),
    text('<p class="caption">Python, lines 2 and 3 lit up</p>')]],
  [3, [el('code', ['<pre><code class="language-javascript">', 'const sum = (a, b) =&gt; a + b;', 'console.log(sum(2, 3) &lt; 6);', '</code></pre>'], 'class="fragment"'),
    text('<p class="caption">JavaScript, shown on a click</p>'),
    el('code', ['<pre><code class="language-html">', '&lt;p class="x"&gt;Tom &amp;amp; Jerry&lt;/p&gt;', '</code></pre>'], ''),
    tryIt('edit the code; change its language.')]]],
slideNotes: ['<b>Shows:</b> three code blocks, each with a language that colours it: Python with line numbers and two lines lit up, JavaScript appearing on a click, and HTML, whose own &lt; and &amp; are written escaped in the file.',
  '<b>Try:</b> change the code and its language; paste indented text and see it become code; look at the colours in Dark theme test.'],
notes: 'Code is coloured by its language. [step]' });
// (code is not indented inside <pre>: put the lines back at the wrapper's own indentation, below, in fixCode)

slide('astute-luge', 'Data', { name: 'QR codes', areas: [
  [1, [h2('QR codes')]],
  [2, [text(`<p class="size-s">Both codes lead to <a href="${REPO}">the tool's repository on GitHub</a>. Point a phone's camera at one. <span class="tone-muted"><b>Try:</b> double-click a code to change its address or its colours.</span></p>`)]]],
after: [
  el('qr', qr(REPO, { caption: true }), `style="${at(120, 330, 230)}"`),
  text('<p class="caption">Black on white, with the address under it</p>', `style="${at(380, 400, 240)}"`),
  el('qr', qr(REPO, { dark: '#1e3a8a', light: '#fef9c3' }), `style="${at(700, 330, 230)}"`),
  text('<p class="caption">Colours of its own, no address</p>', `style="${at(960, 400, 240)}"`)],
slideNotes: ['<b>Shows:</b> two QR codes for the same address. The drawing of each is kept in the slide\'s file (made by the tool\'s own encoder), so it shows without the tool. The second has colours of its own: dark blue on pale yellow.',
  '<b>Try:</b> scan both with a phone from the editor, while presenting, and in an exported file. Change the address and scan again.'],
notes: 'Scan it.' });

const KINDS = ['rect', 'rounded', 'ellipse', 'triangle', 'right-triangle', 'diamond', 'parallelogram', 'trapezoid', 'pentagon', 'hexagon', 'octagon', 'star', 'star-6', 'plus', 'heart', 'arrow', 'arrow-left', 'arrow-up', 'arrow-down', 'arrow-left-right', 'chevron', 'pointed-box', 'callout', 'path'];
const FILLS = ['accent', 'panel', 'ok', 'alert', 'muted', '#f59e0b', '#9333ea', '#0f172a'];
slide('lanky-jug', 'Data/Shapes and lines', { layout: 'blank', name: 'Shapes', after: [
  text('<h2>Shapes: every kind</h2>', `style="${at(64, 70, 800)}"`),
  ...KINDS.map((k, i) => shape(k, 64 + (i % 8) * 146, 150 + Math.floor(i / 8) * 104, 130, 88,
    `data-fill="${FILLS[i % 8]}"${FILLS[i % 8] === 'panel' ? ' data-stroke="text"' : ''}${k === 'path' ? ' data-path="M 0 1 L 0.2 0 L 0.5 0.6 L 0.8 0 L 1 1 Z"' : ''} data-text="${k === 'path' ? 'freeform' : k}" data-size="14"${['panel', '#f59e0b'].includes(FILLS[i % 8]) ? ' data-color="#111317"' : FILLS[i % 8] === '#0f172a' ? ' data-stroke="muted" data-color="#ffffff"' : ''}`)),
  shape('rounded', 64, 480, 130, 100, 'data-fill="#0f766e" data-gradient="90deg, #0f766e 0%, #f59e0b 100%" data-text="gradient" data-size="16"'),
  shape('ellipse', 210, 480, 130, 100, 'data-fill="#fde68a" data-gradient="radial, #fde68a 0%, #dc2626 100%" data-text="radial" data-size="16" data-color="#111317"'),
  shape('hexagon', 356, 480, 130, 100, 'data-fill="panel" data-picture="url(checks.png)" data-stroke="text"'),
  shape('ellipse', 502, 480, 130, 50, 'data-fill="accent" data-crop="0 0 50 0" data-text="cropped" data-size="14" data-valign="top"'),
  shape('rect', 648, 480, 130, 100, 'data-fill="background" data-stroke="accent" data-width="6" data-dash="dash" data-radius="0" data-shadow="6 8 10 #000000 40%" data-text="shadow|dashed" data-size="16" data-color="#111317"'),
  shape('star', 794, 480, 130, 100, 'data-fill="alert" data-soft-edge="12"'),
  shape('rounded', 940, 480, 276, 100, 'data-fill="panel" data-stroke="muted" data-weight="normal" data-size="18" data-text="Plain, &lt;b&gt;bold&lt;/b&gt;, &lt;i&gt;italic&lt;/i&gt;, &lt;span style=&quot;color: #dc2626&quot;&gt;red&lt;/span&gt;" data-color="#111317"'),
  tryIt('draw a shape, type on it, change its fill and outline; turn one into another kind.', `style="${at(64, 596, 1150)}"`)],
files: { 'checks.png': CHECKS },
slideNotes: ['<b>Shows:</b> all 24 kinds of shape with their names typed on them, in the theme\'s colours and some of their own (the last is a freeform outline). Under them: a gradient, a radial gradient, a picture as a fill, a cropped ellipse (its top half), a dashed outline with a shadow, soft edges, and words with bold, italic and a colour on a shape. That is 32 things on one slide.',
  '<b>Try:</b> select many at once and move them; change fills; look at this slide in Dark theme test (the theme\'s colours change, the others stay), and in Portrait test: on a narrower slide the things that would run past the right edge are drawn smaller and the others stay where they are, so this slide is a jumble there. That is what the format says today; say whether it is what you want.'],
notes: 'Every shape there is.' });

slide('usual-newt', 'Data/Shapes and lines', { layout: 'blank', name: 'Lines, connectors, groups', after: [
  text('<h2>Lines, connectors, groups, a drawing</h2>', `style="${at(64, 70, 1000)}"`),
  line('line', 64, 150, 240, 2, 'data-stroke="text" data-width="3" data-from="0,0.5" data-to="1,0.5" data-text="line" data-size="16"'),
  line('arrow-line', 64, 200, 240, 2, 'data-stroke="accent" data-width="4" data-from="0,0.5" data-to="1,0.5" data-text="arrow" data-size="16"'),
  line('arrow-both', 64, 250, 240, 2, 'data-stroke="alert" data-width="3" data-dash="dash" data-from="0,0.5" data-to="1,0.5" data-text="both ends, dashed" data-size="16"'),
  line('elbow', 64, 300, 240, 70, 'data-stroke="ok" data-width="3" data-from="0,0" data-to="1,1" data-text="elbow" data-size="16"'),
  line('line', 64, 400, 240, 60, 'data-stroke="muted" data-width="6" data-dash="dot" data-from="0,1" data-to="1,0"'),
  shape('rounded', 400, 150, 180, 90, 'data-fill="accent" data-text="Write"', 'id="write"'),
  shape('rounded', 760, 150, 180, 90, 'data-fill="ok" data-text="Sync"', 'id="sync"'),
  shape('ellipse', 760, 360, 180, 90, 'data-fill="panel" data-stroke="text" data-text="Present" data-color="#111317"', 'id="present"'),
  line('arrow-line', 580, 194, 180, 2, 'data-stroke="text" data-width="3" data-from="0,0.5" data-to="1,0.5" data-from-on="write:right" data-to-on="sync:left" data-text="then" data-size="16"'),
  line('elbow', 490, 240, 270, 165, 'data-stroke="text" data-width="3" data-from="0,0" data-to="1,1" data-from-on="write:bottom" data-to-on="present:left"'),
  line('arrow-both', 849, 240, 2, 120, 'data-stroke="alert" data-width="3" data-from="0.5,0" data-to="0.5,1" data-from-on="sync:bottom" data-to-on="present:top"'),
  text('<p class="caption">Connectors: move a box and its lines follow</p>', `style="${at(400, 470, 560)}"`),
  el('group', [
    ...shape('rect', 0, 0, 200, 70, 'data-fill="#9333ea" data-text="A group" data-color="#ffffff"'),
    ...el('group', [...shape('ellipse', 0, 0, 90, 60, 'data-fill="#f59e0b"'), ...shape('ellipse', 110, 0, 90, 60, 'data-fill="#f59e0b"'), ...text('<p class="size-xs">a group inside it</p>', `style="${at(0, 64, 200)}"`)], `style="${at(0, 84, 200, 100)}"`)],
  `data-name="Group of four" style="${at(1010, 150, 200, 184)}"`),
  shape('path', 1000, 380, 220, 150, 'data-fill="none" data-stroke="accent" data-width="5" data-path="M 0.02 0.6 C 0.15 0.05 0.3 0.05 0.4 0.5 C 0.5 0.95 0.65 0.95 0.72 0.45 C 0.78 0.1 0.9 0.1 0.98 0.4"', 'data-name="Drawing"'),
  text('<p class="caption">A freehand drawing</p>', `style="${at(1000, 540, 220)}"`),
  tryIt('drag "Sync" and watch three lines follow; ungroup and regroup; drag a line\'s end onto a shape.', `style="${at(64, 596, 880)}"`)],
slideNotes: ['<b>Shows:</b> the four kinds of line (line, arrow, arrow at both ends, elbow) with widths, dashes and words on them; three shapes joined by connectors, lines whose ends are attached to a side of a shape; a group holding a shape and another group; and a freehand drawing.',
  '<b>Try:</b> move a connected shape; attach a new line to a shape; open the group and move one member; draw a new freeform shape.'],
notes: 'Lines that hold on to shapes.' });

slide('rustic-lighter', 'Data', { layout: 'two-col', cls: 'top', name: 'References', areas: [
  [1, [h2('References and credits')]],
  [2, [text(['<p>Information has a measure <cite data-ref="shannon1948" data-page="379"></cite>.</p>', '<p>Two works at once <cite data-ref="knuth1984, shannon1948"></cite>.</p>', '<p>A key no file has is shown in brackets <cite data-ref="missing-key"></cite>.</p>'], 'class="size-s"'),
    tryIt('Insert → Cite; Manage references.')]],
  [3, [el('picture', '<img src="robot.svg" alt="A small robot" data-ref="test-robot">', 'style="width:190px"'), text('<p class="caption">A picture credited to a reference</p>')]]],
files: { 'robot.svg': ROBOT },
slideNotes: ['<b>Shows:</b> citations of works in the library\'s <code>references.bib</code>: one with a page, two together, and one whose key no file has (shown as the key in brackets; the validator warns about it, on purpose). The picture is credited to a reference. This presentation shows references as numbers, as footnotes on the slide and on a References slide the tool adds at the end.',
  '<b>Try:</b> cite another work; add a reference; change the presentation\'s reference style; go to the last slide of the presentation to see the list.'],
notes: 'Cited works come from references.bib.' });

// ================================================================ Presenting
slide('vaulted-route', 'Presenting', { layout: 'two-col', cls: 'top', name: 'Steps', areas: [
  [1, [h2('Steps: things that appear on a click')]],
  [2, [text(['<ul>', '  <li>Always there</li>', '  <li class="fragment">Click 1: a point of a list</li>', '  <li class="fragment">Click 2: the next point</li>', '</ul>']),
    text('<p>Click 3: a whole text box</p>', 'class="fragment"')]],
  [3, [text('<p>Click 4, together with the star</p>', 'class="fragment" data-fragment-index="3"'), text('<p>Click 5: the last</p>', 'class="fragment" data-fragment-index="4"'),
    tryIt('present and press → six times; open the steps panel and change the order.')]]],
after: [back, shape('star', 300, 440, 140, 140, 'data-fill="accent" data-text="4"', 'class="fragment" data-fragment-index="3"')],
slideNotes: ['<b>Shows:</b> steps. Two points of a list, a text box, then a text box and a shape together on one click (they share a step number), then a last text box.', '<b>Try:</b> present it forwards and backwards; in Read and in an export everything is shown at once.'],
notes: ['Start. [step] First point. [step] Second point. [step] The box. [step] Two at once. [step] The last one. [next]'] });

slide('gallant-clipper', 'Presenting', { name: 'Notes and cues', areas: [
  [1, [h2('Speaker notes, slide notes and cues')]],
  [2, [text(['<ul>', '  <li><b>Speaker notes</b>: only the speaker sees them</li>', '  <li><b>Slide notes</b>: the text a reader gets beside the slide</li>', '  <li><b>Cues</b> in the speaker notes: pause, step, next</li>', '</ul>']),
    tryIt('open the Presenter view and the Teleprompter; open Read; edit both kinds of notes.')]]],
slideNotes: ['<b>Shows:</b> this text is the slide notes: Read, the handout and exports show it beside the slide. It can hold <b>bold</b>, <i>italic</i>, <a href="https://example.org/">links</a>, maths \\( a^2 + b^2 = c^2 \\) and lists:', '<ul><li>a first point,</li><li>a second point.</li></ul>',
  '<b>Try:</b> the speaker notes of this slide hold every cue the format has: a pause of 2 seconds, of 5 seconds, of 1.5 seconds and of a minute, a step, a step that comes by itself, and next. In the notes panel a cue is a chip; in the Teleprompter it holds the scrolling.'],
notes: ['These are the speaker notes. Say hello. [pause] Then wait five seconds. [pause 5s] A shorter one. [pause 1.5s]', 'A long silence, for effect. [pause 1m] This slide has no steps, so these two cues have nothing to click: [step] and [step auto].', 'Then move on. [next]'] });

slide('hatted-foam', 'Presenting', { name: 'Events', areas: [
  [1, [h2('Events: more than things appearing')]],
  [2, [text('<p>What is 6 × 7?</p>', 'id="question"'), text('<p class="size-xl tone-accent">42</p>', 'id="answer"'), text('<p>Time left: <b id="timer">0:10</b> · Clicks on the robot: <b id="count">0</b></p>', 'id="clock" class="size-s"'),
    tryIt('present: → shows the answer (lit up 2 s later), → counts down, → zooms on the robot, → zooms back and hides the question. Click the robot any time.')]]],
after: [el('picture', '<img src="robot.svg" alt="A robot to click on">', `id="robot" style="${at(960, 170, 220, 220)}"`)],
events: ['click: show #answer grow', 'after 2s: highlight #answer', 'click: countdown #timer 0:10', 'click: zoom #robot', 'click: zoom back, hide #question slide', 'click #robot: add #count 1'],
files: { 'robot.svg': ROBOT },
slideNotes: ['<b>Shows:</b> a list of events instead of plain steps: the answer grows in on a click and is lit up two seconds later by itself; a countdown from ten seconds; a zoom on the picture and back; the question sliding away; and a counter that goes up each time the robot is clicked, apart from the steps.',
  '<b>Try:</b> present it forwards and backwards (going back undoes each event); open the Events panel in the editor and change a line.'],
notes: 'Ask the question. [step] Reveal. [step] Start the clock. [step] Zoom. [step] And back.' });

slide('amber-bunk', 'Presenting/Backgrounds', { name: 'Background: a colour', attrs: 'data-background-color="#fde68a"', areas: [
  [1, [h2('Background: a colour')]],
  [2, [text(['<p>This slide has a background colour of its own, <code>#fde68a</code>.</p>', '<p class="size-s">The transition into this slide is <b>Fade</b> (set on its place in the outline). The next five slides come in with Slide, Convex, Concave, Zoom and None.</p>']),
    tryIt('change the background colour; clear it; change the transition from the outline.')]]],
after: [back],
slideNotes: ['<b>Shows:</b> a slide with its own background colour, and the first of six transitions: this presentation\'s outline gives the six slides from here on Fade, Slide, Convex, Concave, Zoom and None, in that order.', '<b>Try:</b> present through the six slides and watch each transition; change one.'],
notes: 'Fade in.' });

slide('humid-veranda', 'Presenting/Backgrounds', { layout: 'blank', name: 'Background: a gradient', before: [
  shape('rect', 0, 0, 1280, 720, 'data-fill="#1e3a8a" data-gradient="135deg, #1e3a8a 0%, #9333ea 55%, #f59e0b 100%" data-radius="0"', 'data-locked data-name="Gradient background"')],
after: [
  text('<h2>Background: a gradient</h2>', `style="${at(80, 80, 900)}; color: #ffffff"`),
  text(['<p>The format has no gradient background of its own, so this is a shape with a gradient fill, as large as the slide, first in the file (behind everything) and locked.</p>', '<p class="size-s">Transition into this slide: <b>Slide</b>.</p>', '<p class="size-s"><b>Try:</b> unlock it from the list of layers and change its gradient.</p>'], `style="${at(80, 220, 900)}; color: #ffffff"`)],
slideNotes: ['<b>Shows:</b> a gradient behind a slide, made with a locked shape the size of the slide. In a presentation of another size the shape is drawn smaller with the rest.', '<b>Try:</b> click the background: the click passes through the locked shape. Select it from the list of layers instead.'],
notes: 'Slide in.' });

slide('modern-kiosk', 'Presenting/Backgrounds', { name: 'Background: a picture', cls: 'bg-dark', attrs: 'data-background-image="landscape.svg" data-background-opacity="0.4"', areas: [
  [1, [h2('Background: a picture')]],
  [2, [text(['<p>A picture behind everything, darkened (40% of it shows over a dark colour) so that light text stays readable.</p>', '<p class="size-s">Transition into this slide: <b>Convex</b>.</p>']),
    tryIt('change the picture; switch between Darken and Lighten; change how much shows.')]]],
files: { 'landscape.svg': LANDSCAPE },
slideNotes: ['<b>Shows:</b> a background picture (a file in the slide\'s folder) with the editor\'s Darken: the class <code>bg-dark</code> and an opacity below 1.', '<b>Try:</b> replace the picture with a photo from a phone; set it to show whole instead of covering.'],
notes: 'Convex.' });

slide('frisky-vellum', 'Presenting', { name: 'Hidden slide', cls: 'bg-light', areas: [
  [1, [h2('A hidden slide')]],
  [2, [text(['<p>This slide is hidden in Feature test: the outline keeps it at its place, but it is not presented or exported.</p>', '<p class="size-s">Its background is the theme\'s panel colour (<code>bg-light</code>). Transition into it, if it is shown: <b>Concave</b>.</p>']),
    tryIt('find it greyed in the outline; show it; hide another slide; present and check which are skipped.')]]],
slideNotes: ['<b>Shows:</b> a slide hidden at its place in one presentation. Hiding belongs to the place in the outline, not to the slide.', '<b>Try:</b> un-hide it and present; hide it again. Use "Shown and hidden, for this run only" while presenting.'],
notes: 'You only see this if it was un-hidden.' });

slide('tidy-flax', 'Presenting', { name: 'No header, no footer', attrs: 'data-header="none" data-footer="none"', areas: [
  [1, [h2('No header and no footer on this slide')]],
  [2, [text(['<p>Other slides show the section bar at the top and a footer with the short title, the section and the slide number. This one switches both off for itself.</p>', '<p class="size-s">Transition into this slide: <b>Zoom</b>.</p>']),
    tryIt('switch the header and the footer back on for this slide; switch them off for the whole presentation.')]]],
slideNotes: ['<b>Shows:</b> a slide that leaves the header (the section bar) and the footer off for itself, whatever its layout and the presentation say.', '<b>Try:</b> the Header and Footer ticks in the Layout panel, and the presentation\'s footer texts.'],
notes: 'Zoom.' });

slide('frothy-umber', 'Presenting', { name: 'A footer of its own', attrs: 'data-footer-left="This slide\'s own footer text" data-footer-center="{title} · {date}" data-transition="none"', areas: [
  [1, [h2('A footer text of this slide\'s own')]],
  [2, [text(['<p>The left and middle of the footer are replaced on this slide only; the middle uses the placeholders <code>{title}</code> and <code>{date}</code>. The right keeps the presentation\'s "{n} / {total}".</p>', '<p class="size-s">Transition into this slide: <b>None</b>, said twice: in the outline and on the slide itself (<code>data-transition</code>).</p>']),
    tryIt('change the presentation\'s footer texts and see which slots this slide keeps.')]]],
slideNotes: ['<b>Shows:</b> footer texts set on one slide, with placeholders the tool fills in.', '<b>Try:</b> edit the presentation\'s footer (left, centre, right) and its short title; reuse this slide in another presentation: its own footer texts travel with it.'],
notes: 'No transition here.' });

slide('willing-heel', 'Presenting', { name: 'Links and cross references', areas: [
  [1, [h2('Links between slides')]],
  [2, [text(['<ul>', '  <li>A link to a slide by its id: <a href="#north-thorn">back to Contents</a></li>', '  <li>Its number, kept right by the tool: see slide <a href="#ornate-marina" data-show="number">?</a></li>', '  <li>Its title: see “<a href="#astute-luge" data-show="title">QR codes</a>”</li>',
    '  <li>A slide this presentation hides: <a href="#frisky-vellum">the hidden slide</a></li>', '  <li>A web address: <a href="https://example.org/" target="_blank" rel="noopener">example.org</a></li>', '  <li>A file beside the slide: <a href="handout.txt">handout.txt</a></li>', '</ul>'], 'class="size-s"'),
    tryIt('present and click each link; move the table slide in the outline and watch the number here change.')]]],
files: { 'handout.txt': 'A small text file in the slide\'s own folder, linked from the slide "Links and cross references".\n' },
slideNotes: ['<b>Shows:</b> links: to a slide by id, cross references that show the slide\'s number or its title as the presentation counts them, a link to a hidden slide, a web address that opens in a new tab, and a link to a file in the slide\'s folder.', '<b>Try:</b> each link while presenting, in Read and in an exported file; reorder slides and check the number.'],
notes: 'Links by id survive moving and renaming.' });

// ================================================================ Reuse
slide('useful-caster', '', { name: 'One slide, several presentations', areas: [
  [1, [h2('One slide in several presentations')]],
  [2, [text(['<ul>', '  <li>This slide is in <b>Feature test</b> and twice in <b>Reuse test</b></li>', '  <li>It is one file: an edit here shows in every place</li>', '  <li>The editor marks it with a chain</li>', '</ul>']),
    tryIt('edit a word here, then open Reuse test. Use “See where it is used”. Make it this presentation\'s own copy and edit again.')]]],
after: [back],
slideNotes: ['<b>Shows:</b> reuse. The slide is named by its id in two presentations (in Reuse test at two places), so there is one file and one history. It is at the top of <code>slides/</code>, in no folder; most other slides are in folders, some two deep.',
  '<b>Try:</b> the chain mark and “Used in”; edit and check the other presentations; then “Make a copy for this presentation” and see the chain go. On the library page, find slides by folder.'],
notes: 'Edit once, changed everywhere.' });

slide('cosmic-gull', '', { name: 'An original', areas: [
  [1, [h2('An original…')]],
  [2, [text(['<ul>', '  <li>The next slide began as a copy of this one</li>', '  <li>This original was changed after the copy was made: this line is new</li>', '  <li>A copy has its own id, its own file and its own history</li>', '</ul>']),
    tryIt('Duplicate this slide and compare the new copy\'s id; edit one and see the other stay.')]]],
slideNotes: ['<b>Shows:</b> the original of a copied slide. Its second point was added after the copy was made, so the two differ.', '<b>Try:</b> copy it again; show one slide in place of its copies where the tool offers it.'],
notes: 'The original.' });

slide('rare-pitcher', '', { name: 'A copy', attrs: 'data-copy-of="cosmic-gull"', areas: [
  [1, [h2('…and its copy')]],
  [2, [text(['<ul>', '  <li>This slide began as a copy of the one before</li>', '  <li>Its file says so: <code>data-copy-of="cosmic-gull"</code></li>', '  <li>It was edited since: this text is its own</li>', '</ul>']),
    tryIt('see whether the editor says where this copy came from; delete the original and check that this one still opens.')]]],
slideNotes: ['<b>Shows:</b> a copy inside one library. It records the id of the slide it was copied from; nothing else ties them. It is used in Feature test and Reuse test.',
  '<b>Not here:</b> a copy from another library (with an <code>origin.json</code> and "Update available") needs a second library on GitHub to compare with: test it by hand with "Copy to…" between two libraries.'],
notes: 'The copy.' });

// ================================================================ Edge cases
slide('knotty-print', 'Edge cases', { name: 'A very long title', areas: [
  [1, [h2('A very long title that goes on and on, far past what a heading should ever hold, to see how three or four lines of heading are drawn, listed and cut short in the outline and the footer')]],
  [2, [text('<p class="size-s">Lists show the slide\'s name instead, “A very long title”. <a href="#north-thorn">↑ Contents</a></p>'), tryIt('look at this slide in the outline, on the library page, in search results and on a phone.')]]],
slideNotes: ['<b>Shows:</b> a heading of 44 words. It should wrap on the slide and be cut short, not overflow, wherever slides are listed.', '<b>Try:</b> clear the slide\'s name so that lists fall back to the heading; search for a word from the middle of it.'],
notes: 'Long title.' });

slide('polar-abbey', 'Edge cases', { layout: 'blank', name: 'An empty slide (on purpose)',
  slideNotes: ['<b>Shows:</b> a slide with nothing on it: the Blank layout and no things. It has a name, "An empty slide (on purpose)", and these slide notes, which are not things on the slide.', '<b>Try:</b> add a first thing; delete it again; check how the empty slide is drawn in lists and exports.'],
  notes: 'Nothing to see: say something instead.' });

const SWATCH = ['#fee2e2', '#ffedd5', '#fef9c3', '#dcfce7', '#ccfbf1', '#dbeafe', '#ede9fe', '#fce7f3'];
slide('tepid-lupin', 'Edge cases', { layout: 'blank', name: 'Twenty things on one slide', after: [
  text('<h2>Twenty things on one slide</h2>', `style="${at(64, 70, 900)}"`),
  ...Array.from({ length: 16 }, (_, i) => text(`<p>${i + 1}</p>`, `data-fill="${SWATCH[i % 8]}" data-stroke="muted" data-valign="middle" data-fit="fixed" data-name="Box ${i + 1}" style="${at(64 + (i % 8) * 146, 160 + Math.floor(i / 8) * 140, 130, 120)}; text-align: center; color: #111317"`)),
  line('arrow-line', 64, 456, 1152, 2, 'data-stroke="accent" data-width="4" data-from="0,0.5" data-to="1,0.5"'),
  el('picture', '<img src="robot.svg" alt="A small robot">', `style="${at(64, 480, 110, 110)}"`),
  tryIt('select all (Ctrl+A), move them together, distribute them evenly, group and ungroup; undo twenty times.', `style="${at(200, 500, 1000)}"`)],
files: { 'robot.svg': ROBOT },
slideNotes: ['<b>Shows:</b> a slide with twenty things: a heading, sixteen numbered boxes, an arrow, a picture and a line of text. (The Shapes slide has 32.)', '<b>Try:</b> rubber-band a selection, align and distribute, group; check that editing stays quick on a phone.'],
notes: 'Many things.' });

slide('willing-straw', 'Media/Pictures', { layout: 'blank', name: 'Only a picture, edge to edge', attrs: 'data-header="none" data-footer="none"', after: [
  el('picture', '<img src="landscape.svg" alt="Hills under a low sun, filling the whole slide">', `data-radius="0" style="${at(0, 0, 1280, 720)}"`)],
files: { 'landscape.svg': LANDSCAPE },
slideNotes: ['<b>Shows:</b> a slide that is one picture from edge to edge: Blank layout, the picture at 0, 0 and 1280 × 720, square corners, no header and no footer. In Portrait test the slide is narrower and the picture is drawn smaller, leaving room under it.', '<b>Try:</b> present it full screen on each device; replace the picture.'],
notes: 'Just the picture.' });

const LONGURL = 'https://example.org/a/very/long/address/that/has/no/spaces/and/keeps/going/on/and/on/through/many/folders/until/it/is/far/wider/than/the/slide/index.html?first=one&second=two&third=three&fourth=four&fifth=five#the-part-after-the-hash';
slide('smart-sherpa', 'Edge cases', { name: 'Awkward characters', areas: [
  [1, [h2('Awkward characters: &amp; &lt; &gt; " \'')]],
  [2, [text(['<p>Ampersand &amp;, less than &lt;, greater than &gt;, double quote ", single quote \', backslash \\, a tag as text: &lt;b&gt;not bold&lt;/b&gt;, an entity as text: &amp;amp;.</p>',
    '<p>Tom &amp; Jerry; 3 &lt; 5 &gt; 2; “curly” and "straight"; it\'s; a non-breaking&nbsp;space; a tab-like   run of spaces.</p>',
    '<p dir="rtl" lang="ar">سطر من اليمين إلى اليسار مع رقم 123 وكلمة slidekit.</p>',
    `<p>A very long address: <a href="${LONGURL.replace(/&/g, '&amp;')}">${LONGURL.replace(/&/g, '&amp;')}</a></p>`,
    '<p>Averyveryverylongwordwithoutanyspacesatallthatmustbreaksomewhereor<wbr>runpasttheedgeoftheslideifnothingbreaksit.</p>'], 'class="size-xs"'),
    tryIt('type each of &amp; &lt; &gt; " \' in a text box, in the slide\'s name and in a table cell; save, sync, and compare.')]]],
slideNotes: ['<b>Shows:</b> the characters that must be escaped in the file (&amp; &lt; &gt;), quotes, a backslash, a tag and an entity shown as text, a right-to-left line with left-to-right words in it, a web address of over 200 characters as a link, and a very long word with one place where it may break. The address has no place to break: if it runs past the right edge of the slide, that is what this slide is here to show.', '<b>Try:</b> edit around each character and check the file is unchanged elsewhere; copy the long link; check nothing runs past the slide on a phone.'],
notes: 'Escaping.' });

slide('artful-omelet', 'Edge cases', { layout: 'two-col', name: 'A new slide, untouched', areas: [
  [1, [text('<h2 data-placeholder>Click to add title</h2>')]],
  [2, [text('<p data-placeholder>Click to add text</p>')]],
  [3, [el('picture', '<img data-placeholder alt="">')]]],
slideNotes: ['<b>Shows:</b> a slide as the tool makes a new one: greyed placeholders ("Click to add title", "Click to add text", "Click to add picture") that are shown in the editor only, never presented or exported. It has a name, "A new slide, untouched", because it has no real heading.', '<b>Try:</b> click each placeholder and fill it in; present before and after.'],
notes: 'Placeholders are never presented.' });

// ---------------------------------------------------------------- code blocks: no indentation inside <pre>
for (const id of ['spiral-fig']) {
  const file = `${OUT}/${slides[id]}/slide.html`;
  let inside = false;
  const out = fs.readFileSync(file, 'utf8').split('\n').map((l) => {
    if (/<pre><code/.test(l)) { inside = true; return l; }
    if (inside) { if (/<\/code><\/pre>/.test(l)) inside = false; return l.replace(/^ {6}/, ''); }
    return l;
  });
  fs.writeFileSync(file, out.join('\n'));
}

// ================================================================ the library's own files
w('references.bib', `% This test library's references: plain BibTeX (the tool's format/SPEC.md, References).

@article{shannon1948,
  author = {Shannon, Claude E.},
  title = {A Mathematical Theory of Communication},
  journal = {Bell System Technical Journal},
  year = {1948},
  volume = {27},
  number = {3},
  pages = {379--423}
}

@book{knuth1984,
  author = {Donald E. Knuth},
  title = {The {\\TeX}book},
  publisher = {Addison-Wesley},
  year = {1984}
}

@misc{test-robot,
  author = {{The test library}},
  title = {A small robot},
  year = {2026},
  howpublished = {Drawn for this test library},
  note = {CC0}
}
`);
w('themes/test-teal/theme.json', JSON.stringify({ name: 'test-teal', label: 'Test teal (this library\'s own)', extends: 'generic', scheme: 'light',
  palette: { accent: '#0f766e', background: '#f0fdfa', text: '#134e4a', heading: '#042f2e', muted: '#5f7a76', panel: '#ccfbf1', alert: '#be123c', ok: '#15803d' },
  fonts: { serif: 'Caladea, Georgia, serif', heading: 'serif' },
  styles: { title: { caps: 'small' }, quote: { italic: true, colour: 'accent' }, caption: { colour: 'muted', italic: true } },
  footer: { left: '{short_title}', center: 'test-teal', right: '{n} / {total}' } }, null, 2) + '\n');
fs.copyFileSync(WT + '/app/theme/fonts/Caladea-Regular.woff2', (fs.mkdirSync(OUT + '/fonts', { recursive: true }), OUT + '/fonts/Caladea-Regular.woff2'));
fs.copyFileSync(WT + '/app/theme/fonts/Caladea-Bold.woff2', OUT + '/fonts/Caladea-Bold.woff2');
w('presentations/feature-test/brief.md', `# Feature test: brief

**Purpose:** a manual test script for slidekit. Every slide shows one group of features and says what to try.

**Audience:** whoever is testing the tool, on a desktop, a tablet and a phone.

**Key messages:**

- Everything the file format can hold appears at least once.
- One slide runs over on purpose (Text → "Too much text"); no other should.
- Slides are shared with the four smaller presentations, to test reuse, themes and slide sizes.
`);
fs.appendFileSync(OUT + '/README.md', `
## This is a test library

It was made to try slidekit's features and its syncing, not to be presented. Every slide says what it shows and
what to try; the slide notes say more. Its presentations:

- **Feature test** (\`presentations/feature-test\`): every feature, in sections: Text, Layouts, Media, Data, Presenting, Reuse, Edge cases. Theme: Generic light.
- **Reuse test** (\`presentations/reuse-test\`): slides shared with Feature test. Theme: Pitch.
- **Dark theme test** (\`presentations/dark-test\`): shapes, code, charts and a table in Generic dark, no header.
- **Portrait test** (\`presentations/portrait-test\`): a 1080 × 1350 slide size and this library's own theme, \`themes/test-teal\`.
- **LiU theme test** (\`presentations/liu-test\`): the LiU theme (green), 4:3.

Also here: a layout of the library's own (\`layouts/side-picture.json\`), references (\`references.bib\`), and two font
files in \`fonts/\` (Caladea, SIL Open Font License 1.1, copied from the tool). The pictures and the sound were made for
this library and are free to use.
`);

// ================================================================ what the tool itself writes
const { boot, call } = await import(WT + '/tests/server/harness.mjs');
const S = await boot({ lib: OUT, config: OUT + '-config', data: OUT + '-data' });
// The library's own layout, saved by the tool's own route.
const room = { x: 64, y: 36, w: 1152, h: 648 }, px = ([x, y, wd, h]) => ({ x: Math.round(room.x + x * room.w), y: Math.round(room.y + y * room.h), w: Math.round(wd * room.w), h: Math.round(h * room.h) });
const boxes = [[0, 0, 0.58, 0.2], [0, 0.2, 0.58, 0.8], [0.58, 0, 0.42, 1]];
const layout = { name: 'side-picture', label: 'Side picture', positioned: false, header: true, footer: true,
  slots: [{ ...px(boxes[0]), box: boxes[0], default: 'heading' }, { ...px(boxes[1]), box: boxes[1], default: 'text' }, { ...px(boxes[2]), box: boxes[2], default: 'picture' }], css: [] };
const saved = await call('POST', '/api/look/save', { kind: 'layout', name: 'side-picture', data: layout });
console.log('layout save:', saved.status, JSON.stringify(saved.json || saved.text).slice(0, 300));
const starter = await S.deck.with_areas(await S.deck.starter('side-picture', null, 'ripe-coyote'));
console.log(starter);
const version = /data-layout="side-picture ([0-9a-f]{4})"/.exec(starter)[1];
slide('ripe-coyote', 'Layouts', { layout: 'side-picture', version, name: 'Layout: the library\'s own', areas: [
  [1, [h2('A layout of this library\'s own')], 'data-box="0 0 0.58 0.2"'],
  [2, [text(['<ul>', '  <li>“Side picture” is in <code>layouts/</code></li>', '  <li>Its three areas are boxes, as shares of the slide</li>', '  <li>A thing alone in an area fills it</li>', '</ul>']), tryIt('open the Layout panel, edit the layout\'s areas and save.')], 'data-box="0 0.2 0.58 0.8"'],
  [3, [el('picture', '<img src="hills.png" alt="Green hills under a yellow sun">')], 'data-box="0.58 0 0.42 1"']],
files: { 'hills.png': HILLS },
slideNotes: ['<b>Shows:</b> a layout kept in the library (<code>layouts/side-picture.json</code>), made of three boxed areas: a heading, text under it and a picture down the right side. The slide holds a copy of the areas, so changing the layout later does not move it until it is applied again.',
  '<b>Try:</b> the Layout panel: edit the areas in its layout editor, save changes to Side picture, and apply it to this slide again. Make a new slide in this layout.'],
notes: 'A layout of our own.' });

// The presentations, written by the tool (deck.save): its own form of presentation.json.
const one = (slide, more = {}) => ({ slide, ...more });
const presentations = {
  'feature-test': { id: 'metric-reader', title: 'Feature test', meta: { short_title: 'Feature test', author: 'Test author', event: 'slidekit feature testing', date: 'auto', teleprompter_wpm: '130' },
    theme: { name: 'generic' }, footer: { left: '{short_title}', center: '{chapter}', right: '{n} / {total}' }, header: 'chapters', transition: 'slide',
    references: { style: 'numeric', show: 'both', order: 'appearance', title: 'References' }, colours: ['#0f766e', '#f59e0b', '#9333ea'],
    outline: [one('tidy-door'), one('north-thorn'),
      { section: 'Text', items: ['sound-eddy', 'vast-pastel', 'faint-kilt', 'rapid-wadi', 'floral-depot', 'merry-emblem', 'frank-moth', 'scenic-yuzu'].map((s) => one(s)) },
      { section: 'Layouts', items: ['serene-iamb', 'crafted-kelp', 'dry-torch', 'pewter-swing', 'flying-bonfire', 'ripe-coyote', 'lucid-rain'].map((s) => one(s)) },
      { section: 'Media', items: ['quaint-carp', 'slim-flax', 'snug-skate', 'ideal-lounge'].map((s) => one(s)) },
      { section: 'Data', items: [...['ornate-marina', 'sunny-shield', 'amused-truck', 'spiral-fig', 'astute-luge'].map((s) => one(s)), { section: 'Shapes and lines', items: [one('lanky-jug'), one('usual-newt')] }, one('rustic-lighter')] },
      { section: 'Presenting', items: [one('vaulted-route'), one('gallant-clipper'), one('hatted-foam'),
        { section: 'Backgrounds and transitions', items: [one('amber-bunk', { transition: 'fade' }), one('humid-veranda', { transition: 'slide' }), one('modern-kiosk', { transition: 'convex' })] },
        one('frisky-vellum', { hidden: true, transition: 'concave' }), one('tidy-flax', { transition: 'zoom' }), one('frothy-umber', { transition: 'none' }), one('willing-heel')] },
      { section: 'Reuse', items: [one('useful-caster'), one('cosmic-gull'), one('rare-pitcher')] },
      { section: 'Edge cases', items: [one('knotty-print'), one('polar-abbey'), one('tepid-lupin'), one('willing-straw'), one('smart-sherpa'), one('artful-omelet'), one('wooden-zest')] }] },
  'reuse-test': { id: 'nodding-panther', title: 'Reuse test', meta: { short_title: 'Reuse', author: 'Test author', event: 'Shared slides', date: 'auto' }, theme: { name: 'pitch' }, transition: 'fade',
    outline: [one('tidy-door'), one('north-thorn'), { section: 'Shared with Feature test', items: [one('useful-caster'), one('rare-pitcher'), one('ornate-marina', { hidden: true })] },
      { section: 'Pictures', items: [one('quaint-carp'), one('willing-straw')] }, one('useful-caster')] },
  'dark-test': { id: 'iced-parfait', title: 'Dark theme test', meta: { short_title: 'Dark', author: 'Test author', event: 'Generic dark, no header', date: '29 December 2026' }, theme: { name: 'generic-dark' }, header: false, transition: 'zoom',
    outline: [one('tidy-door'), one('lanky-jug'), one('spiral-fig'), one('sunny-shield'), one('ornate-marina'), one('merry-emblem')] },
  'portrait-test': { id: 'frosted-meerkat', title: 'Portrait test', meta: { short_title: 'Portrait', author: 'Test author', event: 'A slide size of its own: 1080 × 1350', date: 'auto' }, theme: { name: 'test-teal' }, size: '1080x1350', transition: 'none',
    outline: [one('tidy-door'), one('serene-iamb'), one('pewter-swing'), one('flying-bonfire'), one('lanky-jug'), one('willing-straw')] },
  'liu-test': { id: 'milky-howdah', title: 'LiU theme test', meta: { short_title: 'LiU', author: 'Test author', event: 'The LiU theme in green, 4:3', date: 'auto' }, theme: { name: 'liu', colour: 'green' }, size: '4:3', transition: 'convex',
    outline: [one('tidy-door'), one('north-thorn'), { section: 'Layouts', items: [one('crafted-kelp'), one('dry-torch'), one('flying-bonfire')] }, { section: 'Data', items: [one('amused-truck'), one('spiral-fig')] }] },
};
S.deck._INDEX && (S.deck._INDEX.generation = -1);
for (const [name, manifest] of Object.entries(presentations)) {
  for (const entry of JSON.stringify(manifest.outline).match(/"slide":"[^"]+"/g)) { const id = entry.slice(9, -1); if (!slides[id] && id !== 'wooden-zest') throw new Error(`${name} names ${id}, which was not written`); }
  await S.deck.save(name, manifest);
}
const used = new Set(Object.values(presentations).flatMap((m) => JSON.stringify(m.outline).match(/"slide":"[^"]+"/g).map((e) => e.slice(9, -1))));
console.log('slides written:', Object.keys(slides).length, 'unused:', Object.keys(slides).filter((id) => !used.has(id)).join(' ') || 'none');
