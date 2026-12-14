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
 */
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir, homedir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { launchChrome, waitForCdp, targets, newTab, session, waitFor, sleep } from "./cdp.mjs";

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
try {
  const version = await waitForCdp(PORT);
  console.log(`Chrome ${version.Browser}`);
  const browser = await session(version.webSocketDebuggerUrl);
  // ROOT=<unzipped package> checks the packaged copy instead of the working tree.
  const { id } = await browser.send("Extensions.loadUnpacked", { path: process.env.ROOT || root });
  console.log("✓ extension installed:", id);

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

  for (const url of urls) {
    const page = await newTab(PORT, url);
    const ps = await session(page.webSocketDebuggerUrl);
    await waitFor(ps, "document.readyState === 'complete'", 30000);
    await sleep(1000);
    // The URL the tab ended on, after any redirect to another host (docs.anthropic.com -> platform.claude.com).
    const finalUrl = await ps.evaluate("location.href").catch(() => url);
    ps.close();

    // The panel page, pinned to that tab, sized like a side panel.
    const helper = await newTab(PORT, `chrome-extension://${id}/src/panel/panel.html?tab=0`);
    const hs = await session(helper.webSocketDebuggerUrl);
    await waitFor(hs, "typeof chrome !== 'undefined' && !!chrome.tabs", 10000);
    const realTabId = await hs.evaluate(`chrome.tabs.query({}).then((t) => (t.find((x) => x.url && (x.url.startsWith(${JSON.stringify(url)}) || x.url === ${JSON.stringify(finalUrl)})) || {}).id)`);
    if (!realTabId) throw new Error(`the extension can't see the tab for ${url}`);
    await hs.send("Emulation.setDeviceMetricsOverride", { width: 380, height: 860, deviceScaleFactor: 2, mobile: false });
    await hs.send("Page.navigate", { url: `chrome-extension://${id}/src/panel/panel.html?tab=${realTabId}` });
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
}
process.exit(failed ? 1 : 0);
