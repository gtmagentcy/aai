/**
 * The welcome page in a real Chrome: installs the extension over CDP, checks that
 * the install opens src/welcome/welcome.html in a tab, that the page loads nothing
 * from the network and asks for no permission, that the guided demo's captures
 * and demo.json load and its controls work, and screenshots the page at 1280
 * wide (docs/welcome-1280.png) and the demo mid-step (docs/welcome-demo-step2.png).
 *
 *   node scripts/welcome-shot.mjs
 *   ROOT=/path/to/unzipped node scripts/welcome-shot.mjs
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChrome, waitForCdp, targets, session, waitFor, sleep } from "./cdp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 9447;
const out = join(root, "docs/welcome-1280.png");
const STEP = Number(process.env.DEMO_STEP || 2); // the demo step to capture mid-way (1-7)
const outDemo = join(root, `docs/welcome-demo-step${STEP}.png`);
const scrollY0 = () => 0; // the demo is measured with the page scrolled to the top
const profile = await mkdtemp(join(tmpdir(), "aai-lens-welcome-"));
const chrome = launchChrome({ port: PORT, profile, extensions: true, args: ["--window-size=1280,900", "about:blank"] });
const must = (cond, label) => { if (!cond) throw new Error(label); console.log("✓", label); };

let failed = false;
try {
  const browser = await session((await waitForCdp(PORT)).webSocketDebuggerUrl);
  const { id } = await browser.send("Extensions.loadUnpacked", { path: process.env.ROOT || root });
  const url = `chrome-extension://${id}/src/welcome/welcome.html`;

  let tab;
  for (let i = 0; i < 40 && !tab; i++) {
    tab = (await targets(PORT)).find((t) => t.type === "page" && t.url === url);
    if (!tab) await sleep(250);
  }
  must(!!tab, "install opens the welcome page in a tab");

  const s = await session(tab.webSocketDebuggerUrl);
  await s.send("Network.enable");
  const remote = [];
  s.on((m) => {
    if (m.method === "Network.requestWillBeSent" && !/^(chrome-extension|data):/.test(m.params.request.url)) remote.push(m.params.request.url);
  });
  await s.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await s.send("Page.reload");
  await sleep(500);
  await waitFor(s, "document.readyState === 'complete' && document.fonts.status === 'loaded'", 15000);
  await sleep(400);

  const info = JSON.parse(await s.evaluate(`JSON.stringify({
    shortcut: document.getElementById('shortcut').textContent,
    version: document.getElementById('ver').textContent.trim(),
    images: [...document.images].filter((i) => !i.complete || !i.naturalWidth).map((i) => i.src),
    frames: [...document.querySelectorAll('#demo .frame, #demo .page')].map((i) => [i.getAttribute('src'), i.naturalWidth]),
    overflow: document.documentElement.scrollWidth > innerWidth,
    height: document.documentElement.scrollHeight,
    try: document.getElementById('try').href,
    external: [...document.querySelectorAll('a[href^="http"]')].filter((a) => a.target !== '_blank' || !/noopener/.test(a.rel)).map((a) => a.href),
    text: document.body.innerText,
  })`));
  must(info.version === (await s.evaluate("chrome.runtime.getManifest().version")), `version shown: ${info.version}`);
  must(/⌥⇧L|Alt\+Shift\+L/.test(info.shortcut), `shortcut label for this OS: ${info.shortcut}`);
  must(info.images.length === 0, `every image loads${info.images.length ? ": " + info.images.join(", ") : ""}`);
  must(info.frames.length === 9 && info.frames.every(([, w]) => w > 0), `demo: the page and ${info.frames.length - 1} panel captures load (${info.frames.map(([src, w]) => src.split("/").pop() + " " + w + "px").join(", ")})`);
  const demo = JSON.parse(await waitFor(s, "window.__demo && window.__demo.data && JSON.stringify({ steps: __demo.steps, scan: __demo.data.scan, captured: __demo.data.captured, regions: Object.keys(__demo.data.regions) })", 5000));
  must(demo.steps === 10 && demo.scan.aai != null && demo.regions.length >= 8, `demo: demo.json loads, ${demo.steps} steps, scan of ${demo.captured}: SEO ${demo.scan.seo}/100 · AAI ${demo.scan.aai}/${demo.scan.of} ${demo.scan.band}`);
  const cap3 = await s.evaluate("window.__demo.go(5), document.getElementById('demo-text').textContent");
  must(cap3.includes(`AAI ${demo.scan.aai}/${demo.scan.of}`) && cap3.includes(`SEO ${demo.scan.seo}/100`), `demo: scan step's caption carries the scan's numbers: "${cap3}"`);
  const ctl = JSON.parse(await s.evaluate(`(() => { document.getElementById('demo-next').click(); const a = document.getElementById('demo-count').textContent;
    document.getElementById('demo-prev').click(); const b = document.getElementById('demo-count').textContent;
    document.querySelectorAll('#demo-dots .dot')[9].click(); const c = document.getElementById('demo-count').textContent; const mode = document.getElementById('demo-play').dataset.mode;
    return JSON.stringify({ a, b, c, mode, dots: document.querySelectorAll('#demo-dots .dot').length }); })()`));
  must(ctl.a === "Step 7 of 10" && ctl.b === "Step 6 of 10" && ctl.c === "Step 10 of 10" && ctl.mode === "replay" && ctl.dots === 10, `demo controls: next, prev, dots, Replay on the last step (${ctl.a} → ${ctl.b} → ${ctl.c}, ${ctl.mode})`);
  const pin = JSON.parse(await s.evaluate(`(async () => { const st = () => document.getElementById('stage'); const pause = () => new Promise((r) => setTimeout(r, 4500));
    window.__demo.go(0); await new Promise((r) => setTimeout(r, 50)); const before = st().classList.contains('pinned');
    window.__demo.go(1); await pause(); const menu = document.getElementById('demo-menu').classList.contains('on'), pinOn = document.getElementById('demo-pin').classList.contains('on'), during = st().classList.contains('pinned');
    window.__demo.go(2); await pause(); const after = st().classList.contains('pinned') && !document.getElementById('demo-menu').classList.contains('on');
    return JSON.stringify({ before, menu, pinOn, during, after, cap: document.getElementById('demo-text').textContent }); })()`));
  must(!pin.before && pin.menu && pin.pinOn && !pin.during && pin.after, `demo pin steps: no Lens icon before pinning, the menu's pin turns on, then the icon is in the toolbar ("${pin.cap}")`);
  must(!info.overflow, "no horizontal scroll at 1280");
  must(info.try === "https://stripe.com/", "Try it now links to stripe.com");
  must(info.external.length === 0, `every external link opens in a new tab with rel=noopener${info.external.length ? ": " + info.external.join(", ") : ""}`);
  must(!/\$\s?\d|€\s?\d|per month|\/mo\b/i.test(info.text), "no prices on the page");
  must(!/novu/i.test(info.text), "no mention of Novu");
  await browser.send("Browser.grantPermissions", { origin: `chrome-extension://${id}`, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] }).catch(() => {});
  await s.send("Page.bringToFront");
  await s.evaluate("document.getElementById('copy-cmd').click(), 1", { userGesture: true });
  await sleep(300);
  must((await s.evaluate("navigator.clipboard.readText()")) === "npx @gtmagentcy/aai yoursite.com", "the CLI command's Copy button puts it on the clipboard");
  must(remote.length === 0, `no network requests${remote.length ? ": " + remote.join(", ") : ""}`);
  must(JSON.parse(await s.evaluate("chrome.permissions.getAll().then((p) => JSON.stringify(p.origins))")).length === 0, "no site access granted or asked for");

  // The demo mid-step (default step 2: Chrome's prompt open and the cursor on Allow).
  await s.evaluate("window.scrollTo(0, 0), window.__demo.go(" + (STEP - 1) + "), 1");
  await sleep(Number(process.env.DEMO_WAIT || 2600));
  const r = JSON.parse(await s.evaluate("JSON.stringify(document.getElementById('demo').getBoundingClientRect())"));
  const mid = await s.send("Page.captureScreenshot", { format: "png", clip: { x: r.x, y: r.y + scrollY0(), width: r.width, height: r.height, scale: 2 }, captureBeyondViewport: true });
  await writeFile(outDemo, Buffer.from(mid.data, "base64"));
  console.log(`✓ demo mid-step ${STEP} → ${outDemo}`);

  // The whole page, with the demo at the end of step 3.
  await s.evaluate("window.__demo.go(5), 1");
  await sleep(3200);
  await s.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: info.height, deviceScaleFactor: 1, mobile: false });
  await s.evaluate("window.__demo.go(5), 1");
  await sleep(3200);
  const { data } = await s.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  await writeFile(out, Buffer.from(data, "base64"));
  console.log(`✓ screenshot 1280×${info.height} → ${out}`);

  // Reduced motion: static steps, no autoplay, the controls still work.
  await s.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await s.send("Page.reload");
  await sleep(500);
  await waitFor(s, "document.readyState === 'complete' && !!window.__demo", 15000);
  await sleep(1500);
  const rm = JSON.parse(await s.evaluate(`(async () => { const a = window.__demo.state(); const pinned0 = document.getElementById('stage').classList.contains('pinned'); window.__demo.go(7); await new Promise((r) => setTimeout(r, 100));
    return JSON.stringify({ a, pinned0, b: window.__demo.state(), stat: document.getElementById('stage').classList.contains('static'), frame: document.querySelector('#demo .frame.on')?.dataset.f }); })()`));
  must(rm.stat && !rm.a.playing && rm.a.i === 0 && rm.b.i === 7 && rm.frame === "p5-aai" && !rm.pinned0, `reduced motion: no autoplay, static steps, step 8 shows ${rm.frame}`);
  s.close();
  browser.close();
} catch (e) {
  failed = true;
  console.error("✗", e.message);
} finally {
  chrome.kill();
  await sleep(300);
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}
process.exit(failed ? 1 : 0);
