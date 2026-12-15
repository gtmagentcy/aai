---
name: aai-implement
description: Make a website usable by AI agents in its own codebase, following AAI (Agent Application Interface). Adds llms.txt, agents.md, openapi.json and /.well-known/mcp.json, unblocks agent user agents in robots.txt, makes the core form (demo, quote, sign-up) submittable by an agent with the person's approval, and re-scores. Use when someone asks to add llms.txt or agents.md, make their site agent-ready, let ChatGPT or Claude book a demo or sign up on their site, or fix an AAI audit.
---

# AAI implement

You make the fixes from an AAI audit in the repository you're working in, then re-score. The
person owns every word that ships, so you show them each file before it lands.

## 0. Know the site

1. Find the production URL (from the README, the deploy config or package.json `homepage`, or ask).
2. Score it: `check_site` (MCP) or `npx -y @gtmagentcy/aai <url> --json --no-open`. Keep the
   score so you can show before and after.
3. Find how the site is served (static files, Next.js, Express, a CMS, Firebase, Cloudflare). That
   decides where each file goes. Public files go wherever `/robots.txt` is served from today.
4. Ask the person the facts you can't read from the code: the one job an agent should finish here
   (book a demo, get a quote, start a trial, sign up, buy), what agents may **not** do, the human
   contact, and the booking link. Don't guess these.

## 1. Draft the files

Call `generate_files` (MCP) with the URL and the facts the person gave you. It returns llms.txt,
agents.md, openapi.json and, if there's an MCP server, `.well-known/mcp.json`. Without MCP, start
from the templates at https://github.com/gtmagentcy/aai/tree/main/templates.

Then make them true for *this* codebase:

- **openapi.json** describes endpoints that exist. If the core job has no JSON endpoint, either
  write one (step 2) or leave the path out and tell the person. Never publish an endpoint that
  404s.
- **agents.md** has a Permitted list, a Not permitted list, "ask your person first", how to call
  the API, and a human contact. Every write needs `"approvedByUser": true`.
- **llms.txt** opens with what the product does, for whom, and the one job. Its links must resolve.

## 2. Fix in score order

Work through the failing checks, biggest points first. For each one, call `get_fix` (MCP) to get
the fix text and the prompt. In brief:

| Check | Points | Fix |
|---|---|---|
| ai-crawlers | cap | Remove `Disallow: /` for GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot, Google-Extended (the owner may keep training crawlers out on purpose: ask) |
| agent-form | 9 | A way for an agent to start: the core form posts to a real `action` URL that accepts a plain POST (no CAPTCHA on the agent path), or agents.md gives the exact start command in a code block (`npx <your-cli> setup`, `curl -X POST` to your API), naming any step a person approves |
| agents-md | 9 | Publish /agents.md |
| openapi | 7.5 | Publish /openapi.json for the endpoint(s) agents may call |
| mcp | 7.5 | Publish /.well-known/mcp.json (or an ard.json entry, or the install line in agents.md), pointing at an MCP server if there is one |
| booking-url | 6 | Put the booking link in the HTML, not only inside a widget; for self-serve, a sign-up link in the HTML or a quickstart link in llms.txt |
| human-route | 6 | A mailto, tel or /contact link in the HTML |
| https, page-weight | 5 each | HTTPS; keep key pages under ~500 KB of HTML |
| html-content, llms-txt, structured-data, sitemap | 4 each | Server-render the text; /llms.txt; Organization JSON-LD; /sitemap.xml |

For "Value before the gate" (not scored by the lint, worth 25 points in the standard), read
`get_pattern("mcp-first-value")` and `get_pattern("claim-link")`. Suggest the smallest real result
an agent could get for its person with no account. Propose it; don't build it unasked.

## 3. Show, then write

Show each new file and each diff before you write it. Keep the site's own conventions (where
public files live, how routes are added, its test and lint commands). Run the project's build and
tests.

## 4. Re-score and report

Re-run the check against a preview or local URL if the person has one. If not, tell them the score
will update after they deploy. Report before and after, what changed, and what's still open.
Never deploy on your own: deploying is the person's call.

## Rules

- No invented facts in agents.md or llms.txt: no prices, customers, certifications or regions the
  person didn't give you.
- Don't add a CAPTCHA bypass or weaken real abuse protection. Give agents their own documented
  path that requires the person's approval.
- Writes that agents can call must require `"approvedByUser": true` and a real email from the
  person. Say this in agents.md.
- To count agent traffic once this is live, hand over to the **aai-measure** skill.
