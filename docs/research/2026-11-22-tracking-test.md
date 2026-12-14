# Tracking test on gtmagentcy.com, 2026-11-22

Launch-week task 3.1 asks for an end-to-end test on gtmagentcy.com: all three taps (server, action, browser) record, `scripts/aai-pull.mjs` brings the events in, and the dashboard counts match Hosting logs and Firestore. On 2026-11-22 an agent ran the checks that read only public pages and local data. Results: the browser tag is live on the pages, and agent surfaces answer (llms.txt, agents.md, /aai.js). The events stored locally, last pulled 2026-11-16, show all four sources (log, server, action, browser), but only 2 action-tap events, both on 2026-11-09. The test found a double count: the server tap and the Hosting logs both reported the same /api/lead POSTs. That is fixed in code on branch `launch-week/2026-11-22`; with it, the local funnel's Act step goes from 7 journeys to 5. The rest needs Netanel. The production pull reads Firestore and Cloud Logging with his gcloud login, and the agent was not allowed to run it. Counting the live taps also needs real agent traffic and a test POST, and both write to production. /openapi.json, /.well-known/mcp.json, /api/aai/mcp and /aai/docs/ all return 404 on the live site.

## What was tested, and how

All checks ran on 2026-11-22. They made GET requests to public gtmagentcy.com pages, using the lint's user-agent (`aai-lint/...`), which AAI drops from every count. They also read a copy of `~/.aai` taken into `/tmp` and ran the lint from this repo. Nothing was POSTed, nothing was written to Firestore or `~/.aai`, and `/api/lead` was not called.

### 1. The pages and agent surfaces (GET)

| Path | Answer | Note |
|---|---|---|
| `/` | 200 | browser tag present: `<script src="/aai.js" data-site="gtmagentcy.com" data-endpoint="https://us-central1-gtmagentcy.cloudfunctions.net/aai" data-forms="all" defer>` |
| `/aai/` | 200 | same tag |
| `/open-source/aai/` | 200 | same tag |
| `/aai.js` | 200, text/javascript, 5,014 B | the browser tag is served |
| `/llms.txt` | 200, text/plain, 12,014 B | |
| `/agents.md` | 200, text/markdown, 9,669 B | the 11-09 404 fix is live |
| `/openapi.json` | **404** | built, not deployed |
| `/.well-known/mcp.json` | **404** | built, not deployed |
| `/api/aai/mcp` | **404** | the hosted MCP server (2026-11-16) is not deployed |
| `/aai/docs/` | **404** | the docs (2026-11-16) are not deployed |

### 2. The lint (this repo, `node cli/aai.mjs <url> --json`)

| URL | Checks passed | Estimate | Failing |
|---|---|---|---|
| https://gtmagentcy.com/ | 12/14 | 60/75 | openapi, mcp |
| https://gtmagentcy.com/aai/ | 11/14 | 51/75 | agent-form, openapi, mcp |
| https://gtmagentcy.com/open-source/aai/ | 11/14 | 51/75 | agent-form, openapi, mcp |

Each run exited by itself with `--json`, so the `--json` exit fix (commit 69a85c1) works from source. npm still has 0.4.0 (`npm view @gtmagentcy/aai` on 2026-11-22), which doesn't have that fix.

### 3. The events already pulled (copy of `~/.aai`, last event 2026-11-16 12:11 UTC)

872 events for gtmagentcy.com, 2026-11-09 21:19 to 2026-11-16 12:11 UTC:

| Source / event | Count | First → last (UTC) |
|---|---|---|
| log / request (Hosting logs, the server tap for static files) | 852 | 11-09 21:19 → 11-16 12:11 |
| log / agent_visit | 1 | 11-09 22:18 |
| server / request (server tap in the `lead` and `mcp` functions) | 8 | 11-09 21:31 → 11-15 15:10 |
| browser / agent_visit (the tag) | 8 | 11-09 21:32 → 11-16 06:46 |
| browser / test | 1 | 11-09 21:31 |
| action / tool_call | 1 | 11-09 21:31 |
| action / first_value | 1 | 11-09 21:31 |

By kind: 479 script, 295 search, 64 crawler, 22 user, 8 browser, 2 coding, 1 referral, 1 unknown.

What passed:
- **All three taps have recorded in production at least once**, and the pull brought in both sources: Firestore (action and browser) and Cloud Logging (log).
- **The browser tag** keeps recording: 8 agent visits, the newest on 2026-11-16.

What didn't, or can't be told from here:
- **The action tap** has recorded only on 2026-11-09 (one tool_call and one first_value, right after the deploy). Since then no agent has called a tool on `/api/mcp` and got a result, or the tap isn't sending. The data can't say which. Section 4 has the check.
- **Double counting, now fixed in code.** All 11 `/api/lead` events are POSTs answered 400 by a script with no user-agent. Each one was recorded twice: by the server tap in `lead` and again by the Hosting log, and the two copies got different session ids. The funnel counted both, so the Act step showed 7 journeys where there were 5. Commit e8842b3 counts a request once when a server-tap copy and a log copy match on agent, method, path and status within 5 seconds. With it, the 30-day funnel to 2026-11-16 reads Reach 457 → Understand 32 → Rules 14 → Act 5 → First value 1 → Account 0. Before, it was 458 → 33 → 15 → 7 → 1 → 0. **The /aai/next/ draft quotes "458 agent visits → 7 acted → 1 result"; those numbers need the fix and a fresh pull before they go public.**
- **The 400s on /api/lead** (task 3.2) all come from scripts with no user-agent: 2026-11-09 21:29, 2026-11-10 15:20 (two) and 2026-11-11 18:16 (three, within two seconds). They look like our own tests or a probe, not agents. Why the function answers 400 is not checked here, because that needs the `lead` function's logs or a POST.

## What couldn't be tested without Netanel, and why

1. **The production pull** (`node scripts/aai-pull.mjs`). It is read-only against production, but it reads Firestore and Cloud Logging with Netanel's gcloud login. The agent tried to run it into a temporary folder, and the permission check refused it as access to his account. So the comparison of counts with Hosting logs and Firestore stops at 2026-11-16.
2. **A live round trip through each tap.** Each tap records only when something hits production: an agent fetch, an MCP tool call, a page view from an agent. Making those calls writes events to production Firestore, which this run was told not to do.
3. **The 400s.** Finding the cause means reading the `lead` function's error logs, which needs his gcloud login, or sending a test POST to `/api/lead`, which was ruled out.
4. **Deploys** (openapi.json, the MCP card, the hosted MCP and the docs). These need his OK.

## The steps left

1. Netanel: `cd ~/projects/gtmagentcy && node scripts/aai-pull.mjs --days 30`. Note the two lines it prints (Firestore: N events; Hosting logs: N requests read).
2. Count the same window straight from the sources, to compare:
   - Firestore console → `aai_events`, filter `ts >= <since>`. The count should equal the "Firestore: N events" line.
   - Logs Explorer: `resource.type="firebase_domain" AND timestamp>="<since>"`. The number read should equal the "Hosting logs" line. The number kept is lower by design, because it only keeps agents and agent surfaces.
3. Run the dashboard from this branch so the dedupe applies: `cd ~/projects/aai && git checkout launch-week/2026-11-22 && node cli/aai.mjs serve`. Then open `#funnel/gtmagentcy.com`. Each source in `metrics.sources` should show, and the Act count should match the distinct POST journeys.
4. One round trip per tap, then pull again:
   - Server and log: `curl -A "Claude-User/1.0" https://gtmagentcy.com/llms.txt` gives one log event. It shows only after the next pull, because Cloud Logging lags a few minutes.
   - Action: call one tool on the site's MCP server (`/api/mcp`) from Claude Code. That should give a tool_call, and a first_value if the tool returns a result.
   - Browser: open https://gtmagentcy.com/aai/?utm_source=chatgpt.com in a browser. That should give an agent_visit (referral).

   Then pull again and check each event appears once, with the right agent name. That also covers task 3.3's first agent.
5. The /api/lead 400s (task 3.2): read the `lead` function's logs at the times above, and find which field fails validation.
6. With his OK: deploy openapi.json, the MCP card, `/api/aai/mcp` and `/aai/docs/`. Then re-run the lint. The home page should reach 14/14 checks.
