/**
 * Captures the welcome page's guided demo from a real scan: the panel of this
 * build scanning https://gtmagentcy.com/aai/, frame by frame, plus the page
 * itself above the fold. Writes src/welcome/demo/*.webp and demo.json (the
 * scan's real numbers, verdict, run result and fix list head, and where each
 * highlighted element sits in the panel). Nothing in demo.json is typed in.
 *
 *   node scripts/demo-capture.mjs [url]
 *
 * Runs on a pre-granted copy (scripts/pregrant.mjs) with the permission shim:
 * Chrome's own prompt can't be captured over CDP, so the welcome page draws it.
 */
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome, waitForCdp, targets, newTab, session, waitFor, sleep } from "./cdp.mjs";
import { pregrantedCopy, permissionShim } from "./pregrant.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const URL_ = process.argv[2] || "https://gtmagentcy.com/aai/";
const PORT = 9448;
const out = join(root, "src/welcome/demo");
await mkdir(out, { recursive: true });
const PANEL = { width: 360, height: 624, dsf: 2 };
const PAGE = { width: 1280, height: 930, dsf: 1.2 };
const Q = 80;

const profile = await mkdtemp(join(tmpdir(), "aai-lens-demo-"));
const chrome = launchChrome({ port: PORT, profile, extensions: true, args: ["--window-size=1400,950", "about:blank"] });
let pre = null;
let failed = false;

async function grab(s, name, quality = Q) {
  const { data } = await s.send("Page.captureScreenshot", { format: "webp", quality });
  const buf = Buffer.from(data, "base64");
  await writeFile(join(out, `${name}.webp`), buf);
  console.log(`✓ ${name}.webp  ${(buf.length / 1024).toFixed(0)} KB`);
}

/** Where an element sits in the panel viewport, as fractions (0..1). */
const rectJs = (sel) => `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect();
  return JSON.stringify({ x: +(r.left / innerWidth).toFixed(4), y: +(r.top / innerHeight).toFixed(4), w: +(r.width / innerWidth).toFixed(4), h: +(r.height / innerHeight).toFixed(4) }); })()`;

try {
  const browser = await session((await waitForCdp(PORT)).webSocketDebuggerUrl);
  pre = await pregrantedCopy(root);
  const { id } = await browser.send("Extensions.loadUnpacked", { path: pre });
  for (const t of await targets(PORT)) if (t.url.includes("/src/welcome/welcome.html")) await fetch(`http://127.0.0.1:${PORT}/json/close/${t.id}`).catch(() => {});

  // The page, above the fold.
  const pageT = await newTab(PORT, URL_);
  const ps = await session(pageT.webSocketDebuggerUrl);
  await ps.send("Emulation.setDeviceMetricsOverride", { width: PAGE.width, height: PAGE.height, deviceScaleFactor: PAGE.dsf, mobile: false });
  await ps.send("Page.reload");
  await sleep(1000);
  await waitFor(ps, "document.readyState === 'complete'", 30000);
  await sleep(2500);
  await ps.evaluate("window.scrollTo(0, 0), 1");
  await sleep(400);
  await grab(ps, "page", 78);
  const finalUrl = await ps.evaluate("location.href");
  const pageTitle = await ps.evaluate("document.title");

  // The panel, pinned to that tab, sized like a side panel.
  const pt = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const hs = await session(pt.webSocketDebuggerUrl);
  await waitFor(hs, "!!(window.chrome && chrome.tabs)", 10000);
  const tabId = await hs.evaluate(`chrome.tabs.query({}).then((t) => (t.find((x) => x.url === ${JSON.stringify(finalUrl)}) || {}).id)`);
  if (!tabId) throw new Error("the extension can't see the page's tab");
  const domain = new URL(finalUrl).host.replace(/^www\./, "");
  await browser.send("Browser.grantPermissions", { origin: `chrome-extension://${id}`, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});
  await hs.send("Page.enable");
  await hs.send("Page.addScriptToEvaluateOnNewDocument", { source: permissionShim("grant") });
  await hs.send("Emulation.setDeviceMetricsOverride", { width: PANEL.width, height: PANEL.height, deviceScaleFactor: PANEL.dsf, mobile: false });
  await hs.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  // What the service worker records on an icon click while Chrome's prompt is open.
  await hs.evaluate(`chrome.storage.session.set({ access: { tabId: ${tabId}, domain: ${JSON.stringify(domain)}, state: "asking", at: Date.now() } }).then(() => 1)`);
  await hs.send("Page.navigate", { url: `chrome-extension://${id}/src/panel/panel.html?tab=${tabId}` });
  await waitFor(hs, "document.body.dataset.access === 'asking'", 15000);
  await sleep(500);
  const regions = {};
  await grab(hs, "p1-waiting");
  const waitingTitle = await hs.evaluate("document.getElementById('access-title').textContent");

  // Allow (the shim answers yes): the scan runs.
  await hs.evaluate("document.getElementById('access-allow').click(), 1", { userGesture: true });
  await waitFor(hs, "document.body.dataset.state === 'loading' && document.getElementById('steps').children.length >= 3", 30000, 100);
  await grab(hs, "p2-scanning");

  await waitFor(hs, "document.body.dataset.state === 'report'", 90000, 50);
  await sleep(280);
  await grab(hs, "p3-rings");
  await sleep(1600);
  await grab(hs, "p3-overview");
  regions.rings = JSON.parse(await hs.evaluate(rectJs(".rings")));
  regions.verdict = JSON.parse(await hs.evaluate(rectJs(".summary .verdict")));
  regions.tabAai = JSON.parse(await hs.evaluate(rectJs("[data-tab=aai]")));
  regions.tabRun = JSON.parse(await hs.evaluate(rectJs("[data-tab=run]")));
  regions.copy = JSON.parse(await hs.evaluate(rectJs("#copy-fixes")));

  const scan = JSON.parse(await hs.evaluate(`JSON.stringify({ url: __report.url, scannedAt: __report.scannedAt, version: __report.version, seo: __report.seo.score,
    aai: __report.aai.total, of: __report.aai.of, band: __report.aai.band, verdict: __report.verdict,
    dims: __report.aai.dims.map((d) => ({ id: d.id, got: d.got, of: d.of, untested: !!d.untested })) })`));

  // AAI tab: the five dimensions.
  await hs.evaluate("document.querySelector('[data-tab=aai]').click(), 1");
  await sleep(900);
  const valueRow = "[...document.querySelectorAll('details.row')].find((d) => /Value/.test(d.querySelector('b')?.textContent || ''))";
  regions.value = JSON.parse(await hs.evaluate(`(() => { const b = ${valueRow}.querySelector('summary').getBoundingClientRect();
    return JSON.stringify({ x: +(b.left / innerWidth).toFixed(4), y: +(b.top / innerHeight).toFixed(4), w: +(b.width / innerWidth).toFixed(4), h: +(b.height / innerHeight).toFixed(4) }); })()`));
  const valueLine = await hs.evaluate(`${valueRow}.querySelector('.row-t span').textContent`);
  await grab(hs, "p5-aai");

  // Agent run: mid-play, then the end.
  await hs.evaluate("document.querySelector('[data-tab=run]').click(), 1");
  await sleep(5200);
  await grab(hs, "p6-run");
  await hs.evaluate("document.querySelector('[data-run=skip]').click(), 1");
  await sleep(600);
  await hs.evaluate("document.querySelector('.run-log').scrollTop = 1e6, 1");
  await sleep(600);
  await grab(hs, "p6-run-end");
  regions.result = JSON.parse(await hs.evaluate(rectJs(".run-result")));
  const runResult = await hs.evaluate("(document.querySelector('.run-result b, .run-result strong') || document.querySelector('.run-result')).textContent.trim()");

  // Copy fix list: the toast.
  await hs.evaluate("document.querySelector('[data-tab=overview]').click(), window.scrollTo(0, 0), 1");
  await sleep(900);
  await hs.send("Page.bringToFront");
  await hs.evaluate("document.getElementById('copy-fixes').click(), 1", { userGesture: true });
  await waitFor(hs, "!document.getElementById('toast').hidden", 5000, 50);
  await sleep(300);
  const toast = await hs.evaluate("document.getElementById('toast').textContent");
  if (!/copied/i.test(toast)) throw new Error(`copy failed in the capture: ${toast}`);
  await grab(hs, "p7-copied");
  regions.toast = JSON.parse(await hs.evaluate(rectJs("#toast")));
  const fixHead = (await hs.evaluate("window.__fixList")).split("\n").filter((l) => l.trim()).slice(0, 7);

  const demo = {
    captured: new Date().toISOString().slice(0, 10),
    note: "Written by scripts/demo-capture.mjs from a real scan. Do not edit by hand.",
    panel: { width: PANEL.width, height: PANEL.height },
    page: { width: PAGE.width, height: PAGE.height },
    host: domain,
    path: new URL(finalUrl).pathname,
    title: pageTitle,
    scan: { ...scan, waitingTitle, valueLine, runResult, toast },
    fixHead,
    regions,
  };
  await writeFile(join(out, "demo.json"), JSON.stringify(demo, null, 2) + "\n");
  console.log(`✓ demo.json: ${domain}${demo.path} · SEO ${scan.seo}/100 · AAI ${scan.aai}/${scan.of} ${scan.band} · ${demo.captured}`);
  console.log(`  verdict: ${scan.verdict}`);
  console.log(`  value: ${valueLine} · run: ${runResult} · toast: ${toast}`);
  browser.close();
} catch (e) {
  failed = true;
  console.error("✗", e.message);
} finally {
  chrome.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  if (pre) await rm(pre, { recursive: true, force: true }).catch(() => {});
}
process.exit(failed ? 1 : 0);
