# The aai skill and the MCP index plan

On 2026-12-23 the AAI plugin gained one entry-point skill, `aai`: paste a URL, get the score
explained, the fixes in order and the way to keep going, with no install and no login, plus an
opt-in check of whether ChatGPT, Claude, Gemini and Perplexity recommend the site. This plan lists
where the hosted AAI MCP server (`https://gtmagentcy.com/api/aai/mcp`) and the skill should be
listed before the launch on Tuesday 2027-01-12, what each index needs, and the exact steps. Nothing
here has been submitted; every submission waits on Netanel. On 2026-12-23 the server was not in the
official MCP registry (search for "gtmagentcy" returned 0) and had no Glama page.

## What ships with the skill (branch `feat/aai-skill`)

- `plugin/skills/aai/SKILL.md`: the entry point. Route order: the `aai` MCP tools if connected, then
  `scripts/aai-check.mjs` (hosted server over HTTPS, CLI fallback), then a raw `curl` JSON-RPC call,
  then the browser scan. Explains each dimension, ranks fixes with `get_fix`, then onboarding:
  `claude mcp add`, the plugin, AAI Lens, `aai-implement` / `aai-onboard` / `aai-measure`, a call.
- `plugin/skills/aai/scripts/recommend-eval.mjs` and `reference/recommend-eval.md`: the opt-in
  recommendation check and its design.
- Listings: README (install line at the top), llms.txt, AGENTS.md, marketplace.json, plugin.json,
  CHANGELOG. `claude plugin validate` passes for the marketplace and the plugin.
- gtmagentcy.com: branch `feat/aai-skill-listing` (from `feat/admin-gtm-machine`) adds the skill to
  `/agents.md`, `/llms.txt` and `/aai/skills/aai/`. Not deployed.

## Before any submission (one hour, Netanel or an agent with his yes)

1. Merge `feat/aai-skill` into `main` of `gtmagentcy/aai`, so every link above resolves on GitHub.
2. Deploy `feat/aai-skill-listing` with the site trunk, so `/aai/skills/aai/SKILL.md` is live.
   `/aai/skills/` itself returns 404 (there is no index page); the skill files under it return 200.
   Add a small index page there or link `/aai/docs/skills.html` instead.
3. Decide the registry name. Two options for the official registry:
   - `io.github.gtmagentcy/aai`: GitHub login as a member of the `gtmagentcy` org. Fastest.
   - `com.gtmagentcy/aai`: proves the domain. Needs `/.well-known/mcp-registry-auth` (HTTP) or a DNS
     TXT record with a public key. Better for trust; 15 more minutes.
   Recommendation: `com.gtmagentcy/aai`, since the product is the domain's.
4. Check the server answers `initialize`, `tools/list` and one `tools/call` from a clean client
   (done on 2026-12-23 with `curl`; repeat on the deploy that ships).

## The indexes

| Index | What it lists | What it needs | Effort | Priority |
|---|---|---|---|---|
| Official MCP Registry (registry.modelcontextprotocol.io) | Remote and package MCP servers; feeds GitHub's MCP registry, VS Code, PulseMCP and others | `server.json` with a namespaced name, description, version, `remotes` (streamable-http URL); auth by GitHub or domain; `mcp-publisher` CLI | 30 min | 1 |
| Anthropic / Claude connectors directory | Remote MCP servers shown in Claude.ai, Desktop and Code | Review form; tool annotations (we have `readOnlyHint` on every tool), privacy policy URL, docs URL, support contact, a server that works without auth; review takes weeks | 1 h + wait | 1 |
| Claude Code plugin directory | Plugins (`/plugin install`) | `claude plugin validate` passing (it does), README, privacy policy, a public repo; submission form; a safety scan and policy review run on their side | 30 min + wait | 1 |
| Smithery (smithery.ai) | Remote and local servers, with a hosted playground | Sign in with GitHub, "Add server", paste the URL for a remote server (no config needed for no-auth); optional `smithery.yaml` only for local builds | 20 min | 2 |
| Glama (glama.ai/mcp) | GitHub-indexed servers and remote connectors | Indexes public repos itself; claim by adding `glama.json` (`{"$schema":"https://glama.ai/mcp/schemas/server.json","maintainers":["<github user>"]}`) to the repo root; remote URL added on the server page | 20 min | 2 |
| PulseMCP (pulsemcp.com) | Directory and weekly newsletter | Pulls from the official registry; otherwise the submit form (name, URL, repo, description) | 10 min | 2 |
| mcp.so | Large community directory | "Submit" on the site (GitHub login): name, URL, repo, short description, tags | 10 min | 3 |
| Agent Skills listings (skills.sh, skillsmp.com, awesome-claude-skills lists, agentskills.io) | `SKILL.md` folders | A public repo path to the skill folder; skills.sh lists what people install with `npx skills add gtmagentcy/aai`; the awesome lists take a PR with one line | 30 min | 2 |
| Cursor directory, VS Code MCP gallery | Servers for those editors | VS Code reads the GitHub MCP registry, which reads the official one; Cursor directory takes a submit form | 10 min | 3 |

The details of each form change often. Check each one on the day of submission; the table is the
state of knowledge on 2026-12-23, not a promise of what the form asks.

## Exact steps, in order

1. **Official registry** (unlocks GitHub, VS Code and PulseMCP):
   ```bash
   brew install mcp-publisher            # or the release binary from modelcontextprotocol/registry
   mcp-publisher init                    # writes server.json; edit it to the draft below
   mcp-publisher login dns --domain gtmagentcy.com --private-key <key>   # or: login github
   mcp-publisher publish
   curl "https://registry.modelcontextprotocol.io/v0/servers?search=gtmagentcy"   # verify
   ```
   Draft `server.json`:
   ```json
   {
     "$schema": "https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json",
     "name": "com.gtmagentcy/aai",
     "title": "AAI: Agent Application Interface",
     "description": "Score any website for AI agents, get the fix per check, and draft its llms.txt, agents.md, OpenAPI and MCP card. Read-only, no auth.",
     "version": "0.4.3",
     "websiteUrl": "https://gtmagentcy.com/aai/docs/",
     "repository": { "url": "https://github.com/gtmagentcy/aai", "source": "github" },
     "remotes": [{ "type": "streamable-http", "url": "https://gtmagentcy.com/api/aai/mcp" }]
   }
   ```
   Check the `$schema` URL against the registry docs on the day; it is versioned.
2. **Claude Code plugin directory**: run `claude plugin validate .` and `claude plugin validate plugin`
   on `main`, then submit `gtmagentcy/aai` through Anthropic's plugin submission form, with the
   privacy policy https://gtmagentcy.com/aai/docs/privacy.html.
3. **Claude connectors directory**: submit the remote server through Anthropic's MCP directory form:
   URL, no auth, the eight tools and their read-only annotations, docs, privacy policy, support email.
4. **Smithery**: add the remote URL; run its playground on `check_site` with `resend.com`.
5. **Glama**: add `glama.json` to the repo root on a branch, merge, then claim the server page and
   add the remote URL.
6. **PulseMCP and mcp.so**: one form each, same copy as the registry description.
7. **Skills listings**: one-line PRs to the awesome-claude-skills lists pointing at
   `plugin/skills/aai/`; check `npx skills add gtmagentcy/aai` installs the skills and say so in the
   README if it does.
8. Record each listing URL in `docs/plans/2027-01-12-launch-machine.md` (or the launch tracker) the
   day it goes live.

## Copy to reuse in every form

- **Name:** AAI (Agent Application Interface)
- **One line:** Score any website for AI agents and get the fixes, over MCP, with no login.
- **Description:** AAI checks whether AI agents can find a site, act on it for their person, know
  what they may do, and trust it. `check_site` scores it out of 75 with the failing checks ranked by
  points; `get_fix` gives the fix and a prompt for a coding agent; `generate_files` drafts llms.txt,
  agents.md, OpenAPI and the MCP card. Read-only, no auth, open source (MIT).
- **Categories:** developer tools, SEO / AI visibility, web.
- **Links:** server `https://gtmagentcy.com/api/aai/mcp`, repo `https://github.com/gtmagentcy/aai`,
  docs `https://gtmagentcy.com/aai/docs/`, privacy `https://gtmagentcy.com/aai/docs/privacy.html`,
  Lens https://chromewebstore.google.com/detail/aai-lens-seo-meta-+-aai-s/hclbfhglfogjnkdgkkfgjfhakodjeobk

## Waiting on Netanel

- Merge `feat/aai-skill` and deploy `feat/aai-skill-listing` (steps 1 and 2 above).
- Pick the registry namespace (`com.gtmagentcy` recommended) and, for it, add the DNS TXT record or
  the `/.well-known/mcp-registry-auth` file.
- Say yes to each submission; they are public and carry his name.
- For the recommendation check to cover more than Claude: a valid `OPENAI_API_KEY` (the one in
  ~/.zshrc was rejected on 2026-12-23), credits on the Gemini key, a valid `ANTHROPIC_API_KEY` for the
  API route, and optionally a `PERPLEXITY_API_KEY`.
