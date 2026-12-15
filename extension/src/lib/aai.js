/**
 * The AAI half: presentation around the vendored lint (./aai-lint.js).
 *
 * Nothing here scores. Points, dimensions, the cap and the band all come from
 * the lint's own `estimate()` and `DIMENSIONS`, so the extension cannot drift
 * from `npx @gtmagentcy/aai`. This file only adds the words a person needs next
 * to each check: why it matters (from SPEC.md) and links for the fix.
 */
import { DIMENSIONS, estimate } from "./aai-lint.js";
import { BRAND } from "../brand.js";

const DIM_ANCHOR = {
  Discover: "dim-discover",
  Act: "dim-act",
  "Value before the gate": "dim-value",
  Boundaries: "dim-boundaries",
  Trust: "dim-trust",
};

export const DIM_QUESTION = {
  Discover: "Can an agent learn what you do without a person reading the page?",
  Act: "Can it complete your core flow without a screen?",
  "Value before the gate": "Do you ask for the account after the product moment, not before it?",
  Boundaries: "Do you say what agents may and may not do, and how to reach a person?",
  Trust: "Is the response clean and cheap enough to rely on?",
};

/** Why each check matters, in the spec's terms (SPEC.md section 2). */
export const WHY = {
  "html-content": "Most assistants fetch HTML without running JavaScript. If the words only appear after a script runs, the agent sees an empty page.",
  "ai-crawlers": "If robots.txt disallows the AI user agents, the product is invisible to them, and the whole AAI score is capped at 10.",
  "llms-txt": "llms.txt is the short brief an agent reads first: what you do, for whom, and which links to read next.",
  "structured-data": "Organization and Product or Service JSON-LD let an agent state who you are and what you sell without guessing from prose.",
  sitemap: "A sitemap is how an agent finds the pages behind the home page without crawling blind. One listed in robots.txt counts.",
  "agent-form": "Act is 30 of 100 points. An agent needs one way to start the core job for its person: a form with a real action URL that accepts a plain POST, or a command it can run (npx <your-cli> setup, a POST to your API) written in a code block in agents.md or llms.txt. A step a person approves, such as an email link or a sign-in code, is fine. In a scan of 40 SaaS sites, only 3% had a form.",
  "booking-url": "A booking link inside a widget is invisible to an agent. In the HTML, the agent can hand it to its person. For a self-serve product a plain sign-up or start link does the same job, and so does a sign-up or quickstart link in llms.txt or agents.md.",
  openapi: "OpenAPI tells an agent exactly which endpoints it may call and with what, so it can act without scraping.",
  mcp: "MCP is how agents connect to tools. Announcing it at /.well-known/mcp.json, in ard.json or with the install line in agents.md lets an agent find it without a person setting it up. A server behind OAuth counts: the person signs in once.",
  "agents-md": "agents.md is the product's rulebook for agents: what is permitted, what is not, and when to ask the person first.",
  "human-route": "When an agent hits a wall it needs a person to hand over to. The spec requires a route (email, phone, contact page or help centre) in the HTML.",
  "first-value-signs": "Value before the gate is 25 points: one first result an agent can reach with no login, then the account via a claim link. Only a walk-through scores it; this check looks for the signs.",
  https: "The spec requires HTTPS. An agent should not send its person's details over plain HTTP.",
  "page-weight": "Agents pay for every token they read. Key HTML over about 1.5 MB is slow and expensive to rely on.",
};

const TEMPLATE_RE = /\b(templates\/[\w./-]+|docs\/patterns\/[\w.-]+\.md)\b/g;

/** Repo paths in a lint fix ("Template: templates/llms.txt") as absolute links. */
export function fixLinks(fix = "") {
  return [...new Set(fix.match(TEMPLATE_RE) || [])].map((p) => ({
    label: p,
    href: `${BRAND.aaiRepo}/blob/main/${p.replace(/\.$/, "")}`,
  }));
}

/** A fix sentence with repo paths replaced by absolute URLs (for the markdown work order). */
export function fixWithUrls(fix = "") {
  return fix.replace(TEMPLATE_RE, (p) => `${BRAND.aaiRepo}/blob/main/${p}`);
}

/** Points the lint gives a check when it passes, read from the lint itself. */
export function pointsOf(check) {
  return estimate([{ ...check, pass: true }]).by[check.dim]?.got ?? 0;
}

export function learnMore(dim) {
  return `${BRAND.aaiHome}#${DIM_ANCHOR[dim] || "the-score"}`;
}

/** The lint result arranged by dimension for the panel and the fix list. */
export function aaiView(result) {
  const e = result.estimate;
  const dims = DIMENSIONS.map((d) => {
    const checks = result.checks
      .filter((c) => c.dim === d.id)
      .map((c) => ({ ...c, points: pointsOf(c), why: WHY[c.id] || "", links: fixLinks(c.fix) }));
    const by = e.by[d.id];
    return {
      id: d.id,
      points: d.points,
      got: by.got,
      of: by.of,
      untested: by.untested,
      signs: !!by.signs,
      // The phrase the lint found ("keyless mode"), for the "Documented" label. Display only, no points.
      signPhrase: by.signs ? ((checks.find((c) => c.id === "first-value-signs")?.detail || "").match(/^"([^"]+)"/) || [])[1] || "" : "",
      question: DIM_QUESTION[d.id],
      learnMore: learnMore(d.id),
      checks,
    };
  });
  return {
    total: e.total,
    of: e.of,
    band: e.band,
    capped: e.capped,
    passed: result.passed,
    totalChecks: result.total,
    url: result.url,
    dims,
    meta: {
      pagesChecked: result.meta.pagesChecked,
      openapi: result.meta.openapi,
      mcp: result.meta.mcp,
      mcpVia: result.meta.mcpVia || "",
      mcpAuth: !!result.meta.mcpAuth,
      start: result.meta.start || null,
      // What an agent gets before an account, quoted from the site's agent files (Value section, Agent run).
      firstValue: result.meta.firstValue || null,
      // For the Agent run: read from the files the lint already fetched, nothing new.
      siteName: result.meta.siteName || "",
      description: result.meta.description || "",
      jobGuess: result.meta.jobGuess || "contact",
      form: result.meta.form ? { method: result.meta.form.method, action: result.meta.form.action, page: result.meta.form.page } : null,
      booking: result.meta.booking || "",
      llmsSummary: llmsSummary(result.meta.llms),
      ...agentsRules(result.meta.agents),
    },
  };
}

const clip = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const clean = (l) => l.replace(/^\s*(?:[>*#+-]+|\d+\.)\s*/, "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*`]/g, "").trim();

/** The line of llms.txt that says what the product is: the > summary, else the first prose line. */
export function llmsSummary(text = "") {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const q = lines.findIndex((l) => l.startsWith(">"));
  let quote = "";
  for (let i = q; q >= 0 && i < lines.length && lines[i].startsWith(">"); i++) quote += " " + lines[i].replace(/^>\s*/, "");
  quote = quote.trim() && "> " + quote.trim();
  const prose = lines.find((l) => !/^(#|-|\*|\[|>|```)/.test(l) && l.length > 20);
  const pick = quote || prose || "";
  return pick ? clip(clean(pick), 180) : "";
}

/** One "may" and one "may not" line from agents.md, as written. */
export function agentsRules(text = "") {
  const lines = text.split(/\r?\n/).map((l) => clean(l)).filter((l) => l.length > 8 && !/^(permitted|not permitted|allowed|rules?)\b:?$/i.test(l));
  const NOT = /\b(may not|must not|not permitted|never|do not|don't|cannot)\b/i;
  const MAY = /\b(may|can|permitted|allowed|you are welcome)\b/i;
  const mayNot = lines.find((l) => NOT.test(l)) || "";
  const may = lines.find((l) => MAY.test(l) && !NOT.test(l)) || "";
  return { agentsMay: clip(may, 140), agentsMayNot: clip(mayNot, 140) };
}
