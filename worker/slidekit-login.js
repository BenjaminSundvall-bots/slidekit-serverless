// slidekit-login: the one hosted piece of "Sign in with GitHub" (a Cloudflare Worker). GitHub finishes a sign-in
// only for someone who holds the GitHub App's secret, which a web page cannot keep; this Worker holds it and does
// that one step. A page of the tool (an allowed Origin) POSTs {"code": "…"} (GitHub just came back with it) or
// {"refresh_token": "…"} (the access is renewed); the Worker asks GitHub's own address with the app's id and
// secret and answers GitHub's JSON as it is. It stores nothing, logs nothing, and no slides pass through it.
// Variables: GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET (a Secret), ALLOWED_ORIGINS (comma-separated). See README.md.
export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
    const cors = { "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0] || "", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin" };
    const say = (status, text) => new Response(JSON.stringify({ error: text }), { status, headers: { ...cors, "Content-Type": "application/json" } });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    if (request.method !== "POST" || !allowed.includes(origin)) return say(403, "not allowed");
    let body;
    try { body = await request.json(); } catch (e) { return say(400, "not JSON"); }
    const form = new URLSearchParams({ client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET });
    if (body.code) form.set("code", String(body.code));
    else if (body.refresh_token) { form.set("grant_type", "refresh_token"); form.set("refresh_token", String(body.refresh_token)); }
    else return say(400, "a code or a refresh_token is needed");
    const answer = await fetch("https://github.com/login/oauth/access_token", { method: "POST", headers: { Accept: "application/json" }, body: form });
    return new Response(await answer.text(), { status: answer.status, headers: { ...cors, "Content-Type": "application/json" } });
  },
};
