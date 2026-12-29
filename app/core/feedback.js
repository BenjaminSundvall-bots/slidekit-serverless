// feedback.js: Feedback (the editor's top right, Help → Send feedback…, the library page's View menu) opens a new issue
// on the tool's GitHub repository in a new tab, its description begun: three questions, then a line of facts (the version and its
// commit, the browser, the system, the page, the window's size). Nothing of the person's: no slide text, name, id or
// path. The address asks GitHub for the label feedback (given when the repository has that label and the person may set it).
// Nothing is sent by the tool: the issue is written and submitted on GitHub (a GitHub account is needed). ISSUES is the one place that holds the
// project's address (scripts/docs-site.py reads it here for the docs pages' "Something wrong or missing?").
(() => {
  const ISSUES = "https://github.com/BenjaminSundvall-bots/slidekit-serverless/issues/new";

  // The browser and the system in words, from what the browser says of itself: "Firefox 140.0", "Linux".
  function browser(ua = navigator.userAgent) {
    for (const [name, mark] of [["Edge", "Edg"], ["Opera", "OPR"], ["Firefox", "Firefox"], ["Chrome", "Chrome"], ["Safari", "Version"]]) {
      const found = ua.match(new RegExp(mark + "/([\\d.]+)"));
      if (found) return `${name} ${found[1]}`;
    }
    return "another browser";
  }
  function system(ua = navigator.userAgent) {
    const found = [["Android", /Android/], ["iOS", /iPhone|iPad/], ["Windows", /Windows/], ["macOS", /Mac OS X/], ["ChromeOS", /CrOS/], ["Linux", /Linux/]].find(([, mark]) => mark.test(ua));
    return found ? found[0] : "another system";
  }

  // The address of a new issue; page a short name ("editor", "library"). The title is the person's to write.
  function url({ page = "", version = "", build = "" } = {}) {
    const facts = [`${window.SlideCore.product} ${version || "(version unknown)"}${build ? ` (${build})` : ""}`, browser(), system(), page, `window ${innerWidth} × ${innerHeight}`].filter(Boolean).join(", ");
    const q = new URLSearchParams();
    q.set("labels", "feedback");
    q.set("body", ["**What happened, or your idea**", "", "", "**What I expected**", "", "", "**Steps**", "", "1. ", "", "---", facts].join("\n"));
    return ISSUES + "?" + q.toString();
  }

  async function open(options = {}) {
    // (Its answer without a build: a server started before the tool was updated, the page's files newer than it.)
    let about = {};
    try { about = await window.SlideCore.get("/api/about"); } catch (error) { /* said as unknown */ }
    window.open(url({ ...options, version: about.version, build: about.build === undefined && about.version ? "commit unknown, the server is older than this page: restart it" : about.build }), "_blank", "noopener");
  }

  window.SlideFeedback = { open, url };
})();
