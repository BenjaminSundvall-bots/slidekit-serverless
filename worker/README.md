# worker/

`slidekit-login.js` is the one hosted piece of "Sign in with GitHub": a Cloudflare Worker that finishes a
sign-in. GitHub hands a signed-in person's access only to someone who holds the GitHub App's secret, and a web
page cannot keep a secret, so this Worker keeps it and does that one step.

- **What it does.** A page of the tool sends `{"code": "…"}` (GitHub just came back with it) or
  `{"refresh_token": "…"}` (the access is being renewed). The Worker asks
  `https://github.com/login/oauth/access_token` with the app's id and secret and answers GitHub's JSON as it is
  (`access_token`, `expires_in`, `refresh_token`, `refresh_token_expires_in`, or `error`; GitHub says an error
  with status 200). Anything else is refused: 403 `not allowed` for another Origin or method, 400 without a code
  or a refresh token.
- **What it does not do.** It stores nothing and logs nothing. No slides, no library and no repository content
  pass through it: the tool talks to GitHub directly for those.
- **Variables** (Cloudflare → the Worker → Settings → Variables and Secrets):
  `GITHUB_CLIENT_ID` (the GitHub App's Client ID), `GITHUB_CLIENT_SECRET` (a **Secret**: the app's client
  secret), `ALLOWED_ORIGINS` (the origins the tool is served from, comma-separated, for example
  `https://benjaminsundvall-bots.github.io`).
- **Where the tool learns of it.** `app/core/github-app.json`: the app's slug and Client ID, this Worker's
  address (`exchange`) and the address GitHub comes back to (`callback`, the app's Callback URL). The tool offers
  "Sign in with GitHub" only when it is served at that callback; without the file, or anywhere else, the pasted
  key is the way (`app/core/backup.js`, `app/server/github.js`).
- **Someone hosting the tool themselves** makes a GitHub App of their own (Contents: Read and write; expiring
  user tokens on; "Request user authorization (OAuth) during installation" on; the Callback URL is the tool's
  address), deploys this file as a Worker with the three variables, and writes their values into
  `app/core/github-app.json`.
