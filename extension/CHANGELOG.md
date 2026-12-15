# Changelog

AAI Lens, the Chrome extension: what changed in each version. Scores and checks come from the AAI lint and are unchanged unless a line says so.

## 0.4.2 (2026-12-15)

A welcome page on first install. Scores, checks and permissions are unchanged.

- **Welcome page** (`src/welcome/`). On a first install (`onInstalled` with `reason: "install"`, not on updates) the service worker opens a tab with how to pin Lens, open it (the icon or ⌥⇧L, shown as Alt+Shift+L off a Mac), what the one-site permission prompt is and what "Scan this page only" does without it, a tour of Overview, SEO, AAI, Agent run, Copy fix list and Connect with real screenshots, a "Try it now" link to stripe.com, and the privacy line. All local: no remote scripts or fonts, no analytics. The link to stripe.com is a plain link and asks for no permission.
- **Guided demo** at the top of the welcome page: ten steps. First pinning (the toolbar has no Lens icon; the Extensions button opens Chrome's Extensions menu, drawn; the pin next to AAI Lens turns blue; the icon appears in the toolbar), then Lens checking gtmagentcy.com/aai/ (open, allow the one site, the scan and rings, the verdict, the AAI tab, Agent run, Copy fix list), in a drawn Chrome window with an animated cursor and highlights over real 2x captures of the 0.4.2 panel (`src/welcome/demo/*.webp`, about 450 KB). Play/pause, prev/next, step dots and a counter; autoplays once when it scrolls into view and ends on Replay; arrow keys step through it; with reduced motion it shows each step's end state and doesn't autoplay. Every number in the captions comes from `demo/demo.json`, written by `scripts/demo-capture.mjs` (`npm run demo`) from the real scan. Chrome's Extensions menu and permission prompt can't be captured over CDP, so they are drawn.
- **Two cards at the bottom:** GTMagentcy ("Talk to GTMagentcy", "Book a call") and open source (`npx @gtmagentcy/aai yoursite.com` with a Copy button, "Star on GitHub", "Docs"). No prices.
- **Panel.** A small "?" button in the header opens the welcome page again.
- Tests: `scripts/welcome-shot.mjs` (`npm run welcome`) installs the extension, checks the install opens the welcome tab, that the page makes no network request and asks for no site, that the demo's captures and demo.json load and its controls and reduced-motion mode work, that external links open in a new tab with rel=noopener, and the CLI Copy button; it screenshots the page to `docs/welcome-1280.png` and the demo mid-step to `docs/welcome-demo-step2.png`. `qa` tabs through the new header button. `qa` and `load-check` close the welcome tab an install opens, so it can't take the active tab (`load-check` also asserts it opened).
- **Permissions unchanged:** `activeTab`, `scripting`, `sidePanel`, `storage`, `declarativeNetRequestWithHostAccess`, and the same `optional_host_permissions`. Opening an extension page with `chrome.tabs.create` needs none.

## 0.4.1 (2026-12-14)

Per-site access instead of access to every site, for a faster Chrome Web Store review (0.4.0 was flagged for "Broad Host Permissions").

- **Permissions.** Adds `activeTab`. Removes `host_permissions` (`http://*/*`, `https://*/*`); the same patterns are now `optional_host_permissions`, granted one site at a time. `scripting`, `sidePanel`, `storage` and `declarativeNetRequestWithHostAccess` are unchanged.
- **The icon click asks for the site.** The toolbar icon and ⌥⇧L now open the panel from the service worker (`action.onClicked`, `openPanelOnActionClick` off), which grants activeTab and, in the same click, calls `chrome.permissions.request` for the site: the host plus `*.<registrable domain>`, http and https (`src/lib/site-access.js`). Chrome asks once per site and remembers the answer; an allowed site is never asked again (`chrome.permissions.contains`).
- **The panel's access screen.** "Allow AAI Lens to read stripe.com?" with **Allow on stripe.com** and **Scan this page only**; "Waiting for your OK" while Chrome's prompt is open; after a decline, "AAI Lens can't read stripe.com" with **Try again**.
- **Page only.** Without access, AAI Lens reads the rendered page through activeTab and makes no request to the site: the SEO score from the page, no AAI score ("needs your OK"), and the Agent run says it needs your OK. An "Allow on <site> and scan" button upgrades it to a full scan.
- **Scores are unchanged** on an allowed site: gtmagentcy.com/aai/ 66/75, stripe.com 51/75, gtmagentcy.com 75/75, the same as the CLI on every check.
- Messages: a tab whose URL Chrome hides (a site not allowed yet, a browser page or a local file) says to click the icon; after a click on a browser page, it says browser pages can't be scanned.
- The panel waits for a loading tab's URL before deciding which site to ask for.
- Tests: `scripts/site-access.test.mjs`; page-only checks in `scripts/test.mjs`; `load-check` drives the permission prompt path on the shipped build; `qa` adds the access screens. Scans in `load-check` and `qa` run on a pre-granted temp copy (`scripts/pregrant.mjs`), because Chrome's prompt can't be clicked over CDP.
- `load-check` finds the right tab when one URL is a prefix of another (gtmagentcy.com/ vs gtmagentcy.com/aai/).
- Privacy policy and store listing updated for the new permissions.

## 0.4.0 (2026-12-13)

The 15 user-review fixes (four AAI lint fixes shared with the CLI, consistent names, the verdict names the biggest fix). QA 54/54. See `docs/qa/2026-12-13-qa-report-v0.4.md`.
