// Injected in 'capture' mode. Once the slide has loaded and settled, redraws it onto a
// small canvas and sends the JPEG bytes to the editor.
(() => {
  const send = (m, transfer) => parent.postMessage(Object.assign({ __deck: 1 }, m), '*', transfer || []);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function capture() {
    const W = document.documentElement.clientWidth, H = document.documentElement.clientHeight;
    const clone = document.documentElement.cloneNode(true);
    clone.querySelectorAll('script').forEach((n) => n.remove());

    // Canvases have no markup to copy, so swap each for a picture of its current content.
    const live = document.querySelectorAll('canvas');
    clone.querySelectorAll('canvas').forEach((c, i) => {
      try {
        const img = document.createElement('img');
        img.src = live[i].toDataURL();
        for (const a of ['class', 'style', 'width', 'height', 'id']) {
          if (c.hasAttribute(a)) img.setAttribute(a, c.getAttribute(a));
        }
        c.replaceWith(img);
      } catch (e) { /* tainted canvas: leave blank */ }
    });
    // Nested pages cannot be drawn; show where they are.
    clone.querySelectorAll('iframe').forEach((f) => {
      const d = document.createElement('div');
      d.className = f.className;
      d.setAttribute('style', (f.getAttribute('style') || '')
        + ';background:#1f2937;color:#cbd5e1;display:flex;align-items:center;justify-content:center;font:24px sans-serif;overflow:hidden');
      d.textContent = f.getAttribute('src') || 'embedded page';
      f.replaceWith(d);
    });

    const xml = new XMLSerializer().serializeToString(clone);
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '">'
      + '<foreignObject x="0" y="0" width="100%" height="100%">' + xml + '</foreignObject></svg>';
    const img = new Image();
    await new Promise((ok, fail) => {
      img.onload = ok;
      img.onerror = () => fail(new Error('could not render slide'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
    const init = window.__DECK_INIT__ || {};
    const w = init.thumbWidth || 320, h = Math.round(w * H / W);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.75));
    return blob.arrayBuffer();
  }

  (async () => {
    try {
      if (document.readyState !== 'complete') await new Promise((r) => addEventListener('load', r));
      if (document.fonts && document.fonts.ready) await Promise.race([document.fonts.ready, sleep(1500)]);
      await sleep(350);
      const buf = await capture();
      send({ type: 'captured', buf }, [buf]);
    } catch (e) {
      send({ type: 'captured', error: String(e && e.message || e) });
    }
  })();
})();
