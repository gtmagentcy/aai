import { test } from "node:test";
import assert from "node:assert/strict";
import { lint, firstValueSign } from "../cli/lint.mjs";

// A site in memory: path -> body (HTML when it starts with <!doctype), anything else is a 404.
function site(files) {
  const asked = [];
  const fetch = async (url) => {
    const u = new URL(url);
    asked.push(u.pathname);
    const body = files[u.pathname];
    return { url: u.href, status: body == null ? 404 : 200, ok: body != null, headers: { get: () => (body?.startsWith("<!doctype") ? "text/html" : "text/plain") }, text: async () => body ?? "not found" };
  };
  return { fetch, asked };
}
const page = (body) => `<!doctype html><html><head><title>Acme</title></head><body>${body}${" Acme sends email for developers.".repeat(20)}</body></html>`;
const signs = (r) => r.checks.find((c) => c.id === "first-value-signs");

test("first-value-signs: no signs on a site that only offers sign-up", async () => {
  const { fetch } = site({ "/": page('<a href="/signup">Sign up</a><p>No account? Sign up today.</p>') });
  const r = await lint("https://acme.test/", { fetch });
  assert.equal(signs(r).pass, false);
  assert.match(signs(r).detail, /^No sign of a no-login path in \d+ page\(s\)$/);
  assert.equal(r.estimate.by["Value before the gate"].signs, false);
  assert.equal(r.estimate.by["Value before the gate"].of, 0, "still 0 points: a sign, not a score");
});

test("first-value-signs: a no-login path in agents.md", async () => {
  const { fetch } = site({
    "/": page("<p>Welcome.</p>"),
    "/agents.md": "# Agents\n\nYou may create a sandbox project with no account. Do not send email to people who did not ask.",
  });
  const r = await lint("https://acme.test/", { fetch });
  assert.equal(signs(r).pass, true);
  assert.equal(signs(r).detail, '"sandbox" in agents.md');
  assert.equal(r.estimate.by["Value before the gate"].signs, true);
  assert.equal(r.estimate.by["Value before the gate"].got, 0);
});

test("first-value-signs: a sign on the home page, and on a playground page linked from llms.txt", async () => {
  const home = site({ "/": page("<p>Send a test email right now, no signup required.</p>") });
  const r1 = await lint("https://acme.test/", { fetch: home.fetch });
  assert.equal(signs(r1).detail, '"no signup required" on https://acme.test/');

  const docs = site({
    "/": page("<p>Email for developers.</p>"),
    "/llms.txt": "# Acme\n\n> Email API.\n\n- [Playground](https://acme.test/playground): send a test email\n- [Pricing](/pricing)\n",
    "/playground": page("<p>Try the API in your browser without an API key.</p>"),
  });
  const r2 = await lint("https://acme.test/", { fetch: docs.fetch });
  assert.equal(signs(r2).detail, '"without an API key" on https://acme.test/playground');
  assert.ok(r2.meta.pagesChecked.includes("https://acme.test/playground"));
});

test("first-value-signs: free trials, credit cards and negations are the gate, not a sign", async () => {
  const { fetch, asked } = site({
    "/": page('<a href="/pricing">Pricing</a><p>Start your free trial. Sign up free, no credit card required. You can\'t send email without an account.</p>'),
    "/pricing": page("<p>14-day free trial. Get started for free.</p>"),
    "/llms.txt": "# Acme\n\n> Email API. Free trial for every plan.\n\n- [Docs](https://other.test/sandbox)\n",
  });
  const r = await lint("https://acme.test/", { fetch });
  assert.equal(signs(r).pass, false);
  assert.ok(!asked.includes("/sandbox"), "links to another site are never fetched");
  assert.equal(firstValueSign([{ where: "x", text: "Free trial. Sign up free. No credit card required. No account? Create one." }]), null);
  assert.equal(firstValueSign([{ where: "llms.txt", agentFile: true, text: "No account? Sign up. See [docs](https://acme.test/sandbox-keys)." }]), null, "a question and a word in a URL are not claims");
  assert.equal(firstValueSign([{ where: "x", text: "Keyless signing with Sigstore" }]), null, "keyless alone is not enough");
  assert.equal(firstValueSign([{ where: "x", text: "Open the public playground" }]).phrase, "public playground");
});

test("first-value-signs: at most two extra pages are fetched", async () => {
  const links = ["playground", "sandbox", "try-it", "test-mode"].map((p) => `<a href="/${p}">${p}</a>`).join("");
  const files = { "/": page(links) };
  for (const p of ["playground", "sandbox", "try-it", "test-mode"]) files["/" + p] = page("<p>Nothing here.</p>");
  const { fetch, asked } = site(files);
  await lint("https://acme.test/", { fetch });
  assert.equal(["/playground", "/sandbox", "/try-it", "/test-mode"].filter((p) => asked.includes(p)).length, 2);
});
