---
name: aai
description: Use this first whenever someone asks to check, score or audit a website (a URL or domain) for AI agents, agent readiness, AI visibility or AAI, or asks whether ChatGPT, Claude or Gemini can use or would recommend a site. AAI (Agent Application Interface) checks the site in one step with no install and no login, scores it out of 75, explains in plain words which part lost points and why, gives the ranked fix list, and shows how to keep going (connect the AAI MCP server, AAI Lens, the implement and measure skills). Optional add-on, only on request, asks ChatGPT, Claude, Gemini and Perplexity real buyer questions to see whether they recommend the site or its competitors, and why. Triggers on "aai", "check my site for AI agents", "is example.com agent-ready", "AAI score", "will ChatGPT recommend us", "can Claude use my website".
---

# AAI: check a site for AI agents

The entry point to AAI. One URL in, three things out: the score explained, the fixes in order, and
the way to keep going. No account at any step. Value first, account last.

AAI scores five parts, 100 points: Discover 20, Act 30, Value before the gate 25, Boundaries 15,
Trust 10. The public scan tests 75 of them. "Value before the gate" needs a walk-through, so the scan
reports signs of it and never points.

## 1. Run the check

Ask for the URL if you don't have one. One site per run.

Use the first route that works:

1. **The `aai` MCP server is connected** (tools `check_site`, `get_fix`): call `check_site` with
   the URL, then `get_fix` for each failing check, largest points first.
2. **You can run Node 20+**: `node <this skill's folder>/scripts/aai-check.mjs <url>` (in Claude
   Code the folder is `${CLAUDE_SKILL_DIR}`). It calls the hosted MCP server over HTTPS, falls back to
   the CLI (`npx -y @gtmagentcy/aai <url> --json --no-open`) if the server is down, and prints a
   markdown report with every fix. Add `--json` for the raw result.
3. **Only a shell**: call the server directly, no install:
   ```bash
   curl -s https://gtmagentcy.com/api/aai/mcp -H 'content-type: application/json' \
     -H 'accept: application/json, text/event-stream' \
     -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"check_site","arguments":{"url":"example.com"}}}'
   ```
   `result.structuredContent` has `score`, `band`, `capped`, `by_dimension` and `failing` (each with
   `points`, `found`, `fix`). Same call with `"name":"get_fix","arguments":{"check":"<id>"}` for a fix.
4. **None of these**: send the person to https://gtmagentcy.com/aai/ to run it in the browser.

Never invent a score. If the site can't be fetched (timeout, 403, a bot wall), say so: a site that
blocks the scan probably blocks agents too, and that is a finding.

## 2. Explain the score

Open with three lines:

- **Score and band**: `NN / 75`, the band (Closed under 40, Readable 40 to 69, Operable 70 to 89,
  Designed 90 and up). If `capped` is true, robots.txt blocks AI assistants and the score is held at
  10: say that first, nothing else counts until it's fixed.
- **Where an agent stops today**, in plain words: "An agent can read what you do but can't book the
  demo for its person."
- **The one fix worth the most points.**

Then one line per dimension that lost points: the dimension, `got / of`, and why, in words the
owner would use. What each dimension asks:

| Dimension | Asks | Usual reasons for lost points |
|---|---|---|
| Discover (20) | Can an agent find and read you? | Content only after JavaScript; AI crawlers blocked; no llms.txt, JSON-LD or sitemap |
| Act (30) | Can it do the one job for its person? | No form that takes a plain POST; no booking or start link in the HTML; no OpenAPI; no findable MCP server |
| Value before the gate (not scored) | Does it get a real result before signup? | Nothing says what an agent can get without an account |
| Boundaries (15) | Does it know what it may do, and who to hand over to? | No agents.md; no route to a person |
| Trust (10) | Is it safe and cheap to read? | No HTTPS; very heavy HTML |

End with what the scan can't see: whether an agent gets real value before an account, and whether
the endpoints work when called.

## 3. The fix list and how to keep going

List the failing checks ranked by points, one line each: what's missing, the fix, and the ready
prompt for a coding agent from `get_fix`. If they have no repo open, offer `generate_files` (MCP)
for draft llms.txt, agents.md, openapi.json and MCP card to hand to whoever owns the site.

Then the next steps, in this order, only the ones that apply:

- **Keep AAI in your agent, no login**: `claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp`,
  or the whole plugin: `/plugin marketplace add gtmagentcy/aai` then `/plugin install aai@gtmagentcy`.
  Claude, ChatGPT, Cursor and others: https://gtmagentcy.com/aai/docs/
- **See it on any page in Chrome**: AAI Lens,
  https://chromewebstore.google.com/detail/aai-lens-seo-meta-+-aai-s/hclbfhglfogjnkdgkkfgjfhakodjeobk
- **Fix it in the repo**: the `aai-implement` skill. **Guided setup with a saved profile and weekly
  check-ins**: `aai-onboard`. **See which agents visit and where they stop**: `aai-measure`.
- **Want it done for you**: book a call with GTMagentcy, https://calendar.app.google/7zY1nTEAh1uwyrjU6
  (mention once, at the end).

## 4. Optional: will ChatGPT, Claude, Gemini recommend you?

Offer it once, after the fixes: "Want to see whether ChatGPT, Claude and Gemini recommend you or
your competitors for your category? It asks each model 2 buyer questions with your API keys, about
a cent or two." Run it **only if the person says yes**.

```bash
node <this skill's folder>/scripts/recommend-eval.mjs <url> --questions 2
```

It reads the home page, derives the category and 2 to 3 buyer questions that don't name the brand
("What's the best email API for a small Next.js startup?"), asks each model with a key, and reports
per model: does it name the site, at what rank, which competitors it names instead, and the reason
it gives. `--json` for the raw result, `--out <dir>` to save both, `--category "..."` to correct the
category, `--max-calls` caps the number of model calls (default 10).

Keys come from the environment: `OPENAI_API_KEY` (ChatGPT), `ANTHROPIC_API_KEY` (Claude),
`GEMINI_API_KEY` or `GOOGLE_API_KEY` (Gemini), `PERPLEXITY_API_KEY` (Perplexity). Inside Claude
Code with no Anthropic key, it asks Claude through `claude -p` in a clean context instead. If no
key is set, the script exits with code 3 and says how to set them: pass that on, and never ask the
person to paste a key into the chat. Never print a key.

Read the result as a sample of what each model believes today (no web search), not a ranking
study. Then connect it to the fixes: models recommend what they can read and verify, so llms.txt,
agents.md and content in the HTML are how a site gets into these answers. Design notes:
[reference/recommend-eval.md](reference/recommend-eval.md).

## Rules

- One site per run. Don't scan lists of domains.
- Report only what the scan says. No invented checks, points, competitor scores or model answers.
- Call it what it is: "AAI scan estimate, 75 of 100 points tested". Not official, not certified.
- The scan reads public pages only and submits nothing. Never deploy, publish or push for the owner.
- The recommendation check spends the person's API credits: run it only when they ask or say yes.
