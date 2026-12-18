/**
 * Phase 2A.2 / 3E — marketing-first web entry + View Website intent utilities.
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("./storage/utils/capacitorDetection", () => ({
  isNativeApp: vi.fn(() => false),
}));

import { isNativeApp } from "./storage/utils/capacitorDetection";
import { DESKTOP_BREAKPOINT } from "./desktopLayoutDetection";
import {
  WEB_WEBSITE_INTENT_KEY,
  clearWebWebsiteIntent,
  hasWebWebsiteIntent,
  isDesktopWebViewport,
  markWebWebsiteIntent,
  shouldMobileWebAutoEnterAppFromLanding,
} from "./webAppRouting";

const mockedIsNativeApp = vi.mocked(isNativeApp);

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

beforeEach(() => {
  mockedIsNativeApp.mockReturnValue(false);
  clearWebWebsiteIntent();
  sessionStorage.clear();
});

afterEach(() => {
  mockedIsNativeApp.mockReturnValue(false);
  clearWebWebsiteIntent();
});

describe("Phase 3E marketing-first entry helpers", () => {
  it("1. desktop `/` stays landing (no auto-enter)", () => {
    expect(isDesktopWebViewport(DESKTOP_BREAKPOINT)).toBe(true);
    expect(isDesktopWebViewport(1200)).toBe(true);
    expect(shouldMobileWebAutoEnterAppFromLanding(1200)).toBe(false);
  });

  it("2. mobile `/` stays landing (no auto-enter)", () => {
    expect(isDesktopWebViewport(390)).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
    expect(hasWebWebsiteIntent()).toBe(false);
  });

  it("3. View Website intent utilities still work (session flag)", () => {
    markWebWebsiteIntent();
    expect(sessionStorage.getItem(WEB_WEBSITE_INTENT_KEY)).toBe("1");
    expect(hasWebWebsiteIntent()).toBe(true);
    // Auto-enter remains off regardless of intent (3E).
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
  });

  it("4. Open Web App can clear website intent without re-enabling auto-enter", () => {
    markWebWebsiteIntent();
    clearWebWebsiteIntent();
    expect(hasWebWebsiteIntent()).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
  });

  it("5. Back/Forward intent survives as session flag (not navigation state)", () => {
    markWebWebsiteIntent();
    expect(hasWebWebsiteIntent()).toBe(true);
    expect(shouldMobileWebAutoEnterAppFromLanding(414)).toBe(false);
  });

  it("6. desktop Open Web App / View Website wiring (source)", () => {
    const landing = read("src/pages/LandingPage.tsx");
    const marketing = read("src/pages/landing/MarketingLandingView.tsx");
    const control = read("src/components/WebViewWebsiteControl.tsx");
    expect(landing).toContain("MarketingLandingView");
    expect(landing).not.toContain("shouldMobileWebAutoEnterAppFromLanding");
    expect(landing).not.toContain("navigate(");
    expect(marketing).toContain("clearWebWebsiteIntent()");
    expect(marketing).toContain("LANDING_OPEN_WEB_APP_LABEL");
    expect(marketing).toContain("WEB_APP_HOME_PATH");
    expect(control).toContain("markWebWebsiteIntent()");
    expect(control).toContain("View Website");
    expect(control).toContain("to={Paths.home}");
  });

  it("7. native `/` never treated as web auto-enter", () => {
    mockedIsNativeApp.mockReturnValue(true);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
    expect(isDesktopWebViewport(1200)).toBe(false);
  });

  it("8–9. shared post / auth contracts unchanged (source)", () => {
    const deepLink = read("src/lib/httpsContentDeepLink.ts");
    const auth = read("src/pages/AuthCallback.tsx");
    const modal = read("src/components/PostDetailModal.tsx");
    expect(deepLink).toContain("appHomePath()");
    expect(auth).toContain("appHomePath()");
    expect(modal).toContain("navigate(appHomePath(), { replace: true })");
  });

  it("10. desktop keeps top placement; mobile floating control removed (2B.1b)", () => {
    const control = read("src/components/WebViewWebsiteControl.tsx");
    expect(control).toContain("desktop-top");
    expect(control).toContain("if (!isDesktop) return null");
    expect(control).not.toContain("mobile-above-tab");
    expect(control).toContain("z-[45]");
    expect(control).toContain(
      "top-[max(10px,env(safe-area-inset-top,0px))]"
    );
  });

  it("11. no owl / BottomTab geometry edits in this phase", () => {
    const owl = read("src/components/BottomTabPeekOwl.tsx");
    expect(owl).toMatch(/CLIP_OVERLAP_INTO_PILL_PX\s*=\s*3\b/);
    const control = read("src/components/WebViewWebsiteControl.tsx");
    expect(control).not.toContain("BottomTabPeekOwl");
    expect(control).not.toContain("CLIP_OVERLAP");
  });

  it("12. marketing path still gates tabs off; LandingPage does not mount Feed", () => {
    const router = read("src/router/AppRouter.tsx");
    const landing = read("src/pages/LandingPage.tsx");
    const marketing = read("src/pages/landing/MarketingLandingView.tsx");
    expect(router).toContain("!showLanding");
    expect(router).toContain("isWebLandingPath");
    expect(landing).not.toContain("PersistentTabContainer");
    expect(landing).not.toContain("HomePage");
    expect(landing).not.toContain("replace: true");
    expect(marketing).not.toContain("PersistentTabContainer");
    expect(marketing).not.toContain("HomePage");
  });
});
