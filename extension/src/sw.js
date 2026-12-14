/**
 * The service worker: runs a scan for the panel and streams progress back.
 *
 * Nothing leaves the browser except requests to the site being scanned (its
 * page, robots.txt, llms.txt, agents.md, sitemap, OpenAPI and MCP locations, and
 * up to five of its own pages that look like the core flow). Every request is
 * made with `credentials: "omit"`.
 */
import { BRAND } from "./brand.js";
import { collectPage } from "./collect.js";
import { analyze } from "./lib/scan.js";

const UA_RULE_ID = 7314;
const cache = new Map(); // tabId -> last report for that tab's URL

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
});
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});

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
    try {
      const tab = await getTab(msg.tabId);
      if (!tab) return send({ type: "error", message: "No active tab." });
      const hit = cache.get(tab.id);
      if (!msg.force && hit && hit.url === tab.url) return send({ type: "done", report: hit.report, cached: true });
      const report = await runScan(tab, (label) => send({ type: "progress", label }));
      cache.set(tab.id, { url: tab.url, report });
      send({ type: "done", report });
    } catch (e) {
      send({ type: "error", message: String(e?.message || e) });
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

  progress("Reading the rendered page");
  const dom = await collectDom(tab.id);
  return withAgentUA(pageUrl.host, () =>
    analyze({ dom, url: tab.url, fetch: globalThis.fetch.bind(globalThis), userAgent: BRAND.agentUA, setsUserAgent: false, onProgress: progress }),
  );
}

function unsupported(url) {
  if (/^(chrome:\/\/newtab|about:blank|chrome:\/\/new-tab-page)/i.test(url)) return "Open a website in this tab and AAI Lens will scan it.";
  // Without the "tabs" permission Chrome hides the URL of browser pages and local files.
  if (!url) return "AAI Lens reads websites (http and https). This tab is a browser page or a local file; open a website and it will scan it.";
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
      throw new Error("Chrome hasn't given AAI Lens access to this site. Click the AAI Lens icon in the toolbar while this page is open, or set its site access to \"On all sites\".");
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
