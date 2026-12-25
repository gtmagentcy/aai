# Agent guide: the AAI repo

For coding agents working in this repository, for an owner's agent using the local dashboard, and
for any agent asked "what is AAI and how do I use it".

## What AAI is

AAI, the Agent Application Interface, is the interface a product exposes to AI agents: everything an
agent needs to find the product, act on it for its person, know what it may and may not do, and
reach the first useful result before anyone is asked to sign up. This repository has the open spec
([SPEC.md](SPEC.md), v0.2 draft), a lint and builder, templates, patterns, and an agent-funnel
tracker (three taps, a local dashboard, an MCP server). MIT for code, CC BY 4.0 for the spec.

## Use it on a site

- `npx @gtmagentcy/aai <site>`: lint the site's public pages, print every check with a fix, then
  open the local app (the agent's view, the steps, a builder for llms.txt, agents.md, openapi.json
  and the MCP card).
- `npx @gtmagentcy/aai <site> --json`: the result as JSON, no app. `--strict` exits 1 if a check
  fails (for CI). `--dir ./public` lets the app save the files it builds.
- `npx @gtmagentcy/aai serve`: the dashboard and collector at http://localhost:4319 (Funnel, Flows,
  Install, Ask your agent).
- `npx @gtmagentcy/aai demo`: a demo site with all three taps and about a hundred simulated agents.

Only touch public pages. The lint never submits a form or creates anything on the site.

## Check a site from inside an agent

- The `aai` skill ([plugin/skills/aai/SKILL.md](plugin/skills/aai/SKILL.md)) is the entry point:
  one URL in, the score explained, the fixes in order, the next steps. `node
  plugin/skills/aai/scripts/aai-check.mjs <url>` runs the same flow from a shell (hosted MCP server
  first, CLI fallback). `plugin/skills/aai/scripts/recommend-eval.mjs <url>` is the opt-in check of
  whether ChatGPT, Claude, Gemini and Perplexity recommend the site; it spends the person's API
  credits, so run it only when they ask.
- Install in Claude Code: `/plugin marketplace add gtmagentcy/aai`, then `/plugin install aai@gtmagentcy`
  (the skill, four more skills and the hosted MCP server).
- The hosted MCP server, no auth: `claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp`.

## The dashboard's MCP server

`POST http://localhost:4319/mcp` (Streamable HTTP, stateless, read-only). Tools: `lint_site`,
`list_sites`, `get_funnel`, `get_drop_offs`, `get_journey`, `get_fix_prompt`,
`get_install_snippet`, `list_flows`, `get_flow_status`. Setup and what each tool returns:
[docs/mcp.md](docs/mcp.md).

- Claude Code: `claude mcp add --transport http aai-local http://localhost:4319/mcp`
- Codex: in `~/.codex/config.toml`, `[mcp_servers.aai-local]` with `url = "http://localhost:4319/mcp"`

## Work in this repo

- `node cli/aai.mjs serve`, `node cli/aai.mjs <url>`, `node cli/aai.mjs demo`: the same commands
  from source.
- `node --test test/`: unit and end-to-end tests. Run them before any commit.

The published package installs no dependencies. Node 20+. Keep it that way: no npm packages in `lib/`,
`collector/`, `taps/`, `pixel/` or `cli/lint.mjs`. The one exception is the animated terminal report in
`cli/ui/` (Ink and React, dev dependencies), bundled into `cli/dist/ui.mjs` by `npm run build:ui`. From a
clone, run `npm ci && npm run build:ui` to see it; without that the plain report prints.

## Where things are

- `SPEC.md`: the definition, the five dimensions, the score. §6 is the event model, normative.
- `cli/lint.mjs`: the lint checks. `cli/serve.mjs`: the app server and its routes.
- `lib/agents.js`: the agent registry and the event model. One file; add agents here, with a
  source in docs/research. Order matters: specific tokens before general ones.
- `lib/flows.js`: Flows, the boxes and how each one is counted.
- `collector/`: the JSONL store, the funnel maths, the MCP server, install snippets.
- `taps/`: server, action and fetch taps. `pixel/aai.js`: the browser tag.
- `app/`: the dashboard (no framework). `measure.js` is the Measure half, `flows.js` the Flows view.
- `templates/`: llms.txt, agents.md, openapi.json. `docs/patterns/`: one page per pattern.

## Contribute

Read [CONTRIBUTING.md](CONTRIBUTING.md). In short: spec changes start as an issue labelled `spec`
with evidence; a lint check is one check, one detail line, one fix; patterns go in
`docs/patterns/`; implementation reports go in `examples/`. Plain words, absolute dates.

## Rules

- Never store IPs, form values, tool arguments or results. Tests check this.
- A human visit with no agent signal sends nothing.
- Don't add a vendor's token to the registry without a source; mark unconfirmed ones `confirmed: false`.
- Don't publish, deploy or push without the maintainer's word.
