// The first page's script (index.html, and 404.html for an address opened before the tool's worker was here):
// starts the service worker that is the tool's server (sw.js), then opens the address again, which the worker
// now answers. `data-base` on the script tag is the folder the tool is hosted in, relative to the page.
(async () => {
  const say = (text) => { document.getElementById("said").textContent = text; };
  const base = new URL(document.currentScript.dataset.base || "./", document.currentScript.src).pathname;
  if (!("serviceWorker" in navigator)) return say("This browser cannot run the tool here: it has no service workers (a private window in Firefox has none; an ordinary window does).");
  const tries = Number(sessionStorage.getItem("slide-deck-start") || 0);
  if (tries > 3) { sessionStorage.removeItem("slide-deck-start"); return say("The tool did not start. Reload the page to try again; if it stays so, the browser's console says why."); }
  sessionStorage.setItem("slide-deck-start", String(tries + 1));
  try {
    await navigator.serviceWorker.register(base + "sw.js", { scope: base });
    await navigator.serviceWorker.ready;
    // (The worker takes this page over; where a browser does not say so, the page is opened again after a moment
    // all the same: a worker that is active answers a page opened anew.)
    if (!navigator.serviceWorker.controller) await new Promise((done) => { navigator.serviceWorker.addEventListener("controllerchange", done, { once: true }); setTimeout(done, 2500); });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // (What follows # is kept: a link from another device carries its token there, app/core/other-device.js. An
    // address with a # put in its own place would not be loaded again, so the page is reloaded.)
    // (What follows ? is kept too: GitHub comes back from a sign-in with ?code=…&state=…, app/core/backup.js.)
    if (location.pathname.endsWith("/index.html")) location.replace(base + location.search + location.hash); else location.reload();
  } catch (e) { say("The tool could not start: " + (e && e.message || e)); }
})();
