// The slide player. A plain script with no dependencies, because the same source is used
// by "Present" in the editor and copied verbatim into every exported file.
//
//   SlidePlayer(rootElement, { ids, width, height, getSlide(i) -> Promise<{html}|{embed}>, start, onExit })
(function () {
  var TOKEN = '"__DECK_INIT_7f3a__"';
  var CSS = '.sp-root{position:fixed;inset:0;background:#000;z-index:1000;outline:none;overflow:hidden}'
    + '.sp-holder{position:absolute;left:50%;top:50%;transform-origin:0 0}'
    + '.sp-frame{border:0;display:block;background:#fff;width:100%;height:100%}'
    + '.sp-msg{color:#ccc;font:20px system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100%;background:#111}'
    + '.sp-bar{position:absolute;bottom:12px;left:50%;transform:translateX(-50%);display:flex;gap:4px;align-items:center;'
    + 'background:rgba(20,20,20,.8);color:#fff;border-radius:10px;padding:4px 6px;font:14px system-ui,sans-serif;opacity:.25;transition:opacity .2s}'
    + '.sp-bar:hover,.sp-bar:focus-within{opacity:1}'
    + '.sp-bar button{all:unset;cursor:pointer;padding:6px 10px;border-radius:6px;font:inherit;color:inherit}'
    + '.sp-bar button:hover{background:rgba(255,255,255,.15)}.sp-bar span{padding:0 8px;min-width:56px;text-align:center}';

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text) n.textContent = text;
    return n;
  }

  function SlidePlayer(root, opts) {
    var ids = opts.ids, count = ids.length, W = opts.width, H = opts.height;
    var index = -1, frame = null, state = {}, ticket = 0;

    if (!document.getElementById('sp-css')) {
      var st = el('style');
      st.id = 'sp-css';
      st.textContent = CSS;
      document.head.appendChild(st);
    }
    root.classList.add('sp-root');
    root.tabIndex = 0;
    root.textContent = '';
    var holder = root.appendChild(el('div', 'sp-holder'));
    holder.style.width = W + 'px';
    holder.style.height = H + 'px';
    var bar = root.appendChild(el('div', 'sp-bar'));
    var counter = el('span');
    function button(label, title, fn) {
      var b = el('button', '', label);
      b.title = title;
      b.addEventListener('click', function () { fn(); root.focus(); });
      bar.appendChild(b);
    }
    button('‹', 'Previous', function () { show(index - 1); });
    bar.appendChild(counter);
    button('›', 'Next', function () { show(index + 1); });
    button('⛶', 'Full screen (F)', fullscreen);
    if (opts.onExit) button('✕', 'Exit (Esc)', opts.onExit);

    function fit() {
      var s = Math.min(root.clientWidth / W, root.clientHeight / H) || 1;
      holder.style.transform = 'scale(' + s + ') translate(-50%,-50%)';
    }

    function fullscreen() {
      if (document.fullscreenElement) document.exitFullscreen();
      else if (root.requestFullscreen) root.requestFullscreen().catch(function () {});
    }

    function show(i) {
      i = Math.max(0, Math.min(count - 1, i));
      if (i === index) return;
      var mine = ++ticket;
      Promise.resolve(opts.getSlide(i)).then(function (s) {
        if (mine !== ticket) return;
        index = i;
        counter.textContent = (i + 1) + ' / ' + count;
        var node;
        if (s.embed) {
          var url = null;
          try { url = new URL(s.embed); } catch (e) { /* invalid */ }
          if (url && /^https?:$/.test(url.protocol) && url.origin !== location.origin) {
            node = el('iframe', 'sp-frame');
            // A web page from another site: it keeps its own origin and cannot touch this one.
            node.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms allow-popups');
            node.setAttribute('referrerpolicy', 'no-referrer');
            node.src = url.href;
          } else node = el('div', 'sp-msg', 'This embed address cannot be shown.');
        } else {
          node = el('iframe', 'sp-frame');
          // Slide code runs in a sealed frame with its own throwaway origin.
          node.setAttribute('sandbox', 'allow-scripts');
          var init = JSON.stringify({ state: state, index: i, count: count, id: ids[i] }).replace(/</g, '\\u003c');
          node.srcdoc = s.html.replace(TOKEN, function () { return init; });
        }
        frame = node;
        holder.textContent = '';
        holder.appendChild(node);
        if (opts.onShow) opts.onShow(i);
      }, function (err) {
        if (mine !== ticket) return;
        holder.textContent = '';
        holder.appendChild(el('div', 'sp-msg', 'Could not load slide: ' + err.message));
      });
    }

    function nav(to) {
      if (to === 'next') show(index + 1);
      else if (to === 'prev') show(index - 1);
      else if (typeof to === 'number') show(to - 1);
      else if (typeof to === 'string' && ids.indexOf(to) >= 0) show(ids.indexOf(to));
    }

    function key(k) {
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || k === ' ') show(index + 1);
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp') show(index - 1);
      else if (k === 'Home') show(0);
      else if (k === 'End') show(count - 1);
      else if (k === 'f' || k === 'F') fullscreen();
      else if (k === 'Escape' && opts.onExit && !document.fullscreenElement) opts.onExit();
      else return false;
      return true;
    }

    function onMessage(e) {
      var m = e.data;
      if (!frame || e.source !== frame.contentWindow || !m || m.__deck !== 1) return;
      if (m.type === 'state') state[m.key] = m.value;
      else if (m.type === 'nav') nav(m.to);
      else if (m.type === 'key') key(m.key);
    }
    function onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && e.target.tagName === 'BUTTON' && e.key === ' ') return;
      if (key(e.key)) e.preventDefault();
    }

    window.addEventListener('message', onMessage);
    window.addEventListener('resize', fit);
    root.addEventListener('keydown', onKey);
    fit();
    show(opts.start || 0);
    root.focus();

    return {
      show: show,
      index: function () { return index; },
      destroy: function () {
        ticket++;
        window.removeEventListener('message', onMessage);
        window.removeEventListener('resize', fit);
        root.removeEventListener('keydown', onKey);
        root.textContent = '';
        root.classList.remove('sp-root');
      },
    };
  }

  window.SlidePlayer = SlidePlayer;
})();
