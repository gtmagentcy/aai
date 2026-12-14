# Changelog

AAI Lens, the Chrome extension: what changed in each version. Scores and checks come from the AAI lint and are unchanged unless a line says so.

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
