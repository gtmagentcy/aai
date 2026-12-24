/**
 * Unit tests for the anonymous usage counts (src/lib/usage.js). No network, no Chrome:
 * a stand-in for chrome.storage.local and a recording fetch.
 *
 *   node scripts/usage.test.mjs
 */
import { readFile } from "node:fs/promises";
import {
  SCHEMA, sanitize, createUsage, scanSummary, errorKind, fixCount, fixBucket, aaiBucket, seoBucket, msBucket, dimKey,
  COLLECTOR, KEY, TEST_ENDPOINT_KEY, FLUSH_EVERY_MS, MAX_QUEUE, MAX_BATCH, URLISH,
} from "../src/lib/usage.js";

let failures = 0;
const ok = (cond, label) => {
  console.log(`  ${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failures++;
};

function memStorage(init = {}) {
  const data = structuredClone(init);
  return {
    data,
    async get(keys) { const out = {}; for (const k of [].concat(keys)) if (k in data) out[k] = structuredClone(data[k]); return out; },
    async set(obj) { Object.assign(data, structuredClone(obj)); },
  };
}
function recorder(status = 200) {
  const calls = [];
  const fn = async (url, init) => { calls.push({ url, init, body: JSON.parse(init.body) }); if (fn.fail) throw new Error("offline"); return { ok: fn.status < 300, status: fn.status }; };
  fn.calls = calls;
  fn.status = status;
  return fn;
}
const clock = (t = Date.UTC(2026, 11, 15, 10)) => { const c = () => c.t; c.t = t; return c; };

/* ---------------------------------------------------------------- schema */
console.log("Schema");
const day = "2026-12-15";
ok(sanitize("nope", {}, { v: "0.4.3", day }) === null, "an unknown event is dropped");
ok(JSON.stringify(sanitize("install", { url: "https://stripe.com/" }, { v: "0.4.3", day })) === JSON.stringify({ ev: "install", v: "0.4.3", ts: day }), "an unknown prop (url) is dropped, not sent");
ok(sanitize("tab_view", { tab: "stripe.com" }, { v: "0.4.3", day }).p === undefined, "a prop outside its enum is dropped");
ok(sanitize("welcome_cta", { which: "book" }, { v: "0.4.3", day }).p.which === "book", "an enum value is kept");
const sd = sanitize("scan_done", { mode: "full", band: "Readable", aai_bucket: "25-49", seo_bucket: "70-89", dims: { discover: 4, act: 2, trust: 99, host: 1 }, value_signs: true, ms_bucket: "2-5s", cached: false, host: "stripe.com", title: "Stripe" }, { v: "0.4.3", day });
ok(sd && sd.p.band === "Readable" && sd.p.dims.discover === 4 && sd.p.dims.trust === undefined && sd.p.dims.host === undefined && !("host" in sd.p) && !("title" in sd.p), "scan_done keeps its enums and counts, drops host, title and out-of-range counts");
ok(Object.keys(sd).sort().join() === "ev,p,ts,v", "an event carries only ev, v, ts and p");
ok(/^\d{4}-\d{2}-\d{2}$/.test(sd.ts), "ts is a day, not a time");
ok(sanitize("update", { from: "stripe.com" }, { v: "0.4.3", day }).p === undefined && sanitize("update", { from: "0.4.2" }, { v: "0.4.3", day }).p.from === "0.4.2", "update.from must be a version number");
ok(sanitize("install", {}, { v: "https://evil.example/", day }).v === "0.0.0", "a version that isn't one is replaced");
for (const s of ["https://stripe.com", "stripe.com", "www.x", "a@b.co", "//cdn"]) ok(URLISH.test(s), `URL-looking: ${s}`);
for (const s of ["0.4.2", "2026-12-15", "65-75", "<2s", "Closed", "value_signs"]) ok(!URLISH.test(s), `not URL-looking: ${s}`);
// No prop in the schema can hold free text.
let freeText = 0;
for (const [ev, spec] of Object.entries(SCHEMA)) for (const [k, check] of Object.entries(spec)) if (check("anything at all") !== undefined || check("https://stripe.com/") !== undefined) { freeText++; console.log(`    free text accepted: ${ev}.${k}`); }
ok(freeText === 0, "no event prop accepts free text or a URL");

/* ---------------------------------------------------------------- reducers */
console.log("From a report to counts");
const report = {
  url: "https://stripe.com/pricing", host: "stripe.com", page: { title: "Stripe | Pricing" },
  seo: { score: 82, checks: [{ pointsAtStake: 3 }, { pointsAtStake: 0 }, { pointsAtStake: 1 }] },
  aai: { total: 51, band: "Readable", dims: [
    { id: "Discover", checks: [{ pass: true }, { pass: true }, { pass: false, points: 2 }] },
    { id: "Act", checks: [{ pass: false, points: 5 }] },
    { id: "Value before the gate", untested: true, signs: true, checks: [] },
    { id: "Boundaries", checks: [{ pass: true }] },
    { id: "Trust", checks: [{ pass: true }, { pass: false, points: 0 }] },
  ] },
};
const sum = scanSummary(report, { mode: "full", ms: 3200, cached: false });
ok(sum.band === "Readable" && sum.aai_bucket === "50-64" && sum.seo_bucket === "70-89" && sum.ms_bucket === "2-5s" && sum.value_signs === true, `summary: ${sum.band}, ${sum.aai_bucket}, ${sum.seo_bucket}, ${sum.ms_bucket}, value signs`);
ok(sum.dims.discover === 2 && sum.dims.act === 0 && sum.dims.value === 0 && sum.dims.boundaries === 1 && sum.dims.trust === 1, "dims: pass counts per dimension");
const sent = JSON.stringify(sanitize("scan_done", sum, { v: "0.4.3", day }));
ok(!sent.includes("stripe") && !sent.includes("Pricing") && !sent.includes("51"), `the scan_done event has no host, title or exact score: ${sent}`);
ok(scanSummary({ seo: { score: 40 } }, { mode: "page", ms: 900 }).band === "none" && scanSummary({ seo: { score: 40 } }, { mode: "page" }).aai_bucket === "none", "a page-only scan: no band, no AAI bucket");
ok(fixCount(report) === 4 && fixBucket(4) === "4-9" && fixBucket(0) === "0" && fixBucket(2) === "1-3" && fixBucket(12) === "10+", "fix count and bucket");
ok(aaiBucket(0) === "0-24" && aaiBucket(25) === "25-49" && aaiBucket(65) === "65-75" && aaiBucket(75) === "65-75", "AAI buckets");
ok(seoBucket(100) === "90-100" && seoBucket(49) === "0-49" && msBucket(25000) === "20s+" && msBucket(10) === "<2s", "SEO and time buckets");
ok(dimKey("Value before the gate") === "value" && dimKey("stripe.com") === null, "dimension keys");
const kinds = {
  "This is a PDF. AAI Lens reads web pages; open the page that links to it and scan that.": "pdf",
  "Chrome doesn't let extensions read the Web Store. Try any other site.": "web_store",
  "AAI Lens needs your OK to read stripe.com. Click the AAI Lens icon in the toolbar on this page and choose Allow.": "no_access",
  "This is a browser page, which Chrome keeps closed to extensions. Open a website and AAI Lens will scan it.": "unsupported_page",
  "Couldn't read the page: frame was removed": "read_failed",
  "No active tab.": "no_tab",
  "Something else at https://stripe.com/": "other",
};
for (const [m, k] of Object.entries(kinds)) ok(errorKind(m) === k, `error kind ${k}`);

/* ---------------------------------------------------------------- the queue */
console.log("Queue, batching, sending");
{
  const storage = memStorage(), f = recorder(), now = clock();
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: true, now });
  await u.track("install");
  await u.track("panel_open", { via: "action" });
  await u.track("tab_view", { tab: "aai" });
  ok(f.calls.length === 0, "nothing is sent before 30 minutes have passed");
  const st = storage.data[KEY];
  ok(st.queue.map((e) => e.ev).join() === "install,active,panel_open,tab_view", "queued in order, with one active ping for the day");
  ok(/^[0-9a-f-]{32,36}$/.test(st.iid), "a random install id is made locally");
  await u.track("tab_view", { tab: "seo" });
  ok(storage.data[KEY].queue.filter((e) => e.ev === "active").length === 1, "at most one active ping a day");
  now.t += FLUSH_EVERY_MS;
  await u.track("rescan");
  ok(f.calls.length === 1 && f.calls[0].url === COLLECTOR, "after 30 minutes the next event sends the queue to the collector");
  const c = f.calls[0];
  ok(c.init.keepalive === true && c.init.credentials === "omit" && c.init.referrerPolicy === "no-referrer" && c.init.method === "POST", "POST, keepalive, no cookies, no referrer");
  ok(/^text\/plain/.test(c.init.headers["content-type"]), "a simple CORS request (text/plain): no preflight");
  ok(Object.keys(c.body).sort().join() === "events,iid" && c.body.events.length === 6, "the body is { iid, events }");
  ok(storage.data[KEY].queue.length === 0, "a sent queue is emptied");
  await u.track("tab_view", { tab: "run" });
  ok(f.calls.length === 1, "and the next send waits another 30 minutes");
  await u.flush();
  ok(f.calls.length === 2, "flush (panel closed) sends at once");
}
{
  const storage = memStorage(), f = recorder(), now = clock();
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: true, now });
  for (let i = 0; i < 120; i++) await u.track("rescan");
  await u.flush();
  ok(f.calls.length === 3 && f.calls.every((c) => c.body.events.length <= MAX_BATCH) && f.calls.reduce((n, c) => n + c.body.events.length, 0) === 121, `batches of at most ${MAX_BATCH} (${f.calls.map((c) => c.body.events.length).join(" + ")})`);
}
{
  const storage = memStorage(), f = recorder(), now = clock();
  f.fail = true;
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: true, now });
  for (let i = 0; i < 260; i++) await u.track("tab_view", { tab: i % 2 ? "seo" : "aai" });
  await u.flush();
  const q = storage.data[KEY].queue;
  ok(q.length === MAX_QUEUE, `a failed send keeps the queue, capped at ${MAX_QUEUE}`);
  ok(q[0].ev === "tab_view" && !q.some((e) => e.ev === "active"), "the oldest events are the ones dropped");
  f.fail = false; f.status = 503;
  await u.flush();
  ok(storage.data[KEY].queue.length === MAX_QUEUE, "a 5xx keeps the queue too");
  f.status = 200;
  await u.flush();
  ok(storage.data[KEY].queue.length === 0, "and it goes once the collector answers");
}
{
  const storage = memStorage(), f = recorder(400), now = clock();
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: true, now });
  await u.track("rescan");
  await u.flush();
  ok(storage.data[KEY].queue.length === 0, "a batch the collector refuses as malformed (400) is dropped, not retried forever");
}

console.log("The off switch");
{
  const storage = memStorage(), f = recorder(), now = clock();
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: true, now });
  await u.track("install");
  await u.track("rescan");
  const iid1 = storage.data[KEY].iid;
  await u.setEnabled(false);
  ok(storage.data[KEY].on === false && storage.data[KEY].queue.length === 0 && !storage.data[KEY].iid, "off: the queue and the install id are cleared");
  ok(!(await u.isEnabled()), "off reads as off");
  now.t += FLUSH_EVERY_MS * 3;
  await u.track("rescan");
  await u.flush();
  ok(f.calls.length === 0 && storage.data[KEY].queue.length === 0, "off: nothing is queued or sent");
  await u.setEnabled(true);
  const iid2 = storage.data[KEY].iid;
  ok(iid2 && iid2 !== iid1, "on again: a new install id");
  await u.track("rescan");
  await u.flush();
  ok(f.calls.length === 1 && f.calls[0].body.iid === iid2 && f.calls[0].body.events.every((e) => e.ev !== "install"), "on again: only new events, under the new id");
}
{
  const u = createUsage({ storage: memStorage(), fetch: recorder(), version: "0.4.3", store: true });
  ok(await u.isEnabled(), "on by default");
}

console.log("Where it sends");
{
  const f = recorder(), storage = memStorage();
  const u = createUsage({ storage, fetch: f, version: "0.4.3", store: false });
  await u.track("rescan");
  await u.flush();
  ok(f.calls.length === 0 && storage.data[KEY].queue.length === 2, "an unpacked or test copy never sends to the collector");
  storage.data[TEST_ENDPOINT_KEY] = "https://evil.example/e";
  await u.flush();
  ok(f.calls.length === 0, "a test endpoint that isn't local is ignored");
  storage.data[TEST_ENDPOINT_KEY] = "http://127.0.0.1:5555/e";
  await u.flush();
  ok(f.calls.length === 1 && f.calls[0].url === "http://127.0.0.1:5555/e", "a local test endpoint is used");
}

console.log("Never a URL or a host");
{
  const f = recorder(), now = clock();
  const u = createUsage({ storage: memStorage(), fetch: f, version: "0.4.3", store: true, now });
  const hostile = { url: "https://stripe.com/pricing", host: "stripe.com", title: "Stripe", tab: "https://stripe.com", which: "stripe.com", dim: "stripe.com", kind: "https://stripe.com/x", result: "stripe.com", via: "stripe.com", from: "stripe.com" };
  for (const ev of Object.keys(SCHEMA)) await u.track(ev, hostile);
  await u.track("scan_done", scanSummary(report, { ms: 1000 }));
  await u.track("copy_fix_list", { n_fixes_bucket: fixBucket(fixCount(report)) });
  await u.flush();
  const all = f.calls.map((c) => c.init.body).join("\n");
  ok(f.calls.length > 0 && !/stripe|Pricing|https?:/i.test(all), `every event of the schema with hostile props: no URL, host or title in ${f.calls.length} request(s), ${all.length} bytes`);
}

console.log("Wiring");
{
  const sw = await readFile(new URL("../src/sw.js", import.meta.url), "utf8");
  ok(/setUninstallURL\?\.\(`https:\/\/gtmagentcy\.com\/aai-lens\/uninstalled\/\?v=\$\{chrome\.runtime\.getManifest\(\)\.version\}`\)/.test(sw), "the uninstall page carries the version only");
  const m = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
  ok(!(m.host_permissions || []).length && !m.permissions.includes("alarms"), "no new permission: no host permission, no alarms");
}

console.log(failures ? `\n${failures} failure(s)` : "\nAll usage tests pass.");
process.exit(failures ? 1 : 0);
