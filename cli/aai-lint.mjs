#!/usr/bin/env node
/**
 * aai-lint: checks the public half of a site's AAI (Agent Application Interface), then opens a
 * local app that shows the agent's journey on that site and builds the missing files with you.
 *
 *   npx aai-lint example.com                 report, then the app at http://localhost:4319
 *   npx aai-lint example.com --dir ./public  the app can save the files it builds into ./public
 *   npx aai-lint example.com --no-open       report only
 *   npx aai-lint example.com --json          machine-readable, no app
 *   npx aai-lint example.com --strict        exit 1 if any check fails, no app (for CI)
 *   npx aai-lint example.com --no-intro      skip the welcome (also AAI_NO_INTRO=1)
 *   npx aai-lint example.com --no-motion     the plain report, no animation (also AAI_NO_MOTION=1)
 *
 * Reads public pages only, about a dozen requests. It is a lint, not the AAI score: "Value before
 * the gate" lives inside the product and needs a walk-through. Nothing to install; Node 20+. The animated
 * report (cli/ui) needs Node 22 and a real terminal; everywhere else the plain one prints.
 */
import { existsSync } from "node:fs";
import { lint } from "./lint.mjs";

const argv = process.argv.slice(2);
const flags = new Set(argv.filter((a) => a.startsWith("--")));
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const target = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--dir" && argv[i - 1] !== "--port");
if (!target || flags.has("--help")) {
  console.log("usage: aai-lint <url> [--dir <folder>] [--port 4319] [--no-open] [--json] [--strict] [--no-intro] [--no-motion]");
  process.exit(target ? 0 : 2);
}

const ui = await loadUi();
let result;
try { result = ui ? await ui.scanWithUi(target, { lint, intro: !flags.has("--no-intro") && !process.env.AAI_NO_INTRO }) : await lint(target); }
catch (e) { console.error(e.message); process.exit(2); }
if (!result) process.exit(130); // the animation was interrupted

if (flags.has("--json")) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(flags.has("--strict") && result.passed < result.total ? 1 : 0);
}

if (!ui) printReport(result);

if (flags.has("--strict")) process.exit(result.passed < result.total ? 1 : 0);
if (flags.has("--no-open") || process.env.CI) { console.log(""); process.exit(0); }

const { serve } = await import("./serve.mjs");
await serve({ first: result, port: +(opt("--port") || 4319), dir: opt("--dir"), data: opt("--data"), open: !flags.has("--no-browser") });

/** The animated report, or null when this terminal, Node or person should get the plain one. */
async function loadUi() {
  const { columns = 0, rows = 0, isTTY } = process.stdout;
  if (!isTTY || columns < 64 || rows < 24 || process.env.TERM === "dumb" || process.env.CI) return null;
  if (flags.has("--json") || flags.has("--no-motion") || process.env.AAI_NO_MOTION) return null;
  if (+process.versions.node.split(".")[0] < 22) return null;
  if (process.env.NO_COLOR) process.env.FORCE_COLOR = "0"; // before the bundle picks its colours
  const bundle = new URL("./dist/ui.mjs", import.meta.url);
  return existsSync(bundle) ? import(bundle) : null; // a clone has none until `npm run build:ui`
}

function printReport(result) {
  const tty = process.stdout.isTTY;
  const c = (code) => (s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
  const g = c(32), r = c(33), d = c(2), b = c(1);
  console.log(`\n${b("AAI lint")} · ${result.url}\n`);
  let dim = "";
  for (const k of result.checks) {
    const untested = result.estimate.by[k.dim]?.untested;
    if (k.dim !== dim) { dim = k.dim; console.log(`  ${dim}${untested ? d("  needs a walk-through, not in the 75") : ""}`); }
    if (untested) {
      // Signs only, never a fail: the dimension is scored by a walk-through of the product.
      console.log(`    ${k.pass ? g("✓ Signs found") : d("· No signs yet")}  ${d(k.detail)}`);
      if (k.fix) console.log(`      ${d("next:")} ${k.fix}`);
      continue;
    }
    console.log(`    ${k.pass ? g("✓") : r("✗")} ${k.label}  ${d(k.detail)}`);
    if (k.fix) console.log(`      ${d("fix:")} ${k.fix}`);
  }
  const e = result.estimate;
  console.log(`\n  ${result.passed}/${result.total} checks pass · public estimate ${b(e.total + "/75")} (${e.band})${e.capped ? " · capped at 10: agents are blocked" : ""}`);
  console.log(d(`  A lint of the public site, not the AAI score. Value before the gate needs a walk-through.`));
}
