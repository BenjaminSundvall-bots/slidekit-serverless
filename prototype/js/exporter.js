// Packages the deck into one standalone HTML file: the player plus every compiled slide.
import { compileSlide, parseSlide } from './compile.js';
import { readSlide } from './projects.js';
import { escapeHtml } from './util.js';

export async function compileDeckSlide(pid, deck, i) {
  const sid = deck.slides[i];
  const doc = parseSlide(await readSlide(pid, sid));
  return compileSlide(pid, sid, doc, { mode: 'run', width: deck.width, height: deck.height });
}

export async function exportDeck(pid, deck) {
  const slides = [];
  for (let i = 0; i < deck.slides.length; i++) slides.push(await compileDeckSlide(pid, deck, i));
  const player = await fetch(new URL('./player.js', import.meta.url)).then((r) => r.text());
  const data = JSON.stringify({ ids: deck.slides, width: deck.width, height: deck.height, slides })
    .replace(/</g, '\\u003c');

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(deck.title || 'Presentation')}</title>
<style>html,body{margin:0;height:100%;background:#000}</style>
</head>
<body>
<div id="player"></div>
<script type="application/json" id="deck-data">${data}</script>
<script>
${player.replace(/<\/script/gi, '<\\/script')}
</script>
<script>
(function () {
  var d = JSON.parse(document.getElementById('deck-data').textContent);
  var start = Math.max(0, (parseInt(location.hash.slice(1), 10) || 1) - 1);
  SlidePlayer(document.getElementById('player'), {
    ids: d.ids, width: d.width, height: d.height, start: start,
    getSlide: function (i) { return d.slides[i]; },
    onShow: function (i) { try { history.replaceState(null, '', '#' + (i + 1)); } catch (e) {} }
  });
})();
</script>
</body>
</html>
`;
  return new Blob([html], { type: 'text/html' });
}
