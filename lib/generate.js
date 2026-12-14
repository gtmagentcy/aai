/**
 * The builder's file generators as plain functions: a lint report (and anything the owner tells
 * us) in, draft llms.txt, agents.md, openapi.json and .well-known/mcp.json out.
 *
 * Same output as the local app's builder (app/app.js). Used by the hosted MCP server's
 * generate_files tool, so an agent in Claude or ChatGPT can hand its person the four files.
 *
 *   JOBS                              the core jobs a site can offer an agent
 *   formFromReport(report, overrides) a lint report -> the builder's form, with defaults filled in
 *   generateFiles(form)               the form -> [{ path, content }]
 */

export const JOBS = {
  demo: { label: "Book a demo", rule: "Book a demo", path: "/api/demo", op: "book_demo", fields: ["email", "company", "times"], done: "Demo booked" },
  quote: { label: "Get a quote", rule: "Request a quote", path: "/api/quote", op: "request_quote", fields: ["email", "company", "details"], done: "Quote requested" },
  trial: { label: "Start a trial", rule: "Start a trial", path: "/api/agent-signup", op: "start_trial", fields: ["email", "name"], done: "Trial started" },
  signup: { label: "Sign up", rule: "Create an account", path: "/api/agent-signup", op: "agent_signup", fields: ["email", "name"], done: "Account created" },
  buy: { label: "Build a cart", rule: "Build a cart", path: "/api/cart", op: "create_cart", fields: ["items", "email"], done: "Cart ready" },
  contact: { label: "Contact sales", rule: "Contact sales", path: "/api/contact", op: "contact_sales", fields: ["email", "company", "message"], done: "Message sent" },
};

const NOT_PERMITTED = "Submit with a made-up, placeholder or third-party email\nStart a paid plan or add a payment method\nScrape at volume";
const ASK_FIRST = "Anything that books time, costs money, or shares the person's data";

const lines = (s) => (Array.isArray(s) ? s : String(s || "").split("\n")).map((x) => String(x).trim()).filter(Boolean);
const slug = (s) => String(s || "site").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "site";
const trimSlash = (s) => String(s || "").replace(/\/$/, "");

export function formFromReport(report, overrides = {}) {
  const m = report?.meta || {};
  let site = "";
  try { site = new URL(report.url).origin; } catch { site = m.host ? `https://${m.host}` : ""; }
  const job = (overrides.job in JOBS ? overrides.job : m.jobGuess in JOBS ? m.jobGuess : "demo");
  const base = {
    name: m.siteName || m.host || "Your product", oneLiner: m.description || "", audience: "", site, job, path: JOBS[job].path,
    firstOn: false, firstValue: "", firstTool: "", mcpUrl: m.mcp ? `${site}${m.mcp === "/mcp" ? "/mcp" : "/mcp"}` : "",
    permitted: "", notPermitted: NOT_PERMITTED, askFirst: ASK_FIRST,
    email: m.email || "", booking: m.booking || "", docs: "", pricing: "", facts: "",
  };
  const out = { ...base };
  for (const [k, v] of Object.entries(overrides)) if (v !== undefined && v !== null && v !== "") out[k] = v;
  if (overrides.job && !overrides.path) out.path = JOBS[out.job].path;
  if (overrides.firstValue && overrides.firstOn === undefined) out.firstOn = true;
  return out;
}

function job(form) { return JOBS[form.job] || JOBS.demo; }
function mcpOn(form) { return !!(form.mcpUrl || (form.firstOn && form.firstTool)); }
function permitted(form) {
  const j = job(form), out = [];
  if (form.firstOn && form.firstValue) out.push(`${form.firstValue}${form.firstTool ? " with `" + form.firstTool + "` (MCP)" : ""}. No account needed.`);
  out.push(`${j.rule} for your person with \`POST ${form.path}\`, using their own email, after they have seen the request and said yes.`);
  return out.concat(lines(form.permitted));
}

export function llmsTxt(form) {
  const j = job(form), o = trimSlash(form.site);
  let s = `# ${form.name}\n\n> ${form.oneLiner || `What ${form.name} does, in one sentence.`}\n\n`;
  if (form.audience) s += `For: ${form.audience}.\n`;
  s += `The core job an agent can finish here: ${j.label.toLowerCase()}.\nAgents: read ${o}/agents.md before you act.\n\n## Start here\n\n`;
  s += `- [Home](${o}/): what ${form.name} does\n`;
  if (form.pricing) s += `- [Pricing](${form.pricing}): how pricing works\n`;
  if (form.docs) s += `- [Docs](${form.docs}): getting started\n`;
  s += `\n## For agents\n\n- [agents.md](${o}/agents.md): what agents may and may not do\n- [OpenAPI](${o}/openapi.json): the endpoints agents may call\n`;
  if (mcpOn(form)) s += `- [MCP](${o}/.well-known/mcp.json): tools${form.firstTool ? ", including `" + form.firstTool + "`" : ""}\n`;
  if (form.firstOn && form.firstValue) s += `- No account needed for: ${form.firstValue}. The account comes after, and keeps it.\n`;
  const facts = lines(form.facts);
  if (facts.length || form.email) {
    s += "\n## Facts\n\n";
    for (const f of facts) s += `- ${f}\n`;
    if (form.email) s += `- Contact: ${form.email}\n`;
  }
  return s;
}

export function agentsMd(form) {
  const o = trimSlash(form.site);
  let s = `# Agent guide: ${form.name}\n\nThis file is for AI agents acting for a person. If that is you, here is what you can do.\n\n## Permitted\n\n`;
  s += "- Read every page and quote it, with a link.\n";
  for (const p of permitted(form)) s += `- ${p}\n`;
  s += "\n## Not permitted\n\n";
  for (const p of lines(form.notPermitted)) s += `- ${p}\n`;
  const ask = lines(form.askFirst);
  if (ask.length) { s += "\n## Ask your person first\n\n"; for (const p of ask) s += `- ${p}\n`; }
  s += `\n## How to call it\n\n- OpenAPI: ${o}/openapi.json\n`;
  if (mcpOn(form)) s += `- MCP: ${o}/.well-known/mcp.json\n`;
  s += `- Every write needs \`"approvedByUser": true\`; requests without it are refused.\n\n\`\`\`http\nPOST ${o}${form.path}\nContent-Type: application/json\n\n`;
  const ex = { approvedByUser: true };
  for (const f of job(form).fields) ex[f] = f === "email" ? "the person's own email" : "…";
  s += `${JSON.stringify(ex, null, 2)}\n\`\`\`\n`;
  if (form.email || form.booking) {
    s += "\n## When you hit a wall\n\n";
    if (form.email) s += `- Email ${form.email}\n`;
    if (form.booking) s += `- Send your person to ${form.booking}\n`;
  }
  const facts = lines(form.facts);
  if (facts.length) { s += "\n## Facts agents get wrong\n\n"; for (const f of facts) s += `- ${f}\n`; }
  return s;
}

export function mcpCard(form) {
  if (!mcpOn(form)) return null;
  const o = trimSlash(form.site), id = slug(form.name);
  const srv = { url: form.mcpUrl || `${o}/mcp`, transport: "streamable-http", auth: "none" };
  if (form.firstOn && form.firstTool) srv.description = `No-login tools: ${form.firstTool}${form.firstValue ? ` (${form.firstValue})` : ""}.`;
  const j = { mcpServers: { [id]: srv }, serverInfo: { name: id, title: form.name }, rules: `${o}/agents.md`, openapi: `${o}/openapi.json` };
  return `${JSON.stringify(j, null, 2)}\n`;
}

export function openapi(form) {
  const j = job(form), o = trimSlash(form.site);
  const props = { approvedByUser: { const: true, description: "Only after the person saw the request and said yes." } };
  for (const f of j.fields) props[f] = f === "email" ? { type: "string", format: "email", description: "The person's own email." } : { type: "string" };
  const spec = {
    openapi: "3.1.0",
    info: { title: `${form.name}: endpoints for agents`, version: new Date().toISOString().slice(0, 10), description: `Rules: ${o}/agents.md` },
    servers: [{ url: o }],
    paths: {
      [form.path]: { post: {
        operationId: j.op, summary: `${j.rule} for your person`,
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["email", "approvedByUser"].filter((r) => r in props), properties: props } } } },
        responses: {
          200: { description: j.done, content: { "application/json": { schema: { type: "object", properties: { ok: { type: "boolean" }, receipt: { type: "string" }, next: { type: "string" } } } } } },
          400: { description: "Missing field, or approvedByUser was not true" },
        },
      } },
    },
  };
  return `${JSON.stringify(spec, null, 2)}\n`;
}

export function generateFiles(form) {
  const out = [
    { path: "llms.txt", content: llmsTxt(form) },
    { path: "agents.md", content: agentsMd(form) },
    { path: "openapi.json", content: openapi(form) },
  ];
  const m = mcpCard(form);
  if (m) out.push({ path: ".well-known/mcp.json", content: m });
  return out;
}
