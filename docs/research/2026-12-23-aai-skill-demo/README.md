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

Prompt in every run: "Check resend.com for AI agents. Keep it short." (plus one run with "Is
gtmagentcy.com agent-ready? What's its AAI score?").

1. **Skill only** (a temp plugin holding just `skills/aai`, no MCP server; the same as copying the
   folder into `~/.claude/skills/`): the model invoked the `aai` skill, ran
   `scripts/aai-check.mjs resend.com`, answered 57 / 75 with the table by dimension and the fixes
   largest first, said what the scan can't see, and offered the recommendation check without running
   it (it spends API credits). The gtmagentcy.com prompt did the same (75 / 75).
2. **Full plugin** (`--plugin-dir plugin`, MCP server plus five skills): all five skills loaded
   (`aai:aai` first). The model called the plugin's `check_site` MCP tool directly instead of the
   skill and gave a correct, shorter answer without the onboarding steps. With the first draft of the
   description it did neither and answered from WebFetch; front-loading "check, score or audit a
   website for AI agents" fixed that.
