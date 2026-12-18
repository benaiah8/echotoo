/**
 * Phase 2D.1 — native-safe marketing HTML prerender for web `/`.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MARKETING_HTML_FILENAME,
  buildMarketingBodyHtml,
  buildMarketingLandingHtmlDocument,
} from "./buildMarketingHtml";
import {
  HOME_CANONICAL_URL,
  HOME_DESCRIPTION,
  HOME_TITLE,
  SITE_SHARE_IMAGE_URL,
} from "./siteSeo";
import {
  LANDING_H1,
  LANDING_HOMEPAGE_FAQ,
  getLandingHomepageSection,
} from "./landingMarketingContent";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Phase 2D.1 native-safe marketing HTML", () => {
  const body = buildMarketingBodyHtml();
  const doc = buildMarketingLandingHtmlDocument({
    styleTags: [],
    moduleScriptTags: [
      '<script type="module" src="/assets/index-test.js"></script>',
    ],
  });

  it("1. generated marketing HTML contains meaningful copy without JS", () => {
    expect(body).toContain(LANDING_H1);
    const about = getLandingHomepageSection("about");
    expect(about?.support).toBeTruthy();
    expect(body).toContain(about!.support);
    expect(body).toContain("data-echotoo-prerender-marketing");
    expect(doc).toContain(LANDING_H1);
    expect(doc).toContain('id="root"');
  });

  it("2. only one H1 exists", () => {
    const matches = body.match(/<h1\b/gi) ?? [];
    expect(matches).toHaveLength(1);
  });

  it("3. Discover, Duo, Group Up, Open Plans and FAQs are represented", () => {
    expect(body).toContain("Discover");
    expect(body).toContain("Duo");
    expect(body).toContain("Group Up");
    expect(body).toContain("Open Plans");
    expect(body).toContain("Events");
    expect(body).toContain("Posts");
    expect(body).toContain("Comments &amp; messaging");
    expect(body).toContain('id="discover"');
    expect(body).toContain('id="people"');
    expect(body).toContain('id="plans"');
    expect(body).toContain("support@echotoo.com");
    for (const item of LANDING_HOMEPAGE_FAQ) {
      expect(body).toContain(item.q);
    }
  });

  it("4. homepage canonical and robots metadata are correct", () => {
    expect(doc).toContain(
      `<title>${HOME_TITLE.replace(/&/g, "&amp;")}</title>`
    );
    expect(doc).toContain(HOME_DESCRIPTION);
    expect(doc).toContain(`href="${HOME_CANONICAL_URL}"`);
    expect(doc).toContain('name="robots" content="index,follow"');
    expect(doc).toContain(SITE_SHARE_IMAGE_URL);
  });

  it("5. shared SPA index does not advertise incorrect homepage canonical", () => {
    const spa = read("index.html");
    expect(spa).toContain('name="robots" content="noindex,nofollow"');
    expect(spa).not.toContain('rel="canonical"');
    expect(spa).not.toContain(`href="${HOME_CANONICAL_URL}"`);
    expect(spa).not.toContain('property="og:url"');
    expect(spa).not.toContain('type="application/ld+json"');
    expect(spa).toContain('id="root"');
  });

  it("6. /app, auth and shared-post routes retain the SPA shell (vercel)", () => {
    const vercel = JSON.parse(read("vercel.json")) as {
      rewrites?: Array<{ source: string; destination: string }>;
    };
    const rewrites = vercel.rewrites ?? [];
    expect(rewrites.find((r) => r.source === "/")?.destination).toBe(
      "/landing.html"
    );
    expect(
      rewrites.find((r) => r.source === "/auth/callback")?.destination
    ).toBe("/index.html");
    const spaCatchAll = rewrites.find((r) => r.source.includes("(?!.*"));
    expect(spaCatchAll?.destination).toBe("/index.html");
    expect(spaCatchAll?.destination).not.toBe("/landing.html");
  });

  it("7. native Capacitor still uses index.html", () => {
    const cap = read("capacitor.config.ts");
    expect(cap).toContain('webDir: "dist"');
    expect(cap).not.toContain("landing.html");
    expect(read("vite.config.ts")).toContain(
      "echotoo-generate-marketing-landing-html"
    );
  });

  it("8. existing JSON-LD remains valid", () => {
    const match = doc.match(
      /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/
    );
    expect(match?.[1]).toBeTruthy();
    const parsed = JSON.parse(match![1]!) as Array<Record<string, unknown>>;
    expect(parsed.map((n) => n["@type"])).toEqual([
      "Organization",
      "WebSite",
      "SoftwareApplication",
    ]);
    expect(JSON.stringify(parsed)).not.toContain("aggregateRating");
    expect(JSON.stringify(parsed)).not.toContain("DatingService");
  });

  it("9. robots, sitemap and association files remain intact", () => {
    expect(existsSync(join(root, "public/robots.txt"))).toBe(true);
    expect(existsSync(join(root, "public/sitemap.xml"))).toBe(true);
    expect(
      existsSync(join(root, "public/.well-known/assetlinks.json"))
    ).toBe(true);
    expect(
      existsSync(join(root, "public/.well-known/apple-app-site-association"))
    ).toBe(true);
    expect(read("public/sitemap.xml")).toContain("https://www.echotoo.com/");
  });

  it("10. Open Web App and website-intent routing remain intact (3E marketing-first)", () => {
    expect(body).toContain('href="/app"');
    expect(body).toContain("Open Web App");
    const welcome = read("src/components/ui/WelcomeModal.tsx");
    expect(welcome).toContain("markWebWebsiteIntent");
    expect(welcome).toContain("showMobileWebWebsiteCta");
    const routing = read("src/lib/webAppRouting.ts");
    expect(routing).toContain("shouldMobileWebAutoEnterAppFromLanding");
    expect(routing).toContain("return false");
    expect(routing).toContain('WEB_APP_HOME_PATH = "/app"');
    const landing = read("src/pages/LandingPage.tsx");
    expect(landing).not.toContain("navigate(");
    expect(MARKETING_HTML_FILENAME).toBe("landing.html");
  });
});
