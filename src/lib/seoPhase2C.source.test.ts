/**
 * Phase 2C — technical SEO / AEO foundation regression coverage.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Paths } from "../router/Paths";
import {
  HOME_CANONICAL_URL,
  HOME_DESCRIPTION,
  HOME_TITLE,
  SITEMAP_PATHS,
  SITE_ORIGIN,
  SITE_SHARE_IMAGE_URL,
  buildSiteJsonLd,
  isIndexablePublicPath,
  resolvePublicSeo,
  shouldNoIndexPath,
  siteJsonLdScriptText,
} from "./siteSeo";
import { PUBLIC_LINKS } from "./publicLinks";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("Phase 2C technical SEO / AEO foundation", () => {
  it("1. homepage metadata accuracy (siteSeo reads marketing copy)", () => {
    const copy = JSON.parse(read("src/lib/landingMarketingCopy.json")) as {
      seo: {
        title: string;
        description: string;
        canonical: string;
        image: string;
        robots: string;
      };
    };
    // Phase 3D.2: HOME_* is sourced from landingMarketingCopy.json (identity, not drift).
    expect(copy.seo.title).toBe(HOME_TITLE);
    expect(copy.seo.description).toBe(HOME_DESCRIPTION);
    expect(copy.seo.canonical).toBe(HOME_CANONICAL_URL);
    expect(copy.seo.image).toBe(SITE_SHARE_IMAGE_URL);
    expect(copy.seo.robots).toBe("index,follow");
    expect(HOME_TITLE).toContain("EchoToo");
    expect(HOME_DESCRIPTION).toContain("Duo");
    expect(HOME_DESCRIPTION).toContain("Group Up");
    expect(HOME_DESCRIPTION).toContain("Open Plans");
  });

  it("2. no incorrect global canonical on unrelated public/app routes", () => {
    expect(resolvePublicSeo("/app").canonicalUrl).toBe("");
    expect(resolvePublicSeo("/app").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/auth/callback").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/messages").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/hangout/abc").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/experience/xyz").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/privacy").canonicalUrl).toBe(
      `${SITE_ORIGIN}/privacy`
    );
    expect(resolvePublicSeo("/links").canonicalUrl).toBe(
      `${SITE_ORIGIN}/links`
    );
    expect(shouldNoIndexPath("/app")).toBe(true);
    expect(isIndexablePublicPath("/")).toBe(true);
    expect(isIndexablePublicPath("/app")).toBe(false);
  });

  it("3. valid robots.txt", () => {
    const robots = read("public/robots.txt");
    expect(robots).toContain("User-agent: *");
    expect(robots).toContain("Allow: /");
    expect(robots).toContain("Disallow: /app");
    expect(robots).toContain("Disallow: /auth/");
    expect(robots).toContain("Disallow: /messages");
    expect(robots).toContain("Sitemap: https://www.echotoo.com/sitemap.xml");
    expect(robots).not.toContain("Disallow: /.well-known");
  });

  it("4. valid sitemap XML", () => {
    const xml = read("public/sitemap.xml");
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain(
      'xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"'
    );
    expect(xml).toContain("<urlset");
    expect(xml).toContain("</urlset>");
    expect(xml).not.toContain("/app");
    expect(xml).not.toContain("/auth/");
    expect(xml).not.toContain("/messages");
    expect(xml).not.toContain("/hangout/");
  });

  it("5. all sitemap routes exist as public Paths", () => {
    const xml = read("public/sitemap.xml");
    for (const path of SITEMAP_PATHS) {
      const loc =
        path === Paths.home
          ? "https://www.echotoo.com/"
          : `https://www.echotoo.com${path}`;
      expect(xml).toContain(`<loc>${loc}</loc>`);
    }
    const router = read("src/router/AppRouter.tsx");
    expect(router).toContain("Paths.privacy");
    expect(router).toContain("Paths.links");
    expect(router).toContain("Paths.supportEchoToo");
    expect(router).toContain("Paths.deleteAccount");
  });

  it("6. valid structured data (no fabricated claims)", async () => {
    const nodes = buildSiteJsonLd();
    expect(nodes).toHaveLength(3);
    const text = siteJsonLdScriptText();
    const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
    expect(parsed[0]["@type"]).toBe("Organization");
    expect(parsed[1]["@type"]).toBe("WebSite");
    expect(parsed[2]["@type"]).toBe("SoftwareApplication");
    expect(text).not.toContain("aggregateRating");
    expect(text).not.toContain("reviewCount");
    expect(text).not.toContain("DatingService");
    expect(text).not.toContain("award");
    expect(text).not.toContain('"price"');
    expect(text).toContain(PUBLIC_LINKS.instagram);
    expect(text).toContain(PUBLIC_LINKS.tiktok);
    expect(text).toContain(PUBLIC_LINKS.appStore);
    expect(text).toContain(PUBLIC_LINKS.playStore);

    // Homepage JSON-LD ships in generated landing.html (Phase 2D.1), not SPA shell.
    const { buildMarketingLandingHtmlDocument } = await import(
      "./buildMarketingHtml"
    );
    const marketing = buildMarketingLandingHtmlDocument({
      styleTags: [],
      moduleScriptTags: [],
    });
    const ldMatch = marketing.match(
      /<script type="application\/ld\+json">\s*([\s\S]*?)\s*<\/script>/
    );
    expect(ldMatch?.[1]).toBeTruthy();
    expect(() => JSON.parse(ldMatch![1]!)).not.toThrow();
  });

  it("7. no fabricated company/product details in SEO module", () => {
    const seo = read("src/lib/siteSeo.ts");
    expect(seo).not.toContain("aggregateRating");
    expect(seo).not.toContain("userCount");
    expect(seo).not.toContain("founder");
    expect(seo).not.toContain("streetAddress");
    expect(seo).not.toContain("FAQPage");
  });

  it("8. existing social/store links preserved", () => {
    expect(PUBLIC_LINKS.website).toBe("https://www.echotoo.com/");
    expect(PUBLIC_LINKS.appStore).toContain("apps.apple.com");
    expect(PUBLIC_LINKS.playStore).toContain("play.google.com");
    expect(PUBLIC_LINKS.instagram).toContain("instagram.com/echotoo_app");
    expect(PUBLIC_LINKS.tiktok).toContain("tiktok.com/@echotoo_app");
  });

  it("9. /app remains interactive Home wiring", () => {
    const routing = read("src/lib/webAppRouting.ts");
    expect(routing).toContain('WEB_APP_HOME_PATH = "/app"');
    expect(routing).toContain("appHomePath");
    const router = read("src/router/AppRouter.tsx");
    expect(router).toContain("Paths.webApp");
  });

  it("10. mobile/native route behavior + WelcomeModal website access unchanged", () => {
    expect(read("src/lib/webAppRouting.ts")).toContain(
      "shouldMobileWebAutoEnterAppFromLanding"
    );
    expect(read("src/components/ui/WelcomeModal.tsx")).toContain(
      "markWebWebsiteIntent"
    );
    expect(read("src/components/ui/WelcomeModal.tsx")).toContain(
      "showMobileWebWebsiteCta"
    );
  });

  it("11. shared links association paths remain intact", () => {
    expect(existsSync(join(root, "public/.well-known/assetlinks.json"))).toBe(
      true
    );
    expect(
      existsSync(join(root, "public/.well-known/apple-app-site-association"))
    ).toBe(true);
    const aasa = JSON.parse(
      read("public/.well-known/apple-app-site-association")
    ) as {
      applinks: { details: Array<{ paths: string[] }> };
    };
    expect(aasa.applinks.details[0].paths).toEqual([
      "/hangout/*",
      "/experience/*",
    ]);
  });

  it("12. association files + vercel static SEO headers / SPA extension skip", () => {
    const vercel = JSON.parse(read("vercel.json")) as {
      headers?: Array<{ source: string }>;
      rewrites?: Array<{ source: string; destination: string }>;
    };
    const sources = (vercel.headers ?? []).map((h) => h.source);
    expect(sources).toContain("/robots.txt");
    expect(sources).toContain("/sitemap.xml");
    expect(sources).toContain("/.well-known/assetlinks.json");
    const home = (vercel.rewrites ?? []).find((r) => r.source === "/");
    expect(home?.destination).toBe("/landing.html");
    const spa = (vercel.rewrites ?? []).find(
      (r) =>
        r.destination.includes("index.html") && r.source.includes("(?!.*")
    );
    expect(spa?.source).toContain("(?!.*\\.)");
  });

  it("13. SPA shell is conservative; PublicDocumentSeo + owl unchanged", () => {
    const html = read("index.html");
    expect(html).toContain('id="root"');
    expect(html).toContain('name="robots" content="noindex,nofollow"');
    expect(html).not.toContain('rel="canonical"');
    expect(html).not.toContain('type="application/ld+json"');
    expect(read("src/components/PublicDocumentSeo.tsx")).toContain(
      "applyDocumentSeo"
    );
    expect(read("src/App.tsx")).toContain("PublicDocumentSeo");
    expect(read("src/components/BottomTabPeekOwl.tsx")).toMatch(
      /CLIP_OVERLAP_INTO_PILL_PX\s*=\s*3\b/
    );
  });
});
