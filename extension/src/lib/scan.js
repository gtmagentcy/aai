/**
 * One scan, independent of where it runs.
 *
 * The service worker calls this with the rendered DOM it collected from the tab
 * and the browser's fetch; the Node test harness calls it with a DOM collected
 * over CDP and Node's fetch. Same code, same numbers.
 */
import { lint } from "./aai-lint.js";
import { aaiView } from "./aai.js";
import { seoChecks } from "./checks-seo.js";
import { seoScore, seoPointsAtStake } from "./seo-score.js";
import { parseRobots, NO_ROBOTS } from "./robots.js";
import { makeFetcher } from "./fetcher.js";
import { verdict } from "./verdict.js";
import { BRAND } from "../brand.js";

/** Files the lint will ask for; fetched in parallel up front. */
const PREFETCH = ["/robots.txt", "/llms.txt", "/agents.md", "/sitemap.xml", "/openapi.json", "/openapi.yaml", "/.well-known/openapi.json", "/swagger.json", "/.well-known/mcp.json"];

export async function analyze({ dom, url, fetch: baseFetch, userAgent, setsUserAgent = true, onProgress = () => {} }) {
  const started = Date.now();
  const target = url || dom.url;
  const origin = new URL(target).origin;
  const f = makeFetcher(baseFetch, {
    userAgent: setsUserAgent ? userAgent : undefined,
    onRequest: (method, href) => {
      const u = new URL(href);
      onProgress(u.origin === origin ? `${method === "GET" ? "Reading" : method} ${u.pathname}` : `Reading ${u.host}${u.pathname}`);
    },
  });

  onProgress("Fetching the raw HTML and agent files");
  await f.prefetch([target, ...PREFETCH.map((p) => new URL(p, origin).href)]);

  onProgress("Running the AAI lint");
  let lintResult = null;
  let lintError = null;
  try {
    lintResult = await lint(target, { fetch: f.fetch, userAgent });
  } catch (e) {
    const m = String(e?.message || e);
    const code = (m.match(/HTTP (\d{3})/) || [])[1];
    lintError = code
      ? `This URL answers HTTP ${code}, so there is no page for the AAI lint to score. Open a page that loads; the home page is a good start.`
      : `The AAI lint couldn't fetch this page (${m.replace(/^Could not fetch \S+: /, "")}).`;
  }

  onProgress("Scoring SEO");
  const pageRec = await f.record(target);
  const robotsRec = await f.record(new URL("/robots.txt", origin).href);
  const robots = robotsRec.status >= 200 && robotsRec.status < 300 && /user-agent/i.test(robotsRec.text) ? parseRobots(robotsRec.text) : NO_ROBOTS;
  const agentRes = { headers: pageRec.headers, ms: pageRec.ms, status: pageRec.status };
  const seo = seoChecks({ dom, agentRes, probes: { robots } });
  const seoS = seoScore(seo);
  for (const c of seo) c.pointsAtStake = seoPointsAtStake(seo, c);

  const aai = lintResult ? aaiView(lintResult) : null;
  const report = {
    version: BRAND.version,
    url: dom.url,
    host: dom.host,
    path: dom.path,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    seo: { score: seoS.total, groups: seoS.groups, checks: seo },
    aai,
    aaiError: lintError,
    page: pageFacts(dom, agentRes),
    dom,
    requests: f.log,
  };
  report.verdict = verdict(report);
  return report;
}

/**
 * Page only: what can be said from the rendered page alone, with no request to
 * the site (the person hasn't allowed AAI Lens to read it). No AAI score: every
 * AAI check needs the site's files. The SEO checks that need robots.txt or the
 * response headers read them as unknown, and the report is marked `limited`.
 */
export function analyzePage({ dom, url, site }) {
  const started = Date.now();
  const agentRes = { headers: {}, ms: 0, status: null };
  const seo = seoChecks({ dom, agentRes, probes: { robots: NO_ROBOTS } });
  const seoS = seoScore(seo);
  for (const c of seo) c.pointsAtStake = seoPointsAtStake(seo, c);
  const report = {
    version: BRAND.version,
    url: dom.url || url,
    host: dom.host,
    path: dom.path,
    scannedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    seo: { score: seoS.total, groups: seoS.groups, checks: seo },
    aai: null,
    aaiError: `Needs your OK to read ${site}: the AAI checks read its public files (robots.txt, llms.txt, agents.md, sitemap, OpenAPI, MCP).`,
    limited: { site },
    page: pageFacts(dom, agentRes),
    dom,
    requests: [],
  };
  report.verdict = verdict(report);
  return report;
}

/** The SEO META in 1 CLICK set, flattened for the panel. */
function pageFacts(dom, agentRes) {
  const meta = (k) => dom.metas.find((m) => m.key.toLowerCase() === k.toLowerCase())?.content ?? null;
  const pick = (prefix) => dom.metas.filter((m) => m.key.toLowerCase().startsWith(prefix)).map((m) => ({ key: m.key, content: m.content }));
  return {
    title: dom.title,
    titleLength: dom.title ? dom.title.length : 0,
    description: meta("description"),
    descriptionLength: (meta("description") || "").length,
    keywords: meta("keywords"),
    url: dom.url,
    canonical: dom.canonical,
    robotsMeta: dom.robotsMeta,
    xRobotsTag: agentRes.headers["x-robots-tag"] || null,
    httpStatus: agentRes.status,
    lang: dom.lang,
    author: dom.author,
    publisher: meta("publisher"),
    og: pick("og:"),
    twitter: pick("twitter:"),
    hreflang: dom.hreflang,
  };
}
