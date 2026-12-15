/**
 * Unit tests for the Agent run step generator (src/lib/agent-run.js). No network, no Chrome.
 *
 *   node scripts/agent-run.test.mjs
 */
import { estimate } from "../src/lib/aai-lint.js";
import { aaiView, llmsSummary, agentsRules } from "../src/lib/aai.js";
import { agentRun } from "../src/lib/agent-run.js";
import { verdict } from "../src/lib/verdict.js";

let failures = 0;
const ok = (cond, label) => {
  console.log(`  ${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failures++;
};

const CHECKS = [
  ["Discover", "html-content", "4210 characters of text without running JavaScript"],
  ["Discover", "ai-crawlers", "No AI crawler is blocked from /"],
  ["Discover", "llms-txt", "812 bytes at /llms.txt"],
  ["Discover", "structured-data", "JSON-LD on the home page"],
  ["Discover", "sitemap", "/sitemap.xml"],
  ["Act", "agent-form", "POST /api/demo on https://acme.test/demo"],
  ["Act", "booking-url", "https://cal.com/acme/demo"],
  ["Act", "openapi", "Found at /openapi.json"],
  ["Act", "mcp", "Found via /.well-known/mcp.json"],
  ["Boundaries", "agents-md", "Says what is permitted and what is not"],
  ["Boundaries", "human-route", "mailto:hello@acme.test"],
  ["Value before the gate", "first-value-signs", "agents.md or llms.txt describes a no-login path or a claim link"],
  ["Trust", "https", "https:"],
  ["Trust", "page-weight", "42 KB of HTML"],
];
const FAIL_DETAIL = {
  "html-content": "120 characters of text without running JavaScript",
  "ai-crawlers": "robots.txt blocks GPTBot, ClaudeBot",
  "agent-form": "No form with a real action target on 3 page(s) checked",
  "agents-md": "No agents.md at /agents.md",
  "human-route": "No mailto, tel or contact link",
  https: "http:",
};

/** A report shaped like scan.js's, from a set of failing check ids. */
function report({ fail = [], meta = {}, aai = true, url = "https://acme.test/" } = {}) {
  const checks = CHECKS.map(([dim, id, detail]) => {
    const pass = !fail.includes(id);
    return { dim, id, label: id, pass, detail: pass ? detail : FAIL_DETAIL[id] || `no ${id}`, fix: pass ? undefined : "fix it" };
  });
  const lint = {
    url, checks, passed: checks.filter((c) => c.pass).length, total: checks.length, estimate: estimate(checks),
    meta: {
      pagesChecked: [url], openapi: fail.includes("openapi") ? null : "/openapi.json", mcp: fail.includes("mcp") ? null : "/.well-known/mcp.json",
      siteName: "Acme", description: "Acme schedules your team's on-call rotations.", jobGuess: "demo",
      form: fail.includes("agent-form") ? null : { method: "post", action: "/api/demo", page: "https://acme.test/demo" },
      booking: fail.includes("booking-url") ? "" : "https://cal.com/acme/demo",
      llms: "# Acme\n\n> Acme schedules on-call rotations for engineering teams.\n\n## Docs\n- [API](https://acme.test/docs)",
      agents: "# Agents\n\n## Permitted\n- You may request a demo for your person.\n\n## Not permitted\n- Never create an account without the person's OK.",
      ...meta,
    },
  };
  return {
    url, host: new URL(url).host, path: "/",
    aai: aai ? aaiView(lint) : null,
    aaiError: aai ? null : "This URL answers HTTP 404, so there is no page for the AAI lint to score.",
    page: { description: "Page description" },
    seo: { score: 90 },
  };
}
const tools = (run) => run.messages.filter((m) => m.kind === "tool");
const last = (run) => run.messages[run.messages.length - 1];
const lastAi = (run) => run.messages.filter((m) => m.kind === "ai").pop().text;

console.log("\nllms.txt and agents.md excerpts");
ok(llmsSummary("# Acme\n\n> Acme does X for Y.\n") === "Acme does X for Y.", "llms summary takes the > line");
ok(llmsSummary("# Acme\nAcme helps small teams ship faster than ever.\n- [a](b)") === "Acme helps small teams ship faster than ever.", "llms summary falls back to the first prose line");
ok(llmsSummary("") === "", "empty llms.txt gives no summary");
ok(llmsSummary("> " + "x".repeat(400)).length <= 180, "llms summary is clipped");
const r = agentsRules("## Permitted\n- You may read the docs.\n## Not permitted\n- Do not submit payments.");
ok(r.agentsMay === "You may read the docs." && r.agentsMayNot === "Do not submit payments.", "agents.md: one may and one may-not line");
ok(agentsRules("").agentsMay === "" && agentsRules("").agentsMayNot === "", "no agents.md, no rules");

console.log("\nA site that does everything: recommended and set up");
const best = agentRun(report());
ok(best.messages[0].kind === "user" && /Acme/.test(best.prompt) && /book me a demo/.test(best.prompt), "the prompt names the site and the core job (demo)");
ok(best.outcome === "done" && last(best).kind === "result" && last(best).title === "Recommended and set up", "outcome: recommended and set up");
ok(last(best).score.total === 75 && last(best).score.band === "Operable", "the result carries the AAI score and band");
ok(tools(best).every((t) => t.status === "pass"), "every step passes");
ok(best.dims.every((d) => d.status === "pass") && best.dims.length === 5, "all five dimensions lit green");
ok(/MCP server/.test(lastAi(best)) && /without making you an account/.test(lastAi(best)), "the agent goes in through MCP and reaches first value without an account");
ok(tools(best).some((t) => /llms\.txt/.test(t.target) && /on-call rotations/.test(t.found)), "the llms.txt step quotes the site's own summary");
ok(tools(best).some((t) => /agents\.md/.test(t.target) && /May: "You may request a demo/.test(t.found) && /May not: "Never create/.test(t.found)), "the agents.md step quotes a may and a may-not line");
const ids = tools(best).flatMap((t) => t.checks);
ok(["html-content", "ai-crawlers", "llms-txt", "structured-data", "sitemap", "mcp", "openapi", "agent-form", "booking-url", "first-value-signs", "agents-md", "human-route", "https", "page-weight"].every((x) => ids.includes(x)), "every lint check appears in a step");
ok(JSON.stringify(agentRun(report())) === JSON.stringify(best), "deterministic: the same scan gives the same run");

console.log("\nNothing to act on: shortlisted, handed back");
const none = agentRun(report({ fail: ["mcp", "openapi", "agent-form", "booking-url", "agents-md", "first-value-signs"] }));
ok(none.outcome === "handback" && last(none).title === "Shortlisted, handed back to you", "outcome: shortlisted, handed back");
ok(/no MCP server, no API, no form/.test(lastAi(none)), "the agent says why: no MCP, no API, no form");
ok(none.dims.find((d) => d.id === "Act").status === "fail" && none.dims.find((d) => d.id === "Discover").status === "pass", "Act fails, Discover passes");
ok(tools(none).some((t) => /Sign-up wall/.test(t.found) && t.status === "fail"), "hits the sign-up gate");

console.log("\nA form but no rules: stops before acting");
const norules = agentRun(report({ fail: ["mcp", "openapi", "agents-md"] }));
ok(norules.outcome === "handback" && /a form I can submit/.test(lastAi(norules)) && /stopped before acting/.test(lastAi(norules)), "finds the form, stops for lack of agents.md");
ok(norules.dims.find((d) => d.id === "Boundaries").status === "mixed", "Boundaries is mixed (no agents.md, has a contact route)");

console.log("\nA form and rules, no first value: set up, sign-up left to the person");
const form = agentRun(report({ fail: ["mcp", "openapi", "first-value-signs"] }));
ok(form.outcome === "done" && /a form I can submit/.test(lastAi(form)) && /finish the sign-up yourself/.test(lastAi(form)), "acts through the form; the person finishes sign-up");
ok(tools(form).some((t) => t.status === "pass" && /POST acme\.test\/api\/demo/.test(t.found)), "names the form it would submit");
ok(tools(best).find((t) => t.checks.includes("first-value-signs")).word === "Reached" && tools(none).find((t) => t.checks.includes("first-value-signs")).word === "Gated", "status words fit the step (Reached / Gated)");
ok(tools(best).find((t) => /llms\.txt$/.test(t.target)).code === true && tools(best).find((t) => t.checks.includes("first-value-signs")).code === false, "paths are code, descriptions are not");

const shop = agentRun(report({ fail: ["mcp", "openapi"], meta: { jobGuess: "buy" } }));
ok(shop.outcome === "done" && /order it for me/.test(shop.prompt) && !/placed the order/.test(lastAi(shop)) && /sent them your request/.test(lastAi(shop)), "a shop with only a contact form: the agent sends a request, it doesn't claim an order");

console.log("\nrobots.txt blocks agents: stops early");
const blocked = agentRun(report({ fail: ["ai-crawlers"] }));
ok(blocked.outcome === "blocked" && /Blocked/.test(last(blocked).title), "outcome: blocked");
ok(tools(blocked).length === 2 && /won't work around it/.test(lastAi(blocked)), "stops after robots.txt and says it won't work around it");
ok(last(blocked).score.capped === true, "the result shows the capped score");

console.log("\nNo HTTPS: won't send details");
const http = agentRun(report({ fail: ["https"], url: "http://acme.test/" }));
ok(http.outcome === "handback" && /HTTPS/.test(lastAi(http)), "found a way in but won't send details over HTTP");

console.log("\nThe lint couldn't load the page");
const down = agentRun(report({ aai: false }));
ok(down.outcome === "blocked" && last(down).score === null && /HTTP 404/.test(tools(down)[0].found), "404: one failed read, handed back, no score");

console.log("\nWording");
const long = agentRun(report({ meta: { siteName: "Acme | The on-call scheduling platform for modern engineering teams" } }));
ok(/acme\.test/.test(long.prompt), "a long site name (a whole <title>) falls back to the host");
const quote = agentRun(report({ meta: { jobGuess: "quote" } }));
ok(/get me a quote/.test(quote.prompt), "a quote site gets a quote prompt");
ok(!tools(quote).some((t) => t.checks.includes("booking-url")) || tools(quote).find((t) => t.checks.includes("booking-url")).status === "pass", "the booking step only shows when it is relevant");

console.log("\nSelf-serve: a sign-up link instead of a booking link");
const selfServe = report({ meta: { jobGuess: "signup", booking: "" } });
selfServe.aai.dims.flatMap((d) => d.checks).find((x) => x.id === "booking-url").detail = "Self-serve: https://acme.test/signup (no booking needed)";
const ss = agentRun(selfServe);
const ssStep = tools(ss).find((t) => t.checks.includes("booking-url"));
ok(ssStep && ssStep.target === "a sign-up link" && /acme\.test\/signup/.test(ssStep.found), "the step says sign-up link, with the URL");

console.log("\nValue before the gate is never shown as a failure");
ok(none.dims.find((d) => d.id === "Value before the gate").status === "idle", "no no-login signs: the Value pill stays neutral");
ok(best.dims.find((d) => d.id === "Value before the gate").status === "pass", "signs of a no-login path: the Value pill lights up");
ok(none.dims.find((d) => d.id === "Boundaries").short === "Boundaries", "the pill says Boundaries, as the spec and the AAI tab do");

const partial = report({ fail: ["agents-md"] });
partial.aai.dims.flatMap((d) => d.checks).find((x) => x.id === "agents-md").detail = "agents.md found, but it doesn't list both permitted and not-permitted actions";
ok(tools(agentRun(partial)).find((t) => t.checks.includes("agents-md")).word === "Incomplete", "an agents.md without both lists reads Incomplete, not Missing");

console.log("\nVerdict names the biggest win");
const v = verdict(report({ fail: ["agents-md", "openapi", "sitemap"] }));
ok(/Biggest win: an agents\.md with the rules \(\+9 AAI\)\./.test(v), `the 9-point fix is named: "${v}"`);
ok(!/Biggest win/.test(verdict(report())), "nothing to fix, no biggest win");

console.log("\nAgent run: what the agent gets before an account, and the start command (0.4.4)");
const fvMeta = {
  firstValue: {
    creates: [{ phrase: "keyless temporary agent", quote: "keyless — temporary agent", where: "agents.md" }],
    limits: [{ phrase: "~5 free replies", quote: "limited to ~5 free replies", where: "agents.md" }],
    handover: [{ how: "opens the in-channel claim link", quote: "print an in-channel claim link", where: "agents.md" }],
    tools: null, sources: ["agents.md"],
  },
};
const fvRun = agentRun(report({ meta: fvMeta }));
const fvStep = tools(fvRun).find((t) => t.checks.includes("first-value-signs"));
ok(fvStep.found === "Before any account I can set up a keyless temporary agent (~5 free replies); you open the in-channel claim link to keep it.", `value step says what it gets: "${fvStep.found}"`);
ok(/no-login path/.test(tools(agentRun(report({ meta: { firstValue: { creates: [], limits: [], handover: [], tools: null } } }))).find((t) => t.checks.includes("first-value-signs")).found), "nothing extractable: the plain sign line");
const cmdRun = agentRun(report({ fail: ["mcp", "openapi"], meta: { form: null, start: { command: "npx @acme/cli setup", where: "agents.md", kind: "cli", human: ["confirms by email"] } } }));
const startStep = tools(cmdRun).find((t) => t.checks.includes("agent-form"));
ok(startStep.found === "I can start it myself: `npx @acme/cli setup`, and you confirm by email.", `the start command and the person's step: "${startStep.found}"`);
ok(/the command they document for agents/.test(lastAi(cmdRun)), "the answer names the command path");

const all = [best, none, norules, form, blocked, http, down, long, quote, ss, fvRun, cmdRun].flatMap((x) => x.messages);
ok(all.every((m) => !/undefined|null|NaN|\[object/.test(JSON.stringify(m.text ?? "") + (m.found ?? "") + (m.target ?? ""))), "no undefined/null/NaN in any message");

console.log(failures ? `\n${failures} failing` : "\nAgent run: all pass");
process.exit(failures ? 1 : 0);
