// The 404 page the proxy answers for a path that matches no route, a removed page or a malformed path (pre-deployment fixes, 30 Nov 2026;
// docs/peic-predeployment-marketing-fixes.md). It is answered by the proxy itself, before Next.js routing, so a path the access policy calls unknown can
// never be routed to a real page. Static on purpose: nothing from the request is echoed (no path, no query), so it cannot carry injected content.
// Self-contained (inline styles, no scripts, no external assets), light and dark, readable on a phone.
// G.44.1: it links only to pages open to everyone (no members-only /site-map); notFoundPage tests check each link against the access policy.

export const NOT_FOUND_HTML = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Page not found | Pakistan Economic Intelligence Center</title>
<style>
  :root { --bg: #f6f7f9; --card: #ffffff; --text: #0f172a; --muted: #475569; --accent: #1d4ed8; --border: #e2e8f0; }
  @media (prefers-color-scheme: dark) { :root { --bg: #0b1220; --card: #111a2e; --text: #e8eaf2; --muted: #9aa4b8; --accent: #7aa2ff; --border: #1f2a44; } }
  html, body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.6 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; }
  body { padding: 0 16px; }
  main { max-width: 560px; margin: 12vh auto; padding: 32px 24px; background: var(--card); border: 1px solid var(--border); border-radius: 12px; }
  .eyebrow { font: 12px/1 ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .12em; text-transform: uppercase; color: var(--muted); }
  h1 { margin: 12px 0 8px; font-size: 26px; line-height: 1.25; }
  p { margin: 0 0 20px; color: var(--muted); }
  ul { margin: 0; padding: 0; list-style: none; display: flex; flex-wrap: wrap; gap: 12px 20px; }
  a { color: var(--accent); font-weight: 600; text-decoration: none; }
  a:hover, a:focus-visible { text-decoration: underline; }
</style>
</head>
<body>
<main>
  <div class="eyebrow">404 · PEIC</div>
  <h1>This page doesn't exist</h1>
  <p>The address may be mistyped, or the page may have been removed. Pakistan's latest economic figures are a click away.</p>
  <nav aria-label="Public pages">
  <ul>
    <li><a href="/">Home</a></li>
    <li><a href="/overview">Overview</a></li>
    <li><a href="/pakistan-government-debt">Government debt</a></li>
    <li><a href="/methodology">Methodology</a></li>
    <li><a href="/about">About</a></li>
  </ul>
  </nav>
</main>
</body>
</html>
`;
