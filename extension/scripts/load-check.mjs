/**
 * Load the unpacked extension in a real Chrome and drive real scans through it.
 *
 *   node scripts/load-check.mjs                      gtmagentcy.com/aai/ and stripe.com
 *   node scripts/load-check.mjs https://example.com  any URLs
 *   HEADFUL=1 node scripts/load-check.mjs            watch it
 *   ROOT=/tmp/unzipped node scripts/load-check.mjs   check the packaged zip, unzipped
 *
 * Asserts: the extension installs over CDP (Extensions.loadUnpacked; Chrome 137+
 * ignores --load-extension), the service-worker target appears (so the module
 * graph evaluated), the permissions it needs are live, and the panel renders a
 * scan of a real page through the real port -> worker -> injection path. Saves
 * panel screenshots to docs/screenshots/ and compares the AAI score with the CLI.
 *
 * Host access (0.4.1). Part 1 runs on the build as shipped, with no site access:
 * ⌥⇧L on a page runs the icon-click path (side panel opens, activeTab is granted,
 * Chrome's permission prompt opens for that one site), the panel waits for the
 * answer, "Scan this page only" reads the page with no request to the site, and a
 * decline shows the retry screen. Chrome's prompt is browser UI that CDP can't
 * click: headless it stays open, so the decline answer comes from a shim on
 * chrome.permissions (scripts/pregrant.mjs), and part 2 scans with the test flag,
 * a pre-granted temp copy of the extension, Allow answered by the same shim.
 * HEADFUL=1 Chrome has answered the prompt itself; part 1 then also scans for real.
 */
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { launchChrome, waitForCdp, targets, newTab, closeTab, session, waitFor, sleep } from "./cdp.mjs";
import { pregrantedCopy, permissionShim } from "./pregrant.mjs";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9442;
const urls = process.argv.slice(2).length ? process.argv.slice(2) : ["https://gtmagentcy.com/aai/", "https://stripe.com/"];
const AAI_REPO = process.env.AAI_REPO || join(root, ".."); // this extension lives in extension/ of the AAI repo
const CLI = join(AAI_REPO, "cli/aai-lint.mjs");
const shots = join(root, "docs/screenshots");
await mkdir(shots, { recursive: true });

const profile = await mkdtemp(join(tmpdir(), "aai-lens-load-"));
const chrome = launchChrome({ port: PORT, profile, headless: !process.env.HEADFUL, extensions: true, args: ["--window-size=1400,950", "about:blank"] });
let stderr = "";
chrome.stderr?.on("data", (d) => (stderr += d));

let failed = false;
let pre = null;
const must = (cond, label) => { if (!cond) throw new Error(label); console.log("✓", label); };
const stateJs = `JSON.stringify({ state: document.body.dataset.state, access: document.body.dataset.access || null, title: document.getElementById('access-title').textContent,
  allow: document.getElementById('access-allow').textContent, error: document.getElementById('error-body').textContent,
  report: window.__report ? { aai: window.__report.aai && window.__report.aai.total, limited: !!window.__report.limited, requests: window.__report.requests.length, verdict: window.__report.verdict } : null,
  asked: window.__permRequests || null })`;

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

/** Part 1: the shipped build, no site access until the person allows it. */
async function accessChecks(id) {
  const man = JSON.parse(await (await swSession(id)).evaluate("JSON.stringify(chrome.runtime.getManifest())"));
  must(man.permissions.includes("activeTab") && !man.host_permissions && JSON.stringify(man.optional_host_permissions) === JSON.stringify(["https://*/*", "http://*/*"]),
    `manifest: ${man.permissions.join(", ")}; no host_permissions; optional_host_permissions ${man.optional_host_permissions.join(" ")}`);
  const ctlT = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const ctl = await session(ctlT.webSocketDebuggerUrl);
  await waitFor(ctl, "!!(window.chrome && chrome.tabs)", 10000);
  must(JSON.parse(await ctl.evaluate("chrome.permissions.getAll().then((p) => JSON.stringify(p.origins))")).length === 0, "installed with access to no site");

  const target = urls[urls.length - 1];
  const site = await newTab(PORT, target);
  const ss = await session(site.webSocketDebuggerUrl);
  await waitFor(ss, "document.readyState === 'complete'", 30000);
  const hidden = await ctl.evaluate("chrome.tabs.query({}).then((t) => t.filter((x) => !x.url).length)");
  must(hidden >= 1, `before the icon is clicked the extension can't even see the page's URL (${hidden} tab(s) hidden)`);

  // ⌥⇧L = the toolbar icon: action.onClicked opens the panel, activeTab is granted, Chrome is asked for this one site.
  // A synthetic key press can land before the page has focus: try up to three times.
  let note = null;
  for (let i = 0; i < 3 && !note?.domain; i++) {
    await ss.send("Page.bringToFront");
    await sleep(1500);
    await ctl.evaluate("chrome.storage.session.remove('access').then(() => 1)");
    for (const type of ["rawKeyDown", "keyUp"]) await ss.send("Input.dispatchKeyEvent", { type, modifiers: 1 | 8, key: "L", code: "KeyL", windowsVirtualKeyCode: 76, nativeVirtualKeyCode: 76 });
    note = await waitFor(ctl, "chrome.storage.session.get('access').then((x) => x.access && JSON.stringify(x.access))", 10000).then(JSON.parse).catch(() => null);
  }
  if (!note) throw new Error("⌥⇧L never reached the extension");
  const tab = JSON.parse(await ctl.evaluate("chrome.tabs.query({ active: true, lastFocusedWindow: true }).then(([t]) => JSON.stringify({ id: t.id, url: t.url || null }))"));
  console.log("  icon-click note:", JSON.stringify(note), "active tab:", JSON.stringify(tab));
  must(note.state !== "error", `⌥⇧L: permissions.request({ origins }) accepted by Chrome for ${note.domain}: ${note.state}${note.message ? " " + note.message : ""}`);
  must(!!tab.url, `⌥⇧L: activeTab granted, the page's URL is visible (${tab.url})`);
  let panelT;
  for (let i = 0; i < 30 && !panelT; i++) { panelT = (await targets(PORT)).find((t) => t.url === `chrome-extension://${id}/src/panel/panel.html`); if (!panelT) await sleep(300); }
  must(!!panelT, "⌥⇧L: the side panel opened");
  const ps = await session(panelT.webSocketDebuggerUrl);
  if (note.state === "asking") {
    // Headless: Chrome's prompt is open and nobody answers it.
    const st = JSON.parse(await waitFor(ps, `document.body.dataset.state === 'access' && ${stateJs}`, 15000));
    must(st.access === "asking" && new RegExp(note.domain.replace(/\./g, "\\.")).test(st.allow), `panel while Chrome's prompt is open: "${st.title}" · button "${st.allow}"`);
    await shot(ps, `access-asking`);
    // Not allowed: the page alone, through activeTab.
    await ps.evaluate("document.getElementById('access-page').click(), 1", { userGesture: true });
    const po = JSON.parse(await waitFor(ps, `document.body.dataset.state === 'report' && ${stateJs}`, 30000));
    must(po.report.limited && po.report.aai === null && po.report.requests === 0, `"Scan this page only": SEO from the page, no AAI score, ${po.report.requests} requests to the site · "${po.report.verdict}"`);
    await shot(ps, `page-only`);
  } else if (note.state === "granted") {
    const r = JSON.parse(await waitFor(ps, `document.body.dataset.state === 'report' && ${stateJs}`, 90000));
    must(r.report.aai != null && !r.report.limited, `Chrome granted ${note.domain}; the side panel scanned it: AAI ${r.report.aai}/75, ${r.report.requests} requests`);
  }
  ps.close();

  // The panel's own Allow button, declined (shim), then Try again, then page only.
  const pt = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
  const p = await session(pt.webSocketDebuggerUrl);
  await p.send("Page.enable");
  await p.send("Page.addScriptToEvaluateOnNewDocument", { source: permissionShim("decline") });
  await p.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 860, deviceScaleFactor: 2, mobile: false });
  await p.send("Page.navigate", { url: `chrome-extension://${id}/src/panel/panel.html?tab=${tab.id}` });
  let st = JSON.parse(await waitFor(p, `document.body.dataset.state === 'access' && ${stateJs}`, 15000));
  must(/^(ask|asking)$/.test(st.access), `panel on a site not allowed: "${st.title}"`);
  if (st.access === "ask") await shot(p, "access-ask");
  await p.evaluate("document.getElementById('access-allow').click(), 1", { userGesture: true });
  st = JSON.parse(await waitFor(p, `document.body.dataset.access === 'declined' && ${stateJs}`, 10000));
  const asked = st.asked[0]?.origins || [];
  must(st.allow === "Try again" && asked.length === 4 && asked.every((o) => o.includes(note.domain)),
    `declined: "${st.title}" · button "${st.allow}" · asked for ${asked.join(" ")}`);
  await shot(p, "access-declined");
  await p.evaluate("document.getElementById('access-allow').click(), 1", { userGesture: true });
  await sleep(300);
  must((await p.evaluate("window.__permRequests.length")) === 2 && (await p.evaluate("document.body.dataset.access")) === "declined", "Try again asks Chrome again");
  p.close(); await closeTab(PORT, pt.id);
  ctl.close(); await closeTab(PORT, ctlT.id);
  ss.close(); await closeTab(PORT, site.id);
}

async function swSession(id) {
  let worker;
  for (let i = 0; i < 40 && !worker; i++) {
    worker = (await targets(PORT)).find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${id}/`));
    if (!worker) await sleep(250);
  }
  if (!worker) throw new Error("service worker never registered: the module graph failed to load");
  return session(worker.webSocketDebuggerUrl);
}
async function shot(s, name) {
  await sleep(500);
  const tag = process.env.SHOT_TAG || "v0.4.1";
  await writeFile(join(shots, `${tag}-${name}.png`), Buffer.from((await s.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
}

try {
  const version = await waitForCdp(PORT);
  console.log(`Chrome ${version.Browser}`);
  const browser = await session(version.webSocketDebuggerUrl);
  // ROOT=<unzipped package> checks the packaged copy instead of the working tree.
  const { id } = await browser.send("Extensions.loadUnpacked", { path: process.env.ROOT || root });
  console.log("✓ extension installed:", id);
  if (!(await closeWelcome(PORT, id))) throw new Error("the install didn't open the welcome page");
  console.log("✓ the install opened the welcome page (closed for the checks below)");

  let worker;
  for (let i = 0; i < 40 && !worker; i++) {
    worker = (await targets(PORT)).find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${id}/`));
    if (!worker) await sleep(250);
  }
  if (!worker) throw new Error("service worker never registered: the module graph failed to load");
  console.log("✓ service worker target:", worker.url);

  const sw = await session(worker.webSocketDebuggerUrl);
  const info = JSON.parse(await sw.evaluate(`JSON.stringify({ name: chrome.runtime.getManifest().name, version: chrome.runtime.getManifest().version,
    sidePanel: !!chrome.sidePanel?.open, scripting: !!chrome.scripting?.executeScript, dnr: !!chrome.declarativeNetRequest?.updateSessionRules,
    commands: null })`));
  console.log(`✓ manifest: ${info.name} ${info.version}`);
  for (const k of ["sidePanel", "scripting", "dnr"]) if (!info[k]) throw new Error(`${k} API unavailable`);
  console.log("✓ sidePanel, scripting and declarativeNetRequest APIs available");
  const cmds = await sw.evaluate(`chrome.commands.getAll().then((c) => JSON.stringify(c.map((x) => x.name + "=" + (x.shortcut || "unset"))))`);
  console.log("✓ commands:", cmds);
  sw.close();

  console.log("\nPart 1: host access on the build as shipped");
  await accessChecks(id);

  console.log("\nPart 2: scans, with the test flag (a pre-granted temp copy; Allow answered by a shim)");
  pre = await pregrantedCopy(process.env.ROOT || root);
  const scanId = (await browser.send("Extensions.loadUnpacked", { path: pre })).id;
  await closeWelcome(PORT, scanId);
  (await swSession(scanId)).close();

  for (const url of urls) {
    const page = await newTab(PORT, url);
    const ps = await session(page.webSocketDebuggerUrl);
    await waitFor(ps, "document.readyState === 'complete'", 30000);
    await sleep(1000);
    // The URL the tab ended on, after any redirect to another host (docs.anthropic.com -> platform.claude.com).
    const finalUrl = await ps.evaluate("location.href").catch(() => url);
    ps.close();

    // The panel page, pinned to that tab, sized like a side panel.
    const helper = await newTab(PORT, `chrome-extension://${scanId}/src/panel/panel.html?tab=0`);
    const hs = await session(helper.webSocketDebuggerUrl);
    const first = url === urls[0];
    if (first) { await hs.send("Page.enable"); await hs.send("Page.addScriptToEvaluateOnNewDocument", { source: permissionShim("grant") }); }
    await waitFor(hs, "typeof chrome !== 'undefined' && !!chrome.tabs", 10000);
    const realTabId = await hs.evaluate(`chrome.tabs.query({}).then((t) => (t.find((x) => x.url === ${JSON.stringify(finalUrl)}) || t.find((x) => x.url && x.url.startsWith(${JSON.stringify(url)})) || {}).id)`);
    if (!realTabId) throw new Error(`the extension can't see the tab for ${url}`);
    await hs.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 860, deviceScaleFactor: 2, mobile: false });
    await hs.send("Page.navigate", { url: `chrome-extension://${scanId}/src/panel/panel.html?tab=${realTabId}` });
    if (first) {
      const st = JSON.parse(await waitFor(hs, `document.body.dataset.state === 'access' && ${stateJs}`, 15000));
      must(st.access === "ask", `the panel asks before reading ${new URL(finalUrl).host}: "${st.title}"`);
      await hs.evaluate("document.getElementById('access-allow').click(), 1", { userGesture: true });
      must((await hs.evaluate("window.__permRequests.length")) === 1, "Allow → chrome.permissions.request, answered Allow → the scan starts");
    }
    const t0 = Date.now();
    const done = await waitFor(hs, `(window.__report && JSON.stringify({ seo: __report.seo.score, aai: __report.aai && __report.aai.total, band: __report.aai && __report.aai.band,
      checks: __report.aai && __report.aai.dims.flatMap((d) => d.checks.map((c) => [c.id, c.pass])), err: __report.aaiError, requests: __report.requests.length,
      ua: null })) || (document.body.dataset.state === 'error' && JSON.stringify({ error: document.getElementById('error-body').textContent }))`, 90000, 400);
    const r = JSON.parse(done);
    if (r.error) throw new Error(`scan of ${url} failed in the panel: ${r.error}`);
    console.log(`✓ panel rendered a scan of ${url}: SEO ${r.seo}/100 · AAI ${r.aai}/75 ${r.band} · ${r.requests} requests · ${Date.now() - t0} ms`);

    // Every tab renders, and the fix list builds.
    await hs.evaluate(`document.getElementById('copy-fixes').click()`, { userGesture: true });
    const fl = await waitFor(hs, "window.__fixList", 5000);
    console.log(`✓ fix list: ${fl.split("\n").length} lines, starts "${fl.split("\n")[0]}"`);

    const slug = new URL(url).host.replace(/^www\./, "").replace(/[^a-z0-9.-]/gi, "_");
    const tag = process.env.SHOT_TAG || "v0.4";
    await sleep(2200); // let the toast fade, rings fill and images settle
    const SHOTS = [
      ["overview", "document.querySelector('[data-tab=overview]').click()"],
      ["aai", "document.querySelector('[data-tab=aai]').click()"],
      ["aai-deep-dive", `document.querySelector('[data-tab=aai]').click(); const d = document.getElementById('dim-act'); d.open = true;
        const c = d.querySelector('details.check:not(:has(.dot.pass))') || d.querySelector('details.check'); c.open = true; d.scrollIntoView({ block: 'start' }); window.scrollBy(0, -100)`],
      ["seo", "document.querySelector('[data-tab=seo]').click(); document.getElementById('seo-page').open = true"],
      ["run", "document.querySelector('[data-tab=run]').click(); document.querySelector('[data-run=skip]').click(); setTimeout(() => (document.querySelector('.run-log').scrollTop = 0), 100)"],
      ["run-end", "document.querySelector('[data-tab=run]').click(); setTimeout(() => (document.querySelector('.run-log').scrollTop = 1e6), 100)"],
    ];
    if (url === urls[0]) SHOTS.push(["connect", "document.querySelector('[data-tab=overview]').click(); document.getElementById('open-connect').click()"]);
    for (const [name, js] of SHOTS) {
      await hs.evaluate(`(() => { document.querySelectorAll('details[open]').forEach((d) => (d.open = false)); window.scrollTo(0, 0); ${js}; return 1 })()`);
      await sleep(900);
      const shot = await hs.send("Page.captureScreenshot", { format: "png" });
      await writeFile(join(shots, `${tag}-${slug}-${name}.png`), Buffer.from(shot.data, "base64"));
    }
    if (url === urls[0] && existsSync(join(AAI_REPO, "cli/aai.mjs"))) {
      // The optional Connect path, from inside the extension, against a throwaway local dashboard.
      const data = await mkdtemp(join(tmpdir(), "aai-lens-dash-"));
      const dashProc = spawn(process.execPath, [join(AAI_REPO, "cli/aai.mjs"), "serve", "--port", "4398", "--data", data, "--no-open"], { stdio: "ignore", env: { ...process.env, CI: "1" } });
      try {
        await sleep(1500);
        await hs.evaluate(`(() => { const i = document.querySelector('#connect input'); i.value = 'http://localhost:4398'; [...document.querySelectorAll('#connect button')].find((b) => b.textContent === 'Check').click(); return 1 })()`);
        const st = await waitFor(hs, "(() => { const s = document.querySelector('#connect .status'); return s && /ok|bad/.test(s.className) && s.className + ' | ' + s.textContent })()", 20000);
        if (!/ok/.test(st)) throw new Error("connect from the extension failed: " + st);
        await sleep(600);
        await hs.evaluate("document.querySelector('#connect .actions').scrollIntoView({ block: 'center' }), 1");
        await writeFile(join(shots, `${tag}-${slug}-connected.png`), Buffer.from((await hs.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
        console.log("✓ connect from the extension to a local AAI dashboard:", st.split(" | ")[1]);
      } finally {
        dashProc.kill();
        await rm(data, { recursive: true, force: true }).catch(() => {});
      }
    }
    await hs.evaluate("document.getElementById('connect').open && document.getElementById('connect').close(), 1");
    console.log(`✓ screenshots: docs/screenshots/${tag}-${slug}-{${SHOTS.map((s) => s[0]).join(",")}}.png`);

    if (existsSync(CLI)) {
      const { stdout } = await run(process.execPath, [CLI, url, "--json"], { timeout: 120000, maxBuffer: 20e6 });
      const cli = JSON.parse(stdout);
      const diffs = cli.checks.filter((c) => (r.checks.find(([id]) => id === c.id) || [])[1] !== c.pass).map((c) => `${c.id} (CLI ${c.pass ? "pass" : "fail"}: ${c.detail})`);
      console.log(`${cli.estimate.total === r.aai && !diffs.length ? "✓" : "≠"} CLI on the same URL: ${cli.estimate.total}/75${diffs.length ? " · differs on " + diffs.join("; ") : " · every check agrees"}`);
    }
    hs.close();
  }
  browser.close();
} catch (e) {
  failed = true;
  console.error("✗", e.message);
  const lines = stderr.split("\n").filter((l) => l && !/CVDisplayLink|GCM|Fontconfig|DevTools listening/.test(l)).slice(0, 20);
  if (lines.length) console.error("--- chrome stderr ---\n" + lines.join("\n"));
} finally {
  chrome.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
  if (pre) await rm(pre, { recursive: true, force: true }).catch(() => {});
}
process.exit(failed ? 1 : 0);
