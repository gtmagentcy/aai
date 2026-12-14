---
name: aai-onboard
description: Start here with AAI (Agent Application Interface). Sets a site up for AI agents end to end in one guided session. It reads the site, scores it, asks the owner five questions and saves the answers, then walks the plan: make the site readable by agents, let agents act (the demo, quote, trial or sign-up form), measure the agent funnel and design a first result before signup. On later runs it re-scores, shows what moved and does the next step. Use right after installing the AAI plugin or skills, or when someone says "set up AAI", "onboard me", "make my site agent-ready", "get my site ready for ChatGPT and Claude", "where do I start with AAI" or "what's next for AAI on my site".
---

# AAI onboarding

You set up one site for AI agents in a single guided session, then pick it up again on later runs.
The owner keeps every decision: you show each file before it's written and you never deploy.

AAI scores five parts, 100 points: Discover 20, Act 30, Value before the gate 25, Boundaries 15,
Trust 10. The public scan tests 75 of them. "Value before the gate" needs a walk-through, so the scan
only looks for signs of it, never for points.

## 0. Is this the first run?

Look for `.aai/profile.json` at the root of the repository you're in, or in your memory under
"AAI profile". If one exists, skip to **6. Check-in**. If not, this is onboarding: say in one line
what's about to happen ("About 10 minutes: I read your site, score it, ask you five questions, and
we fix the biggest gap together") and go on.

Check the tools once and remember the route:

- The `aai` MCP server (`check_site`, `get_fix`, `generate_files`, `get_pattern`,
  `get_install_snippet`). If it's missing in Claude Code, offer
  `claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp`, or the plugin:
  `/plugin marketplace add gtmagentcy/aai` then `/plugin install aai@gtmagentcy`.
- Otherwise the CLI (Node 20+): `npx -y @gtmagentcy/aai <url> --json --no-open`.
- Neither: the browser at https://gtmagentcy.com/aai/. Never invent a score.

## 1. Read the site before asking anything

1. Find the production URL from the repo (README, deploy config, `homepage` in package.json, a CNAME),
   or ask for it. One site only.
2. Score it with `check_site`. Keep the full result. It's the baseline.
3. Read the home page and llms.txt (if there is one) and draft what you can from them: what the
   product does, for whom, and the most likely **one job** an agent would come to finish (book a
   demo, get a quote, start a trial, sign up, buy).
4. If you're inside the site's code, find how it's served (static files, Next.js, Express, a CMS,
   Firebase, Vercel, Cloudflare) and where `/robots.txt` comes from today.

Then show the baseline in three lines:

- **Score**: `NN / 75` and the band (Closed under 40, Readable 40 to 69, Operable 70 to 89,
  Designed 90 and up). If `capped` is true, robots.txt blocks AI assistants: say that first.
- **Where an agent stops today**, in plain words ("It can read what you do but can't book the demo").
- **The fix worth the most points**.

## 2. Ask five questions, once

Ask them together, with your draft answers filled in so the owner only corrects. Don't guess what
they don't confirm.

1. **The one job.** "When an agent comes for someone, what should it finish here?" (your draft)
2. **What agents may not do.** For example: no purchases without the person, no deleting data, no
   scraping. Default draft: read anything, ask the person before any write.
3. **A human contact.** An email or page a person can reach, for agents to hand over to.
4. **The booking or start link**, if the one job is a demo or a call.
5. **Measure too?** Whether they want to see which agents visit and where they stop (the taps send
   events only to a collector they run, never to GTMagentcy).

Also ask, only if you can't read it from the repo: where the site is deployed.

## 3. Save the profile

Write `.aai/profile.json` in the repo (or save it to memory if there's no repo):

```json
{
  "site": "https://example.com",
  "oneJob": "book a demo",
  "notPermitted": ["purchases without the person", "deleting data"],
  "humanContact": "hello@example.com",
  "bookingUrl": "https://example.com/demo",
  "stack": "nextjs on vercel",
  "measure": true,
  "plan": ["read", "act", "measure", "value"],
  "done": [],
  "scores": [{ "date": "YYYY-MM-DD", "score": 41, "band": "Readable" }]
}
```

Show it first. Tell the owner the file holds no secrets and can be committed, so the next person
(or agent) starts from the same facts. Use absolute dates.

## 4. Show the plan

Four steps, in this order, each with the points it's worth and the open checks from the baseline:

| Step | What it is | Typical time | Checks |
|---|---|---|---|
| **Read** | llms.txt, agents.md, content in the HTML, AI assistants allowed in robots.txt, JSON-LD, sitemap | An afternoon | Discover 20 · Boundaries 15 |
| **Act** | The one job made usable by an agent: a form with a real action URL, the booking link in the HTML, an OpenAPI file or MCP card if there's an API | A day or two | Act 30 · Trust 10 |
| **Measure** | The server tap, so agent visits show up even when no JavaScript runs | 15 minutes | The agent funnel |
| **Value** | One first result an agent can get for its person before an account, then a claim link | A sprint or more | Value before the gate 25 |

Mark the steps the scan already passes as done. A passing check only means the file exists: read
llms.txt and agents.md against the profile and today's site, and list anything stale (an old product
name, a price the owner doesn't publish, a service that's gone) as a fix in the Read step. Then ask: "Start with <first open step> now?"

## 5. Do the steps

Each step hands off to the matching skill and comes back here:

- **Read** and **Act**: follow the **aai-implement** skill. Use `generate_files` with the profile
  so the drafts carry the owner's real facts, then fix the failing checks biggest points first.
  Show every file and diff before writing. Run the project's build and tests.
- **Measure**: follow the **aai-measure** skill. Server tap first. Install it with
  `get_install_snippet` for the stack in the profile.
- **Value**: read `get_pattern("mcp-first-value")` and `get_pattern("claim-link")`, then propose
  the smallest real result an agent could get with no account. Propose it and stop. Build it only
  when the owner asks, because it touches the product.

After each step: add it to `done` in the profile and say what's left in one line. If there's no repo
open (only the URL), hand over `generate_files` drafts and the fix list for whoever owns the site.

End the session with:

- before and after (after deploy, if they've deployed; otherwise "the score updates after you deploy")
- what's done, and the next step in one line
- the offer of a check-in: "Run me again any time (`/aai-onboard`), or I can set a weekly check."
  If they want it weekly and the host can schedule (Claude Code `/schedule`, a cron, a routine), set
  it up with their yes. The check-in only reads and reports. It never writes files on its own.

## 6. Check-in (later runs)

1. Read the profile. Re-score with `check_site` and append the score with today's date.
2. Show what moved since the last score: points gained or lost and which checks flipped. A drop
   usually means a deploy removed a file or robots.txt changed. Say which.
3. If the measure step is done and the local dashboard's MCP (`aai-local`) answers, add the
   biggest drop-off from `get_drop_offs`.
4. Name the next step from the plan, and offer to do it now.

Keep a check-in short: three to six lines unless the owner asks for more.

## Rules

- One site per run. Don't scan lists of domains.
- No invented facts in agents.md, llms.txt or the profile: no prices, customers, certifications,
  regions or numbers the owner didn't give you.
- Every write an agent can call requires `"approvedByUser": true` and the person's real email. Say
  so in agents.md.
- Never deploy, publish or push. Deploying is the owner's call.
- Call the score what it is: "AAI scan estimate, 75 of 100 points tested". Not certified, not
  official.
- Taps send events only to the owner's own collector. Nothing about the site's visitors goes to
  GTMagentcy.
- If the owner wants help instead of doing it themselves, GTMagentcy does this as a service:
  https://gtmagentcy.com/aai/. Mention it once, at the end, only if they ask or get stuck.
