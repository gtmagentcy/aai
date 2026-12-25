# Changelog

## 0.5.1 (2026-12-25)

- **Lint: OpenAPI and MCP are found where the site announces them.** The lint only looked at `/openapi.json`, `/.well-known/mcp.json` and `/mcp`, so a site that follows the standards but serves them elsewhere failed both Act checks (15 of 75 points). It now also reads the home page's `Link` header and `<link rel="service-desc">` tags (RFC 8631), `/.well-known/api-catalog` (RFC 9727), `/.well-known/oauth-protected-resource` (RFC 9728), and URLs in `llms.txt` and `agents.md`. OpenAPI is still verified by reading the document. An announced MCP endpoint counts when it answers the handshake, or answers `401` or `403` (a server that wants a sign-in); an unannounced path that answers `401` does not. Same-site URLs only, at most three extra fetches for OpenAPI and two for MCP, and the catalog is fetched once and only when a check would otherwise fail. `meta.openapi` and `meta.mcp` are the announced path; the detail line says where it was announced. Thanks to Tomer Shalev ([#20](https://github.com/gtmagentcy/aai/pull/20)).
## 0.5.0 (2026-12-24)

- **CLI: animated terminal report**, built with [Ink](https://github.com/vadimdemedes/ink). A short welcome over the clouds of the launch film (`--no-intro` skips it), then the real requests stream past while the agent from the launch film flies along the five dimensions (its eye turns amber when a file is missing), then each dimension fills with its checks and the score counts up. Bundled, so installing AAI still pulls in no packages. `--no-motion` or `AAI_NO_MOTION=1` prints the plain report, which pipes, CI, Node 20 and small terminals always get. `--json`, `--strict` and exit codes are unchanged.

## 0.4.3 (unreleased)

- **`aai` skill:** one entry point for any Agent Skills runtime. One URL in: the score explained by dimension, the ranked fixes from `get_fix`, and the next steps (connect the MCP server, AAI Lens, the other skills, a call). Runs over the hosted MCP server with no install, falls back to the CLI (`scripts/aai-check.mjs`). Opt-in add-on `scripts/recommend-eval.mjs`: asks ChatGPT, Claude, Gemini and Perplexity two or three buyer questions and reports whether each recommends the site, at what rank, which competitors instead, and why. Capped at 10 calls.
- **Lint: value before the gate.** `first-value-signs` now also reads the pages the lint already fetched (home and flow pages) and at most two more same-site pages whose link sounds like a way in without an account (playground, sandbox, test mode, try it), found in llms.txt or on the home page. It counts plain claims such as "no signup required", "without an API key", "keyless mode", "public sandbox" or a claim link, and never "free trial", "sign up free", "no credit card required" or "No account? Sign up". Words inside link URLs and negated phrases ("can't … without an account") don't count. `found` names the phrase and where it was: `"keyless mode" in agents.md`. Still a sign worth 0 points; the 75-point scale is unchanged. `estimate().by["Value before the gate"].signs` says whether one was found.
- **Display:** the CLI, the local dashboard and AAI Lens show this dimension as "Needs a walk-through", plus "signs found ✓" when the lint saw one, instead of a failed check or a bare "untested".

## 0.4.2

- **Flows:** draw the job an agent does on your site as boxes, like a Zapier zap. Each box has a filter, a definition of done and where it happens; live events mark it working, waiting or failing. Counts in order, leaves out scripts and crawlers, shows the evidence, judges failing on the last 7 days. `aai demo` opens with a sign-up flow built.
- **MCP:** `lint_site` on the dashboard's MCP server; flow tools listed on Ask your agent; Codex setup.
- **Funnel:** a request is counted once when the server tap and the hosting logs both report it.
- **Lint (fairer score):** the sitemap robots.txt points to counts; help and support centres count as a route to a person; page weight fails over ~1.5 MB (was 500 KB); a self-serve product passes the booking check with a sign-up or start link. SPEC §2 updated to match.
- **Chrome extension:** AAI Lens (`extension/`, 0.4.0) gives the same score in a side panel, plus Agent run.
- **CLI:** `--json --strict` exits 1 when a check fails; `aai <site>` honours `--json`, `--strict` and `--no-open`.
- **Library:** `lint()` takes its own `fetch` and user agent; `lib/generate.js` exports the builder's file generators.
- **Dashboard:** light, dark and auto theme.
- **Claude Code plugin:** the hosted MCP server and three skills (`aai-audit`, `aai-implement`, `aai-measure`).
- Docs: llms.txt and AGENTS.md for AAI itself; docs/mcp.md.

## 0.4.0 (2026-11-09)

- Agent-funnel tracker: server, action and browser taps, local collector, dashboard and MCP server. Spec v0.2 (§6, AAI Events).
