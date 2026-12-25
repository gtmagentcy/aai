import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { PassThrough } from "node:stream";
import { agent, AGENT_WIDTH, flight } from "../cli/ui/agent.js";
import { agentLeft, scene, SCENE_WIDTH, WELCOME, words } from "../cli/ui/welcome.js";
import { bar, bigNumber, mark, MARK_WIDTH } from "../cli/ui/art.js";
import { theme } from "../cli/ui/theme.js";
import { blockedNow, groups, reveal, startWith, station, STATIONS, watchFetch } from "../cli/ui/timeline.js";
import { DIMENSIONS, lint } from "../cli/lint.mjs";

const page = `<!doctype html><html><head><title>Acme</title></head><body><a href="/signup">Sign up</a>${" Acme sends email for developers.".repeat(20)}</body></html>`;
const files = { "/": page, "/signup": page, "/robots.txt": "User-agent: *\nAllow: /" };
const fetchSite = async (url) => {
  const u = new URL(url), body = files[u.pathname];
  return { url: u.href, status: body ? 200 : 404, ok: !!body, headers: { get: () => "text/html" }, text: async () => body ?? "not found" };
};

test("ui: the mark is two chevrons and wipes in", () => {
  const text = (rows) => rows.map((r) => r.map((x) => x.text).join(""));
  assert.equal(text(mark(1)).length, 5);
  assert.ok(text(mark(1)).every((l) => l.length === MARK_WIDTH));
  assert.deepEqual(new Set(mark(1).flat().map((r) => r.key)), new Set([null, "ink", "accent"]));
  assert.ok(mark(0.3).flat().every((r) => r.key !== "accent"));
  assert.equal(text(mark(0)).join("").trim(), "");
});

test("ui: the agent keeps its shape, and its eye turns amber at a wall", () => {
  const keys = (rows) => new Set(rows.flat().flatMap((r) => [r.key, r.under]));
  const width = (rows) => new Set(rows.map((r) => r.reduce((n, x) => n + x.text.length, 0)));
  for (let spin = 0; spin < 4; spin++) assert.deepEqual(width(agent({ spin })), new Set([AGENT_WIDTH]));
  assert.ok(keys(agent()).has("eye") && !keys(agent()).has("blocked"));
  assert.ok(keys(agent({ blocked: true })).has("blocked") && !keys(agent({ blocked: true })).has("eye"));
  for (const left of [-30, 0, 44]) assert.deepEqual(width(flight(61, { left, speed: 1, bob: 1 })), new Set([61]));
  assert.ok(keys(flight(61, { left: 20, speed: 1 })).has("trail") && !keys(flight(61, { left: 20 })).has("trail"));
  assert.equal(blockedNow([]), false);
  assert.equal(blockedNow([{ status: 200 }, { status: 404 }, { status: null }]), true);
  assert.equal(blockedNow([{ status: 404 }, { status: 200 }]), false);
});

test("ui: the welcome flies the agent in, says hello, and clears the stage", () => {
  assert.ok(agentLeft(0) < 0 && agentLeft(WELCOME) >= SCENE_WIDTH);
  for (let t = 0; t <= WELCOME; t += 100) {
    assert.ok(agentLeft(t + 33) >= agentLeft(t));
    for (const r of scene(t)) assert.equal(r.reduce((n, x) => n + x.text.length, 0), SCENE_WIDTH);
  }
  assert.equal(words(0).hello, "");
  assert.deepEqual(words(WELCOME), { hello: "Welcome to AAI", cursor: false, lines: 3, site: true });
});

test("ui: bars keep their width and digits are three rows", () => {
  for (const s of [0, 0.01, 0.33, 0.5, 0.99, 1]) { const b = bar(s, 20); assert.equal(b.fill.length + b.rest.length, 20, `share ${s}`); }
  assert.equal(bigNumber(75).length, 3);
  assert.equal(new Set(Array.from({ length: 10 }, (_, n) => bigNumber(n).join("\n"))).size, 10);
});

test("ui: stations are the lint's dimensions, and requests map to them", () => {
  assert.deepEqual(new Set(STATIONS), new Set(DIMENSIONS.map((d) => d.id)));
  assert.equal(station("/llms.txt"), "Discover");
  assert.equal(station("/agents.md"), "Boundaries");
  assert.equal(station("/.well-known/mcp.json"), "Act");
  assert.equal(station("/playground"), "Value before the gate");
});

test("ui: watchFetch records the real requests and passes errors on", async () => {
  const seen = [];
  const f = watchFetch(async (u) => { if (u.pathname === "/down") throw new Error("down"); return { status: 204 }; }, seen);
  assert.equal((await f(new URL("https://a.test/x"))).status, 204);
  await assert.rejects(f(new URL("https://a.test/down")), /down/);
  assert.deepEqual(seen.map((r) => [r.path, r.status]), [["/x", 204], ["/down", 0]]);
});

test("ui: the reveal shows every check once, then the score, then ends", async () => {
  const gs = groups(await lint("https://acme.test/", { fetch: fetchSite }));
  assert.equal(gs.length, 5);
  assert.deepEqual(reveal(gs, 0).current, { index: 0, shown: 1, share: 0 });
  let done = 0;
  for (let t = 0; t < 10000; t += 20) { const r = reveal(gs, t); assert.ok(r.done >= done); done = r.done; }
  const end = reveal(gs, 10000);
  assert.deepEqual([end.done, end.current, end.score, end.over], [5, null, 1, true]);
  assert.equal(startWith(gs).dim, "Act");
  assert.equal(startWith(gs.map((g) => ({ ...g, got: g.of }))), null);
});

test("ui: the palette follows COLORFGBG and can be forced", () => {
  assert.equal(theme({ COLORFGBG: "15;0" }).accent, "#2bb38d");
  assert.equal(theme({ COLORFGBG: "0;default;15" }).accentText, "#076b52");
  assert.equal(theme({}).accent, "#098969");
  assert.equal(theme({ COLORFGBG: "0;15", AAI_THEME: "dark" }).accent, "#2bb38d");
});

const bundle = new URL("../cli/dist/ui.mjs", import.meta.url);
const canRender = existsSync(bundle) && +process.versions.node.split(".")[0] >= 22;
const terminal = () => { const s = new PassThrough(); let out = ""; s.on("data", (d) => (out += d)); Object.assign(s, { columns: 100, rows: 40, isTTY: true }); return { stdout: s, text: () => out.replace(/\x1b\[[\d;?]*[A-Za-z]/g, "") }; };

test("ui: the bundle draws a whole scan and returns the lint's result", { skip: !canRender && "needs npm run build:ui and Node 22" }, async () => {
  const { scanWithUi } = await import(bundle);
  const t = terminal();
  const plain = await lint("https://acme.test/", { fetch: fetchSite });
  const r = await scanWithUi("acme.test", { lint, fetch: fetchSite, stdout: t.stdout, intro: false });
  assert.deepEqual([r.passed, r.total, r.estimate], [plain.passed, plain.total, plain.estimate]);
  for (const c of plain.checks.filter((c) => c.dim !== "Value before the gate")) assert.ok(t.text().includes(c.label), c.label);
  assert.match(t.text(), /out of 75, public estimate/);
});

test("ui: a site that can't be read throws the lint's error", { skip: !canRender && "needs npm run build:ui and Node 22" }, async () => {
  const { scanWithUi } = await import(bundle);
  await assert.rejects(scanWithUi("down.test", { lint, fetch: async () => { throw new Error("no such host"); }, stdout: terminal().stdout, intro: false }), /Could not fetch https:\/\/down\.test\/: no such host/);
});

test("ui: the lint waits for the welcome, then runs once", { skip: !canRender && "needs npm run build:ui and Node 22" }, async () => {
  const { scanWithUi } = await import(bundle);
  const t = terminal(), opened = Date.now(), started = [];
  await assert.rejects(scanWithUi("acme.test", { lint: async () => { started.push(Date.now() - opened); throw new Error("stop"); }, stdout: t.stdout }), /stop/);
  assert.equal(started.length, 1);
  assert.ok(started[0] >= WELCOME - 50, `${started[0]} ms`);
  assert.match(t.text(), /Welcome to AAI/);
});
