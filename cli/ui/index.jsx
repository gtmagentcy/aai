/** The animated terminal report, built with Ink. Bundled by scripts/build-ui.mjs into cli/dist/ui.mjs. */
import React from "react";
import { render } from "ink";
import { Scan } from "./scan.jsx";
import { theme } from "./theme.js";
import { watchFetch } from "./timeline.js";

/** Welcomes the person (unless `intro` is false), then lints `target` while drawing it. Resolves to the lint result, or throws what lint() threw. */
export async function scanWithUi(target, { lint, fetch = globalThis.fetch, stdout = process.stdout, intro = true } = {}) {
  const scan = { host: target.replace(/^https?:\/\//, "").replace(/\/$/, ""), opened: Date.now(), start: null, requests: [], result: null, failed: false };
  let error, work;
  // The lint starts when the welcome ends, so the requests on screen are live.
  const begin = () => {
    if (work) return;
    scan.start = Date.now();
    work = lint(target, { fetch: watchFetch(fetch, scan.requests) }).then((r) => { scan.result = r; }, (e) => { error = e; scan.failed = true; });
  };
  if (!intro) begin();
  // The CLI has already decided this terminal gets the animation, so Ink needn't guess from CI variables.
  await render(<Scan scan={scan} colors={theme()} begin={begin} />, { stdout, interactive: !!stdout.isTTY }).waitUntilExit();
  await work;
  if (error) throw error;
  return scan.result;
}
