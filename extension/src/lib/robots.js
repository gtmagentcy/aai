/**
 * robots.txt parsing and the AI crawler roster.
 * Ported from the AgentReady scanner (`src/lib/robots.ts`).
 */

export function parseRobots(txt) {
  const groups = [];
  const sitemaps = [];
  let current = null;
  let lastWasAgent = false;

  for (const rawLine of txt.split(/\r?\n/)) {
    const line = rawLine.split("#")[0].trim();
    if (!line) continue;
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === "user-agent") {
      // Consecutive User-agent lines share one rule block.
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
    } else if (field === "allow" || field === "disallow") {
      if (!current) {
        current = { agents: ["*"], rules: [] };
        groups.push(current);
      }
      current.rules.push({ allow: field === "allow", path: value });
      lastWasAgent = false;
    } else if (field === "sitemap") {
      sitemaps.push(value);
      lastWasAgent = false;
    } else {
      lastWasAgent = false;
    }
  }
  return { exists: true, groups, sitemaps };
}

export const NO_ROBOTS = { exists: false, groups: [], sitemaps: [] };

/** Longest-match wins, per the de-facto robots.txt standard. */
export function isAllowed(robots, agent, path = "/") {
  if (!robots.exists) return true;
  const a = agent.toLowerCase();
  const specific = robots.groups.find((g) =>
    g.agents.some((x) => x !== "*" && (x === a || a.includes(x) || x.includes(a))),
  );
  const group = specific ?? robots.groups.find((g) => g.agents.includes("*"));
  if (!group) return true;

  let best = null;
  for (const r of group.rules) {
    if (r.path === "") continue; // "Disallow:" with an empty value allows all
    if (matches(r.path, path)) {
      if (!best || r.path.length > best.len) best = { allow: r.allow, len: r.path.length };
    }
  }
  return best ? best.allow : true;
}

function matches(pattern, path) {
  if (!pattern.includes("*") && !pattern.endsWith("$")) return path.startsWith(pattern);
  const anchored = pattern.endsWith("$");
  const body = anchored ? pattern.slice(0, -1) : pattern;
  const re = new RegExp(
    "^" +
      body.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") +
      (anchored ? "$" : ""),
  );
  return re.test(path);
}

/**
 * Two classes, and they are not the same finding.
 *
 * "live" crawlers fetch a page because a user asked a question right now — block
 * them and you cannot be cited today. "training" crawlers feed model weights;
 * blocking those is a legitimate, deliberate policy (search=yes, train=no) and
 * is never scored as a mistake here.
 */
export const AI_CRAWLERS = [
  { ua: "OAI-SearchBot", label: "OAI-SearchBot", feeds: "ChatGPT search", kind: "live" },
  { ua: "ChatGPT-User", label: "ChatGPT-User", feeds: "ChatGPT browsing", kind: "live" },
  { ua: "Claude-User", label: "Claude-User", feeds: "Claude browsing", kind: "live" },
  { ua: "Claude-SearchBot", label: "Claude-SearchBot", feeds: "Claude search", kind: "live" },
  { ua: "PerplexityBot", label: "PerplexityBot", feeds: "Perplexity", kind: "live" },
  { ua: "Perplexity-User", label: "Perplexity-User", feeds: "Perplexity browsing", kind: "live" },
  { ua: "Google-Extended", label: "Google-Extended", feeds: "Gemini / AI Overviews", kind: "live" },
  { ua: "Applebot-Extended", label: "Applebot-Extended", feeds: "Apple Intelligence", kind: "live" },
  { ua: "Bingbot", label: "Bingbot", feeds: "Bing / Copilot", kind: "live" },
  { ua: "GPTBot", label: "GPTBot", feeds: "OpenAI model training", kind: "training" },
  { ua: "ClaudeBot", label: "ClaudeBot", feeds: "Anthropic model training", kind: "training" },
  { ua: "CCBot", label: "CCBot", feeds: "Common Crawl", kind: "training" },
  { ua: "Meta-ExternalAgent", label: "Meta-ExternalAgent", feeds: "Meta AI training", kind: "training" },
  { ua: "Bytespider", label: "Bytespider", feeds: "ByteDance training", kind: "training" },
];
