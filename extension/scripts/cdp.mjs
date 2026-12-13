/**
 * Minimal Chrome DevTools Protocol helpers, no dependencies (Node 22+ has
 * WebSocket). Shared by the test harness, the load check and the launcher.
 */
import { spawn } from "node:child_process";

export const CHROME = process.env.CHROME_BIN || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function launchChrome({ port, profile, headless = true, extensions = false, args = [], detached = false }) {
  const argv = [
    ...(headless ? ["--headless=new"] : []),
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    // Chrome 137+ ignores --load-extension; unpacked extensions go in over CDP.
    ...(extensions ? ["--enable-unsafe-extension-debugging"] : []),
    "--remote-allow-origins=*",
    "--no-first-run",
    "--no-default-browser-check",
    ...args,
  ];
  const child = spawn(CHROME, argv, detached ? { stdio: "ignore", detached: true } : { stdio: ["ignore", "ignore", "pipe"] });
  if (detached) child.unref();
  return child;
}

export async function waitForCdp(port, tries = 100) {
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (r.ok) return await r.json();
    } catch { /* starting */ }
    await sleep(150);
  }
  throw new Error(`Chrome did not open its debugging port ${port}`);
}

export const targets = async (port) => (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
export const newTab = async (port, url) => (await fetch(`http://127.0.0.1:${port}/json/new?${encodeURIComponent(url)}`, { method: "PUT" })).json();
export const closeTab = (port, id) => fetch(`http://127.0.0.1:${port}/json/close/${id}`).catch(() => {});

/** A small session over one target's websocket. */
export async function session(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error(`socket failed: ${wsUrl}`)); });
  let id = 0;
  const pending = new Map();
  const listeners = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject, method } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result);
    } else if (m.method) listeners.forEach((l) => l(m));
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const n = ++id;
    pending.set(n, { resolve, reject, method });
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  async function evaluate(expression, { awaitPromise = true, userGesture = false } = {}) {
    const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise, userGesture });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  }
  return { send, evaluate, on: (fn) => listeners.push(fn), close: () => ws.close() };
}

/** Poll an expression until it returns a truthy value. */
export async function waitFor(s, expression, timeoutMs = 60000, every = 300) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const v = await s.evaluate(expression);
      if (v) return v;
    } catch { /* page still loading */ }
    await sleep(every);
  }
  throw new Error(`timed out waiting for: ${expression.slice(0, 80)}`);
}
