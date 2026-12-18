/**
 * Phase 3C.1 — shared eight-section homepage content foundation.
 * Does not require React/prerender wiring yet.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LANDING_AUDIENCES,
  LANDING_FAQ,
  LANDING_FEATURES,
  LANDING_H1,
  LANDING_HOMEPAGE_FAQ,
  LANDING_HOMEPAGE_NAV,
  LANDING_HOMEPAGE_SECTION_IDS,
  LANDING_HOMEPAGE_SECTIONS,
  LANDING_HOMEPAGE_VERSION,
  LANDING_NAV,
  LANDING_OPEN_WEB_APP_LABEL,
  SUPPORT_EMAIL,
  getLandingHomepageSection,
  resolveLandingHomepageCtaHref,
} from "./landingMarketingContent";
import { PUBLIC_LINKS } from "./publicLinks";
import { Paths } from "../router/Paths";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

const PUBLIC_PATHS = new Set<string>([
  Paths.support,
  Paths.privacy,
  Paths.terms,
  Paths.communityGuidelines,
  Paths.safety,
  Paths.links,
  Paths.home,
  "/app",
]);

describe("Phase 3C.1 homepage content foundation", () => {
  it("defines exactly eight unique approved section IDs in order", () => {
    expect(LANDING_HOMEPAGE_VERSION).toBe(1);
    expect(LANDING_HOMEPAGE_SECTION_IDS).toEqual([
      "top",
      "discover",
      "people",
      "plans",
      "who",
      "download",
      "faq",
      "about",
    ]);
    expect(LANDING_HOMEPAGE_SECTIONS).toHaveLength(8);
    const ids = LANDING_HOMEPAGE_SECTIONS.map((s) => s.id);
    expect(ids).toEqual([...LANDING_HOMEPAGE_SECTION_IDS]);
    expect(new Set(ids).size).toBe(8);
  });

  it("exposes approved headings and factual product language", () => {
    expect(LANDING_H1).toBe(
      "Find things to do. Find people to do them with."
    );
    const top = getLandingHomepageSection("top");
    expect(top?.usesSiteH1).toBe(true);
    expect(top?.support).toMatch(/Discover events, places, and activities/i);
    expect(top?.listItems).toEqual([]);
    expect(top?.ctas.find((c) => c.id === "open-web-app")?.label).toBe(
      "Explore EchoToo"
    );

    const discover = getLandingHomepageSection("discover");
    expect(discover?.heading).toMatch(/Life outside|Discover/i);
    expect(discover?.support).toMatch(/life outside|home feed|going out/i);
    expect(discover?.blocks.map((b) => b.id).sort()).toEqual([
      "events",
      "posts",
    ]);

    const people = getLandingHomepageSection("people");
    expect(people?.heading).toBe("Find your people");
    const duo = people?.blocks.find((b) => b.id === "duo");
    expect(duo?.body).toMatch(/request to connect/i);
    expect(duo?.body).toMatch(/not confirmed attendance,\s*automatic matching/i);
    expect(duo?.body).not.toMatch(/\bis a match\b/i);
    expect(people?.blocks.map((b) => b.id)).toEqual([
      "duo",
      "group-up",
      "open-plans",
    ]);

    const plans = getLandingHomepageSection("plans");
    expect(plans?.heading).toBe("From interest to real plans");
    expect(plans?.support).toMatch(/Showing up is always your choice/i);
    expect(plans?.blocks.some((b) => b.id === "messaging")).toBe(true);

    const who = getLandingHomepageSection("who");
    expect(who?.listItems.length).toBeGreaterThanOrEqual(6);

    const download = getLandingHomepageSection("download");
    expect(download?.heading).toBe("Start exploring");

    const about = getLandingHomepageSection("about");
    expect(about?.heading).toBe("About, safety and contact");
    expect(about?.blocks.some((b) => b.id === "safety-note")).toBe(true);
  });

  it("keeps CTA destinations valid and store/support refs resolvable", () => {
    const allCtas = LANDING_HOMEPAGE_SECTIONS.flatMap((s) => s.ctas);
    expect(allCtas.length).toBeGreaterThan(0);

    for (const cta of allCtas) {
      expect(cta.id.length).toBeGreaterThan(0);
      expect(cta.label.length).toBeGreaterThan(0);
      expect(Boolean(cta.href) || Boolean(cta.hrefRef)).toBe(true);

      const resolved = resolveLandingHomepageCtaHref(cta);
      expect(resolved.length).toBeGreaterThan(0);

      if (cta.hrefRef === "appStore") {
        expect(resolved).toBe(PUBLIC_LINKS.appStore);
      } else if (cta.hrefRef === "playStore") {
        expect(resolved === PUBLIC_LINKS.playStore || resolved === "").toBe(
          true
        );
      } else if (cta.hrefRef?.startsWith("mailto")) {
        expect(resolved.startsWith("mailto:")).toBe(true);
        expect(resolved).toContain(SUPPORT_EMAIL);
      } else if (cta.href?.startsWith("#")) {
        expect(cta.href).toMatch(/^#[a-z0-9-]+$/i);
      } else if (cta.href?.startsWith("/")) {
        expect(
          PUBLIC_PATHS.has(cta.href) || cta.href === "/app"
        ).toBe(true);
      }
    }

    expect(SUPPORT_EMAIL).toBe("support@echotoo.com");
    expect(LANDING_OPEN_WEB_APP_LABEL).toBe("Explore EchoToo");
  });

  it("homepage nav anchors match section IDs", () => {
    expect(LANDING_HOMEPAGE_NAV.length).toBeGreaterThanOrEqual(5);
    for (const item of LANDING_HOMEPAGE_NAV) {
      expect(item.href.startsWith("#")).toBe(true);
      const id = item.href.slice(1);
      expect(LANDING_HOMEPAGE_SECTION_IDS).toContain(id);
    }
    // Current live nav remains separate for backward compatibility.
    expect(LANDING_NAV.some((n) => n.href === "#features")).toBe(true);
    expect(LANDING_HOMEPAGE_NAV.some((n) => n.href === "#discover")).toBe(
      true
    );
  });

  it("homepage FAQ is accurate and distinct from dating/match guarantees", () => {
    expect(LANDING_HOMEPAGE_FAQ.length).toBeGreaterThanOrEqual(8);
    const dating = LANDING_HOMEPAGE_FAQ.find((f) => f.q.includes("dating"));
    expect(dating?.a).toMatch(/not exclusively a dating app/i);
    expect(dating?.a).not.toMatch(/guaranteed/i);

    const duo = LANDING_HOMEPAGE_FAQ.find((f) => f.q.includes("Duo"));
    expect(duo?.a).toMatch(/connection request/i);
    expect(duo?.a).toMatch(/not automatic matching/i);
    expect(duo?.a).not.toMatch(/\byou(?:'re| are) matched\b/i);

    const meet = LANDING_HOMEPAGE_FAQ.find((f) =>
      f.q.toLowerCase().includes("meet people")
    );
    expect(meet?.a).toMatch(/Interest is not a confirmed outing/i);

    expect(
      LANDING_HOMEPAGE_FAQ.some((f) => f.q.includes("Group Up"))
    ).toBe(true);
    expect(
      LANDING_HOMEPAGE_FAQ.some((f) => f.q.includes("Open Plans"))
    ).toBe(true);
  });

  it("preserves existing consumer exports used by React and prerender", () => {
    expect(LANDING_FEATURES.some((f) => f.title === "Events")).toBe(true);
    expect(LANDING_FEATURES.some((f) => f.title === "Posts")).toBe(true);
    expect(LANDING_AUDIENCES.length).toBeGreaterThanOrEqual(6);
    expect(LANDING_FAQ.some((f) => f.q.includes("What is EchoToo?"))).toBe(
      true
    );

    const content = read("src/lib/landingMarketingContent.ts");
    expect(content).toContain("export const LANDING_H1");
    expect(content).toContain("export const LANDING_FAQ");
    expect(content).toContain("export const LANDING_NAV");
    expect(content).toContain("export const LANDING_HOMEPAGE_SECTIONS");

    const view = read("src/pages/landing/MarketingLandingView.tsx");
    expect(view).toContain("LANDING_HOMEPAGE_SECTIONS");
    expect(view).toContain("LANDING_HOMEPAGE_NAV");

    const prerender = read("src/lib/buildMarketingHtml.ts");
    expect(prerender).toContain("landingMarketingCopy.json");
    expect(prerender).toContain("homepage.sections");
  });

  it("does not invent stats, testimonials, or false locality claims in homepage copy", () => {
    const blob = JSON.stringify(LANDING_HOMEPAGE_SECTIONS);
    expect(blob).not.toMatch(/\d+%\s*(of\s+)?users/i);
    expect(blob).not.toMatch(/testimonial/i);
    expect(blob).not.toMatch(/in every city/i);
    expect(blob).not.toMatch(/guaranteed match/i);
  });
});
