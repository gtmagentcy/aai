/**
 * Open a visible Chrome with AAI Lens loaded, on a page, with the side panel open.
 *
 *   node scripts/open.mjs                         https://gtmagentcy.com/aai/
 *   node scripts/open.mjs https://stripe.com/     any page
 *
 * Uses a dedicated profile (.chrome-profile/, gitignored) and leaves Chrome
 * running after this script exits. If that Chrome is already open it is reused.
 * Chrome 137+ ignores --load-extension, so the extension goes in over CDP
 * (Extensions.loadUnpacked), which needs --enable-unsafe-extension-debugging.
 */
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { waitForCdp, targets, session, waitFor, sleep, newTab } from "./cdp.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const profile = join(root, ".chrome-profile");
const PORT = Number(process.env.AAI_LENS_PORT || 9444);
const url = process.argv[2] || "https://gtmagentcy.com/aai/";

let version;
try {
  version = await waitForCdp(PORT, 2);
  console.log("Reusing the AAI Lens Chrome already running on port", PORT);
} catch {
  await mkdir(profile, { recursive: true });
  // `open -na` hands Chrome to launchd, so it outlives this script and the terminal.
  spawn("open", ["-na", "Google Chrome", "--args",
    `--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, "--remote-allow-origins=*",
    "--enable-unsafe-extension-debugging", "--no-first-run", "--no-default-browser-check",
    "--window-size=1500,950", "about:blank"], { stdio: "ignore", detached: true }).unref();
  version = await waitForCdp(PORT, 150);
  console.log("Started", version.Browser, "with profile", profile);
}

const browser = await session(version.webSocketDebuggerUrl);
const { id } = await browser.send("Extensions.loadUnpacked", { path: root });
console.log("AAI Lens loaded:", id);

let worker;
for (let i = 0; i < 40 && !worker; i++) {
  worker = (await targets(PORT)).find((t) => t.type === "service_worker" && t.url.startsWith(`chrome-extension://${id}/`));
  if (!worker) await sleep(250);
}
if (!worker) throw new Error("the extension's service worker did not start");

// The page, in the existing tab if there is one.
let page = (await targets(PORT)).find((t) => t.type === "page" && t.url.startsWith(url));
if (!page) {
  const blank = (await targets(PORT)).find((t) => t.type === "page" && /^(about:blank|chrome:\/\/newtab)/.test(t.url));
  if (blank) {
    const s = await session(blank.webSocketDebuggerUrl);
    await s.send("Page.navigate", { url });
    s.close();
    page = blank;
  } else page = await newTab(PORT, url);
}
const ps = await session(page.webSocketDebuggerUrl);
await waitFor(ps, "document.readyState === 'complete'", 30000).catch(() => {});
await ps.send("Page.bringToFront");
ps.close();

// Open the side panel. sidePanel.open() needs a user gesture; an extension page
// evaluated with userGesture: true provides one. The helper page is closed after.
const helper = await newTab(PORT, `chrome-extension://${id}/src/panel/blank.html`);
const hs = await session(helper.webSocketDebuggerUrl);
await waitFor(hs, "!!(window.chrome && chrome.tabs)", 10000);
const result = await hs.evaluate(`(async () => {
  const tabs = await chrome.tabs.query({});
  const t = tabs.find((x) => x.url && x.url.startsWith(${JSON.stringify(url)}));
  if (!t) return "no tab";
  await chrome.tabs.update(t.id, { active: true });
  try { await chrome.sidePanel.open({ windowId: t.windowId }); return "open"; } catch (e) { return "error: " + e.message; }
})()`, { userGesture: true });
hs.close();
await fetch(`http://127.0.0.1:${PORT}/json/close/${helper.id}`).catch(() => {});
const front = (await targets(PORT)).find((t) => t.type === "page" && t.url.startsWith(url));
if (front) { const s = await session(front.webSocketDebuggerUrl); await s.send("Page.bringToFront"); s.close(); }

console.log(result === "open" ? `Side panel open on ${url}` : `Opened ${url}; click the AAI Lens icon (or ⌥⇧L) to open the panel (${result})`);
browser.close();
process.exit(0);
