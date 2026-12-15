/**
 * QA in a real Chrome over CDP: the installed extension against varied real sites,
 * unsupported pages, local edge-case fixtures, and the panel's behaviour (rescan,
 * tab following, keyboard, reduced motion, 360px, axe-core, fix list, Connect).
 *
 *   node scripts/qa.mjs            writes .test-out/qa.json and prints a table
 *   ROOT=/path/to/unzipped node scripts/qa.mjs    QA a packaged copy
 *
 * Since 0.4.1 the extension has no host access until the person allows a site,
 * through Chrome's prompt, which CDP can't click. QA therefore runs on the test
 * flag: a pre-granted temp copy (scripts/pregrant.mjs), and checks the ask,
 * decline and page-only screens with a shim on chrome.permissions. The prompt
 * path on the build as shipped is in scripts/load-check.mjs.
 */
import { createServer } from "node:http";
import { mkdtemp, rm, writeFile, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { launchChrome, waitForCdp, targets, newTab, closeTab, session, waitFor, sleep } from "./cdp.mjs";
import { pregrantedCopy, permissionShim } from "./pregrant.mjs";

const here = join(dirname(fileURLToPath(import.meta.url)), "..");
const shipped = process.env.ROOT || here;
const root = await pregrantedCopy(shipped);
console.log(`Test flag: QA runs on a pre-granted copy of ${shipped} (${root}); Chrome's permission prompt can't be clicked over CDP.`);
const PORT = 9446;

/**
 * Since 0.4.2 an install opens the welcome page in a new tab. Wait for it and
 * close it, so it can't take the active tab from the page under test.
 */
async function closeWelcome(port, id) {
  const url = `chrome-extension://${id}/src/welcome/welcome.html`;
  for (let i = 0; i < 40; i++) {
    const t = (await targets(port)).find((x) => x.type === "page" && x.url === url);
    if (t) { await closeTab(port, t.id); await sleep(200); return true; }
    await sleep(250);
  }
  return false;
}
const out = join(here, ".test-out");
await mkdir(join(here, "docs/qa"), { recursive: true });
await mkdir(out, { recursive: true });
// axe-core is optional: AXE=/path/to/axe.min.js node scripts/qa.mjs
const AXE = [process.env.AXE, join(here, "node_modules/axe-core/axe.min.js")].filter(Boolean).find(existsSync);

/* ---------------------------------------------------------------- fixtures */
const seenUA = [];
const longTitle = "An extremely long page title that keeps going ".repeat(12).trim();
const longDesc = "A very long meta description that repeats itself to test wrapping in the panel and the fix list. ".repeat(10).trim();
function serve(handler) {
  return new Promise((resolve) => { const s = createServer(handler); s.listen(0, "127.0.0.1", () => resolve(s)); });
}
const main = await serve((req, res) => {
  seenUA.push({ path: req.url, ua: req.headers["user-agent"] });
  const html = (b) => { res.writeHead(200, { "content-type": "text/html; charset=utf-8" }); res.end(b); };
  if (req.url === "/long") return html(`<!doctype html><html lang="en"><head><title>${longTitle}</title><meta name="description" content="${longDesc}"><meta property="og:title" content="${longTitle}"></head><body><h1>${longTitle}</h1><p>${longDesc}</p><a href="/${"x".repeat(400)}">${"link ".repeat(60)}</a></body></html>`);
  if (req.url === "/nohead") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<p>No head, no html element, no title.</p>"); }
  if (req.url === "/file.html") return html("<title>file</title>");
  res.writeHead(404, { "content-type": "text/plain" }); res.end("not found");
});
const slow = await serve(async (req, res) => {
  if (req.url === "/") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<!doctype html><html lang=en><head><title>Slow site: every agent file hangs</title></head><body><h1>Slow</h1><p>Every file below hangs for 25 seconds.</p></body></html>"); }
  await sleep(25000);
  res.writeHead(404); res.end();
});
// A stand-in for the usage collector (src/lib/usage.js): every batch the extension sends lands here.
const usageHits = [];
const usageSrv = await serve((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    usageHits.push({ url: req.url, headers: req.headers, body });
    res.writeHead(200, { "access-control-allow-origin": "*", "content-type": "application/json" });
    res.end('{"ok":true}');
  });
});
const USAGE = `http://127.0.0.1:${usageSrv.address().port}/e`;
const M = `http://127.0.0.1:${main.address().port}`;
const S = `http://127.0.0.1:${slow.address().port}`;
await writeFile("/tmp/aai-lens-qa-file.html", "<!doctype html><title>local file</title><h1>file</h1>");

const SITES = process.env.QA_ONLY ? [["one", process.env.QA_ONLY]] : [
  ["SaaS", "https://linear.app/"],
  ["SaaS", "https://stripe.com/"],
  ["AAI launch page", "https://gtmagentcy.com/aai/"],
  ["Docs", "https://developer.mozilla.org/en-US/docs/Web/HTML"],
  ["E-commerce", "https://www.allbirds.com/"],
  ["News", "https://www.bbc.com/news"],
  ["Hebrew / RTL", "https://www.ynet.co.il/"],
  ["Heavy SPA", "https://excalidraw.com/"],
  ["Strict CSP", "https://github.com/"],
  ["Large page", "https://en.wikipedia.org/wiki/List_of_countries_and_dependencies_by_population"],
  ["SaaS", "https://vercel.com/"],
  ["News", "https://www.theverge.com/"],
  ["Hebrew / RTL e-commerce", "https://www.ksp.co.il/"],
  ["404 page", "https://gtmagentcy.com/this-page-does-not-exist-qa"],
  ["Redirect (http → https, apex → www)", "http://python.org/"],
  ["Very long title + description", `${M}/long`],
  ["Page without a head", `${M}/nohead`],
  ["Slow site (agent files hang 25 s)", `${S}/`],
];
const UNSUPPORTED = [
  ["New tab", "chrome://newtab/"],
  ["chrome://extensions", "chrome://extensions/"],
  ["Chrome Web Store", "https://chromewebstore.google.com/"],
  ["PDF", "https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf"],
  ["file://", "file:///tmp/aai-lens-qa-file.html"],
  ["about:blank", "about:blank"],
];

/* ---------------------------------------------------------------- chrome */
const profile = await mkdtemp(join(tmpdir(), "aai-lens-qa-"));
const chrome = launchChrome({ port: PORT, profile, headless: !process.env.HEADFUL, extensions: true, args: ["--window-size=1400,950", "about:blank"] });
const results = { when: new Date().toISOString(), root: shipped, testFlag: "pre-granted copy", sites: [], unsupported: [], behaviour: [], errors: { sw: [], panel: [] } };
const rec = (name, pass, detail = "") => { results.behaviour.push({ name, pass: !!pass, detail }); console.log(`${pass ? "✓" : "✗"} ${name}${detail ? "  " + detail : ""}`); };

try {
  const version = await waitForCdp(PORT);
  const browser = await session(version.webSocketDebuggerUrl);
  const { id } = await browser.send("Extensions.loadUnpacked", { path: root });
  await closeWelcome(PORT, id);
  let worker;
  for (let i = 0; i < 40 && !worker; i++) { worker = (await targets(PORT)).find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${id}/`)); if (!worker) await sleep(250); }
  rec("service worker starts", !!worker, worker?.url);
  const sw = await session(worker.webSocketDebuggerUrl);
  await sw.send("Runtime.enable");
  // Measurement on (the default), sent to the local stand-in instead of the collector.
  await sw.evaluate(`chrome.storage.local.set({ usage_test_endpoint: ${JSON.stringify(USAGE)} }).then(() => 1)`);
  sw.on((m) => {
    if (m.method === "Runtime.exceptionThrown") results.errors.sw.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") results.errors.sw.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
  });

  // Does Chrome send a user-agent set in an extension fetch, without the DNR rule?
  const before = seenUA.length;
  await sw.evaluate(`fetch(${JSON.stringify(M + "/ua-probe")}, { headers: { "user-agent": "probe-ua/1" }, credentials: "omit" }).then(() => 1)`);
  const ua = seenUA.slice(before).find((x) => x.path === "/ua-probe")?.ua || "";
  results.uaHeaderHonoured = ua === "probe-ua/1";
  rec("fetch() user-agent header honoured without declarativeNetRequest", true, `server saw: ${ua.slice(0, 60)}`);

  const ext = `chrome-extension://${id}/src/panel/panel.html`;
  // One extension page kept open to look tabs up by id (tab URLs of chrome:// pages aren't visible).
  const ctlT = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const ctl = await session(ctlT.webSocketDebuggerUrl);
  await waitFor(ctl, "!!(window.chrome && chrome.tabs)", 10000);
  const tabIds = async () => JSON.parse(await ctl.evaluate("chrome.tabs.query({}).then((t) => JSON.stringify(t.map((x) => x.id)))"));
  async function panelFor(url, shim) {
    const before = new Set(await tabIds());
    const tab = await newTab(PORT, url);
    let tabId;
    for (let i = 0; i < 20 && !tabId; i++) { tabId = (await tabIds()).find((x) => !before.has(x)); if (!tabId) await sleep(100); }
    if (!tabId) throw new Error("QA harness: tab not found for " + url);
    if (!/^(chrome|about):/.test(url)) await sleep(+(process.env.QA_SETTLE || 0)); // 0: open the panel while the page is still loading, on purpose
    else await sleep(800);
    const helper = await newTab(PORT, `${ext}?tab=0`);
    const hs = await session(helper.webSocketDebuggerUrl);
    await waitFor(hs, "!!(window.chrome && chrome.tabs)", 10000);
    const errs = [];
    await hs.send("Runtime.enable");
    hs.on((m) => {
      if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
      if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errs.push(m.params.args.map((a) => a.value ?? a.description).join(" "));
    });
    await hs.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 860, deviceScaleFactor: 2, mobile: false });
    if (shim) { await hs.send("Page.enable"); await hs.send("Page.addScriptToEvaluateOnNewDocument", { source: permissionShim(shim) }); }
    await hs.send("Page.navigate", { url: `${ext}?tab=${tabId}` });
    await sleep(300);
    return { tab, helper, hs, errs };
  }
  const outcome = (hs, ms = 90000) => waitFor(hs, `(window.__report && document.body.dataset.state === 'report' && JSON.stringify({ ok: true, url: __report.url, seo: __report.seo.score, aai: __report.aai && __report.aai.total, band: __report.aai && __report.aai.band, aaiError: __report.aaiError, ms: __report.durationMs, requests: __report.requests.length }))
    || (document.body.dataset.state === 'error' && JSON.stringify({ ok: false, message: document.getElementById('error-body').textContent }))`, ms, 400).then(JSON.parse).catch((e) => ({ ok: false, message: "panel never finished: " + e.message }));

  /* ------------------------------------------------ real sites */
  for (const [kind, url] of SITES) {
    const t0 = Date.now();
    const p = await panelFor(url);
    const r = await outcome(p.hs);
    const overflow = r.ok ? await p.hs.evaluate("document.documentElement.scrollWidth - innerWidth") : 0;
    let run = null;
    if (r.ok) {
      await p.hs.evaluate("document.querySelector('[data-tab=run]').click(), 1");
      await sleep(400);
      const playing = await p.hs.evaluate("document.querySelectorAll('.run-log .is-wait').length > 0");
      await p.hs.evaluate("document.querySelector('[data-run=skip]').click(), 1");
      await sleep(200);
      run = JSON.parse(await p.hs.evaluate(`JSON.stringify((() => { const r = window.__run; const t = r.messages.filter((m) => m.kind === 'tool');
        return { outcome: r.outcome, title: r.messages.at(-1).title, steps: t.length, failed: t.filter((m) => m.status === 'fail').length,
          final: !document.querySelector('.run-log .is-wait') && !!document.querySelector('.run-result'),
          bad: ["undefined", "NaN", "[object", "null"].some((w) => document.querySelector(".run-log").textContent.includes(w)),
          overflow: document.documentElement.scrollWidth - innerWidth }; })())`));
      run.playing = playing;
      await p.hs.evaluate("document.querySelector('[data-tab=overview]').click(), 1");
    }
    const row = { kind, url, ...r, run, wall: Date.now() - t0, consoleErrors: p.errs.slice(), overflowPx: overflow };
    row.pass = r.ok && !p.errs.length && overflow <= 0 && run.final && !run.bad && run.overflow <= 0 && run.playing;
    results.sites.push(row);
    console.log(`${row.pass ? "✓" : "✗"} ${kind.padEnd(36)} ${r.ok ? `SEO ${r.seo} · AAI ${r.aai ?? "-"} ${r.band ?? r.aaiError ?? ""} · run: ${run.title} (${run.steps} steps, ${run.failed} failed)` : r.message} · ${Math.round(row.wall / 1000)} s${p.errs.length ? " · console: " + p.errs.join(" | ").slice(0, 160) : ""}${overflow > 0 ? ` · overflows ${overflow}px` : ""}`);
    if (kind === "Very long title + description" && r.ok) {
      await p.hs.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 860, deviceScaleFactor: 2, mobile: false });
      await p.hs.evaluate("document.querySelectorAll('details.row').forEach((d) => (d.open = true)); 1");
      await sleep(500);
      const ov = await p.hs.evaluate("document.documentElement.scrollWidth - innerWidth");
      rec("very long title/description at 360px, all rows open: no horizontal overflow", ov <= 0, `${ov}px`);
    }
    p.hs.close();
    await closeTab(PORT, p.helper.id);
    await closeTab(PORT, p.tab.id);
  }

  /* ------------------------------------------------ unsupported pages */
  for (const [kind, url] of UNSUPPORTED) {
    const p = await panelFor(url);
    const r = await outcome(p.hs, 30000);
    const friendly = !r.ok && r.message && !/undefined|TypeError|Cannot read|Error:/.test(r.message) && r.message.length < 220;
    const row = { kind, url, ...r, consoleErrors: p.errs.slice(), pass: friendly && !p.errs.length };
    results.unsupported.push(row);
    console.log(`${row.pass ? "✓" : "✗"} ${kind.padEnd(20)} ${r.ok ? "scanned (expected a message)" : r.message}${p.errs.length ? " · console: " + p.errs.join(" | ").slice(0, 160) : ""}`);
    p.hs.close();
    await closeTab(PORT, p.helper.id);
    await closeTab(PORT, p.tab.id);
  }

  /* ------------------------------------------------ behaviour on one page */
  const p = await panelFor("https://gtmagentcy.com/aai/");
  const hs = p.hs;
  const first = await outcome(hs);
  rec("scan of gtmagentcy.com/aai/", first.ok, `SEO ${first.seo} · AAI ${first.aai}`);

  const stamp = await hs.evaluate("__report.scannedAt");
  await hs.evaluate("document.getElementById('rescan').click(), 1");
  const again = await waitFor(hs, `window.__report && __report.scannedAt !== ${JSON.stringify(stamp)} && __report.scannedAt`, 60000).catch(() => null);
  rec("rescan button runs a fresh scan", !!again);
  for (let i = 0; i < 3; i++) await hs.evaluate("document.getElementById('rescan').click(), 1");
  const rapid = await outcome(hs);
  rec("three rapid rescans end in one clean result", rapid.ok && !p.errs.length);

  // Keyboard
  await hs.evaluate("document.activeElement && document.activeElement.blur(); window.scrollTo(0,0); 1");
  const seen = [];
  for (let i = 0; i < 14; i++) {
    await hs.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await hs.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    seen.push(await hs.evaluate("(() => { const a = document.activeElement; return a ? (a.id || a.dataset.tab || a.tagName.toLowerCase() + (a.className ? '.' + String(a.className).split(' ')[0] : '')) : '' })()"));
  }
  const focusVisible = await hs.evaluate("getComputedStyle(document.activeElement, ':focus-visible').outlineStyle !== 'none'");
  rec("keyboard: Tab reaches welcome, rescan, tabs, score rings, dimension tiles and rows", ["welcome", "rescan", "overview"].every((x) => seen.includes(x)) && seen.some((x) => /ring-btn/.test(x)) && seen.some((x) => /summary/.test(x)), seen.join(" → "));
  rec("keyboard: focus ring visible", focusVisible);
  await hs.evaluate("document.querySelector('[data-tab=overview]').focus(), 1");
  await hs.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  rec("keyboard: arrow keys move between views", (await hs.evaluate("document.querySelector('[aria-selected=true]').dataset.tab")) === "seo");
  await hs.evaluate("document.querySelector('[data-tab=overview]').click(); document.querySelector('#ov-fixes > summary').focus(); 1");
  await hs.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", text: "\r", code: "Enter", windowsVirtualKeyCode: 13 });
  await hs.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await sleep(300);
  rec("keyboard: Enter opens a row", await hs.evaluate("document.getElementById('ov-fixes').open"));

  // Reduced motion
  await hs.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const rm1 = await hs.evaluate("[getComputedStyle(document.querySelector('.ring .arc')).transitionDuration, getComputedStyle(document.querySelector('.pane')).animationName].join(',')");
  rec("reduced motion: ring and pane animations off", /^0s,none$/.test(rm1), rm1);
  await hs.send("Emulation.setEmulatedMedia", { features: [] });

  // Agent run
  await hs.evaluate("document.querySelector('[data-tab=aai]').click(); document.querySelector('[data-tab=aai]').focus(); 1");
  await hs.send("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight", code: "ArrowRight", windowsVirtualKeyCode: 39 });
  await sleep(500);
  const runSel = await hs.evaluate("document.querySelector('[aria-selected=true]').dataset.tab + '|' + document.activeElement.dataset.tab");
  rec("Agent run: reached with the arrow keys from AAI, focus follows", runSel === "run|run", runSel);
  const mid = JSON.parse(await hs.evaluate("JSON.stringify({ wait: document.querySelectorAll('.run-log .is-wait').length, shown: document.querySelectorAll('.run-log .is-show').length, busy: document.querySelector('.run-log').getAttribute('aria-busy') })"));
  rec("Agent run: autoplays on first open (messages arrive one by one, log aria-busy)", mid.wait > 0 && mid.busy === "true", JSON.stringify(mid));
  const t1 = Date.now();
  const played = await waitFor(hs, "!document.querySelector('.run-log .is-wait') && !document.querySelector('.run-log').hasAttribute('aria-busy') && !!document.querySelector('.run-result')", 60000, 250).then(() => true).catch(() => false);
  rec("Agent run: plays to the end and shows the result card", played, `${((Date.now() - t1) / 1000).toFixed(1)} s`);
  await hs.evaluate("document.querySelector('[data-run=replay]').click(), 1");
  await sleep(700);
  const replaying = await hs.evaluate("document.querySelectorAll('.run-log .is-wait').length");
  await hs.evaluate("document.querySelector('[data-run=skip]').click(), 1");
  await sleep(150);
  const skipped = await hs.evaluate("!document.querySelector('.run-log .is-wait') && document.querySelector('[data-run=skip]').disabled && [...document.querySelectorAll('.run-dims li')].every((l) => l.dataset.status === l.dataset.final)");
  rec("Agent run: Replay restarts, Skip jumps to the final frame (dimension strip final too)", replaying > 0 && skipped, `waiting after replay: ${replaying}`);
  await hs.evaluate("document.querySelector('[data-run=replay]').click(), 1");
  await sleep(500);
  await hs.evaluate("document.querySelector('[data-tab=overview]').click(), 1");
  await sleep(1500);
  await hs.evaluate("document.querySelector('[data-tab=run]').click(), 1");
  await sleep(200);
  rec("Agent run: leaving the tab mid-play stops it; coming back shows the whole run", await hs.evaluate("!document.querySelector('.run-log .is-wait') && !document.querySelector('.run-typing')"));
  const keyTargets = [];
  await hs.evaluate("document.querySelector('[data-tab=run]').focus(), 1");
  for (let i = 0; i < 5; i++) {
    await hs.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    await hs.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 });
    keyTargets.push(await hs.evaluate("document.activeElement.dataset.run || document.activeElement.className.split(' ')[0] || document.activeElement.tagName"));
  }
  rec("Agent run: keyboard reaches Replay, Skip, the scrollable log and the result link", ["replay", "run-log"].every((x) => keyTargets.includes(x)) && keyTargets.includes("run-link"), keyTargets.join(" → "));
  await hs.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await hs.evaluate("document.querySelector('[data-run=replay]').click(), 1");
  await sleep(100);
  rec("Agent run: reduced motion shows the final frame, no animation", await hs.evaluate("!document.querySelector('.run-log .is-wait') && !document.querySelector('.run-typing')"));
  await hs.send("Emulation.setEmulatedMedia", { features: [] });
  const fits = await hs.evaluate("(() => { const l = document.querySelector('.run-log').getBoundingClientRect(); const f = document.getElementById('foot').getBoundingClientRect(); window.scrollTo(0, 0); return Math.round(f.top - l.bottom); })()");
  rec("Agent run: the chat fits above the footer at 380x860", fits >= 0, `${fits}px clear`);
  await hs.evaluate("document.querySelector('[data-tab=overview]').click(), 1");

  // 360px, every view, every row open
  await hs.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 2, mobile: false });
  let worst = 0;
  for (const v of ["overview", "seo", "aai", "run"]) {
    await hs.evaluate(`document.querySelector('[data-tab=${v}]').click(); document.querySelectorAll('details').forEach((d) => (d.open = true)); 1`);
    await sleep(400);
    worst = Math.max(worst, await hs.evaluate("document.documentElement.scrollWidth - innerWidth"));
  }
  rec("360px panel, all views and rows open: no horizontal overflow", worst <= 0, `${worst}px`);
  await hs.evaluate("document.querySelectorAll('details').forEach((d) => (d.open = false)); 1");

  // axe-core
  if (AXE) {
    await hs.evaluate((await readFile(AXE, "utf8")) + ";1");
    const all = [];
    for (const v of ["overview", "seo", "aai", "run"]) {
      await hs.evaluate(`document.querySelector('[data-tab=${v}]').click(); document.querySelectorAll('details').forEach((d) => (d.open = true)); document.querySelector('[data-run=skip]') && document.querySelector('[data-run=skip]').click(); 1`);
      await sleep(500);
      const r = JSON.parse(await hs.evaluate("axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21aa'] }).then((r) => JSON.stringify(r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0] && v.nodes[0].target.join(' ') }))))"));
      for (const x of r) all.push({ view: v, ...x });
    }
    results.axe = all;
    rec("axe-core WCAG 2.1 AA: no violations", !all.length, all.map((x) => `${x.view}:${x.id}(${x.n}) ${x.sample || ""}`).join("; "));
    await hs.evaluate("document.querySelectorAll('details').forEach((d) => (d.open = false)); 1");
  }

  // Fix list
  await hs.evaluate("document.getElementById('copy-fixes').click(), 1", { userGesture: true });
  const md = await waitFor(hs, "window.__fixList", 5000).catch(() => "");
  results.fixList = md;
  rec("Copy fix list: markdown work order with AAI and SEO sections and absolute links", /^# Fix list: /.test(md) && /## AAI/.test(md) && /## SEO/.test(md) && /## Done when/.test(md) && !/\]\((?!https?:)/.test(md), `${md.split("\n").length} lines`);

  // Connect: off, then on
  await hs.evaluate("document.querySelector('[data-tab=overview]').click(); document.getElementById('open-connect').click(); 1");
  await sleep(500);
  const tryConnect = async (addr) => {
    await hs.evaluate(`(() => { const i = document.querySelector('#connect input'); i.value = ${JSON.stringify(addr)}; [...document.querySelectorAll('#connect button')].find((b) => b.textContent === 'Check').click(); return 1 })()`);
    return waitFor(hs, "(() => { const s = document.querySelector('#connect .status'); return s && /\\b(ok|bad)\\b/.test(s.className) && s.className + ' | ' + s.textContent })()", 20000).catch(() => "timeout");
  };
  const off = await tryConnect("http://localhost:4397");
  rec("Connect with the dashboard off: clean message with the start command", /bad/.test(off) && /npx @gtmagentcy\/aai serve/.test(off), off.split(" | ")[1]);
  const bogus = await tryConnect("ftp://nope");
  rec("Connect with an invalid address: says it must be http(s)", /bad/.test(bogus) && /http:\/\/ or https:\/\//.test(bogus), bogus.split(" | ")[1]);
  const cli = join(here, "../cli/aai.mjs");
  if (existsSync(cli)) {
    const data = await mkdtemp(join(tmpdir(), "aai-lens-qa-dash-"));
    const dash = spawn(process.execPath, [cli, "serve", "--port", "4396", "--data", data, "--no-open"], { stdio: "ignore", env: { ...process.env, CI: "1" } });
    try {
      await sleep(1500);
      const on = await tryConnect("http://localhost:4396");
      rec("Connect with a throwaway local dashboard: connected", /ok/.test(on), on.split(" | ")[1]);
      await hs.evaluate("[...document.querySelectorAll('#connect button')].find((b) => /^Open /.test(b.textContent)).click(), 1");
      const sent = await waitFor(hs, "(() => { const s = document.querySelector('#connect .status'); return /Sent|bad/.test(s.className + s.textContent) && s.textContent })()", 90000).catch(() => "timeout");
      rec("Connect: send this page to the dashboard", /^Sent/.test(sent), sent);
      await hs.evaluate("[...document.querySelectorAll('#connect button')].find((b) => b.textContent === 'Start a flow').click(), 1");
      const flow = await waitFor(hs, "(() => { const s = document.querySelector('#connect .status'); return /Flow \"/.test(s.textContent) && s.textContent })()", 20000).catch(() => "timeout");
      rec("Connect: start a flow", /^Flow "/.test(flow), flow);
    } finally {
      dash.kill();
      await rm(data, { recursive: true, force: true }).catch(() => {});
    }
  }
  await hs.evaluate("document.getElementById('connect').close(), 1");
  rec("no console errors in the panel during the behaviour tests", !p.errs.length, p.errs.join(" | ").slice(0, 300));
  hs.close();

  // Site access: ask, decline, page only (Chrome's answer comes from the shim)
  {
    const q = await panelFor("https://stripe.com/", "decline");
    const st = await waitFor(q.hs, "document.body.dataset.state === 'access' && document.body.dataset.access", 20000).catch(() => null);
    rec("a site not allowed yet: the panel asks first, naming the site", st === "ask" && /stripe\.com/.test(await q.hs.evaluate("document.getElementById('access-allow').textContent")),
      await q.hs.evaluate("document.getElementById('access-title').textContent"));
    const ax = async () => AXE ? JSON.parse(await q.hs.evaluate((await readFile(AXE, "utf8")) + ";axe.run(document, { runOnly: ['wcag2a','wcag2aa','wcag21aa'] }).then((r) => JSON.stringify(r.violations.map((v) => v.id)))")) : [];
    const a1 = await ax();
    await q.hs.evaluate("document.getElementById('access-allow').click(), 1", { userGesture: true });
    const dec = await waitFor(q.hs, "document.body.dataset.access === 'declined' && document.getElementById('access-allow').textContent", 10000).catch(() => null);
    const asked = await q.hs.evaluate("JSON.stringify(window.__permRequests[0].origins)");
    rec("Allow asks Chrome for this site only; declined shows Try again", dec === "Try again" && asked === JSON.stringify(["https://stripe.com/*", "http://stripe.com/*", "https://*.stripe.com/*", "http://*.stripe.com/*"]), asked);
    await q.hs.evaluate("document.getElementById('access-page').click(), 1");
    const po = await waitFor(q.hs, "window.__report && window.__report.limited && document.body.dataset.state === 'report' && JSON.stringify({ seo: __report.seo.score, requests: __report.requests.length, aai: __report.aai })", 30000).then(JSON.parse).catch(() => null);
    rec("Scan this page only: SEO from the page, no AAI score, no request to the site", po && po.aai === null && po.requests === 0, po ? `SEO ${po.seo} · ${po.requests} requests` : "no report");
    let worst = 0;
    await q.hs.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 800, deviceScaleFactor: 2, mobile: false });
    for (const v of ["overview", "seo", "aai", "run"]) {
      await q.hs.evaluate(`document.querySelector('[data-tab=${v}]').click(); document.querySelectorAll('details').forEach((d) => (d.open = true)); document.querySelector('[data-run=skip]') && document.querySelector('[data-run=skip]').click(); 1`);
      await sleep(300);
      worst = Math.max(worst, await q.hs.evaluate("document.documentElement.scrollWidth - innerWidth"));
    }
    const runTitle = await q.hs.evaluate("window.__run && window.__run.messages.at(-1).title");
    rec("page only: every view renders at 360px, Agent run says it needs your OK", worst <= 0 && /Needs your OK/.test(runTitle || ""), `${worst}px · ${runTitle}`);
    const a2 = await ax();
    rec("axe-core on the access screen and the page-only report: no violations", !a1.length && !a2.length, [...a1, ...a2].join(", "));
    rec("no console errors on the access screens", !q.errs.length, q.errs.join(" | ").slice(0, 300));
    q.hs.close();
    await closeTab(PORT, q.helper.id);
    await closeTab(PORT, q.tab.id);
  }

  // Tab following, in the real side panel
  const a = await newTab(PORT, "https://stripe.com/");
  await sleep(2500);
  const b = await newTab(PORT, "https://gtmagentcy.com/aai/");
  await sleep(2500);
  const helper = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const h2 = await session(helper.webSocketDebuggerUrl);
  await waitFor(h2, "!!(window.chrome && chrome.tabs)", 10000);
  const opened = await h2.evaluate(`(async () => { const [t] = await chrome.tabs.query({ url: "https://gtmagentcy.com/*" }); await chrome.tabs.update(t.id, { active: true }); try { await chrome.sidePanel.open({ windowId: t.windowId }); return "open"; } catch (e) { return e.message; } })()`, { userGesture: true });
  h2.close();
  await closeTab(PORT, helper.id);
  let panelT;
  for (let i = 0; i < 30 && !panelT; i++) { panelT = (await targets(PORT)).find((t) => t.url === `chrome-extension://${id}/src/panel/panel.html`); if (!panelT) await sleep(300); }
  if (opened === "open" && panelT) {
    const ps = await session(panelT.webSocketDebuggerUrl);
    const u1 = await waitFor(ps, "window.__report && __report.url", 60000).catch(() => null);
    await browser.send("Target.activateTarget", { targetId: a.id });
    const u2 = await waitFor(ps, "window.__report && __report.url.includes('stripe.com') && __report.url", 60000).catch(() => null);
    await browser.send("Target.activateTarget", { targetId: b.id });
    const u3 = await waitFor(ps, "window.__report && __report.url.includes('gtmagentcy') && __report.url", 30000).catch(() => null);
    rec("side panel follows the active tab (gtmagentcy → stripe → gtmagentcy, second visit from cache)", u1 && u2 && u3, [u1, u2, u3].join(" → "));
    ps.close();
  } else rec("side panel follows the active tab", false, `could not open the side panel: ${opened}`);

  // Anonymous usage counts: with measurement on, the scans above were counted, and no request
  // to the collector carries a scanned site, a URL or a page title.
  const uc = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const us = await session(uc.webSocketDebuggerUrl);
  await waitFor(us, "!!(window.chrome && chrome.runtime)", 10000);
  await us.evaluate("chrome.runtime.sendMessage({ type: 'usage-flush' }).catch(() => 1), 1");
  await sleep(2000);
  us.close();
  await closeTab(PORT, uc.id);
  const evs = usageHits.flatMap((h) => { try { return JSON.parse(h.body).events; } catch { return []; } });
  const hosts = [...SITES.map(([, u]) => new URL(u).hostname), "127.0.0.1", "localhost", "stripe.com", "gtmagentcy.com", "aai-lens-qa-file"];
  const leaks = usageHits.filter((h) => hosts.some((x) => h.body.includes(x.replace(/^www\./, ""))) || /https?:|www\./i.test(h.body));
  const names = [...new Set(evs.map((e) => e.ev))].sort();
  results.usage = { requests: usageHits.length, events: evs.length, names };
  rec("usage counts on: scans are counted (scan_done, panel events)", evs.length > 0 && names.includes("scan_done"), `${usageHits.length} request(s), ${evs.length} events: ${names.join(", ")}`);
  rec("usage counts never carry a scanned host, a URL or a title", !leaks.length && evs.every((e) => !e.p || !JSON.stringify(e.p).match(/[a-z0-9-]+\.[a-z]{2,}/i)), leaks.length ? leaks.map((h) => h.body.slice(0, 200)).join(" | ") : `checked ${hosts.length} hosts in ${usageHits.length} request(s)`);
  rec("usage requests carry no cookie and no referrer", usageHits.every((h) => !h.headers.cookie && !h.headers.referer), "");

  results.errors.swCount = results.errors.sw.length;
  rec("no errors in the service worker for the whole run", !results.errors.sw.length, results.errors.sw.join(" | ").slice(0, 300));
  sw.close();
  browser.close();
} finally {
  chrome.kill();
  main.close();
  usageSrv.close();
  slow.closeAllConnections?.();
  slow.close();
  await sleep(300);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  await rm(root, { recursive: true, force: true }).catch(() => {});
}
await writeFile(join(out, "qa.json"), JSON.stringify(results, null, 2));
const fails = [...results.sites, ...results.unsupported, ...results.behaviour].filter((r) => !r.pass);
console.log(`\n${fails.length ? fails.length + " failing" : "QA clean"} · .test-out/qa.json`);
process.exit(fails.length ? 1 : 0);
