/**
 * Phase 2A — source contracts for landing-first routing (no SEO / no owl changes).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 2A landing-first routing foundation", () => {
  const router = read("src/router/AppRouter.tsx");
  const paths = read("src/router/Paths.ts");
  const landing = read("src/pages/LandingPage.tsx");
  const viewWebsite = read("src/components/WebViewWebsiteControl.tsx");
  const chrome = read("src/components/AppFloatingChrome.tsx");
  const shell = read("src/components/DesktopShellWrapper.tsx");
  const tabs = read("src/router/PersistentTabContainer.new.tsx");
  const bottomTab = read("src/components/BottomTab.tsx");
  const owl = read("src/components/BottomTabPeekOwl.tsx");
  const app = read("src/App.tsx");

  it("1. web `/` LandingPage; `/app` Home alias; native `/` Home", () => {
    expect(paths).toContain('webApp: "/app"');
    expect(router).toContain('import LandingPage from "../pages/LandingPage"');
    expect(router).toContain("<LandingPage />");
    expect(router).toContain("Paths.webApp");
    expect(router).toContain("isWebLandingPath");
    expect(router).toContain("isNativeAppShell()");
    expect(router).toContain("!showLanding");
    expect(router).toContain("appHomePath()");
  });

  it("2. LandingPage Open Web App + stores + policy links; no tab tree", () => {
    const marketing = read("src/pages/landing/MarketingLandingView.tsx");
    expect(landing).toContain("MarketingLandingView");
    expect(landing).not.toContain("shouldMobileWebAutoEnterAppFromLanding");
    expect(landing).not.toContain("PersistentTabContainer");
    expect(landing).not.toContain("HomePage");
    expect(marketing).toContain("LANDING_OPEN_WEB_APP_LABEL");
    expect(marketing).toContain("WEB_APP_HOME_PATH");
    expect(marketing).toContain("data-echotoo-landing");
    expect(marketing).toContain("WEB_APP_HOME_PATH");
    expect(marketing).not.toContain("PersistentTabContainer");
    expect(marketing).not.toContain("HomePage");
    expect(marketing).not.toContain("PeoplePage");
    expect(marketing).not.toContain("MessagesInboxPage");
  });

  it("3. View Website web-only; shell skips landing phone frame; chrome hides tabs", () => {
    expect(viewWebsite).toContain("View Website");
    expect(viewWebsite).toContain("isNativeAppShell");
    expect(viewWebsite).toContain("isWebLandingPath");
    expect(chrome).toContain("WebViewWebsiteControl");
    expect(chrome).toContain("isWebLandingPath");
    expect(shell).toContain("isWebLandingPath(pathname)");
  });

  it("4. Home alias via getTabFromPath `/app` + BottomTab appHomePath", () => {
    expect(tabs).toContain("Paths.webApp");
    expect(tabs).toContain('path === "/app"');
    expect(tabs).toContain("appHomePath()");
    expect(bottomTab).toContain("appHomePath()");
    expect(bottomTab).toContain("isAppHomePath");
    // Home tab uses platform Home via appHomePath (paint-first helper may wrap navigate).
    expect(bottomTab).toMatch(/homePath\s*=\s*appHomePath\(\)/);
  });

  it("5. single BrowserRouter; desktop phone shell retained for `/app`", () => {
    const routerCount = (app.match(/<BrowserRouter>/g) || []).length;
    expect(routerCount).toBe(1);
    expect(shell).toContain("desktop-phone-frame");
    expect(shell).toContain("BottomTab");
    // Landing bypasses shell; app routes still use phone frame when desktop.
    expect(shell).toContain("isWebLandingPath(pathname)");
  });

  it("6. no owl / BottomTab layout edits for Phase 2A", () => {
    expect(owl).toMatch(/CLIP_OVERLAP_INTO_PILL_PX\s*=\s*3\b/);
    expect(bottomTab).toContain("BottomTabPeekOwl");
  });

  it("7. auth callback and RequireAuth use appHomePath", () => {
    const auth = read("src/pages/AuthCallback.tsx");
    const requireAuth = read("src/router/RequireAuthRoute.tsx");
    expect(auth).toContain("appHomePath()");
    expect(auth).not.toContain('finish("/",');
    expect(requireAuth).toContain("appHomePath()");
    expect(requireAuth).toContain("isAppHomePath");
  });
});
