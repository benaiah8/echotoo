/**
 * Phase 3D.2 — homepage SEO single source + support description cleanup.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Paths } from "../router/Paths";
import {
  HOME_CANONICAL_URL,
  HOME_DESCRIPTION,
  HOME_TITLE,
  SUPPORT_ECHOTOO_DESCRIPTION,
  resolvePublicSeo,
} from "./siteSeo";
import {
  LANDING_SEO_DESCRIPTION,
  LANDING_SEO_TITLE,
} from "./landingMarketingContent";
import { buildMarketingLandingHtmlDocument } from "./buildMarketingHtml";
import {
  PUBLIC_PRERENDER_ROUTES,
  buildPublicRouteHtmlDocument,
} from "./publicPagePrerender";

const root = process.cwd();

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

const assets = { styleTags: [] as string[], moduleScriptTags: [] as string[] };

describe("Phase 3D.2 SEO metadata cleanup", () => {
  it("homepage title/description come from shared marketing SEO", () => {
    const copy = JSON.parse(read("src/lib/landingMarketingCopy.json")) as {
      seo: { title: string; description: string; canonical: string };
    };
    expect(HOME_TITLE).toBe(copy.seo.title);
    expect(HOME_DESCRIPTION).toBe(copy.seo.description);
    expect(LANDING_SEO_TITLE).toBe(copy.seo.title);
    expect(LANDING_SEO_DESCRIPTION).toBe(copy.seo.description);
    expect(HOME_TITLE).toBe(
      "EchoToo — Meet New People, Find Events & Make Plans"
    );
    expect(HOME_DESCRIPTION).toContain("Duo");
    expect(HOME_DESCRIPTION).toContain("Group Up");
    expect(HOME_DESCRIPTION).toContain("Open Plans");

    const siteSeo = read("src/lib/siteSeo.ts");
    expect(siteSeo).toContain('from "./landingMarketingCopy.json"');
    expect(siteSeo).not.toContain(
      'export const HOME_TITLE =\n  "EchoToo — Meet New People'
    );
  });

  it("React resolvePublicSeo and marketing prerender share homepage metadata", () => {
    const seo = resolvePublicSeo("/");
    expect(seo.title).toBe(HOME_TITLE);
    expect(seo.description).toBe(HOME_DESCRIPTION);
    expect(seo.canonicalUrl).toBe(HOME_CANONICAL_URL);
    expect(seo.robots).toBe("index,follow");

    const landing = buildMarketingLandingHtmlDocument(assets);
    expect(landing).toContain(
      `<title>${HOME_TITLE.replace(/&/g, "&amp;")}</title>`
    );
    expect(landing).toContain(HOME_DESCRIPTION);
    expect(landing).toContain(`href="${HOME_CANONICAL_URL}"`);
    expect(landing).toContain('name="robots" content="index,follow"');
    expect(landing).toContain('id="top"');
    expect(landing).toContain('id="faq"');
    expect(landing).toContain('id="about"');
  });

  it("support-echotoo description is page-accurate; title/canonical unchanged", () => {
    const seo = resolvePublicSeo(Paths.supportEchoToo);
    expect(seo.title).toBe("Support EchoToo | EchoToo");
    expect(seo.description).toBe(SUPPORT_ECHOTOO_DESCRIPTION);
    expect(seo.description).not.toBe("Help EchoToo connect more people.");
    expect(seo.description).toContain("Ethiopia");
    expect(seo.description).toContain("Grey");
    expect(seo.canonicalUrl).toBe("https://www.echotoo.com/support-echotoo");
    expect(seo.robots).toBe("index,follow");

    const route = PUBLIC_PRERENDER_ROUTES.find(
      (r) => r.path === Paths.supportEchoToo
    )!;
    const html = buildPublicRouteHtmlDocument(route, assets);
    expect(html).toContain(SUPPORT_ECHOTOO_DESCRIPTION);
    expect(html).toContain(`href="${seo.canonicalUrl}"`);
    expect(html).toContain("Support EchoToo");
    // Visible page tagline stays (UI unchanged); meta description is updated.
    expect(html).toContain("Help EchoToo connect more people.");
  });

  it("other public metadata and SPA noindex remain stable", () => {
    expect(resolvePublicSeo(Paths.links).description).toContain(
      "Find your people"
    );
    expect(resolvePublicSeo(Paths.privacy).title).toBe(
      "Privacy Policy | EchoToo"
    );
    expect(resolvePublicSeo("/app").robots).toBe("noindex,nofollow");
    expect(resolvePublicSeo("/app").canonicalUrl).toBe("");

    const spa = read("index.html");
    expect(spa).toContain('name="robots" content="noindex,nofollow"');
    expect(spa).not.toContain('rel="canonical"');
  });
});
