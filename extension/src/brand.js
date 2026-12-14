/**
 * One source of truth for the product's identity.
 *
 * "AAI Lens" is a working name. Renaming the product means editing this file and
 * manifest.json; nothing else hardcodes the name.
 */
export const BRAND = {
  name: "AAI Lens",
  version: "0.4.0",
  tagline: "SEO meta and the AAI score of any page, in one click.",
  /** Where "learn more / fix it" goes. */
  aaiHome: "https://gtmagentcy.com/aai/",
  /** The open spec and lint the AAI score is ported from. */
  aaiRepo: "https://github.com/gtmagentcy/aai",
  /**
   * How the extension identifies itself on its own requests. It runs the AAI lint,
   * so it says so, and it never impersonates a vendor's crawler.
   */
  agentUA: "aai-lint/0.4 (+https://github.com/gtmagentcy/aai) aai-lens/0.4",
};
