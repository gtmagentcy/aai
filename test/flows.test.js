import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, flowStatus, fromTemplate, cleanFlow, dedupe } from "../lib/flows.js";

const now = Date.parse("2026-11-10T12:00:00Z");
let n = 0;
const at = (min) => new Date(Date.parse("2026-11-10T11:00:00Z") + min * 60_000).toISOString();
const ev = (o) => ({ id: "e" + n++, ts: at(0), site: "x.com", agent: "claude-user", kind: "user", status: null, ...o });
const box = (s, f, title) => s.nodes[f.nodes.findIndex((x) => x.title === title)];

test("rules: events, globs, regex, status and kinds", () => {
  assert.ok(matches({ events: ["request"], path: "/llms.txt, /llms-full.txt" }, ev({ event: "request", path: "/llms-full.txt" })));
  assert.ok(!matches({ path: "/claim*" }, ev({ event: "request", path: "/pricing" })));
  assert.ok(matches({ path: "/^\\/docs\\//" }, ev({ event: "request", path: "/docs/api" })));
  assert.ok(matches({ tool: "create_*", status: "2xx" }, ev({ event: "tool_call", tool: "create_project" })), "no status counts as 2xx");
  assert.ok(!matches({ status: "2xx" }, ev({ event: "request", status: 404 })));
  assert.ok(matches({ status: "2xx" }, ev({ event: "request", status: 404 }), { ignoreStatus: true }));
  assert.ok(!matches({ kinds: ["coding"] }, ev({ event: "request" })));
  assert.ok(matches({}, ev({ event: "activated" })), "an empty rule matches anything");
  const book = { events: ["tool_call", "request"], tool: "book_*", path: "/api/lead" };
  assert.ok(matches(book, ev({ event: "tool_call", tool: "book_meeting", path: "/mcp" })), "tool calls are matched by tool");
  assert.ok(matches(book, ev({ event: "request", path: "/api/lead", method: "POST" })), "other events by path");
  assert.ok(!matches(book, ev({ event: "tool_call", tool: "search", path: "/api/lead" })));
  assert.ok(!matches({ tool: "create_*" }, ev({ event: "request", path: "/x" })), "a tool-only rule needs a tool");
});

test("rules: a first_value names its tool, method applies to requests, a browser form never proves a 2xx", () => {
  assert.ok(matches({ events: ["first_value"], tool: "book_*" }, ev({ event: "first_value", tool: "book_meeting" })));
  assert.ok(!matches({ events: ["first_value"], tool: "book_*" }, ev({ event: "first_value", tool: "choose_model" })), "any first_value is not a booking");
  assert.ok(!matches({ events: ["first_value"], tool: "book_*" }, ev({ event: "first_value" })));
  assert.ok(!matches({ path: "/demo*", method: "POST" }, ev({ event: "request", path: "/demo", method: "GET", status: 200 })), "reading /demo is not booking one");
  assert.ok(matches({ path: "/api/lead", method: "POST" }, ev({ event: "request", path: "/api/lead", method: "POST", status: 200 })));
  assert.ok(!matches({ events: ["form_submit"], status: "2xx" }, ev({ event: "form_submit", path: "/contact" })), "the browser can't know the answer");
  assert.ok(matches({ events: ["form_submit"] }, ev({ event: "form_submit", path: "/contact" })), "without a status rule it still counts");
});

test("cleanFlow drops unknown events, bad ids and long strings, and keeps bots and method", () => {
  const f = cleanFlow({ id: "bad id", name: "x".repeat(200), bots: "yes", nodes: [{ id: "n<script>", step: "nope", filter: { events: ["request", "evil"], status: "999" }, done: { method: "post", path: "/x" } }] });
  assert.match(f.id, /^f[a-z0-9]+$/);
  assert.equal(f.name.length, 80);
  assert.equal(f.bots, undefined, "only true turns bots on");
  assert.deepEqual(f.nodes[0].filter, { events: ["request"] });
  assert.deepEqual(f.nodes[0].done, { path: "/x", method: "POST" });
  assert.equal(f.nodes[0].step, "act");
  assert.match(f.nodes[0].id, /^n[a-z0-9]+$/);
  assert.equal(cleanFlow({ bots: true }).bots, true);
});

test("status: working, waiting, failing, quiet, and where the flow stops", () => {
  const f = fromTemplate("saas", "x.com");
  const events = [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "a" }),
    ev({ event: "request", path: "/agents.md", status: 404, session: "b" }),
    ev({ event: "request", path: "/llms.txt", status: 200, session: "c", ts: at(1) }),
    ev({ event: "request", path: "/agents.md", status: 200, session: "c", ts: at(2) }),
    ev({ event: "mcp_session", path: "/mcp", session: "c", ts: at(3) }),
    ev({ event: "tool_call", tool: "search", session: "c", ts: at(4) }),
    ev({ event: "request", path: "/llms.txt", status: 200, site: "other.com" }),
  ];
  const s = flowStatus(f, events, { now });
  const b = (t) => box(s, f, t);
  assert.equal(b("Finds you").state, "working");
  assert.equal(b("Finds you").done.journeys, 2, "other sites don't count");
  assert.equal(b("Reads the rules").state, "failing", "1 error against 1 success in the last 7 days");
  assert.equal(b("Reads the rules").lastError.status, 404);
  assert.equal(b("Connects").state, "working");
  assert.equal(b("Does the job").state, "waiting", "a tool call that isn't create_* isn't done");
  assert.equal(b("Does the job").entered.journeys, 1, "the search call entered the box");
  assert.equal(b("Activated").state, "quiet");
  assert.equal(s.summary.stopsAt.title, "Reads the rules");
  assert.equal(b("Connects").rate, 100);
  assert.ok(b("Finds you").last.agent.length > 0);
});

test("step order: a later box never fills in an earlier one, and skipping ahead is counted apart", () => {
  const f = fromTemplate("demo", "x.com");
  // One Claude chat calls a booking-confirming first_value with no fit check and no booking before it.
  const events = [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "s1", ts: at(0) }),
    ev({ event: "first_value", tool: "book_meeting", session: "s1", ts: at(1) }),
  ];
  const s = flowStatus(f, events, { now });
  const b = (t) => box(s, f, t);
  assert.equal(b("Finds you").done.journeys, 1);
  assert.equal(b("Reads pricing and fit").done.journeys, 0, "finishing a later box doesn't fill this one");
  assert.equal(b("Checks the fit").done.journeys, 0);
  assert.equal(b("Confirmed in the chat").done.journeys, 0);
  assert.equal(b("Confirmed in the chat").skipped, 1);
  assert.equal(b("Confirmed in the chat").state, "waiting");
  assert.match(b("Confirmed in the chat").said, /skipped/);
  assert.equal(s.summary.completed, 0, "nobody booked");

  // Order in time matters too: rules read before llms.txt don't count as in order.
  const g = fromTemplate("saas", "x.com");
  const t = flowStatus(g, [
    ev({ event: "request", path: "/agents.md", status: 200, session: "s2", ts: at(0) }),
    ev({ event: "request", path: "/llms.txt", status: 200, session: "s2", ts: at(1) }),
  ], { now });
  assert.equal(t.nodes[0].done.journeys, 1);
  assert.equal(t.nodes[1].done.journeys, 0);
  assert.equal(t.nodes[1].skipped, 1);
});

test("scripts and crawlers are left out unless the flow asks for them", () => {
  const f = fromTemplate("saas", "x.com");
  const events = [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "h" }),
    ev({ event: "request", path: "/llms.txt", status: 200, session: "s", agent: "script", kind: "script" }),
    ev({ event: "request", path: "/llms.txt", status: 200, session: "g", agent: "gptbot", kind: "crawler" }),
  ];
  const s = flowStatus(f, events, { now });
  assert.equal(s.nodes[0].done.journeys, 1);
  assert.equal(s.summary.leftOut, 2);
  assert.deepEqual(s.nodes[0].agents.map((a) => a.id), ["claude-user"]);
  const all = flowStatus({ ...f, bots: true }, events, { now });
  assert.equal(all.nodes[0].done.journeys, 3);
  assert.equal(all.summary.leftOut, 0);
});

test("evidence: every number lists the events behind it, newest first", () => {
  const f = fromTemplate("saas", "x.com");
  const events = [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "a", ts: at(0), method: "GET", source: "server" }),
    ev({ event: "request", path: "/llms.txt", status: 200, session: "b", ts: at(5), method: "GET", source: "server" }),
    ev({ event: "request", path: "/agents.md", status: 500, session: "b", ts: at(6), method: "GET", source: "server" }),
  ];
  const s = flowStatus(f, events, { now });
  const e = s.nodes[0].evidence;
  assert.equal(e.done.length, 2);
  assert.equal(e.done[0].ts, at(5), "newest first");
  assert.deepEqual(Object.keys(e.done[0]).sort(), ["agent", "agentId", "at", "event", "journey", "kind", "method", "source", "status", "ts"]);
  assert.equal(e.done[0].at, "/llms.txt");
  assert.equal(s.nodes[1].evidence.errors[0].status, 500);
  assert.equal(flowStatus(f, events, { now, evidence: 1 }).nodes[0].evidence.done.length, 1, "capped");
});

test("failing is judged on the last 7 days: an old error no longer keeps a box red", () => {
  const f = fromTemplate("saas", "x.com");
  const old = ev({ event: "request", path: "/llms.txt", status: 500, session: "o", ts: "2026-11-01T10:00:00Z" });
  const ok = ev({ event: "request", path: "/llms.txt", status: 200, session: "p", ts: at(0) });
  const s = flowStatus(f, [old, ok], { now });
  assert.equal(s.nodes[0].state, "working");
  assert.equal(s.nodes[0].failing, 0);
  assert.equal(s.nodes[0].lastError.status, 500, "the last error still shows beside the last success");
  assert.equal(s.nodes[0].last.at, "/llms.txt");
  const recent = ev({ event: "request", path: "/llms.txt", status: 500, session: "q", ts: at(1) });
  assert.equal(flowStatus(f, [old, ok, recent], { now }).nodes[0].state, "failing");
});

test("a request seen by the server tap and the hosting logs counts once", () => {
  const a = ev({ event: "request", path: "/api/lead", method: "POST", status: 400, source: "server", session: "srv", ts: "2026-11-10T11:00:00.000Z" });
  const b = ev({ event: "request", path: "/api/lead", method: "POST", status: 400, source: "log", session: "log", ts: "2026-11-10T11:00:01.200Z" });
  const c = ev({ event: "request", path: "/api/lead", method: "POST", status: 400, source: "log", session: "log", ts: "2026-11-10T11:05:00.000Z" });
  assert.deepEqual(dedupe([a, b, c]).map((e) => e.id), [a.id, c.id]);
});

test("a box with no done rule is 'unset' and doesn't block the summary or the order", () => {
  const f = fromTemplate("saas", "x.com");
  f.nodes.splice(1, 0, { id: "nempty1", title: "A new step", step: "act", where: "", definition: "", filter: {}, done: {} });
  const s = flowStatus(f, [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "a", ts: at(0) }),
    ev({ event: "request", path: "/agents.md", status: 200, session: "a", ts: at(1) }),
  ], { now });
  assert.equal(s.nodes[1].state, "unset");
  assert.equal(s.nodes[2].done.journeys, 1, "the empty box is passed through");
  assert.equal(s.nodes[2].rate, 100, "rate against the last set-up box");
  assert.equal(s.summary.notSetUp, 1);
  assert.equal(s.summary.total, f.nodes.length - 1);
  assert.equal(s.summary.stopsAt.title, "Connects");
});

test("old events fall outside the window and stale boxes say so", () => {
  const f = fromTemplate("saas", "x.com");
  const old = ev({ event: "request", path: "/llms.txt", status: 200, ts: "2026-11-01T00:00:00Z" });
  assert.equal(flowStatus(f, [old], { now, days: 30 }).nodes[0].state, "stale");
  assert.equal(flowStatus(f, [old], { now, days: 1 }).nodes[0].state, "quiet");
});

test("templates: a browser form and a page read never book the demo", () => {
  const f = fromTemplate("demo", "x.com");
  const i = f.nodes.findIndex((x) => x.title === "Books the demo");
  const d = f.nodes[i].done;
  assert.ok(!matches(d, ev({ event: "form_submit", path: "/api/lead" })));
  assert.ok(!matches(d, ev({ event: "request", path: "/demo", method: "GET", status: 200 })));
  assert.ok(!matches(d, ev({ event: "request", path: "/api/lead", method: "POST", status: 400 })));
  assert.ok(matches(d, ev({ event: "request", path: "/api/lead", method: "POST", status: 200 })));
  assert.ok(matches(d, ev({ event: "tool_call", tool: "book_meeting" })));
});
