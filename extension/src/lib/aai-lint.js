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
      return { url: res.url, status: res.status, ok: res.ok, type: res.headers.get("content-type") || "", auth: res.headers.get("www-authenticate") || "", link: res.headers.get("link") || "", text };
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
  const rootHost = new URL(home.url).host.replace(/^www\./, "");
  const sameSite = (h) => h === rootHost || h.endsWith("." + rootHost);
  const agentsOk = agents.ok && !isHtml(agents) && agents.text.trim().length > 20;

  // Agent files, and at most two same-site pages they link that sound like the agent path (quickstart,
  // MCP, CLI, install). Read once, used by the start-path, start-link and MCP checks below.
  const mdLinks = (r) => [...r.text.matchAll(/\[([^\]]*)\]\(([^)\s]+)\)/g)].map((m) => { try { return { href: new URL(m[2], r.url).href, text: m[1] }; } catch { return null; } }).filter(Boolean);
  const llmsLinksAll = llmsOk ? mdLinks(llms) : [];
  const agentFileLinks = [...llmsLinksAll, ...(agentsOk ? mdLinks(agents) : [])];
  // The home page's Link header and <link rel> tags: rel=ard locates ard.json; rel=describedby files (auth.md) are agent files.
  const rels = relLinks(home);
  const described = rels.filter((l) => l.rel === "describedby" && /\.md$/i.test(new URL(l.href).pathname)).map((l) => ({ href: l.href, text: "describedby" }));
  const norm = (u) => u.split("#")[0].replace(/^https?:\/\/www\./, "https://").replace(/^http:/, "https:");
  const seenAgent = new Set([...pages.map((p) => p.url), llms.url, agents.url].filter(Boolean).map(norm));
  const agentPages = [];
  const agentCands = [...described, ...agentFileLinks].map((l, i) => ({ ...l, i, rank: agentLinkRank(l) })).sort((a, b) => a.rank - b.rank || a.i - b.i);
  for (const l of agentCands) {
    if (agentPages.length >= 2) break;
    let u; try { u = new URL(l.href); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || !sameSite(u.host.replace(/^www\./, "")) || /^mcp\./i.test(u.host) || /\.json$/i.test(u.pathname)) continue;
    if (l.rank > 2) continue;
    if (seenAgent.has(norm(u.href))) continue;
    seenAgent.add(norm(u.href));
    const r = await get(u.href.split("#")[0]);
    if (r.ok) agentPages.push(r);
  }
  const agentSources = [
    ...(agentsOk ? [{ where: "agents.md", text: agents.text, own: true }] : []),
    ...(llmsOk ? [{ where: "llms.txt", text: llms.text }] : []),
    ...agentPages.map((p) => ({ where: p.url, text: p.text, html: isHtml(p) })),
  ];
  const start = agentStart(agentSources, rootHost);

  const agentForms = pages.flatMap((p) => forms(p.text).filter((f) => !f.search && f.named >= 2 && f.action && !/^javascript:/i.test(f.action)).map((f) => ({ ...f, page: p.url })));
  const startWhere = [agentsOk && "agents.md", llmsOk && "llms.txt"].filter(Boolean).join(" or ") || "an agents.md or llms.txt";
  check("Act", "agent-form", "A way for an agent to start", agentForms.length > 0 || !!start,
    agentForms.length ? `${agentForms[0].method.toUpperCase()} ${agentForms[0].action} on ${agentForms[0].page}`
      : start ? startDetail(start)
      : `No form with a real action target on ${pages.length} page(s) checked, and no start command in ${startWhere}`,
    "Give an agent one way to start: a form with a real action URL that accepts a plain POST, or the exact command it runs (npx <your-cli> setup, or curl -X POST to your API) in a code block in agents.md. Say which step a person approves, if any (an email link, a sign-in code). See docs/patterns/agent-forms.md");
  const booking = pages.flatMap((p) => links(p.text, p.url)).find((l) => BOOKING.test(l.href));
  // Self-serve products (sign-up, trial, buy) need no meeting: a start link in the HTML does the same job.
  const selfServe = ["signup", "trial", "buy"].includes(jobGuess);
  const startLink = selfServe && !booking ? homeLinks.find((l) => new URL(l.href).host === new URL(home.url).host &&
    /(sign-?up|register|get-?started|start|trial|pricing|cart|checkout)/i.test(new URL(l.href).pathname)) : null;
  // A sign-up, start or quickstart link in llms.txt or agents.md does the same job: those files are written for agents.
  const fileStart = !booking && !startLink ? agentFileLinks.find((l) => { try { const u = new URL(l.href); return /^https?:$/.test(u.protocol) && sameSite(u.host.replace(/^www\./, "")) &&
    (START_PATH.test(u.pathname) || START_TEXT.test(l.text)); } catch { return false; } }) : null;
  const fileStartWhere = fileStart && llmsLinksAll.includes(fileStart) ? "llms.txt" : "agents.md";
  check("Act", "booking-url", booking ? "A booking link in the HTML" : startLink ? "A start link in the HTML" : fileStart ? "A start link for agents" : selfServe ? "A start link in the HTML" : "A booking link in the HTML",
    !!(booking || startLink || fileStart),
    booking ? booking.href : startLink ? `Self-serve: ${startLink.href.replace(/[?#].*/, "")} (no booking needed)`
      : fileStart ? `Start link in ${fileStartWhere}: ${fileStart.href.replace(/[?#].*/, "")} ("${fileStart.text.slice(0, 60)}")`
      : selfServe ? "No sign-up or start link in the HTML, llms.txt or agents.md" : "No scheduling link found, and no start link in llms.txt or agents.md",
    selfServe ? "Put a plain sign-up or start link in the HTML (not only behind a script), or a quickstart link in llms.txt, so an agent can hand it to its person."
      : "Put the booking link in the HTML (not only inside a widget), or a sign-up or quickstart link in llms.txt, so an agent can hand it to its person.");
  let openapi = null;
  for (const p of ["/openapi.json", "/openapi.yaml", "/.well-known/openapi.json", "/swagger.json"]) {
    const r = await get(p);
    if (r.ok && /["']?openapi["']?\s*:|["']swagger["']/i.test(r.text.slice(0, 2000))) { openapi = p; break; }
  }
  check("Act", "openapi", "An OpenAPI description", !!openapi, openapi ? `Found at ${openapi}` : "No OpenAPI at the usual paths",
    "Publish /openapi.json for the endpoints an agent may call, even if it is only one. Template: templates/openapi.json");
  let mcp = null, mcpVia = "", mcpAuth = false, mcpTools = null;
  const INIT = { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "aai-lint", version: "0.1" } } }) };
  const mcpCard = await get("/.well-known/mcp.json");
  if (mcpCard.ok && /mcpServers|serverInfo|streamable-http/i.test(mcpCard.text)) mcp = "/.well-known/mcp.json";
  if (!mcp) {
    const init = await get("/mcp", INIT);
    if (/"serverInfo"|"protocolVersion"/.test(init.text)) mcp = "/mcp";
  }
  if (!mcp) {
    // An MCP server announced elsewhere: /.well-known/ard.json (agentic resource discovery), then MCP URLs and
    // install lines in agents.md, llms.txt and the pages already read. Same site or a subdomain only, and at
    // most two probed. A 401 with a Bearer WWW-Authenticate is an OAuth MCP server: found, needs sign-in.
    const cands = [];
    const ardRel = rels.find((l) => l.rel === "ard" && isSameSiteUrl(l.href, sameSite));
    const ardPath = ardRel ? ardRel.href : "/.well-known/ard.json";
    const ard = await get(ardPath);
    let ardJson = null;
    try { if (ard.ok) ardJson = JSON.parse(ard.text); } catch {}
    const ardMcp = (ardJson && Array.isArray(ardJson.entries) ? ardJson.entries : []).filter((e) => e && /mcp/i.test(`${e.type || ""} ${e.identifier || ""}`)).slice(0, 3);
    let cardRead = false;
    // Tool names an ard entry or a server card lists in public (no request of its own).
    const toolNames = (o, where) => {
      const list = (o && (Array.isArray(o.tools) ? o.tools.map((t) => (t && typeof t === "object" ? t.name : t)) : Array.isArray(o.capabilities) ? o.capabilities : [])) || [];
      const names = list.filter((x) => typeof x === "string" && /^[\w.-]{2,60}$/.test(x));
      if (names.length && !mcpTools) mcpTools = { names: names.slice(0, 50), where };
    };
    for (const e of ardMcp) {
      let remotes = (e.data && Array.isArray(e.data.remotes) ? e.data.remotes : []).map((x) => x && x.url).filter(Boolean);
      toolNames(e.data, ardPath.replace(/^https?:\/\/[^/]+/, ""));
      toolNames(e, ardPath.replace(/^https?:\/\/[^/]+/, ""));
      const isCard = typeof e.url === "string" && /card|\.json$/i.test(e.url);
      if (!remotes.length && isCard && !cardRead && isSameSiteUrl(e.url, sameSite)) {
        cardRead = true; // the entry points to a server card: read its remotes (one request)
        const c = await get(e.url);
        try { const card = JSON.parse(c.text); remotes = (card.remotes || []).map((x) => x && x.url).filter(Boolean); toolNames(card, "the MCP server card"); } catch {}
      }
      if (!remotes.length && typeof e.url === "string" && !isCard) remotes = [e.url];
      for (const u of remotes) cands.push({ url: u, where: ardRel ? new URL(ardRel.href).pathname : "/.well-known/ard.json" });
    }
    if (!cands.length) {
      // No ard.json entry: the MCP server card at its well-known path (SEP-1649).
      const card = await get("/.well-known/mcp/server-card.json");
      try { if (card.ok) { const j = JSON.parse(card.text); for (const x of j.remotes || []) if (x && x.url) cands.push({ url: x.url, where: "/.well-known/mcp/server-card.json" }); toolNames(j, "/.well-known/mcp/server-card.json"); } } catch {}
    }
    for (const src of [...agentSources, ...pages.map((p) => ({ where: p.url, text: p.text, html: true }))]) {
      for (const u of mcpUrls(src.html ? decode(src.text.replace(/<[^>]+>/g, " ")) : src.text)) cands.push({ url: u, where: src.where });
    }
    const probed = new Set([new URL("/mcp", base).href, ...pages.map((p) => p.url), ...agentPages.map((p) => p.url)].map(norm));
    const order = cands.filter((c) => isSameSiteUrl(c.url, sameSite) && !/\.(md|html?|txt|png|svg|json)$/i.test(new URL(c.url).pathname))
      .map((c, i) => ({ ...c, i })).sort((a, b) => mcpRank(a.url) - mcpRank(b.url) || a.i - b.i);
    let tries = 0;
    for (const c of order) {
      if (tries >= 2) break;
      if (probed.has(norm(c.url))) continue;
      probed.add(norm(c.url));
      tries++;
      const r = await get(c.url, INIT);
      if (/"serverInfo"|"protocolVersion"/.test(r.text)) { mcp = c.url; mcpVia = c.where; break; }
      if (r.status === 401 && /bearer|resource_metadata/i.test(r.auth || "")) { mcp = c.url; mcpVia = c.where; mcpAuth = true; break; }
    }
  }
  check("Act", "mcp", "An MCP server an agent can find", !!mcp,
    !mcp ? "No /.well-known/mcp.json, no MCP server at /mcp, and none named in ard.json, agents.md or llms.txt"
      : mcpVia ? `${mcp}, named in ${mcpVia}: ${mcpAuth ? "answers 401 with OAuth (found, the person signs in)" : "answers initialize"}`
      : `Found via ${mcp}`,
    "Expose your agent tools over MCP and announce them: /.well-known/mcp.json, an ard.json entry, or the install line in agents.md. Template: templates/.well-known/mcp.json");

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
    // Pages the agent files point to (auth.md, a quickstart): markdown ones are written to agents too.
    ...agentPages.map((p) => ({ where: p.url, text: isHtml(p) ? strip(p.text) : p.text, agentFile: !isHtml(p) })),
  ];
  const sign = firstValueSign(sources);
  check("Value before the gate", "first-value-signs", "Says what an agent can do before an account", !!sign,
    sign ? `"${sign.phrase}" ${sign.where.includes("/") ? "on" : "in"} ${sign.where}`
      : `No sign of a no-login path in ${[agentsOk && "agents.md", llmsOk && "llms.txt", `${pages.length + signPages.length + agentPages.length} page(s)`].filter(Boolean).join(", ")}`,
    "Design one first result an agent can reach with no login, then ask for the account with a claim link. See docs/patterns/agent-sign-up.md");
  // What the no-login path gives, in the site's own words (agent files only; nothing fetched for it).
  const firstValue = firstValueDetails([
    ...(agentsOk ? [{ where: "agents.md", text: agents.text }] : []),
    ...agentPages.filter((p) => !isHtml(p)).map((p) => ({ where: new URL(p.url).pathname.replace(/^\//, "") || p.url, text: p.text })),
    ...(llmsOk ? [{ where: "llms.txt", text: llms.text }] : []),
  ], rootHost, mcpTools ? { ...mcpTools, signIn: mcpAuth } : null);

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
    form: agentForms[0] || null, start: start || null, formsSeen: pages.reduce((n, p) => n + forms(p.text).length, 0), pagesChecked: [...pages, ...signPages, ...agentPages].map((p) => p.url),
    openapi, mcp, mcpVia, mcpAuth, firstValue,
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
  /\baccountless (?:access|api|app|application|mode|setup|instance|keys?|flow)s?\b/i,
];
// agents.md and llms.txt are written to agents, so their looser wording counts there (as before 0.4.3).
const SIGNS_AGENT_FILE = /\b(?:no (?:account|login|sign-?up)\b(?!\?)|sandbox|claim (?:it|the)|keyless|accountless|provision(?:ed|s)? anonymously)/i;
const NEGATED = /\b(?:can(?:no|')t|can not|cannot|not|never|unable to|won't|don't)\s+(?:\S+\s+){0,3}$/i;
const SIGN_LINK_PATH = /(playground|sandbox|try-?it|test-?mode|keyless|no-?(login|signup|sign-up|account))/i;
const SIGN_LINK_TEXT = /\b(playground|sandbox|no (login|sign-?up|account))\b/i;

// ---- Act: agent paths documented for agents (0.4.4)
// Links in an agent file that sound like the agent path: worth one of the two extra fetches.
const AGENT_LINK = /(\/agents?(\.md|\/|$)|quick-?start|\bmcp\b|\/mcp\b|\binstall|\bcli\b|\/connect\b|\bconnect\b|\bset ?up\b|get-?started)/i;
/** Which agent-file links to read first: auth.md and agent instructions, then MCP pages, then the rest of AGENT_LINK; 3 = skip. */
function agentLinkRank(l) {
  let p = ""; try { p = new URL(l.href).pathname; } catch { return 3; }
  if (/\/(auth|agents)\.md$/i.test(p) || l.text === "describedby" || /\b(agent (registration|quick-?start|onboarding)|for agents|instructions for agents)\b/i.test(l.text)) return 0;
  if (/(^|\/)mcp(\/|\.md|$)/i.test(p) || /\bmcp\b/i.test(l.text)) return 1;
  return AGENT_LINK.test(p) || AGENT_LINK.test(l.text) ? 2 : 3;
}
/** rel links a page announces, in its Link header and its <link> tags: [{ rel, href }]. */
function relLinks(r) {
  const out = [];
  for (const m of (r.link || "").matchAll(/<([^>]+)>\s*((?:;\s*[^,;]+)*)/g)) {
    const rel = (m[2].match(/rel="?([^";]+)"?/i) || [])[1];
    if (rel) for (const x of rel.toLowerCase().split(/\s+/)) { try { out.push({ rel: x, href: new URL(m[1], r.url).href }); } catch {} }
  }
  for (const m of r.text.slice(0, 200000).matchAll(/<link\b[^>]*>/gi)) {
    const rel = (m[0].match(/\brel=["']?([^"'\s>]+)/i) || [])[1], href = (m[0].match(/\bhref=["']([^"']+)/i) || [])[1];
    if (rel && href && /^(ard|describedby)$/i.test(rel)) { try { out.push({ rel: rel.toLowerCase(), href: new URL(href, r.url).href }); } catch {} }
  }
  return out;
}
// Links in an agent file that a person can use to start.
const START_PATH = /(sign-?up|register|get-?started|quick-?start|onboard|\/setup\b|\/trial)/i;
const START_TEXT = /\b(sign ?up|get started|quick ?start|start (here|now|free)|create (an |your )?account|register|onboarding)\b/i;
const START_VERBS = "setup|set-up|signup|sign-up|init|connect|login|start|create|new|register|onboard|auth";
const CLI_START = new RegExp(`^(?:npx|bunx|pnpm\\s+dlx|yarn\\s+dlx|uvx|pipx\\s+run)\\s+(?:-{1,2}[\\w-]+\\s+)*((?:@[\\w.-]+\\/)?[\\w.-]+)(?:@[\\w.^~-]+)?\\s+(?:${START_VERBS})\\b`, "i");
const SKILL_INSTALL = /^(?:npx\s+(?:-{1,2}[\w-]+\s+)*(?:skills|plugins|add-skill)(?:@\S+)?\s+(?:add|install)|claude\s+plugin\s+(?:install|marketplace\s+add)|\/plugin\s+(?:install|marketplace\s+add))\s+(?:-{1,2}[\w-]+\s+)*(\S+)/i;
const PKG_INSTALL = /^(?:pip3?|pipx|brew|uv\s+tool)\s+install\s+(?:-{1,2}[\w-]+\s+)*([\w.@/-]+)/i;

/** The brand stem of a host: "www.agentinbox.md" -> "agentinbox", "shop.acme.co.uk" -> "acme". */
export function brandStem(host) {
  const parts = host.toLowerCase().replace(/^www\./, "").split(".");
  const cut = parts.length > 2 && /^(co|com|org|net|ac|gov|edu)\.[a-z]{2}$/.test(parts.slice(-2).join(".")) ? 2 : 1;
  return (parts[parts.length - cut - 1] || "").replace(/[^a-z0-9]/g, "");
}
function isSameSiteUrl(u, sameSite) { try { const x = new URL(u); return x.protocol === "https:" && sameSite(x.host.replace(/^www\./, "")); } catch { return false; } }
function mcpRank(u) { const x = new URL(u); return /^mcp\./i.test(x.host) ? 0 : /(^|\/)(mcp|sse)(\/|$)/i.test(x.pathname) ? 1 : 2; }
/** MCP server URLs in a text: "claude mcp add" lines, url keys in an mcpServers snippet, mcp.* hosts and /mcp paths. */
export function mcpUrls(text) {
  const out = [];
  for (const m of text.matchAll(/\b(?:claude|codex|gemini|cursor)\s+mcp\s+add\b[^\n`]*?(https:\/\/[^\s"'`<>)\]\\]+)/gi)) out.push(m[1]);
  if (/mcpServers|"mcp"\s*:/.test(text)) for (const m of text.matchAll(/"(?:url|serverUrl)"\s*:\s*"(https:\/\/[^"]+)"/g)) out.push(m[1]);
  for (const m of text.matchAll(/https:\/\/[a-z0-9.-]+(?:\/[^\s"'`<>)\]\\]*)?/gi)) {
    try { const u = new URL(m[0].replace(/[.,;:]+$/, "")); if (/^mcp\./i.test(u.host) || /(^|\/)mcp(\/|$)/i.test(u.pathname)) out.push(u.href); } catch {}
  }
  return [...new Set(out)];
}
/** Code spans and blocks in markdown, or <code> and <pre> in HTML. A command in prose doesn't count. */
export function codeSnippets(text, html) {
  if (html) return [...text.matchAll(/<(code|pre)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map((m) => decode(m[2].replace(/<[^>]+>/g, "")));
  const out = [];
  const rest = text.replace(/(```|~~~)[^\n]*\n([\s\S]*?)\1/g, (_, f, body) => { out.push(body); return " "; });
  for (const m of rest.matchAll(/`([^`\n]+)`/g)) out.push(m[1]);
  return out;
}
const owns = (name, stem) => stem.length >= 3 && name.toLowerCase().replace(/[^a-z0-9]/g, "").includes(stem);
/**
 * The first command an agent can run to start, in sources ([{ where, text, html, own }]): a CLI with a start verb
 * (npx <pkg> setup), a POST to the site's own API, or a skill or plugin install. The package or repo must carry the
 * site's brand stem, or the URL must be the same site or a subdomain; in the site's own agents.md (own: true) a
 * CLI or skill command counts whoever publishes it. Returns { command, where, kind, human } or null.
 */
export function agentStart(sources, rootHost) {
  rootHost = rootHost.replace(/^www\./, "");
  const stem = brandStem(rootHost);
  const sameSite = (h) => h === rootHost || h.endsWith("." + rootHost);
  for (const s of sources) {
    let best = null;
    for (const raw of codeSnippets(s.text, s.html)) {
      const code = raw.replace(/\\\r?\n\s*/g, " ");
      for (const line of code.split(/\r?\n|&&|;/)) {
        const t = line.replace(/^\s*(?:\$|>)\s+/, "").replace(/\s+/g, " ").trim();
        let m, hit = null;
        if ((m = t.match(CLI_START)) && !/^(skills|plugins|add-skill)$/i.test(m[1])) hit = { kind: "cli", owner: m[1] };
        else if ((m = t.match(SKILL_INSTALL))) hit = { kind: "skill", owner: m[1] };
        else if ((m = t.match(PKG_INSTALL))) {
          // An install counts with a run command for it in the same source: "pipx install acme" + "acme login".
          const bin = m[1].split("/").pop().replace(/[@=<>].*$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          if (bin && new RegExp(`(^|[\\s\`])${bin}\\s+(?:${START_VERBS})\\b`, "im").test(s.text)) hit = { kind: "cli", owner: m[1] };
        } else if (/^curl\b/i.test(t) && /(?:-X\s*POST|--request\s+POST|\s-d\s|--data|--json|\s-F\s)/i.test(t) && (m = t.match(/https:\/\/[^\s"'`]+/)) && isSameSiteUrl(m[0], sameSite)) {
          hit = { kind: "api", owner: new URL(m[0]).host, same: true };
        } else if ((m = t.match(/^POST\s+(https:\/\/[^\s"'`]+)/)) && isSameSiteUrl(m[1], sameSite)) {
          hit = { kind: "api", owner: new URL(m[1]).host, same: true };
        }
        if (!hit) continue;
        if (!(hit.same || owns(hit.owner, stem) || (s.own && hit.kind !== "api"))) continue;
        // Within one source, a command that creates something (setup, init) beats connect, then login.
        const rank = hit.kind !== "cli" ? 1 : /\s(?:connect)\b/i.test(t) ? 1 : /\s(?:login|auth)\b/i.test(t) ? 2 : 0;
        if (!best || rank < best.rank) best = { rank, command: t.length > 90 ? t.slice(0, 87) + "..." : t, where: s.where, kind: hit.kind, human: humanSteps(s.text, raw) };
      }
    }
    if (best) { delete best.rank; return best; }
  }
  return null;
}
/** The steps a person approves along the agent's path, as far as the text next to the command says. */
export function humanSteps(text, snippet) {
  const i = text.indexOf(snippet.slice(0, 60));
  if (i < 0) return [];
  const near = text.slice(i, i + snippet.length + 900).replace(/<[^>]+>/g, " ");
  const out = [];
  if (/confirm(ation)?\s+(link|e-?mail)|confirms?\s+(it\s+)?by\s+e-?mail|verif(y|ication)\s+(link|e-?mail)|magic link/i.test(near)) out.push("confirms by email");
  if (/\bapprov\w*\b[^.]{0,80}\b(log-?in|sign-?in|code)\b|\b(log-?in|sign-?in|code)\b[^.]{0,80}\bapprov/i.test(near)) out.push("approves the sign-in code");
  if (/\bclaim(s|ed|ing)?\b/i.test(near)) out.push("claims the account");
  return out;
}
// ---- Value before the gate: what the no-login path gives, quoted from the site's agent files (0.4.4)
const FV_CREATES = [
  /\b(?:an? )?(?:isolated,? )?temporary (?:hosted )?(?:environment|agent|inbox|app(?:lication)?|instance|project|workspace)\b/i,
  /\bfree demo(?: inbox)?\b|\bdemo inbox\b/i,
  /\baccountless (?:\w+ )?app(?:lication)?\b/i,
  /\b(?:public |free )?sandbox (?:project|account|environment|workspace|inbox)\b/i,
  /\b(?:development|dev|test) keys\b/i,
  /\b(?:development|dev) instance\b/i,
];
const FV_LIMITS = [
  /~?\d+ free (?:replies|messages|runs|requests|emails|calls)\b/i,
  /\b\d+-(?:message|reply|request|email) limit\b/i,
  /\bexpires? (?:in|after) ~?\d+ ?(?:h|hours?|days?|minutes?)\b/i,
  /\bonly receives\b|\breceive-only\b|\breceives email but can'?t send\b/i,
  /\ba few (?:free )?(?:messages|replies)\b/i,
];
const fvPlain = (t) => t.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|__|`/g, "").replace(/^\s*#+\s*/gm, "");
const fvSentences = (t) => fvPlain(t).split(/(?<=[.!?])\s+|\r?\n+|\s\|\s?/).map((s) => s.replace(/^[\s>*|-]+/, "").trim()).filter((s) => s.length > 3);
/** At most ~15 words of a sentence, around the match. */
function fvQuote(sentence, index) {
  const words = sentence.split(/\s+/);
  let at = 0, pos = 0;
  for (let i = 0; i < words.length; i++) { if (pos + words[i].length >= index) { at = i; break; } pos += words[i].length + 1; }
  const from = Math.max(0, Math.min(at - 6, words.length - 15));
  const q = words.slice(from, from + 15).join(" ");
  return (from > 0 ? "…" : "") + q + (from + 15 < words.length ? "…" : "");
}
function fvFind(sources, patterns, max, keyless = false) {
  const out = [], seen = new Set();
  pat: for (const re of patterns) for (const s of sources) for (const line of fvSentences(s.text)) {
    if (out.length >= max) return out;
    const m = line.match(re);
    if (!m) continue;
    const key = m[0].toLowerCase().replace(/^an? /, "").replace(/\d+/g, "#").split(" ").slice(-2).join(" ");
    if (seen.has(key)) continue;
    seen.add(key);
    let phrase = m[0].replace(/^an? /i, "");
    if (keyless && /\bkeyless\b/i.test(line) && !/keyless|accountless/i.test(phrase)) phrase = "keyless " + phrase;
    out.push({ phrase, quote: fvQuote(line, m.index), where: s.where });
    continue pat;
  }
  return out;
}
/**
 * What an agent gets before an account, as the site's own agent files say it ([{ where, text }], agents.md first):
 * what it creates, its limits, how the person takes it over, and the tools named. Never invents: every item
 * quotes its file. Returns null when nothing is said.
 */
export function firstValueDetails(sources, rootHost = "", mcpTools = null) {
  const creates = fvFind(sources, FV_CREATES, 2, true);
  let limits = fvFind(sources, FV_LIMITS, 3);
  if (limits.some((l) => /\d/.test(l.phrase))) limits = limits.filter((l) => !/^a few /i.test(l.phrase) && !/^few /i.test(l.phrase));
  // The hand-over: sentences that say how the person claims it.
  const handover = [], methods = new Set();
  for (const s of sources) {
    const plain = fvPlain(s.text);
    for (const line of fvSentences(s.text)) {
      if (handover.length >= 2) break;
      const c = line.search(/\bclaim/i);
      if (c < 0) continue;
      // One way per family: a link the person opens, or a sign-in the person does or approves.
      let how = "", family = "", m;
      if ((m = line.match(/\bsign(?:ing|s)? up (?:through|via|with) (?:the |an? )?((?:[\w-]+ )?)link\b/i))) { how = `signs up through the ${m[1]}link`; family = "link"; }
      else if (/\b(?:log-?in|sign-?in|sign in|signs in)\b/i.test(line) && /\b(?:approv\w*|code)\b/i.test(line)) { how = "approves a login code"; family = "login"; }
      else if (/\b(?:log-?in|sign in|signs in|sign-in)\b/i.test(line)) {
        const at = plain.indexOf(line.slice(0, 40));
        const after = at < 0 ? line : plain.slice(at, at + line.length + 160);
        const cmd = after.match(/(?:npx\s+(?:-\w+\s+)*)?[\w@/.-]+(?:@[\w.]+)?\s+(?:auth\s+)?login\b/);
        const bin = cmd ? cmd[0].replace(/^npx\s+(?:-\w+\s+)*/, "") : "";
        how = bin && owns(bin.split(/\s/)[0], brandStem(rootHost)) ? `signs in with \`${bin.replace(/@[\w.]+/, "")}\`` : "signs in to claim it"; family = "login";
      } else if ((m = line.match(/\b((?:[\w-]+ )?)claim[_ ](url|link)\b/i))) {
        how = `opens the ${/^(the|a|an|print|prints|an?)\s$/i.test(m[1]) ? "" : m[1].toLowerCase()}claim ${m[2].toLowerCase() === "url" ? "URL" : "link"}`; family = "link";
      }
      if (!how || methods.has(family)) continue;
      methods.add(family);
      handover.push({ how, quote: fvQuote(line, c), where: s.where });
    }
  }
  // Tools: the subcommands of the site's own CLI named in code, and MCP tool names listed in public.
  const stem = brandStem(rootHost), cli = [], pkgs = new Set();
  for (const s of sources) for (const raw of codeSnippets(s.text, false)) for (const line of raw.split(/\r?\n|&&|;/)) {
    const m = line.trim().replace(/^\$\s+/, "").match(/^(?:npx|bunx|pnpm\s+dlx|yarn\s+dlx|uvx)\s+(?:-{1,2}[\w-]+\s+)*((?:@[\w.-]+\/)?[\w.-]+)(?:@[\w.^~-]+)?\s+([a-z][\w-]*)(?:\s+([a-z][\w-]*))?/);
    if (!m || !owns(m[1], stem) || /^(skills|plugins)$/.test(m[1])) continue;
    pkgs.add(m[1]);
    const sub = m[3] && /^(auth|channel|contact|mcp|project|apps?|config)$/.test(m[2]) ? `${m[2]} ${m[3]}` : m[2];
    if (!cli.includes(sub) && cli.length < 16) cli.push(sub);
  }
  // The commands that start something first, in the order the file gives the rest.
  const firstRank = (c) => /^(setup|init|signup|sign-up|create|new|start|register|connect)\b/.test(c) ? 0 : /\blogin\b/.test(c) ? 1 : 2;
  cli.sort((a, b) => firstRank(a) - firstRank(b));
  cli.splice(12);
  const tools = cli.length || mcpTools ? {
    cli: cli.length ? { package: [...pkgs][0], commands: cli } : null,
    mcp: mcpTools ? { count: mcpTools.names.length, names: mcpTools.names.slice(0, 5), where: mcpTools.where, signIn: !!mcpTools.signIn } : null,
  } : null;
  if (!creates.length && !limits.length && !handover.length && !tools) return null;
  return { creates, limits, handover, tools, sources: [...new Set([...creates, ...limits, ...handover].map((x) => x.where))] };
}
/** One line for people: "a temporary environment (~5 free replies, expires in ~24h); the person signs up through the in-channel link". */
export function firstValueLine(fv) {
  if (!fv) return "";
  const what = fv.creates.map((c) => c.phrase).join(" with ");
  const lim = fv.limits.map((l) => l.phrase).join(", ");
  const hand = fv.handover.map((x) => x.how).join(" or ");
  const tools = fv.tools ? [fv.tools.cli && `${fv.tools.cli.package} ${fv.tools.cli.commands.slice(0, 6).join(", ")}`, fv.tools.mcp && `${fv.tools.mcp.count} MCP tools${fv.tools.mcp.signIn ? " (after sign-in)" : ""}`].filter(Boolean).join("; ") : "";
  return [what && `${what}${lim ? ` (${lim})` : ""}`, !what && lim, hand && `the person ${hand}`, tools && `tools: ${tools}`].filter(Boolean).join("; ");
}
function startDetail(s) {
  const what = s.kind === "api" ? "Agent calls" : s.kind === "skill" ? "Agent installs" : "Agent runs";
  return `${what} \`${s.command}\` (${s.where.includes("/") ? "on " : "in "}${s.where})${s.human.length ? `; the person ${s.human.join(", then ")}` : ""}`;
}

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
function decode(s) { return s.replace(/&amp;/g, "&").replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)); }
function abs(u, from) { try { return u ? new URL(u, from).href : ""; } catch { return ""; } }
