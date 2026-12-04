# The AAI MCP server

The AAI dashboard is also an MCP server. Connect your coding agent (Claude Code, Codex, Cursor, or
any other MCP client) and it can lint a site, read the agent funnel, list your flows and see which
step of each flow works. Everything it does is read-only: it never writes to your site or your data.

- Transport: Streamable HTTP, stateless, JSON-RPC over `POST /mcp`.
- Address: `http://localhost:4319/mcp`. If 4319 is taken, the dashboard picks the next free port
  and prints it on start.
- No key and no account. No model runs inside the dashboard. Your agent does the thinking.
- It binds to 127.0.0.1, so only your machine can reach it.

## 1. Start the dashboard

```sh
npx @gtmagentcy/aai serve
```

Leave it running. Events are stored in `~/.aai` (`--data <folder>` to change that).

From a clone of this repository, use `node cli/aai.mjs serve` instead. As of 2026-11-22 npm has
0.4.0. Until the next release, `lint_site`, Flows (`list_flows`, `get_flow_status`) and the Flows
accuracy fixes are only in a clone.

## 2. Connect your agent

**Claude Code**

```sh
claude mcp add --transport http aai-local http://localhost:4319/mcp
```

**Codex**: add this to `~/.codex/config.toml`:

```toml
[mcp_servers.aai-local]
url = "http://localhost:4319/mcp"
```

**Cursor, Claude Desktop and other clients** that read an `mcp.json`:

```json
{
  "mcpServers": {
    "aai-local": { "url": "http://localhost:4319/mcp" }
  }
}
```

The dashboard's **Ask your agent** page shows the same setup with your actual port filled in.

## 3. The tools

| Tool | Arguments | What it returns |
|---|---|---|
| `lint_site` | `url` (required) | Runs the same lint as `npx @gtmagentcy/aai <site>`: llms.txt, agents.md, OpenAPI, the MCP card, AI crawler rules, sitemap, structured data, a form an agent can submit, a booking link, a route to a person, HTTPS, page weight. Returns each check with pass or fail, a detail and the fix, plus the 75-point estimate. It fetches the site's public pages and writes nothing. |
| `list_sites` | none | The sites that have sent events to this collector, with counts. |
| `get_funnel` | `site`, `days` (30) | Journeys per step (reach, understand, rules, act, first_value, account, activated), the rate between steps, a per-agent breakdown and key metrics. |
| `get_drop_offs` | `site`, `days` (30) | Where journeys stop, the biggest loss first, with the agents that stopped there and the fix for each. |
| `get_journey` | `key` (required) | One journey, event by event. Keys come from `get_funnel`'s recent list. |
| `get_fix_prompt` | `step` (required) | A prompt for a coding agent that fixes the drop-off at that step. |
| `get_install_snippet` | `stack` (required: `html`, `express`, `nextjs`, `cloudflare`, `vercel`, `firebase`, `mcp`, `logs`), `site`, `collector` | The code that installs the AAI taps for that stack. |
| `list_flows` | none | The flows you drew in the dashboard. For each box: its filter, its definition of done (as a rule and in words) and where it happens. |
| `get_flow_status` | `flow` (id or name, required), `days` (30), `evidence` (5) | For each box: whether it is working, waiting, failing, stale, quiet or not set up, with journeys and events that entered it and got it done, journeys that skipped ahead, errors in the last 7 days, the last success and the last error, and the newest events behind each number. Also the first box that isn't working. |

How `get_flow_status` counts:

- **In order.** A journey counts at a box only after it finished the box before. Finishing a later
  box doesn't fill in an earlier one. A journey that skipped ahead is counted apart, as `skipped`.
- **People's agents only.** Scripts and crawlers are left out, unless the flow has "Count scripts
  and crawlers" turned on. `summary.leftOut` says how many events were left out.
- **Failing means recent.** A box is failing when its target answered with an error in the last 7
  days at least as often as it succeeded.
- **One request, one event.** When the server tap and your hosting logs both report the same
  request, it counts once.

## 4. Things to ask

- "Lint example.com with the AAI tools and tell me the three fixes worth the most points."
- "Where do agents drop off on my site, and what's the one change that would move the most
  journeys to an account?"
- "Compare ChatGPT and Claude on my funnel this month. Which step loses each one?"
- "Which box of my sign-up flow isn't working? Show me the events behind it."
- "Take the biggest drop-off, get the fix prompt, and make the change in this repo. Show me the
  diff before you commit."
- "Install the AAI server tap and action tap in this codebase (get_install_snippet), then tell me
  how to check events arrive."

## 5. Check it by hand

```sh
curl -s -X POST http://localhost:4319/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

curl -s -X POST http://localhost:4319/mcp -H 'content-type: application/json' \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"lint_site","arguments":{"url":"https://example.com"}}}'
```

The code is in [`collector/mcp.js`](../collector/mcp.js). The end-to-end test
([`test/e2e.test.js`](../test/e2e.test.js)) calls `get_fix_prompt`, `lint_site`, `list_flows` and
`get_flow_status` against a demo site.
