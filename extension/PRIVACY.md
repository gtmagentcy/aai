# Privacy policy: AAI Lens

**Last updated: 2026-12-15**

AAI Lens does not collect, transmit, store or sell any personal information. It never sends which sites you scan. By default it sends anonymous usage counts (which of its features are used, with no site, URL or IP address kept), and you can turn that off at any time; see [Anonymous usage counts](#anonymous-usage-counts).

## What the extension does

When you click the AAI Lens icon on a page, AAI Lens reads that page's rendered content (title, meta tags, headings, images, links, structured data) and makes a small number of requests to the same website: the page itself, `robots.txt`, `llms.txt`, `agents.md`, `sitemap.xml`, the usual OpenAPI and MCP locations (`/openapi.json`, `/.well-known/mcp.json`, one `initialize` call to `/mcp`), and up to five of the site's own pages whose links look like the core flow (contact, demo, pricing, sign-up). These are the checks of the open AAI lint (https://github.com/gtmagentcy/aai).

## Site access, one site at a time

AAI Lens has no access to any website when you install it. The first time you click its icon on a site, Chrome asks whether AAI Lens may read that site (for example `stripe.com` and its subdomains, such as `www.stripe.com`). Only if you choose Allow does it make the requests above, and only to that site. Chrome remembers your answer, so you are not asked again for that site; you can remove access at any time in `chrome://extensions` (AAI Lens → Details → Site access).

If you don't allow it, AAI Lens can still show the SEO meta of the page you clicked on, read from the page in your tab, with no request to the site; the AAI checks wait for your OK.

## What leaves your browser

Those requests to the website you are scanning, and, unless you turn them off, anonymous usage counts.

- No URL, hostname, page title, page content or score for a named site is ever sent to us or anyone else.
- Anonymous usage counts, on by default, off with one switch (below). No crash reporting, no advertising, no third-party analytics.
- No account and no login. The only identifier is a random install id, made on your device, used for nothing but the counts.
- No remote code.

## Anonymous usage counts

AAI Lens counts how its features are used, so we can see which parts help and which break. It never records which sites you scan.

**It is on by default. To turn it off:** switch off **Anonymous usage counts** on the welcome page, or in the panel's **Settings** (the sliders button next to **?**). Off takes effect at once: nothing more is sent, the events waiting to be sent are deleted, and the install id is forgotten. If you turn it back on, a new install id is made, so the old and new counts can't be linked.

**What one event holds, and nothing else:**

| Field | Example | What it is |
|---|---|---|
| `ev` | `scan_done` | The event's name, from a fixed list (below) |
| `v` | `0.4.2` | The extension's version |
| `ts` | `2026-12-15` | The day, not the time |
| `iid` | a random id | Made on your device at random; not derived from you, your browser or your machine |
| `p` | `{"band": "Readable"}` | A few values from fixed lists, listed below; never free text |

**The events:** `install` and `update` (with the previous version number); `active` (at most once a day, when you use the panel); `welcome_view`, `welcome_demo_play`, `welcome_demo_complete` and `welcome_cta` (which button: agency, book, github, docs, copy_cmd or try_stripe); `panel_open`; `access` (granted, declined or page_only, never for which site); `scan_done` (full or page-only, the AAI band, the AAI score in one of four ranges, the SEO score in one of four ranges, how many checks passed in each of the five dimensions, whether value signs were found, the scan time in one of five ranges, and whether it came from the cache); `scan_error` (one of a fixed list of kinds, such as `pdf` or `no_access`, never the message); `tab_view` (overview, seo, aai or run); `deep_dive` (which of the five dimensions); `agent_run_play` and `agent_run_complete`; `copy_fix_list` (how many fixes, in one of four ranges); `connect_open` and `connect_action` (check, send, flow or copy_mcp); `help_open`; `rescan`; `usage_settings_open`.

**What is never in it:** the URL, hostname or title of any page, page content, the score of a named site, your IP address, your user agent, your cookies or anything you type. The list of fields is fixed in the extension's code (`src/lib/usage.js`); anything else is dropped before it is queued, and an event that looks like it contains a web address is not sent at all. The collector checks the same list again and refuses anything outside it.

**How it is sent:** events wait in the extension's local storage and are sent at most every 30 minutes, or when you close the panel, as one request to `https://gtmagentcy.com/api/lens/e`, without cookies and without a referrer. If sending fails, up to 200 events wait for the next try; older ones are dropped.

**What we keep:** the collector stores the events above and nothing about the request that carried them: it does not store your IP address or user agent, and request logging for the collector is switched off. Events are deleted after 13 months. We use them only to count how AAI Lens is used, in totals, and to improve it. They are not sold, shared, or used for advertising or any other purpose.

**When you uninstall,** Chrome opens a short page (`https://gtmagentcy.com/aai-lens/uninstalled/`) asking why. The address carries only the version number. It sends nothing unless you choose an answer and press Send.

## Agent run

The Agent run view replays, as a chat, how an AI agent would handle the site. It is built entirely from the scan above: no AI model is called and no extra request is made.

## The optional Connect button

If you choose to use Connect, the extension talks to the AAI dashboard at the address you enter (your own computer by default, `http://localhost:4319`). It sends nothing until you press a button, and then only the page URL ("Open in the dashboard") or the site name ("Start a flow", agent journeys). The address you enter is remembered with `chrome.storage.local`.

## Your cookies and logged-in sessions

Every request uses `credentials: "omit"`. Your cookies are never attached, so the extension cannot read anything behind a login and cannot act for you on any site. It never submits a form.

## Data storage

Results stay in memory for the tab and are discarded when you navigate, close the tab or close the browser. The usage-counts queue (event names and the values above, no sites) stays in `chrome.storage.local` until it is sent or you turn counting off. "Copy fix list" puts text on your clipboard only when you click it.

## Permissions

| Permission | Why |
|---|---|
| `activeTab` | When you click the icon, read the page you are on |
| `scripting` | Read the rendered content of the page you are on |
| `sidePanel` | Show the report |
| `storage` | Remember the dashboard address you enter in Connect, your choice for anonymous usage counts with the events waiting to be sent, and, for the browser session only, the answer to the last site-access prompt so the panel can show it |
| `declarativeNetRequestWithHostAccess` | Label the extension's own requests with an honest `aai-lint` user agent, only for the scanned site, removed after the scan |
| Optional: `http://*/*`, `https://*/*` | Not granted at install. Chrome asks you for one site at a time when you scan it; only then does AAI Lens fetch that site's `robots.txt`, `llms.txt` and the other public files |

## Contact

https://gtmagentcy.com/aai/
