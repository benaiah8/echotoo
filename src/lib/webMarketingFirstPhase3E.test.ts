/**
 * Phase 3E — marketing-first mobile/desktop `/`; `/app` remains interactive Home.
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("./storage/utils/capacitorDetection", () => ({
  isNativeApp: vi.fn(() => false),
}));

import { isNativeApp } from "./storage/utils/capacitorDetection";
import {
  appHomePath,
  isAppHomePath,
  isInteractiveAppTabPath,
  isNativeAppShell,
  isWebLandingPath,
  shouldMobileWebAutoEnterAppFromLanding,
  WEB_APP_HOME_PATH,
} from "./webAppRouting";
import { Paths } from "../router/Paths";

const mockedIsNativeApp = vi.mocked(isNativeApp);

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Phase 3E marketing-first web entry", () => {
  it("web `/` is always landing; never auto-enters `/app`", () => {
    mockedIsNativeApp.mockReturnValue(false);
    expect(isNativeAppShell()).toBe(false);
    expect(isWebLandingPath("/")).toBe(true);
    expect(isInteractiveAppTabPath("/")).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(1280)).toBe(false);
    expect(appHomePath()).toBe(WEB_APP_HOME_PATH);
    expect(isAppHomePath("/app")).toBe(true);
    expect(isInteractiveAppTabPath("/app")).toBe(true);
  });

  it("native `/` remains Home; marketing helpers stay off", () => {
    mockedIsNativeApp.mockReturnValue(true);
    expect(isWebLandingPath("/")).toBe(false);
    expect(appHomePath()).toBe(Paths.home);
    expect(isAppHomePath("/")).toBe(true);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
  });

  it("LandingPage no longer redirects; View Website + Open Web App remain", () => {
    const landing = read("src/pages/LandingPage.tsx");
    const marketing = read("src/pages/landing/MarketingLandingView.tsx");
    const welcome = read("src/components/ui/WelcomeModal.tsx");
    const control = read("src/components/WebViewWebsiteControl.tsx");
    expect(landing).toContain("MarketingLandingView");
    expect(landing).not.toContain("useNavigate");
    expect(landing).not.toContain("shouldMobileWebAutoEnterAppFromLanding");
    expect(marketing).toContain('to={WEB_APP_HOME_PATH}');
    expect(welcome).toContain("markWebWebsiteIntent");
    expect(welcome).toContain("navigate(Paths.home)");
    expect(control).toContain("markWebWebsiteIntent()");
  });

  it("auth and deep-link home helpers unchanged", () => {
    expect(read("src/pages/AuthCallback.tsx")).toContain("appHomePath()");
    expect(read("src/lib/httpsContentDeepLink.ts")).toContain("appHomePath()");
    expect(read("vercel.json")).toContain('"/landing.html"');
    expect(read("vercel.json")).toContain('"/index.html"');
  });
});
