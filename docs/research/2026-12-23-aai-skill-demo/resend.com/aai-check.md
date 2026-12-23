# AAI check: https://resend.com/

**57 / 75, Readable**. Checked 2026-12-23 via the hosted AAI MCP server.

## Where the points went

| Dimension | Points | What it asks | Why points were lost |
|---|---|---|---|
| Discover | 20 / 20 | can an agent find and read you | nothing lost |
| Act | 21 / 30 | can it do the one job for its person (form, booking, API, MCP) | A form an agent can submit (9 pts): No form an agent can submit with a plain POST. The agent can recommend you but can't book, quote or sign up for its person. |
| Value before the gate | not scored | does it get a real result before signup (needs a walk-through, not scored here) | Says what an agent can do before an account (0 pts): Nothing says what an agent can get before an account. Not scored by the scan, but it's where agents drop off. |
| Boundaries | 6 / 15 | does it know what it may do and how to reach a person | agents.md with what agents may and may not do (9 pts): No /agents.md saying what agents may and may not do, so a careful agent stops or a careless one guesses. |
| Trust | 10 / 10 | is it safe and cheap to read | nothing lost |

## Fix first

1. **A form an agent can submit** (Act, 9 pts). Found: No form with a real action target on 4 page(s) checked.
   No form an agent can submit with a plain POST. The agent can recommend you but can't book, quote or sign up for its person.
   Fix: Give your core form (demo, quote, sign-up) a real action URL that accepts a plain POST, and say so in agents.md. See docs/patterns/agent-forms.md
   Prompt for a coding agent: Make the core form (demo, quote or sign-up) submittable by an agent: a real action URL that accepts a plain POST, named fields, no CAPTCHA on the agent path; require approvedByUser: true and the person's own email for agent submissions. Document it in agents.md.
   Docs: https://gtmagentcy.com/aai/docs/checks.html#agent-form
2. **agents.md with what agents may and may not do** (Boundaries, 9 pts). Found: No agents.md at /agents.md.
   No /agents.md saying what agents may and may not do, so a careful agent stops or a careless one guesses.
   Fix: Publish /agents.md with a Permitted and a Not permitted list, and how to reach a person. Template: templates/agents.md
   Prompt for a coding agent: Write /agents.md from the AAI template: Permitted, Not permitted, Ask your person first, How to call it (with one full example request), When you hit a wall, Facts agents get wrong. Link it from llms.txt.
   Docs: https://gtmagentcy.com/aai/docs/checks.html#agents-md
3. **Says what an agent can do before an account** (Value before the gate, 0 pts). Found: No sign of a no-login path in llms.txt, 4 page(s).
   Nothing says what an agent can get before an account. Not scored by the scan, but it's where agents drop off.
   Fix: Design one first result an agent can reach with no login, then ask for the account with a claim link. See docs/patterns/agent-sign-up.md
   Prompt for a coding agent: Find the smallest real result this product can give an agent's person with no account (a quote, a sandbox key, a preview, available slots). Propose how to expose it (MCP tool or endpoint) and how a claim link turns it into an account. Don't build it until I agree.
   Docs: https://gtmagentcy.com/aai/docs/checks.html#first-value-signs

## Next

- Keep AAI in your agent (no login): `claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp`, or the plugin: `/plugin marketplace add gtmagentcy/aai` then `/plugin install aai@gtmagentcy`.
- See the score on any page in Chrome: AAI Lens, https://chromewebstore.google.com/detail/aai-lens-seo-meta-+-aai-s/hclbfhglfogjnkdgkkfgjfhakodjeobk
- aai-implement: make the fixes in the site's repo
- aai-measure: see which agents visit and where they stop
- aai-onboard: the guided setup with a saved profile and weekly check-ins
- Want it done for you: book a call with GTMagentcy, https://calendar.app.google/7zY1nTEAh1uwyrjU6

_AAI scan estimate, 75 of 100 points tested. Not an official or certified score. Value before the gate needs a walk-through._
