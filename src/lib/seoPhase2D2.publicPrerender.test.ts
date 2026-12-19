/**
 * Phase 2D.2 — public sitemap page static prerender.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  PUBLIC_PRERENDER_ROUTES,
  buildPublicRouteHtmlDocument,
} from "./publicPagePrerender";
import { buildMarketingLandingHtmlDocument } from "./buildMarketingHtml";
import { HOME_CANONICAL_URL, resolvePublicSeo } from "./siteSeo";
import { PUBLIC_LINKS, PUBLIC_LINKS_PAGE } from "./publicLinks";
import {
  GREY_RECEIVING_DETAILS,
  SUPPORT_ECHOTOO,
} from "./supportEchoToo";
import { Paths } from "../router/Paths";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const assets = { styleTags: [] as string[], moduleScriptTags: [] as string[] };

describe("Phase 2D.2 public pages static prerender", () => {
  it("1. every approved public route produces HTML", () => {
    expect(PUBLIC_PRERENDER_ROUTES.map((r) => r.path)).toEqual([
      Paths.links,
      Paths.supportEchoToo,
      Paths.privacy,
      Paths.terms,
      Paths.communityGuidelines,
      Paths.childSafety,
      Paths.reporting,
      Paths.support,
      Paths.safety,
      Paths.deleteAccount,
    ]);
    for (const route of PUBLIC_PRERENDER_ROUTES) {
      const html = buildPublicRouteHtmlDocument(route, assets);
      expect(html.length).toBeGreaterThan(200);
      expect(route.outputRelPath).toBe(
        `${route.path.replace(/^\//, "")}/index.html`
      );
    }
  });

  it("2. generated HTML contains meaningful content without JS", () => {
    const privacy = buildPublicRouteHtmlDocument(
      PUBLIC_PRERENDER_ROUTES.find((r) => r.path === Paths.privacy)!,
      assets
    );
    expect(privacy).toContain("Last updated: December 18, 2026");
    expect(privacy).toContain("Privacy Policy");
    expect(privacy).toContain("Information We Collect");
    expect(privacy).toContain("Location and Discovery");
    expect(privacy).toContain("does not display advertisements");

    const links = buildPublicRouteHtmlDocument(
      PUBLIC_PRERENDER_ROUTES.find((r) => r.path === Paths.links)!,
      assets
    );
    expect(links).toContain("Find plans. Find people.");
    expect(links).toContain(PUBLIC_LINKS.playStore);
  });

  it("3. legal pages use authoritative shared document exports", () => {
    expect(read("src/pages/policy/PrivacyPage.tsx")).toContain(
      "export function PrivacyPolicyDocument"
    );
    expect(read("src/pages/policy/TermsPage.tsx")).toContain(
      "export function TermsPolicyDocument"
    );
    expect(read("src/lib/publicPagePrerender.tsx")).toContain(
      "PrivacyPolicyDocument"
    );
    expect(read("src/lib/publicPagePrerender.tsx")).toContain(
      'variant: "web"'
    );
  });

  it("4. titles, descriptions and canonical URLs are correct", () => {
    for (const route of PUBLIC_PRERENDER_ROUTES) {
      const expected = resolvePublicSeo(route.path);
      const html = buildPublicRouteHtmlDocument(route, assets);
      expect(html).toContain(`<title>${expected.title.replace(/&/g, "&amp;")}</title>`);
      expect(html).toContain(expected.description);
      expect(html).toContain(`href="${expected.canonicalUrl}"`);
      expect(html).toContain('name="robots" content="index,follow"');
    }
  });

  it("5. each page contains exactly one H1", () => {
    for (const route of PUBLIC_PRERENDER_ROUTES) {
      const html = buildPublicRouteHtmlDocument(route, assets);
      const matches = html.match(/<h1\b/gi) ?? [];
      expect(matches, route.path).toHaveLength(1);
    }
  });

  it("6. generated pages do not inherit homepage JSON-LD", () => {
    for (const route of PUBLIC_PRERENDER_ROUTES) {
      const html = buildPublicRouteHtmlDocument(route, assets);
      expect(html).not.toContain("application/ld+json");
      expect(html).not.toContain("SoftwareApplication");
    }
    const landing = buildMarketingLandingHtmlDocument(assets);
    expect(landing).toContain("application/ld+json");
  });

  it("7. public links and support details match existing sources", () => {
    const links = buildPublicRouteHtmlDocument(
      PUBLIC_PRERENDER_ROUTES.find((r) => r.path === Paths.links)!,
      assets
    );
    expect(links).toContain(PUBLIC_LINKS.appStore);
    expect(links).toContain(PUBLIC_LINKS.instagram);
    expect(links).toContain(PUBLIC_LINKS.tiktok);
    expect(links).toContain("EchoToo");
    expect(PUBLIC_LINKS_PAGE.url).toContain("/links");

    const support = buildPublicRouteHtmlDocument(
      PUBLIC_PRERENDER_ROUTES.find((r) => r.path === Paths.supportEchoToo)!,
      assets
    );
    expect(support).toContain(SUPPORT_ECHOTOO.ethiopia.bank);
    expect(support).toContain(SUPPORT_ECHOTOO.ethiopia.accountNumber);
    expect(support).toContain(GREY_RECEIVING_DETAILS.accountNumber);
    expect(support).toContain(GREY_RECEIVING_DETAILS.achRouting);
  });

  it("8. SPA index remains noindex without homepage canonical", () => {
    const spa = read("index.html");
    expect(spa).toContain('name="robots" content="noindex,nofollow"');
    expect(spa).not.toContain('rel="canonical"');
    expect(spa).not.toContain(`href="${HOME_CANONICAL_URL}"`);
  });

  it("9. native entry remains unchanged", () => {
    expect(read("capacitor.config.ts")).toContain('webDir: "dist"');
    expect(read("capacitor.config.ts")).not.toContain("landing.html");
    expect(read("capacitor.config.ts")).not.toContain("privacy/index.html");
  });

  it("10. /app, auth and shared-post routes continue serving SPA shell", () => {
    const vercel = JSON.parse(read("vercel.json")) as {
      rewrites: Array<{ source: string; destination: string }>;
    };
    expect(
      vercel.rewrites.find((r) => r.source === "/auth/callback")?.destination
    ).toBe("/index.html");
    const catchAll = vercel.rewrites.find((r) => r.source.includes("(?!.*"));
    expect(catchAll?.destination).toBe("/index.html");
    expect(vercel.rewrites.find((r) => r.source === "/app")).toBeUndefined();
  });

  it("11. homepage prerender still works", () => {
    const landing = buildMarketingLandingHtmlDocument(assets);
    expect(landing).toContain("data-echotoo-prerender-marketing");
    expect(landing).toContain(
      "Find things to do. Find people to do them with."
    );
    expect(landing).toContain(`href="${HOME_CANONICAL_URL}"`);
  });

  it("12. robots.txt and sitemap.xml remain correct", () => {
    expect(read("public/robots.txt")).toContain(
      "Sitemap: https://www.echotoo.com/sitemap.xml"
    );
    const sitemap = read("public/sitemap.xml");
    for (const route of PUBLIC_PRERENDER_ROUTES) {
      expect(sitemap).toContain(`https://www.echotoo.com${route.path}`);
    }
  });

  it("13. Android/iOS association files remain intact", () => {
    expect(
      existsSync(join(root, "public/.well-known/assetlinks.json"))
    ).toBe(true);
    expect(
      existsSync(join(root, "public/.well-known/apple-app-site-association"))
    ).toBe(true);
  });

  it("14. interactive public-page controls remain in React sources", () => {
    expect(read("src/pages/SupportEchoTooPage.tsx")).toContain(
      "CopyValueButton"
    );
    expect(read("src/pages/SupportEchoTooPage.tsx")).toContain(
      "navigator.clipboard"
    );
    expect(read("src/pages/LinksPage.tsx")).toContain("PUBLIC_LINKS");
    expect(read("src/components/BottomTabPeekOwl.tsx")).toMatch(
      /CLIP_OVERLAP_INTO_PILL_PX\s*=\s*3\b/
    );
  });
});
