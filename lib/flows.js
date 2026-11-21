/**
 * Flows: the job an agent does on a site, drawn as boxes (think Zapier). Each box has
 *   filter      which events count as an agent being in this box
 *   done        which event means the box is done (the owner's definition, as a rule)
 *   definition  the same definition in words
 *   where       the place it happens: a URL, an MCP tool, a form
 * and the collector's events say whether each box is working.
 *
 * A rule: { events?: string[], path?: string, tool?: string, method?: "GET"|"POST"|..., status?: "2xx"|"3xx"|"4xx"|"5xx", kinds?: string[] }
 * path and tool take globs ("/claim*"), several separated by commas, or a /regex/. tool applies to tool
 * calls (and to other events that name a tool, such as a first_value sent with one), path to every
 * other event. method applies to server requests.
 *
 * A flow may set bots: true to count scripts and crawlers; by default they are left out.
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
      { title: "Books the demo", step: "act", where: "MCP tool book_meeting, or a POST to /api/lead", filter: R(["tool_call", "form_submit", "api_call", "request"], { tool: "book_*", path: "/api/lead*, /demo*, /book*" }), done: R(["tool_call", "request"], { tool: "book_*", path: "/api/lead*, /api/book*", method: "POST", status: "2xx" }), definition: "A meeting request went through, from the agent, with the buyer's yes, and the server said yes too." },
      { title: "Confirmed in the chat", step: "first_value", where: "The confirmation, in the chat", filter: R(["first_value", "tool_call"], { tool: "book_*" }), done: R(["first_value"], { tool: "book_*" }), definition: "The buyer saw a slot and a confirmation from the booking tool, without leaving the chat." },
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
const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE"]);
const s = (v, n) => String(v == null ? "" : v).slice(0, n);
const uid = () => "n" + Math.random().toString(36).slice(2, 9);

function cleanRule(r = {}) {
  const out = {};
  const ev = (Array.isArray(r.events) ? r.events : []).filter((e) => EVENTS[e] && e !== "test");
  if (ev.length) out.events = [...new Set(ev)];
  if (r.path) out.path = s(r.path, 300);
  if (r.tool) out.tool = s(r.tool, 120);
  if (METHODS.has(String(r.method || "").toUpperCase())) out.method = String(r.method).toUpperCase();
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
    ...(f.bots === true ? { bots: true } : {}),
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

/**
 * Does an event pass a rule? Events with no status (the action tap reports after the fact) count as
 * 2xx, except a browser form_submit: the browser can't know what the server answered, so it never
 * passes a status rule.
 */
export function matches(rule, e, { ignoreStatus = false } = {}) {
  if (!rule || !e) return false;
  if (rule.events?.length && !rule.events.includes(e.event)) return false;
  // Where it happened: a tool call happens at a tool, everything else at a path. With both set, a box
  // is done by either one ("the book_* tool, or a POST to /api/lead").
  if (e.event === "tool_call" && rule.tool) { if (!test(rule.tool, e.tool)) return false; }
  else if (rule.path && !(rule.tool && e.tool && e.event !== "request")) { if (!test(rule.path, e.path)) return false; }
  else if (rule.tool) { if (!e.tool || !test(rule.tool, e.tool)) return false; }
  if (rule.method && e.event === "request" && String(e.method || "GET").toUpperCase() !== rule.method) return false;
  if (rule.kinds?.length && !rule.kinds.includes(e.kind)) return false;
  if (rule.status && !ignoreStatus) {
    if (e.status == null && e.event === "form_submit") return false;
    const cls = e.status == null ? "2xx" : String(e.status)[0] + "xx";
    if (cls !== rule.status) return false;
  }
  return true;
}

const where = (n) => n.where || n.done.tool || n.done.path || n.filter.path || "";

/** Kinds left out of every count unless the flow sets bots: true. They don't do a job for a person. */
export const BOT_KINDS = ["script", "crawler"];
const RECENT_DAYS = 7;

/** A box is set up once its done rule says what done is: an event, a path or a tool. */
export const isSetUp = (n) => !!(n && n.done && (n.done.events?.length || n.done.path || n.done.tool));

/**
 * The same request reported twice, once by the server tap and once from the hosting logs: keep the
 * server tap's copy (it carries the session the action tap shares) and drop the log's.
 */
export function dedupe(events, windowMs = 5000) {
  const key = (e) => [e.site, e.agent, String(e.method || "GET").toUpperCase(), e.path, e.status].join("|");
  const server = new Map();
  for (const e of events) {
    if (e.event !== "request" || e.source !== "server") continue;
    if (!server.has(key(e))) server.set(key(e), []);
    server.get(key(e)).push(Date.parse(e.ts));
  }
  return events.filter((e) => {
    if (e.event !== "request" || e.source !== "log") return true;
    const t = Date.parse(e.ts);
    return !(server.get(key(e)) || []).some((x) => Math.abs(x - t) <= windowMs);
  });
}

/** One event as evidence: enough to check a number by hand. */
const proof = (e, j) => ({
  ts: e.ts, agent: agentById(e.agent).label, agentId: e.agent, kind: e.kind || null, event: e.event,
  at: e.tool || e.path || e.event,
  ...(e.method ? { method: e.method } : {}), ...(e.status != null ? { status: e.status } : {}), ...(e.source ? { source: e.source } : {}),
  journey: j.key,
});
const newest = (list, n) => list.slice(-n).reverse();
function topAgents(list) {
  const by = {};
  for (const x of list) by[x.agentId] = (by[x.agentId] || 0) + 1;
  return Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id, n]) => ({ id, label: agentById(id).label, n }));
}

/**
 * Each box's state from the events.
 *
 * - In order: a journey enters a box only after it finished the box before it, and finishing a later
 *   box never fills in an earlier one. A journey that did a box without the one before it is counted
 *   apart, as skipped.
 * - Scripts and crawlers are left out unless the flow has bots: true. A request seen by both the server
 *   tap and the hosting logs counts once.
 * - Failing is judged on the last 7 days, at the box's own target (its done rule, whatever the answer).
 * - A box with no done rule is "unset": not counted, and it doesn't block the summary.
 * - Every number comes with the events behind it (evidence, newest first).
 */
export function flowStatus(flow, events, { days = 30, now = Date.now(), evidence = 20 } = {}) {
  const since = new Date(now - days * 86_400_000).toISOString();
  const recent = new Date(now - RECENT_DAYS * 86_400_000).toISOString();
  const inWindow = events.filter((e) => e.ts >= since && e.event !== "test" && (!flow.site || e.site === flow.site));
  const kept = flow.bots ? inWindow : inWindow.filter((e) => !BOT_KINDS.includes(e.kind));
  const evs = dedupe(kept).sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  const js = [...journeys(evs).values()];

  const live = flow.nodes.map(isSetUp);
  const prevLive = flow.nodes.map((_, i) => { for (let k = i - 1; k >= 0; k--) if (live[k]) return k; return -1; });
  const acc = flow.nodes.map(() => ({ entered: [], done: [], skipped: [], errors: [], ok: [], enteredJ: 0, doneJ: 0, skippedJ: 0 }));

  for (const j of js) {
    const finished = flow.nodes.map(() => null); // the event that finished each box for this journey, in order
    const entered = flow.nodes.map(() => false);
    const skips = flow.nodes.map(() => []);
    for (const e of j.events) {
      flow.nodes.forEach((n, k) => {
        if (!live[k]) return;
        const a = acc[k];
        const isDone = matches(n.done, e);
        if (e.status >= 400 && matches(n.done, e, { ignoreStatus: true })) a.errors.push(proof(e, j));
        else if (isDone) a.ok.push(proof(e, j));
        const p = prevLive[k];
        const open = p === -1 || (finished[p] != null && finished[p] !== e && finished[p].ts <= e.ts); // one event finishes one box
        if (!open) { if (isDone) skips[k].push(proof(e, j)); return; }
        if (isDone || matches(n.filter, e, { ignoreStatus: true })) {
          a.entered.push(proof(e, j));
          if (!entered[k]) { entered[k] = true; a.enteredJ++; }
        }
        if (isDone) {
          a.done.push(proof(e, j));
          if (finished[k] == null) { finished[k] = e; a.doneJ++; }
        }
      });
    }
    // Skipped: did the box out of order and never in order.
    flow.nodes.forEach((_, k) => { if (skips[k].length && finished[k] == null) { acc[k].skippedJ++; acc[k].skipped.push(...skips[k]); } });
  }

  const none = { journeys: 0, events: 0 };
  const nodes = flow.nodes.map((n, i) => {
    const base = { id: n.id, where: where(n) };
    if (!live[i]) {
      return { ...base, setUp: false, state: "unset", said: "Not set up: say what done means", entered: none, done: none, skipped: 0,
        failing: 0, journeys: 0, rate: null, last: null, lastError: null, agents: [], evidence: { entered: [], done: [], skipped: [], errors: [] } };
    }
    const a = acc[i];
    a.skipped.sort((x, y) => (x.ts < y.ts ? -1 : 1));
    const recentErrors = a.errors.filter((x) => x.ts >= recent).length;
    const recentOk = a.ok.filter((x) => x.ts >= recent).length;
    const last = a.done.at(-1) || null;
    const lastError = a.errors.at(-1) || null;
    let state, said;
    if (!a.entered.length && !a.skipped.length && !a.errors.length && !a.ok.length) { state = "quiet"; said = "No traffic yet"; }
    else if (recentErrors && recentErrors >= recentOk) { state = "failing"; said = `${recentErrors} answered with an error in the last ${RECENT_DAYS} days`; }
    else if (!a.doneJ) {
      state = "waiting";
      said = a.skippedJ ? `Done only by ${a.skippedJ} journey${a.skippedJ === 1 ? "" : "s"} that skipped the box before` : "Agents arrive, none got it done";
    }
    else if (last.ts < recent) { state = "stale"; said = `Worked, but not in the last ${RECENT_DAYS} days`; }
    else { state = "working"; said = "Working"; }
    return {
      ...base, setUp: true, state, said,
      entered: { journeys: a.enteredJ, events: a.entered.length },
      done: { journeys: a.doneJ, events: a.done.length },
      skipped: a.skippedJ,
      failing: recentErrors,
      journeys: a.doneJ,
      last: last ? { ts: last.ts, agent: last.agent, at: last.at } : null,
      lastError: lastError ? { ts: lastError.ts, agent: lastError.agent, at: lastError.at, status: lastError.status } : null,
      agents: topAgents(a.done),
      evidence: { entered: newest(a.entered, evidence), done: newest(a.done, evidence), skipped: newest(a.skipped, evidence), errors: newest(a.errors, evidence) },
    };
  });
  nodes.forEach((x, i) => {
    if (!x.setUp) return;
    const p = prevLive[i];
    x.rate = p === -1 ? null : nodes[p].journeys ? Math.round((x.journeys / nodes[p].journeys) * 100) : null;
  });
  const set = nodes.filter((x) => x.setUp);
  const firstBroken = nodes.findIndex((x) => x.setUp && x.state !== "working");
  return {
    id: flow.id, name: flow.name, site: flow.site, days, bots: !!flow.bots, nodes,
    summary: {
      working: set.filter((x) => x.state === "working").length, total: set.length, notSetUp: nodes.length - set.length,
      journeys: set[0]?.entered.journeys || 0, completed: set.at(-1)?.done.journeys || 0,
      leftOut: inWindow.length - kept.length,
      stopsAt: firstBroken === -1 ? null : { id: flow.nodes[firstBroken].id, title: flow.nodes[firstBroken].title },
    },
  };
}

export { STEPS, EVENTS, KINDS };
