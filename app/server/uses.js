// uses.py carried over (S.uses). Where a slide is used, and its likely copies (the editor's "Used in N" panel,
// editor/uses.js).
//
// A slide is one file that several presentations can show. Copies drift: a slide copied for one talk
// ("Save a copy just for this presentation", Copy on the library page, a folder copied by hand) is
// fixed in one place and stale in the other. This module lists every place that shows a slide and
// the slides that look like copies of it, and can make the presentations that show a copy show the
// slide itself instead (one commit), so a slide is fixed once.
//
// A copy is told by its words, and by what it says it was copied from: a copy the tool makes carries
// data-copy-of="<the original's id>" on its section (format SPEC §3; ./slide migrate writes it from a
// format 1 folder's suffix). Two slides count as copies when their plain words are nearly the same (a
// ratio of at least 0.75), or when one says it is a copy of the other, or both of the same slide, and
// their words are still alike (0.4). Slides with fewer than 20 characters of words are never called
// copies: an empty title slide looks like every other one.
//
// Python's difflib.SequenceMatcher is here too (uses.SequenceMatcher: what it did with autojunk=False and no junk),
// since S.py has none; routes/slides.js packs a slide's recent steps with it.
(function (root) {
  "use strict";
  const S = root.SlideServer;
  const uses = S.uses = S.uses || {};

  uses.ALIKE = 0.75;  // words this alike are a copy, whatever the folders are called
  uses.NAMED = 0.4;   // words this alike are a copy when the slide says so too (data-copy-of)
  uses.SHORT = 20;    // fewer characters of words than this: never a copy

  // ---- what Python did by itself ----
  /** round(value, 2): a half to the even digit, by the number's exact value. */
  const round2 = (value) => {
    const exact = value.toFixed(42), cut = exact.length - 40;
    if (!/^50*$/.test(exact.slice(cut))) return Number(value.toFixed(2));
    const below = exact.slice(0, cut);
    return Number(below[below.length - 1]) % 2 === 0 ? Number(below) : Number(value.toFixed(2));
  };

  /** difflib.SequenceMatcher(None, a, b, autojunk=False): a and b are lists (of lines, or of a text's characters:
   *  Array.from(text)). get_matching_blocks(), get_opcodes(), ratio() and quick_ratio(), as difflib has them. */
  class SequenceMatcher {
    constructor(a, b) {
      this.a = a; this.b = b; this.matching_blocks = null; this.opcodes = null; this.fullbcount = null;
      this.b2j = new Map();
      b.forEach((elt, i) => { if (!this.b2j.has(elt)) this.b2j.set(elt, []); this.b2j.get(elt).push(i); });
    }

    /** The longest matching block in a[alo:ahi] and b[blo:bhi]: [i, j, k]; the earliest in a, then in b. */
    find_longest_match(alo, ahi, blo, bhi) {
      const a = this.a, b = this.b, b2j = this.b2j;
      let besti = alo, bestj = blo, bestsize = 0;
      let j2len = new Map();
      for (let i = alo; i < ahi; i++) {
        const newj2len = new Map();
        for (const j of b2j.get(a[i]) || []) {
          if (j < blo) continue;
          if (j >= bhi) break;
          const k = (j2len.get(j - 1) || 0) + 1;
          newj2len.set(j, k);
          if (k > bestsize) { besti = i - k + 1; bestj = j - k + 1; bestsize = k; }
        }
        j2len = newj2len;
      }
      while (besti > alo && bestj > blo && a[besti - 1] === b[bestj - 1]) { besti -= 1; bestj -= 1; bestsize += 1; }
      while (besti + bestsize < ahi && bestj + bestsize < bhi && a[besti + bestsize] === b[bestj + bestsize]) bestsize += 1;
      return [besti, bestj, bestsize];
    }

    /** [[i, j, n], …]: a[i:i+n] == b[j:j+n], in order; the last is [len(a), len(b), 0]. */
    get_matching_blocks() {
      if (this.matching_blocks !== null) return this.matching_blocks;
      const la = this.a.length, lb = this.b.length;
      const queue = [[0, la, 0, lb]], found = [];
      while (queue.length) {
        const [alo, ahi, blo, bhi] = queue.pop();
        const [i, j, k] = this.find_longest_match(alo, ahi, blo, bhi);
        if (k) {
          found.push([i, j, k]);
          if (alo < i && blo < j) queue.push([alo, i, blo, j]);
          if (i + k < ahi && j + k < bhi) queue.push([i + k, ahi, j + k, bhi]);
        }
      }
      found.sort((x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2]);
      // Blocks that touch are one block.
      let i1 = 0, j1 = 0, k1 = 0;
      const blocks = [];
      for (const [i2, j2, k2] of found) {
        if (i1 + k1 === i2 && j1 + k1 === j2) k1 += k2;
        else {
          if (k1) blocks.push([i1, j1, k1]);
          i1 = i2; j1 = j2; k1 = k2;
        }
      }
      if (k1) blocks.push([i1, j1, k1]);
      blocks.push([la, lb, 0]);
      this.matching_blocks = blocks;
      return blocks;
    }

    /** [[tag, i1, i2, j1, j2], …]: how to turn a into b; tag is "replace", "delete", "insert" or "equal". */
    get_opcodes() {
      if (this.opcodes !== null) return this.opcodes;
      let i = 0, j = 0;
      const answer = this.opcodes = [];
      for (const [ai, bj, size] of this.get_matching_blocks()) {
        const tag = i < ai && j < bj ? "replace" : i < ai ? "delete" : j < bj ? "insert" : "";
        if (tag) answer.push([tag, i, ai, j, bj]);
        i = ai + size; j = bj + size;
        if (size) answer.push(["equal", ai, i, bj, j]);
      }
      return answer;
    }

    /** How alike the two are, 0 to 1: twice what matches over the length of both. */
    ratio() {
      const matches = this.get_matching_blocks().reduce((sum, block) => sum + block[2], 0);
      const length = this.a.length + this.b.length;
      return length ? 2.0 * matches / length : 1.0;
    }

    /** An upper bound on ratio(), quickly: what the two have in common whatever its order. */
    quick_ratio() {
      if (this.fullbcount === null) {
        this.fullbcount = new Map();
        for (const elt of this.b) this.fullbcount.set(elt, (this.fullbcount.get(elt) || 0) + 1);
      }
      const avail = new Map();
      let matches = 0;
      for (const elt of this.a) {
        const numb = avail.has(elt) ? avail.get(elt) : this.fullbcount.get(elt) || 0;
        avail.set(elt, numb - 1);
        if (numb > 0) matches += 1;
      }
      const length = this.a.length + this.b.length;
      return length ? 2.0 * matches / length : 1.0;
    }
  }
  uses.SequenceMatcher = SequenceMatcher;

  /** Every place that shows `slide`, presentation by presentation, in the library's order:
   *  [{"talk", "title", "places": [{"n" (its number in the editor, hidden ones counted),
   *  "shown" (its number when presented, 0 when hidden), "section" (the innermost section's
   *  title, or ""), "hidden"}]}]. */
  uses.places = async (slide) => {
    slide = await S.deck.key_of(slide);
    const talks = new Map();  // (a presentation may be named as a number is, "2024": a Map keeps the order)
    for (const [other, use] of await S.deck.slide_uses()) {
      if (other === slide) {
        if (!talks.has(use.talk)) talks.set(use.talk, { talk: use.talk, title: use.title, places: [] });
        talks.get(use.talk).places.push({ n: use.n, shown: use.shown, section: use.section, hidden: use.hidden });
      }
    }
    return [...talks.values()];
  };

  /** Whether one of the two says it is a copy of the other, or both of the same slide (data-copy-of). */
  uses._named = (mine, other) => {
    if (mine.copyOf && (mine.copyOf === other.id || mine.copyOf === other.copyOf)) return true;
    return !!(other.copyOf && other.copyOf === mine.id);
  };

  /** The slides that look like copies of `slide`, most alike first:
   *  [{"slide", "id", "folder", "title", "alike" (0..1), "uses": [{"talk", "title", "n", "shown"}]}]. */
  uses.copies = async (slide) => {
    slide = await S.deck.key_of(slide);
    const [, slides] = await S.deck.library();
    const mine = slides.find((s) => s.slide === slide);
    const text = mine ? Array.from(mine.text) : [];  // (characters, as Python counts them)
    if (!mine || text.length < uses.SHORT) return [];
    const found = [];
    for (const other of slides) {
      const theirs = Array.from(other.text);
      if (other.slide === slide || theirs.length < uses.SHORT) continue;
      const named = uses._named(mine, other);
      const match = new SequenceMatcher(text, theirs);
      // (quick_ratio is an upper bound and cheap: most slides are passed over by it alone.)
      if (match.quick_ratio() < (named ? uses.NAMED : uses.ALIKE)) continue;
      const alike = match.ratio();
      if (alike >= uses.ALIKE || (named && alike >= uses.NAMED)) {
        found.push({ slide: other.slide, id: other.id, folder: other.folder, title: other.title, alike: round2(alike),
          uses: other.uses.map((u) => ({ talk: u.talk, title: u.title, n: u.n, shown: u.shown })) });
      }
    }
    return S.py.sorted(found, (c) => -c.alike);
  };

  /** Every presentation that shows `copy` shows `slide` in its place instead, at the same places
   *  with the same hidden and transition settings. The copy's folder stays in the library (unused
   *  now; the library page can delete it). Returns [the presentations changed, files written]. */
  uses.use_instead = async (copy, slide) => {
    copy = await S.deck.key_of(copy); slide = await S.deck.key_of(slide);
    await S.deck.slide_path(copy);
    await S.deck.slide_path(slide);
    if (copy === slide) throw new S.DeckError("that is the same slide");
    const changed = [], written = [];
    for (const [name, manifest] of await S.deck.manifests()) {
      const found = (await S.deck.walk(manifest.outline)).filter((e) => e.slide === copy);
      if (!found.length) continue;
      for (const entry of found) entry.item.slide = slide;
      written.push(await S.deck.save(name, manifest));
      changed.push(name);
    }
    return [changed, written];
  };
})(typeof self !== "undefined" ? self : globalThis);
// Not carried over: nothing.
