# AAI for Claude Code

Check whether AI agents can use a website, get the fixes in order, and measure the agents that visit.
AAI (Agent Application Interface) is the part of a site an AI agent uses: how it finds the site, acts
on it for a person, and knows what it may do. The plugin adds five skills and connects the hosted AAI
MCP server. No account and no API key.

## Install

Run these one at a time in Claude Code:

```
/plugin marketplace add gtmagentcy/aai
```

```
/plugin install aai@gtmagentcy
```

## Try it

- "Check resend.com for AI agents with AAI and explain the score."
- "Give me the three fixes worth the most points for example.com, with a prompt for each."
- "Draft llms.txt and agents.md for my site and show me before you change anything."

## What's inside

| Skill | What it does |
|---|---|
| `aai` | Start here. Scores any URL, explains it and ranks the fixes. |
| `aai-onboard` | Sets AAI up in your repo, step by step. |
| `aai-audit` | A full audit of one site. |
| `aai-implement` | Writes the missing files and changes in your repo. |
| `aai-measure` | Installs the taps that count agent visits, on your own collector. |

The MCP server at `https://gtmagentcy.com/api/aai/mcp` has eight read-only tools. It reads about a
dozen public pages of the site you name.

## What it sends

- A check sends the site's address to the AAI server. It keeps the report in memory for up to ten
  minutes and doesn't save it.
- The optional recommendation check asks ChatGPT, Claude, Gemini or Perplexity about your site, using
  your own API keys. It runs only when you ask for it.
- Agent measurement sends events to the collector you run, never to us.

[Docs](https://gtmagentcy.com/aai/docs/claude-code.html) ·
[Privacy](https://gtmagentcy.com/aai/docs/privacy.html) ·
[Terms](https://gtmagentcy.com/aai/docs/terms.html)

## Problems

If the `aai` tools don't show up, run `/mcp` and reconnect `aai`. If a site can't be read, it may be
blocking automated requests; the answer says so. For anything else, open an issue at
https://github.com/gtmagentcy/aai/issues or write to netanel@gtmagentcy.com. Please send security
reports by email.

MIT licence.
