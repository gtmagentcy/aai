/**
 * "Copy fix list": a markdown work order a coding agent can act on directly.
 * Ordered by points recovered, AAI first (it is the half that ships files),
 * every fix stated as a change to make, every template as an absolute URL.
 */
import { BRAND } from "../brand.js";
import { fixWithUrls } from "./aai.js";

export function fixList(report) {
  const L = [];
  const a = report.aai;
  L.push(`# Fix list: ${report.host}${report.path}`);
  L.push("");
  L.push(
    `Scanned ${report.url} on ${report.scannedAt.slice(0, 10)} with ${BRAND.name} ${report.version}. ` +
      `SEO ${report.seo.score}/100` +
      (a ? ` · AAI ${a.total}/${a.of} public estimate (${a.band})${a.capped ? ", capped at 10 because AI agents are blocked" : ""}.` : "."),
  );
  L.push("");
  L.push("You are working in this site's codebase. Make the changes below, in order. Do not invent facts about the product: where a file needs real content (what the product does, prices, contact details), leave a clearly marked TODO for the owner. Do not remove anything that already works.");

  if (a) {
    const failing = a.dims
      .flatMap((d) => d.checks.map((c) => ({ ...c, dimLabel: d.id })))
      .filter((c) => !c.pass)
      .sort((x, y) => y.points - x.points);
    L.push("");
    L.push(`## AAI: make the site usable by AI agents (${failing.length} open)`);
    L.push("");
    L.push(`Spec: ${BRAND.aaiRepo}/blob/main/SPEC.md · Learn more: ${BRAND.aaiHome}`);
    if (!failing.length) L.push("", "Every public AAI check passes.");
    failing.forEach((c, i) => {
      L.push("");
      L.push(`${i + 1}. **${c.label}** (${c.dimLabel}${c.points ? `, ${c.points} points` : ", walk-through"})`);
      L.push(`   - Found: ${c.detail}`);
      if (c.fix) L.push(`   - Fix: ${fixWithUrls(c.fix)}`);
    });
  }

  const seo = report.seo.checks
    .filter((c) => c.status !== "na" && c.status !== "pass" && c.fix)
    .sort((x, y) => (y.pointsAtStake || 0) - (x.pointsAtStake || 0));
  L.push("");
  L.push(`## SEO: this page (${seo.length} open)`);
  if (!seo.length) L.push("", "Every SEO check passes.");
  seo.forEach((c, i) => {
    L.push("");
    L.push(`${i + 1}. **${c.label}** (${c.status === "fail" ? "fails" : "partial"}, up to ${c.pointsAtStake} points)`);
    L.push(`   - Found: ${c.detail}`);
    L.push(`   - Fix: ${c.fix}`);
  });

  L.push("");
  L.push("## Done when");
  L.push("");
  L.push(`- \`npx @gtmagentcy/aai ${report.url} --strict\` passes, or every check left failing is a deliberate choice written down.`);
  L.push(`- ${BRAND.name} shows no SEO check failing on this page after a deploy.`);
  return L.join("\n") + "\n";
}
