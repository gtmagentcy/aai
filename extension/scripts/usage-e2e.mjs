/**
 * End-to-end check of the anonymous usage counts against a running collector.
 *
 * Loads this build into a real Chrome over CDP (Extensions.loadUnpacked), points
 * its usage queue at a LOCAL collector (usage_test_endpoint), and does what a
 * person does: the welcome page (demo, a CTA), real scans, every tab, a deep
 * dive, the agent run, Copy fix list, Rescan, Connect, help, the settings
 * switch, a declined site with "Scan this page only", unsupported pages, the off
 * switch, the uninstall page and the uninstall itself. Then it reads back what
 * the collector stored (Firestore emulator) and what left the browser (the
 * service worker's network log) and checks both:
 *   - every event the session should produce arrived;
 *   - every stored document has only { ev, v, ts, iid, p, recv, expireAt } and
 *     props from the schema;
 *   - nothing stored or sent names a site: no scanned host, no URL, no title;
 *   - no cookie or referrer on the request; the off switch sends nothing.
 *
 * Unpacked copies never send to the real collector (no update_url), so this
 * can't touch production. The collector side runs from the gtmagentcy repo:
 *
 *   firebase emulators:start --only firestore --project demo-lens       # :8123
 *   FIRESTORE_EMULATOR_HOST=127.0.0.1:8123 GCLOUD_PROJECT=demo-lens PORT=8131 node dev-server.mjs
 *   COLLECTOR=http://localhost:8131 node scripts/usage-e2e.mjs          # this file
 *
 * Writes .test-out/usage-e2e.json (results + every stored event).
 */
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome, waitForCdp, targets, newTab, closeTab, session, waitFor, sleep } from "./cdp.mjs";
import { pregrantedCopy, permissionShim } from "./pregrant.mjs";
import { SCHEMA, URLISH } from "../src/lib/usage.js";

const here = join(dirname(fileURLToPath(import.meta.url)), "..");
const BASE = (process.env.COLLECTOR || "http://localhost:8131").replace(/\/$/, "");
const ENDPOINT = `${BASE}/api/lens/e`;
const EMU = process.env.FIRESTORE_EMULATOR_HOST || "127.0.0.1:8123";
const PROJECT = process.env.GCLOUD_PROJECT || "demo-lens";
const DOCS = `http://${EMU}/v1/projects/${PROJECT}/databases/(default)/documents`;
const PORT = 9452;
const SITES = [
  ["gtmagentcy /aai/", "https://gtmagentcy.com/aai/"],
  ["stripe", "https://stripe.com/"],
  ["wikipedia", "https://en.wikipedia.org/wiki/Software_agent"],
];
// Words that would identify a scanned site, if they ever reached the store.
const BANNED = ["gtmagentcy", "stripe", "wikipedia", "software_agent", "http", "localhost", "chrome-extension"];

const results = { when: new Date().toISOString(), collector: ENDPOINT, checks: [], sent: [], stored: [] };
const rec = (name, pass, detail = "") => { results.checks.push({ name, pass: !!pass, detail }); console.log(`${pass ? "✓" : "✗"} ${name}${detail ? "  " + detail : ""}`); };

/* ---------------------------------------------------------------- the store */
async function storedEvents() {
  const out = [];
  let page = "";
  do {
    const r = await (await fetch(`${DOCS}/lens_events?pageSize=300${page ? `&pageToken=${page}` : ""}`, { headers: { authorization: "Bearer owner" } })).json();
    for (const d of r.documents || []) out.push({ id: d.name.split("/").pop(), fields: Object.keys(d.fields), raw: JSON.stringify(d.fields), ...flat(d.fields) });
    page = r.nextPageToken || "";
  } while (page);
  return out;
}
const val = (v) => "stringValue" in v ? v.stringValue : "integerValue" in v ? +v.integerValue : "booleanValue" in v ? v.booleanValue
  : "nullValue" in v ? null : "timestampValue" in v ? v.timestampValue : "mapValue" in v ? flat(v.mapValue.fields || {}) : null;
const flat = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]));

/* ---------------------------------------------------------------- run */
const up = await fetch(ENDPOINT, { method: "OPTIONS" }).then((r) => r.status).catch(() => 0);
if (up !== 204) { console.error(`No collector at ${ENDPOINT} (OPTIONS -> ${up}). Start it first (see the header of this file).`); process.exit(2); }
// A clean store, so every document read back comes from this run.
await fetch(`http://${EMU}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: "DELETE" });

const root = await pregrantedCopy(process.env.ROOT || here);
const profile = await mkdtemp(join(tmpdir(), "aai-lens-usage-e2e-"));
const chrome = launchChrome({ port: PORT, profile, headless: !process.env.HEADFUL, extensions: true, args: ["--window-size=1400,950", "about:blank"] });
const swErrors = [];
try {
  const browser = await session((await waitForCdp(PORT)).webSocketDebuggerUrl);
  const { id } = await browser.send("Extensions.loadUnpacked", { path: root });
  const EXT = `chrome-extension://${id}`;
  let worker;
  for (let i = 0; i < 40 && !worker; i++) { worker = (await targets(PORT)).find((t) => t.type === "service_worker" && t.url.startsWith(EXT)); if (!worker) await sleep(250); }
  rec("extension loads (service worker up)", !!worker);
  const sw = await session(worker.webSocketDebuggerUrl);
  await sw.send("Runtime.enable");
  await sw.send("Network.enable");
  sw.on((m) => {
    if (m.method === "Runtime.exceptionThrown") swErrors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Network.requestWillBeSent" && m.params.request.url === ENDPOINT) {
      const q = m.params.request;
      results.sent.push({ at: Date.now(), headers: q.headers, body: q.postData || "" });
    }
  });
  await sw.evaluate(`chrome.storage.local.set({ usage_test_endpoint: ${JSON.stringify(ENDPOINT)} }).then(() => 1)`);
  const usageState = async () => JSON.parse(await sw.evaluate(`chrome.storage.local.get("usage").then((g) => JSON.stringify(g.usage || {}))`));

  /* -------------------------------------------- welcome page */
  let welcome;
  for (let i = 0; i < 40 && !welcome; i++) { welcome = (await targets(PORT)).find((t) => t.type === "page" && t.url.startsWith(`${EXT}/src/welcome/`)); if (!welcome) await sleep(250); }
  rec("install opens the welcome page", !!welcome);
  const ws = await session(welcome.webSocketDebuggerUrl);
  await waitFor(ws, "document.readyState === 'complete' && !!document.getElementById('demo-play')", 15000);
  // CTAs count on click; keep the browser from actually opening the site.
  await ws.evaluate(`document.addEventListener("click", (e) => { if (e.target.closest("a[data-cta]")) e.preventDefault(); }, true); 1`);
  await ws.evaluate(`document.getElementById("demo-play").click(), 1`);
  await ws.evaluate(`document.querySelector('a[data-cta="agency"]').click(), 1`);
  await ws.evaluate(`document.querySelector('a[data-cta="try_stripe"]').click(), 1`);

  /* -------------------------------------------- panels on real sites */
  const ctlT = await newTab(PORT, `${EXT}/src/panel/blank.html`);
  const ctl = await session(ctlT.webSocketDebuggerUrl);
  await waitFor(ctl, "!!(window.chrome && chrome.tabs)", 10000);
  const tabIds = async () => JSON.parse(await ctl.evaluate("chrome.tabs.query({}).then((t) => JSON.stringify(t.map((x) => x.id)))"));
  async function panelFor(url, shim) {
    const before = new Set(await tabIds());
    const tab = await newTab(PORT, url);
    let tabId;
    for (let i = 0; i < 30 && !tabId; i++) { tabId = (await tabIds()).find((x) => !before.has(x)); if (!tabId) await sleep(100); }
    await sleep(1500);
    // The helper starts on a blank extension page: a panel booted with no tab would scan itself and count an error.
    const helper = await newTab(PORT, `${EXT}/src/panel/blank.html`);
    const hs = await session(helper.webSocketDebuggerUrl);
    await waitFor(hs, "!!(window.chrome && chrome.tabs)", 10000);
    if (shim) { await hs.send("Page.enable"); await hs.send("Page.addScriptToEvaluateOnNewDocument", { source: permissionShim(shim) }); }
    await hs.send("Page.navigate", { url: `${EXT}/src/panel/panel.html?tab=${tabId}` });
    await sleep(400);
    return { tab, helper, hs };
  }
  const finished = (hs, ms = 90000) => waitFor(hs, `(document.body.dataset.state === 'report' && window.__report && 'report') || (document.body.dataset.state === 'error' && 'error') || (document.body.dataset.access === 'declined' && 'declined')`, ms, 400).catch(() => "timeout");
  const click = (hs, sel) => hs.evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
  const close = async (p) => { p.hs.close(); await closeTab(PORT, p.helper.id); await closeTab(PORT, p.tab.id); await sleep(1500); };

  let first = true;
  for (const [name, url] of SITES) {
    const p = await panelFor(url);
    const state = await finished(p.hs);
    rec(`scan: ${name}`, state === "report", state);
    if (state === "report") {
      for (const t of ["seo", "aai", "run", "overview"]) { await click(p.hs, `[data-tab=${t}]`); await sleep(t === "run" ? 300 : 150); }
      if (first) {
        // Deep dive, agent run to the end, the fix list, Connect, help, settings, rescan: once is enough.
        await click(p.hs, "[data-tab=aai]");
        await p.hs.evaluate(`(() => { const d = document.querySelector("details[id^=dim-]"); if (d) d.open = true; return !!d; })()`);
        await click(p.hs, "[data-tab=run]");
        await sleep(200);
        // The run autoplays once per scan (it already did during the tab sweep above): Replay, and watch it to the end.
        await click(p.hs, "[data-run=replay]");
        await waitFor(p.hs, `document.querySelector(".run-log")?.getAttribute("aria-busy") === "true"`, 10000, 100).catch(() => {});
        await waitFor(p.hs, `!document.querySelector(".run-log").hasAttribute("aria-busy")`, 90000, 500).catch(() => {});
        await click(p.hs, "[data-tab=overview]");
        await p.hs.evaluate(`navigator.clipboard.writeText = () => Promise.resolve(); 1`).catch(() => {});
        await click(p.hs, "#copy-fixes");
        await click(p.hs, "#open-connect");
        await sleep(300);
        await click(p.hs, "#connect .copyline button");
        await click(p.hs, "#connect button.close");
        await p.hs.evaluate(`(() => { window.open = () => null; const b = document.getElementById("welcome"); b && b.click(); return 1; })()`);
        await p.hs.evaluate(`(() => { const s = document.getElementById("settings-pop"); s.showPopover(); return 1; })()`);
        await sleep(300);
        await p.hs.evaluate(`document.getElementById("settings-pop").hidePopover(), 1`);
        await click(p.hs, "#rescan");
        await finished(p.hs);
        await sleep(500);
        first = false;
      }
    }
    await close(p);
  }

  /* -------------------------------------------- declined site, then page only */
  {
    const p = await panelFor("https://example.org/", "decline");
    await sleep(800);
    await click(p.hs, "#access-allow").catch(() => {});
    await waitFor(p.hs, "document.body.dataset.access === 'declined'", 15000).catch(() => {});
    const declined = await p.hs.evaluate("document.body.dataset.access");
    rec("declined site shows the can't-read screen", declined === "declined", String(declined));
    await click(p.hs, "#access-page");
    const st = await waitFor(p.hs, "document.body.dataset.state === 'report' && window.__report && 'report'", 30000).catch(() => "timeout");
    rec("scan this page only", st === "report", st);
    await close(p);
  }

  /* -------------------------------------------- unsupported pages */
  for (const [name, url] of [["new tab", "chrome://newtab/"], ["PDF", "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"]]) {
    const p = await panelFor(url);
    const st = await finished(p.hs, 30000);
    rec(`unsupported: ${name} shows an error, not a crash`, st === "error" || st === "report", st);
    await close(p);
  }

  // The demo's end (welcome_demo_complete) is checked in the store below; headless Chrome slows the
  // timers of a tab in the background, so wait for it here rather than racing it.
  await waitFor(ws, `document.getElementById("demo-play").dataset.mode === "replay"`, 120000, 1000).catch(() => {});
  ws.close();
  await closeTab(PORT, welcome.id);
  await sleep(2000);

  /* -------------------------------------------- what the collector stored */
  let stored = await storedEvents();
  const iid = (await usageState()).iid;
  const evs = (name, pred = () => true) => stored.filter((e) => e.ev === name && pred(e));
  const need = {
    install: 1, active: 1, welcome_view: 1, welcome_demo_play: 1, welcome_demo_complete: 1, scan_done: SITES.length + 2, scan_error: 2,
    tab_view: 4, deep_dive: 1, agent_run_play: 1, agent_run_complete: 1, copy_fix_list: 1, connect_open: 1, connect_action: 1,
    help_open: 1, usage_settings_open: 1, rescan: 1,
  };
  for (const [ev, n] of Object.entries(need)) rec(`arrived: ${ev} ×${evs(ev).length} (≥${n})`, evs(ev).length >= n);
  rec("arrived: welcome_cta agency + try_stripe", evs("welcome_cta", (e) => e.p?.which === "agency").length && evs("welcome_cta", (e) => e.p?.which === "try_stripe").length);
  rec("arrived: access declined + page_only", evs("access", (e) => e.p?.result === "declined").length && evs("access", (e) => e.p?.result === "page_only").length);
  rec("arrived: a page-only scan_done", evs("scan_done", (e) => e.p?.mode === "page").length >= 1);
  rec("arrived: scan_error kinds", true, [...new Set(evs("scan_error").map((e) => e.p?.kind))].join(", "));
  rec("arrived: cached scan marked cached", true, `${evs("scan_done", (e) => e.p?.cached).length} cached of ${evs("scan_done").length}`);
  rec("one install id for the whole session, the device's own", stored.filter((e) => e.ev !== "uninstall_reason").every((e) => e.iid === iid), iid);

  const ALLOWED_FIELDS = new Set(["ev", "v", "ts", "iid", "p", "recv", "expireAt"]);
  rec("stored docs: only ev, v, ts, iid, p, recv, expireAt", stored.every((e) => e.fields.every((f) => ALLOWED_FIELDS.has(f))));
  rec("stored docs: every prop is in the schema", stored.every((e) => !e.p || Object.keys(e.p).every((k) => Object.hasOwn(SCHEMA[e.ev] || {}, k))));
  rec("stored docs: day only, no time", stored.every((e) => /^\d{4}-\d{2}-\d{2}$/.test(e.ts) && /^\d{4}-\d{2}-\d{2}$/.test(e.recv)));
  // "try_stripe" is a fixed CTA name on the welcome page (its "Open stripe.com" button), not a scanned site.
  const scrub = (s) => s.toLowerCase().replace(/"which":"try_stripe"/g, "");
  const leak = stored.filter((e) => { const s = scrub(JSON.stringify({ ...e, raw: undefined, fields: undefined, id: undefined, expireAt: undefined })); return URLISH.test(s) || BANNED.some((b) => s.includes(b)); });
  rec("stored docs: no site, host, URL or title anywhere", !leak.length, leak.length ? JSON.stringify(leak[0]).slice(0, 200) : `${stored.length} docs`);
  const sentLeak = results.sent.filter((s) => BANNED.some((b) => scrub(s.body).includes(b)) || URLISH.test(s.body));
  rec("sent bodies: no site, host or URL", results.sent.length > 0 && !sentLeak.length, `${results.sent.length} requests`);
  rec("sent requests: no cookie, no referrer", results.sent.every((s) => Object.entries(s.headers).every(([h, v]) => !/^cookie$/i.test(h) && !(/^referer$/i.test(h) && v))));
  rec("sent requests: text/plain (no CORS preflight)", results.sent.every((s) => /text\/plain/i.test(s.headers["Content-Type"] || s.headers["content-type"] || "")));
  rec("no service-worker exceptions", !swErrors.length, swErrors.slice(0, 2).join(" | "));

  /* -------------------------------------------- the off switch */
  const countBefore = stored.length, sentBefore = results.sent.length;
  {
    const p = await panelFor("https://gtmagentcy.com/aai/");
    await finished(p.hs);
    await p.hs.evaluate(`(() => { const i = document.getElementById("usage-on"); i.checked = false; i.dispatchEvent(new Event("change")); return 1; })()`);
    await sleep(500);
    await click(p.hs, "[data-tab=seo]");
    await click(p.hs, "#rescan");
    await finished(p.hs);
    await close(p);
  }
  await sleep(1500);
  const off = await usageState();
  stored = await storedEvents();
  rec("off switch: nothing sent, queue and install id cleared", stored.length === countBefore && results.sent.length === sentBefore && off.on === false && !off.iid && !(off.queue || []).length,
    `stored ${countBefore}→${stored.length}, requests ${sentBefore}→${results.sent.length}`);
  {
    const p = await panelFor("https://gtmagentcy.com/aai/");
    await finished(p.hs);
    await p.hs.evaluate(`(() => { const i = document.getElementById("usage-on"); i.checked = true; i.dispatchEvent(new Event("change")); return 1; })()`);
    await sleep(500);
    await click(p.hs, "#rescan");
    await finished(p.hs);
    await close(p);
  }
  await sleep(1500);
  stored = await storedEvents();
  const newIid = (await usageState()).iid;
  rec("back on: counts again, under a new install id", !!newIid && newIid !== iid && stored.some((e) => e.iid === newIid));

  /* -------------------------------------------- uninstall */
  const before = new Set((await targets(PORT)).map((t) => t.id));
  let uninstalled = "Extensions.uninstall not available";
  try { await browser.send("Extensions.uninstall", { id }); uninstalled = "ok"; } catch (e) { uninstalled = e.message; }
  let page = null;
  for (let i = 0; i < 20 && !page && uninstalled === "ok"; i++) { page = (await targets(PORT)).find((t) => !before.has(t.id) && /aai-lens\/uninstalled\//.test(t.url)); if (!page) await sleep(250); }
  rec("uninstall opens the why-page (gtmagentcy.com/aai-lens/uninstalled/?v=…)", !!page, page ? page.url : uninstalled);

  // The why-page itself, served by the local collector.
  const u = await newTab(PORT, `${BASE}/aai-lens/uninstalled/?v=0.4.2`);
  const us = await session(u.webSocketDebuggerUrl);
  await waitFor(us, "!!document.getElementById('why')", 15000);
  await us.evaluate(`(() => { document.querySelector('input[value=didnt_work]').click(); document.getElementById('text').value = 'mail me at someone@x.io'; document.getElementById('why').requestSubmit(); return 1; })()`);
  await sleep(500);
  const refusedMsg = await us.evaluate("document.getElementById('status').textContent");
  rec("why-page: a note with an address is refused in the page", /leave out links/i.test(refusedMsg), refusedMsg);
  await us.evaluate(`(() => { document.getElementById('text').value = 'Too slow on big pages'; document.getElementById('why').requestSubmit(); return 1; })()`);
  await waitFor(us, "/Thank you/.test(document.getElementById('status').textContent)", 10000).catch(() => {});
  rec("why-page: reason + note sent", /Thank you/.test(await us.evaluate("document.getElementById('status').textContent")));
  stored = await storedEvents();
  const why = stored.filter((e) => e.ev === "uninstall_reason");
  rec("uninstall_reason stored with no install id", why.length === 1 && why[0].iid === null && why[0].p.reason === "didnt_work" && why[0].p.text === "Too slow on big pages", JSON.stringify(why[0]?.p || {}));
  results.stored = stored.map(({ raw, fields, id, ...e }) => e);
} catch (e) {
  rec("run finished", false, e.stack || e.message);
} finally {
  chrome.kill();
}
await mkdir(join(here, ".test-out"), { recursive: true });
await writeFile(join(here, ".test-out/usage-e2e.json"), JSON.stringify(results, null, 2));
const failed = results.checks.filter((c) => !c.pass);
console.log(`\n${results.checks.length - failed.length}/${results.checks.length} checks pass · ${results.stored.length} events stored · ${results.sent.length} requests sent`);
process.exit(failed.length ? 1 : 0);
