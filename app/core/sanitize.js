// sanitize.js: what a reader must not run (format/SPEC.md, "What a reader must not run"), taken out of a slide before it
// is drawn, as window.SlideSanitize. A slide file may come from someone else (a shared library, an imported presentation,
// HTML pasted in), and the pages run on the tool's own address with the right to call its API: a slide's script would
// run with those rights. So every slide is parsed inert (a <template>: nothing in it runs or loads) and cleaned before it
// goes into the page. Taken out: <script> (an SVG one too), <iframe>, <object>, <embed>, <frame>, <frameset>, <applet>,
// <portal>, <fencedframe>, <base>, <link>, <meta http-equiv>; every attribute whose name starts with "on"; srcdoc;
// reveal.js's data-background-iframe (an iframe by another name); a javascript: or vbscript: address, or a data: one that
// is HTML or script, in an attribute that holds an address (href, src, xlink:href, action, formaction, poster, srcset…);
// a style holding a javascript: address; an SVG animation that sets one. Nothing else changes: <style>, a link, a
// picture, a shape, a video and maths are left as they are. Only what is drawn is cleaned: the editor's tree is the
// file's, and a file is never rewritten for being opened. The tool's own frames (a video's player, a live slide link) are
// made after this, from the slide's <youtube-video> and <figure data-embed>, so they keep working.
// app/backend's export writes slides cleaned by the same rules in Python (format/sanitize.py); tests/sandbox-check.py
// holds the two to the same cases. Loaded before theme/deck.js on every page that draws slides, and in an exported file.
// A slide's own code (Benjamin, 2026-12-26: "I want to be able to run code"; the preference slides.scripts, on by
// default): where a slide is shown (never where it is edited, nor in a picture of it) theme/deck.js asks for the slide
// with its code kept, element(el, true): a <script>, the on… attributes and a javascript: address stay, and deck.js
// runs the scripts once the slide is in the page. Everything else above is still taken out, and so is all of it
// inside the slide's notes (their text is shown on other pages: the presenter view, Read). With the preference off
// nothing changes from the above.
window.SlideSanitize = (() => {
  const DROP = new Set(["script", "iframe", "object", "embed", "frame", "frameset", "applet", "portal", "fencedframe", "base", "link"]);
  const ADDRESS = new Set(["href", "xlink:href", "src", "action", "formaction", "poster", "data", "data-src", "codebase", "background",
    "lowsrc", "dynsrc", "cite", "longdesc", "ping", "data-background-image", "data-background-video", "data-preview-link"]);
  const LISTS = new Set(["srcset", "style"]); // (several addresses in one value: any javascript: one at all)
  const ATTRIBUTES = new Set(["srcdoc", "data-background-iframe"]);
  const ANIMATION = new Set(["animate", "set", "animatetransform", "animatemotion"]);
  const ANIMATED = ["to", "from", "values", "by"];
  const BAD_DATA = /^data:\s*(?:text\/html|application\/xhtml\+xml|(?:text|application)\/xml|(?:text|application)\/(?:x-)?(?:java|ecma|vb)script)\b/;
  // An address as the browser reads it: tabs and line breaks anywhere and leading control characters and spaces do not
  // count; the scheme in any case. (Character references are already read by the parser: &#106;avascript: is javascript:.)
  function unsafeUrl(value) {
    const v = String(value || "").replace(/[\t\n\r]/g, "").replace(/^[\u0000- ]+/, "").toLowerCase();
    return v.startsWith("javascript:") || v.startsWith("vbscript:") || BAD_DATA.test(v);
  }
  // A value holding several addresses (srcset, a style's url()): a javascript: or vbscript: one anywhere in it.
  const holdsScript = (value) => /(?:java|vb)script:/i.test(String(value || "").replace(/[\u0000- ]/g, ""));

  // A script a browser would run: no type, a JavaScript one, or a module. Any other type is data (a template, JSON,
  // TeX) and never runs.
  const JS_TYPE = /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i;
  const runs = (el) => el.localName === "script" && (!(el.getAttribute("type") || "").trim() || JS_TYPE.test(el.getAttribute("type").trim()));
  const javascript = (value) => String(value || "").replace(/[\t\n\r]/g, "").replace(/^[\u0000- ]+/, "").toLowerCase().startsWith("javascript:");
  // Whether an element is code of the slide's own: a script that runs, a handler, a javascript: address.
  function code(el) {
    if (el.localName === "script") return runs(el);
    for (const { name, value } of el.attributes) {
      const lower = name.toLowerCase();
      if (lower.startsWith("on") || (ADDRESS.has(lower) && javascript(value))) return true;
    }
    return false;
  }

  // One element made safe in place: true when anything was taken out (the element itself, or attributes of it).
  // `keep` (the slide's own code runs here): a <script>, the handlers and a javascript: address stay.
  function element(el, keep) {
    const tag = el.localName;
    if (keep && tag === "script") return false;
    if (DROP.has(tag) || (tag === "meta" && el.hasAttribute("http-equiv"))
        || (ANIMATION.has(tag.toLowerCase()) && ANIMATED.some((name) => holdsScript(el.getAttribute(name))))) {
      el.remove();
      return true;
    }
    let out = false;
    for (let k = el.attributes.length - 1; k >= 0; k -= 1) {
      const { name, value } = el.attributes[k];
      const lower = name.toLowerCase();
      if (keep && (lower.startsWith("on") || (ADDRESS.has(lower) && javascript(value)))) continue;
      if (lower.startsWith("on") || ATTRIBUTES.has(lower) || (ADDRESS.has(lower) && unsafeUrl(value)) || (LISTS.has(lower) && holdsScript(value))) {
        el.removeAttribute(name);
        out = true;
      }
    }
    return out;
  }
  // Everything under `root` (a fragment or an element, inert) made safe; how many elements had something taken out.
  function clean(root) {
    let n = 0;
    if (root.nodeType === 1 && element(root)) n += 1;
    for (const el of root.querySelectorAll("*")) if (element(el)) n += 1;
    return n;
  }
  // HTML text as a fragment, parsed inert and cleaned (fragment.removed: how many were cleaned); what is appended from it
  // joins the page then.
  function fragment(text) {
    const t = document.createElement("template");
    t.innerHTML = text;
    t.content.removed = clean(t.content);
    return t.content;
  }
  // HTML text cleaned, as text (for a page that puts HTML in with innerHTML).
  function html(text) {
    const t = document.createElement("template");
    t.innerHTML = text;
    clean(t.content);
    return t.innerHTML;
  }
  // A message from a window of the tool's own (Benjamin, 2026-12-10): of this page's origin, and from one of `windows`
  // (by default this page itself, its parent, its opener and its own frames: the cockpit, its previews, the audience's
  // window, Read inside the cockpit). An exported file opened from disk has no origin to compare ("null"): there the
  // window alone decides. Every page that draws slides loads this file, the cockpit too, so the test is here.
  function fromOurs(event, windows) {
    if (location.protocol !== "file:" && event.origin !== location.origin) return false;
    const from = event.source;
    if (!from) return false;
    if (windows) return windows.some((w) => w && w === from);
    if (from === window || from === window.parent || from === window.opener) return true;
    for (let k = 0; k < window.frames.length; k += 1) if (window.frames[k] === from) return true;
    return false;
  }
  return { element, clean, fragment, html, unsafeUrl, fromOurs, code, runs };
})();
