/**
 * Unit tests for the per-site access (src/lib/site-access.js). No network, no Chrome.
 * The page-only report is tested on a real DOM in scripts/test.mjs.
 *
 *   node scripts/site-access.test.mjs
 */
import { readFile } from "node:fs/promises";
import { siteOf, siteAccess } from "../src/lib/site-access.js";

let failures = 0;
const ok = (cond, label) => {
  console.log(`  ${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failures++;
};

console.log("Site access");
ok(siteOf("www.stripe.com") === "stripe.com", "www.stripe.com -> stripe.com");
ok(siteOf("docs.stripe.com") === "stripe.com", "docs.stripe.com -> stripe.com");
ok(siteOf("www.ynet.co.il") === "ynet.co.il", "www.ynet.co.il -> ynet.co.il (two-label suffix)");
ok(siteOf("a.b.example.co.uk") === "example.co.uk", "a.b.example.co.uk -> example.co.uk");
ok(siteOf("acme.github.io") === "acme.github.io", "acme.github.io stays its own site (hosting suffix)");
ok(siteOf("127.0.0.1") === "127.0.0.1" && siteOf("localhost") === "localhost", "IP and localhost stay as they are");
const s = siteAccess("https://www.stripe.com/pricing");
ok(JSON.stringify(s.origins) === JSON.stringify(["https://www.stripe.com/*", "http://www.stripe.com/*", "https://*.stripe.com/*", "http://*.stripe.com/*"]),
  "stripe: the host and *.stripe.com, http and https");
ok(s.origins.every((o) => /^https?:\/\//.test(o)), "every origin has an explicit scheme (contained in optional_host_permissions)");
const local = siteAccess("http://127.0.0.1:4100/x");
ok(JSON.stringify(local.origins) === JSON.stringify(["https://127.0.0.1/*", "http://127.0.0.1/*"]), "an IP gets no wildcard");
ok(siteAccess("chrome://newtab/") === null && siteAccess("file:///tmp/x.html") === null && siteAccess("not a url") === null, "non-web URLs need no access");
const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
ok(!manifest.host_permissions && JSON.stringify(manifest.optional_host_permissions) === JSON.stringify(["https://*/*", "http://*/*"]),
  "manifest: no host_permissions; optional_host_permissions for http and https");
ok(manifest.permissions.includes("activeTab"), "manifest: activeTab");

if (failures) { console.log(`\n${failures} failing`); process.exit(1); }
console.log("\nAll good.");
