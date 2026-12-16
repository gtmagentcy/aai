import { test } from "node:test";
import assert from "node:assert/strict";
import { lint } from "../cli/lint.mjs";

// A site in memory: "METHOD /path" or "/path" (GET) -> { status, body, headers }, or a string body for a 200.
// Anything else is a 404. `asked` records every "METHOD host/path" the lint fetched.
function site(files) {
  const asked = [];
  const fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || "GET";
    asked.push(`${method} ${u.host}${u.pathname}`);
    const f = files[`${method} ${u.pathname}`] ?? (method === "GET" ? files[u.pathname] : undefined);
    const r = f == null ? { status: 404, body: "not found" } : typeof f === "string" ? { status: 200, body: f } : f;
    const headers = { "content-type": r.body?.startsWith("<!doctype") ? "text/html" : "text/plain", ...r.headers };
    return { url: u.href, status: r.status, ok: r.status < 400, headers: { get: (n) => headers[n.toLowerCase()] ?? null }, text: async () => r.body };
  };
  return { fetch, asked };
}
const page = (body, head = "") => `<!doctype html><html><head><title>Acme</title>${head}</head><body>${body}${" Acme sends email for developers.".repeat(20)}</body></html>`;
const SPEC = '{"openapi":"3.1.0","info":{"title":"Acme","version":"1"},"paths":{}}';
const INITIALIZED = '{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":"2025-06-18","serverInfo":{"name":"acme","version":"1"}}}';
const check = (r, id) => r.checks.find((c) => c.id === id);
const lintOf = (files) => { const s = site(files); return lint("https://acme.test/", { fetch: s.fetch }).then((r) => ({ r, asked: s.asked })); };

test("openapi: found through the Link header of the home page", async () => {
  const { r } = await lintOf({
    "/": { status: 200, body: page("<p>Hi</p>"), headers: { link: '</docs/api.json>; rel="service-desc"; type="application/openapi+json", </docs/>; rel="service-doc"' } },
    "/docs/api.json": SPEC,
  });
  assert.equal(check(r, "openapi").pass, true);
  assert.equal(check(r, "openapi").detail, "Found at /docs/api.json (service-desc link on the home page)");
  assert.equal(r.meta.openapi, "/docs/api.json");
});

test("openapi: found through a <link rel=service-desc> tag", async () => {
  const { r } = await lintOf({
    "/": page("<p>Hi</p>", '<link rel="service-desc" type="application/openapi+json" href="/api/spec.json">'),
    "/api/spec.json": SPEC,
  });
  assert.equal(check(r, "openapi").detail, "Found at /api/spec.json (service-desc link on the home page)");
});

test("openapi: found through the API catalog (RFC 9727), the catalog link read from the home page", async () => {
  const { r, asked } = await lintOf({
    "/": page("<p>Hi</p>", '<link rel="api-catalog" href="/.well-known/api-catalog">'),
    "/.well-known/api-catalog": JSON.stringify({ linkset: [{ anchor: "https://acme.test/api/v1", "service-desc": [{ href: "https://acme.test/spec/acme.json" }] }] }),
    "/spec/acme.json": SPEC,
  });
  assert.equal(check(r, "openapi").detail, "Found at /spec/acme.json (service-desc in /.well-known/api-catalog)");
  assert.ok(asked.includes("GET acme.test/.well-known/api-catalog"));
});

test("openapi: found through a URL in agents.md", async () => {
  const { r } = await lintOf({
    "/": page("<p>Hi</p>"),
    "/agents.md": "# Agents\n\nYou may read the spec: <https://acme.test/v1/openapi.yaml>. Do not scrape.",
    "/v1/openapi.yaml": "openapi: 3.1.0\ninfo:\n  title: Acme\n",
  });
  assert.equal(check(r, "openapi").detail, "Found at /v1/openapi.yaml (named in agents.md)");
});

test("openapi: a spec on another site is never fetched, and a page that only mentions OpenAPI doesn't count", async () => {
  const { r, asked } = await lintOf({
    "/": { status: 200, body: page("<p>Hi</p>"), headers: { link: '<https://other.test/openapi.json>; rel="service-desc"' } },
    "/llms.txt": "# Acme\n\n> Email API.\n\n- [Spec](/docs/spec)\n- [OpenAPI](https://other.test/openapi.yaml)\n".padEnd(80, " "),
    "/docs/spec": page("<p>Our openapi description is coming soon.</p>"),
  });
  assert.equal(check(r, "openapi").pass, false);
  assert.ok(asked.every((a) => !a.includes("other.test")));
  assert.match(check(r, "openapi").fix, /service-desc/);
});

test("openapi and mcp: the usual paths still win and cost no catalog request", async () => {
  const { r, asked } = await lintOf({ "/": page("<p>Hi</p>"), "/openapi.json": SPEC, "POST /mcp": INITIALIZED });
  assert.equal(check(r, "openapi").detail, "Found at /openapi.json");
  assert.equal(check(r, "mcp").detail, "Found via /mcp");
  assert.ok(!asked.includes("GET acme.test/.well-known/api-catalog"));
});

test("mcp: a server named in the protected-resource document that wants a sign-in is found", async () => {
  const { r } = await lintOf({
    "/": page("<p>Hi</p>"),
    "/.well-known/oauth-protected-resource": JSON.stringify({ resource: "https://acme.test/api/v1/mcp", authorization_servers: ["https://auth.acme.test"] }),
    "POST /api/v1/mcp": { status: 401, body: '{"error":"Unauthorized"}' },
  });
  assert.equal(check(r, "mcp").pass, true);
  assert.equal(check(r, "mcp").detail, "Found via /api/v1/mcp (named in /.well-known/oauth-protected-resource; answers 401 until signed in)");
  assert.equal(r.meta.mcp, "/api/v1/mcp");
});

test("mcp: an announced server that answers the handshake is found", async () => {
  const { r } = await lintOf({
    "/": page("<p>Hi</p>"),
    "/agents.md": "# Agents\n\nYou may connect to https://acme.test/tools/mcp. Do not send spam.",
    "POST /tools/mcp": INITIALIZED,
  });
  assert.equal(check(r, "mcp").detail, "Found via /tools/mcp (named in agents.md)");
});

test("mcp: found through the API catalog", async () => {
  const { r } = await lintOf({
    "/": page("<p>Hi</p>"),
    "/.well-known/api-catalog": JSON.stringify({ linkset: [{ anchor: "https://acme.test/.well-known/api-catalog", item: [{ href: "https://acme.test/api/v1" }, { href: "https://acme.test/api/v1/mcp" }] }] }),
    "POST /api/v1/mcp": { status: 403, body: "forbidden" },
  });
  assert.equal(check(r, "mcp").detail, "Found via /api/v1/mcp (listed in /.well-known/api-catalog; answers 403 until signed in)");
});

test("mcp: a 401 on a path nobody announced, a non-MCP resource, and a missing endpoint are not found", async () => {
  const unannounced = await lintOf({ "/": page("<p>Hi</p>"), "POST /mcp": { status: 401, body: "no" } });
  assert.equal(check(unannounced.r, "mcp").pass, false, "a guessed path that answers 401 proves nothing");

  const notMcp = await lintOf({
    "/": page("<p>Hi</p>"),
    "/.well-known/oauth-protected-resource": JSON.stringify({ resource: "https://acme.test/api/v1/orders" }),
    "POST /api/v1/orders": { status: 401, body: "no" },
  });
  assert.equal(check(notMcp.r, "mcp").pass, false);

  const missing = await lintOf({
    "/": page("<p>Hi</p>"),
    "/.well-known/oauth-protected-resource": JSON.stringify({ resource: "https://acme.test/api/v1/mcp" }),
  });
  assert.equal(check(missing.r, "mcp").pass, false);
  assert.match(check(missing.r, "mcp").fix, /oauth-protected-resource/);
});

test("mcp: an announced server on another site is never contacted", async () => {
  const { r, asked } = await lintOf({
    "/": page("<p>Hi</p>"),
    "/.well-known/oauth-protected-resource": JSON.stringify({ resource: "https://other.test/mcp" }),
  });
  assert.equal(check(r, "mcp").pass, false);
  assert.ok(asked.every((a) => !a.includes("other.test")));
});

test("estimate: a site that announces both scores the Act points for OpenAPI and MCP", async () => {
  const { r } = await lintOf({
    "/": { status: 200, body: page("<p>Hi</p>"), headers: { link: '</spec.json>; rel="service-desc"' } },
    "/spec.json": SPEC,
    "/.well-known/oauth-protected-resource": JSON.stringify({ resource: "https://acme.test/api/v1/mcp" }),
    "POST /api/v1/mcp": { status: 401, body: "no" },
  });
  const act = r.estimate.by.Act.got;
  const without = (await lintOf({ "/": page("<p>Hi</p>") })).r.estimate.by.Act.got;
  assert.equal(act - without, 15);
});
