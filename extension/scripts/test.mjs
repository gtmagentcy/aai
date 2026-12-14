/**
 * Test harness: runs the real analyzers against saved fixtures and live sites,
 * prints both scores, and checks the AAI half against the AAI CLI.
 *
 *   node scripts/test.mjs                      fixtures + gtmagentcy.com/aai/ + stripe.com
 *   node scripts/test.mjs https://example.com  fixtures + the given URLs
 *   OFFLINE=1 node scripts/test.mjs            fixtures only
 *
 * The rendered DOM is collected by the extension's own collector (src/collect.js)
 * inside a headless Chrome over CDP; the scan itself is src/lib/scan.js with Node's
 * fetch, the same function the service worker runs.
 */
import { createServer } from "node:http";
import { readFile, mkdir, writeFile, mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { tmpdir, homedir } from "node:os";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

import { collectPage } from "../src/collect.js";
import { analyze, analyzePage } from "../src/lib/scan.js";
import { agentRun } from "../src/lib/agent-run.js";
import { fixList } from "../src/lib/fixlist.js";
import { BRAND } from "../src/brand.js";
import * as dash from "../src/lib/connect.js";
import { spawn } from "node:child_process";
import { launchChrome, waitForCdp, newTab, closeTab, session, waitFor, sleep } from "./cdp.mjs";

const run = promisify(execFile);
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const AAI_REPO = process.env.AAI_REPO || join(root, "..") // this extension lives in extension/ of the AAI repo;
const CLI = join(AAI_REPO, "cli/aai-lint.mjs");
const PORT = 9441;
const args = process.argv.slice(2);
const live = process.env.OFFLINE ? [] : args.length ? args : ["https://gtmagentcy.com/aai/", "https://stripe.com/"];

let failures = 0;
const ok = (cond, label) => {
  console.log(`  ${cond ? "✓" : "✗"} ${label}`);
  if (!cond) failures++;
};

/* ---------------------------------------------------- 1. the lint is vendored verbatim */
console.log("\nVendored lint");
const sha = async (p) => createHash("sha256").update(await readFile(p)).digest("hex");
if (existsSync(join(AAI_REPO, "cli/lint.mjs"))) {
  const same = (await sha(join(root, "src/lib/aai-lint.js"))) === (await sha(join(AAI_REPO, "cli/lint.mjs")));
  ok(same, same ? "src/lib/aai-lint.js is byte-identical to aai/cli/lint.mjs" : "src/lib/aai-lint.js differs from aai/cli/lint.mjs: copy it again (cp ../cli/lint.mjs src/lib/aai-lint.js)");
} else console.log("  - AAI repo not found, skipped");

/* ---------------------------------------------------- 2. fixture servers */
function serveFixture(dir) {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      const port = server.address().port;
      let path = decodeURIComponent(new URL(req.url, "http://x").pathname);
      if (path.endsWith("/")) path += "index.html";
      try {
        const body = (await readFile(join(dir, path), "utf8")).replaceAll("__PORT__", String(port));
        const type = { ".html": "text/html", ".txt": "text/plain", ".md": "text/markdown", ".json": "application/json", ".xml": "application/xml" }[extname(path)] || "text/plain";
        res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
        res.end(body);
      } catch {
        res.writeHead(404, { "content-type": "text/plain" });
        res.end("not found");
      }
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}
const servers = {
  "agent-ready": await serveFixture(join(root, "test/fixtures/agent-ready")),
  closed: await serveFixture(join(root, "test/fixtures/closed")),
};
const fixtureUrl = (name) => `http://127.0.0.1:${servers[name].address().port}/`;

/* ---------------------------------------------------- 3. Chrome for the DOM */
const profile = await mkdtemp(join(tmpdir(), "aai-lens-test-"));
const chrome = launchChrome({ port: PORT, profile, args: ["--window-size=1280,900", "about:blank"] });
const outDir = join(root, ".test-out");
await mkdir(outDir, { recursive: true });
const results = [];

try {
  await waitForCdp(PORT);

  console.log("\nFixtures");
  const good = await scanUrl(fixtureUrl("agent-ready"));
  ok(good.aai && good.aai.total === 70, `agent-ready: AAI ${good.aai?.total}/75 (expect 70: everything but HTTPS on a local http server)`);
  ok(good.aai && !good.aai.capped, "agent-ready: not capped");
  ok(good.seo.score >= 80, `agent-ready: SEO ${good.seo.score}/100 (expect >= 80)`);
  ok(good.page.titleLength > 0 && good.page.descriptionLength > 0, "agent-ready: title and description read");
  ok(good.dom.headings.filter((x) => x.level === 1).length === 1, "agent-ready: one H1");
  ok(good.dom.images.missingAlt === 0, "agent-ready: every image has alt");
  ok(good.page.og.length === 5 && good.page.twitter.length === 4, "agent-ready: 5 og: and 4 twitter: tags");
  ok(good.dom.jsonld.length === 2, "agent-ready: 2 JSON-LD blocks");
  const fl = fixList(good);
  ok(/HTTPS/.test(fl) && fl.startsWith("# Fix list"), "agent-ready: fix list is markdown and names the one failing AAI check");

  const bad = await scanUrl(fixtureUrl("closed"));
  ok(bad.aai && bad.aai.capped && bad.aai.total <= 10, `closed: AAI capped at 10 (got ${bad.aai?.total}, capped=${bad.aai?.capped})`);
  ok(bad.seo.checks.find((c) => c.id === "indexability").status === "fail", "closed: noindex fails indexability");
  ok(bad.seo.score < 50, `closed: SEO ${bad.seo.score}/100 (expect < 50)`);
  ok(bad.dom.images.missingAlt === 2, "closed: 2 images without alt");
  ok(/Fix list/.test(fixList(bad)) && /llms\.txt/.test(fixList(bad)), "closed: fix list includes the llms.txt fix with its template URL");
  ok(/github\.com\/gtmagentcy\/aai\/blob\/main\/templates\/llms\.txt/.test(fixList(bad)), "closed: template paths become absolute URLs");

  // Page only (access to the site declined): the same DOM, no request, no AAI score.
  const po = analyzePage({ dom: good.dom, url: good.url, site: "127.0.0.1" });
  ok(po.aai === null && po.limited?.site === "127.0.0.1" && po.requests.length === 0, "page only: no AAI score, no request, marked limited");
  ok(/^Page only/.test(po.verdict) && /Fix list/.test(fixList(po)), `page only: verdict "${po.verdict}", fix list builds`);
  ok(/Needs your OK/.test(agentRun(po).messages.at(-1).title), "page only: Agent run says it needs your OK");

  await connectTest(fixtureUrl("agent-ready"));

  for (const name of Object.keys(servers)) await compareWithCli(fixtureUrl(name), results.find((r) => r.url === fixtureUrl(name)).report, name);

  if (live.length) console.log("\nLive sites");
  for (const url of live) {
    try {
      const r = await scanUrl(url);
      await compareWithCli(url, r);
    } catch (e) {
      console.log(`  ✗ ${url}: ${e.message}`);
      failures++;
    }
  }
} finally {
  chrome.kill();
  for (const s of Object.values(servers)) s.close();
  await rm(profile, { recursive: true, force: true }).catch(() => {});
}

console.log("\nSummary");
for (const r of results) console.log(`  ${r.label.padEnd(34)} SEO ${String(r.seo).padStart(3)}/100   AAI ${String(r.aai).padStart(2)}/75 ${r.band.padEnd(9)} CLI ${r.cli ?? "-"}/75${r.diff ? "  differs: " + r.diff : ""}`);
console.log(failures ? `\n${failures} failure(s)` : "\nAll good.");
process.exit(failures ? 1 : 0);

/* ---------------------------------------------------- helpers */
async function scanUrl(url) {
  const t0 = Date.now();
  const dom = await collectDom(url);
  const report = await analyze({ dom, url, fetch: globalThis.fetch, userAgent: BRAND.agentUA });
  const slug = new URL(url).host.replace(/[^a-z0-9.-]/gi, "_") + new URL(url).pathname.replace(/[^a-z0-9]/gi, "_");
  await writeFile(join(outDir, `${slug}.json`), JSON.stringify({ ...report, dom: undefined }, null, 2));
  await writeFile(join(outDir, `${slug}.fixlist.md`), fixList(report));
  console.log(`  · ${url}  SEO ${report.seo.score}/100 · AAI ${report.aai ? `${report.aai.total}/75 ${report.aai.band}` : "error: " + report.aaiError} · ${report.requests.length} requests · ${Date.now() - t0} ms`);
  results.push({ url, label: url.replace(/^https?:\/\//, ""), seo: report.seo.score, aai: report.aai?.total ?? "-", band: report.aai?.band ?? "-", report });
  return report;
}

async function collectDom(url) {
  const tab = await newTab(PORT, url);
  const s = await session(tab.webSocketDebuggerUrl);
  try {
    // A tab can report "complete" while still on about:blank (a slow first byte, a client-side
    // redirect). Wait for the real document, and fail loudly instead of scoring a blank page.
    await waitFor(s, "location.href !== 'about:blank' && document.readyState === 'complete'", 30000).catch(() => {});
    await sleep(800);
    const dom = await s.evaluate(`(${collectPage.toString()})()`);
    const blank = !dom?.url || dom.url === "about:blank";
    ok(!blank, blank ? `${url}: the DOM was collected from about:blank, not the site` : `${url}: DOM collected from ${new URL(dom.url).host}`);
    return dom;
  } finally {
    s.close();
    await closeTab(PORT, tab.id);
  }
}

/** Same URL through `node aai/cli/aai-lint.mjs --json`; report any check that disagrees. */
async function compareWithCli(url, r, name = url) {
  if (!existsSync(CLI) || !r?.aai) return;
  try {
    const { stdout } = await run(process.execPath, [CLI, url, "--json"], { timeout: 120000, maxBuffer: 20e6 });
    const cli = JSON.parse(stdout);
    const ours = r.aai.dims.flatMap((d) => d.checks);
    const diffs = cli.checks.filter((c) => ours.find((o) => o.id === c.id)?.pass !== c.pass).map((c) => `${c.id} (CLI ${c.pass ? "pass" : "fail"}: ${c.detail})`);
    const row = results.find((x) => x.url === url);
    row.cli = cli.estimate.total;
    row.diff = diffs.join("; ");
    ok(cli.estimate.total === r.aai.total && !diffs.length, `${name}: AAI ${r.aai.total} vs CLI ${cli.estimate.total}${diffs.length ? " · differs on " + diffs.join("; ") : " · every check agrees"}`);
  } catch (e) {
    console.log(`  - ${name}: CLI comparison skipped (${e.message.split("\n")[0]})`);
  }
}

/** The optional Connect path, against a throwaway local AAI dashboard (temp data dir, own port). */
async function connectTest(pageUrl) {
  const serveCli = join(AAI_REPO, "cli/aai.mjs");
  if (!existsSync(serveCli)) return console.log("  - AAI repo not found, connect test skipped");
  console.log("\nConnect (local AAI dashboard, temp data)");
  const data = await mkdtemp(join(tmpdir(), "aai-lens-dash-"));
  const port = 4399;
  const child = spawn(process.execPath, [serveCli, "serve", "--port", String(port), "--data", data, "--no-open"], { stdio: "ignore", env: { ...process.env, CI: "1" } });
  const base = dash.normalizeBase(`localhost:${port}`);
  try {
    let up = false;
    for (let i = 0; i < 50 && !up; i++) { try { await dash.ping(base); up = true; } catch { await sleep(200); } }
    ok(up, `dashboard answers at ${base}`);
    ok(dash.isLoopback(base) && !dash.isLoopback("https://example.com"), "loopback detection");
    const sent = await dash.sendSite(base, pageUrl);
    ok(sent.total === 70, `sendSite: the dashboard linted the page (${sent.total}/75 ${sent.band})`);
    const flow = await dash.startFlow(base, "demo", pageUrl);
    ok(flow.id && flow.nodes > 0, `startFlow: "${flow.name}" with ${flow.nodes} steps`);
    const f = await dash.funnel(base, pageUrl);
    ok(f.site === "127.0.0.1" && typeof f.journeys === "number", `funnel: ${f.journeys} journeys for ${f.site}`);
    let refused = false;
    try { await dash.ping("http://127.0.0.1:1"); } catch (e) { refused = /npx @gtmagentcy\/aai serve/.test(e.message); }
    ok(refused, "a dashboard that isn't running gives the start command");
  } finally {
    child.kill();
    await rm(data, { recursive: true, force: true }).catch(() => {});
  }
}
