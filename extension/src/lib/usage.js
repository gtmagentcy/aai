/**
 * Anonymous usage counts: which features of AAI Lens are used, never which sites.
 *
 * On by default, off with one switch (the welcome page and the panel's settings),
 * disclosed in PRIVACY.md. What an event can carry is fixed by SCHEMA below: an
 * event name, the extension version, the day (no time), a random install id made
 * on this device, and a few enumerated values (a score band, a bucket, a tab
 * name). There is no free-text field, so a URL, a hostname, a page title or a
 * score for a named site has nowhere to go; `sanitize` also refuses anything that
 * looks like one, as a second lock.
 *
 * Events queue in chrome.storage.local and leave at most every 30 minutes, or
 * when the panel or the welcome page closes, as one POST to COLLECTOR. A failed
 * send keeps the queue (200 events at most, oldest dropped). Turning it off
 * empties the queue and forgets the install id; turning it back on makes a new one.
 *
 * Only a copy installed from the Chrome Web Store sends to COLLECTOR (Chrome adds
 * `update_url` to its manifest). An unpacked or test copy sends only to a local
 * test endpoint (127.0.0.1 or localhost) if one is set, otherwise nowhere.
 *
 * Measurement never blocks or breaks a scan: every call here is fire-and-forget
 * and swallows its own errors.
 */

export const COLLECTOR = "https://gtmagentcy.com/api/lens/e";
export const KEY = "usage";
export const TEST_ENDPOINT_KEY = "usage_test_endpoint";
export const FLUSH_EVERY_MS = 30 * 60 * 1000;
export const MAX_QUEUE = 200;
export const MAX_BATCH = 50;

/* ---------------------------------------------------------------- the schema */

const oneOf = (...values) => (v) => (values.includes(v) ? v : undefined);
const bool = (v) => (typeof v === "boolean" ? v : undefined);
const count = (max) => (v) => (Number.isInteger(v) && v >= 0 && v <= max ? v : undefined);
const version = (v) => (typeof v === "string" && /^\d{1,3}(\.\d{1,4}){1,3}$/.test(v) ? v : undefined);

export const DIMS = ["discover", "act", "value", "boundaries", "trust"];
const dims = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return undefined;
  const out = {};
  for (const d of DIMS) {
    const n = count(50)(v[d]);
    if (n !== undefined) out[d] = n;
  }
  return Object.keys(out).length ? out : undefined;
};

export const AAI_BUCKETS = ["0-24", "25-49", "50-64", "65-75"];
export const SEO_BUCKETS = ["0-49", "50-69", "70-89", "90-100"];
export const MS_BUCKETS = ["<2s", "2-5s", "5-10s", "10-20s", "20s+"];
export const FIX_BUCKETS = ["0", "1-3", "4-9", "10+"];
export const ERROR_KINDS = ["unsupported_page", "pdf", "web_store", "no_access", "read_failed", "no_tab", "timeout", "other"];

/** Every event and the only props it may carry. Anything else is dropped. */
export const SCHEMA = {
  install: {},
  update: { from: version },
  active: {},
  welcome_view: {},
  welcome_demo_play: {},
  welcome_demo_complete: {},
  welcome_cta: { which: oneOf("agency", "book", "github", "docs", "copy_cmd", "try_stripe") },
  // Chrome reports the toolbar icon and the keyboard shortcut as the same event, so they can't be told apart.
  panel_open: { via: oneOf("action") },
  access: { result: oneOf("granted", "declined", "page_only") },
  scan_done: {
    mode: oneOf("full", "page"),
    band: oneOf("Closed", "Readable", "Operable", "Designed", "none"),
    aai_bucket: oneOf(...AAI_BUCKETS, "none"),
    seo_bucket: oneOf(...SEO_BUCKETS),
    dims,
    value_signs: bool,
    ms_bucket: oneOf(...MS_BUCKETS),
    cached: bool,
  },
  scan_error: { kind: oneOf(...ERROR_KINDS) },
  tab_view: { tab: oneOf("overview", "seo", "aai", "run") },
  deep_dive: { dim: oneOf(...DIMS) },
  agent_run_play: {},
  agent_run_complete: {},
  copy_fix_list: { n_fixes_bucket: oneOf(...FIX_BUCKETS) },
  connect_open: {},
  connect_action: { which: oneOf("check", "send", "flow", "copy_mcp") },
  help_open: {},
  rescan: {},
  usage_settings_open: {},
};

/** Looks like a URL, an email or a hostname (example.com, www., //, @). */
export const URLISH = /(:\/\/|\/\/|www\.|@|[a-z0-9-]+\.[a-z]{2,})/i;

/**
 * One event, reduced to what SCHEMA allows, or null. Never throws.
 * The result has only: ev, v, ts (YYYY-MM-DD) and p (the allowed props).
 */
export function sanitize(ev, props, { v, day }) {
  const spec = typeof ev === "string" && Object.hasOwn(SCHEMA, ev) ? SCHEMA[ev] : null;
  if (!spec) return null;
  const p = {};
  for (const [k, check] of Object.entries(spec)) {
    const val = check(props?.[k]);
    if (val !== undefined) p[k] = val;
  }
  const out = { ev, v: version(v) || "0.0.0", ts: day };
  if (Object.keys(p).length) out.p = p;
  if (URLISH.test(JSON.stringify(out))) return null;
  return out;
}

/* ---------------------------------------------------------------- reducers (report -> enums) */

export const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

export function bucket(n, edges, labels) {
  for (let i = 0; i < edges.length; i++) if (n < edges[i]) return labels[i];
  return labels[labels.length - 1];
}
export const aaiBucket = (n) => (typeof n === "number" ? bucket(n, [25, 50, 65], AAI_BUCKETS) : "none");
export const seoBucket = (n) => bucket(Number(n) || 0, [50, 70, 90], SEO_BUCKETS);
export const msBucket = (ms) => bucket(ms, [2000, 5000, 10000, 20000], MS_BUCKETS);
export const fixBucket = (n) => (n <= 0 ? "0" : bucket(n, [4, 10], ["1-3", "4-9", "10+"]));

/** "Value before the gate" -> "value", "Discover" -> "discover". */
export const dimKey = (id) => {
  const k = String(id || "").toLowerCase().split(/\s+/)[0];
  return DIMS.includes(k) ? k : null;
};

/** The scan_done props for a report: counts and bands only. */
export function scanSummary(report, { mode = "full", ms = 0, cached = false } = {}) {
  const a = report?.aai;
  const dimsOut = {};
  let signs = false;
  for (const d of a?.dims || []) {
    const k = dimKey(d.id);
    if (!k) continue;
    dimsOut[k] = (d.checks || []).filter((c) => c.pass).length;
    if (d.signs) signs = true;
  }
  return {
    mode: mode === "page" ? "page" : "full",
    band: a?.band || "none",
    aai_bucket: aaiBucket(a ? a.total : null),
    seo_bucket: seoBucket(report?.seo?.score),
    dims: Object.keys(dimsOut).length ? dimsOut : undefined,
    value_signs: signs,
    ms_bucket: msBucket(ms),
    cached: !!cached,
  };
}

/** Open fixes in a report, the same ones "Copy fix list" writes out. */
export function fixCount(report) {
  if (!report) return 0;
  const aai = (report.aai?.dims || []).flatMap((d) => (d.checks || []).filter((c) => !c.pass && c.points > 0)).length;
  const seo = (report.seo?.checks || []).filter((c) => c.pointsAtStake > 0).length;
  return aai + seo;
}

/** A scan error's class, from its message. The message itself is never sent. */
export function errorKind(message) {
  const m = String(message || "");
  if (/\bPDF\b/.test(m)) return "pdf";
  if (/Web Store/i.test(m)) return "web_store";
  if (/needs your OK|hasn't given|host permission|cannot access|not allowed/i.test(m)) return "no_access";
  if (/browser page|local file|isn't a web page|Open a website|served over http/i.test(m)) return "unsupported_page";
  if (/No active tab/i.test(m)) return "no_tab";
  if (/timed? ?out|timeout/i.test(m)) return "timeout";
  if (/Couldn't read/i.test(m)) return "read_failed";
  return "other";
}

/* ---------------------------------------------------------------- the queue */

const randomId = () =>
  globalThis.crypto?.randomUUID?.() ||
  Array.from(globalThis.crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

const isLocal = (u) => {
  try { const x = new URL(u); return x.protocol === "http:" && ["127.0.0.1", "localhost"].includes(x.hostname); } catch { return false; }
};

/**
 * The measurement store. `storage` is chrome.storage.local (or a stand-in with
 * get/set), `fetch` the global fetch, `store` true for a Web Store install.
 */
export function createUsage({ storage, fetch: doFetch, version: v, store = false, now = () => Date.now() }) {
  let chain = Promise.resolve();
  const locked = (fn) => (chain = chain.then(fn, fn).catch(() => undefined));

  async function load() {
    const got = await storage.get([KEY, TEST_ENDPOINT_KEY]);
    const s = got?.[KEY] || {};
    return {
      state: { on: s.on !== false, iid: s.iid || null, queue: Array.isArray(s.queue) ? s.queue : [], lastSent: s.lastSent || 0, activeDay: s.activeDay || null, since: s.since || 0 },
      test: got?.[TEST_ENDPOINT_KEY],
    };
  }
  const save = (state) => storage.set({ [KEY]: state });

  function endpoint(test) {
    if (typeof test === "string" && isLocal(test)) return test;
    return store ? COLLECTOR : null;
  }

  /** Queue one event (and the day's `active`, first time today). Sends if 30 minutes have passed. */
  function track(ev, props) {
    return locked(async () => {
      const { state, test } = await load();
      if (!state.on) return false;
      const day = dayOf(now());
      const e = sanitize(ev, props, { v, day });
      if (!e) return false;
      if (!state.iid) state.iid = randomId();
      if (!state.since) state.since = now();
      // Active = used the panel today; installs, updates and the welcome page don't count.
      if (!/^(install|update|welcome_)/.test(ev) && state.activeDay !== day) {
        state.activeDay = day;
        state.queue.push(sanitize("active", {}, { v, day }));
      }
      state.queue.push(e);
      if (state.queue.length > MAX_QUEUE) state.queue = state.queue.slice(-MAX_QUEUE);
      await save(state);
      // The first send waits 30 minutes from the first event, so a test run that sets
      // its endpoint right after install is never sent to the real collector.
      if (now() - (state.lastSent || state.since) >= FLUSH_EVERY_MS) await send(state, test);
      return true;
    });
  }

  /** Send what is queued now (the panel or welcome page closed). */
  function flush() {
    return locked(async () => {
      const { state, test } = await load();
      if (!state.on || !state.queue.length) return false;
      return send(state, test);
    });
  }

  /** Send in batches of 50. Sent or refused as malformed: off the queue. Network error or 429/5xx: kept. */
  async function send(state, test) {
    const url = endpoint(test);
    if (!url || !state.iid) return false;
    state.lastSent = now();
    let sentAll = true;
    while (state.queue.length) {
      const batch = state.queue.slice(0, MAX_BATCH);
      let res = null;
      try {
        res = await doFetch(url, {
          method: "POST",
          // text/plain keeps it a simple CORS request: no preflight, which keepalive can't always do.
          headers: { "content-type": "text/plain;charset=UTF-8" },
          body: JSON.stringify({ iid: state.iid, events: batch }),
          keepalive: true,
          credentials: "omit",
          referrerPolicy: "no-referrer",
          cache: "no-store",
        });
      } catch { res = null; }
      if (res && (res.ok || res.status === 400 || res.status === 413)) {
        state.queue = state.queue.slice(batch.length);
      } else {
        sentAll = false;
        break;
      }
    }
    await save(state);
    return sentAll;
  }

  /** The off switch. Off: nothing is sent, the queue and the install id are cleared. On: a new install id. */
  function setEnabled(on) {
    return locked(async () => {
      const { state } = await load();
      const next = on
        ? { on: true, iid: state.on && state.iid ? state.iid : randomId(), queue: state.on ? state.queue : [], lastSent: state.lastSent || 0, activeDay: state.on ? state.activeDay : null, since: state.since || now() }
        : { on: false, iid: null, queue: [], lastSent: 0, activeDay: null, since: 0 };
      await save(next);
      return next.on;
    });
  }

  async function isEnabled() {
    const { state } = await load();
    return state.on;
  }

  return { track, flush, setEnabled, isEnabled, _load: load };
}

/* ---------------------------------------------------------------- from a page (panel, welcome) */

/** Report an event from an extension page; the service worker keeps the queue. */
export function track(ev, props) {
  try { chrome.runtime.sendMessage({ type: "usage", ev, props }).catch(() => {}); } catch { /* no runtime */ }
}

/** Whether measurement is on (default true). */
export async function usageOn() {
  try { const got = await chrome.storage.local.get(KEY); return got?.[KEY]?.on !== false; } catch { return true; }
}

/** Turn measurement on or off. */
export function setUsage(on) {
  return chrome.runtime.sendMessage({ type: "usage-set", on: !!on }).catch(() => {});
}

/**
 * Keep a port open to the service worker while this page is open; its closing
 * is the "panel closed" moment that sends the queue.
 */
export function holdOpen(name) {
  try { chrome.runtime.connect({ name: `aai-lens-usage:${name}` }); } catch { /* no runtime */ }
}

/** Wire a checkbox to the switch, and keep it in step if it changes elsewhere. */
export async function bindToggle(input) {
  if (!input) return;
  input.checked = await usageOn();
  input.addEventListener("change", () => setUsage(input.checked));
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[KEY]) input.checked = changes[KEY].newValue?.on !== false;
    });
  } catch { /* no storage events */ }
}
