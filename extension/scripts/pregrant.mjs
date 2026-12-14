/**
 * The test flag for host access. Chrome's permission prompt is browser UI that
 * CDP can't click, so the scripts that need real scans load a copy of the
 * extension whose manifest also lists the host permissions (pre-granted), and
 * drive the panel's ask / Allow / decline path with a shim on chrome.permissions.
 * The shipped package is never changed: the copy lives in a temp folder.
 */
import { mkdtemp, cp, readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function pregrantedCopy(root) {
  const dir = await mkdtemp(join(tmpdir(), "aai-lens-pregranted-"));
  const m = JSON.parse(await readFile(join(root, "manifest.json"), "utf8"));
  m.host_permissions = [...(m.optional_host_permissions || ["https://*/*", "http://*/*"])];
  m.name = m.name + " (test: pre-granted)";
  await writeFile(join(dir, "manifest.json"), JSON.stringify(m, null, 2));
  await mkdir(join(dir, "icons"));
  for (const s of [16, 32, 48, 128]) await cp(join(root, `icons/icon${s}.png`), join(dir, `icons/icon${s}.png`));
  await cp(join(root, "src"), join(dir, "src"), { recursive: true });
  return dir;
}

/**
 * A script for Page.addScriptToEvaluateOnNewDocument on the panel page: the site
 * reads as not allowed until the panel asks, and the ask answers `answer`
 * ("grant" or "decline"). Every request is logged on window.__permRequests.
 */
export const permissionShim = (answer) => `(() => {
  if (!location.pathname.endsWith("/panel.html")) return;
  const real = chrome.permissions.contains.bind(chrome.permissions);
  let allowed = false;
  window.__permRequests = [];
  chrome.permissions.contains = (p) => (allowed ? real(p) : Promise.resolve(false));
  chrome.permissions.request = (p) => {
    window.__permRequests.push(p);
    if (${JSON.stringify(answer)} === "grant") allowed = true;
    return Promise.resolve(${JSON.stringify(answer)} === "grant");
  };
})();`;
