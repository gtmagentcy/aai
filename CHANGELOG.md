# Changelog

## 0.4.4 (unreleased)

- **Lint: Act credits agent paths written for agents.** Same four checks, same weights (Act 30: 9 / 6 / 7.5 / 7.5), same 75.
  - `agent-form` is now **"A way for an agent to start"**: a form with a real action URL as before, **or** the exact command an agent runs, in a code span or block in agents.md, llms.txt or at most two same-site pages they link (auth.md, an agent quickstart, the MCP page; also `rel="describedby"` .md files in the home page's Link header). It counts `npx|bunx|pnpm dlx|yarn dlx|uvx <pkg> setup|init|connect|login|start|create…`, `pip|pipx|brew install <pkg>` with a run command for it, `curl -X POST` or a `POST https://…` request line to the site's own host or a subdomain, and skill or plugin installs (`npx skills add`, `claude plugin install`). The package or repo must carry the site's brand stem, or the URL must be the same site or a subdomain; in the site's own agents.md a CLI or skill command counts whoever publishes it. A command in prose, a third-party package, or an API on another host never counts. The evidence quotes the command and, where the text says so, the steps the person approves: `Agent runs \`npx @agentinbox/cli setup …\` (in agents.md); the person confirms by email, then approves the sign-in code, then claims the account`. A person in the loop is not marked down.
  - `booking-url` also passes on a sign-up or quickstart link (same site or subdomain) in llms.txt or agents.md, labelled "A start link for agents".
  - `mcp` also finds a server through `/.well-known/ard.json` (MCP entries' `remotes`, or the server card they point to), `/.well-known/mcp/server-card.json`, a `rel="ard"` link, and MCP URLs or `claude mcp add` lines in agents.md, llms.txt and the pages already read. At most two candidates are probed, same site or a subdomain only. A 401 with a Bearer `WWW-Authenticate` counts as found ("the person signs in"). The evidence names where it was found.
  - `first-value-signs` reads the agent pages too, and counts "keyless", "accountless" and "provisioned anonymously" in files written for agents, and "accountless application/mode/keys" anywhere. Still 0 points.
  - `meta` adds `start`, `mcpVia` and `mcpAuth`. The CLI shows the evidence; the local dashboard and AAI Lens Agent run say "I can start it myself: `…`" and name the person's steps.
- **Value before the gate: "Documented", display only.** No score change: the dimension stays untested, 0 points, outside the 75.
  - `meta.firstValue` = `{ creates, limits, handover, tools, sources }`: what the no-login path gives, quoted (≤ 15 words, with the file) from agents.md, the agent pages already read (auth.md) and llms.txt. Conservative patterns, nothing invented, `null` when the files say nothing concrete. Tools are the site's own CLI subcommands named in code, and MCP tool names an ard.json entry or a server card lists in public (no extra request). Example, novu.co: a keyless temporary agent (~5 free replies, expires in ~24h); the person opens the in-channel claim link; tools: novu connect.
  - The CLI prints it under the sign as "before an account: …", and the sign reads "✓ Documented … · confirm with a walk-through".
  - AAI Lens: when signs are found, the Value ring shows a dashed partial arc labelled "documented" (Overview tile) and "Documented: keyless mode · confirm with a walk-through" (AAI tab). The expanded Value section has a "What an agent gets before an account" block. Agent run's value step says what it would get ("Before any account I can set up a keyless temporary agent (~5 free replies); you open the in-channel claim link to keep it.").
  - Fix: AAI Lens now receives `meta.start`, `mcpVia` and `mcpAuth` (they were not passed through before, so Agent run fell back to the old wording).
- Real runs, before → after (public estimate out of 75, Act out of 30): novu.co 59 → 75 (Act 13.5 → 30), agentinbox.md 39 → 56 (Act 0 → 16.5), clerk.com 50 → 66 (Act 13.5 → 30), linear.app 32 → 40 (Act 0 → 7.5, its OAuth MCP server named in agents.md), gtmagentcy.com/aai/ 66 → 75 (the `POST https://gtmagentcy.com/api/lead` request in agents.md), stripe.com 51 and gtmagentcy.com 75 unchanged.
- SPEC §2.2, docs/patterns/agent-forms.md, the aai-implement skill and AAI Lens's explanations updated to match.

## 0.4.3

- **Lint: value before the gate.** `first-value-signs` now also reads the pages the lint already fetched (home and flow pages) and at most two more same-site pages whose link sounds like a way in without an account (playground, sandbox, test mode, try it), found in llms.txt or on the home page. It counts plain claims such as "no signup required", "without an API key", "keyless mode", "public sandbox" or a claim link, and never "free trial", "sign up free", "no credit card required" or "No account? Sign up". Words inside link URLs and negated phrases ("can't … without an account") don't count. `found` names the phrase and where it was: `"keyless mode" in agents.md`. Still a sign worth 0 points; the 75-point scale is unchanged. `estimate().by["Value before the gate"].signs` says whether one was found.
- **Display:** the CLI, the local dashboard and AAI Lens show this dimension as "Needs a walk-through", plus "signs found ✓" when the lint saw one, instead of a failed check or a bare "untested".

## 0.4.2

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
