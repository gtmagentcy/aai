---
name: aai-measure
description: Measure the AI-agent funnel on a site with AAI's three taps (server, action, browser) and read where agents drop off. Use when someone asks whether ChatGPT, Claude or Perplexity visit their site, how many agents read llms.txt or call their API or MCP server, where agents stop before sign-up, or wants to install AAI tracking, import access logs, or set up Flows for sign-up, demo or checkout.
---

# AAI measure

Agents that act for a person mostly don't run JavaScript, so a normal analytics pixel misses them.
AAI counts them with three taps that feed one funnel:

**Reach → Understand → Rules → Act → First value → Account → Activated**

- **Server tap**: middleware that sees every request, including ChatGPT-User, Claude-User and
  Perplexity-User fetches, and reads of llms.txt, agents.md, openapi.json and the MCP card.
- **Action tap**: inside your API routes and MCP tools. It counts calls and first value.
- **Browser tag**: one script tag. It sees agents driving a real browser, people who arrive from an
  assistant's answer, and form submits.

Events go to a collector the person runs. Nothing is sent to GTMagentcy. No IPs, cookies, form
values or tool arguments are stored.

## 1. Run the collector

```sh
npx -y @gtmagentcy/aai serve          # dashboard + collector at http://localhost:4319
npx -y @gtmagentcy/aai demo           # or: a demo site with simulated agents, to see it first
```

For production, the collector runs anywhere Node runs (`aai serve --host 0.0.0.0`). The taps post
to it with a shared secret (`AAI_COLLECTOR`, `AAI_SITE`, `AAI_SECRET`).

## 2. Install the taps

Find the stack, then call `get_install_snippet` (MCP) with `stack` set to one of `html`, `express`,
`nextjs`, `vercel`, `cloudflare`, `firebase`, `mcp` or `logs`, plus `site` and `collector`. It
returns the files to add. Without MCP, the same snippets are on the dashboard's Install page and
in https://github.com/gtmagentcy/aai/blob/main/taps/README.md.

- Install the server tap first. It sees the most agents.
- Mark the tools or endpoints that give real value with no account as `firstValue` in the action
  tap.
- No code access? Import an access log: `npx -y @gtmagentcy/aai import access.log --site <key>`.

Show the diff, run the project's build, and leave deploying to the person.

## 3. Read the funnel

Once events arrive, connect the local dashboard's own MCP server. It reads the person's data, so it
runs on their machine, not hosted:

```sh
claude mcp add --transport http aai-local http://localhost:4319/mcp
```

Then:

- `get_funnel` gives journeys per step and per agent, with conversion between steps.
- `get_drop_offs` shows where journeys stop, biggest loss first, with the fix for each.
- `get_fix_prompt(step)` gives a ready prompt to make that fix in this repo.
- `get_journey` shows one agent's visit, event by event.
- `list_flows` and `get_flow_status` show the flows the owner drew (sign-up, demo, checkout) and
  the first box that isn't working.

Report the biggest drop-off, which agents reach it, and the one fix. Offer to make it with the
**aai-implement** skill.

## Rules

- Don't send events or site data anywhere except the person's own collector.
- Don't fabricate traffic. If the funnel is empty, say so and check the taps are installed and
  reaching the collector (the Install page has a test button).
- Agent names come from documented user agents. Where a vendor's token is unconfirmed, the
  dashboard marks it. Repeat that caveat.
