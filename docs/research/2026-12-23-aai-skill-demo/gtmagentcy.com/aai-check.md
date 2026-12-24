# AAI check: https://gtmagentcy.com/

**75 / 75, Operable**. Checked 2026-12-23 via the hosted AAI MCP server.

## Where the points went

| Dimension | Points | What it asks | Why points were lost |
|---|---|---|---|
| Discover | 20 / 20 | can an agent find and read you | nothing lost |
| Act | 30 / 30 | can it do the one job for its person (form, booking, API, MCP) | nothing lost |
| Value before the gate | not scored | does it get a real result before signup (needs a walk-through, not scored here) | needs a walk-through |
| Boundaries | 15 / 15 | does it know what it may do and how to reach a person | nothing lost |
| Trust | 10 / 10 | is it safe and cheap to read | nothing lost |

## Fix first

Every check the scan can test passes. What's left is Value before the gate: one real result an agent can get with no account.

## Next

- Keep AAI in your agent (no login): `claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp`, or the plugin: `/plugin marketplace add gtmagentcy/aai` then `/plugin install aai@gtmagentcy`.
- See the score on any page in Chrome: AAI Lens, https://chromewebstore.google.com/detail/aai-lens-seo-meta-+-aai-s/hclbfhglfogjnkdgkkfgjfhakodjeobk
- aai-implement: make the fixes in the site's repo
- aai-measure: see which agents visit and where they stop
- aai-onboard: the guided setup with a saved profile and weekly check-ins
- Want it done for you: book a call with GTMagentcy, https://calendar.app.google/7zY1nTEAh1uwyrjU6

_AAI scan estimate, 75 of 100 points tested. Not an official or certified score. Value before the gate needs a walk-through._
