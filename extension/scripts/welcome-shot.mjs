/**
 * The welcome page in a real Chrome: installs the extension over CDP, checks that
 * the install opens src/welcome/welcome.html in a tab, that the page loads nothing
 * from the network and asks for no permission, and screenshots it at 1280 wide.
 *
 *   node scripts/welcome-shot.mjs          writes docs/welcome-1280.png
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
    overflow: document.documentElement.scrollWidth > innerWidth,
    height: document.documentElement.scrollHeight,
    try: document.getElementById('try').href,
  })`));
  must(info.version === (await s.evaluate("chrome.runtime.getManifest().version")), `version shown: ${info.version}`);
  must(/⌥⇧L|Alt\+Shift\+L/.test(info.shortcut), `shortcut label for this OS: ${info.shortcut}`);
  must(info.images.length === 0, `every image loads${info.images.length ? ": " + info.images.join(", ") : ""}`);
  must(!info.overflow, "no horizontal scroll at 1280");
  must(info.try === "https://stripe.com/", "Try it now links to stripe.com");
  must(remote.length === 0, `no network requests${remote.length ? ": " + remote.join(", ") : ""}`);
  must(JSON.parse(await s.evaluate("chrome.permissions.getAll().then((p) => JSON.stringify(p.origins))")).length === 0, "no site access granted or asked for");

  await s.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: info.height, deviceScaleFactor: 1, mobile: false });
  await sleep(300);
  const { data } = await s.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  await writeFile(out, Buffer.from(data, "base64"));
  console.log(`✓ screenshot 1280×${info.height} → ${out}`);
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
