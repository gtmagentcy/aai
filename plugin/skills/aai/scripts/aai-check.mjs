#!/usr/bin/env node
// AAI check for one site: score, why each dimension lost points, the ranked fix list and onboarding.
// Route 1: the hosted AAI MCP server (JSON-RPC over HTTPS, no install, no auth).
// Route 2: the CLI (`npx -y @gtmagentcy/aai <url> --json --no-open`), or AAI_CLI=/path/to/cli/aai.mjs.
// Plain Node 20+, no dependencies. Reads public pages only; submits nothing.
//
//   node aai-check.mjs <url>            markdown report on stdout
//   node aai-check.mjs <url> --json     normalized JSON on stdout
//   node aai-check.mjs <url> --out dir  writes dir/aai-check.json and dir/aai-check.md too
//   --cli                               skip the MCP server and use the CLI

import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const MCP = process.env.AAI_MCP_URL || "https://gtmagentcy.com/api/aai/mcp";
const LENS = "https://chromewebstore.google.com/detail/aai-lens-seo-meta-+-aai-s/hclbfhglfogjnkdgkkfgjfhakodjeobk";
const BOOKING = "https://calendar.app.google/7zY1nTEAh1uwyrjU6";

// Points per check for the public 75 (SPEC.md section 3), and what a failure means in plain words.
const POINTS = {
  "html-content": 4, "ai-crawlers": 4, "llms-txt": 4, "structured-data": 4, sitemap: 4,
  "agent-form": 9, "booking-url": 6, openapi: 7.5, mcp: 7.5, "agents-md": 9, "human-route": 6,
  https: 5, "page-weight": 5, "first-value-signs": 0,
};
const PLAIN = {
  "html-content": "Most AI agents don't run JavaScript. If the words only appear after scripts run, the agent sees an empty page.",
  "ai-crawlers": "robots.txt blocks AI assistants, so ChatGPT, Claude and Perplexity can't read the site at all. The score is held at 10 until this is fixed.",
  "llms-txt": "There's no /llms.txt, the short brief an agent reads first to learn what you do and where things are.",
  "structured-data": "No JSON-LD on the home page, so an agent has to guess your name, product and prices from the prose.",
  sitemap: "No sitemap, so an agent can't list your pages without crawling them one by one.",
  "agent-form": "No form an agent can submit with a plain POST. The agent can recommend you but can't book, quote or sign up for its person.",
  "booking-url": "No start link (booking, trial, pricing) in the HTML, so the agent can't hand its person the next step.",
  openapi: "No OpenAPI file, so an agent that wants to call your API has to read docs and guess.",
  mcp: "No MCP server an agent can find (/.well-known/mcp.json), so agents can't use your product as a tool.",
  "agents-md": "No /agents.md saying what agents may and may not do, so a careful agent stops or a careless one guesses.",
  "human-route": "No route to a person an agent can hand over to (contact page, support link, email).",
  https: "The site isn't served over HTTPS; agents and their people won't trust it with anything.",
  "page-weight": "The HTML is heavy; agents pay per token and skip or truncate pages that are too big.",
  "first-value-signs": "Nothing says what an agent can get before an account. Not scored by the scan, but it's where agents drop off.",
};
const DIM_WHAT = {
  Discover: "can an agent find and read you",
  Act: "can it do the one job for its person (form, booking, API, MCP)",
  "Value before the gate": "does it get a real result before signup (needs a walk-through, not scored here)",
  Boundaries: "does it know what it may do and how to reach a person",
  Trust: "is it safe and cheap to read",
};

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out");
const asJson = args.includes("--json");
const forceCli = args.includes("--cli");
const outDir = args.includes("--out") ? args[args.indexOf("--out") + 1] : null;
if (!url) { console.error("usage: node aai-check.mjs <url> [--json] [--out dir] [--cli]"); process.exit(2); }

let rpcId = 0;
async function mcpCall(name, a) {
  const res = await fetch(MCP, {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: a } }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) throw new Error(`MCP ${name}: HTTP ${res.status}`);
  let body = await res.text();
  if (body.startsWith("event:") || body.startsWith("data:")) body = body.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5)).join("");
  const d = JSON.parse(body);
  if (d.error) throw new Error(`MCP ${name}: ${d.error.message}`);
  if (d.result?.isError) throw new Error(`MCP ${name}: ${d.result.content?.[0]?.text || "tool error"}`);
  return d.result;
}

function runCli(target) {
  const local = process.env.AAI_CLI;
  const [cmd, cargs] = local ? [process.execPath, [local, target, "--json", "--no-open"]] : ["npx", ["-y", "@gtmagentcy/aai", target, "--json", "--no-open"]];
  return new Promise((resolve, reject) => execFile(cmd, cargs, { timeout: 180_000, maxBuffer: 20e6 }, (err, out) => {
    if (err && !out) return reject(err);
    try { resolve(JSON.parse(out)); } catch (e) { reject(new Error("CLI returned no JSON")); }
  }));
}

// Turn CLI output into the check_site shape.
function fromCli(r) {
  const e = r.estimate;
  return {
    url: r.url, checked: r.checked, score: e.total, of: e.of, band: e.band, capped: e.capped,
    by_dimension: Object.entries(e.by).map(([dimension, v]) => ({ dimension, ...v })),
    failing: r.checks.filter((c) => !c.pass).map((c) => ({ id: c.id, dimension: c.dim, label: c.label, points: POINTS[c.id] ?? 0, found: c.detail, fix: c.fix }))
      .sort((a, b) => b.points - a.points),
    passing: r.checks.filter((c) => c.pass).map((c) => ({ id: c.id, dimension: c.dim, label: c.label, found: c.detail })),
    meta: r.meta,
  };
}

async function main() {
  let report, source;
  if (!forceCli) {
    try { report = (await mcpCall("check_site", { url })).structuredContent; source = "mcp"; }
    catch (e) { console.error(`MCP unavailable (${e.message}); falling back to the CLI.`); }
  }
  if (!report) { report = fromCli(await runCli(url)); source = "cli"; }

  // Exact fix text per failing check, biggest points first. MCP only; the CLI already carries `fix`.
  const fixes = [];
  for (const f of [...report.failing].sort((a, b) => (b.points || 0) - (a.points || 0))) {
    let detail = null;
    if (source === "mcp") { try { detail = (await mcpCall("get_fix", { check: f.id })).structuredContent; } catch {} }
    fixes.push({ id: f.id, dimension: f.dimension, label: f.label, points: f.points || 0, found: f.found, why: PLAIN[f.id] || "",
      fix: f.fix, prompt: detail?.prompt, template: detail?.template, pattern: detail?.pattern, docs: detail?.docs || `https://gtmagentcy.com/aai/docs/checks.html#${f.id}` });
  }

  const dims = report.by_dimension.map((d) => {
    const lost = fixes.filter((f) => f.dimension === d.dimension);
    return { ...d, what: DIM_WHAT[d.dimension] || "", lost: d.untested ? 0 : d.of - d.got, reasons: lost.map((f) => `${f.label} (${f.points} pts): ${f.why}`) };
  });

  const out = {
    url: report.url, checked: report.checked, source, score: report.score, of: report.of, band: report.band, capped: report.capped,
    dimensions: dims, fixes, passing: report.passing.map((p) => p.label),
    onboarding: {
      connect_mcp: `claude mcp add --transport http aai ${MCP}`,
      plugin: ["/plugin marketplace add gtmagentcy/aai", "/plugin install aai@gtmagentcy"],
      lens: LENS,
      next: ["aai-implement: make the fixes in the site's repo", "aai-measure: see which agents visit and where they stop", "aai-onboard: the guided setup with a saved profile and weekly check-ins"],
      book_call: BOOKING,
    },
    note: "AAI scan estimate, 75 of 100 points tested. Not an official or certified score. Value before the gate needs a walk-through.",
  };

  const md = toMarkdown(out);
  if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, "aai-check.json"), JSON.stringify(out, null, 2)); writeFileSync(join(outDir, "aai-check.md"), md); }
  process.stdout.write(asJson ? JSON.stringify(out, null, 2) + "\n" : md);
}

function toMarkdown(o) {
  const L = [];
  L.push(`# AAI check: ${o.url}`, "");
  L.push(`**${o.score} / ${o.of}, ${o.band}**${o.capped ? " (capped at 10: robots.txt blocks AI assistants)" : ""}. Checked ${o.checked?.slice(0, 10)} via ${o.source === "mcp" ? "the hosted AAI MCP server" : "the AAI CLI"}.`, "");
  L.push("## Where the points went", "", "| Dimension | Points | What it asks | Why points were lost |", "|---|---|---|---|");
  for (const d of o.dimensions) L.push(`| ${d.dimension} | ${d.untested ? "not scored" : `${d.got} / ${d.of}`} | ${d.what} | ${d.reasons.length ? d.reasons.join("<br>") : d.untested ? "needs a walk-through" : "nothing lost"} |`);
  L.push("", "## Fix first", "");
  if (!o.fixes.length) L.push("Every check the scan can test passes. What's left is Value before the gate: one real result an agent can get with no account.");
  o.fixes.forEach((f, i) => {
    L.push(`${i + 1}. **${f.label}** (${f.dimension}, ${f.points} pts). Found: ${f.found}.`);
    L.push(`   ${f.why}`);
    L.push(`   Fix: ${f.fix}`);
    if (f.prompt) L.push(`   Prompt for a coding agent: ${f.prompt.replace(/\s+/g, " ").trim()}`);
    L.push(`   Docs: ${f.docs}`);
  });
  const ob = o.onboarding;
  L.push("", "## Next", "",
    `- Keep AAI in your agent (no login): \`${ob.connect_mcp}\`, or the plugin: \`${ob.plugin[0]}\` then \`${ob.plugin[1]}\`.`,
    `- See the score on any page in Chrome: AAI Lens, ${ob.lens}`,
    ...ob.next.map((n) => `- ${n}`),
    `- Want it done for you: book a call with GTMagentcy, ${ob.book_call}`,
    "", `_${o.note}_`, "");
  return L.join("\n");
}

main().catch((e) => { console.error(`aai-check failed: ${e.message}`); process.exit(1); });
