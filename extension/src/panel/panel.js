/**
 * The panel: presentation only. Every number comes from the service worker.
 * Page-derived strings are only ever set as text (never as HTML).
 *
 * As the side panel it follows the active tab. Opened as a page with ?tab=<id> it
 * is pinned to that tab (used by the test scripts and screenshots); &view= and
 * &open= pick a view and open a row, for screenshots.
 */
import { fixList } from "../lib/fixlist.js";
import { GROUP_LABEL } from "../lib/seo-score.js";
import { BRAND } from "../brand.js";
import * as dash from "../lib/connect.js";
import { agentRun } from "../lib/agent-run.js";
import { siteAccess } from "../lib/site-access.js";

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const pinnedTab = params.get("tab") ? Number(params.get("tab")) : null;

let report = null;
let currentTab = pinnedTab;
let activeView = params.get("view") || "overview";
let port = null;
let seq = 0;
let site = null; // the site the current tab is on, and the access a scan of it needs
let turn = 0; // the latest scan() call; an older one stops after its awaits

const SHORT = { Discover: "Discover", Act: "Act", "Value before the gate": "Value", Boundaries: "Boundaries", Trust: "Trust" };
const BAND_LINE = {
  Designed: "An agent sets it up and hands over the result.",
  Operable: "An agent does most of the job, then hits a wall.",
  Readable: "An agent can describe it, but sends the person to do the job.",
  Closed: "An agent may read it, but can't act on it or doesn't know the rules.",
};

/** Closed reads amber; Readable and up read green. */
const bandClass = (band) => (band === "Closed" ? "band-low" : "band-ok");

/* ---------------------------------------------------------------- dom helpers */
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const NS = "http://www.w3.org/2000/svg";
function svg(tag, attrs, ...kids) {
  const el = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  el.append(...kids);
  return el;
}
const ext = (href, text) => h("a", { href, target: "_blank", rel: "noopener noreferrer" }, text);
const safeHref = (u) => (/^https?:\/\//i.test(u || "") ? u : null);
const chip = (text, kind = "") => h("span", { class: `chip ${kind}` }, text);
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const chevron = () => svg("svg", { viewBox: "0 0 16 16", width: 12, height: 12, "aria-hidden": "true" }, svg("path", { d: "M6 3.5 10.5 8 6 12.5", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" }));
const deepDive = () => h("span", { class: "dd" }, h("span", { class: "dd-open" }, "Deep dive"), h("span", { class: "dd-close" }, "Close"), chevron());

/** A ring that fills once: value/max, colour, size. */
function ring(value, max, color, size = 84, stroke = 7) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, pct = Math.max(0, Math.min(1, max ? value / max : 0));
  const arc = svg("circle", { class: "arc", cx: size / 2, cy: size / 2, r, fill: "none", stroke: color, "stroke-width": stroke, "stroke-linecap": "round", "stroke-dasharray": c, "stroke-dashoffset": c });
  requestAnimationFrame(() => requestAnimationFrame(() => arc.setAttribute("stroke-dashoffset", String(c * (1 - pct)))));
  return svg("svg", { width: size, height: size, viewBox: `0 0 ${size} ${size}`, "aria-hidden": "true" },
    svg("circle", { cx: size / 2, cy: size / 2, r, fill: "none", stroke: "#f2f2f2", "stroke-width": stroke }), arc);
}
// documented: an untested dimension whose signs were found. A dashed partial arc, for display only: no points.
function miniRing(got, of, untested, documented = false) {
  const size = 30, stroke = 4, r = (size - stroke) / 2, c = 2 * Math.PI * r;
  const base = svg("circle", { cx: 15, cy: 15, r, fill: "none", stroke: untested ? "#dddddd" : "#f2f2f2", "stroke-width": stroke, ...(untested ? { "stroke-dasharray": "3 3" } : {}) });
  const kids = [base];
  if (!untested) kids.push(svg("circle", { cx: 15, cy: 15, r, fill: "none", stroke: "#098969", "stroke-width": stroke, "stroke-linecap": got ? "round" : "butt", "stroke-dasharray": `${c * (of ? got / of : 0)} ${c}` }));
  else if (documented) {
    // About two fifths of the ring in short accent dashes: "documented", not a score.
    const arc = c * 0.4, dash = 3, gap = 2, n = Math.floor(arc / (dash + gap));
    kids.push(svg("circle", { class: "documented", cx: 15, cy: 15, r, fill: "none", stroke: "#098969", "stroke-width": stroke, "stroke-dasharray": `${Array(n).fill(`${dash} ${gap}`).join(" ")} ${c}` }));
  }
  return h("span", { class: `mini${documented ? " is-documented" : ""}` }, svg("svg", { width: size, height: size, viewBox: "0 0 30 30", "aria-hidden": "true" }, ...kids));
}
/** "Documented: keyless mode", at most about 40 characters, for the tile and the Value row. */
function documentedLabel(d, max = 40) {
  const p = d.signPhrase || "";
  const s = p ? `Documented: ${p}` : "Documented";
  return s.length > max ? s.slice(0, max - 1).trimEnd() + "…" : s;
}
function bar(got, of, kind = "", untested = false) {
  return h("div", { class: `track ${kind}${untested ? " untested" : ""}` }, untested ? null : h("i", { style: `width:${of ? Math.round((got / of) * 100) : 0}%` }));
}
const ICONS = {
  page: "M3 2.5h7l3 3v8a.5.5 0 0 1-.5.5h-9.5a.5.5 0 0 1-.5-.5v-10.5a.5.5 0 0 1 .5-.5Z M5.5 8h5 M5.5 10.5h5 M5.5 5.5h2.5",
  headings: "M3 3.5v9 M8 3.5v9 M3 8h5 M10.5 5.5l2-1.5v8.5",
  images: "M2.5 3.5h11v9h-11Z M2.5 10.5l3-3 3 3 2-2 3 3 M10.5 6.2a.7.7 0 1 0 0-.01",
  links: "M6.5 9.5l3-3 M7 5l1-1a2.5 2.5 0 0 1 3.5 3.5l-1 1 M9 11l-1 1a2.5 2.5 0 0 1-3.5-3.5l1-1",
  social: "M11.5 5.5a1.75 1.75 0 1 0 0-.01 M4.5 9.5a1.75 1.75 0 1 0 0-.01 M11.5 13a1.75 1.75 0 1 0 0-.01 M6 8.7l4-2.4 M6 10.3l4 2",
  schema: "M5.5 3c-1.5 0-1.5 1-1.5 2.5S3 7.5 2.5 8c.5.5 1.5 1 1.5 2.5S4 13 5.5 13 M10.5 3c1.5 0 1.5 1 1.5 2.5s1 2 1.5 2.5c-.5.5-1.5 1-1.5 2.5S12 13 10.5 13",
  checks: "M3 4.5l1.2 1.2L6.5 3.5 M3 9.5l1.2 1.2 2.3-2.2 M8.5 4.5h5 M8.5 9.5h5 M8.5 13h5",
  fix: "M9.5 2.5l4 4-6.5 6.5H3v-4Z M8 4l4 4",
  glance: "M1.5 8s2.5-4.5 6.5-4.5S14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z",
  run: "M2.5 4.5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v4.5a2 2 0 0 1-2 2H7l-3 2.5v-2.5h0a1.5 1.5 0 0 1-1.5-1.5Z M5.5 6.75h5",
};
const icon = (name, kind = "") => h("span", { class: `row-ic ${kind}` }, svg("svg", { viewBox: "0 0 16 16", width: 16, height: 16, "aria-hidden": "true" }, svg("path", { d: ICONS[name], fill: "none", stroke: "currentColor", "stroke-width": 1.4, "stroke-linecap": "round", "stroke-linejoin": "round" })));

/** A one-line row that opens into its body. */
function row({ id, ic, icKind, title, sub, body, open = false }) {
  return h("details", { class: "row", id, open },
    h("summary", {}, icon(ic, icKind), h("span", { class: "row-t" }, h("b", {}, title), sub ? h("span", {}, sub) : null), deepDive()),
    h("div", { class: "row-body" }, body));
}

/* ---------------------------------------------------------------- scanning */
function connectPort() {
  port = chrome.runtime.connect({ name: "aai-lens" });
  port.onMessage.addListener(onMessage);
  port.onDisconnect.addListener(() => (port = null));
}
async function scan(force = false, mode = "full") {
  const me = ++turn;
  let t = null;
  if (!pinnedTab) {
    [t] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = t?.id ?? null;
  } else {
    try { t = await chrome.tabs.get(pinnedTab); } catch { /* closed */ }
  }
  // A tab still loading has no committed URL yet; wait for it (up to 20 s) so the right site is asked for.
  for (let i = 0; i < 80 && t && t.status === "loading" && !t.url; i++) {
    await new Promise((r) => setTimeout(r, 250));
    if (me !== turn) return;
    try { t = await chrome.tabs.get(t.id); } catch { break; }
  }
  const url = t?.url || null;
  if (me !== turn) return;
  $("host").textContent = url ? hostOf(url) : "…";
  site = url ? siteAccess(url) : null;
  // A site AAI Lens hasn't been allowed to read: ask first (or show the answer to the icon click's prompt).
  if (site && mode === "full" && !(await chrome.permissions.contains({ origins: site.origins }))) {
    if (me !== turn) return;
    return askAccess(site);
  }
  if (!url) {
    // The icon was clicked on this tab and Chrome still hides its URL: a browser page or a local file.
    const { access: n } = await chrome.storage.session.get("access").catch(() => ({}));
    if (me !== turn) return;
    if (n && n.state === "clicked" && n.tabId === currentTab && Date.now() - n.at < 120000) {
      $("error-body").textContent = "This is a browser page or a local file, which Chrome keeps closed to extensions. Open a website and AAI Lens will scan it.";
      return show("error");
    }
  }
  if (me !== turn) return;
  show("loading");
  $("steps").replaceChildren();
  if (!port) connectPort();
  port.postMessage({ type: "scan", tabId: currentTab, force, mode, seq: ++seq });
}

/** The access screen: ask, waiting for Chrome's prompt, or declined. */
async function askAccess(s) {
  ++seq; // drop any scan still reporting in
  const { access: n } = await chrome.storage.session.get("access").catch(() => ({}));
  const recent = n && n.domain === s.domain && n.tabId === currentTab && Date.now() - n.at < 120000 && ["asking", "declined"].includes(n.state) ? n.state : null;
  const mine = declined.get(s.domain) || 0; // declined from the panel's own Allow button
  const state = recent && n.at > mine ? recent : mine ? "declined" : "ask";
  const files = "robots.txt, llms.txt, agents.md, the sitemap, OpenAPI and MCP";
  const text = {
    ask: [`Allow AAI Lens to read ${s.label}?`, `To score a site, AAI Lens reads its public files the way an AI agent does: ${files}. It needs your OK for each site, and only asks for ${s.label}.`, `Allow on ${s.label}`],
    asking: ["Waiting for your OK", `Chrome is asking whether AAI Lens may read ${s.label}. Choose Allow in the prompt at the top of the window.`, `Allow on ${s.label}`],
    declined: [`AAI Lens can't read ${s.label}`, `Access wasn't allowed, so the AAI checks (${files}) need permission. You can still scan the page on its own.`, "Try again"],
  }[state];
  $("access-title").textContent = text[0];
  $("access-body").textContent = text[1];
  $("access-allow").textContent = text[2];
  document.body.dataset.access = state;
  show("access");
}
const declined = new Map(); // domain -> when the panel's request was declined

/** Ask Chrome for this site. Runs inside the click, which permissions.request needs. */
function allowSite() {
  const s = site;
  if (!s) return scan(true);
  chrome.permissions.request({ origins: s.origins }).then(
    (ok) => { if (ok) { declined.delete(s.domain); scan(true); } else { declined.set(s.domain, Date.now()); askAccess(s); } },
    (e) => { $("error-body").textContent = `Chrome refused the request: ${e?.message || e}`; show("error"); },
  );
}
const hostOf = (u) => { try { const x = new URL(u); return x.host + x.pathname; } catch { return u || ""; } };

function onMessage(m) {
  if (m.seq !== seq) return; // a newer scan has started
  if (m.type === "progress") {
    const steps = $("steps");
    steps.append(h("li", {}, m.label));
    while (steps.children.length > 6) steps.firstChild.remove();
  } else if (m.type === "error") {
    $("error-body").textContent = m.message;
    show("error");
  } else if (m.type === "done") {
    report = m.report;
    window.__report = report; // read by the test scripts
    render();
    show("report");
  }
}
function show(which) {
  $("loading").hidden = which !== "loading";
  $("access").hidden = which !== "access";
  $("error").hidden = which !== "error";
  $("panes").hidden = which !== "report";
  $("tabs").hidden = which !== "report";
  $("foot").hidden = which !== "report";
  document.body.dataset.state = which;
}

/* ---------------------------------------------------------------- render */
function render() {
  $("host").textContent = hostOf(report.url);
  $("host").title = report.url;
  player?.finish();
  $("panes").replaceChildren(
    h("div", { class: "pane", "data-pane": "overview", role: "tabpanel" }, overview()),
    h("div", { class: "pane", "data-pane": "seo", role: "tabpanel" }, seoPane()),
    h("div", { class: "pane", "data-pane": "aai", role: "tabpanel" }, aaiPane()),
    h("div", { class: "pane", "data-pane": "run", role: "tabpanel" }, runPane()),
  );
  select(activeView, false);
  if (params.get("open")) for (const id of params.get("open").split(",")) { const d = document.getElementById(id); if (d) d.open = true; }
}
function select(view, scroll = true) {
  activeView = view;
  for (const b of $("tabs").querySelectorAll("button")) {
    b.setAttribute("aria-selected", String(b.dataset.tab === view));
    b.tabIndex = b.dataset.tab === view ? 0 : -1;
  }
  for (const p of $("panes").children) p.hidden = p.dataset.pane !== view;
  if (scroll) window.scrollTo({ top: 0 });
  if (view === "run") player?.autoplay();
  else player?.finish();
}
/** Jump to a row (and a check inside it), open both, and bring it into view. */
function goto(view, rowId, checkId) {
  select(view);
  const r = document.getElementById(rowId);
  if (!r) return;
  r.open = true;
  const c = checkId ? document.getElementById(checkId) : null;
  if (c) c.open = true;
  requestAnimationFrame(() => {
    (c || r).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    (c || r).querySelector("summary")?.focus({ preventScroll: true });
  });
}
const dimId = (d) => `dim-${d.replace(/\s+/g, "-").toLowerCase()}`;

/* ---------------------------------------------------------------- overview */
function overview() {
  const a = report.aai, s = report.seo;
  const seoPass = s.checks.filter((c) => c.status === "pass").length, seoAll = s.checks.filter((c) => c.status !== "na").length;
  const out = [
    h("div", { class: "art hero", "aria-hidden": "true" }, h("img", { src: "art/hero.jpg", alt: "" })),
    h("section", { class: "card summary", "aria-label": "Verdict" },
      h("p", { class: "eyebrow" }, "Verdict"),
      h("p", { class: "verdict" }, report.verdict),
      h("div", { class: "rings" },
        h("button", { class: "ring-btn", type: "button", onclick: () => select("seo"), "aria-label": `SEO score ${s.score} out of 100. Open the SEO view.` },
          h("span", { class: "ring" }, ring(s.score, 100, "#08090a"), h("span", { class: "ring-n" }, String(s.score), h("small", {}, "/100"))),
          h("span", { class: "ring-k" }, "SEO · this page"), h("span", { class: "ring-s" }, `${seoPass} of ${seoAll} checks pass`)),
        h("button", { class: "ring-btn", type: "button", onclick: () => select("aai"), "aria-label": a ? `AAI score ${a.total} out of 75, ${a.band}. Open the AAI view.` : "AAI score unavailable" },
          h("span", { class: "ring" }, ring(a ? a.total : 0, 75, "#098969"), h("span", { class: "ring-n" }, a ? String(a.total) : "–", h("small", {}, "/75"))),
          h("span", { class: "ring-k" }, "AAI · whole site"), h("span", { class: `ring-s band ${a ? bandClass(a.band) : ""}` }, a ? `${a.band}${a.capped ? " · capped" : ""}` : report.limited ? "needs your OK" : "lint failed"),
          h("span", { class: "ring-hint" }, "of 75 public points")))),
  ];

  if (report.limited) out.push(limitedCard());
  if (a) {
    out.push(h("section", { class: "card", "aria-label": "The five AAI dimensions" },
      h("p", { class: "eyebrow" }, "Five dimensions", h("span", { class: "right" }, ext(`${BRAND.aaiHome}#the-score`, "How it's scored ↗"))),
      h("div", { class: "dims" }, a.dims.map((d) =>
        h("button", { class: "dim-tile", type: "button", onclick: () => goto("aai", dimId(d.id)), title: d.untested && d.signs ? `${documentedLabel(d)} · confirm with a walk-through` : undefined,
          "aria-label": `${d.id}: ${d.untested ? (d.signs ? `${documentedLabel(d)}, not scored: confirm with a walk-through` : "needs a walk-through") : `${fmt(d.got)} of ${d.of}`}. Deep dive.` },
          miniRing(d.got, d.of, d.untested, d.untested && d.signs), h("b", {}, SHORT[d.id]), h("span", {}, d.untested ? (d.signs ? "documented" : "walk-through") : `${fmt(d.got)}/${d.of}`))))));
  }

  out.push(h("button", { class: "run-cta", type: "button", onclick: () => select("run") },
    icon("run", "accent"),
    h("span", { class: "row-t" }, h("b", {}, "Agent run"), h("span", {}, `Watch an agent try ${report.host} for a customer`)),
    h("span", { class: "dd" }, "Play", chevron())));

  const top = topFixes(4);
  if (top.length) {
    const aaiPts = top.filter((f) => f.view === "aai").reduce((n, f) => n + f.pts, 0);
    out.push(row({
      id: "ov-fixes", ic: "fix", icKind: "accent", title: "Fix first",
      sub: `${top.length} fixes${aaiPts ? ` · up to +${fmt(aaiPts)} AAI` : ""}`,
      body: h("ol", { class: "fixes" }, top.map((f) => h("li", {},
        h("button", { type: "button", onclick: () => goto(f.view, f.rowId, f.checkId) }, f.t),
        chip(f.tag, f.view === "aai" ? "accent" : ""),
        h("span", { class: "d" }, f.d)))),
    }));
  }

  const p = report.page;
  out.push(row({
    id: "ov-glance", ic: "glance", title: "At a glance", sub: p.title || "No title",
    body: kv([
      ["Title", textOr(p.title), lenChip(p.titleLength, 15, 65)],
      ["Description", textOr(p.description), lenChip(p.descriptionLength, 70, 165)],
      ["H1", textOr(report.dom.headings.filter((x) => x.level === 1).map((x) => x.text).join(" · "))],
      ["Canonical", canonicalNode(p)],
    ]),
  }));
  out.push(h("p", { class: "fine" }, "AAI score per the open spec, v0.2 · ", ext(BRAND.aaiHome, "What is AAI? ↗")));
  return out;
}
function topFixes(n) {
  const a = report.aai;
  return [
    ...(a ? a.dims.flatMap((d) => d.checks.filter((c) => !c.pass && c.points > 0).map((c) => ({ view: "aai", rowId: dimId(d.id), checkId: `chk-${c.id}`, t: c.label, d: c.detail, tag: `+${fmt(c.points)} AAI`, pts: c.points, w: c.points / 75 }))) : []),
    ...report.seo.checks.filter((c) => c.pointsAtStake > 0).map((c) => ({ view: "seo", rowId: "seo-checks", checkId: `chk-seo-${c.id}`, t: c.label, d: c.detail, tag: `+${fmt(c.pointsAtStake)} SEO`, pts: c.pointsAtStake, w: c.pointsAtStake / 100 })),
  ].sort((x, y) => y.w - x.w).slice(0, n);
}

/* ---------------------------------------------------------------- SEO */
function seoPane() {
  const p = report.page, d = report.dom, s = report.seo;
  const out = [];
  out.push(h("section", { class: "card" },
    h("p", { class: "eyebrow" }, "SEO · this page", h("span", { class: "right num" }, `${s.score}/100`)),
    h("div", { style: "display:flex;flex-direction:column;gap:9px;margin-top:4px" }, Object.entries(s.groups).map(([g, v]) =>
      h("div", { class: "mbar" }, h("span", { style: "width:76px;font-size:12.5px;color:var(--muted)" }, GROUP_LABEL[g] || g), bar(v, 100, "ink"), h("span", { class: "num", style: "width:30px;text-align:right;font-size:12px" }, String(v)))))));

  const robotsBad = /noindex/i.test(p.robotsMeta || "") || /noindex/i.test(p.xRobotsTag || "");
  out.push(row({
    id: "seo-page", ic: "page", icKind: robotsBad ? "warn" : "", title: "Title, description, URL",
    sub: `Title ${p.titleLength || "missing"} · Description ${p.descriptionLength || "missing"} · ${robotsBad ? "noindex" : "indexable"}`,
    body: kv([
      ["Title", textOr(p.title), lenChip(p.titleLength, 15, 65)],
      ["Description", textOr(p.description), lenChip(p.descriptionLength, 70, 165)],
      ["URL", h("span", {}, p.url), p.httpStatus ? chip(`HTTP ${p.httpStatus}`, p.httpStatus < 300 ? "accent" : "warn") : null],
      ["Canonical", canonicalNode(p)],
      ["Robots", textOr(p.robotsMeta, "not set (index, follow)"), /noindex/i.test(p.robotsMeta || "") ? chip("noindex", "warn") : null],
      ["X-Robots-Tag", textOr(p.xRobotsTag, "not set")],
      ["Lang", textOr(p.lang), p.hreflang.length ? chip(`${p.hreflang.length} hreflang`) : null],
      ["Author", textOr(p.author, "not set")],
      ["Keywords", textOr(p.keywords, "not set")],
    ]),
  }));

  const counts = [1, 2, 3, 4, 5, 6].map((l) => d.headings.filter((x) => x.level === l).length);
  out.push(row({
    id: "seo-headings", ic: "headings", icKind: counts[0] !== 1 ? "warn" : "", title: "Headings",
    sub: `${counts[0]} H1 · ${d.headings.length} in total`,
    body: [
      h("div", { class: "counters" }, counts.map((n, i) => h("div", { class: `counter${i === 0 && n !== 1 ? " warn" : ""}` }, h("b", {}, String(n)), h("span", {}, `H${i + 1}`)))),
      d.headings.length
        ? h("ul", { class: "tree" }, d.headings.map((x) => h("li", { class: `h${x.level}${x.hidden ? " hidden" : ""}`, style: `padding-left:${(x.level - 1) * 12}px` }, h("span", { class: "tag" }, `H${x.level}`), h("span", {}, x.text || "(empty)"))))
        : h("p", { class: "quiet" }, "No headings on this page."),
    ],
  }));

  const im = d.images, missing = im.list.filter((i) => i.alt === null);
  out.push(row({
    id: "seo-images", ic: "images", icKind: im.missingAlt ? "warn" : "", title: "Images",
    sub: im.total ? `${im.total} images · ${im.missingAlt ? `${im.missingAlt} without alt` : "all have alt"}` : "No images",
    body: [
      h("div", { class: "counters" },
        h("div", { class: "counter" }, h("b", {}, String(im.total)), h("span", {}, "images")),
        h("div", { class: "counter" }, h("b", {}, String(im.total - im.missingAlt - im.emptyAlt)), h("span", {}, "with alt")),
        h("div", { class: `counter${im.missingAlt ? " warn" : ""}` }, h("b", {}, String(im.missingAlt)), h("span", {}, "no alt")),
        h("div", { class: "counter" }, h("b", {}, String(im.emptyAlt)), h("span", {}, 'alt=""'))),
      missing.length ? h("details", { class: "sub", open: true }, h("summary", {}, `Without alt (${missing.length})`), imgList(missing.slice(0, 40))) : null,
      im.list.length ? h("details", { class: "sub" }, h("summary", {}, `All images (${im.list.length})`), imgList(im.list.slice(0, 120))) : null,
    ],
  }));

  const ls = d.linkStats, uniq = new Set(d.anchors.map((x) => x.href)).size;
  out.push(row({
    id: "seo-links", ic: "links", title: "Links",
    sub: `${ls.internal} internal · ${ls.external} external · ${ls.nofollow} nofollow`,
    body: [
      h("div", { class: "counters" },
        h("div", { class: "counter" }, h("b", {}, String(ls.internal)), h("span", {}, "internal")),
        h("div", { class: "counter" }, h("b", {}, String(ls.external)), h("span", {}, "external")),
        h("div", { class: "counter" }, h("b", {}, String(uniq)), h("span", {}, "unique")),
        h("div", { class: "counter" }, h("b", {}, String(ls.nofollow)), h("span", {}, "nofollow")),
        h("div", { class: `counter${ls.emptyAnchor ? " warn" : ""}` }, h("b", {}, String(ls.emptyAnchor)), h("span", {}, "no text"))),
      linkList("Internal", d.anchors.filter((x) => x.internal)),
      linkList("External", d.anchors.filter((x) => !x.internal)),
    ],
  }));

  const og = p.og, tw = p.twitter;
  const ogImage = safeHref(og.find((m) => m.key.toLowerCase() === "og:image")?.content);
  out.push(row({
    id: "seo-social", ic: "social", icKind: og.length < 3 ? "warn" : "", title: "Social cards",
    sub: `Open Graph ${og.length} tags · Twitter ${tw.length} tags`,
    body: [
      ogImage ? h("img", { class: "ogimg", src: ogImage, alt: "The og:image of this page", referrerpolicy: "no-referrer" }) : null,
      h("p", { class: "row-q" }, "Open Graph"),
      og.length ? kv(og.map((m) => [m.key, h("span", {}, m.content)])) : h("p", { class: "missing" }, "No Open Graph tags."),
      h("p", { class: "row-q" }, "Twitter / X"),
      tw.length ? kv(tw.map((m) => [m.key, h("span", {}, m.content)])) : h("p", { class: "quiet" }, "No twitter: tags; X falls back to Open Graph."),
    ],
  }));

  const blocks = d.jsonld, types = schemaTypes(blocks);
  out.push(row({
    id: "seo-schema", ic: "schema", icKind: blocks.length ? "" : "warn", title: "Schema (JSON-LD)",
    sub: types.length ? types.slice(0, 4).join(", ") + (types.length > 4 ? ` +${types.length - 4}` : "") : "No JSON-LD",
    body: [
      types.length ? h("div", { class: "pills" }, types.map((t) => chip(t))) : h("p", { class: "missing" }, "No JSON-LD on this page."),
      d.microdata ? h("p", { class: "quiet" }, `${d.microdata} microdata item(s) as well.`) : null,
      blocks.map((b, i) => h("details", { class: "sub" }, h("summary", {}, b.__malformed ? `Block ${i + 1}: malformed JSON` : `Block ${i + 1}: ${schemaTypes([b]).join(", ") || "untyped"}`), h("pre", { tabindex: "0", "aria-label": `JSON-LD block ${i + 1}` }, b.__malformed ? b.__raw : JSON.stringify(b, null, 2).slice(0, 8000)))),
    ],
  }));

  const checks = [...s.checks].sort((x, y) => order(x.status) - order(y.status) || (y.pointsAtStake || 0) - (x.pointsAtStake || 0));
  const open = checks.filter((c) => c.status === "fail" || c.status === "warn").length;
  out.push(row({
    id: "seo-checks", ic: "checks", icKind: open ? "warn" : "accent", title: "SEO checks",
    sub: `${checks.filter((c) => c.status === "pass").length} pass · ${open} to fix`,
    body: h("div", { class: "checks" }, checks.map(seoCheck)),
  }));
  return out;
}
const order = (st) => ({ fail: 0, warn: 1, pass: 2, na: 3 })[st] ?? 4;
function seoCheck(c) {
  const bad = c.status === "fail" || c.status === "warn";
  return h("details", { class: "check", id: `chk-seo-${c.id}` },
    h("summary", {}, h("span", { class: `dot ${c.status}`, role: "img", "aria-label": c.status }), h("span", { class: "ck-t" }, c.label), c.pointsAtStake ? chip(`+${fmt(c.pointsAtStake)}`) : chip(c.status === "na" ? "n/a" : "ok", c.status === "pass" ? "accent" : "")),
    h("div", { class: "ck-body" },
      h("div", { class: "ck-found" }, c.detail),
      c.consequence ? h("div", {}, h("span", { class: "ck-label" }, "Why it matters"), h("div", { class: "ck-why" }, c.consequence)) : null,
      bad && c.fix ? h("div", { class: "ck-fix warn" }, h("span", { class: "ck-label" }, "The fix"), c.fix) : null));
}
function imgList(list) {
  return h("ul", { class: "list" }, list.map((i) => {
    const src = safeHref(i.src);
    return h("li", { class: "img-row" },
      src ? h("img", { src, alt: "", loading: "lazy", referrerpolicy: "no-referrer" }) : h("span", { style: "width:36px" }),
      h("div", { style: "min-width:0" },
        h("div", { class: "t" }, i.alt === null ? h("span", { class: "missing" }, "no alt attribute") : i.alt === "" ? h("span", { class: "quiet" }, 'alt="" (decorative)') : i.alt),
        h("div", { class: "u" }, (i.src || "").slice(0, 160))));
  }));
}
function linkList(label, list) {
  if (!list.length) return null;
  return h("details", { class: "sub" }, h("summary", {}, `${label} (${list.length})`),
    h("ul", { class: "list" }, list.slice(0, 300).map((x) => h("li", {},
      h("div", { class: "t" }, x.text || h("span", { class: "missing" }, "(no anchor text)"), /nofollow/.test(x.rel) ? [" ", chip("nofollow", "warn")] : null),
      h("div", { class: "u" }, x.href)))));
}
function schemaTypes(nodes) {
  const out = new Set();
  const walk = (n, depth = 0) => {
    if (!n || typeof n !== "object" || depth > 6) return;
    if (Array.isArray(n)) return n.forEach((x) => walk(x, depth + 1));
    const t = n["@type"];
    if (typeof t === "string") out.add(t);
    else if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && out.add(x));
    Object.values(n).forEach((v) => v && typeof v === "object" && walk(v, depth + 1));
  };
  nodes.forEach((n) => walk(n));
  return [...out];
}
function kv(rows) {
  return h("div", { class: "kv" }, rows.map(([k, v, extra]) => h("div", { class: "r" }, h("div", { class: "k" }, k), h("div", { class: "v" }, v, extra ? h("div", { class: "meta" }, extra) : null))));
}
const textOr = (v, missing = "missing") => (v ? h("span", {}, v) : h("span", { class: missing === "missing" ? "missing" : "quiet" }, missing));
const lenChip = (n, lo, hi) => (n ? chip(`${n} characters`, n >= lo && n <= hi ? "accent" : "warn") : null);
function canonicalNode(p) {
  if (!p.canonical) return h("span", { class: "missing" }, "missing");
  const norm = (u) => { try { const x = new URL(u); return x.origin + x.pathname.replace(/\/$/, ""); } catch { return u; } };
  const self = norm(p.canonical) === norm(p.url);
  return h("span", {}, p.canonical, " ", chip(self ? "self" : "points elsewhere", self ? "accent" : "warn"));
}

/** Page-only report: what's missing and the button that asks for it. */
function limitedCard() {
  return h("section", { class: "card limited", "aria-label": "Page only" },
    h("p", { class: "eyebrow" }, "Page only"),
    h("p", {}, `No request was made to ${report.limited.site}. Every AAI check needs its public files, so they wait for your OK. The SEO score is from the page alone: robots.txt and the response headers weren't read.`),
    h("button", { class: "btn primary", type: "button", onclick: allowSite }, `Allow on ${report.limited.site} and scan`));
}

/* ---------------------------------------------------------------- AAI */
function aaiPane() {
  const a = report.aai;
  if (!a && report.limited) return [limitedCard()];
  if (!a) return [h("section", { class: "card" }, h("p", { class: "missing" }, report.aaiError || "The AAI lint couldn't read this site."))];
  const out = [h("section", { class: "card" },
    h("div", { class: "aai-head" },
      h("span", { class: "ring" }, ring(a.total, 75, "#098969", 96, 8), h("span", { class: "ring-n" }, String(a.total), h("small", {}, "/75"))),
      h("div", {}, h("p", { class: "eyebrow" }, `AAI · ${report.host || "whole site"}`), h("div", { class: `band-name ${bandClass(a.band)}` }, a.band), h("div", { class: "band-line" }, BAND_LINE[a.band] || ""))),
    a.capped ? h("div", { class: "cap" }, "robots.txt blocks AI crawlers from /, so the score is capped at 10.") : null,
    h("p", { class: "note" }, `${a.passed} of ${a.totalChecks} checks pass. The public 75 of 100 points, with the same checks and weights as `,
      ext(BRAND.aaiRepo, "npx @gtmagentcy/aai"), ". The last 25 (value before the gate) need a walk-through of the product."))];

  for (const d of a.dims) {
    const failing = d.checks.filter((c) => !c.pass).length;
    out.push(h("details", { class: "row", id: dimId(d.id) },
      h("summary", {},
        miniRing(d.got, d.of, d.untested, d.untested && d.signs),
        h("span", { class: "row-t" }, h("b", {}, d.id), h("span", {}, d.untested ? (d.signs ? `${documentedLabel(d)} · confirm with a walk-through` : "Needs a walk-through · not in this score") : `${fmt(d.got)} of ${d.of} points · ${failing ? `${failing} to fix` : "all pass"}`)),
        deepDive()),
      h("div", { class: "row-body" },
        h("p", { class: "row-q" }, d.question, " ", ext(d.learnMore, "The spec ↗")),
        d.untested && d.signs ? firstValueBlock(a.meta.firstValue) : null,
        h("div", { class: "checks" }, d.checks.map((c) => aaiCheck(c, d))))));
  }
  out.push(h("p", { class: "fine" }, `Lint run on ${a.url} · ${a.meta.pagesChecked.length} page(s) checked`));
  return out;
}
/** "What an agent gets before an account": quoted from the site's own agent files, never invented. */
function firstValueBlock(fv) {
  if (!fv) return null;
  // Each quote once: a sentence that says two things (what it creates, and the hand-over) is shown the first time.
  const shown = new Set();
  const q = (x) => {
    if (shown.has(x.quote)) return h("small", { class: "fv-src" }, `(${x.where}, quoted above)`);
    shown.add(x.quote);
    return h("span", { class: "fv-q" }, h("q", {}, x.quote), h("small", {}, ` · ${x.where}`));
  };
  const row = (k, v) => (v ? h("div", { class: "fv-row" }, h("span", { class: "ck-label" }, k), v) : null);
  const t = fv.tools;
  const tools = t ? h("div", {},
    t.cli ? h("div", {}, h("code", {}, t.cli.package), " ", t.cli.commands.slice(0, 8).map((c) => h("code", { class: "fv-cmd" }, c))) : null,
    t.mcp ? h("div", {}, `MCP: ${t.mcp.count} tool${t.mcp.count === 1 ? "" : "s"} listed (${t.mcp.names.join(", ")}${t.mcp.count > t.mcp.names.length ? ", …" : ""})${t.mcp.signIn ? ", after the person signs in" : ""}`, h("small", {}, ` · ${t.mcp.where}`)) : null) : null;
  return h("div", { class: "fv", "aria-label": "What an agent gets before an account" },
    h("p", { class: "fv-h" }, "What an agent gets before an account"),
    row("What it creates", fv.creates.length ? h("div", {}, h("b", {}, fv.creates.map((c) => c.phrase).join(" with ")), " ", q(fv.creates[0])) : null),
    row("Limits", fv.limits.length ? h("div", {}, h("b", {}, fv.limits.map((l) => l.phrase).join(" · ")), " ", q(fv.limits[0])) : null),
    row("The hand-over", fv.handover.length ? h("div", {}, h("b", {}, `The person ${fv.handover.map((x) => x.how).join(", or ")}`), " ", q(fv.handover[0])) : null),
    row("Tools", tools),
    h("p", { class: "fv-note" }, "From the site's own agent files. Not scored: only a walk-through scores value before the gate."));
}
function aaiCheck(c, d) {
  const status = c.pass ? "pass" : d.untested ? "info" : "fail";
  return h("details", { class: "check", id: `chk-${c.id}` },
    h("summary", {},
      h("span", { class: `dot ${status}`, role: "img", "aria-label": c.pass ? "passes" : d.untested ? "signal only" : "fails" }),
      h("span", { class: "ck-t" }, c.label, h("small", {}, c.detail)),
      chip(c.points ? `${fmt(c.points)} pts` : "signal", c.pass ? "accent" : c.points ? "warn" : "")),
    h("div", { class: "ck-body" },
      c.why ? h("div", {}, h("span", { class: "ck-label" }, "Why it matters"), h("div", { class: "ck-why" }, c.why)) : null,
      !c.pass && c.fix ? h("div", { class: "ck-fix" }, h("span", { class: "ck-label" }, "The fix"), c.fix) : null,
      h("div", { class: "ck-links" }, c.pass ? null : c.links.map((l) => ext(l.href, `${l.label.split("/").pop()} template ↗`)), ext(d.learnMore, `${d.id} in the spec ↗`))));
}

/* ---------------------------------------------------------------- Agent run */
const reduceMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
let player = null;

function runPane() {
  const run = agentRun(report);
  window.__run = run; // read by the test scripts
  const strip = h("ol", { class: "run-dims", "aria-label": "AAI dimensions this run touches" },
    run.dims.map((d) => h("li", { "data-dim": d.id, "data-final": d.status }, h("i", { "aria-hidden": "true" }), d.short, h("span", { class: "sr" }, `: ${d.status === "idle" ? "not reached" : d.status === "pass" ? "passed" : d.status === "fail" ? "failed" : "partly"}`))));
  const log = h("div", { class: "run-log", role: "log", tabindex: "0", "aria-label": `Simulated agent conversation about ${run.host}` },
    run.messages.map(runMsg));
  const replay = h("button", { class: "run-btn", type: "button", "data-run": "replay" }, svg("svg", { viewBox: "0 0 16 16", width: 12, height: 12, "aria-hidden": "true" }, svg("path", { d: "M2.5 8a5.5 5.5 0 1 0 1.6-3.9M2.5 1.5V5H6", fill: "none", stroke: "currentColor", "stroke-width": 1.6, "stroke-linecap": "round", "stroke-linejoin": "round" })), "Replay");
  const skip = h("button", { class: "run-btn", type: "button", "data-run": "skip", "aria-label": "Skip to the end of the run" }, "Skip");
  player = makePlayer(log, strip, skip);
  replay.addEventListener("click", () => player.play());
  skip.addEventListener("click", () => player.finish());
  return [
    h("section", { class: "card run-head" },
      h("p", { class: "eyebrow" }, "Agent run", h("span", { class: "right" }, "Simulated from this scan")),
      h("p", { class: "run-lede" }, `How an AI agent would handle ${run.host} for a customer, step by step, using only what this scan found. No AI model is called.`),
      strip),
    h("div", { class: "run-chat" },
      h("div", { class: "run-bar" }, h("span", { class: "run-dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), h("span", { class: "run-app" }, "Assistant"), h("span", { class: "run-ctrl" }, replay, skip)),
      log),
  ];
}

function runMsg(m) {
  if (m.kind === "user") return h("div", { class: "run-user" }, m.text);
  if (m.kind === "ai") return h("div", { class: "run-ai" }, m.text);
  if (m.kind === "tool") {
    return h("div", { class: `run-step is-${m.status}`, "data-dim": m.dim, "data-status": m.status },
      h("div", { class: "run-tool" },
        h("span", { class: `run-ic run-ic--${m.icon}`, "aria-hidden": "true" }),
        h("span", { class: "run-tool-l" }, m.label),
        h("span", { class: `run-tool-t${m.code ? " code" : ""}` }, m.target),
        h("span", { class: "run-st" }, m.word)),
      h("div", { class: "run-found", dir: "auto" }, m.found));
  }
  const good = m.outcome === "done";
  return h("div", { class: `run-result ${good ? "is-ok" : "is-bad"}` },
    h("span", { class: "run-res-ic", "aria-hidden": "true" }),
    h("div", { class: "run-res-b" },
      h("b", {}, m.title),
      m.score
        ? h("div", { class: "run-score" }, h("span", { class: "num" }, `AAI ${m.score.total}/${m.score.of}`), " · ", m.score.band, m.score.capped ? " · capped" : "")
        : h("div", { class: "run-score" }, "No AAI score: the page didn't load"),
      m.score ? h("button", { class: "run-link", type: "button", onclick: () => select("aai") }, "What would change this →") : null));
}

/** Plays the log: messages arrive one by one, typing dots before the agent speaks, a spinner on each step. */
function makePlayer(log, strip, skipBtn) {
  let timers = [];
  let played = false;
  const items = [...log.children];
  const later = (fn, ms) => timers.push(setTimeout(fn, ms));
  const toBottom = (smooth) => {
    if (log.scrollHeight <= log.clientHeight) return;
    log.scrollTo({ top: log.scrollHeight, behavior: smooth && !reduceMotion() ? "smooth" : "auto" });
  };
  function lightDims(final) {
    for (const li of strip.children) {
      if (final) { li.dataset.status = li.dataset.final; continue; }
      const seen = items.filter((el) => el.dataset.dim === li.dataset.dim && el.classList.contains("is-show")).map((el) => el.dataset.status).filter((s) => s !== "info");
      const partial = items.some((el) => el.dataset.dim === li.dataset.dim && el.classList.contains("is-show") && el.dataset.status === "info");
      li.dataset.status = !seen.length && !partial ? "idle" : partial || (seen.includes("pass") && seen.includes("fail")) ? "mixed" : seen.includes("fail") ? "fail" : "pass";
    }
  }
  function stop() {
    timers.forEach(clearTimeout);
    timers = [];
    log.querySelectorAll(".run-typing").forEach((n) => n.remove());
    log.querySelectorAll(".is-run").forEach((n) => n.classList.remove("is-run"));
  }
  function finish() {
    stop();
    played = true;
    for (const el of items) el.classList.remove("is-wait", "is-show");
    log.removeAttribute("aria-busy");
    lightDims(true);
    skipBtn.disabled = true;
    requestAnimationFrame(() => toBottom(false));
  }
  function play() {
    if (reduceMotion()) return finish();
    stop();
    played = true;
    skipBtn.disabled = false;
    for (const el of items) { el.classList.remove("is-show"); el.classList.add("is-wait"); }
    lightDims(false);
    log.scrollTop = 0;
    log.setAttribute("aria-busy", "true");
    let t = 300;
    for (const el of items) {
      const kind = el.className.split(" ")[0];
      const len = el.textContent.length;
      if (kind === "run-ai" || kind === "run-result") {
        later(() => {
          const dots = h("div", { class: "run-typing", "aria-hidden": "true" }, h("i"), h("i"), h("i"));
          log.insertBefore(dots, el);
          toBottom(true);
        }, t);
        t += 650;
      }
      later(() => {
        el.previousElementSibling?.classList.contains("run-typing") && el.previousElementSibling.remove();
        el.classList.remove("is-wait");
        el.classList.add("is-show");
        if (kind === "run-step") { el.classList.add("is-run"); later(() => { el.classList.remove("is-run"); lightDims(false); }, 600); }
        toBottom(true);
      }, t);
      t += kind === "run-user" ? Math.min(1500, 600 + len * 8) : kind === "run-step" ? 950 : kind === "run-ai" ? Math.min(2600, 600 + len * 12) : 900;
    }
    later(finish, t + 300);
  }
  return {
    play,
    finish: () => { if (timers.length) finish(); },
    autoplay: () => { if (!played) (params.get("run") === "final" ? finish() : play()); },
  };
}

/* ---------------------------------------------------------------- connect (optional) */
async function openConnect() {
  const dlg = $("connect");
  const saved = (await chrome.storage?.local.get("dashboard").catch(() => ({})))?.dashboard || dash.DEFAULT_DASHBOARD;
  const status = h("div", { class: "status", role: "status" }, "Not connected. Nothing has been sent.");
  const input = h("input", { type: "url", value: saved, spellcheck: "false", "aria-describedby": "cx-where" });
  const actions = h("div", { class: "actions", hidden: true });
  const say = (msg, kind = "") => { status.className = `status ${kind}`; status.textContent = msg; };
  const base = () => dash.normalizeBase(input.value);
  const site = report ? dash.siteKey(report.url) : "";

  async function check() {
    try {
      const b = base();
      await chrome.storage?.local.set({ dashboard: b }).catch(() => {});
      say("Checking…");
      await dash.ping(b);
      say(`Connected to the AAI dashboard at ${b}.`, "ok");
      actions.hidden = false;
      try {
        const f = await dash.funnel(b, report.url);
        statBox.replaceChildren(stat(f.journeys, "agent journeys"), stat(f.acted, "acted"), stat(f.firstValue, "first value"));
        statWrap.hidden = false;
      } catch { statWrap.hidden = true; }
    } catch (e) {
      actions.hidden = true;
      say(e.message, "bad");
    }
  }
  const stat = (n, label) => h("div", { class: "counter" }, h("b", {}, String(n)), h("span", {}, label));
  const statBox = h("div", { class: "stat" });
  const statWrap = h("div", { hidden: true }, h("p", { class: "lede", style: "margin-bottom:6px" }, `${site} in the dashboard, last 30 days`), statBox);
  const template = h("select", { "aria-label": "Flow template" }, dash.FLOW_TEMPLATES.map((t) => h("option", { value: t.key }, t.label)));

  async function run(btn, fn) {
    btn.disabled = true;
    try { await fn(); } catch (e) { say(e.message, "bad"); } finally { btn.disabled = false; }
  }
  const sendBtn = h("button", { class: "btn accent", type: "button" }, `Open ${site} in the dashboard`);
  sendBtn.addEventListener("click", () => run(sendBtn, async () => {
    say("Sending the page URL; the dashboard is running the lint…");
    const r = await dash.sendSite(base(), report.url);
    say(`Sent. The dashboard scored it ${r.total ?? "?"}/75${r.band ? ` (${r.band})` : ""}. Opening it…`, "ok");
    chrome.tabs.create({ url: base() + "/" });
  }));
  const flowBtn = h("button", { class: "btn", type: "button" }, "Start a flow");
  flowBtn.addEventListener("click", () => run(flowBtn, async () => {
    const f = await dash.startFlow(base(), template.value, report.url);
    say(`Flow "${f.name}" created for ${site} with ${f.nodes} steps. Open the dashboard's Flows view to set what done means.`, "ok");
  }));
  actions.append(sendBtn, h("div", { class: "row2" }, h("label", {}, "Track an agent flow for this site", template), flowBtn), statWrap);

  const checkBtn = h("button", { class: "btn", type: "button" }, "Check");
  checkBtn.addEventListener("click", () => run(checkBtn, check));
  const copyBtn = h("button", { class: "btn", type: "button" }, "Copy");
  copyBtn.addEventListener("click", async () => toast((await copy(dash.CLAUDE_MCP_COMMAND)) ? "Command copied." : "Couldn't copy."));
  const closeBtn = h("button", { class: "close", type: "button", "aria-label": "Close" }, "✕");
  closeBtn.addEventListener("click", () => dlg.close());

  dlg.replaceChildren(
    h("div", { class: "cx-art", "aria-hidden": "true" }, h("img", { src: "art/hero.jpg", alt: "" })),
    closeBtn,
    h("div", { class: "cx" },
      h("h2", { id: "connect-title" }, "Connect to your AAI dashboard"),
      h("p", { class: "lede" }, "Optional. AAI Lens does everything on its own; this links it to the AAI dashboard, the open-source app where you build a site's agent flows and watch what agents actually do on it. No account."),
      h("ul", { class: "what" },
        h("li", {}, "Send this page to the dashboard's builder: it drafts llms.txt, agents.md, openapi.json and the MCP card."),
        h("li", {}, "Start an agent flow for this site (sign-up, demo or checkout) and see where agents stop."),
        h("li", {}, "See agent journeys for this site from the last 30 days.")),
      h("div", { class: "row2" }, h("label", {}, "Dashboard address", input), checkBtn),
      h("p", { class: "privacy", id: "cx-where" }, "Not running? Start it with ", h("code", {}, "npx @gtmagentcy/aai serve"), ". Nothing is sent until you press a button, and only to this address: the page URL, or the site name."),
      status,
      actions,
      h("hr", { class: "sep" }),
      h("p", {}, h("b", {}, "Prefer your agent? "), "The hosted AAI MCP server scores sites and drafts the files inside Claude, ChatGPT or Cursor. No install, no account."),
      h("div", { class: "copyline" }, h("code", {}, dash.CLAUDE_MCP_COMMAND), copyBtn),
      h("p", { class: "privacy" }, "Want it built with you? ", ext(BRAND.aaiHome, "GTMagentcy builds AAI for B2B SaaS ↗"))),
  );
  dlg.showModal();
  input.focus();
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") check(); });
}

/* ---------------------------------------------------------------- actions */
async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h("textarea", { style: "position:fixed;opacity:0" });
    ta.value = text;
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  }
}
function toast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), 2000);
}

$("copy-fixes").addEventListener("click", async () => {
  if (!report) return;
  const md = fixList(report);
  window.__fixList = md;
  toast((await copy(md)) ? "Fix list copied. Paste it into your coding agent." : "Couldn't copy. Try again.");
});
$("open-connect").addEventListener("click", openConnect);
$("rescan").addEventListener("click", () => scan(true));
$("error-retry").addEventListener("click", () => scan(true));
$("access-allow").addEventListener("click", allowSite);
$("access-page").addEventListener("click", () => scan(true, "page"));
// A grant from the icon click's prompt, from the Allow button, or from chrome://extensions: scan again.
chrome.permissions.onAdded.addListener(() => scan(false));
chrome.permissions.onRemoved.addListener(() => scan(false));
chrome.storage.onChanged.addListener((changes, area) => {
  const n = area === "session" && changes.access?.newValue;
  if (n && (!pinnedTab || n.tabId === pinnedTab) && n.state !== "granted") scan(false);
});
$("tabs").addEventListener("click", (e) => { const b = e.target.closest("button[data-tab]"); if (b) select(b.dataset.tab); });
$("tabs").addEventListener("keydown", (e) => {
  if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
  const tabs = [...$("tabs").querySelectorAll("button")];
  const i = tabs.findIndex((b) => b.dataset.tab === activeView);
  const next = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length];
  select(next.dataset.tab);
  next.focus();
});

if (!pinnedTab) {
  chrome.tabs.onActivated.addListener(() => scan(false));
  // Single-page apps change the URL first and render after; wait a beat so the scan sees the new page.
  let settle = null;
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (tabId !== currentTab || info.status !== "complete" || !tab.active) return;
    clearTimeout(settle);
    settle = setTimeout(() => scan(false), 300);
  });
}
scan(false);
