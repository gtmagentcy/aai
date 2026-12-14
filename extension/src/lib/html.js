/**
 * Raw-HTML signal extraction.
 *
 * Deliberately regex-based rather than DOMParser: this runs against the *raw*
 * bytes a non-JavaScript client would receive, we only read a handful of
 * well-known signals, and we never execute or re-serialise anything.
 *
 * Ported from the AgentReady scanner (`src/lib/html.ts`).
 */

export function stripScripts(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ");
}

export function visibleText(html) {
  return decode(
    stripScripts(html)
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " "),
  ).trim();
}

export function getTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decode(m[1].replace(/\s+/g, " ").trim()) || null : null;
}

export function getMeta(html, key) {
  // Attribute values are legally unquoted, single- or double-quoted. Minified
  // HTML uses all three, so every attribute matcher here tolerates all three.
  const re = new RegExp(
    `<meta[^>]+(?:name|property|itemprop)\\s*=\\s*${attrValue(escapeRe(key))}[^>]*>`,
    "i",
  );
  const tag = html.match(re)?.[0];
  if (!tag) return null;
  const c = attr(tag, "content");
  return c ? decode(c.replace(/\s+/g, " ").trim()) || null : null;
}

/** Reads one attribute off a single tag, quoted or not. */
export function attr(tag, name) {
  const m = tag.match(
    new RegExp(`\\b${escapeRe(name)}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, "i"),
  );
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? null;
}

function attrValue(inner) {
  return `(?:"${inner}"|'${inner}'|${inner}(?=[\\s>]))`;
}

export function getLinkRel(html, rel) {
  const re = new RegExp(
    `<link[^>]+rel\\s*=\\s*(?:"[^"]*${escapeRe(rel)}[^"]*"|'[^']*${escapeRe(rel)}[^']*'|${escapeRe(rel)}(?=[\\s>]))[^>]*>`,
    "i",
  );
  const tag = html.match(re)?.[0];
  if (!tag) return null;
  return attr(tag, "href");
}

export function getAnchors(html, base) {
  const out = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = (attr(m[1], "href") ?? "").trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("javascript:")) continue;
    // An absolute-looking href can still be malformed. Validate here or every
    // downstream `new URL(a.href)` throws and takes the whole scan down.
    let href;
    try {
      href = new URL(raw, base).toString();
    } catch {
      continue;
    }
    out.push({ href, text: visibleText(m[2]).slice(0, 120) });
    if (out.length > 800) break;
  }
  return out;
}

export function getJsonLd(html) {
  const out = [];
  const re =
    /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const raw = m[1].trim().replace(/^﻿/, "");
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) out.push(...parsed);
      else out.push(parsed);
    } catch {
      // Malformed JSON-LD is itself a finding; the caller reports it.
      out.push({ __malformed: true, __raw: raw.slice(0, 200) });
    }
  }
  return out;
}

/** Every @type in a JSON-LD graph, including nested nodes and @graph. */
export function jsonLdTypes(nodes) {
  const out = new Set();
  const walk = (n, d = 0) => {
    if (!n || typeof n !== "object" || d > 6) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, d + 1));
    const t = n["@type"];
    if (typeof t === "string") out.add(t);
    else if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && out.add(x));
    Object.values(n).forEach((v) => v && typeof v === "object" && walk(v, d + 1));
  };
  nodes.forEach((n) => walk(n));
  return [...out];
}

/** First node in the graph whose @type matches one of `wanted`. */
export function findJsonLdNode(nodes, wanted) {
  let found = null;
  const walk = (n, d = 0) => {
    if (found || !n || typeof n !== "object" || d > 6) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, d + 1));
    const t = n["@type"];
    const types = typeof t === "string" ? [t] : Array.isArray(t) ? t : [];
    if (types.some((x) => wanted.includes(x))) {
      found = n;
      return;
    }
    Object.values(n).forEach((v) => v && typeof v === "object" && walk(v, d + 1));
  };
  nodes.forEach((n) => walk(n));
  return found;
}

export function headings(html) {
  const out = [];
  const re = /<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    out.push({ level: Number(m[1]), text: visibleText(m[2]).slice(0, 160) });
    if (out.length > 200) break;
  }
  return out;
}

export function getForms(html) {
  const out = [];
  const re = /<form\b([^>]*)>([\s\S]*?)<\/form>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1];
    out.push({
      action: attr(attrs, "action") || null,
      method: (attr(attrs, "method") || "get").toLowerCase(),
      inputs: (m[2].match(/<(input|textarea|select)\b/gi) ?? []).length,
    });
    if (out.length > 20) break;
  }
  return out;
}

const ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  mdash: "—", ndash: "–", hellip: "…", rsquo: "’",
  lsquo: "‘", ldquo: "“", rdquo: "”", eacute: "é",
};

export function decode(s) {
  if (!s) return s;
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(parseInt(d, 10)))
    .replace(/&([a-z][a-z0-9]*);/gi, (full, name) => {
      const v = ENTITIES[name.toLowerCase()];
      return v === undefined ? full : v;
    });
}

function safeChar(code) {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff
    ? String.fromCodePoint(code)
    : "";
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
