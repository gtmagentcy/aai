/**
 * Agent run: how an AI agent would handle this site for a person, replayed as a chat.
 *
 * Deterministic. Every step is derived from the scan that already ran (the AAI lint's
 * checks and the files it fetched); nothing here calls a model or fetches anything.
 * The panel animates the result; the tests in scripts/agent-run.test.mjs pin it down.
 *
 * agentRun(report) -> {
 *   prompt, outcome: "done" | "handback" | "blocked",
 *   messages: [ {kind:"user"|"ai"|"tool"|"result", ...} ],
 *   dims: [{ id, short, status: "pass"|"fail"|"mixed"|"idle" }],
 * }
 */

const SHORT = { Discover: "Discover", Act: "Act", "Value before the gate": "Value", Boundaries: "Boundaries", Trust: "Trust" };
const DIM_ORDER = ["Discover", "Act", "Value before the gate", "Boundaries", "Trust"];

/** What the person asks for, by the site's core job (the lint's own guess). */
const JOBS = {
  demo: { ask: "book me a demo", noun: "demo request", did: "booked your demo request" },
  quote: { ask: "get me a quote", noun: "quote request", did: "sent your quote request" },
  trial: { ask: "start a trial for me", noun: "trial", did: "started your trial" },
  signup: { ask: "get me set up", noun: "sign-up", did: "set you up" },
  buy: { ask: "order it for me", noun: "order", did: "placed the order for you to confirm" },
  contact: { ask: "get me in touch with them", noun: "message", did: "sent them your message" },
};

const clip = (s = "", n = 160) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const kb = (detail = "") => (detail.match(/(\d+)\s*KB/) || [])[1];
const chars = (detail = "") => Number((detail.match(/(\d+)\s*characters/) || [])[1] || 0);

function siteNameOf(report) {
  const m = report.aai?.meta || {};
  const raw = (m.siteName || "").trim();
  // A site name longer than a few words is usually a whole <title>; the host reads better.
  return raw && raw.length <= 40 ? raw : report.host || hostOf(report.url);
}
function hostOf(u) {
  try { return new URL(u).host; } catch { return u || "this site"; }
}

export function agentRun(report) {
  const host = report.host || hostOf(report.url);
  const a = report.aai;
  const name = siteNameOf(report);
  const job = JOBS[a?.meta?.jobGuess] || JOBS.contact;
  const prompt = `I'm looking at ${name}. Find out if it's right for me and, if it is, ${job.ask}.`;
  const messages = [{ kind: "user", text: prompt }];
  const dimState = Object.fromEntries(DIM_ORDER.map((d) => [d, []]));
  /** Status words by the kind of step: a file is found or missing, a check passes or fails. */
  const WORDS = { Read: ["Found", "Missing"], Connect: ["Found", "Missing"], Find: ["Found", "None"], Map: ["Found", "Missing"], Try: ["Reached", "Gated"], Check: ["Passed", "Failed"] };
  const tool = (dim, icon, label, target, pass, found, ids = []) => {
    const status = pass === null ? "info" : pass ? "pass" : "fail";
    // Value before the gate is never scored from outside: only a sign of a no-login path lights it.
    if (pass !== null && !(dim === "Value before the gate" && !pass)) dimState[dim].push(status);
    const [yes, no] = WORDS[label] || ["Passed", "Failed"];
    const word = status === "info" ? "Partly" : status === "pass" ? yes : no;
    // A path or URL is shown in mono; a plain description is not.
    const code = /^[\w.-]+\.[a-z]{2,}(:\d+)?\/\S*$|^\/\S*$/i.test(target);
    messages.push({ kind: "tool", dim, icon, label, target, code, status, word, found, checks: ids });
  };
  const ai = (text) => messages.push({ kind: "ai", text });
  const dims = () => DIM_ORDER.map((id) => {
    const s = dimState[id];
    return { id, short: SHORT[id], status: !s.length ? "idle" : s.every((x) => x === "pass") ? "pass" : s.every((x) => x === "fail") ? "fail" : "mixed" };
  });
  const result = (outcome, title) => ({
    kind: "result", outcome, title,
    score: a ? { total: a.total, of: a.of, band: a.band, capped: a.capped } : null,
  });

  /* The person hasn't allowed AAI Lens to read the site: nothing was fetched. */
  if (!a && report.limited) {
    ai(`On it. I'll read ${host} the way I read any site: plain HTTP, no browser, no account.`);
    tool("Discover", "read", "Read", host + (report.path || "/"), false, `Needs your OK to read ${report.limited.site}. Nothing was fetched.`);
    ai(`I can see the page you're on, but I haven't been allowed to read ${report.limited.site}'s files yet, so I can't tell you whether it fits. Allow it and scan again.`);
    messages.push(result("blocked", "Needs your OK to read the site"));
    return { prompt, outcome: "blocked", messages, dims: dims(), host, name };
  }

  /* The lint could not load the page at all. */
  if (!a) {
    ai(`On it. I'll read ${host} the way I read any site: plain HTTP, no browser, no account.`);
    tool("Discover", "read", "Read", host + (report.path || "/"), false, report.aaiError || "The page didn't load for me.");
    ai(`I couldn't load ${host}, so I can't tell you whether it fits. Here's the link if you want to look yourself.`);
    messages.push(result("blocked", "Couldn't get in: handed back to you"));
    return { prompt, outcome: "blocked", messages, dims: dims(), host, name };
  }

  const c = Object.fromEntries(a.dims.flatMap((d) => d.checks).map((x) => [x.id, x]));
  const pass = (id) => !!c[id]?.pass;
  const m = a.meta;

  ai(`On it. I'll read ${host} the way I read any site: plain HTTP, no browser, no account.`);

  /* ---- Discover */
  const textChars = chars(c["html-content"]?.detail);
  tool("Discover", "read", "Read", `${host}/`, pass("html-content"),
    pass("html-content")
      ? `${textChars.toLocaleString("en-US")} characters of text, no JavaScript needed.`
      : `Only ${textChars.toLocaleString("en-US")} characters without JavaScript. I see an empty shell.`,
    ["html-content"]);
  tool("Discover", "read", "Read", `${host}/robots.txt`, pass("ai-crawlers"),
    pass("ai-crawlers") ? "AI agents are allowed in." : `${c["ai-crawlers"]?.detail || "robots.txt blocks AI agents"}.`,
    ["ai-crawlers"]);

  if (!pass("ai-crawlers")) {
    ai(`${name}'s robots.txt tells agents like me to stay out, so I stop here. I won't work around it. Here's the link if you want to look yourself.`);
    messages.push(result("blocked", "Blocked: handed back to you"));
    return { prompt, outcome: "blocked", messages, dims: dims(), host, name };
  }

  tool("Discover", "read", "Read", `${host}/llms.txt`, pass("llms-txt"),
    pass("llms-txt") ? (m.llmsSummary ? `"${m.llmsSummary}"` : "A brief written for agents.") : "No llms.txt. I'll work out what they do from the page.",
    ["llms-txt"]);
  const sd = pass("structured-data"), sm = pass("sitemap");
  tool("Discover", "search", "Map", "structured data, sitemap", sd && sm ? true : !sd && !sm ? false : null,
    sd && sm ? "Structured data and a sitemap: I know who they are and where the pages are."
      : sd ? "Structured data, but no sitemap. I'll only see the pages linked from here."
      : sm ? "A sitemap, but no structured data. I have to guess what they sell from the prose."
      : "No structured data and no sitemap. I'm guessing from the prose.",
    ["structured-data", "sitemap"]);
  if (sd !== sm) dimState.Discover.push("pass", "fail");

  // What the agent now knows. If llms.txt was just quoted, don't repeat it; use the page's own description.
  const desc = m.description || report.page?.description || "";
  const about = desc && desc !== m.llmsSummary ? desc : pass("llms-txt") ? "" : m.llmsSummary;
  const next = "Now let me see what I can do there for you.";
  ai(about
    ? `So: ${clip(about, 170)}${/[.!?…"]$/.test(about) ? "" : "."} ${next}`
    : pass("llms-txt")
      ? `Their llms.txt tells me what they do, so I don't have to guess. ${next}`
      : `I can't find a plain statement of what ${name} does, so I'm working from the page. ${next}`);

  /* ---- Act: the agent tries the cleanest way in first */
  const mcpAt = /^https?:/.test(m.mcp || "") ? shortUrl(m.mcp) : `${host}/.well-known/mcp.json`;
  tool("Act", "mcp", "Connect", mcpAt, pass("mcp"),
    !pass("mcp") ? "No MCP server to connect to."
      : m.mcpVia ? `An MCP server, named in ${m.mcpVia.includes("/") && /^https?:/.test(m.mcpVia) ? shortUrl(m.mcpVia) : m.mcpVia}.${m.mcpAuth ? " You sign in once (OAuth), then I can call their tools." : " I can call their tools directly."}`
      : `An MCP server, found via ${m.mcp}. I can call their tools directly.`, ["mcp"]);
  tool("Act", "read", "Read", m.openapi ? `${host}${m.openapi}` : `${host}/openapi.json`, pass("openapi"),
    pass("openapi") ? "An OpenAPI description: I know which endpoints I may call." : "No API description at the usual paths.", ["openapi"]);
  const formOk = pass("agent-form");
  const formWhere = m.form ? `${(m.form.method || "post").toUpperCase()} ${shortUrl(m.form.action, m.form.page)}` : "";
  // No form, but a documented start command: the agent runs it; a person may approve a step.
  const viaCommand = formOk && !m.form && m.start;
  tool("Act", "post", "Find", viaCommand ? "a way to start" : `a form for your ${job.noun}`, formOk,
    viaCommand ? `I can start it myself: \`${m.start.command}\`${m.start.human?.length ? `, and you ${m.start.human.map(toYou).join(", then ")}` : ""}.`
      : formOk ? `A plain form I can submit: ${formWhere}.` : `${c["agent-form"]?.detail || "No form with a real action target"}.`, ["agent-form"]);
  const startLink = pass("booking-url") && !m.booking ? (c["booking-url"].detail.match(/https?:\/\/\S+/) || [])[0] : "";
  if (startLink) {
    tool("Act", "search", "Find", "a sign-up link", true, `Self-serve, no meeting needed: ${shortUrl(startLink)}.`, ["booking-url"]);
  } else if (pass("booking-url") || m.jobGuess === "demo") {
    tool("Act", "search", "Find", "a booking link", pass("booking-url"),
      pass("booking-url") ? `In the HTML: ${shortUrl(m.booking)}.` : "Only inside a widget, if at all. I can't see one.", ["booking-url"]);
  }
  const path = pass("mcp") ? "their MCP server" : pass("openapi") ? "their API" : viaCommand ? "the command they document for agents" : formOk ? "a form I can submit" : null;

  /* ---- Value before the gate */
  const firstValue = pass("first-value-signs");
  tool("Value before the gate", "run", "Try", "a first result before an account", firstValue,
    firstValue ? (fvSay(m.firstValue) || "They describe a no-login path: I can show you a result before anyone signs up.") : "Sign-up wall. Nothing says what I can do before an account.",
    ["first-value-signs"]);

  /* ---- Boundaries */
  const rules = pass("agents-md");
  tool("Boundaries", "read", "Read", `${host}/agents.md`, rules,
    rules
      ? [m.agentsMay && `May: "${m.agentsMay}"`, m.agentsMayNot && `May not: "${m.agentsMayNot}"`].filter(Boolean).join(" · ") || "Says what agents may and may not do."
      : c["agents-md"]?.detail?.startsWith("No agents.md") ? "No agents.md. Nobody has told me what I may do for you here." : `${c["agents-md"]?.detail || "No rules for agents"}.`,
    ["agents-md"]);
  // The file is there but lacks a permitted or a not-permitted list: not "Missing".
  if (!rules && c["agents-md"]?.detail?.startsWith("agents.md found")) messages[messages.length - 1].word = "Incomplete";
  tool("Boundaries", "search", "Find", "a person to hand over to", pass("human-route"),
    pass("human-route") ? `${shortUrl(c["human-route"].detail)}` : "No email or contact page in the HTML.", ["human-route"]);

  /* ---- Trust */
  const https = pass("https"), light = pass("page-weight");
  tool("Trust", "read", "Check", "HTTPS, page weight", https && light,
    `${https ? "HTTPS" : "Plain HTTP, so I won't send your details"} · ${kb(c["page-weight"]?.detail) || "?"} KB of HTML${light ? "" : ", heavy to read"}.`,
    ["https", "page-weight"]);

  /* ---- The answer to the person */
  let outcome, title;
  // A plain form can send a demo, quote or contact request; it can't finish an order, trial or sign-up.
  const viaFormOnly = path === "a form I can submit";
  const didIt = viaFormOnly && !["demo", "quote", "contact"].includes(m.jobGuess)
    ? `sent them your request (${formWhere}) so they can finish the ${job.noun} with you`
    : job.did;
  if (path && rules && https) {
    outcome = "done";
    title = "Recommended and set up";
    if (viaFormOnly && didIt !== job.did) {
      ai(`${name} fits. I used ${path}, inside the rules in their agents.md, and ${didIt}.`);
    } else ai(firstValue
      ? `${name} fits. I went in through ${path}, inside the rules in their agents.md, and ${job.did} without making you an account. The result is ready; you create the account only if you want to keep it.`
      : `${name} fits. I went in through ${path}, inside the rules in their agents.md, and ${job.did}. They'll ask you to finish the sign-up yourself.`);
  } else if (path) {
    outcome = "handback";
    title = "Shortlisted, handed back to you";
    ai(!https
      ? `${name} might fit, and I found ${path}, but the site isn't on HTTPS, so I won't send your details. Open ${host} to carry on yourself.`
      : `${name} might fit, and I found ${path}, but nothing tells me what I'm allowed to do for you there, so I stopped before acting. Open ${host} to finish it yourself${pass("human-route") ? ", or I can hand you to a person there" : ""}.`);
  } else {
    outcome = "handback";
    title = "Shortlisted, handed back to you";
    ai(pass("booking-url")
      ? `${name} might fit, but there's no way for me to act for you: no MCP server, no API, no form I can submit. Here's their ${startLink ? "sign-up" : "booking"} link; you'll have to take it from there.`
      : `${name} might fit, but there's no way for me to act for you: no MCP server, no API, no form I can submit. You'll have to sign up on ${host} yourself.`);
  }
  messages.push(result(outcome, title));
  return { prompt, outcome, messages, dims: dims(), host, name };
}

/** "confirms by email" -> "confirm by email": the lint's third person, said to the person. */
const toYou = (s) => s.replace(/^(\w+?)(?:es|s)\b/, (w, stem) => (/(ss|sh|ch|x)$/.test(stem) ? stem : w.replace(/s$/, "")));
/** The value step in the agent's words, from what the site's agent files say (meta.firstValue). "" when they say nothing concrete. */
export function fvSay(fv) {
  if (!fv || !fv.creates?.length) return "";
  const what = fv.creates.map((c) => c.phrase).join(" with ");
  const lim = fv.limits?.length ? ` (${fv.limits.map((l) => l.phrase).join(", ")})` : "";
  const hand = fv.handover?.length ? `; you ${toYou(fv.handover[0].how)} to keep it` : "";
  return `Before any account I can set up ${/^[aeiou]/i.test(what) ? "an" : "a"} ${what}${lim}${hand}.`;
}

function shortUrl(u = "", from) {
  try {
    const x = new URL(u, from || undefined);
    return (x.host + x.pathname).replace(/\/$/, "") || u;
  } catch { return clip(u, 60); }
}
