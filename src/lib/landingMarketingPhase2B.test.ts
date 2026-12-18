/**
 * Phase 2B — premium marketing landing content & safety contracts.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  LANDING_FAQ,
  LANDING_FEATURES,
  LANDING_H1,
  LANDING_NAV,
  SUPPORT_EMAIL,
  getLandingGeneralMailto,
  getLandingInvestmentMailto,
  getLandingPartnershipMailto,
} from "./landingMarketingContent";
import { APP_STORE_URL, PLAY_STORE_URL } from "./storeLinks";
import { PUBLIC_LINKS } from "./publicLinks";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 2B marketing landing", () => {
  const view = read("src/pages/landing/MarketingLandingView.tsx");
  const css = read("src/pages/landing/landingMarketing.css");
  const entry = read("src/pages/LandingPage.tsx");
  const content = read("src/lib/landingMarketingContent.ts");

  it("1. marketing sections render (source anchors)", () => {
    expect(view).toContain("LANDING_HOMEPAGE_SECTIONS");
    expect(view).toContain("id={section.id}");
    expect(view).toContain('aria-label="Marketing"');
    expect(LANDING_NAV.length).toBeGreaterThanOrEqual(5);
  });

  it("2. Open Web App clears website intent and targets /app", () => {
    expect(view).toContain("clearWebWebsiteIntent()");
    expect(view).toContain("WEB_APP_HOME_PATH");
    expect(view).toContain("LANDING_OPEN_WEB_APP_LABEL");
    expect(entry).toContain("MarketingLandingView");
    expect(entry).not.toContain("shouldMobileWebAutoEnterAppFromLanding");
  });

  it("3. App Store / Google Play use verified store helpers", () => {
    expect(view).toContain("APP_STORE_URL");
    expect(view).toContain("PLAY_STORE_URL");
    expect(view).toContain("hasAppStoreUrl");
    expect(view).toContain("hasPlayStoreUrl");
    expect(APP_STORE_URL).toContain("apps.apple.com");
    expect(String(PLAY_STORE_URL)).toContain("play.google.com");
  });

  it("4. Phase 3E marketing-first: LandingPage has no mobile auto-enter redirect", () => {
    expect(entry).not.toContain("shouldMobileWebAutoEnterAppFromLanding");
    expect(entry).not.toContain("navigate(");
    expect(view).toContain("clearWebWebsiteIntent()");
  });

  it("5. semantic heading hierarchy — one H1, section H2s", () => {
    expect(view).toContain(`{LANDING_H1}`);
    expect(LANDING_H1).toBe(
      "Find things to do. Find people to do them with."
    );
    expect(view).toContain('id="landing-hero-heading"');
    expect(view).toContain("<h1");
    const h1Count = (view.match(/<h1[\s>]/g) || []).length;
    expect(h1Count).toBe(1);
    expect(view).toContain("headingId");
    expect(view).toContain("LANDING_HOMEPAGE_FAQ");
  });

  it("6. FAQ content accuracy (not dating-app claims)", () => {
    const dating = LANDING_FAQ.find((f) => f.q.includes("dating"));
    expect(dating?.a).toMatch(/not exclusively a dating app/i);
    expect(dating?.a).not.toMatch(/guaranteed dates/i);
    expect(LANDING_FAQ.some((f) => f.q.includes("Duo"))).toBe(true);
    expect(LANDING_FAQ.some((f) => f.q.includes("Group Up"))).toBe(true);
    expect(LANDING_FAQ.some((f) => f.q.includes("Open Plans"))).toBe(true);
    expect(LANDING_FEATURES.some((f) => f.title === "Events")).toBe(true);
    expect(LANDING_FEATURES.some((f) => f.title === "Posts")).toBe(true);
  });

  it("7. contact/investment CTAs use verified support email only", () => {
    expect(SUPPORT_EMAIL).toBe("support@echotoo.com");
    expect(getLandingGeneralMailto()).toContain("mailto:support@echotoo.com");
    expect(getLandingPartnershipMailto()).toContain("mailto:support@echotoo.com");
    expect(getLandingInvestmentMailto()).toContain("mailto:support@echotoo.com");
    expect(getLandingInvestmentMailto()).toContain("investment");
    expect(content).not.toContain("invest@");
    expect(content).not.toContain("hello@");
    expect(view).toContain("SUPPORT_EMAIL");
  });

  it("8. reduced-motion support", () => {
    expect(css).toContain("prefers-reduced-motion");
    expect(view).toContain("prefers-reduced-motion: reduce");
  });

  it("9. responsive layouts (nav + grids)", () => {
    expect(view).toContain("lg:grid-cols");
    expect(view).toContain("md:hidden");
    expect(view).toContain("landing-site-header-nav");
    expect(view).not.toContain("landing-paper-nav");
    expect(view).toContain("sm:grid-cols-2");
  });

  it("10. no interactive app mounting on landing", () => {
    expect(view).not.toContain("PersistentTabContainer");
    expect(view).not.toContain("HomePage");
    expect(view).not.toContain("ProgressiveFeed");
    expect(entry).not.toContain("PersistentTabContainer");
  });

  it("11. existing routing / deep-link behavior preserved (source)", () => {
    const router = read("src/router/AppRouter.tsx");
    const deepLink = read("src/lib/httpsContentDeepLink.ts");
    expect(router).toContain("<LandingPage />");
    expect(router).toContain("!showLanding");
    expect(deepLink).toContain("appHomePath()");
  });

  it("12. social + store destinations are verified public links", () => {
    expect(PUBLIC_LINKS.instagram).toContain("instagram.com/echotoo_app");
    expect(PUBLIC_LINKS.tiktok).toContain("tiktok.com/@echotoo_app");
    expect(view).toContain("LANDING_SOCIAL");
    expect(view).toContain("LANDING_HOMEPAGE_NAV");
  });
});

describe("Phase 2B.1a visual polish contracts", () => {
  const view = read("src/pages/landing/MarketingLandingView.tsx");
  const css = read("src/pages/landing/landingMarketing.css");

  it("13. header controls share 44px height; logo-only brand is labeled", () => {
    expect(css).toContain("--landing-control-h: 44px");
    expect(view).toContain("landing-btn landing-btn-primary");
    expect(view).toContain("landing-btn landing-btn-icon");
    expect(view).toContain("landing-header-actions");
    expect(view).toContain('aria-label={`${LANDING_BRAND} home`}');
    // Redundant nav wordmark removed (footer branding may remain).
    expect(view).not.toMatch(
      /aria-label=\{`\$\{LANDING_BRAND\} home`\}[\s\S]{0,400}<span[^>]*>\s*\{LANDING_BRAND\}/
    );
  });

  it("14. editorial hero uses real screenshot; download keeps phone frame", () => {
    expect(view).not.toContain("icon-512.webp");
    expect(view).toContain("landing-hero");
    expect(view).toContain("DeviceFrame");
    expect(view).toContain("/marketing/hero-home-feed.png");
    expect(view).not.toContain("HeroPaperPhones");
    expect(view).not.toContain("paper-sheet-cream");
    const phoneCount = (view.match(/<PhoneMockup/g) || []).length;
    expect(phoneCount).toBe(1); // download section only
    expect(css).toContain("min-width: 1024px");
    expect(css).toContain(".landing-poster");
  });

  it("15. button system + deeper background tokens", () => {
    expect(css).toContain(".landing-btn-primary");
    expect(css).toContain(".landing-btn-secondary");
    expect(css).toContain("--landing-charcoal");
    expect(css).toContain("landing-section-tone");
    expect(view).toContain("landing-cta-stack");
    expect(view).toContain("landing-store-row");
  });
});
