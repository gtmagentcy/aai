import { test } from "node:test";
import assert from "node:assert/strict";
import { matches, flowStatus, fromTemplate, cleanFlow } from "../lib/flows.js";

const now = Date.parse("2026-11-10T12:00:00Z");
const ev = (o) => ({ id: Math.random().toString(36).slice(2), ts: "2026-11-10T11:00:00Z", site: "x.com", agent: "claude-user", kind: "user", status: null, ...o });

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
  assert.ok(!matches({ tool: "create_*" }, ev({ event: "request", path: "/x" })), "a tool-only rule needs a tool call");
});

test("cleanFlow drops unknown events, bad ids and long strings", () => {
  const f = cleanFlow({ id: "bad id", name: "x".repeat(200), nodes: [{ id: "n<script>", step: "nope", filter: { events: ["request", "evil"], status: "999" }, done: {} }] });
  assert.match(f.id, /^f[a-z0-9]+$/);
  assert.equal(f.name.length, 80);
  assert.deepEqual(f.nodes[0].filter, { events: ["request"] });
  assert.equal(f.nodes[0].step, "act");
  assert.match(f.nodes[0].id, /^n[a-z0-9]+$/);
});

test("status: working, waiting, failing, quiet, and where the flow stops", () => {
  const f = fromTemplate("saas", "x.com");
  const events = [
    ev({ event: "request", path: "/llms.txt", status: 200, session: "a" }),
    ev({ event: "request", path: "/agents.md", status: 404, session: "b" }),
    ev({ event: "mcp_session", path: "/mcp", session: "c" }),
    ev({ event: "tool_call", tool: "search", session: "c" }),
    ev({ event: "request", path: "/llms.txt", status: 200, site: "other.com" }),
  ];
  const s = flowStatus(f, events, { now });
  const by = Object.fromEntries(s.nodes.map((n, i) => [f.nodes[i].title, n]));
  assert.equal(by["Finds you"].state, "working");
  assert.equal(by["Finds you"].done.events, 1, "other sites don't count");
  assert.equal(by["Reads the rules"].state, "failing");
  assert.equal(by["Connects"].state, "working");
  assert.equal(by["Does the job"].state, "waiting", "a tool call that isn't create_* isn't done");
  assert.equal(by["Activated"].state, "quiet");
  assert.equal(s.summary.stopsAt.title, "Reads the rules");
  assert.equal(by["Finds you"].last.agent.length > 0, true);
});

test("old events fall outside the window and stale boxes say so", () => {
  const f = fromTemplate("saas", "x.com");
  const old = ev({ event: "request", path: "/llms.txt", status: 200, ts: "2026-11-01T00:00:00Z" });
  assert.equal(flowStatus(f, [old], { now, days: 30 }).nodes[0].state, "stale");
  assert.equal(flowStatus(f, [old], { now, days: 1 }).nodes[0].state, "quiet");
});
