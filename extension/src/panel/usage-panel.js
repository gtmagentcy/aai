/**
 * The panel's anonymous usage counts (src/lib/usage.js) and its settings switch.
 *
 * Kept apart from panel.js: it only listens (clicks, the views and rows that
 * open, the agent run's log) and never changes what the panel does. Every event
 * is a name and an enumerated value; nothing here reads a URL, a host or a title.
 * The scan's own events (scan_done, scan_error) are counted by the service worker.
 */
import { track, holdOpen, bindToggle, fixCount, fixBucket, dimKey } from "../lib/usage.js";

const $ = (id) => document.getElementById(id);

// The service worker sends the queue when this port closes, i.e. when the panel closes.
holdOpen("panel");
bindToggle($("usage-on"));
$("settings-pop")?.addEventListener("toggle", (e) => { if (e.newState === "open") track("usage_settings_open"); });

/* ---------------------------------------------------------------- clicks */
document.addEventListener("click", (e) => {
  const t = e.target instanceof Element ? e.target : null;
  if (!t) return;
  if (t.closest("#copy-fixes")) return track("copy_fix_list", { n_fixes_bucket: fixBucket(fixCount(window.__report)) });
  if (t.closest("#open-connect")) return track("connect_open");
  if (t.closest("#welcome")) return track("help_open");
  if (t.closest("#rescan")) return track("rescan");
  if (t.closest("#access-page")) return track("access", { result: "page_only" });
  const cx = t.closest("#connect button");
  if (cx && !cx.classList.contains("close")) {
    const which = cx.closest(".copyline") ? "copy_mcp" : cx.closest(".actions") ? (cx.classList.contains("accent") ? "send" : "flow") : "check";
    return track("connect_action", { which });
  }
}, true);

/* ---------------------------------------------------------------- views, deep dives, declines */
const observe = (el, fn, opts) => el && new MutationObserver(fn).observe(el, opts);

// A view chosen (tab, a score ring, "Fix first"): the tab button turns selected.
observe($("tabs"), (records) => {
  for (const r of records) {
    const b = r.target;
    if (r.oldValue !== "true" && b.getAttribute("aria-selected") === "true" && b.dataset.tab) track("tab_view", { tab: b.dataset.tab });
  }
}, { subtree: true, attributes: true, attributeFilter: ["aria-selected"], attributeOldValue: true });

// A dimension opened in the AAI view (directly, or from its tile on the Overview).
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (!(d instanceof HTMLDetailsElement) || !d.open || !/^dim-/.test(d.id)) return;
  const dim = dimKey(d.id.slice(4).replace(/-/g, " "));
  if (dim) track("deep_dive", { dim });
}, true);

// Access declined: the panel shows its "can't read" screen (from the icon's prompt or its own Allow button).
observe(document.body, (records) => {
  for (const r of records) if (r.oldValue !== "declined" && document.body.dataset.access === "declined") track("access", { result: "declined" });
}, { attributes: true, attributeFilter: ["data-access"], attributeOldValue: true });

// The agent run: it plays when its log turns busy, and completes when the last message shows.
let runLog = null, completed = false;
observe($("panes"), () => {
  const log = $("panes").querySelector(".run-log");
  if (!log || log === runLog) return;
  runLog = log;
  observe(log, (records) => {
    for (const r of records) {
      if (r.attributeName === "aria-busy" && log.getAttribute("aria-busy") === "true" && r.oldValue !== "true") {
        completed = false;
        track("agent_run_play");
      }
      if (r.attributeName === "class" && !completed && r.target === log.lastElementChild && r.target.classList.contains("is-show")) {
        completed = true;
        track("agent_run_complete");
      }
    }
  }, { attributes: true, subtree: true, attributeFilter: ["aria-busy", "class"], attributeOldValue: true });
}, { childList: true });
