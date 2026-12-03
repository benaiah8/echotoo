/**
 * Phase 2B.1b — mobile website entry via WelcomeModal; floating control desktop-only.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 2B.1b consolidate mobile website access", () => {
  const welcome = read("src/components/ui/WelcomeModal.tsx");
  const control = read("src/components/WebViewWebsiteControl.tsx");
  const owl = read("src/components/BottomTabPeekOwl.tsx");
  const bottomTab = read("src/components/BottomTab.tsx");
  const home = read("src/pages/HomePage.tsx");

  it("1. mobile web View Website appears in WelcomeModal", () => {
    expect(welcome).toContain('data-echotoo-welcome-view-website="true"');
    expect(welcome).toContain("View Website");
    expect(welcome).toContain("showMobileWebWebsiteCta");
    expect(welcome).toContain("DESKTOP_BREAKPOINT");
    expect(welcome).toContain("handleViewWebsiteClick");
  });

  it("2. native WelcomeModal does not show website action (gated)", () => {
    expect(welcome).toContain("isNativeApp()");
    expect(welcome).toContain("useShowMobileWebWebsiteCta");
    // Native forces show=false
    expect(welcome).toMatch(/if \(isNativeApp\(\)\) \{\s*setShow\(false\)/);
  });

  it("3. desktop floating View Website remains available", () => {
    expect(control).toContain('data-echotoo-view-website-placement="desktop-top"');
    expect(control).toContain("View Website");
    expect(control).toContain("markWebWebsiteIntent()");
    expect(control).toContain("to={Paths.home}");
  });

  it("4. mobile floating control is hidden", () => {
    expect(control).toContain("if (!isDesktop) return null");
    expect(control).not.toContain("mobile-above-tab");
    expect(control).not.toContain("MOBILE_VIEW_WEBSITE_BOTTOM");
  });

  it("5. website intent is marked before navigation", () => {
    expect(welcome).toContain("markWebWebsiteIntent()");
    const markAt = welcome.indexOf("markWebWebsiteIntent()");
    const navAt = welcome.indexOf("navigate(Paths.home)", markAt);
    expect(markAt).toBeGreaterThan(-1);
    expect(navAt).toBeGreaterThan(markAt);
  });

  it("6. logged-out View Website does not open authentication", () => {
    // Auth-on-close only for source === "x"; View Website closes as got-it.
    expect(home).toContain('source !== "x"');
    const markAt = welcome.indexOf("markWebWebsiteIntent()");
    const closeAt = welcome.indexOf('onClose("got-it")', markAt);
    const navAt = welcome.indexOf("navigate(Paths.home)", markAt);
    expect(closeAt).toBeGreaterThan(markAt);
    expect(navAt).toBeGreaterThan(closeAt);
    // No auth-triggering "x" close in the View Website path between mark and navigate.
    const viewPath = welcome.slice(markAt, navAt + "navigate(Paths.home)".length);
    expect(viewPath).not.toContain('onClose("x")');
  });

  it("7. existing WelcomeModal links remain unchanged", () => {
    expect(welcome).toContain("DESKTOP_POLICY_NAV");
    expect(welcome).toContain("getFeedbackMailto");
    expect(welcome).toContain("SUPPORT_EMAIL");
    expect(welcome).toContain("APP_STORE_URL");
    expect(welcome).toContain("PLAY_STORE_URL");
    expect(welcome).toContain("Got it");
  });

  it("8. browser Back / website-app switching contracts preserved", () => {
    expect(welcome).toContain("navigate(Paths.home)");
    expect(control).toContain("markWebWebsiteIntent()");
    const routing = read("src/lib/webAppRouting.ts");
    expect(routing).toContain("markWebWebsiteIntent");
    expect(routing).toContain("shouldMobileWebAutoEnterAppFromLanding");
  });

  it("9. BottomTab and owl untouched by this phase", () => {
    expect(owl).toMatch(/CLIP_OVERLAP_INTO_PILL_PX\s*=\s*3\b/);
    expect(control).not.toContain("BottomTab");
    expect(welcome).not.toContain("BottomTab");
    expect(bottomTab).not.toContain("View Website");
  });

  it("10. no Performance / Video / Messaging surface edits in WelcomeModal", () => {
    expect(welcome).not.toContain("ProgressiveFeed");
    expect(welcome).not.toContain("publishedListVideo");
    expect(welcome).not.toContain("navHarness");
  });
});
