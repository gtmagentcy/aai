---
name: aai-audit
description: Score a website for AI agents with AAI (Agent Application Interface) and rank what to fix first. Use when someone asks whether AI agents (ChatGPT, Claude, Perplexity, browser agents) can find, understand and act on a site; asks for an agent-readiness check, an AAI score, or a review of llms.txt, agents.md, OpenAPI or an MCP card; or wants to know why agents don't sign up, book or buy on their site.
---

# AAI audit

You score one site for AI agents and say what to fix first. AAI is a five-part standard:
Discover (20 points), Act (30), Value before the gate (25), Boundaries (15), Trust (10). The public
lint tests 75 of the 100 points. "Value before the gate" needs a walk-through, so the lint reports it
as signs only and never as points.

## 1. Get the report

Use the first route that works:

1. **The `aai` MCP server** (connected through the plugin or as a connector): call
   `check_site` with the URL.
2. **The CLI** (Node 20+): `npx -y @gtmagentcy/aai <url> --json --no-open`. It prints the same
   report as JSON.
3. **Neither available**: send the person to https://gtmagentcy.com/aai/ to run it in the
   browser. Don't make up a score.

The lint reads about a dozen public URLs on the site (home, robots.txt, llms.txt, agents.md,
sitemap, up to five flow pages, the OpenAPI and MCP paths). It sends no forms and calls no tools.

## 2. Read it to the person

Open with three lines:

- **Score and band**: `NN / 75` and the band (Closed under 40, Readable 40 to 69, Operable 70 to 89,
  Designed 90 and up). If `capped` is true, robots.txt blocks AI crawlers and the score is held at
  10. Say so first, because nothing else counts until that's fixed.
- **Where agents stop today**: the first dimension with a failing check, in plain words. For
  example: "An agent can read what you do but has no way to book the demo."
- **The single most valuable fix**, with its points.

Then list the failing checks, ranked by points (largest first). For each one, give one line: what
is missing, and the fix. Use `get_fix` (MCP) for the exact fix text and template. Group by
dimension only if there are more than five.

Close with what the lint *can't* see: whether an agent gets real value before an account (the
"Value before the gate" signs), and whether the endpoints actually work when called.

## 3. Offer the next step

- They have the site's code open: offer the **aai-implement** skill to make the fixes in their
  repo.
- They don't: offer `generate_files` (MCP) so they get draft llms.txt, agents.md, OpenAPI and MCP
  card to hand to whoever owns the site.
- They want to know whether agents *already* visit and where they drop: the **aai-measure**
  skill.

## Rules

- Report only what the report says. Don't invent checks, points or competitor scores.
- Never call it an official or certified score. It's an estimate from public pages: "AAI lint
  estimate, 75 of 100 points tested".
- One site per request. Don't scan lists of domains. Point people who need volume to
  https://gtmagentcy.com/aai/.
- If the site can't be fetched (timeout, 403, a bot wall), say so. A site that blocks the lint
  probably blocks agents too, and that's a finding in itself.
