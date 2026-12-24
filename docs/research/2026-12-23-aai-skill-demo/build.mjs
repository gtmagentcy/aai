// Builds index.html from the raw JSON next to it: node build.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const sites = ["gtmagentcy.com", "resend.com"];
const e = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const who = { "claude-code": "Claude", openai: "ChatGPT", anthropic: "Claude", gemini: "Gemini", perplexity: "Perplexity" };

let body = "";
for (const s of sites) {
  const c = JSON.parse(readFileSync(join(here, s, "aai-check.json"), "utf8"));
  const r = JSON.parse(readFileSync(join(here, s, "recommend-eval.json"), "utf8"));
  const pct = Math.round((c.score / c.of) * 100);
  const dims = c.dimensions.map((d) => `<tr><td>${e(d.dimension)}</td><td class="n">${d.untested ? "not scored" : `${d.got} / ${d.of}`}</td><td>${e(d.what)}</td><td>${d.reasons.length ? d.reasons.map(e).join("<br>") : d.untested ? "needs a walk-through" : '<span class="ok">nothing lost</span>'}</td></tr>`).join("");
  const fixes = c.fixes.length
    ? `<ol>${c.fixes.map((f) => `<li><b>${e(f.label)}</b> <span class="tag">${e(f.dimension)} · ${f.points} pts</span><br>${e(f.why)}<br><small>Fix: ${e(f.fix)}</small>${f.prompt ? `<details><summary>Prompt for a coding agent</summary><p>${e(f.prompt)}</p></details>` : ""}</li>`).join("")}</ol>`
    : "<p>Every check the scan can test passes. What's left is Value before the gate: one real result an agent can get with no account.</p>";
  const models = r.perModel.map((m) => `<tr class="${m.asked ? (m.mentioned ? "yes" : "no") : "na"}"><td>${e(m.label)}<br><small>${e(m.model)}</small></td><td>${e(m.verdict)}</td><td>${e(m.competitors.join(", "))}</td></tr>`).join("")
    + r.notRun.map((n) => `<tr class="na"><td>${e(n.label)}</td><td>not run: ${e(n.reason)}</td><td></td></tr>`).join("");
  const answers = r.results.filter((x) => !x.error).map((x) => `<tr class="${x.mentioned ? "yes" : "no"}"><td>${e(x.question)}</td><td>${e(who[x.provider])}</td><td>${x.mentioned ? "yes" : "no"}</td><td class="n">${x.rank ? `#${x.rank} of ${x.ofN}` : "-"}</td><td>${e(x.top.join(", "))}</td><td>${e(x.reason || "")}</td></tr>`).join("");
  body += `<section><h2>${e(s)}</h2>
<div class="score"><div class="big">${c.score}<span>/ ${c.of}</span></div><div><b>${e(c.band)}</b>${c.capped ? " (capped)" : ""}<br><small>via ${c.source === "mcp" ? "the hosted AAI MCP server" : "the AAI CLI"}, ${e(String(c.checked).slice(0, 10))}</small></div><div class="bar"><i style="width:${pct}%"></i></div></div>
<h3>Where the points went</h3><table><tr><th>Dimension</th><th>Points</th><th>Asks</th><th>Why points were lost</th></tr>${dims}</table>
<h3>Fix first</h3>${fixes}
<h3>Will AI assistants recommend ${e(r.brand)}?</h3>
<p>Category the skill derived: <b>${e(r.category)}</b>. Buyer questions (none name the brand):</p><ol>${r.questions.map((q) => `<li>${e(q)}</li>`).join("")}</ol>
<table><tr><th>Model</th><th>Verdict</th><th>Competitors it names most</th></tr>${models}</table>
<table><tr><th>Question</th><th>Model</th><th>Named?</th><th>Rank</th><th>Top 3</th><th>Stated reason (for ${e(r.brand)})</th></tr>${answers}</table>
<p><small>Cost: about $${r.cost.usdEstimate} for ${r.cost.calls} model calls. ${e(r.caveats[0])} Raw: <a href="${s}/aai-check.json">aai-check.json</a>, <a href="${s}/recommend-eval.json">recommend-eval.json</a>, markdown: <a href="${s}/aai-check.md">aai-check.md</a>, <a href="${s}/recommend-eval.md">recommend-eval.md</a>.</small></p></section>`;
}

const css = `:root{color-scheme:light dark;--fg:#16181d;--bg:#fbfbfa;--mut:#6b7079;--line:#e4e4e0;--acc:#2f5bd3;--ok:#1d7a46;--no:#b03a2e}
@media(prefers-color-scheme:dark){:root{--fg:#e8e8e6;--bg:#141518;--mut:#9aa0a8;--line:#2b2d33;--acc:#7d9cf0;--ok:#4cc38a;--no:#ef7d70}}
body{font:15px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--fg);background:var(--bg);max-width:1000px;margin:0 auto;padding:32px 20px 80px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:48px 0 12px;padding-top:24px;border-top:1px solid var(--line)}h3{font-size:16px;margin:24px 0 8px}
small,.lead{color:var(--mut)}table{border-collapse:collapse;width:100%;margin:8px 0 12px;font-size:14px}th,td{text-align:left;vertical-align:top;padding:7px 9px;border-bottom:1px solid var(--line)}th{font-weight:600;color:var(--mut)}
.n{white-space:nowrap;font-variant-numeric:tabular-nums}.score{display:flex;gap:18px;align-items:center;flex-wrap:wrap}.big{font-size:44px;font-weight:700;line-height:1}.big span{font-size:18px;color:var(--mut);margin-left:4px}
.bar{flex:1 1 200px;height:8px;background:var(--line);border-radius:4px;overflow:hidden}.bar i{display:block;height:100%;background:var(--acc)}
.tag{font-size:12px;color:var(--mut)}.ok{color:var(--ok)}tr.yes td:nth-child(3){color:var(--ok);font-weight:600}tr.no td:nth-child(3){color:var(--no);font-weight:600}tr.na td{color:var(--mut)}
li{margin:6px 0}code{font-size:13px}details summary{cursor:pointer;color:var(--acc);font-size:13px}.box{border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:16px 0}`;

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>AAI skill demo, 2026-12-23</title><style>${css}</style></head><body>
<h1>The <code>aai</code> skill, end to end</h1>
<p class="lead">2026-12-23 · two sites · the skill's own scripts (<code>aai-check.mjs</code>, <code>recommend-eval.mjs</code>) · AAI scan estimate, 75 of 100 points tested</p>
<div class="box"><b>Install:</b> <code>/plugin marketplace add gtmagentcy/aai</code> then <code>/plugin install aai@gtmagentcy</code>, then ask "aai check yoursite.com". MCP only: <code>claude mcp add --transport http aai https://gtmagentcy.com/api/aai/mcp</code>.<br>
<small>Recommendation check on this machine: the OpenAI key in ~/.zshrc and the Anthropic key in the gtmagentcy .env.local were rejected (HTTP 401), and the Gemini key found is out of prepaid credits (HTTP 402). Only Claude ran, through Claude Code (<code>claude -p</code>, haiku, clean context: no CLAUDE.md, memory, hooks or tools). The ChatGPT, Gemini and Perplexity rows fill in once working keys are set.</small></div>
${body}</body></html>`;

writeFileSync(join(here, "index.html"), html);
console.log("wrote index.html");
