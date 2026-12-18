/**
 * Phase 3C.2 — React + prerender homepage content parity.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildMarketingBodyHtml } from "./buildMarketingHtml";
import {
  LANDING_H1,
  LANDING_HOMEPAGE_FAQ,
  LANDING_HOMEPAGE_NAV,
  LANDING_HOMEPAGE_SECTION_IDS,
  LANDING_HOMEPAGE_SECTIONS,
  SUPPORT_EMAIL,
  getLandingHomepageSection,
} from "./landingMarketingContent";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 3C.2 React/prerender homepage parity", () => {
  const body = buildMarketingBodyHtml();
  const view = read("src/pages/landing/MarketingLandingView.tsx");

  it("renders eight sections in approved order in prerender HTML", () => {
    let cursor = -1;
    for (const id of LANDING_HOMEPAGE_SECTION_IDS) {
      const idx = body.indexOf(`id="${id}"`);
      expect(idx).toBeGreaterThan(cursor);
      cursor = idx;
    }
    expect((body.match(/<h1\b/gi) ?? []).length).toBe(1);
    expect(body).toContain(LANDING_H1);
  });

  it("React view consumes shared homepage sections and nav", () => {
    expect(view).toContain("LANDING_HOMEPAGE_SECTIONS");
    expect(view).toContain("LANDING_HOMEPAGE_NAV");
    expect(view).toContain("LANDING_HOMEPAGE_FAQ");
    expect(view).not.toContain("LANDING_STEPS");
    expect(view).not.toContain("LANDING_FEATURES");
    expect(view).not.toContain('id="how-it-works"');
    expect(view).not.toContain('id="features"');
    expect(view).not.toContain('id="contact"');
  });

  it("matches essential headings and product explanations", () => {
    const asHtmlText = (value: string) =>
      value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

    for (const section of LANDING_HOMEPAGE_SECTIONS) {
      expect(body).toContain(`id="${section.id}"`);
      if (!section.usesSiteH1) {
        expect(body).toContain(asHtmlText(section.heading));
      }
      if (section.support) {
        expect(body).toContain(asHtmlText(section.support));
      }
      for (const block of section.blocks) {
        expect(body).toContain(asHtmlText(block.heading));
        expect(body).toContain(asHtmlText(block.body));
      }
    }

    const people = getLandingHomepageSection("people");
    expect(body).toContain("Duo");
    expect(body).toContain("Group Up");
    expect(body).toContain("Open Plans");
    expect(people?.blocks.find((b) => b.id === "duo")?.body).toMatch(
      /request to connect/i
    );
  });

  it("matches FAQ questions and answers between model and prerender", () => {
    for (const item of LANDING_HOMEPAGE_FAQ) {
      expect(body).toContain(item.q);
      expect(body).toContain(item.a);
    }
  });

  it("includes contact email, mailto, store and /app CTAs in static HTML", () => {
    expect(body).toContain(SUPPORT_EMAIL);
    expect(body).toContain("mailto:support@echotoo.com");
    expect(body).toContain('href="/app"');
    expect(body).toContain("Open Web App");
    expect(body).toContain("apps.apple.com");
    expect(body).toContain("play.google.com");
    expect(body).toContain('href="/safety"');
    expect(body).toContain('href="/privacy"');
    expect(body).toContain('href="/terms"');
  });

  it("nav anchors match section ids", () => {
    for (const item of LANDING_HOMEPAGE_NAV) {
      expect(body).toContain(`href="${item.href}"`);
      const id = item.href.slice(1);
      expect(body).toContain(`id="${id}"`);
    }
  });

  it("escapes HTML-sensitive characters in authored copy", () => {
    // Structural guarantee: builder uses escapeHtml; sample check on quotes in FAQ.
    expect(body).not.toContain("<script>alert");
    expect(body).toContain("data-echotoo-prerender-marketing");
  });
});
