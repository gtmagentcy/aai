/**
 * Which origins a scan of a URL touches, as Chrome match patterns.
 *
 * AAI Lens asks for access one site at a time (optional host permissions), not
 * for every site up front. A scan reads the page's own host, and the lint
 * follows redirects inside the same site (stripe.com -> www.stripe.com), reads
 * the sitemap robots.txt points to (often on www. or a subdomain) and the
 * extension labels its requests with a declarativeNetRequest rule for the site's
 * domain and its subdomains. So the grant covers the host and every subdomain of
 * its registrable domain, over http and https, and nothing else.
 *
 * Shared by the side panel (to ask) and the service worker (to check).
 */

/** Public suffixes with two labels, and hosting domains where each subdomain is its own site. */
const MULTI = new Set([
  // country second levels
  "co.uk", "org.uk", "ac.uk", "gov.uk", "me.uk", "ltd.uk", "plc.uk",
  "com.au", "net.au", "org.au", "edu.au", "gov.au",
  "co.il", "org.il", "ac.il", "gov.il", "net.il", "muni.il",
  "co.jp", "ne.jp", "or.jp", "ac.jp", "co.nz", "org.nz", "co.za", "org.za", "co.in", "org.in", "net.in",
  "co.kr", "or.kr", "com.br", "net.br", "org.br", "com.mx", "org.mx", "com.ar", "com.co", "com.cn", "com.hk", "com.tw",
  "com.sg", "com.my", "com.tr", "com.ua", "com.pl", "com.es", "com.pt", "co.id", "or.id", "co.th", "com.vn", "com.ph",
  "com.pk", "com.ng", "com.eg", "com.sa", "co.ke", "com.pe", "com.uy", "com.ec",
  // hosting platforms: each customer subdomain is its own site
  "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "web.app", "firebaseapp.com",
  "herokuapp.com", "onrender.com", "fly.dev", "azurewebsites.net", "cloudfront.net", "appspot.com", "blogspot.com",
  "myshopify.com", "wixsite.com", "webflow.io", "framer.website", "framer.app", "carrd.co", "substack.com",
  "notion.site", "replit.app", "glitch.me", "surge.sh", "railway.app", "up.railway.app", "lovable.app", "bolt.new",
]);

const IP = /^(\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])$/i;

/** The registrable domain of a host: www.stripe.com -> stripe.com, a.b.co.uk -> b.co.uk. */
export function siteOf(host) {
  const h = String(host || "").toLowerCase().replace(/\.$/, "");
  if (!h || IP.test(h) || !h.includes(".")) return h;
  const labels = h.split(".");
  for (let n = Math.min(3, labels.length - 1); n >= 2; n--) {
    if (MULTI.has(labels.slice(-n).join("."))) return labels.slice(-(n + 1)).join(".");
  }
  return labels.slice(-2).join(".");
}

/**
 * The access a scan of `url` needs, or null for a URL AAI Lens doesn't scan.
 * `origins` goes to chrome.permissions.contains / request as is.
 */
export function siteAccess(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  const host = u.hostname.toLowerCase();
  const domain = siteOf(host);
  const hosts = IP.test(host) || !domain.includes(".") ? [host] : [...new Set([host, `*.${domain}`])];
  const origins = hosts.flatMap((h) => [`https://${h}/*`, `http://${h}/*`]);
  return { host, domain, label: domain.replace(/^\[|\]$/g, ""), origins };
}
