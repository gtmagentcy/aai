# AAI Lens: Chrome Web Store listing (v0.4.2)

Everything to paste into the Chrome Web Store developer dashboard for AAI Lens 0.4.2, field by field: name, descriptions, category, the privacy-practices answers and one line per permission. Written 2026-12-13; permissions updated 2026-12-14 for 0.4.1 (activeTab plus per-site optional host access, no install-time host permissions); updated 2026-12-15 for 0.4.2 (the welcome page and anonymous usage counts, on by default, off with one switch). The store art and the submission steps live outside this repo (`aai-lens/store/`); this file is the text.

## Store listing tab

**Name** (from manifest.json, max 75): `AAI Lens: SEO meta + AAI score in one click`

**Short description** (manifest `description`, max 132):

> One click shows a page's SEO meta and its AAI score: can an AI agent find it, act on it and follow its rules. Watch an agent run.

**Category:** Developer Tools

**Language:** English

**Detailed description:**

```
AAI Lens shows any page the way search engines and AI agents see it, in a side panel, in one click.

SEO META, IN ONE CLICK
Title and description with lengths, URL, canonical, robots and X-Robots-Tag, lang and hreflang, the H1 to H6 tree, images with and without alt, internal, external and nofollow links, Open Graph and Twitter cards, and every schema.org JSON-LD block. 17 scored SEO checks, each with why it matters and the fix.

THE AAI SCORE
AAI (Agent Application Interface) is an open spec for whether an AI agent can do a product's job for its person. AAI Lens runs the open AAI lint (github.com/gtmagentcy/aai) on the page and scores the five dimensions: Discover, Act, Value before the gate, Boundaries and Trust. It reads robots.txt, llms.txt, agents.md, the sitemap (including the one robots.txt points to), OpenAPI and MCP files, and looks for a form an agent can submit and a route to a person. The extension gives the same number as `npx @gtmagentcy/aai` for the same URL.

AGENT RUN
Watch how an AI agent would handle the site for a customer, as a short animated chat. A person asks "find out if it's right for me and get me started"; the agent reads the page, robots.txt and llms.txt, looks for an MCP server, an API or a form it can submit, tries for a first result before an account, reads agents.md for what it may do, and ends with its answer to the person ("recommended and set up" or "shortlisted, handed back to you") and the AAI score. Every step comes from the real scan of the page; no AI model is called. Replay and skip controls, keyboard accessible, and it respects reduced motion.

A WELCOME PAGE ON FIRST INSTALL (NEW IN 0.4.2)
Installing opens a short guide: how to pin AAI Lens, open it (the icon or Alt+Shift+L), what the one-site permission prompt means, a ten-step demo of a real scan, and a tour of every tab. The "?" button in the panel brings it back.

COPY FIX LIST
One button puts a markdown work order on your clipboard, written for a coding agent: AAI fixes first by points, then SEO, each with what was found and what to change.

CONNECT (OPTIONAL)
Link the panel to the open-source AAI dashboard running on your own machine. Nothing is sent until you press a button.

PRIVATE BY DESIGN
No access to any site at install. The first time you scan a site, Chrome asks whether AAI Lens may read that one site; decline and you still get the page's SEO meta, with no request made. No account. The scan's requests go only to the site you allowed, without your cookies.

ANONYMOUS USAGE COUNTS (YOU CAN TURN THEM OFF)
To learn which features help, AAI Lens counts how they are used: a scan finished, a tab opened, the fix list copied, with the score in broad ranges. Never which sites you scan: no URL, site name, page title or IP address is sent or kept. On by default; switch it off on the welcome page or in the panel's Settings, and the queue and the random install id are deleted. Details: https://gtmagentcy.com/aai-lens/privacy/#usage-counts
```

**Screenshots** (1280x800, in this folder): `screenshot-1-overview.png`, `screenshot-2-agent-run.png`, `screenshot-3-aai.png`, `screenshot-4-seo.png`, `screenshot-5-connect.png` (the store takes at most five; `screenshot-6-welcome.png` is an optional swap for #5).

**Small promo tile:** `promo-440x280.png` · **Marquee:** `marquee-1400x560.png` · **Store icon:** `store-icon-128.png`

**Official URL / homepage:** https://gtmagentcy.com/aai/ · **Support URL:** https://github.com/gtmagentcy/aai/issues

## Privacy practices tab

**Single purpose:**

> Show the SEO meta and the AAI (AI agent readiness) score of the page in the current tab, with a replay of how an agent would handle it, in a side panel.

**Permission justifications:**

| Permission | Justification (one line) |
|---|---|
| `activeTab` | When the user clicks the toolbar icon (or presses Alt+Shift+L), gives temporary access to the current tab so the extension can read that one page; no access to any other tab. |
| `scripting` | Injects a read-only function into the current tab to read its rendered title, meta tags, headings, images, links and JSON-LD when the user clicks the icon. |
| `sidePanel` | The whole interface is a side panel next to the page being scanned. |
| `storage` | Remembers the one dashboard address the user types into the optional Connect dialog, the user's anonymous usage-counts choice and the counts waiting to be sent (chrome.storage.local), and, for the session only, the answer to the last site-access prompt (chrome.storage.session). |
| `declarativeNetRequestWithHostAccess` | Adds a session rule, scoped to the scanned site and removed after the scan, so the extension's own requests carry an honest "aai-lint" user agent. |
| Optional host permissions `http://*/*`, `https://*/*` | Nothing is granted at install. When the user scans a site, the extension asks with chrome.permissions.request for that one site only (e.g. stripe.com and *.stripe.com) to fetch its public files (robots.txt, llms.txt, agents.md, sitemap.xml, openapi.json, /.well-known/mcp.json) without cookies. The site is not known in advance, so the optional list can't name it; if the user declines, only the clicked page is read, via activeTab. |

**Remote code:** No, I am not using remote code. All JavaScript is in the package.

**Data usage** (tick **User activity** only):

- Personally identifiable information: not collected
- Health, financial, authentication, personal communications, location: not collected
- Web history: not collected (the URL of the current tab is used in memory to scan it and is never sent anywhere except to that same site; the usage counts never include a URL or a site)
- **User activity: collected.** Anonymous counts of which of the extension's own features are used (scan finished or failed, with the AAI band and score ranges; which panel tab was opened; fix list copied; welcome page buttons), with a random install id made on the device, the version and the day. No URL, hostname, page title, page content, IP address or keystrokes. On by default with a switch on the welcome page and in the panel's Settings; switching off deletes the queue and the install id. Kept 13 months.
- Website content: read locally to show the report; not collected, not transmitted

If the form asks for the purpose of the user-activity data: "Analytics: counting how the extension's features are used, in totals, to improve it."

Certify all three: not sold to third parties; not used or transferred for purposes unrelated to the single purpose; not used for creditworthiness or lending.

**Privacy policy URL:** https://gtmagentcy.com/aai-lens/privacy/ (the "Anonymous usage counts" section is in gtmagentcy `aai-lens/privacy/` from 2026-12-15, live once deployed; fallback: the `extension/PRIVACY.md` URL on GitHub). Deploy the updated privacy page, the `/api/lens/e` collector and the uninstall page before this version is submitted.

## Distribution tab

Visibility: Public (or Unlisted for a soft launch) · Regions: all · Price: free.
