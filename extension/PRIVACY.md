# Privacy policy: AAI Lens

**Last updated: 2026-12-14**

AAI Lens does not collect, transmit, store or sell any personal information.

## What the extension does

When you click the AAI Lens icon on a page, AAI Lens reads that page's rendered content (title, meta tags, headings, images, links, structured data) and makes a small number of requests to the same website: the page itself, `robots.txt`, `llms.txt`, `agents.md`, `sitemap.xml`, the usual OpenAPI and MCP locations (`/openapi.json`, `/.well-known/mcp.json`, one `initialize` call to `/mcp`), and up to five of the site's own pages whose links look like the core flow (contact, demo, pricing, sign-up). These are the checks of the open AAI lint (https://github.com/gtmagentcy/aai).

## Site access, one site at a time

AAI Lens has no access to any website when you install it. The first time you click its icon on a site, Chrome asks whether AAI Lens may read that site (for example `stripe.com` and its subdomains, such as `www.stripe.com`). Only if you choose Allow does it make the requests above, and only to that site. Chrome remembers your answer, so you are not asked again for that site; you can remove access at any time in `chrome://extensions` (AAI Lens → Details → Site access).

If you don't allow it, AAI Lens can still show the SEO meta of the page you clicked on, read from the page in your tab, with no request to the site; the AAI checks wait for your OK.

## What leaves your browser

Only those requests to the website you are scanning.

- There is no AAI Lens server. No URL, page content or score is sent to us or anyone else.
- No analytics, telemetry, crash reporting or advertising.
- No account, login or identifier.
- No remote code.

## Agent run

The Agent run view replays, as a chat, how an AI agent would handle the site. It is built entirely from the scan above: no AI model is called and no extra request is made.

## The optional Connect button

If you choose to use Connect, the extension talks to the AAI dashboard at the address you enter (your own computer by default, `http://localhost:4319`). It sends nothing until you press a button, and then only the page URL ("Open in the dashboard") or the site name ("Start a flow", agent journeys). The address you enter is remembered with `chrome.storage.local`.

## Your cookies and logged-in sessions

Every request uses `credentials: "omit"`. Your cookies are never attached, so the extension cannot read anything behind a login and cannot act for you on any site. It never submits a form.

## Data storage

Results stay in memory for the tab and are discarded when you navigate, close the tab or close the browser. "Copy fix list" puts text on your clipboard only when you click it.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | When you click the icon, read the page you are on |
| `scripting` | Read the rendered content of the page you are on |
| `sidePanel` | Show the report |
| `storage` | Remember the dashboard address you enter in Connect, and, for the browser session only, the answer to the last site-access prompt so the panel can show it |
| `declarativeNetRequestWithHostAccess` | Label the extension's own requests with an honest `aai-lint` user agent, only for the scanned site, removed after the scan |
| Optional: `http://*/*`, `https://*/*` | Not granted at install. Chrome asks you for one site at a time when you scan it; only then does AAI Lens fetch that site's `robots.txt`, `llms.txt` and the other public files |

## Contact

https://gtmagentcy.com/aai/
