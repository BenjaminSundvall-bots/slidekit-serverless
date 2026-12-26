// richpaste.js: what is pasted from Word, Google Docs, a web page or an email keeps its bold, italic,
// underline, strikethrough, links, lists and tables, cleaned to the slide's own markup (review item 7).
// Fonts, colours, sizes and spacing from elsewhere are dropped: the slide's theme decides those, as
// PowerPoint's "Use destination theme". The editor (editor.js, paste) asks read(html) for blocks:
//   { tag: "p", html }                         a paragraph of inline markup
//   { tag: "ul" | "ol", items: [{ html, level }] }   a list, levels 1–3
//   { tag: "table", rows: [[html, …], …], head }     a table, its first row a header when it was one
// and gets null when nothing but plain words came, so that plain text is pasted as before.
(function () {
  const BLOCK = /^(address|article|aside|blockquote|dd|div|dl|dt|figcaption|figure|footer|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|table|tbody|td|tfoot|th|thead|tr|ul)$/;
  const SKIP = /^(head|meta|title|style|script|link|xml|template|colgroup|col)$/;
  const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const attribute = (s) => escape(s).replace(/"/g, "&quot;");

  // Word marks a list's bullet or number as a span of its own ("mso-list:Ignore"): not words.
  const wordMarker = (el) => /mso-list:\s*ignore/i.test(el.getAttribute("style") || "");
  const hasBlock = (el) => [...el.children].some((kid) => BLOCK.test(kid.localName) || (!SKIP.test(kid.localName) && hasBlock(kid)));

  // The inline markup of a node's content: b, i, u, s, sup, sub, code, a and br, from tags or from styles
  // (Google Docs writes bold as font-weight:700 on a span, and wraps everything in a b of weight normal).
  function inline(node, inLink) {
    let out = "";
    for (const kid of node.childNodes) {
      if (kid.nodeType === 3) { out += escape(kid.data.replace(/[\s ]+/g, " ")); continue; }
      if (kid.nodeType !== 1) continue;
      const tag = kid.localName;
      if (SKIP.test(tag) || wordMarker(kid)) continue;
      if (tag === "br") { out += "<br>"; continue; }
      if (tag === "img") continue;
      const style = (kid.getAttribute("style") || "").toLowerCase();
      const weight = (style.match(/font-weight:\s*([a-z0-9]+)/) || [])[1];
      const bold = weight ? weight === "bold" || weight === "bolder" || Number(weight) >= 600 : /^(b|strong)$/.test(tag);
      const italic = /font-style:\s*italic/.test(style) || /^(i|em)$/.test(tag) && !/font-style:\s*normal/.test(style);
      const line = (style.match(/text-decoration(?:-line)?:\s*([^;]+)/) || [])[1] || "";
      const under = !inLink && (tag === "u" || line.includes("underline"));
      const strike = /^(s|strike|del)$/.test(tag) || line.includes("line-through");
      const up = tag === "sup" || /vertical-align:\s*super/.test(style), down = tag === "sub" || /vertical-align:\s*sub/.test(style);
      const code = /^(code|kbd|samp|tt)$/.test(tag);
      const href = tag === "a" && /^(https?:|mailto:)/i.test(kid.getAttribute("href") || "") ? kid.getAttribute("href") : "";
      let inner = inline(kid, inLink || !!href);
      if (!inner.replace(/<br>/g, "").trim()) { out += inner; continue; }
      for (const [on, t] of [[code, "code"], [down, "sub"], [up, "sup"], [strike, "s"], [under, "u"], [italic, "i"], [bold, "b"]]) if (on) inner = `<${t}>${inner}</${t}>`;
      if (href) inner = `<a href="${attribute(href)}">${inner}</a>`;
      out += inner;
    }
    return out;
  }
  const tidy = (html) => html.replace(/^(\s|<br>)+|(\s|<br>)+$/g, "").replace(/ {2,}/g, " ").replace(/<\/(b|i|u|s)><\1>/g, "");

  // The blocks of a piece of HTML, in order.
  function blocks(root) {
    const out = [];
    let run = "", wordList = null;
    const flush = () => { const html = tidy(run); run = ""; if (html) out.push({ tag: "p", html }); };
    const endWordList = () => { wordList = null; };
    const listOf = (el, level, items) => {
      for (const li of el.children) {
        if (li.localName === "ul" || li.localName === "ol") { listOf(li, Math.min(3, level + 1), items); continue; }
        if (li.localName !== "li") continue;
        const own = document.createElement("div");
        for (const kid of li.childNodes) if (!(kid.nodeType === 1 && /^(ul|ol)$/.test(kid.localName))) own.append(kid.cloneNode(true));
        const html = hasBlock(own) ? blocks(own).map((b) => b.html || "").filter(Boolean).join("<br>") : tidy(inline(own));
        if (html) items.push({ html, level });
        for (const kid of li.children) if (/^(ul|ol)$/.test(kid.localName)) listOf(kid, Math.min(3, level + 1), items);
      }
    };
    const walk = (node) => {
      for (const kid of node.childNodes) {
        if (kid.nodeType === 3) { if (kid.data.trim()) { endWordList(); run += escape(kid.data.replace(/[\s ]+/g, " ")); } continue; }
        if (kid.nodeType !== 1 || SKIP.test(kid.localName)) continue;
        const tag = kid.localName, style = kid.getAttribute("style") || "";
        // A Word list paragraph: a bullet of the list it continues (its level from "level2"), numbered when its marker is.
        const level = (style.match(/mso-list:[^;]*level(\d)/i) || [])[1];
        if (tag === "p" && (level || /MsoListParagraph/i.test(kid.className))) {
          flush();
          const marker = [...kid.querySelectorAll("span")].find(wordMarker);
          const numbered = !!marker && /^\s*[\w]{1,3}[.)]/.test(marker.textContent);
          if (!wordList) { wordList = { tag: numbered ? "ol" : "ul", items: [] }; out.push(wordList); }
          const html = tidy(inline(kid));
          if (html) wordList.items.push({ html, level: Math.min(3, Number(level) || 1) });
          continue;
        }
        if (tag === "ul" || tag === "ol") { flush(); endWordList(); const items = []; listOf(kid, 1, items); if (items.length) out.push({ tag, items }); continue; }
        if (tag === "table") {
          flush(); endWordList();
          const rows = [...kid.querySelectorAll("tr")].filter((tr) => tr.closest("table") === kid)
            .map((tr) => [...tr.children].filter((c) => /^t[dh]$/.test(c.localName)).map((c) => tidy(hasBlock(c) ? blocks(c).map((b) => b.html || "").join("<br>") : inline(c))));
          if (rows.length) out.push({ tag: "table", rows, head: !!kid.querySelector("thead, tr:first-child > th") });
          continue;
        }
        if (BLOCK.test(tag) || hasBlock(kid)) {
          flush(); endWordList();
          if (hasBlock(kid)) { walk(kid); flush(); continue; }
          const html = tidy(/^h[1-6]$/.test(tag) ? `<b>${inline(kid)}</b>` : inline(kid));
          if (html && html !== "<b></b>") out.push({ tag: "p", html });
          continue;
        }
        endWordList();
        run += inline({ childNodes: [kid] });
      }
    };
    walk(root);
    flush();
    return out;
  }

  // What the clipboard's HTML holds, or null when it is only plain words (no markup, no list, no table).
  function read(html) {
    if (!html || !/<[a-z]/i.test(html)) return null;
    const doc = new DOMParser().parseFromString(html, "text/html");
    const found = blocks(doc.body);
    if (!found.length) return null;
    const rich = found.some((b) => b.tag !== "p" || /<(b|i|u|s|a|sup|sub|code)\b/.test(b.html));
    return rich ? found : null;
  }

  // The blocks as elements of a slide (each a thing of its own): paragraphs, lists with levels, a table.
  function elements(found) {
    return found.map((b) => {
      if (b.tag === "p") { const p = document.createElement("p"); p.innerHTML = b.html; return p; }
      if (b.tag === "ul" || b.tag === "ol") {
        const list = document.createElement(b.tag);
        for (const item of b.items) {
          const li = document.createElement("li");
          if (item.level > 1) li.className = "level-" + item.level;
          li.innerHTML = item.html;
          list.append(li);
        }
        return list;
      }
      const table = document.createElement("table");
      table.className = "deck-table";
      const width = Math.max(...b.rows.map((r) => r.length));
      const row = (cells, tag) => { const tr = document.createElement("tr"); for (let k = 0; k < width; k += 1) { const c = document.createElement(tag); c.innerHTML = cells[k] || ""; tr.append(c); } return tr; };
      const body = document.createElement("tbody");
      b.rows.forEach((cells, k) => {
        if (k === 0 && b.head) { const head = document.createElement("thead"); head.append(row(cells, "th")); table.append(head); } else body.append(row(cells, "td"));
      });
      if (body.children.length) table.append(body);
      return table;
    });
  }
  // The blocks as lines of inline markup (pasted while typing: a line per paragraph or point), with each point's level.
  const lines = (found) => found.flatMap((b) => (b.tag === "p" ? [{ html: b.html, level: 1 }] : b.tag === "table" ? b.rows.map((r) => ({ html: r.filter(Boolean).join(" · "), level: 1 })) : b.items));

  window.SlideRichPaste = { read, elements, lines };
})();
