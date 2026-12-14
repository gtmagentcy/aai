# Changelog

## 0.4.2 (unreleased)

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
