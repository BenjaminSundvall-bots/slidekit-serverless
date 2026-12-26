// fuzzy.js: the one search scorer of the tool, and the marking of what it matched. Used by Reuse
// slides in the editor (outline.js), the speaker view's overview (theme/deck.js) and an exported
// file's overview (inlined by ./slide export). No DOM but in marked(), no dependencies.
//
// A query is words; every word must match somewhere. Each item has fields, each with a weight
// and whether letters in order may match it ("hdng" finds "A heading"): a match at the start of
// the field scores 3, at the start of a word 2.2, inside a word 1.2; letters in order score less,
// more when they start words, and only within a short span. A word's score is its best field's
// score times that field's weight; an item's score is the sum over the words.
(() => {
  const BOUNDARY = /[\s/_.\-›:,()]/;

  // One word in one (lower-cased) field: [score, the matched letters' places] or null.
  function match(hay, word, fuzzy) {
    if (!hay) return null;
    const at = hay.indexOf(word);
    if (at >= 0) {
      const places = Array.from({ length: word.length }, (_, k) => at + k);
      return [at === 0 ? 3 : BOUNDARY.test(hay[at - 1]) ? 2.2 : 1.2, places];
    }
    if (!fuzzy || word.length < 2) return null;
    const places = [];
    let i = 0;
    for (const ch of word) { i = hay.indexOf(ch, i); if (i < 0) return null; places.push(i); i += 1; }
    const spread = places[places.length - 1] - places[0] + 1;
    if (spread > word.length * 3 + 3) return null;
    const starts = places.filter((p) => p === 0 || BOUNDARY.test(hay[p - 1])).length;
    return [(0.5 + 0.4 * starts / places.length) * word.length / spread, places];
  }

  // Scores one item: `fields` is [[key, weight, fuzzy], …] over the item's lower-cased texts.
  // Returns {score, marks: {key: Set of places}} or null when a word matches nowhere. Places
  // are collected only for the keys named in `marking`.
  function score(item, words, fields, marking) {
    let total = 0;
    const marks = {};
    for (const key of marking || []) marks[key] = new Set();
    for (const w of words) {
      let best = 0;
      for (const [key, weight, fuzzy] of fields) {
        const m = match(item[key], w, fuzzy);
        if (!m) continue;
        best = Math.max(best, m[0] * weight);
        if (marks[key]) m[1].forEach((p) => marks[key].add(p));
      }
      if (!best) return null;
      total += best;
    }
    return { score: total, marks };
  }

  const words = (query) => String(query || "").toLowerCase().split(/\s+/).filter(Boolean);

  // The text with the matched letters in <mark>, as a fragment (text only, never parsed as HTML).
  function marked(text, places) {
    const out = document.createDocumentFragment();
    let run = "", on = false;
    const flush = () => {
      if (!run) return;
      if (on) { const m = document.createElement("mark"); m.textContent = run; out.append(m); } else out.append(run);
      run = "";
    };
    [...String(text || "")].forEach((ch, k) => { const m = !!places && places.has(k); if (m !== on) { flush(); on = m; } run += ch; });
    flush();
    return out;
  }

  window.SlideFuzzy = { match, score, words, marked };
})();
