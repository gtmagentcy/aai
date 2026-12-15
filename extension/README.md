# AAI Lens

AAI Lens is a Chrome extension (Manifest V3) that shows a page's SEO meta in one click, the way "SEO META in 1 CLICK" does (title, description, URL, canonical, robots, lang, the H1 to H6 tree, images with and without alt, internal, external and nofollow links, Open Graph and Twitter tags, schema.org JSON-LD), and next to it the page's **AAI score**: whether an AI agent can find the product, act on it for its person, and follow its rules. The AAI half is the open AAI lint (https://github.com/gtmagentcy/aai), vendored byte for byte, so the extension and `npx @gtmagentcy/aai` give the same number for the same URL. No account, no tracking, no build step, no dependencies.

![The panel on gtmagentcy.com/aai/](docs/screenshots/overview.png) ![Agent run on stripe.com](docs/screenshots/agent-run.png)

## Run it

**Quickest (macOS):** `sh extension/scripts/open.sh` opens a separate Chrome window (its own profile in `.chrome-profile/`) with the extension loaded, on https://gtmagentcy.com/aai/, with the side panel open. Pass another URL to open that instead. Chrome stays open after the script ends; running it again reuses the window.

**In your own Chrome:** `chrome://extensions` → turn on Developer mode → Load unpacked → pick the `extension/` folder of this repo. Then click the AAI Lens icon in the toolbar (pin it from the puzzle-piece menu) or press ⌥⇧L on any page.

**Site access (since 0.4.1).** AAI Lens has no host access at install, only `activeTab` and optional host permissions. Clicking the icon (or ⌥⇧L) opens the panel and asks Chrome, in that same click, for the one site you are on: the host and its registrable domain's subdomains, over http and https (`https://*.stripe.com/*` and so on; `src/lib/site-access.js`). Chrome shows its prompt once per site and remembers the answer. Until you allow it the panel shows "Allow AAI Lens to read stripe.com?" with an Allow button; if you decline you get "Try again" and **Scan this page only**, which reads the rendered page through activeTab and makes no request to the site (SEO from the page, no AAI score, marked "needs your OK"). A site you already allowed scans straight away, and the panel follows the active tab across allowed sites as before; on a site not allowed yet it asks you to click the icon, because Chrome hides that tab's URL until then.

The side panel has four views. The design follows the AAI launch brand (tokens, Inter bundled locally, launch-style art; see [docs/DESIGN.md](docs/DESIGN.md)), and every section opens one level at a time: row → checks → why it matters → the fix → the spec on gtmagentcy.com/aai/.

- **Overview:** a one-line verdict, the SEO score (out of 100) and the AAI score (out of 75) side by side, AAI by dimension, SEO by group, the biggest fixes, and the title, description, H1 and canonical at a glance.
- **SEO:** the SEO META in 1 CLICK set, plus 17 scored SEO checks with why each matters and the fix.
- **AAI:** the five dimensions, every lint check with pass/fail, points, why it matters, the fix, the template from the AAI repo, and a link to the dimension on https://gtmagentcy.com/aai/.
- **Agent run** (since 0.3): how an AI agent would handle the site for a customer, replayed as a short animated chat. The person asks the agent to find out whether the product fits and get them started (book a demo, get a quote, sign up: the site's core job, as the lint guesses it). The agent reads the page and robots.txt, quotes llms.txt, maps the structured data and sitemap, tries MCP, then OpenAPI, then a form it can submit, tries for a first result before an account, reads agents.md for what it may and may not do, looks for a person to hand over to, checks HTTPS and page weight, and answers the person: **Recommended and set up**, **Shortlisted, handed back to you**, or **Blocked** (robots.txt keeps agents out, or the page doesn't load), with the AAI score. A strip of the five dimensions lights up green or amber as it goes. Every step is derived from the scan that just ran (`src/lib/agent-run.js`, tested in `scripts/agent-run.test.mjs`): no AI model, no extra requests, no new permissions. Replay and Skip in the chat bar; keyboard reachable; under `prefers-reduced-motion` it shows the final frame.

**Copy fix list** puts a markdown work order on the clipboard, written for a coding agent: AAI fixes first by points, then SEO, each with what was found and what to change, template paths as absolute URLs, and a "done when" line.

**Connect (optional, never required).** The Connect button links the panel to the AAI dashboard, the open-source app that manages a site's agent flows (`npx @gtmagentcy/aai serve`, default http://localhost:4319). On an explicit click it can send the page URL to the dashboard's builder (`POST /api/lint`), start a flow for the site from a template (`POST /api/flows`), and show agent journeys for the site over 30 days (`GET /api/funnel`). These are the dashboard's existing routes, no account and no token; nothing is sent until a button is pressed, and only to the address the person sets. The dialog also offers the hosted AAI MCP server as a command to copy (it is not called). Code: `src/lib/connect.js`; tested against a throwaway local dashboard in `npm test` and from inside the extension in `npm run load-check`.

## How the AAI score maps to the spec

`src/lib/aai-lint.js` is a verbatim copy of `../cli/lint.mjs` (aai-lint 0.4, spec v0.2). `npm test` fails if the two ever differ. The extension adds no checks and no weights; points, the cap and the band come from the lint's own `estimate()`.

| Dimension (SPEC.md §2) | Points | Checks in the lint |
|---|---|---|
| Discover | 20 | content in the HTML 4, AI crawlers allowed 4, llms.txt 4, JSON-LD 4, sitemap (listed in robots.txt or at /sitemap.xml) 4 |
| Act | 30 | a form an agent can submit 9, a booking link in the HTML (for a self-serve product, a sign-up or start link) 6, OpenAPI 7.5, MCP 7.5 |
| Value before the gate | 25 | not scored from outside: it needs a walk-through. One check reports the signs (a no-login path or claim link in agents.md or llms.txt) at 0 points |
| Boundaries | 15 | agents.md with permitted and not permitted 9, a route to a person (email, phone, contact, support or help centre) 6 |
| Trust | 10 | HTTPS 5, HTML under ~1.5 MB 5 |

So the score is the **public estimate out of 75**. If robots.txt disallows `/` for GPTBot, ClaudeBot, PerplexityBot, Google-Extended or OAI-SearchBot it is capped at 10. Bands follow the lint: 90+ Designed, 70+ Operable, 40+ Readable, under 40 Closed (from the public half alone the best band is Operable).

The lint runs on the URL in the tab, exactly as the CLI does when given that URL: it fetches that page's raw HTML (no JavaScript), the site's well-known files, POSTs one MCP `initialize` to `/mcp` if there's no MCP card, and follows up to five same-site links that look like the core flow. The extension runs these from the service worker with `credentials: "omit"` and an honest `aai-lint/0.4 ... aai-lens/0.4` user agent (a `declarativeNetRequest` session rule scoped to that site, removed after the scan). The files it will need are fetched in parallel first and replayed to the lint from a memo, which makes a scan about 2 to 3 times faster without changing a line of the lint.

The SEO score is 17 checks in four weighted groups (Basics 40%, Content 25%, Technical 25%, Sharing 10%), measured on the rendered DOM.

## Scores on 2026-12-14

| Page | SEO | AAI (extension) | AAI (CLI, same URL) |
|---|---|---|---|
| https://gtmagentcy.com/aai/ | 90/100 | 66/75 Readable | 66/75, every check agrees |
| https://stripe.com/ | 91/100 | 51/75 Readable | 51/75, every check agrees |
| fixture `agent-ready` (local http) | 89/100 | 70/75 Operable | 70/75 |
| fixture `closed` (noindex, GPTBot blocked) | 20/100 | 5/75 Closed, capped | 5/75 |

gtmagentcy.com/aai/ loses 9 points on Act: no form with a real action URL on the pages checked. Every other check passes.

## Develop

```sh
npm test                              # unit tests (Agent run, site access), then fixtures + live sites, both scores, compared with the AAI CLI
npm run test:unit                     # Agent run step generation only (no network)
npm run qa                            # real Chrome: 18 sites, unscannable pages, keyboard, axe, 360px, Agent run, Connect, the access screens
npm run package                       # dist/aai-lens-<version>.zip, extension files only
OFFLINE=1 npm test                    # fixtures only
node scripts/test.mjs https://x.com   # any URLs
npm run load-check                    # real Chrome over CDP: installs, the permission prompt path (⌥⇧L, ask, decline, page only), panel scans vs the CLI, screenshots
npm run icons                         # icons/*.svg -> PNGs
```

Chrome 137+ ignores `--load-extension`. The scripts launch Chrome with `--enable-unsafe-extension-debugging --remote-debugging-port=<port> --user-data-dir=<profile>` and install with CDP `Extensions.loadUnpacked`; the side panel is opened with `chrome.sidePanel.open()` evaluated with a user gesture.

Chrome's permission prompt is browser UI that CDP can't click. `load-check` drives the real path on the build as shipped (⌥⇧L sent to the page runs `action.onClicked`, grants activeTab and opens the prompt, which stays open headless), and uses a shim on `chrome.permissions` for the decline answer. Scans in `load-check` and `qa` run on a **test flag**: a temp copy of the extension with the host permissions pre-granted (`scripts/pregrant.mjs`); the shipped files are never changed.

| File | Role |
|---|---|
| `src/collect.js` | Injected into the tab; reads the rendered DOM only |
| `src/sw.js` | Service worker: runs the scan, streams progress, owns the user-agent rule |
| `src/lib/scan.js` | One scan, used by the service worker and the Node harness alike |
| `src/lib/aai-lint.js` | The AAI lint, verbatim. Update with `cp ../cli/lint.mjs src/lib/aai-lint.js` |
| `src/lib/aai.js` | Why each check matters, fix links, the view by dimension. No scoring |
| `src/lib/checks-seo.js`, `seo-score.js` | The SEO checks and score |
| `src/lib/fetcher.js` | The per-scan fetch: credentials omitted, memo, prefetch |
| `src/lib/fixlist.js` | The markdown work order |
| `src/lib/agent-run.js` | Agent run: the chat steps, derived from the scan. No model, no requests |
| `src/panel/` | The side panel, presentation only; page text is only ever set as text |

## Privacy

Nothing leaves the browser except the requests to the site being scanned, and only once you have allowed that site, plus anonymous usage counts (`src/lib/usage.js`): event names and enumerated values, never a site, a URL or a title. They are on by default and off with one switch on the welcome page or in the panel's Settings. Only a Web Store install sends them; an unpacked or test copy never does. See [PRIVACY.md](PRIVACY.md#anonymous-usage-counts).

## Chrome Web Store

Not published yet. `npm run package` builds `dist/aai-lens-<version>.zip` from `manifest.json`, the PNG icons and `src/` only.

## License

MIT, as the rest of the code in this repository ([../LICENSE](../LICENSE)). Inter is bundled under the SIL Open Font License 1.1 ([src/fonts/OFL.txt](src/fonts/OFL.txt)).
