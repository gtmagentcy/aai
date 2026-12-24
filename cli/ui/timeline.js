/** What the scan shows, and when. Pure functions of the result and the clock, so tests can read any frame. */

export const STATIONS = ["Discover", "Act", "Value before the gate", "Boundaries", "Trust"];

/** Which station a request belongs to. Follows the order and paths of cli/lint.mjs. */
export function station(path) {
  if (/^\/(robots\.txt|llms\.txt)$|sitemap/i.test(path) || path === "/") return "Discover";
  if (path === "/agents.md") return "Boundaries";
  if (/playground|sandbox|try-?it|test-?mode|keyless/i.test(path)) return "Value before the gate";
  return "Act";
}

/** Wraps fetch so every request the lint really makes is recorded: { path, station, status, ms }. */
export function watchFetch(fetchImpl, requests, clock = Date.now) {
  return async (url, init) => {
    const u = new URL(url);
    const r = { method: init?.method || "GET", path: u.pathname, station: station(u.pathname), start: clock(), status: null, ms: null };
    requests.push(r);
    try {
      const res = await fetchImpl(url, init);
      r.status = res.status;
      return res;
    } catch (e) { r.status = 0; throw e; }
    finally { r.ms = clock() - r.start; }
  };
}

/** True when the last answer was a wall: an error, or a file the site doesn't have. */
export function blockedNow(requests) {
  const last = requests.findLast((r) => r.status != null);
  return !!last && !(last.status >= 200 && last.status < 400);
}

/** Checks grouped by dimension, in the order the lint reports them. */
export function groups(result) {
  const out = [];
  for (const c of result.checks) {
    let g = out.find((x) => x.dim === c.dim);
    if (!g) { const by = result.estimate.by[c.dim]; out.push((g = { dim: c.dim, checks: [], got: by.got, of: by.of, untested: !!by.untested })); }
    g.checks.push(c);
  }
  return out;
}

const PER_CHECK = 70, SETTLE = 160, SCORE = 900, HOLD = 150;

/** Milliseconds after the scan: { done: groups finished, current: { index, shown, share }, score 0..1, over }. */
export function reveal(gs, t) {
  let at = 0;
  for (let i = 0; i < gs.length; i++) {
    const run = gs[i].checks.length * PER_CHECK, len = run + SETTLE;
    if (t < at + len) {
      const p = Math.max(0, t - at);
      return { done: i, current: { index: i, shown: Math.min(gs[i].checks.length, 1 + Math.floor(p / PER_CHECK)), share: ease(p / len) }, score: 0, over: false };
    }
    at += len;
  }
  return { done: gs.length, current: null, score: ease((t - at) / SCORE), over: t >= at + SCORE + HOLD };
}

export const ease = (p) => 1 - (1 - Math.max(0, Math.min(1, p))) ** 3;

/** The dimension with the most points still open, or null when every scored check passes. */
export function startWith(gs) {
  const open = gs.filter((g) => !g.untested && g.of > g.got).sort((a, b) => b.of - b.got - (a.of - a.got))[0];
  return open ? { dim: open.dim, points: open.of - open.got } : null;
}
