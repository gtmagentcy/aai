import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lint, agentStart, mcpUrls, brandStem, codeSnippets, firstValueDetails, firstValueLine } from "../cli/lint.mjs";

// Act credits agent paths documented for agents (0.4.4). Fixtures in test/fixtures/act/ are trimmed copies of
// novu.co, agentinbox.md and clerk.com as served on 2026-12-15; nothing here fetches the network.
const fx = (p) => readFileSync(new URL(`./fixtures/act/${p}`, import.meta.url), "utf8");

// The web in memory: "https://host/path" -> body, or { status, body, auth } for anything else.
function web(files) {
  const asked = [];
  const fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const key = u.origin + u.pathname;
    asked.push(`${opts.method || "GET"} ${key}`);
    let f = files[`${opts.method || "GET"} ${key}`] ?? files[key];
    if (typeof f === "string") f = { status: 200, body: f };
    const status = f ? f.status : 404, body = f ? f.body : "not found";
    const headers = { "content-type": body.startsWith("<!doctype") ? "text/html" : "text/plain", "www-authenticate": f?.auth || "", link: f?.link || "" };
    return { url: u.href, status, ok: status >= 200 && status < 300, headers: { get: (n) => headers[n.toLowerCase()] || null }, text: async () => body };
  };
  return { fetch, asked };
}
const page = (title, body) => `<!doctype html><html><head><title>${title}</title><meta name="description" content="${title}."></head><body>${body}${` ${title} is a product for developers.`.repeat(20)}</body></html>`;
const act = (r, id) => r.checks.find((c) => c.id === id);
const OAUTH = { status: 401, body: '{"error":"Unauthorized"}', auth: 'Bearer resource_metadata="https://mcp.example/.well-known/oauth-protected-resource"' };

test("novu-like: npx novu connect in agents.md, and an OAuth MCP server named on the MCP page llms.txt links", async () => {
  const { fetch, asked } = web({
    "https://www.novu.co/": page("Novu", '<p>Start with npx novu connect.</p><a href="https://cal.com/team/novu/novu-meeting">Book a demo</a><a href="/contact-us">Contact</a>'),
    "https://www.novu.co/llms.txt": fx("novu/llms.txt"),
    "https://www.novu.co/agents.md": fx("novu/agents.md"),
    "https://www.novu.co/connect/": page("Novu Connect", "<p>Connect agents to channels.</p>"),
    "https://www.novu.co/mcp/": page("Novu MCP", "<p>Add the server:</p><pre><code>claude mcp add --transport http novu https://mcp.novu.co/</code></pre>"),
    "POST https://mcp.novu.co/": { ...OAUTH, auth: 'Bearer resource_metadata="https://mcp.novu.co/.well-known/oauth-protected-resource"' },
  });
  const r = await lint("https://www.novu.co/", { fetch });
  const start = act(r, "agent-form"), mcp = act(r, "mcp");
  assert.equal(start.pass, true);
  assert.equal(start.label, "A way for an agent to start");
  assert.match(start.detail, /^Agent runs `npx novu@latest connect .*` \(in agents\.md\)/);
  assert.equal(r.meta.start.kind, "cli");
  assert.equal(mcp.pass, true);
  assert.equal(mcp.detail, "https://mcp.novu.co/, named in https://www.novu.co/mcp/: answers 401 with OAuth (found, the person signs in)");
  assert.equal(r.meta.mcpAuth, true);
  assert.equal(act(r, "booking-url").detail, "https://cal.com/team/novu/novu-meeting");
  assert.ok(asked.filter((a) => a.startsWith("POST https://mcp.")).length <= 2, "at most two MCP candidates probed");
});

test("agentinbox-like: setup without an account, the human steps named, and the MCP server from ard.json", async () => {
  const { fetch, asked } = web({
    "https://www.agentinbox.md/": page("Agent Inbox", "<p>The inbox for AI agents.</p>"),
    "https://www.agentinbox.md/llms.txt": fx("agentinbox/llms.txt"),
    "https://www.agentinbox.md/agents.md": fx("agentinbox/agents.md"),
    "https://www.agentinbox.md/.well-known/ard.json": fx("agentinbox/ard.json"),
    "POST https://mcp.agentinbox.md/": { ...OAUTH },
  });
  const r = await lint("https://www.agentinbox.md/", { fetch });
  const start = act(r, "agent-form"), mcp = act(r, "mcp");
  assert.equal(start.pass, true);
  assert.match(start.detail, /^Agent runs `npx @agentinbox\/cli setup --email <their email> .*` \(in agents\.md\); the person confirms by email, then approves the sign-in code, then claims the account$/);
  assert.deepEqual(r.meta.start.human, ["confirms by email", "approves the sign-in code", "claims the account"]);
  assert.equal(mcp.pass, true);
  assert.match(mcp.detail, /^https:\/\/mcp\.agentinbox\.md\/?, named in \/\.well-known\/ard\.json: answers 401 with OAuth/);
  assert.ok(r.estimate.by.Act.got >= 16.5, `Act ${r.estimate.by.Act.got}`);
  assert.ok(!asked.some((a) => a.includes("github.com") || a.includes("npmjs.com")), "never fetches another site");
});

test("clerk-like: npx clerk init beats the plugin install, the MCP server card is read from ard.json, and keyless counts as a sign", async () => {
  const { fetch } = web({
    "https://clerk.com/": page("Clerk", '<a href="/sign-up">Start building for free</a><a href="/contact">Contact</a><p>Run your app in keyless mode before you sign up.</p>'),
    "https://clerk.com/llms.txt": fx("clerk/llms.txt"),
    "https://clerk.com/openapi.json": '{"openapi":"3.0.3","info":{"title":"Clerk Backend API"}}',
    "https://clerk.com/.well-known/ard.json": fx("clerk/ard.json"),
    "https://mcp.clerk.com/mcp/server-card": fx("clerk/server-card.json"),
    "POST https://mcp.clerk.com/mcp": 'event: message\ndata: {"result":{"protocolVersion":"2025-06-18","serverInfo":{"name":"Clerk MCP Server"}},"jsonrpc":"2.0","id":1}',
  });
  const r = await lint("https://clerk.com/", { fetch });
  assert.equal(act(r, "agent-form").detail, "Agent runs `npx -y clerk@latest init` (in llms.txt)");
  assert.equal(act(r, "mcp").detail, "https://mcp.clerk.com/mcp, named in /.well-known/ard.json: answers initialize");
  assert.equal(r.estimate.by.Act.got, 30);
  assert.equal(act(r, "first-value-signs").pass, true);
});

test("a marketing page that only says AI agent in prose gets no Act credit", async () => {
  const { fetch } = web({
    "https://acme.test/": page("Acme", "<p>Acme is built for AI agents. Your agent can sign up, connect and start in seconds. Just run npx acme setup.</p>"),
    "https://acme.test/llms.txt": "# Acme\n\n> The AI agent platform. AI agents love Acme: npx acme setup and you are live. MCP-ready, agent-first.\n\n- [Agents](https://acme.test/agents/): for AI agents\n",
    "https://acme.test/agents/": page("Acme for agents", "<p>Built for AI agents. Connect your agent with our MCP server.</p>"),
  });
  const r = await lint("https://acme.test/", { fetch });
  assert.equal(act(r, "agent-form").pass, false, "a command in prose is not a code span");
  assert.match(act(r, "agent-form").detail, /no start command in llms\.txt$/);
  assert.equal(act(r, "mcp").pass, false);
  assert.equal(r.estimate.by.Act.got, 0);
});

test("anti-gaming: third-party packages and hosts don't count outside the site's own agents.md", () => {
  const llms = (t) => [{ where: "llms.txt", text: t }];
  assert.equal(agentStart(llms("Run `npx create-next-app init`, then `npx shadcn init`."), "acme.test"), null, "packages that are not the site's");
  assert.equal(agentStart(llms("```\ncurl -X POST https://api.other.test/v1/signup -d '{}'\n```"), "acme.test"), null, "an API on another host");
  assert.equal(agentStart(llms("`npx acme`"), "acme.test"), null, "no start verb");
  assert.equal(agentStart(llms("`npx acme-cli docs`"), "acme.test"), null, "a verb that starts nothing");
  assert.equal(agentStart(llms("`npx skills add someone/else-skills`"), "acme.test"), null, "a skill repo without the brand");
  assert.equal(agentStart(llms("`pipx install acme`"), "acme.test"), null, "an install with no run command");
  assert.equal(agentStart([{ where: "https://acme.test/x", html: true, text: "<p>npx acme setup</p>" }], "acme.test"), null, "HTML prose is not a code element");

  assert.equal(agentStart(llms("`npx @acme/cli setup --email you@x.test`"), "acme.test").kind, "cli");
  assert.equal(agentStart(llms("```bash\ncurl -X POST https://api.acme.test/v1/signup \\\n  -d '{\"email\":\"x\"}'\n```"), "acme.test").kind, "api", "a POST to a subdomain");
  assert.equal(agentStart(llms("`npx skills add acmehq/skills -y`"), "acme.test").kind, "skill");
  assert.equal(agentStart(llms("```\npipx install acme-cli\nacme-cli login\n```"), "acme.test").kind, "cli");
  assert.equal(agentStart([{ where: "https://acme.test/x", html: true, text: "<pre><code>$ npx acme init</code></pre>" }], "acme.test").command, "npx acme init");
  assert.equal(agentStart([{ where: "agents.md", own: true, text: "Run `npx generic-tool init`." }], "acme.test").kind, "cli", "the site's own agents.md vouches for the package");
  assert.equal(agentStart([{ where: "agents.md", own: true, text: "```\ncurl -X POST https://api.other.test/x\n```" }], "acme.test"), null, "but not for another site's API");
});

test("MCP candidates: only the site or a subdomain is probed, at most two", async () => {
  const { fetch, asked } = web({
    "https://acme.test/": page("Acme", "<p>Email for agents.</p>"),
    "https://acme.test/llms.txt": "# Acme\n\n> Email API.\n\nMCP: `claude mcp add acme https://mcp.evil.test/mcp`, or https://mcp.acme.test/one, https://acme.test/two/mcp and https://mcp.acme.test/three\n",
    "POST https://mcp.acme.test/three": OAUTH,
  });
  const r = await lint("https://acme.test/", { fetch });
  const probes = asked.filter((a) => a.startsWith("POST") && !a.endsWith("acme.test/mcp"));
  assert.ok(!probes.some((a) => a.includes("evil")), "another site is never probed");
  assert.deepEqual(probes, ["POST https://mcp.acme.test/one", "POST https://mcp.acme.test/three"]);
  assert.equal(act(r, "mcp").pass, true, "the second probe finds it");
  assert.equal(act(r, "mcp").detail, "https://mcp.acme.test/three, named in llms.txt: answers 401 with OAuth (found, the person signs in)");

  const plain = web({ "https://acme.test/": page("Acme", "<p>x</p>"), "POST https://mcp.acme.test/": { status: 401, body: "no", auth: "" } });
  const r2 = await lint("https://acme.test/", { fetch: plain.fetch });
  assert.equal(act(r2, "mcp").pass, false, "no candidates, nothing probed");
});

test("booking-url: a sign-up or quickstart link in llms.txt counts; a docs guide doesn't", async () => {
  const yes = web({
    "https://acme.test/": page("Acme", "<p>Email for developers.</p>"),
    "https://acme.test/llms.txt": "# Acme\n\n> Email API.\n\n- [Quickstart](https://acme.test/docs/quickstart.md): send your first email\n",
  });
  const r = await lint("https://acme.test/", { fetch: yes.fetch });
  assert.equal(act(r, "booking-url").pass, true);
  assert.equal(act(r, "booking-url").label, "A start link for agents");
  assert.equal(act(r, "booking-url").detail, 'Start link in llms.txt: https://acme.test/docs/quickstart.md ("Quickstart")');

  const no = web({
    "https://acme.test/": page("Acme", "<p>Email for developers.</p>"),
    "https://acme.test/llms.txt": "# Acme\n\n> Email API.\n\n- [Start Guide](https://acme.test/docs/start-guide.md)\n- [Sign up](https://other.test/signup)\n",
  });
  assert.equal(act(await lint("https://acme.test/", { fetch: no.fetch }), "booking-url").pass, false);
});

test("helpers: brand stems, code snippets, MCP URLs", () => {
  assert.equal(brandStem("www.agentinbox.md"), "agentinbox");
  assert.equal(brandStem("shop.acme.co.uk"), "acme");
  assert.equal(brandStem("novu.co"), "novu");
  assert.deepEqual(codeSnippets("Run `a` then\n```sh\nb\n```\n", false), ["b\n", "a"]);
  assert.deepEqual(mcpUrls('{"mcpServers":{"x":{"url":"https://api.acme.test/agents"}}}'), ["https://api.acme.test/agents"]);
});

// ---- What an agent gets before an account (meta.firstValue): display only, never points.
const valueDim = (r) => r.estimate.by["Value before the gate"];

test("first value, novu-like: a keyless temporary agent, ~5 free replies, expires ~24h, claimed through the in-channel link", async () => {
  const { fetch, asked } = web({
    "https://www.novu.co/": { status: 200, body: page("Novu", '<a href="https://cal.com/team/novu/novu-meeting">Book a demo</a>'), link: '</llms.txt>; rel="describedby", </agents.md>; rel="describedby", </auth.md>; rel="describedby"' },
    "https://www.novu.co/llms.txt": fx("novu/llms.txt"),
    "https://www.novu.co/agents.md": fx("novu/agents.md"),
    "https://www.novu.co/auth.md": fx("novu/auth.md"),
    "POST https://mcp.novu.co/": OAUTH,
  });
  const r = await lint("https://www.novu.co/", { fetch });
  const fv = r.meta.firstValue;
  assert.ok(asked.includes("GET https://www.novu.co/auth.md"), "auth.md from the Link header is read");
  assert.equal(fv.creates[0].phrase, "keyless temporary agent");
  assert.deepEqual(fv.limits.map((l) => l.phrase), ["~5 free replies", "expires in ~24h"]);
  assert.equal(fv.limits[1].where, "auth.md");
  assert.equal(fv.handover[0].how, "opens the in-channel claim link");
  assert.deepEqual(fv.tools.cli, { package: "novu", commands: ["connect"] });
  for (const x of [...fv.creates, ...fv.limits, ...fv.handover]) assert.ok(x.quote.replace(/…/g, "").split(/\s+/).length <= 15, `short quote: ${x.quote}`);
  assert.equal(valueDim(r).got, 0, "still 0 points");
  assert.equal(valueDim(r).of, 0, "and not in the 75");
});

test("first value, agentinbox-like: a free demo, 5-message limit, receive-only, claimed by approving a login code; CLI and MCP tools", async () => {
  const { fetch } = web({
    "https://www.agentinbox.md/": page("Agent Inbox", "<p>The inbox for AI agents.</p>"),
    "https://www.agentinbox.md/llms.txt": fx("agentinbox/llms.txt"),
    "https://www.agentinbox.md/agents.md": fx("agentinbox/agents.md"),
    "https://www.agentinbox.md/.well-known/ard.json": fx("agentinbox/ard.json"),
    "POST https://mcp.agentinbox.md/": OAUTH,
  });
  const r = await lint("https://www.agentinbox.md/", { fetch });
  const fv = r.meta.firstValue;
  assert.equal(fv.creates[0].phrase, "free demo");
  assert.deepEqual(fv.limits.map((l) => l.phrase), ["5-message limit", "only receives"]);
  assert.equal(fv.handover[0].how, "approves a login code");
  assert.equal(fv.tools.cli.package, "@agentinbox/cli");
  assert.deepEqual(fv.tools.cli.commands.slice(0, 3), ["connect", "setup", "login"], "the commands that start something come first");
  assert.equal(fv.tools.mcp.count, 12);
  assert.deepEqual(fv.tools.mcp.names.slice(0, 2), ["agent_card", "inbox_setup"]);
  assert.equal(fv.tools.mcp.signIn, true);
  assert.equal(fv.tools.mcp.where, "/.well-known/ard.json");
  assert.match(firstValueLine(fv), /^free demo \(5-message limit, only receives\); the person approves a login code; tools: @agentinbox\/cli connect, setup, login/);
  assert.equal(valueDim(r).got, 0);
});

test("first value, clerk-like: an accountless application with development keys, claimed with clerk auth login or the claim URL", async () => {
  const { fetch } = web({
    "https://clerk.com/": page("Clerk", '<a href="/sign-up">Start building</a><a href="/contact">Contact</a>'),
    "https://clerk.com/llms.txt": fx("clerk/llms.txt"),
    "https://clerk.com/auth.md": fx("clerk/auth.md"),
    "https://clerk.com/.well-known/ard.json": fx("clerk/ard.json"),
    "https://mcp.clerk.com/mcp/server-card": fx("clerk/server-card.json"),
    "POST https://mcp.clerk.com/mcp": 'data: {"result":{"protocolVersion":"2025-06-18","serverInfo":{"name":"Clerk"}}}',
  });
  const r = await lint("https://clerk.com/", { fetch });
  const fv = r.meta.firstValue;
  assert.deepEqual(fv.creates.map((c) => c.phrase), ["accountless application", "development keys"]);
  assert.deepEqual(fv.handover.map((x) => x.how), ["signs in with `clerk auth login`", "opens the claim URL"]);
  assert.deepEqual(fv.tools.cli, { package: "clerk", commands: ["init", "auth login"] });
  assert.equal(fv.tools.mcp, null, "the server card lists no tools");
  assert.deepEqual(fv.sources, ["auth.md"]);
});

test("first value: nothing to say means null, and prose invents nothing", () => {
  assert.equal(firstValueDetails([{ where: "llms.txt", text: "# Acme\n\n> Email for AI agents. Sign up for a free trial." }], "acme.test"), null);
  assert.equal(firstValueLine(null), "");
  assert.equal(firstValueDetails([{ where: "agents.md", text: "Run `npx other-tool setup`. Claim your prize today." }], "acme.test"), null,
    "a third-party CLI and a claim with no way to do it say nothing");
});
