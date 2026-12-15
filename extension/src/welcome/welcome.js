/**
 * The welcome page: opened once, on install (src/sw.js), and from the panel's
 * "How to use" button. Static apart from the shortcut label and the version.
 * It requests no permission: "Open stripe.com" is a plain link, and the panel
 * asks for site access only when the person clicks the toolbar icon there.
 * It holds the anonymous usage-counts switch (default on).
 */
import { BRAND } from "../brand.js";
import { track, holdOpen, bindToggle } from "../lib/usage.js";

// Anonymous usage counts (src/lib/usage.js): the page was seen, which buttons were used. No sites.
holdOpen("welcome");
track("welcome_view");
bindToggle(document.getElementById("usage-on"));
document.addEventListener("click", (e) => {
  const cta = e.target instanceof Element && e.target.closest("[data-cta]");
  if (cta) track("welcome_cta", { which: cta.dataset.cta });
}, true);

/** The shortcut as this OS shows it: ⌥⇧L on a Mac, Alt+Shift+L elsewhere. */
function isMac() {
  const p = navigator.userAgentData?.platform || navigator.platform || "";
  return /mac/i.test(p);
}

const shortcut = document.getElementById("shortcut");
if (isMac()) {
  shortcut.textContent = "⌥⇧L";
  shortcut.title = "Option+Shift+L";
} else {
  shortcut.textContent = "Alt+Shift+L";
}

// The shortcut actually bound, if Chrome gave it a different one (or none).
chrome.commands?.getAll?.().then((cmds) => {
  const c = cmds.find((x) => x.name === "_execute_action");
  if (c && c.shortcut && c.shortcut.replace(/\s/g, "") !== shortcut.textContent.replace(/\s/g, "")) {
    shortcut.textContent = c.shortcut;
  }
}).catch(() => {});

for (const id of ["ver", "foot-ver"]) {
  const el = document.getElementById(id);
  if (el) el.textContent = ` ${BRAND.version}`;
}

// chrome:// pages can't be linked from a page; an extension may open them as a tab.
document.getElementById("open-shortcuts").addEventListener("click", () => {
  chrome.tabs.create({ url: "chrome://extensions/shortcuts" }).catch(() => {});
});

// Copy the CLI command (the click is the user gesture the clipboard API needs).
const copyCmd = document.getElementById("copy-cmd");
copyCmd?.addEventListener("click", async () => {
  const text = document.getElementById("cmd").textContent.trim();
  let ok = false;
  try { await navigator.clipboard.writeText(text); ok = true; } catch { /* not allowed */ }
  copyCmd.textContent = ok ? "Copied" : "Copy failed";
  clearTimeout(copyCmd.timer);
  copyCmd.timer = setTimeout(() => (copyCmd.textContent = "Copy"), 1800);
});
