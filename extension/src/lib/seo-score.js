/**
 * The SEO score, out of 100.
 *
 * Checks are weighted inside four groups, and the groups are weighted against
 * each other. Indexability carries the most weight because a stray noindex is
 * the page not existing.
 */
export const SEARCH_GROUPS = { "seo-core": 0.4, "seo-content": 0.25, "seo-tech": 0.25, "seo-share": 0.1 };
export const GROUP_LABEL = { "seo-core": "Basics", "seo-content": "Content", "seo-tech": "Technical", "seo-share": "Sharing" };

function groupScore(checks, group) {
  const gc = checks.filter((c) => c.group === group && c.status !== "na");
  const total = gc.reduce((s, c) => s + c.weight, 0);
  const earned = gc.reduce((s, c) => s + c.weight * c.score, 0);
  return total ? Math.round((earned / total) * 100) : 100;
}

export function seoScore(checks) {
  const groups = {};
  let sum = 0;
  let weightSum = 0;
  for (const [g, w] of Object.entries(SEARCH_GROUPS)) {
    groups[g] = groupScore(checks, g);
    if (checks.some((c) => c.group === g && c.status !== "na")) {
      sum += groups[g] * w;
      weightSum += w;
    }
  }
  return { total: weightSum ? Math.round(sum / weightSum) : 0, groups };
}

/** Points on the 100-point SEO score a check would recover if fixed. */
export function seoPointsAtStake(checks, c) {
  if (c.status === "na" || c.score >= 1) return 0;
  const groupTotal = checks.filter((x) => x.group === c.group && x.status !== "na").reduce((s, x) => s + x.weight, 0);
  if (!groupTotal) return 0;
  return Math.round((c.weight / groupTotal) * 100 * (SEARCH_GROUPS[c.group] ?? 0) * (1 - c.score) * 10) / 10;
}
