/**
 * Flows: the job an agent does on a site, drawn as boxes (think Zapier). Each box has
 *   filter      which events count as an agent being in this box
 *   done        which event means the box is done (the owner's definition, as a rule)
 *   definition  the same definition in words
 *   where       the place it happens: a URL, an MCP tool, a form
 * and the collector's events say whether each box is working.
 *
 * A rule: { events?: string[], path?: string, tool?: string, status?: "2xx"|"3xx"|"4xx"|"5xx", kinds?: string[] }
 * path and tool take globs ("/claim*"), several separated by commas, or a /regex/. tool applies to tool
 * calls, path to every other event.
 */
import { EVENTS, STEPS, STEP_IDS, agentById } from "./agents.js";
import { journeys } from "../collector/store.js";

const R = (events, extra = {}) => ({ events, ...extra });

export const TEMPLATES = {
  saas: {
    name: "Self-serve sign-up",
    job: "An agent signs its person up and gets them a first result, account last.",
    nodes: [
      { title: "Finds you", step: "reach", where: "/llms.txt", filter: R(["request", "agent_visit"]), done: R(["request"], { path: "/llms.txt, /llms-full.txt", status: "2xx" }), definition: "The agent fetched llms.txt and got it." },
      { title: "Reads the rules", step: "rules", where: "/agents.md", filter: R(["request"]), done: R(["request"], { path: "/agents.md, /.well-known/agents*", status: "2xx" }), definition: "The agent read what it may do here, before acting." },
      { title: "Connects", step: "act", where: "/mcp", filter: R(["request", "mcp_session"], { path: "/mcp*, /.well-known/mcp*" }), done: R(["mcp_session"]), definition: "An MCP client opened a session." },
      { title: "Does the job", step: "act", where: "MCP tool create_*", filter: R(["tool_call", "api_call", "form_submit"]), done: R(["tool_call"], { tool: "create_*", status: "2xx" }), definition: "A tool call that creates the thing returned without an error." },
      { title: "First value", step: "first_value", where: "The result, in the chat", filter: R(["tool_call", "first_value"]), done: R(["first_value"]), definition: "The person saw a real result, with no account yet." },
      { title: "Claims the account", step: "account", where: "/claim", filter: R(["claim_click", "signup_from_agent"]), done: R(["signup_from_agent"]), definition: "The person signed up from the claim link the agent gave them." },
      { title: "Activated", step: "activated", where: "In the product", filter: R(["signup_from_agent", "activated"]), done: R(["activated"]), definition: "The new account did the thing that counts." },
    ],
  },
  demo: {
    name: "Open question to booked demo",
    job: "A buyer asks their assistant a question; the agent qualifies the fit and books the demo.",
    nodes: [
      { title: "Finds you", step: "reach", where: "/llms.txt", filter: R(["request", "agent_visit"]), done: R(["request"], { path: "/llms.txt", status: "2xx" }), definition: "The agent fetched llms.txt." },
      { title: "Reads pricing and fit", step: "understand", where: "/pricing, /docs", filter: R(["request"]), done: R(["request"], { path: "/pricing*, /docs*, /openapi*", status: "2xx" }), definition: "The agent read pricing or the docs, enough to answer the buyer." },
      { title: "Checks the fit", step: "act", where: "MCP tool check_fit", filter: R(["tool_call", "api_call"]), done: R(["tool_call"], { tool: "check_fit, qualify*", status: "2xx" }), definition: "The agent ran the fit check with the buyer's answers." },
      { title: "Books the demo", step: "act", where: "MCP tool book_meeting, or /api/lead", filter: R(["tool_call", "form_submit", "api_call"]), done: R(["tool_call", "form_submit", "api_call", "request"], { tool: "book_*", path: "/api/lead*, /demo*, /book*", status: "2xx" }), definition: "A meeting request went through, from the agent, with the buyer's yes." },
      { title: "Confirmed in the chat", step: "first_value", where: "The confirmation, in the chat", filter: R(["first_value", "tool_call"]), done: R(["first_value"]), definition: "The buyer saw a slot and a confirmation without leaving the chat." },
    ],
  },
  shop: {
    name: "Search to checkout",
    job: "A shopper asks for a product; the agent compares, builds the cart and hands over checkout.",
    nodes: [
      { title: "Reads the catalogue", step: "understand", where: "/products", filter: R(["request", "agent_visit"]), done: R(["request"], { path: "/products*, /collections*, /llms.txt", status: "2xx" }), definition: "The agent read product pages or the catalogue feed." },
      { title: "Reads the policies", step: "rules", where: "/agents.md, /policies", filter: R(["request"]), done: R(["request"], { path: "/agents.md, /policies*", status: "2xx" }), definition: "The agent read shipping, returns and what it may do." },
      { title: "Builds the cart", step: "act", where: "MCP tool add_to_cart", filter: R(["tool_call", "api_call"]), done: R(["tool_call", "api_call"], { tool: "add_to_cart, cart_*", status: "2xx" }), definition: "The agent put the right items in a cart." },
      { title: "Hands over checkout", step: "account", where: "/checkout", filter: R(["claim_click", "request"], { path: "/checkout*" }), done: R(["claim_click"], { path: "/checkout*" }), definition: "The shopper opened the checkout link the agent made." },
      { title: "Order placed", step: "activated", where: "Order confirmation", filter: R(["claim_click", "activated"]), done: R(["activated"]), definition: "The order was paid." },
    ],
  },
};

const KINDS = ["user", "browser", "coding", "search", "crawler", "script", "referral", "unknown"];
const STATUS = new Set(["2xx", "3xx", "4xx", "5xx"]);
const s = (v, n) => String(v == null ? "" : v).slice(0, n);
const uid = () => "n" + Math.random().toString(36).slice(2, 9);

function cleanRule(r = {}) {
  const out = {};
  const ev = (Array.isArray(r.events) ? r.events : []).filter((e) => EVENTS[e] && e !== "test");
  if (ev.length) out.events = [...new Set(ev)];
  if (r.path) out.path = s(r.path, 300);
  if (r.tool) out.tool = s(r.tool, 120);
  if (STATUS.has(r.status)) out.status = r.status;
  const k = (Array.isArray(r.kinds) ? r.kinds : []).filter((x) => KINDS.includes(x));
  if (k.length) out.kinds = [...new Set(k)];
  return out;
}

/** A flow as the client sent it, made safe to store. */
export function cleanFlow(f = {}) {
  const nodes = (Array.isArray(f.nodes) ? f.nodes : []).slice(0, 24).map((n) => ({
    id: /^n[a-z0-9]{3,12}$/.test(n.id) ? n.id : uid(),
    title: s(n.title, 80) || "A step",
    step: STEP_IDS.includes(n.step) ? n.step : "act",
    where: s(n.where, 160),
    definition: s(n.definition, 400),
    filter: cleanRule(n.filter),
    done: cleanRule(n.done),
  }));
  return {
    id: /^f[a-z0-9]{3,12}$/.test(f.id) ? f.id : "f" + Math.random().toString(36).slice(2, 9),
    name: s(f.name, 80) || "A flow",
    site: s(f.site, 80),
    job: s(f.job, 240),
    nodes,
    updated: new Date().toISOString(),
  };
}

export function fromTemplate(key, site = "") {
  const t = TEMPLATES[key] || TEMPLATES.saas;
  return cleanFlow({ name: t.name, job: t.job, site, nodes: t.nodes.map((n) => ({ ...n, id: uid() })) });
}

function pattern(p) {
  p = String(p).trim();
  if (p.length > 2 && p.startsWith("/") && p.endsWith("/") && !p.includes(",")) {
    try { return [new RegExp(p.slice(1, -1))]; } catch { return [/$^/]; }
  }
  return p.split(",").map((x) => x.trim()).filter(Boolean)
    .map((g) => new RegExp("^" + g.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$"));
}
const test = (p, v) => pattern(p).some((re) => re.test(v || ""));

/** Does an event pass a rule? Events with no status (browser and action taps) count as 2xx. */
export function matches(rule, e, { ignoreStatus = false } = {}) {
  if (!rule || !e) return false;
  if (rule.events?.length && !rule.events.includes(e.event)) return false;
  // Where it happened: a tool call happens at a tool, everything else at a path. With both set, a box
  // is done by either one ("the book_* tool, or a POST to /api/lead").
  if (e.event === "tool_call" && rule.tool) { if (!test(rule.tool, e.tool)) return false; }
  else if (rule.path) { if (!test(rule.path, e.path)) return false; }
  else if (rule.tool) return false;
  if (rule.kinds?.length && !rule.kinds.includes(e.kind)) return false;
  if (rule.status && !ignoreStatus) {
    const cls = e.status == null ? "2xx" : String(e.status)[0] + "xx";
    if (cls !== rule.status) return false;
  }
  return true;
}

const where = (n) => n.where || n.done.tool || n.done.path || n.filter.path || "";

/**
 * Each box's state from the events. A journey counts at a box if it got that box done, or any box
 * after it (the funnel's rule), so the rate between boxes reads like the funnel.
 */
export function flowStatus(flow, events, { days = 30, now = Date.now() } = {}) {
  const since = new Date(now - days * 86_400_000).toISOString();
  const evs = events.filter((e) => e.ts >= since && e.event !== "test" && (!flow.site || e.site === flow.site));
  const js = [...journeys(evs).values()];
  const doneAt = js.map((j) => flow.nodes.map((n) => j.events.some((e) => matches(n.done, e))));
  const week = new Date(now - 7 * 86_400_000).toISOString();

  const nodes = flow.nodes.map((n, i) => {
    const entered = evs.filter((e) => matches(n.filter, e, { ignoreStatus: true }));
    const done = evs.filter((e) => matches(n.done, e));
    // Errors count only at the box's own target: the done rule, whatever the answer was.
    const failing = evs.filter((e) => e.status >= 400 && matches(n.done, e, { ignoreStatus: true })).length;
    const reached = doneAt.filter((d) => d.slice(i).some(Boolean)).length;
    const last = done.at(-1);
    const by = {};
    for (const e of done) by[e.agent] = (by[e.agent] || 0) + 1;
    const agents = Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, c]) => ({ id, label: agentById(id).label, n: c }));
    let state, said;
    if (!entered.length && !done.length) { state = "quiet"; said = "No traffic yet"; }
    else if (failing && failing >= done.length) { state = "failing"; said = `${failing} answered with an error`; }
    else if (!done.length) { state = "waiting"; said = "Agents arrive, none got it done"; }
    else if (last.ts < week) { state = "stale"; said = "Worked, but not in the last 7 days"; }
    else { state = "working"; said = "Working"; }
    return {
      id: n.id, state, said,
      entered: { events: entered.length },
      done: { events: done.length },
      failing, journeys: reached,
      last: last ? { ts: last.ts, agent: agentById(last.agent).label, at: last.tool || last.path || last.event } : null,
      agents, where: where(n),
    };
  });
  nodes.forEach((x, i) => { x.rate = i === 0 ? null : nodes[i - 1].journeys ? Math.round((x.journeys / nodes[i - 1].journeys) * 100) : null; });
  const working = nodes.filter((x) => x.state === "working").length;
  const firstBroken = nodes.findIndex((x) => x.state !== "working");
  return {
    id: flow.id, name: flow.name, site: flow.site, days, nodes,
    summary: { working, total: nodes.length, journeys: nodes[0]?.journeys || 0, completed: nodes.at(-1)?.journeys || 0,
      stopsAt: firstBroken === -1 ? null : { id: flow.nodes[firstBroken].id, title: flow.nodes[firstBroken].title } },
  };
}

export { STEPS, EVENTS, KINDS };
