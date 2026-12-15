/**
 * The service worker: runs a scan for the panel and streams progress back.
 *
 * Nothing leaves the browser except requests to the site being scanned (its
 * page, robots.txt, llms.txt, agents.md, sitemap, OpenAPI and MCP locations, and
 * up to five of its own pages that look like the core flow), and, unless the
 * person turns it off, anonymous usage counts with no site in them
 * (src/lib/usage.js). Every request is made with `credentials: "omit"`, and only
 * to a site the person has allowed (optional host permissions, asked one site
 * at a time).
 */
import { BRAND } from "./brand.js";
import { collectPage } from "./collect.js";
import { analyze, analyzePage } from "./lib/scan.js";
import { siteAccess } from "./lib/site-access.js";
import { createUsage, scanSummary, errorKind } from "./lib/usage.js";

/* ---------------------------------------------------------------- usage counts (src/lib/usage.js) */
const usage = createUsage({
  storage: chrome.storage.local,
  fetch: (...a) => globalThis.fetch(...a),
  version: chrome.runtime.getManifest().version,
  store: !!chrome.runtime.getManifest().update_url, // only a Web Store install sends to the collector
});
const count = (ev, props) => { usage.track(ev, props).catch(() => {}); };
// The short "why did you remove it?" page. It carries the version, nothing else.
chrome.runtime.setUninstallURL?.(`https://gtmagentcy.com/aai-lens/uninstalled/?v=${chrome.runtime.getManifest().version}`)?.catch?.(() => {});
chrome.runtime.onStartup?.addListener(() => usage.flush().catch(() => {}));
// The panel and the welcome page report their events here, so one queue has one writer.
chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "usage") count(msg.ev, msg.props);
  else if (msg?.type === "usage-set") usage.setEnabled(!!msg.on).catch(() => {});
  else if (msg?.type === "usage-flush") usage.flush().catch(() => {});
});
// A page holding this port open closed (the panel, the welcome page): send what is queued.
chrome.runtime.onConnect.addListener((port) => {
  if (!port.name.startsWith("aai-lens-usage:")) return;
  port.onDisconnect.addListener(() => usage.flush().catch(() => {}));
});
// A grant from the icon's prompt, the panel's Allow button or chrome://extensions. Never which site.
chrome.permissions.onAdded.addListener((p) => { if (p?.origins?.length) count("access", { result: "granted" }); });

const UA_RULE_ID = 7314;
const cache = new Map(); // tabId -> last report for that tab's URL

/*
 * The toolbar icon (and ⌥⇧L) opens the panel from here rather than through
 * openPanelOnActionClick, so the click is a user gesture this worker sees: it
 * grants activeTab on the page, and it is the moment to ask Chrome for access to
 * this one site, the first time only. Chrome remembers a grant and doesn't ask
 * again; `request` resolves at once for a site already allowed.
 */
chrome.runtime.onInstalled.addListener((details) => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
  // First install only (not updates): a tab with how to pin, open and use Lens.
  if (details?.reason === "install") count("install");
  else if (details?.reason === "update" && details.previousVersion !== chrome.runtime.getManifest().version) count("update", { from: details.previousVersion });
  if (details?.reason === "install") {
    chrome.tabs.create({ url: chrome.runtime.getURL("src/welcome/welcome.html") }).catch(() => {});
  }
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});

chrome.action.onClicked.addListener((tab) => {
  // Both calls run inside the click's gesture, before anything is awaited.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
  count("panel_open", { via: "action" });
  const site = tab.url ? siteAccess(tab.url) : null;
  if (!site) return note({ tabId: tab.id, state: "clicked" });
  note({ tabId: tab.id, domain: site.domain, state: "asking" });
  chrome.permissions.request({ origins: site.origins }).then(
    (ok) => note({ tabId: tab.id, domain: site.domain, state: ok ? "granted" : "declined" }),
    (e) => note({ tabId: tab.id, domain: site.domain, state: "error", message: String(e?.message || e) }),
  );
});

/** What happened on the last icon click, for the panel (which may still be opening). */
function note(access) {
  return chrome.storage.session.set({ access: { ...access, at: Date.now() } }).catch(() => {});
}

chrome.tabs.onRemoved.addListener((tabId) => cache.delete(tabId));
chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.url) cache.delete(tabId);
});

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "aai-lens") return;
  port.onMessage.addListener(async (msg) => {
    const send = (m) => {
      try { port.postMessage({ ...m, seq: msg.seq }); } catch { /* panel closed mid-scan */ }
    };
    if (msg.type !== "scan") return;
    const t0 = Date.now();
    // Counts only: the mode, bands and buckets, never the URL or the site (src/lib/usage.js).
    const done = (report, cached = false) => count("scan_done", scanSummary(report, { mode: msg.mode, ms: Date.now() - t0, cached }));
    try {
      const tab = await getTab(msg.tabId);
      if (!tab) { count("scan_error", { kind: "no_tab" }); return send({ type: "error", message: "No active tab." }); }
      if (msg.mode === "page") {
        const report = await runPageOnly(tab, (label) => send({ type: "progress", label }));
        send({ type: "done", report });
        return done(report);
      }
      const hit = cache.get(tab.id);
      if (!msg.force && hit && hit.url === tab.url) { send({ type: "done", report: hit.report, cached: true }); return done(hit.report, true); }
      const report = await runScan(tab, (label) => send({ type: "progress", label }));
      cache.set(tab.id, { url: tab.url, report });
      send({ type: "done", report });
      done(report);
    } catch (e) {
      send({ type: "error", message: String(e?.message || e) });
      count("scan_error", { kind: errorKind(e?.message || e) });
    }
  });
});

async function getTab(tabId) {
  if (tabId) {
    try { return await chrome.tabs.get(tabId); } catch { /* fall through */ }
  }
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab ?? null;
}

const BLOCKED_SCHEME = /^(chrome|chrome-extension|edge|about|devtools|view-source|data|blob|file):/i;
const BLOCKED_HOST = /^(chromewebstore\.google\.com|chrome\.google\.com)$/i;

/** A tab that is still loading has no committed URL yet; wait for it (up to 20 s). */
async function settled(tab, progress) {
  for (let i = 0; i < 80 && tab.status === "loading" && (tab.pendingUrl || !tab.url); i++) {
    if (i === 0) progress("Waiting for the page to finish loading");
    await new Promise((r) => setTimeout(r, 250));
    try { tab = await chrome.tabs.get(tab.id); } catch { break; }
  }
  return tab;
}

async function runScan(tab, progress) {
  tab = await settled(tab, progress);
  if (/\.pdf([?#]|$)/i.test(tab.url || tab.pendingUrl || "")) {
    throw new Error("This is a PDF. AAI Lens reads web pages; open the page that links to it and scan that.");
  }
  if (!tab.url || BLOCKED_SCHEME.test(tab.url)) throw new Error(unsupported(tab.url || ""));
  const pageUrl = new URL(tab.url);
  if (BLOCKED_HOST.test(pageUrl.host)) throw new Error("Chrome doesn't let extensions read the Web Store. Try any other site.");

  const site = siteAccess(tab.url);
  if (site && !(await chrome.permissions.contains({ origins: site.origins }))) {
    throw new Error(`AAI Lens needs your OK to read ${site.label}. Click the AAI Lens icon in the toolbar on this page and choose Allow.`);
  }

  progress("Reading the rendered page");
  const dom = await collectDom(tab.id);
  return withAgentUA(pageUrl.host, () =>
    analyze({ dom, url: tab.url, fetch: globalThis.fetch.bind(globalThis), userAgent: BRAND.agentUA, setsUserAgent: false, onProgress: progress }),
  );
}

/**
 * Without access to the site: only the rendered page, read through activeTab
 * (the icon click). No request is made to the site, so there is no AAI score and
 * the checks that need its files or headers say so.
 */
async function runPageOnly(tab, progress) {
  tab = await settled(tab, progress);
  if (!tab.url || BLOCKED_SCHEME.test(tab.url)) throw new Error(unsupported(tab.url || ""));
  progress("Reading the rendered page");
  const dom = await collectDom(tab.id);
  const site = siteAccess(tab.url);
  return analyzePage({ dom, url: tab.url, site: site?.label || new URL(tab.url).host });
}

function unsupported(url) {
  if (/^(chrome:\/\/newtab|about:blank|chrome:\/\/new-tab-page)/i.test(url)) return "Open a website in this tab and AAI Lens will scan it.";
  // Without the "tabs" permission Chrome hides the URL of browser pages, local files and sites not allowed yet.
  if (!url) return "Click the AAI Lens icon in the toolbar (or press ⌥⇧L) to scan this tab. Browser pages and local files can't be scanned; open a website.";
  if (/^file:/i.test(url)) return "AAI Lens scans pages served over http(s), the way an agent reaches them. Serve this file locally (for example with npx serve) and open it from there.";
  if (/^(view-source|data|blob):/i.test(url)) return "This isn't a web page AAI Lens can read. Open the page itself and scan again.";
  return "This is a browser page, which Chrome keeps closed to extensions. Open a website and AAI Lens will scan it.";
}

async function collectDom(tabId) {
  let result;
  try {
    [result] = await chrome.scripting.executeScript({ target: { tabId }, func: collectPage });
  } catch (e) {
    if (/cannot access|not allowed|host permission/i.test(String(e?.message))) {
      throw new Error("Chrome hasn't given AAI Lens access to this page. Click the AAI Lens icon in the toolbar while this page is open.");
    }
    throw new Error(`Couldn't read the page: ${e?.message ?? e}`);
  }
  if (!result || result.result == null) throw new Error("Couldn't read the page. Reload it and scan again.");
  return result.result;
}

/**
 * Run `fn` with the extension's own User-Agent on its requests to this site.
 * Scoped to requests that don't come from a tab (tabIds: [-1], i.e. ours) and
 * removed in `finally`. If Chrome refuses the rule the scan still runs with
 * Chrome's own User-Agent.
 */
async function withAgentUA(host, fn) {
  const domain = host.replace(/^www\./, "");
  let installed = false;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [UA_RULE_ID],
      addRules: [{
        id: UA_RULE_ID,
        priority: 1,
        action: { type: "modifyHeaders", requestHeaders: [{ header: "user-agent", operation: "set", value: BRAND.agentUA }] },
        condition: { requestDomains: [domain], resourceTypes: ["xmlhttprequest", "other"], tabIds: [-1] },
      }],
    });
    installed = true;
  } catch { /* scan continues without the override */ }
  try {
    return await fn();
  } finally {
    if (installed) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [UA_RULE_ID] }).catch(() => {});
  }
}
