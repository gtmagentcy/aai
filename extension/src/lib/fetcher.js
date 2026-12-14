/**
 * A per-scan fetch with a memo, shared by the AAI lint and the SEO checks.
 *
 * The lint (vendored verbatim from the AAI repo) makes its requests one after
 * another. Prefetching the files it is going to ask for in parallel, and handing
 * it this fetch, makes a scan several times faster without touching its logic:
 * every GET is made once and replayed as a fresh Response on each call.
 *
 * Every request is made with `credentials: "omit"`: the user's cookies are never
 * sent, so no authenticated route is touched and nothing private can be read.
 */
const MAX_CHARS = 2_000_000;
const TIMEOUT_MS = 10_000;

export function makeFetcher(baseFetch = globalThis.fetch, { onRequest, userAgent } = {}) {
  const memo = new Map();
  const log = [];

  async function raw(href, init) {
    const started = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    try {
      const headers = { ...(init.headers || {}) };
      if (userAgent) headers["user-agent"] = userAgent;
      const res = await baseFetch(href, {
        method: init.method || "GET",
        headers,
        body: init.body,
        credentials: "omit",
        redirect: "follow",
        cache: "no-store",
        signal: ctl.signal,
      });
      const text = (await res.text()).slice(0, MAX_CHARS);
      const h = {};
      res.headers.forEach((v, k) => (h[k.toLowerCase()] = v));
      const out = { href, url: res.url || href, status: res.status, headers: h, text, ms: Date.now() - started, error: null };
      log.push({ method: init.method || "GET", href, status: out.status, ms: out.ms });
      return out;
    } catch (e) {
      const error = e?.name === "AbortError" ? "timeout" : String(e?.message || e);
      log.push({ method: init.method || "GET", href, status: 0, ms: Date.now() - started, error });
      return { href, url: href, status: 0, headers: {}, text: "", ms: Date.now() - started, error };
    } finally {
      clearTimeout(timer);
    }
  }

  /** The raw record for a URL (GET), fetching it if needed. */
  function record(input, init = {}) {
    const href = String(input).split("#")[0];
    const method = (init.method || "GET").toUpperCase();
    if (method !== "GET") {
      onRequest?.(method, href);
      return raw(href, init);
    }
    if (!memo.has(href)) {
      onRequest?.(method, href);
      memo.set(href, raw(href, init));
    }
    return memo.get(href);
  }

  /** A drop-in fetch: same signature, a fresh Response per call. */
  async function fetchLike(input, init = {}) {
    const p = record(input, init);
    const r = init.signal ? await raceAbort(p, init.signal) : await p;
    if (r.status === 0) {
      const err = new Error(r.error || "network error");
      if (r.error === "timeout") err.name = "AbortError";
      throw err;
    }
    const nullBody = [101, 204, 205, 304].includes(r.status);
    const res = new Response(nullBody ? null : r.text, { status: r.status, headers: safeHeaders(r.headers) });
    Object.defineProperty(res, "url", { value: r.url });
    return res;
  }

  return { fetch: fetchLike, record, prefetch: (urls) => Promise.all(urls.map((u) => record(u))), log };
}

function raceAbort(p, signal) {
  if (signal.aborted) return Promise.reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
  return new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })), { once: true });
    p.then(resolve, reject);
  });
}

function safeHeaders(h) {
  const out = new Headers();
  for (const [k, v] of Object.entries(h)) {
    try { out.set(k, v); } catch { /* forbidden or malformed header */ }
  }
  return out;
}
