/**
 * Optional: connect AAI Lens to the AAI dashboard, the open-source app that manages
 * a site's agent flows (`npx @gtmagentcy/aai serve`, http://localhost:4319 by default).
 *
 * Nothing here runs unless the person clicks a button in the Connect dialog. Every
 * call goes to the dashboard address they set (their own machine by default), with
 * no account, no token and no cookies. What each call sends:
 *
 *   ping       GET  /api/config                          nothing
 *   sendSite   POST /api/lint   { url }                  the page URL
 *   startFlow  POST /api/flows  { template, site }       a template key and the site name
 *   funnel     GET  /api/funnel?site=<site>&days=30      the site name
 *
 * These are the dashboard's existing routes (aai/cli/serve.mjs); nothing new is
 * needed on its side.
 */
export const DEFAULT_DASHBOARD = "http://localhost:4319";

export const FLOW_TEMPLATES = [
  { key: "saas", label: "Self-serve sign-up" },
  { key: "demo", label: "Question to booked demo" },
  { key: "shop", label: "Search to checkout" },
];

export function normalizeBase(input) {
  const raw = String(input || "").trim() || DEFAULT_DASHBOARD;
  if (/^[a-z][\w+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) throw new Error("The dashboard address must start with http:// or https://");
  const u = new URL(/^https?:\/\//i.test(raw) ? raw : `http://${raw}`);
  if (!/^https?:$/.test(u.protocol)) throw new Error("The dashboard address must start with http:// or https://");
  return u.origin;
}

export function isLoopback(base) {
  const h = new URL(base).hostname;
  return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h.endsWith(".localhost");
}

/** The site key the dashboard groups events by: the host without www. */
export const siteKey = (pageUrl) => new URL(pageUrl).hostname.replace(/^www\./, "");

async function call(base, path, { method = "GET", body, fetch: f = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await f(new URL(path, base).href, {
      method,
      credentials: "omit",
      cache: "no-store",
      headers: body ? { "content-type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const text = await res.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* not JSON */ }
    if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
    return data;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("The dashboard didn't answer in time.");
    if (/Failed to fetch|fetch failed|ECONNREFUSED|NetworkError/i.test(String(e.message))) {
      throw new Error("Nothing is answering at that address. Start the dashboard with: npx @gtmagentcy/aai serve");
    }
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function ping(base, opts) {
  const data = await call(base, "/api/config", opts);
  if (!data || !("data" in data || "canSave" in data)) throw new Error("Something answered, but it isn't the AAI dashboard.");
  return data;
}

export async function sendSite(base, pageUrl, opts) {
  const report = await call(base, "/api/lint", { ...opts, method: "POST", body: { url: pageUrl }, timeoutMs: 90000 });
  return { total: report?.estimate?.total, band: report?.estimate?.band, url: report?.url };
}

export async function startFlow(base, template, pageUrl, opts) {
  if (!FLOW_TEMPLATES.some((t) => t.key === template)) throw new Error(`Unknown flow template: ${template}`);
  const flow = await call(base, "/api/flows", { ...opts, method: "POST", body: { template, site: siteKey(pageUrl) } });
  return { id: flow?.id, name: flow?.name, nodes: flow?.nodes?.length ?? 0 };
}

export async function funnel(base, pageUrl, opts) {
  const site = siteKey(pageUrl);
  const f = await call(base, `/api/funnel?site=${encodeURIComponent(site)}&days=30`, opts);
  return { site, journeys: f?.journeys ?? 0, acted: f?.metrics?.acted ?? 0, firstValue: f?.metrics?.firstValue ?? 0 };
}

/** The hosted AAI MCP server: no install, no account. Offered as a command to copy. */
export const HOSTED_MCP = "https://gtmagentcy.com/api/aai/mcp";
export const CLAUDE_MCP_COMMAND = `claude mcp add --transport http aai ${HOSTED_MCP}`;
