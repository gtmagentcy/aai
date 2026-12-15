/** The one-line verdict on the Overview: what the two scores mean together. */
const AAI_GAP = {
  Discover: "agents can't tell what this is without a person reading the page",
  Act: "agents can read it, but can't finish the core job without a screen",
  Boundaries: "agents get no rules and no route to a person",
  Trust: "agents have reasons not to rely on the response",
};

/** The fix, in a few words, for the verdict's "biggest win". */
const WIN = {
  "html-content": "render the text in the HTML", "llms-txt": "an llms.txt", "structured-data": "JSON-LD on the home page", sitemap: "a sitemap",
  "agent-form": "a form or a documented command an agent can start with", "booking-url": "a booking or sign-up link in the HTML or llms.txt", openapi: "an OpenAPI file", mcp: "an MCP server",
  "agents-md": "an agents.md with the rules", "human-route": "a contact link", https: "HTTPS", "page-weight": "a lighter page",
};

export function verdict(report) {
  const s = report.seo.score;
  const seoPart = s >= 85 ? "Search basics are solid" : s >= 65 ? "Search basics need a few fixes" : "Search basics are weak";
  const a = report.aai;
  if (!a && report.limited) return `Page only: ${seoPart.charAt(0).toLowerCase() + seoPart.slice(1)} on what the page shows. The AAI score needs your OK to read ${report.limited.site}.`;
  if (!a) return report.aaiError && /HTTP \d/.test(report.aaiError) ? `This URL doesn't load (${report.aaiError.match(/HTTP \d{3}/)[0]}), so there is no AAI score. Open a page that loads.` : `${seoPart}. The AAI lint could not read this site.`;
  if (a.capped) return `${seoPart}, but robots.txt blocks AI agents, so AAI is capped at 10.`;
  const scored = a.dims.filter((d) => !d.untested && d.of > 0);
  const weakest = scored.map((d) => ({ d, gap: (d.of - d.got) / d.of })).sort((x, y) => y.gap - x.gap || y.d.of - x.d.of)[0];
  if (!weakest || weakest.gap === 0) return `${seoPart}, and every public AAI check passes. The last 25 points need a walk-through.`;
  const top = scored.flatMap((d) => d.checks).filter((c) => !c.pass && c.points).sort((x, y) => y.points - x.points)[0];
  const win = top ? ` Biggest win: ${WIN[top.id] || top.label.toLowerCase()} (+${top.points} AAI).` : "";
  let gap = AAI_GAP[weakest.d.id];
  if (weakest.d.id === "Boundaries") {
    const has = (id) => weakest.d.checks.find((c) => c.id === id)?.pass;
    gap = has("human-route") ? "agents get no rules for what they may do there" : has("agents-md") ? "agents get rules, but no route to a person" : gap;
  }
  return `${seoPart}; ${gap}.${win}`;
}
