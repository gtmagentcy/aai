# AAI skill demo, 2026-12-23

The `aai` skill run end to end on gtmagentcy.com and resend.com on 2026-12-23: the check through
the hosted MCP server, the score explained by dimension, the ranked fixes, and the opt-in
recommendation check. gtmagentcy.com scored 75 / 75 (Operable); resend.com 57 / 75 (Readable,
missing an agent-submittable form and agents.md). Claude (haiku, through Claude Code) recommended
Resend in 3 of 3 buyer questions (ranks #1, #2, #5) and GTMagentcy in 0 of 3, naming Single Grain,
Directive Consulting and Refine Labs instead. ChatGPT and Gemini did not run: the OpenAI and
Anthropic keys on this machine were rejected (401) and the Gemini key is out of prepaid credits
(402). Total model spend for the final runs: about $0.005, on the Claude Code subscription.

Open [index.html](index.html). Raw output per site in `gtmagentcy.com/` and `resend.com/`
(`aai-check.json`, `recommend-eval.json`, and the markdown each script prints). `node build.mjs`
rebuilds the page from the JSON.

## How it was run

```bash
S=plugin/skills/aai/scripts
node $S/aai-check.mjs gtmagentcy.com --out docs/research/2026-12-23-aai-skill-demo/gtmagentcy.com
node $S/recommend-eval.mjs gtmagentcy.com --providers openai,anthropic,gemini,claude-code --questions 3 \
  --out docs/research/2026-12-23-aai-skill-demo/gtmagentcy.com
# same for resend.com
```

## Does the skill trigger? (`claude -p`, Claude Code 2.1.339, sonnet)

1. Plugin loaded with `--plugin-dir plugin`, prompt "Check resend.com for AI agents. Keep the answer
   short.": with the first description the model answered from WebFetch instead; after the
   description was front-loaded ("Use this first whenever someone asks to check, score or audit a
   website ... for AI agents"), it called the plugin's `check_site` MCP tool directly and answered
   57/75 with the two fixes. All five skills (`aai:aai` and the four others) loaded.
2. Skill only (a temp plugin with just `skills/aai`, no MCP server), prompt "Is gtmagentcy.com
   agent-ready? What's its AAI score?": the model invoked the `aai` skill, ran
   `scripts/aai-check.mjs gtmagentcy.com`, answered 75 / 75 by dimension, named what the scan can't
   see, and offered the recommendation check without running it (it spends API credits).
