/** The one-line verdict on the Overview: what the two scores mean together. */
const AAI_GAP = {
  Discover: "agents can't tell what this is without a person reading the page",
  Act: "agents can read it, but can't finish the core job without a screen",
  Boundaries: "agents get no rules and no route to a person",
  Trust: "agents have reasons not to rely on the response",
};

export function verdict(report) {
  const s = report.seo.score;
  const seoPart = s >= 85 ? "Search basics are solid" : s >= 65 ? "Search basics need a few fixes" : "Search basics are weak";
  const a = report.aai;
  if (!a) return report.aaiError && /HTTP \d/.test(report.aaiError) ? `This URL doesn't load (${report.aaiError.match(/HTTP \d{3}/)[0]}), so there is no AAI score. Open a page that loads.` : `${seoPart}. The AAI lint could not read this site.`;
  if (a.capped) return `${seoPart}, but robots.txt blocks AI agents, so AAI is capped at 10.`;
  const scored = a.dims.filter((d) => !d.untested && d.of > 0);
  const weakest = scored.map((d) => ({ d, gap: (d.of - d.got) / d.of })).sort((x, y) => y.gap - x.gap || y.d.of - x.d.of)[0];
  if (!weakest || weakest.gap === 0) return `${seoPart}, and every public AAI check passes. The last 25 points need a walk-through.`;
  return `${seoPart}; ${AAI_GAP[weakest.d.id]}.`;
}
