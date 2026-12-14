/**
 * The dashboard as an MCP server (Streamable HTTP, stateless, read-only), so the owner's own
 * agent can ask about the agent funnel and fetch the fix. POST /mcp on the local app.
 *
 * Tools: lint_site, list_sites, get_funnel, get_drop_offs, get_journey, get_fix_prompt, get_install_snippet,
 *        list_flows, get_flow_status
 */
import { FIXES } from "../lib/fixes.js";
import { STEP_IDS } from "../lib/agents.js";
import { snippets } from "./snippets.js";
import { createRequire } from "node:module";
const VERSION = createRequire(import.meta.url)("../package.json").version;

const TOOLS = [
  { name: "lint_site", description: "Check a site against the AAI spec, the same lint as `npx @gtmagentcy/aai <site>`: llms.txt, agents.md, OpenAPI, the MCP card, robots rules, forms an agent can use. Returns each check (passed or not, with the fix) and the 75-point estimate. Fetches the site's public pages; writes nothing.", inputSchema: { type: "object", properties: { url: { type: "string", description: "The site, e.g. https://example.com" } }, required: ["url"] } },
  { name: "list_sites", description: "Sites that have sent agent events to this collector, with event counts.", inputSchema: { type: "object", properties: {} } },
  { name: "get_funnel", description: "The agent funnel for a site: journeys per step (reach, understand, rules, act, first_value, account, activated), conversion between steps, per-agent breakdown and key metrics.", inputSchema: { type: "object", properties: { site: { type: "string" }, days: { type: "number", default: 30 } } } },
  { name: "get_drop_offs", description: "Where agent journeys stop, biggest loss first, with the agents that stopped there and the fix for each.", inputSchema: { type: "object", properties: { site: { type: "string" }, days: { type: "number", default: 30 } } } },
  { name: "get_journey", description: "One agent journey, event by event (from get_funnel's recent list).", inputSchema: { type: "object", properties: { key: { type: "string" } }, required: ["key"] } },
  { name: "get_fix_prompt", description: "A prompt for a coding agent that fixes the drop-off at a step.", inputSchema: { type: "object", properties: { step: { type: "string", enum: STEP_IDS } }, required: ["step"] } },
  { name: "list_flows", description: "The flows the owner drew in the dashboard: each box's filter, definition of done and where it happens.", inputSchema: { type: "object", properties: {} } },
  { name: "get_flow_status", description: "Whether each box of a flow is working. Journeys count at a box only in order (after finishing the box before); journeys that skipped ahead are counted apart. Scripts and crawlers are left out unless the flow includes them. Per box: journeys and events that entered it and got it done, errors in the last 7 days, the last success and the last error, and the newest events behind each number (evidence). Plus the first box that isn't working.", inputSchema: { type: "object", properties: { flow: { type: "string", description: "The flow's id or name" }, days: { type: "number", default: 30 }, evidence: { type: "number", default: 5, description: "How many events to list behind each number" } }, required: ["flow"] } },
  { name: "get_install_snippet", description: "The code to install the AAI taps for a stack.", inputSchema: { type: "object", properties: { stack: { type: "string", enum: ["html", "express", "nextjs", "cloudflare", "vercel", "firebase", "mcp", "logs"] }, site: { type: "string" }, collector: { type: "string" } }, required: ["stack"] } },
];

/** The fix for a step; when the lint shows the step's checks passing, the "it exists, agents don't reach it" version. */
export function fixFor(step, report) {
  const fx = FIXES[step];
  if (!fx) return null;
  const ok = (id) => report?.checks?.find((c) => c.id === id)?.pass;
  if (report && fx.checks && fx.present && fx.checks.every(ok)) return { title: fx.title, fix: fx.present, prompt: fx.presentPrompt, foundByLint: true };
  return { title: fx.title, fix: fx.fix, prompt: fx.prompt };
}

/** What an agent needs from a lint run: the checks and the score, without the page dumps. */
export function lintSummary(r) {
  return { url: r.url, checked: r.checked, passed: r.passed, total: r.total, estimate: r.estimate,
    checks: r.checks.map((c) => ({ dim: c.dim, id: c.id, label: c.label, pass: c.pass, detail: c.detail, ...(c.fix ? { fix: c.fix } : {}) })) };
}

export function mcpHandler({ store, flows = null, origin, report = () => null, lint = null }) {
  const call = async (name, a = {}) => {
    switch (name) {
      case "lint_site": {
        if (!lint) return { error: "Lint isn't available here." };
        if (!/^https?:\/\/[^\s/]+/i.test(String(a.url || "")) && !/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(String(a.url || ""))) return { error: "Give a site, e.g. https://example.com" };
        return lintSummary(await lint(String(a.url)));
      }
      case "list_sites": return store.sites();
      case "get_funnel": { const f = store.funnel({ site: a.site, days: a.days || 30 }); delete f.daily; return f; }
      case "get_drop_offs": return store.funnel({ site: a.site, days: a.days || 30 }).dropOffs.map((d) => ({ ...d, fix: fixFor(d.to, report()) }));
      case "get_journey": { const j = store.journey(a.key); return j ? { ...j, steps: [...j.steps] } : { error: "No journey with that key." }; }
      case "get_fix_prompt": return fixFor(a.step, report()) || { error: "Unknown step." };
      case "list_flows": return flows ? flows.list() : [];
      case "get_flow_status": return (flows && flows.status(a.flow, store.events(), a.days || 30, Math.max(0, Math.min(50, a.evidence ?? 5)))) || { error: "No flow with that id or name. Try list_flows." };
      case "get_install_snippet": { const s = snippets({ site: a.site || "yoursite", collector: a.collector || origin })[a.stack]; return s || { error: "Unknown stack." }; }
      default: throw Object.assign(new Error("Unknown tool"), { code: -32602 });
    }
  };
  return async function handle(msg) {
    const { id, method, params } = msg || {};
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    if (method === "initialize") return ok({ protocolVersion: params?.protocolVersion || "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "aai-local", version: VERSION } });
    if (method === "notifications/initialized" || id === undefined) return null;
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS });
    if (method === "tools/call") {
      try { return ok({ content: [{ type: "text", text: JSON.stringify(await call(params?.name, params?.arguments), null, 2) }] }); }
      catch (e) { return { jsonrpc: "2.0", id, error: { code: e.code || -32603, message: e.message } }; }
    }
    return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
  };
}
