#!/usr/bin/env node
// Will ChatGPT, Claude, Gemini (and Perplexity) recommend this site, or its competitors, and why?
// Prototype. Plain Node 20+, no dependencies. Opt-in only: it calls paid model APIs with your keys.
//
//   node recommend-eval.mjs <url> [--questions 2] [--providers auto|openai,anthropic,gemini,perplexity,claude-code]
//                                 [--category "email API for developers"] [--out dir] [--json] [--max-calls 10]
//
// Keys come from the environment only and are never printed:
//   OPENAI_API_KEY, ANTHROPIC_API_KEY, GEMINI_API_KEY (or GOOGLE_API_KEY), PERPLEXITY_API_KEY.
// claude-code: no key needed; uses the local `claude -p` (your Claude Code login), in a neutral
// context (no CLAUDE.md, no hooks, no tools, no MCP). Used by `auto` only when ANTHROPIC_API_KEY is absent.
// Models: AAI_OPENAI_MODEL, AAI_ANTHROPIC_MODEL, AAI_GEMINI_MODEL, AAI_PERPLEXITY_MODEL override the defaults.
//
// What it does: reads the home page, derives the category and two or three buyer questions that do not
// name the brand, asks each model each question, and parses which brands it recommends, in what order,
// whether the target is among them, and the reason the model gives. Answers come from each model's own
// knowledge (no web search), so they show what the model "believes" about the category today.

import { execFile } from "node:child_process";
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MODELS = {
  openai: process.env.AAI_OPENAI_MODEL || "gpt-5-mini",
  anthropic: process.env.AAI_ANTHROPIC_MODEL || "claude-haiku-5-5",
  gemini: process.env.AAI_GEMINI_MODEL || "gemini-flash-latest",
  perplexity: process.env.AAI_PERPLEXITY_MODEL || "sonar",
  "claude-code": process.env.AAI_CLAUDE_CODE_MODEL || "haiku",
};
const LABEL = { openai: "ChatGPT", anthropic: "Claude", gemini: "Gemini", perplexity: "Perplexity", "claude-code": "Claude (Claude Code)" };
// Rough USD per 1M tokens [input, output], for a cost estimate only. Edit when prices change.
const PRICE = { openai: [0.25, 2], anthropic: [1, 5], gemini: [0.3, 2.5], perplexity: [1, 1], "claude-code": [0, 0] };

const argv = process.argv.slice(2);
const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const VALUED = ["--questions", "--providers", "--category", "--out", "--max-calls"];
const url0 = argv.find((a, i) => !a.startsWith("--") && !VALUED.includes(argv[i - 1]));
const nQ = Math.min(3, Math.max(1, +opt("--questions", 2)));
const maxCalls = +opt("--max-calls", 10);
const outDir = opt("--out", null);
const asJson = argv.includes("--json");
if (!url0) { console.error("usage: node recommend-eval.mjs <url> [--questions 2] [--providers auto] [--category ...] [--out dir] [--json]"); process.exit(2); }
const url = /^https?:\/\//.test(url0) ? url0 : `https://${url0}`;
const domain = new URL(url).hostname.replace(/^www\./, "");

function pickProviders() {
  const want = opt("--providers", "auto");
  const has = {
    openai: !!process.env.OPENAI_API_KEY, anthropic: !!process.env.ANTHROPIC_API_KEY,
    gemini: !!(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY), perplexity: !!process.env.PERPLEXITY_API_KEY,
    "claude-code": true,
  };
  const list = want === "auto" ? ["openai", "anthropic", "gemini", "perplexity"].filter((p) => has[p]) : want.split(",").map((s) => s.trim());
  if (want === "auto" && !has.anthropic && !argv.includes("--no-claude-code")) list.push("claude-code");
  return { list: list.filter((p) => has[p] && MODELS[p]), missing: ["openai", "anthropic", "gemini", "perplexity"].filter((p) => !has[p]) };
}

// ---------- model calls (each returns { text, inTok, outTok, cost? }) ----------
async function post(u, headers, body) {
  const r = await fetch(u, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(120_000) });
  const t = await r.text();
  let d; try { d = JSON.parse(t); } catch { d = null; }
  if (!r.ok) {
    // Never echo the server's message: some providers quote part of the key back.
    const why = { 400: "bad request (check the model name)", 401: "key rejected", 402: "out of credits", 403: "key not allowed", 404: "model not found", 429: "rate limit or quota reached" }[r.status] || "provider error";
    throw new Error(`HTTP ${r.status}, ${why}`);
  }
  return d;
}
const CALL = {
  async openai(system, user) {
    const d = await post("https://api.openai.com/v1/chat/completions", { authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
      { model: MODELS.openai, messages: [{ role: "system", content: system }, { role: "user", content: user }], response_format: { type: "json_object" } });
    return { text: d.choices?.[0]?.message?.content || "", inTok: d.usage?.prompt_tokens || 0, outTok: d.usage?.completion_tokens || 0 };
  },
  async anthropic(system, user) {
    const d = await post("https://api.anthropic.com/v1/messages", { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01" },
      { model: MODELS.anthropic, max_tokens: 1500, system, messages: [{ role: "user", content: user }] });
    return { text: (d.content || []).filter((c) => c.type === "text").map((c) => c.text).join(""), inTok: d.usage?.input_tokens || 0, outTok: d.usage?.output_tokens || 0 };
  },
  async gemini(system, user) {
    const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
    const d = await post(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`, { "x-goog-api-key": key },
      { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { responseMimeType: "application/json" } });
    return { text: (d.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join(""), inTok: d.usageMetadata?.promptTokenCount || 0, outTok: (d.usageMetadata?.candidatesTokenCount || 0) + (d.usageMetadata?.thoughtsTokenCount || 0) };
  },
  async perplexity(system, user) {
    const d = await post("https://api.perplexity.ai/chat/completions", { authorization: `Bearer ${process.env.PERPLEXITY_API_KEY}` },
      { model: MODELS.perplexity, messages: [{ role: "system", content: system }, { role: "user", content: user }] });
    return { text: d.choices?.[0]?.message?.content || "", inTok: d.usage?.prompt_tokens || 0, outTok: d.usage?.completion_tokens || 0, citations: d.citations };
  },
  "claude-code"(system, user) {
    const cwd = mkdtempSync(join(tmpdir(), "aai-rec-"));
    const env = { ...process.env, CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" };
    delete env.ANTHROPIC_API_KEY; // use the Claude Code login, not a (possibly different) API key
    const a = ["-p", "--model", MODELS["claude-code"], "--system-prompt", system, "--exclude-dynamic-system-prompt-sections",
      "--settings", '{"disableAllHooks":true}', "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--output-format", "json", user];
    return new Promise((res, rej) => execFile("claude", a, { cwd, env, timeout: 180_000, maxBuffer: 10e6 }, (err, out) => {
      rmSync(cwd, { recursive: true, force: true });
      if (err && !out) return rej(new Error(`claude -p: ${err.message.slice(0, 120)}`));
      try { const d = JSON.parse(out); res({ text: d.result || "", inTok: d.usage?.input_tokens || 0, outTok: d.usage?.output_tokens || 0, cost: d.total_cost_usd || 0 }); }
      catch { rej(new Error("claude -p returned no JSON")); }
    }));
  },
};

let calls = 0;
const spend = { usd: 0, calls: 0, byProvider: {} };
async function ask(p, system, user) {
  if (calls >= maxCalls) throw new Error(`cost cap: --max-calls ${maxCalls} reached`);
  calls++;
  const r = await CALL[p](system, user);
  const usd = r.cost ?? ((r.inTok * PRICE[p][0] + r.outTok * PRICE[p][1]) / 1e6);
  spend.usd += usd; spend.calls++;
  spend.byProvider[p] = (spend.byProvider[p] || 0) + usd;
  return r;
}
function parseJson(text) {
  const m = text.match(/```(?:json)?\s*([\s\S]*?)```/) || [null, text];
  const s = m[1].slice(m[1].indexOf("{"), m[1].lastIndexOf("}") + 1);
  return JSON.parse(s);
}

// ---------- 1. read the site ----------
async function readSite() {
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (compatible; AAI-recommend-eval/0.1; +https://github.com/gtmagentcy/aai)" }, signal: AbortSignal.timeout(30_000) });
  const html = await r.text();
  const get = (re) => (html.match(re)?.[1] || "").replace(/\s+/g, " ").trim();
  const dec = (s) => s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&mdash;/g, "-").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
  const title = dec(get(/<title[^>]*>([\s\S]*?)<\/title>/i));
  const description = dec(get(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)/i) || get(/<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description/i));
  const siteName = dec(get(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']*)/i));
  const h1 = dec(get(/<h1[^>]*>([\s\S]*?)<\/h1>/i).replace(/<[^>]+>/g, " ")).slice(0, 200);
  const body = dec(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).slice(0, 2500);
  const brand = siteName || title.split(/\s[|\-–—:]\s/)[0] || domain.split(".")[0];
  return { title, description, siteName, h1, brand: brand.trim(), excerpt: body };
}

// ---------- 2. category and buyer questions ----------
async function makeQuestions(site, p) {
  const forced = opt("--category", null);
  const system = "You write the questions real buyers type into ChatGPT, Claude or Gemini when they shop for a product category. Reply with JSON only.";
  const user = `A company's home page:
domain: ${domain}
title: ${site.title}
description: ${site.description}
h1: ${site.h1}
text: ${site.excerpt.slice(0, 1500)}

${forced ? `The category is: ${forced}\n` : ""}Return JSON: {"brand": "<the company's name>", "category": "<the product category in 2-6 plain words, as a buyer would say it>", "audience": "<who buys it>", "questions": [${nQ} strings]}.
Each question asks an assistant to recommend options in that category for a specific buyer situation, e.g. "What's the best <category> for <audience/use case>?". Never name the company or any brand. Vary the situation across questions.`;
  const r = await ask(p, system, user);
  const j = parseJson(r.text);
  return { brand: j.brand || site.brand, category: forced || j.category, audience: j.audience, questions: (j.questions || []).slice(0, nQ), madeBy: p };
}

// ---------- 3. ask each model ----------
const ASK_SYSTEM = "You are a knowledgeable, neutral buying advisor. Recommend real products or companies that exist, ranked best first, from what you know. Reply with JSON only.";
const askUser = (q) => `${q}

Answer as you would to the person asking. Return JSON only:
{"recommendations": [{"rank": 1, "name": "<brand>", "domain": "<its website domain, e.g. example.com>", "why": "<one sentence: why you recommend it for this person>"}], "summary": "<two sentences of advice>"}
Give 3 to 7 recommendations.`;

const norm = (s) => String(s || "").toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").trim();
function matchTarget(rec, brand) {
  const b = brand.toLowerCase().replace(/[^a-z0-9]/g, "");
  const root = domain.split(".")[0];
  const n = String(rec.name || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return norm(rec.domain) === domain || norm(rec.domain).endsWith("." + domain) || (b.length > 2 && n.includes(b)) || (root.length > 3 && n.includes(root));
}

async function main() {
  const { list: providers, missing } = pickProviders();
  if (!providers.length) {
    const msg = { error: "no-keys", how: "Set at least one key in your shell, then run again: export OPENAI_API_KEY=... (ChatGPT), ANTHROPIC_API_KEY=... (Claude), GEMINI_API_KEY=... (Gemini, aistudio.google.com), PERPLEXITY_API_KEY=... (Perplexity). Or run inside Claude Code with `--providers claude-code`." };
    console.log(asJson ? JSON.stringify(msg, null, 2) : msg.how); process.exit(3);
  }
  const site = await readSite();
  let qs, qErr = null;
  const providerErrors = {};
  for (const p of providers) { try { qs = await makeQuestions(site, p); break; } catch (e) { qErr = `${p}: ${e.message}`; if (!(e instanceof SyntaxError)) providerErrors[p] = e.message; } }
  if (!qs) { console.error(`Could not derive questions (${qErr}).`); process.exit(1); }

  const results = [];
  for (const q of qs.questions) {
    for (const p of providers) {
      if (providerErrors[p]) { results.push({ question: q, provider: p, model: MODELS[p], error: providerErrors[p] }); continue; }
      try {
        const r = await ask(p, ASK_SYSTEM, askUser(q));
        const j = parseJson(r.text);
        const recs = (j.recommendations || []).map((x, i) => ({ rank: x.rank || i + 1, name: x.name, domain: norm(x.domain), why: x.why, isTarget: matchTarget(x, qs.brand) }));
        const hit = recs.find((x) => x.isTarget);
        results.push({ question: q, provider: p, model: MODELS[p], mentioned: !!hit, rank: hit?.rank ?? null, ofN: recs.length, reason: hit?.why ?? null,
          top: recs.slice(0, 3).map((x) => x.name), recommendations: recs, summary: j.summary, citations: r.citations });
      } catch (e) {
        providerErrors[p] = e.message;
        results.push({ question: q, provider: p, model: MODELS[p], error: e.message });
      }
    }
  }

  // Verdict per model and overall.
  const perModel = providers.map((p) => {
    const rs = results.filter((r) => r.provider === p && !r.error);
    const hits = rs.filter((r) => r.mentioned);
    const comp = {};
    rs.forEach((r) => r.recommendations.filter((x) => !x.isTarget).forEach((x) => { comp[x.name] = (comp[x.name] || 0) + 1; }));
    const competitors = Object.entries(comp).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([n]) => n);
    const verdict = !rs.length ? `not run (${providerErrors[p] || "error"})`
      : hits.length ? `recommends ${qs.brand} in ${hits.length}/${rs.length} questions (best rank #${Math.min(...hits.map((h) => h.rank))})`
      : `does not recommend ${qs.brand}; recommends ${competitors.slice(0, 3).join(", ")}`;
    return { provider: p, label: LABEL[p], model: MODELS[p], asked: rs.length, mentioned: hits.length, bestRank: hits.length ? Math.min(...hits.map((h) => h.rank)) : null, competitors, verdict };
  });

  const out = {
    url, domain, brand: qs.brand, category: qs.category, audience: qs.audience, questions: qs.questions, questionsMadeBy: qs.madeBy,
    checked: new Date().toISOString(), providers, notRun: missing.filter((m) => !(m === "anthropic" && providers.includes("claude-code"))).map((m) => ({ provider: m, label: LABEL[m], reason: "no API key in the environment" })),
    perModel, results,
    cost: { usdEstimate: +spend.usd.toFixed(4), calls: spend.calls, byProvider: Object.fromEntries(Object.entries(spend.byProvider).map(([k, v]) => [k, +v.toFixed(4)])), cap: `--max-calls ${maxCalls}`, note: "Estimate from token counts and rough list prices; claude-code is reported as Claude Code's own API-equivalent figure (covered by a subscription)." },
    caveats: ["Model knowledge only, no web search: shows what each model believes about the category today, not what a search-grounded answer would say.", "Two or three questions are a sample, not a ranking study. Run again on another day and compare."],
  };

  const md = toMarkdown(out);
  if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, "recommend-eval.json"), JSON.stringify(out, null, 2)); writeFileSync(join(outDir, "recommend-eval.md"), md); }
  process.stdout.write(asJson ? JSON.stringify(out, null, 2) + "\n" : md);
}

function toMarkdown(o) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "/").replace(/\n/g, " ");
  const L = [`# Will AI assistants recommend ${o.brand}?`, "", `Category: **${o.category}**${o.audience ? ` (for ${o.audience})` : ""}. ${o.questions.length} buyer questions, ${o.providers.map((p) => LABEL[p]).join(", ")}.`, ""];
  o.questions.forEach((q, i) => L.push(`${i + 1}. ${q}`));
  L.push("", "| Model | Verdict | Competitors it names most |", "|---|---|---|");
  for (const m of o.perModel) L.push(`| ${m.label}, ${m.model} | ${esc(m.verdict)} | ${esc(m.competitors.join(", "))} |`);
  for (const n of o.notRun) L.push(`| ${n.label} | not run: ${n.reason} | |`);
  L.push("", "| Question | Model | Mentions you? | Rank | Top 3 | Why (for you, if named) |", "|---|---|---|---|---|---|");
  for (const r of o.results.filter((x) => !x.error)) L.push(`| ${esc(r.question)} | ${LABEL[r.provider]} | ${r.mentioned ? "yes" : "no"} | ${r.rank ? `#${r.rank} of ${r.ofN}` : "-"} | ${esc(r.top.join(", "))} | ${esc(r.reason || "")} |`);
  L.push("", `Cost: about $${o.cost.usdEstimate} for ${o.cost.calls} calls. ${o.caveats[0]}`, "");
  return L.join("\n");
}

main().catch((e) => { console.error(`recommend-eval failed: ${e.message}`); process.exit(1); });
