# Recommend eval: will ChatGPT, Claude, Gemini recommend you?

An optional add-on to the `aai` skill. The AAI score says whether an agent *can* use a site. This
asks the question owners actually lose sleep over: when a buyer asks an assistant for the best tool
in your category, does it name you, at what rank, who does it name instead, and why. Prototype
status, 2026-12-23: `scripts/recommend-eval.mjs`, plain Node 20+, no dependencies.

## What it does

1. **Read the site.** Fetch the home page; take the title, meta description, `og:site_name`, the H1
   and about 2,500 characters of text.
2. **Derive the category and questions.** One model call turns that into
   `{brand, category, audience, questions[]}`: 2 (default) or 3 buyer questions of the form "What's
   the best <category> for <situation>?", each a different situation, none naming a brand.
   `--category` overrides the category when the model gets it wrong.
3. **Ask each model each question** with a neutral "buying advisor" system prompt and a JSON answer
   shape: `recommendations[{rank, name, domain, why}]` and a two-sentence summary.
4. **Parse.** A recommendation is the target if its domain is the site's domain (or a subdomain), or
   its name contains the brand or the domain root. Per answer: mentioned, rank of N, the top 3, the
   stated reason. Per model: mentioned in k of n questions, best rank, the competitors it names most.
5. **Output.** JSON (everything, including every recommendation and reason) and a markdown summary:
   a verdict table per model and a question-by-model table.

## Providers and models

| Provider | Endpoint | Default model | Env |
|---|---|---|---|
| ChatGPT | `api.openai.com/v1/chat/completions` (JSON mode) | `gpt-5-mini` | `OPENAI_API_KEY`, `AAI_OPENAI_MODEL` |
| Claude | `api.anthropic.com/v1/messages` | `claude-haiku-5-5` | `ANTHROPIC_API_KEY`, `AAI_ANTHROPIC_MODEL` |
| Gemini | `generativelanguage.googleapis.com` `generateContent` (JSON mime) | `gemini-flash-latest` | `GEMINI_API_KEY` or `GOOGLE_API_KEY`, `AAI_GEMINI_MODEL` |
| Perplexity | `api.perplexity.ai/chat/completions` | `sonar` | `PERPLEXITY_API_KEY`, `AAI_PERPLEXITY_MODEL` |
| Claude (Claude Code) | local `claude -p` | `haiku` | none; used when there is no Anthropic key |

Cheap models by default: the question is what the assistant a buyer meets says, and the free and
default tiers are what most buyers meet. Use `AAI_*_MODEL` to compare a flagship (for Gemini,
`gemini-3.1-pro-preview`; `gemini-2.5-pro` returns 404).

The Claude Code route runs `claude -p` in an empty temp folder with no CLAUDE.md, no auto-memory, no
hooks, no tools, no MCP servers and no session saved, so the owner's own notes can't bias the answer.

## Cost cap

`--questions` is capped at 3 and `--max-calls` (default 10) stops the run before any call over the
cap. Default run: 1 call for the questions plus 2 per provider, so 9 calls with four providers. At
cheap-model prices that is about one to two cents. A provider that fails once (bad key, no credits,
unknown model) is not called again in the same run. Errors carry the HTTP status and a short reason,
never the provider's message, because some providers quote part of the key back.

## Limits, said plainly

- **Model knowledge, not search.** No web search tool is turned on, so the answer is what the model
  learned in training. A new product can be invisible here and still show up in search-grounded
  answers. Perplexity's `sonar` is search-grounded by design and returns citations.
- **A sample, not a study.** Two or three questions, one run, temperature at the provider default.
  Run it on another day before drawing a line.
- **JSON shape shifts answers slightly.** Asking for a ranked list gives cleaner parsing than free
  prose at the cost of a little realism. Keep the shape fixed so runs compare.
- **Name matching is fuzzy.** A brand that is a common word can false-match; the JSON keeps every
  recommendation so a person can check.

## Next versions

1. **Search-grounded mode** (`--search`): OpenAI's web search tool, Gemini's Google Search
   grounding, Claude's web search tool; record the cited URLs and whether the site's own pages, its
   llms.txt or third-party reviews were the source.
2. **Tie it to the AAI fixes**: when a model names a competitor, run `check_site` on the competitor
   and show the gap ("they have llms.txt and agents.md, you don't").
3. **Track over time**: save each run under `.aai/recommend/<date>.json` and show movement in the
   `aai-onboard` check-in.
4. **Hosted**: an MCP tool on the AAI server that runs a capped version on GTMagentcy's keys, so the
   first answer needs no key either (value first, account last). Needs a rate limit and abuse rules
   before it ships.
