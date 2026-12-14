/**
 * The rendered-DOM collector.
 *
 * This function is injected into the page by `chrome.scripting.executeScript`,
 * which serialises it to source. It must therefore be completely
 * self-contained: no imports, no references to anything in this module's
 * scope. Everything it needs is defined inside.
 *
 * It reads only — it never clicks, submits, or mutates the page.
 */
export function collectPage() {
  const MAX_LIST = 300;
  const txt = (s) => (s || "").replace(/\s+/g, " ").trim();
  const abs = (href) => {
    try {
      return new URL(href, location.href).toString();
    } catch {
      return null;
    }
  };

  // ---------------------------------------------------------------- metadata
  const metas = [];
  document.querySelectorAll("meta").forEach((m) => {
    const key = m.getAttribute("name") || m.getAttribute("property") || m.getAttribute("itemprop") || m.getAttribute("http-equiv");
    const content = m.getAttribute("content") ?? m.getAttribute("charset");
    if (key && content != null && metas.length < 120) metas.push({ key, content: txt(content).slice(0, 400) });
  });
  const meta = (k) => metas.find((m) => m.key.toLowerCase() === k.toLowerCase())?.content ?? null;

  const links = [];
  document.querySelectorAll("link[rel]").forEach((l) => {
    if (links.length >= 80) return;
    links.push({
      rel: txt(l.getAttribute("rel")).toLowerCase(),
      href: l.getAttribute("href") ? abs(l.getAttribute("href")) : null,
      hreflang: l.getAttribute("hreflang") || null,
      type: l.getAttribute("type") || null,
    });
  });
  const linkRel = (rel) => links.find((l) => l.rel.split(/\s+/).includes(rel))?.href ?? null;

  // ------------------------------------------------------------------ headings
  const headings = [];
  document.querySelectorAll("h1,h2,h3,h4,h5,h6").forEach((h) => {
    if (headings.length >= 150) return;
    const style = getComputedStyle(h);
    headings.push({
      level: Number(h.tagName[1]),
      text: txt(h.textContent).slice(0, 180),
      hidden: style.display === "none" || style.visibility === "hidden",
    });
  });

  // -------------------------------------------------------------------- images
  const images = [];
  let imgMissingAlt = 0;
  let imgEmptyAlt = 0;
  document.querySelectorAll("img").forEach((i) => {
    const alt = i.getAttribute("alt");
    if (alt === null) imgMissingAlt++;
    else if (!alt.trim()) imgEmptyAlt++;
    if (images.length >= MAX_LIST) return;
    images.push({
      src: i.currentSrc || i.getAttribute("src") || null,
      alt: alt,
      w: i.naturalWidth || null,
      h: i.naturalHeight || null,
      loading: i.getAttribute("loading") || null,
      title: i.getAttribute("title") || null,
    });
  });

  // --------------------------------------------------------------------- links
  const host = location.host;
  const anchors = [];
  let internal = 0;
  let external = 0;
  let nofollow = 0;
  let emptyAnchor = 0;
  document.querySelectorAll("a[href]").forEach((a) => {
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
    const u = abs(href);
    if (!u) return;
    let h;
    try {
      h = new URL(u).host;
    } catch {
      return;
    }
    const isInternal = h === host;
    const rel = txt(a.getAttribute("rel")).toLowerCase();
    const text = txt(a.textContent);
    if (isInternal) internal++;
    else external++;
    if (/\bnofollow\b/.test(rel)) nofollow++;
    if (!text && !a.querySelector("img[alt]:not([alt=''])")) emptyAnchor++;
    if (anchors.length >= 600) return;
    anchors.push({ href: u, text: text.slice(0, 120), rel, internal: isInternal });
  });

  // ---------------------------------------------------------------- structured
  const jsonld = [];
  document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    const raw = (s.textContent || "").trim().replace(/^﻿/, "");
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) jsonld.push(...parsed);
      else jsonld.push(parsed);
    } catch {
      jsonld.push({ __malformed: true, __raw: raw.slice(0, 200) });
    }
  });
  const microdata = document.querySelectorAll("[itemscope][itemtype]").length;
  const rdfa = document.querySelectorAll("[typeof][vocab], [property]").length;

  // ------------------------------------------------------------------- content
  // Prefer the main landmark: it is what an extractor keeps and the chrome is
  // what it throws away, so measuring the whole body would flatter the page.
  const mainEl =
    document.querySelector("main") ||
    document.querySelector("[role='main']") ||
    document.querySelector("article") ||
    document.body;
  const bodyText = txt(document.body ? document.body.innerText : "");
  const mainText = txt(mainEl ? mainEl.innerText : "");
  const words = mainText ? mainText.split(/\s+/).length : 0;
  const bodyWords = bodyText ? bodyText.split(/\s+/).length : 0;

  const paragraphs = [];
  (mainEl || document).querySelectorAll("p").forEach((p) => {
    const t = txt(p.innerText);
    if (t.length > 20 && paragraphs.length < 400) paragraphs.push(t.length);
  });
  const sentencesPerPara = [];
  (mainEl || document).querySelectorAll("p").forEach((p) => {
    const t = txt(p.innerText);
    if (t.length > 20 && sentencesPerPara.length < 400) {
      sentencesPerPara.push((t.match(/[.!?](\s|$)/g) ?? []).length || 1);
    }
  });

  // Evenly spaced slices of the text a reader actually sees. The scanner looks
  // for these in the raw HTML — that measures the real server-rendered gap,
  // where comparing character counts only compares two different things.
  const probeChunks = [];
  if (mainText.length > 200) {
    const wanted = 12;
    const stride = Math.floor((mainText.length - 60) / wanted) || 1;
    for (let i = 0; i < wanted; i++) {
      const at = i * stride;
      if (at + 40 > mainText.length) break;
      const slice = mainText.slice(at, at + 60).trim();
      // Start on a word boundary so the needle can't be half a word.
      const clean = slice.slice(slice.indexOf(" ") + 1).trim();
      if (clean.length >= 30) probeChunks.push(clean);
    }
  }

  const lists = (mainEl || document).querySelectorAll("ul,ol").length;
  const tables = (mainEl || document).querySelectorAll("table").length;
  const questionHeadings = headings.filter(
    (h) => h.level >= 2 && /\?$|^(how|what|why|when|where|who|which|can|do|does|is|are)\b/i.test(h.text),
  ).length;

  // ---------------------------------------------------------------------- forms
  const forms = [];
  document.querySelectorAll("form").forEach((f) => {
    if (forms.length >= 20) return;
    forms.push({
      action: f.getAttribute("action") || null,
      method: (f.getAttribute("method") || "get").toLowerCase(),
      inputs: f.querySelectorAll("input,textarea,select").length,
      named: [...f.querySelectorAll("input,textarea,select")].filter((i) => i.getAttribute("name")).length,
      hasSubmit: Boolean(f.querySelector("[type=submit],button")),
    });
  });

  // ----------------------------------------------------------------- performance
  const nav = performance.getEntriesByType("navigation")[0] || null;
  const resources = performance.getEntriesByType("resource");
  let transferred = 0;
  const byType = {};
  resources.forEach((r) => {
    transferred += r.transferSize || 0;
    const t = r.initiatorType || "other";
    byType[t] = (byType[t] || 0) + 1;
  });
  // Mixed content is a *subresource* loaded over http on an https page. An
  // <a href="http://..."> is an insecure outbound link, which is a different
  // (and much smaller) problem — counted separately so it can't inflate this.
  const SUBRESOURCE = "img[src],script[src],iframe[src],audio[src],video[src],source[src],embed[src],track[src],object[data],link[rel~='stylesheet'],link[rel~='preload'],link[rel~='prefetch']";
  const mixed = [...document.querySelectorAll(SUBRESOURCE)]
    .map((el) => el.getAttribute("src") || el.getAttribute("href") || el.getAttribute("data"))
    .filter((v) => v && v.toLowerCase().startsWith("http://"))
    .slice(0, 10);
  const insecureLinks = [...document.querySelectorAll("a[href^='http://']")]
    .map((a) => a.getAttribute("href"))
    .slice(0, 10);

  // ------------------------------------------------------------------- identity
  const author =
    meta("author") ||
    txt(document.querySelector("[rel=author], [itemprop=author], .author, .byline")?.textContent || "") ||
    null;
  const modified =
    meta("article:modified_time") ||
    meta("og:updated_time") ||
    meta("last-modified") ||
    document.querySelector("time[datetime]")?.getAttribute("datetime") ||
    null;
  const published = meta("article:published_time") || meta("date") || null;

  const inputCount = document.querySelectorAll("input:not([type=hidden]),textarea,select").length;

  return {
    url: location.href,
    origin: location.origin,
    host,
    path: location.pathname,
    title: txt(document.title) || null,
    titleTagCount: document.querySelectorAll("title").length,
    lang: document.documentElement.getAttribute("lang") || null,
    dir: document.documentElement.getAttribute("dir") || null,
    charset: document.characterSet || null,
    metas,
    links,
    canonical: linkRel("canonical"),
    amphtml: linkRel("amphtml"),
    favicon: linkRel("icon") || linkRel("shortcut icon") || abs("/favicon.ico"),
    manifest: linkRel("manifest"),
    hreflang: links.filter((l) => l.hreflang).map((l) => ({ lang: l.hreflang, href: l.href })),
    headings,
    images: { list: images, total: document.querySelectorAll("img").length, missingAlt: imgMissingAlt, emptyAlt: imgEmptyAlt },
    linkStats: { internal, external, nofollow, emptyAnchor, total: internal + external },
    anchors,
    jsonld,
    microdata,
    rdfa,
    content: {
      words,
      bodyWords,
      mainSelector: mainEl === document.body ? "body" : mainEl.tagName.toLowerCase(),
      textSample: mainText.slice(0, 1500),
      avgParagraphChars: paragraphs.length ? Math.round(paragraphs.reduce((a, b) => a + b, 0) / paragraphs.length) : 0,
      shortParagraphRatio: sentencesPerPara.length
        ? sentencesPerPara.filter((n) => n <= 4).length / sentencesPerPara.length
        : 0,
      paragraphCount: paragraphs.length,
      lists,
      tables,
      questionHeadings,
      probeChunks,
    },
    forms,
    inputCount,
    iframes: document.querySelectorAll("iframe").length,
    scripts: document.querySelectorAll("script").length,
    inlineScriptChars: [...document.querySelectorAll("script:not([src])")].reduce(
      (n, s) => n + (s.textContent || "").length,
      0,
    ),
    viewport: meta("viewport"),
    robotsMeta: meta("robots"),
    googlebotMeta: meta("googlebot"),
    renderedChars: document.documentElement.outerHTML.length,
    renderedTextChars: bodyText.length,
    author,
    modified,
    published,
    perf: nav
      ? {
          ttfb: Math.round(nav.responseStart - nav.requestStart),
          domContentLoaded: Math.round(nav.domContentLoadedEventEnd - nav.startTime),
          load: Math.round(nav.loadEventEnd - nav.startTime),
          docTransfer: nav.transferSize || 0,
          docDecoded: nav.decodedBodySize || 0,
          protocol: nav.nextHopProtocol || null,
          redirects: nav.redirectCount || 0,
        }
      : null,
    resources: { count: resources.length, transferred, byType },
    mixedContent: mixed,
    insecureLinks,
    collectedAt: new Date().toISOString(),
  };
}
