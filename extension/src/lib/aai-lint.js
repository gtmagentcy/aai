/**
 * The AAI lint as a module: lint(url) -> { url, checked, meta, checks, passed, total, estimate }.
 * Reads public pages only (about a dozen requests). Used by the CLI, the local app and the hosted
 * MCP server, which passes its own `fetch` (one that refuses private addresses).
 */
const UA_DEFAULT = "aai-lint/0.4 (+https://github.com/gtmagentcy/aai)";

export async function lint(target, { fetch: fetchImpl = globalThis.fetch, userAgent } = {}) {
  const base = new URL(/^https?:\/\//.test(target) ? target : `https://${target}`);
  const UA = userAgent || UA_DEFAULT;
  const AI_BOTS = ["GPTBot", "ClaudeBot", "PerplexityBot", "Google-Extended", "OAI-SearchBot"];
  const BOOKING = /(calendly\.com|cal\.com|calendar\.app\.google|savvycal\.com|meetings\.hubspot\.com|zcal\.co|tidycal\.com|chilipiper\.com)/i;

  async function get(path, { method = "GET", headers = {}, body } = {}) {
    const url = new URL(path, base);
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 10000);
      const res = await fetchImpl(url, { method, headers: { "user-agent": UA, ...headers }, body, redirect: "follow", signal: ctl.signal });
      clearTimeout(t);
      const text = (await res.text()).slice(0, 2_000_000);
      return { url: res.url, status: res.status, ok: res.ok, type: res.headers.get("content-type") || "", link: res.headers.get("link") || "", text };
    } catch (e) {
      return { url: url.href, status: 0, ok: false, type: "", text: "", error: e.name === "AbortError" ? "timeout" : e.message };
    }
  }
  const isHtml = (r) => /<html|<!doctype html/i.test(r.text.slice(0, 600));
  const strip = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  function links(html, from) {
    const out = [];
    for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
      try { out.push({ href: new URL(m[1], from).href, text: strip(m[2]).slice(0, 80) }); } catch {}
    }
    return out;
  }
  function forms(html) {
    return [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/gi)].map((m) => {
      const attrs = m[1];
      const action = (attrs.match(/\baction=["']([^"']*)["']/i) || [])[1];
      const method = ((attrs.match(/\bmethod=["']([^"']*)["']/i) || [])[1] || "get").toLowerCase();
      const named = (m[2].match(/<(input|select|textarea)\b[^>]*\bname=/gi) || []).length;
      const search = /type=["']search|name=["'](q|s|query|search)["']/i.test(m[2]);
      return { action, method, named, search };
    });
  }
  function robotsBlocks(txt, bot) {
    // Returns true if the robots.txt disallows "/" for this bot (or for * with no bot-specific group).
    const groups = [];
    let cur = null;
    for (const raw of txt.split(/\r?\n/)) {
      const line = raw.replace(/#.*/, "").trim();
      const m = line.match(/^(user-agent|disallow|allow)\s*:\s*(.*)$/i);
      if (!m) continue;
      const k = m[1].toLowerCase(), v = m[2].trim();
      if (k === "user-agent") { if (!cur || cur.rules.length) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); }
      else if (cur) cur.rules.push([k, v]);
    }
    const g = groups.find((x) => x.agents.includes(bot.toLowerCase())) || groups.find((x) => x.agents.includes("*"));
    if (!g) return false;
    const root = g.rules.filter(([, v]) => v === "/");
    return root.some(([k]) => k === "disallow") && !root.some(([k]) => k === "allow");
  }

  const checks = [];
  function check(dim, id, label, pass, detail, fix) { checks.push({ dim, id, label, pass: !!pass, detail, fix: pass ? undefined : fix }); }

  const home = await get(base.href);
  if (!home.ok) throw new Error(`Could not fetch ${base.href}: ${home.error || "HTTP " + home.status}`);
  const robots = await get("/robots.txt");
  const llms = await get("/llms.txt");
  const agents = await get("/agents.md");
  // Sitemaps declared in robots.txt (the standard place), then the default path.
  const declared = robots.ok ? [...robots.text.matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((m) => m[1]) : [];
  let sitemap = { ok: false, text: "" }, sitemapPath = "";
  for (const u of [...declared.slice(0, 3), "/sitemap.xml"]) {
    const r = await get(u);
    if (r.ok && /<urlset|<sitemapindex/i.test(r.text)) { sitemap = r; sitemapPath = u.startsWith("/") ? u : new URL(u).pathname; break; }
  }

  // ---- Discover
  const text = strip(home.text);
  check("Discover", "html-content", "Content is in the HTML", text.length > 400,
    `${text.length} characters of text without running JavaScript`, "Render the page server-side so an agent can read it without a browser.");
  const blocked = robots.ok ? AI_BOTS.filter((b) => robotsBlocks(robots.text, b)) : [];
  check("Discover", "ai-crawlers", "AI crawlers are allowed", blocked.length === 0,
    blocked.length ? `robots.txt blocks ${blocked.join(", ")}` : "No AI crawler is blocked from /", "Remove the Disallow: / rules for the AI user agents you want to be found by.");
  const llmsOk = llms.ok && !isHtml(llms) && llms.text.trim().length > 50;
  check("Discover", "llms-txt", "llms.txt", llmsOk, llmsOk ? `${llms.text.length} bytes at /llms.txt` : "No llms.txt at /llms.txt",
    "Publish /llms.txt: what you do, for whom, and the links an agent should read first. Template: templates/llms.txt");
  check("Discover", "structured-data", "Structured data", /application\/ld\+json/i.test(home.text),
    /application\/ld\+json/i.test(home.text) ? "JSON-LD on the home page" : "No JSON-LD on the home page", "Add Organization (and Product or Service) JSON-LD to the home page.");
  check("Discover", "sitemap", "Sitemap", !!sitemapPath, sitemapPath ? (declared.length ? `${sitemapPath} (from robots.txt)` : sitemapPath) : declared.length ? "The sitemap robots.txt points to doesn't load" : "No sitemap in robots.txt and none at /sitemap.xml",
    "Publish /sitemap.xml, or list it in robots.txt with a Sitemap: line.");

  // The core job, as far as the home page says
  const jobGuess = /book a demo|request a demo|get a demo|talk to sales/i.test(text) ? "demo"
    : /get a quote|request a quote|free quote/i.test(text) ? "quote"
    : /start (a |your )?(free )?trial|try (it )?free/i.test(text) ? "trial"
    : /sign up|get started|create (an |your )?account/i.test(text) ? "signup"
    : /\b(add to cart|buy now|shop now)\b/i.test(text) ? "buy" : "contact";

  // ---- Act: look at the home page plus up to 5 same-site pages that sound like the core flow
  const homeLinks = links(home.text, home.url);
  const flowLinks = homeLinks.filter((l) => new URL(l.href).host === new URL(home.url).host &&
    /(contact|demo|book|quote|sign-?up|get-?started|trial|pricing|start)/i.test(l.href + " " + l.text));
  const seen = new Set([home.url]);
  const pages = [home];
  for (const l of flowLinks) {
    if (pages.length >= 6) break;
    const u = l.href.split("#")[0];
    if (seen.has(u)) continue;
    seen.add(u);
    const r = await get(u);
    if (r.ok && isHtml(r)) pages.push(r);
  }
  const agentForms = pages.flatMap((p) => forms(p.text).filter((f) => !f.search && f.named >= 2 && f.action && !/^javascript:/i.test(f.action)).map((f) => ({ ...f, page: p.url })));
  check("Act", "agent-form", "A form an agent can submit", agentForms.length > 0,
    agentForms.length ? `${agentForms[0].method.toUpperCase()} ${agentForms[0].action} on ${agentForms[0].page}` : `No form with a real action target on ${pages.length} page(s) checked`,
    "Give your core form (demo, quote, sign-up) a real action URL that accepts a plain POST, and say so in agents.md. See docs/patterns/agent-forms.md");
  const booking = pages.flatMap((p) => links(p.text, p.url)).find((l) => BOOKING.test(l.href));
  // Self-serve products (sign-up, trial, buy) need no meeting: a start link in the HTML does the same job.
  const selfServe = ["signup", "trial", "buy"].includes(jobGuess);
  const startLink = selfServe && !booking ? homeLinks.find((l) => new URL(l.href).host === new URL(home.url).host &&
    /(sign-?up|register|get-?started|start|trial|pricing|cart|checkout)/i.test(new URL(l.href).pathname)) : null;
  check("Act", "booking-url", selfServe && !booking ? "A start link in the HTML" : "A booking link in the HTML", !!(booking || startLink),
    booking ? booking.href : startLink ? `Self-serve: ${startLink.href.replace(/[?#].*/, "")} (no booking needed)` : selfServe ? "No sign-up or start link in the HTML" : "No scheduling link found",
    selfServe ? "Put a plain sign-up or start link in the HTML (not only behind a script) so an agent can hand it to its person."
      : "Put the booking link in the HTML (not only inside a widget) so an agent can hand it to its person.");
  // ---- OpenAPI and MCP: the usual paths first, then where the site itself says they are. Those are the
  // standard announcements: the home page's Link header and <link rel> tags (RFC 8631), the API catalog
  // (RFC 9727), the protected-resource document of an MCP server (RFC 9728), and URLs in llms.txt and
  // agents.md. A URL on another site is never fetched.
  const agentsOk = agents.ok && !isHtml(agents) && agents.text.trim().length > 20;
  const rootHost = new URL(home.url).host.replace(/^www\./, "");
  const sameSite = (h) => h === rootHost || h.endsWith("." + rootHost);
  const announced = (href, from) => { try { const u = new URL(href, from); return /^https?:$/.test(u.protocol) && sameSite(u.host.replace(/^www\./, "")) ? u : null; } catch { return null; } };
  const rels = relLinks(home);
  let catalog; // fetched once, only when an earlier check came up empty
  const apiCatalog = async () => {
    if (catalog) return catalog;
    const rel = rels.find((l) => l.rel === "api-catalog");
    const r = await get(rel ? rel.href : "/.well-known/api-catalog");
    let entries = [];
    try { if (r.ok) entries = JSON.parse(r.text).linkset || []; } catch {}
    return (catalog = { where: new URL(r.url).pathname, entries: Array.isArray(entries) ? entries : [] });
  };
  const fileUrls = [agentsOk && agents, llmsOk && llms].filter(Boolean)
    .flatMap((f) => [...f.text.matchAll(/https?:\/\/[^\s)<>"'`\]]+|\]\((\/[^)\s]+)\)/g)].map((m) => ({ href: m[1] || m[0].replace(/[.,;:]+$/, ""), from: f.url, where: f === agents ? "agents.md" : "llms.txt" })));
  // Verified by reading the document, so a page that merely mentions OpenAPI doesn't count.
  const isOpenApi = (r) => r.ok && /["']?openapi["']?\s*:|["']swagger["']/i.test(r.text.slice(0, 2000));

  let openapi = null, openapiWhere = "";
  for (const p of ["/openapi.json", "/openapi.yaml", "/.well-known/openapi.json", "/swagger.json"]) {
    if (isOpenApi(await get(p))) { openapi = p; break; }
  }
  if (!openapi) {
    const tried = new Set();
    const direct = [
      ...rels.filter((l) => l.rel === "service-desc" || (l.rel === "alternate" && /openapi/i.test(l.type))).map((l) => ({ href: l.href, from: home.url, where: "service-desc link on the home page" })),
      ...fileUrls.filter((f) => /\/(openapi|swagger)[^/]*\.(json|ya?ml)$/i.test(f.href.split(/[?#]/)[0])).map((f) => ({ ...f, where: `named in ${f.where}` })),
    ];
    const fromCatalog = async () => {
      const c = await apiCatalog();
      return c.entries.flatMap((e) => (e["service-desc"] || []).map((l) => ({ href: l.href, from: home.url, where: `service-desc in ${c.where}` })));
    };
    for (const pass of [direct, null]) {
      for (const c of pass || await fromCatalog()) {
        const u = announced(c.href, c.from);
        if (!u || tried.has(u.href) || tried.size >= 3) continue;
        tried.add(u.href);
        if (isOpenApi(await get(u.href))) { openapi = u.pathname; openapiWhere = c.where; break; }
      }
      if (openapi) break;
    }
  }
  check("Act", "openapi", "An OpenAPI description", !!openapi, openapi ? `Found at ${openapi}${openapiWhere ? ` (${openapiWhere})` : ""}` : "No OpenAPI at the usual paths, and none announced in a Link header, link tag, API catalog, llms.txt or agents.md",
    "Publish /openapi.json for the endpoints an agent may call, even if it is only one, or announce it: a <link rel=\"service-desc\"> tag or Link header on the home page, or /.well-known/api-catalog (RFC 9727). Template: templates/openapi.json");

  const INIT = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "aai-lint", version: "0.1" } } }) };
  const speaksMcp = (r) => /"serverInfo"|"protocolVersion"/.test(r.text);
  let mcp = null, mcpWhere = "";
  const mcpCard = await get("/.well-known/mcp.json");
  if (mcpCard.ok && /mcpServers|serverInfo|streamable-http/i.test(mcpCard.text)) mcp = "/.well-known/mcp.json";
  if (!mcp && speaksMcp(await get("/mcp", INIT))) mcp = "/mcp";
  if (!mcp) {
    // An endpoint the site announces as MCP. A server that wants a sign-in answers the handshake with
    // 401 or 403 (it exists, it is closed to anonymous callers); that is a found server, not a missing one.
    const tried = new Set();
    const isMcpPath = (u) => /(^|\/)mcp\/?$/i.test(u.pathname);
    const resource = await get("/.well-known/oauth-protected-resource");
    let resourceUrl = "";
    try { if (resource.ok) resourceUrl = JSON.parse(resource.text).resource || ""; } catch {}
    const direct = [
      { href: resourceUrl, from: home.url, where: "named in /.well-known/oauth-protected-resource" },
      ...fileUrls.map((f) => ({ ...f, where: `named in ${f.where}` })),
    ];
    const fromCatalog = async () => {
      const c = await apiCatalog();
      return c.entries.flatMap((e) => [e.anchor, ...(e.item || []).map((l) => l.href)]).filter(Boolean).map((href) => ({ href, from: home.url, where: `listed in ${c.where}` }));
    };
    for (const pass of [direct, null]) {
      for (const c of pass || await fromCatalog()) {
        const u = c.href && announced(c.href, c.from);
        if (!u || !isMcpPath(u) || tried.has(u.href) || tried.size >= 2) continue;
        tried.add(u.href);
        const r = await get(u.href, INIT);
        if (speaksMcp(r)) { mcp = u.pathname; mcpWhere = c.where; break; }
        if (r.status === 401 || r.status === 403) { mcp = u.pathname; mcpWhere = `${c.where}; answers ${r.status} until signed in`; break; }
      }
      if (mcp) break;
    }
  }
  check("Act", "mcp", "An MCP server an agent can find", !!mcp, mcp ? `Found via ${mcp}${mcpWhere ? ` (${mcpWhere})` : ""}` : "No /.well-known/mcp.json, no MCP server at /mcp, and none announced in /.well-known/oauth-protected-resource, the API catalog, llms.txt or agents.md",
    "Expose your agent tools over MCP and point to them from /.well-known/mcp.json, or name the endpoint in agents.md or /.well-known/oauth-protected-resource. Template: templates/.well-known/mcp.json");

  // ---- Boundaries
  const hasMay = agentsOk && /(may|permitted|allowed|you can)/i.test(agents.text);
  const hasMayNot = agentsOk && /(may not|not permitted|never|do not|don't|must not)/i.test(agents.text);
  check("Boundaries", "agents-md", "agents.md with what agents may and may not do", agentsOk && hasMay && hasMayNot,
    !agentsOk ? "No agents.md at /agents.md" : hasMay && hasMayNot ? "Says what is permitted and what is not" : "agents.md found, but it doesn't list both permitted and not-permitted actions",
    "Publish /agents.md with a Permitted and a Not permitted list, and how to reach a person. Template: templates/agents.md");
  const allLinks = pages.flatMap((p) => links(p.text, p.url));
  const human = allLinks.find((l) => /^mailto:|^tel:/i.test(l.href))
    || allLinks.find((l) => { try { const u = new URL(l.href); return sameSite(u.host.replace(/^www\./, "")) &&
      (/\/(contact|support|help|sales|talk-to-sales|contact-sales|customer-service)(\b|\/|$)/i.test(u.pathname) || /^(help|support|contact)\./i.test(u.host)); } catch { return false; } });
  check("Boundaries", "human-route", "A route to a person", !!human, human ? human.href.replace(/\?.*/, "") : "No email, phone, contact, support or help link",
    "Link an email address, a contact page or a help centre in the HTML, so an agent that hits a wall can hand over to a person.");

  // ---- Value before the gate (signs only, 0 points; the real test is a walk-through)
  // Looks in agents.md, llms.txt, the pages already read, and at most two more same-site pages whose
  // link sounds like a way in without an account (a playground, a sandbox, test mode).
  const signPages = [];
  const seenSign = new Set(pages.map((p) => p.url.split("#")[0]));
  const llmsLinks = llmsOk ? [...llms.text.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)].map((m) => { try { return { href: new URL(m[2], llms.url).href, text: m[1] }; } catch { return null; } }).filter(Boolean) : [];
  for (const l of [...llmsLinks, ...homeLinks]) {
    if (signPages.length >= 2) break;
    let u; try { u = new URL(l.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.host.replace(/^www\./, ""))) continue;
    if (!SIGN_LINK_PATH.test(u.pathname) && !SIGN_LINK_TEXT.test(l.text)) continue;
    const href = u.href.split("#")[0];
    if (seenSign.has(href)) continue;
    seenSign.add(href);
    const r = await get(href);
    if (r.ok) signPages.push(r);
  }
  const sources = [
    ...(agentsOk ? [{ where: "agents.md", text: agents.text, agentFile: true }] : []),
    ...(llmsOk ? [{ where: "llms.txt", text: llms.text, agentFile: true }] : []),
    ...[...pages, ...signPages].map((p) => ({ where: p.url, text: isHtml(p) ? strip(p.text) : p.text })),
  ];
  const sign = firstValueSign(sources);
  check("Value before the gate", "first-value-signs", "Says what an agent can do before an account", !!sign,
    sign ? `"${sign.phrase}" ${sign.where.includes("/") ? "on" : "in"} ${sign.where}`
      : `No sign of a no-login path in ${[agentsOk && "agents.md", llmsOk && "llms.txt", `${pages.length + signPages.length} page(s)`].filter(Boolean).join(", ")}`,
    "Design one first result an agent can reach with no login, then ask for the account with a claim link. See docs/patterns/agent-sign-up.md");

  // ---- Trust
  check("Trust", "https", "HTTPS", new URL(home.url).protocol === "https:", new URL(home.url).protocol, "Serve the site over HTTPS.");
  check("Trust", "page-weight", "Cheap to read", home.text.length < 1_500_000, `${Math.round(home.text.length / 1024)} KB of HTML`, "Keep the HTML of key pages under ~1.5 MB.");


  // ---- what the app needs to draw the site and pre-fill the builder
  const pick = (re, h = home.text) => { const m = h.match(re); return m ? decode(m[1].trim()) : ""; };
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const siteName = pick(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']+)/i) || title.split(/\s[|\-—–·:]\s/)[0];
  const description = pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i) || pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)/i);
  const ogImage = abs(pick(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i), home.url);
  const icon = abs(pick(/<link[^>]+rel=["'][^"']*icon[^"']*["'][^>]+href=["']([^"']+)/i) || "/favicon.ico", home.url);
  const email = (allLinks.find((l) => /^mailto:/i.test(l.href)) || {}).href?.replace(/^mailto:/i, "").replace(/\?.*/, "") || "";
  const meta = {
    host: new URL(home.url).host, title, siteName: siteName || new URL(home.url).host, description, ogImage, icon, email,
    booking: booking ? booking.href : "", jobGuess,
    llms: llmsOk ? llms.text.slice(0, 4000) : "", agents: agentsOk ? agents.text.slice(0, 6000) : "",
    form: agentForms[0] || null, formsSeen: pages.reduce((n, p) => n + forms(p.text).length, 0), pagesChecked: [...pages, ...signPages].map((p) => p.url),
    openapi, mcp,
  };
  const passed = checks.filter((c) => c.pass).length;
  return { url: home.url, checked: new Date().toISOString(), meta, checks, passed, total: checks.length, estimate: estimate(checks) };
}

// Points per check for the public 75 (SPEC.md section 3). An estimate from the lint, not the AAI score.
const POINTS = {
  "html-content": 4, "ai-crawlers": 4, "llms-txt": 4, "structured-data": 4, sitemap: 4,
  "agent-form": 9, "booking-url": 6, openapi: 7.5, mcp: 7.5,
  "agents-md": 9, "human-route": 6,
  https: 5, "page-weight": 5,
};
export const DIMENSIONS = [
  { id: "Discover", points: 20 }, { id: "Act", points: 30 }, { id: "Value before the gate", points: 25 },
  { id: "Boundaries", points: 15 }, { id: "Trust", points: 10 },
];
// Signs of a first result before an account. Conservative on purpose: "free trial", "sign up free",
// "no credit card required" and "No account? Sign up" are the gate, not a way past it, so they never count.
const SIGNS = [
  /\bno[- ](?:account|login|log-?in|sign-?up|registration|api key)s?(?: is| are)? (?:needed|required|necessary)\b/i,
  /\bwithout (?:an? |any )?(?:account|login|log-?in|signing up|sign-?up|registering|registration|api key|creating an account)\b/i,
  /\bno-(?:login|signup|sign-up|account)\b/i,
  /\bkeyless (?:access|api|requests?|calls?|endpoints?|mode|tier)\b/i,
  /\b(?:public|open|interactive|online|live) (?:sandbox|playground)\b/i,
  /\btry (?:it|this|them) (?:in|on) (?:the|our|a) (?:sandbox|playground)\b/i,
  /\bclaim (?:link|url)\b/i,
];
// agents.md and llms.txt are written to agents, so their looser wording counts there (as before 0.4.3).
const SIGNS_AGENT_FILE = /\b(?:no (?:account|login|sign-?up)\b(?!\?)|sandbox|claim (?:it|the))/i;
const NEGATED = /\b(?:can(?:no|')t|can not|cannot|not|never|unable to|won't|don't)\s+(?:\S+\s+){0,3}$/i;
const SIGN_LINK_PATH = /(playground|sandbox|try-?it|test-?mode|keyless|no-?(login|signup|sign-up|account))/i;
const SIGN_LINK_TEXT = /\b(playground|sandbox|no (login|sign-?up|account))\b/i;

/** The first sign in sources ([{ where, text, agentFile }]) of a result an agent can reach before an account. */
export function firstValueSign(sources) {
  for (const s of sources) {
    const text = s.text.replace(/(?:https?:\/\/|\]\(\/)[^\s)]*/g, " "); // words in links are not claims
    for (const re of s.agentFile ? [...SIGNS, SIGNS_AGENT_FILE] : SIGNS) {
      for (const m of text.matchAll(new RegExp(re.source, "gi"))) {
        if (NEGATED.test(text.slice(Math.max(0, m.index - 40), m.index))) continue;
        return { phrase: m[0].replace(/\s+/g, " ").trim(), where: s.where };
      }
    }
  }
  return null;
}

export function estimate(checks) {
  const by = {};
  for (const d of DIMENSIONS) by[d.id] = { got: 0, of: d.id === "Value before the gate" ? 0 : d.points, untested: d.id === "Value before the gate" };
  by["Value before the gate"].signs = checks.some((c) => c.id === "first-value-signs" && c.pass);
  for (const c of checks) if (POINTS[c.id] && c.pass) by[c.dim].got += POINTS[c.id];
  let total = Object.values(by).reduce((a, b) => a + b.got, 0);
  const capped = checks.some((c) => c.id === "ai-crawlers" && !c.pass);
  if (capped) total = Math.min(total, 10);
  total = Math.round(total);
  const band = total >= 90 ? "Designed" : total >= 70 ? "Operable" : total >= 40 ? "Readable" : "Closed";
  return { total, of: 75, capped, band, by };
}
/** The `Link` header (RFC 8288) and the `<link>` tags of a fetched page, as [{ rel, href, type }], one per relation. */
function relLinks(res) {
  const out = [];
  const add = (href, rel, type) => { for (const r of (rel || "").toLowerCase().split(/\s+/).filter(Boolean)) out.push({ rel: r, href: decode(href), type: type || "" }); };
  for (const m of res.link.matchAll(/<([^>]*)>([^,]*(?:"[^"]*"[^,]*)*)/g)) {
    add(m[1], (m[2].match(/;\s*rel=(?:"([^"]*)"|([^\s;,]+))/i) || []).slice(1).find(Boolean), (m[2].match(/;\s*type=(?:"([^"]*)"|([^\s;,]+))/i) || []).slice(1).find(Boolean));
  }
  for (const m of res.text.matchAll(/<link\b[^>]*>/gi)) {
    const attr = (n) => (m[0].match(new RegExp(`\\b${n}=(?:"([^"]*)"|'([^']*)')`, "i")) || []).slice(1).find((v) => v != null);
    if (attr("rel") && attr("href")) add(attr("href"), attr("rel"), attr("type"));
  }
  return out;
}
function decode(s) { return s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)); }
function abs(u, from) { try { return u ? new URL(u, from).href : ""; } catch { return ""; } }
