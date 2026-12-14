/**
 * The SEO half: the classic on-page signals, measured against the rendered DOM
 * the way a browser extension can and a crawler simulator can't.
 *
 * Indexability is weighted hardest on purpose. Everything else on this list is
 * an optimisation; a stray noindex is the page not existing.
 */
import { jsonLdTypes } from "./html.js";

export function seoChecks({ dom, agentRes, probes }) {
  const checks = [];
  const add = (c) => checks.push(c);
  const meta = (k) => dom.metas.find((m) => m.key.toLowerCase() === k.toLowerCase())?.content ?? null;

  add(indexability(dom, agentRes, probes, meta));
  add(titleCheck(dom));
  add(descriptionCheck(meta));
  add(canonicalCheck(dom));
  add(headingsCheck(dom));
  add(contentDepth(dom));
  add(imageAlts(dom));
  add(internalLinks(dom));
  add(openGraph(dom, meta));
  add(twitterCard(meta));
  add(languageCheck(dom));
  add(mobileCheck(dom, meta));
  add(richResults(dom));
  add(urlHygiene(dom));
  add(speed(dom, agentRes));
  add(httpsSeo(dom));
  add(faviconCheck(dom));

  return checks;
}

/* ------------------------------------------------------------- the big one */

function indexability(dom, agentRes, probes, meta) {
  const robotsMeta = (dom.robotsMeta || "").toLowerCase();
  const googlebot = (dom.googlebotMeta || "").toLowerCase();
  const xRobots = (agentRes.headers["x-robots-tag"] || "").toLowerCase();
  const noindex = /\bnoindex\b/.test(robotsMeta + " " + googlebot + " " + xRobots);
  const nofollowAll = /\bnofollow\b/.test(robotsMeta + " " + xRobots);
  const robotsTxtBlocks = probes.robots.exists && !isPathAllowed(probes.robots, dom.path);
  const canonicalElsewhere =
    dom.canonical && !sameUrl(dom.canonical, dom.url) ? dom.canonical : null;

  const problems = [];
  if (noindex) problems.push("noindex is set");
  if (robotsTxtBlocks) problems.push("robots.txt disallows this path for search crawlers");
  if (canonicalElsewhere) problems.push(`canonical points to ${canonicalElsewhere}`);
  if (nofollowAll) problems.push("nofollow is set page-wide");

  const blocking = noindex || robotsTxtBlocks;
  return {
    id: "indexability", label: "The page can be indexed", group: "seo-core", weight: 25,
    status: blocking ? "fail" : problems.length ? "warn" : "pass",
    score: blocking ? 0 : problems.length ? 0.6 : 1,
    detail: problems.length
      ? problems.join("; ") + "."
      : "Indexable: no noindex, robots.txt allows it, canonical is self-referencing.",
    consequence:
      "A noindex or a disallowed path removes the page from search entirely, and from every answer engine that reads the index. It is nearly always left over from staging.",
    fix: "Remove noindex from the meta robots tag and the X-Robots-Tag header, allow the path in robots.txt, and point the canonical at this URL.",
    effort: "low",
    evidence: [
      `meta robots: ${dom.robotsMeta ?? "—"}`,
      `x-robots-tag: ${agentRes.headers["x-robots-tag"] ?? "—"}`,
      `canonical: ${dom.canonical ?? "—"}`,
      `robots.txt allows ${dom.path}: ${!robotsTxtBlocks}`,
    ],
  };
}

function isPathAllowed(robots, path) {
  // Reuse the same longest-match logic the GEO half uses, for Googlebot.
  const group =
    robots.groups.find((g) => g.agents.some((a) => a.includes("googlebot"))) ??
    robots.groups.find((g) => g.agents.includes("*"));
  if (!group) return true;
  let best = null;
  for (const r of group.rules) {
    if (r.path === "") continue;
    const pattern = r.path;
    const anchored = pattern.endsWith("$");
    const body = anchored ? pattern.slice(0, -1) : pattern;
    const re = new RegExp(
      "^" + body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + (anchored ? "$" : ""),
    );
    if (re.test(path) && (!best || pattern.length > best.len)) best = { allow: r.allow, len: pattern.length };
  }
  return best ? best.allow : true;
}

function sameUrl(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const norm = (u) => u.origin + u.pathname.replace(/\/$/, "");
    return norm(x) === norm(y);
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ on-page */

function titleCheck(dom) {
  const t = dom.title;
  const len = t ? t.length : 0;
  let score = 0;
  if (t) score = len >= 15 && len <= 65 ? 1 : len <= 80 ? 0.6 : 0.35;
  if (dom.titleTagCount > 1) score = Math.min(score, 0.5);
  return {
    id: "title", label: "Title tag is present and sized", group: "seo-core", weight: 14,
    status: score >= 0.9 ? "pass" : score > 0 ? "warn" : "fail",
    score,
    detail: t
      ? `${len} characters${dom.titleTagCount > 1 ? ` — and there are ${dom.titleTagCount} <title> tags` : ""}: "${t.slice(0, 90)}"`
      : "No <title> tag.",
    consequence:
      "The title is the strongest single on-page ranking signal and the line a user reads in the result. Over about 60 characters it gets truncated mid-word.",
    fix: "Write a 15–65 character title with the primary term near the front and one <title> tag per page.",
    effort: "low",
    evidence: [`length: ${len}`, `tags: ${dom.titleTagCount}`],
  };
}

function descriptionCheck(meta) {
  const d = meta("description");
  const len = d ? d.length : 0;
  const score = !d ? 0 : len >= 70 && len <= 165 ? 1 : len < 70 ? 0.55 : 0.6;
  return {
    id: "description", label: "Meta description is present and sized", group: "seo-core", weight: 10,
    status: score >= 0.9 ? "pass" : score > 0 ? "warn" : "fail",
    score,
    detail: d ? `${len} characters: "${d.slice(0, 120)}"` : "No meta description — the search engine writes its own.",
    consequence:
      "It doesn't rank you, but it decides whether the click happens — and it is the sentence an LLM most often quotes back as your summary.",
    fix: "Write a 70–165 character description that states the specific outcome this page delivers.",
    effort: "low",
  };
}

function canonicalCheck(dom) {
  const c = dom.canonical;
  const self = c ? sameUrl(c, dom.url) : false;
  let score = 0;
  if (c && self) score = 1;
  else if (c) score = 0.5;
  const relative = c && !/^https?:\/\//i.test(c);
  if (relative) score = Math.min(score, 0.6);
  return {
    id: "canonical", label: "Canonical URL is set", group: "seo-core", weight: 8,
    status: score >= 0.9 ? "pass" : score > 0 ? "warn" : "fail",
    score,
    detail: c
      ? self
        ? `Self-referencing canonical: ${c}`
        : `Canonical points elsewhere: ${c}`
      : "No canonical link — duplicate URLs will split your signals.",
    consequence:
      "Without a canonical, every parameterised and trailing-slash variant of this page competes with itself for the same ranking.",
    fix: "Emit an absolute, self-referencing <link rel=\"canonical\"> on every indexable page.",
    effort: "low",
  };
}

function headingsCheck(dom) {
  const visible = dom.headings.filter((h) => !h.hidden);
  const h1 = visible.filter((h) => h.level === 1);
  let skips = 0;
  let prev = 0;
  for (const h of visible) {
    if (prev && h.level > prev + 1) skips++;
    prev = h.level;
  }
  let score = h1.length === 1 ? 0.7 : h1.length === 0 ? 0.1 : 0.3;
  if (visible.length >= 3) score += 0.2;
  if (!skips) score += 0.1;
  score = Math.min(1, score);
  return {
    id: "heading-outline", label: "Heading outline is coherent", group: "seo-content", weight: 10,
    status: score >= 0.9 ? "pass" : score >= 0.5 ? "warn" : "fail",
    score,
    detail: `${h1.length} <h1>, ${visible.length} visible headings, ${skips} level skip(s).`,
    consequence:
      "The outline is how both a crawler and a retrieval system decide what this page is about and where each topic starts.",
    fix: "Exactly one <h1> stating the page's subject, then h2/h3 in order with no skipped levels.",
    effort: "low",
    evidence: visible.slice(0, 10).map((h) => `h${h.level}: ${h.text}`),
  };
}

function contentDepth(dom) {
  const w = dom.content.words;
  const score = w >= 600 ? 1 : w >= 300 ? 0.7 : w >= 120 ? 0.4 : 0.1;
  return {
    id: "content-depth", label: "There is enough content to rank", group: "seo-content", weight: 8,
    status: score >= 0.9 ? "pass" : score >= 0.4 ? "warn" : "fail",
    score,
    detail: `${w.toLocaleString()} words in <${dom.content.mainSelector}> (${dom.content.bodyWords.toLocaleString()} in the whole body).`,
    consequence:
      "Thin pages lose to pages that answer the whole question. Word count isn't a ranking factor, but not covering the topic is.",
    fix: "Cover the question completely — the sub-questions, the caveats, the numbers — rather than padding.",
    effort: "high",
  };
}

function imageAlts(dom) {
  const { total, missingAlt } = dom.images;
  if (!total) {
    return {
      id: "image-alt", label: "Images have alt text", group: "seo-content", weight: 6,
      status: "na", score: 1, detail: "No images on this page.",
      effort: "low",
    };
  }
  const coverage = (total - missingAlt) / total;
  return {
    id: "image-alt", label: "Images have alt text", group: "seo-content", weight: 6,
    status: coverage >= 0.95 ? "pass" : coverage >= 0.7 ? "warn" : "fail",
    score: coverage,
    detail: `${total - missingAlt} of ${total} images have an alt attribute (${dom.images.emptyAlt} deliberately empty).`,
    consequence:
      "Alt text is how image search reads the image and how a screen reader — and a multimodal agent working from HTML — describes it.",
    fix: "Describe what the image shows in the alt attribute. Use alt=\"\" only for decoration.",
    effort: "low",
    evidence: dom.images.list
      .filter((i) => i.alt === null)
      .slice(0, 6)
      .map((i) => `missing alt: ${(i.src || "").slice(0, 90)}`),
  };
}

function internalLinks(dom) {
  const { internal, external, emptyAnchor } = dom.linkStats;
  let score = internal >= 10 ? 1 : internal >= 3 ? 0.6 : internal >= 1 ? 0.3 : 0;
  if (emptyAnchor > 3) score = Math.min(score, 0.7);
  return {
    id: "internal-links", label: "The page is linked into the site", group: "seo-content", weight: 8,
    status: score >= 0.9 ? "pass" : score >= 0.3 ? "warn" : "fail",
    score,
    detail: `${internal} internal, ${external} external, ${dom.linkStats.nofollow} nofollow, ${emptyAnchor} with no anchor text.`,
    consequence:
      "Internal links are how authority moves through a site and how a crawler finds the next page. A page with no outbound internal links is a dead end.",
    fix: "Link to the related pages with descriptive anchor text, and make sure every link has text or an image with alt.",
    effort: "low",
  };
}

function openGraph(dom, meta) {
  const need = ["og:title", "og:description", "og:image", "og:url", "og:type"];
  const have = need.filter((k) => meta(k));
  return {
    id: "open-graph", label: "Open Graph tags are complete", group: "seo-share", weight: 6,
    status: have.length === need.length ? "pass" : have.length >= 3 ? "warn" : "fail",
    score: have.length / need.length,
    detail: `${have.length} of ${need.length} present${have.length < need.length ? ` — missing ${need.filter((k) => !have.includes(k)).join(", ")}` : ""}.`,
    consequence:
      "These tags decide what your link looks like when a human shares it, and they are the fallback an agent reads when your JSON-LD is missing.",
    fix: "Emit og:title, og:description, og:image (1200×630), og:url and og:type on every page.",
    effort: "low",
  };
}

function twitterCard(meta) {
  const card = meta("twitter:card");
  const have = ["twitter:card", "twitter:title", "twitter:description", "twitter:image"].filter((k) => meta(k));
  return {
    id: "twitter-card", label: "Twitter/X card is set", group: "seo-share", weight: 3,
    status: card ? (have.length >= 3 ? "pass" : "warn") : "warn",
    score: have.length / 4,
    detail: card ? `twitter:card = ${card}, ${have.length} of 4 tags present.` : "No twitter:card — X falls back to Open Graph.",
    consequence: "A missing card means a bare link where a preview should be.",
    fix: "Add twitter:card=summary_large_image plus title, description and image.",
    effort: "low",
  };
}

function languageCheck(dom) {
  const hasLang = Boolean(dom.lang);
  const hrefs = dom.hreflang;
  const hasSelf = hrefs.some((h) => h.lang === "x-default") || hrefs.length === 0;
  const score = (hasLang ? 0.7 : 0) + (hrefs.length ? (hasSelf ? 0.3 : 0.15) : 0.3);
  return {
    id: "language", label: "Language is declared", group: "seo-core", weight: 5,
    status: score >= 0.9 ? "pass" : score >= 0.5 ? "warn" : "fail",
    score: Math.min(1, score),
    detail: `<html lang>: ${dom.lang ?? "missing"}${hrefs.length ? ` · ${hrefs.length} hreflang alternate(s)${hasSelf ? "" : ", no x-default"}` : ""}.`,
    consequence:
      "Without a lang attribute a crawler guesses the language, and a wrong guess puts you in the wrong results.",
    fix: "Set <html lang> and, for multi-language sites, reciprocal hreflang alternates including x-default.",
    effort: "low",
    evidence: hrefs.slice(0, 8).map((h) => `${h.lang} → ${h.href}`),
  };
}

function mobileCheck(dom, meta) {
  const v = dom.viewport || "";
  const responsive = /width\s*=\s*device-width/i.test(v);
  const blocksZoom = /user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(v);
  const score = responsive ? (blocksZoom ? 0.7 : 1) : v ? 0.4 : 0;
  return {
    id: "mobile", label: "Viewport is mobile-ready", group: "seo-tech", weight: 6,
    status: score >= 0.9 ? "pass" : score > 0 ? "warn" : "fail",
    score,
    detail: v ? `viewport: ${v}${blocksZoom ? " — zoom is disabled" : ""}` : "No viewport meta tag.",
    consequence:
      "Google indexes the mobile rendering. No viewport tag means the mobile version is the desktop page zoomed out.",
    fix: "Add <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"> and don't disable zoom.",
    effort: "low",
  };
}

function richResults(dom) {
  const types = jsonLdTypes(dom.jsonld);
  const malformed = dom.jsonld.some((n) => n && n.__malformed);
  // Types Google actually renders as a rich result.
  const rich = types.filter((t) =>
    /^(Article|NewsArticle|BlogPosting|Product|Offer|FAQPage|HowTo|Recipe|Event|JobPosting|LocalBusiness|Organization|BreadcrumbList|VideoObject|SoftwareApplication|Course|Review|AggregateRating)$/.test(t),
  );
  const score = malformed ? 0.2 : rich.length >= 2 ? 1 : rich.length ? 0.6 : dom.microdata ? 0.4 : 0;
  return {
    id: "rich-results", label: "Rich-result markup is present", group: "seo-tech", weight: 8,
    status: score >= 0.9 ? "pass" : score > 0 ? "warn" : "fail",
    score,
    detail: malformed
      ? "JSON-LD on this page is malformed and will be ignored."
      : rich.length
        ? `Eligible types: ${rich.join(", ")}.`
        : types.length
          ? `JSON-LD present (${types.join(", ")}) but none of it is a rich-result type.`
          : "No JSON-LD.",
    consequence:
      "Rich results take more space in the result page than a plain listing, and breadcrumbs, FAQ and product markup are how you get it.",
    fix: "Add BreadcrumbList plus the type that matches this page — Article, Product, FAQPage or LocalBusiness — and validate it.",
    effort: "medium",
    evidence: types.length ? types : ["none found"],
  };
}

function urlHygiene(dom) {
  let u;
  try {
    u = new URL(dom.url);
  } catch {
    return { id: "url", label: "URL is clean", group: "seo-tech", weight: 3, status: "na", score: 1, detail: "—", effort: "low" };
  }
  const problems = [];
  if (u.pathname.length > 100) problems.push("path over 100 characters");
  if (/[A-Z]/.test(u.pathname)) problems.push("uppercase letters in the path");
  if (/_/.test(u.pathname)) problems.push("underscores instead of hyphens");
  if (u.search.split("&").filter(Boolean).length > 2) problems.push("more than two query parameters");
  if (/\.(php|aspx?|jsp)$/i.test(u.pathname)) problems.push("a file extension in the path");
  const score = Math.max(0, 1 - problems.length * 0.3);
  return {
    id: "url", label: "URL is clean", group: "seo-tech", weight: 3,
    status: problems.length === 0 ? "pass" : problems.length === 1 ? "warn" : "fail",
    score,
    detail: problems.length ? problems.join("; ") + "." : `Clean path: ${u.pathname}`,
    consequence: "A readable URL is a ranking signal, a click signal, and what gets pasted into a chat.",
    fix: "Use lowercase, hyphenated, extension-free paths and keep query parameters out of indexable URLs.",
    effort: "medium",
  };
}

function speed(dom, agentRes) {
  const p = dom.perf;
  const ttfb = p ? p.ttfb : agentRes.ms;
  const lcpish = p ? p.domContentLoaded : null;
  const totalKb = (dom.resources?.transferred || 0) / 1024;
  let score = 1;
  if (ttfb > 800) score -= 0.3;
  if (ttfb > 1800) score -= 0.2;
  if (lcpish !== null && lcpish > 2500) score -= 0.3;
  if (totalKb > 3000) score -= 0.2;
  score = Math.max(0, Math.min(1, score));
  return {
    id: "speed", label: "The page loads fast", group: "seo-tech", weight: 10,
    status: score >= 0.85 ? "pass" : score >= 0.5 ? "warn" : "fail",
    score,
    detail: p
      ? [
          `TTFB ${p.ttfb} ms`,
          `DOM ready ${p.domContentLoaded} ms`,
          p.load > 0 ? `load ${p.load} ms` : null,
          `${Math.round(totalKb)} KB over ${dom.resources.count} requests (${p.protocol || "?"})`,
        ].filter(Boolean).join(" \u00b7 ") + "."
      : `Server responded in ${agentRes.ms} ms.`,
    consequence:
      "Core Web Vitals are a ranking signal, and a slow first byte costs you the same crawl budget an agent budget costs.",
    fix: "Cache HTML at the edge, cut render-blocking script, and compress or defer the heaviest subresources.",
    effort: "medium",
    evidence: p
      ? [`ttfb: ${p.ttfb}ms`, `dcl: ${p.domContentLoaded}ms`, `load: ${p.load}ms`, `redirects: ${p.redirects}`, `requests: ${dom.resources.count}`]
      : [],
  };
}

function httpsSeo(dom) {
  const secure = dom.url.startsWith("https://");
  return {
    id: "https-seo", label: "HTTPS with no mixed content", group: "seo-tech", weight: 6,
    status: secure && !dom.mixedContent.length ? "pass" : secure ? "warn" : "fail",
    score: secure ? (dom.mixedContent.length ? 0.5 : 1) : 0,
    detail: secure
      ? dom.mixedContent.length
        ? `${dom.mixedContent.length} subresource(s) load over http://.`
        : (dom.insecureLinks ?? []).length
          ? `Fully secure. ${dom.insecureLinks.length} outbound link(s) still point at http://.`
          : "Fully secure."
      : "Served over http://.",
    consequence: "HTTPS is a ranking signal and mixed content triggers a browser warning that kills trust.",
    fix: "Serve everything over https and fix or proxy the insecure subresources.",
    effort: "low",
    evidence: dom.mixedContent.slice(0, 5),
  };
}

function faviconCheck(dom) {
  const has = Boolean(dom.links.find((l) => l.rel.includes("icon")));
  return {
    id: "favicon", label: "Favicon is declared", group: "seo-share", weight: 2,
    status: has ? "pass" : "warn",
    score: has ? 1 : 0,
    detail: has ? "Declared in the HTML." : "No favicon link — the browser falls back to /favicon.ico.",
    consequence: "Google shows the favicon next to your mobile result; a missing one shows a generic globe.",
    fix: "Declare <link rel=\"icon\"> with a 48×48 or larger square icon.",
    effort: "low",
  };
}
