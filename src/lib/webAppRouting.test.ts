/**
 * Phase 2A — landing-first web routing helpers (web vs native isolation).
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { Paths } from "../router/Paths";

vi.mock("./storage/utils/capacitorDetection", () => ({
  isNativeApp: vi.fn(() => false),
}));

import { isNativeApp } from "./storage/utils/capacitorDetection";
import {
  WEB_APP_HOME_PATH,
  appHomePath,
  clearWebWebsiteIntent,
  isAppHomePath,
  isDesktopWebViewport,
  isInteractiveAppTabPath,
  isNativeAppShell,
  isWebLandingPath,
  shouldMobileWebAutoEnterAppFromLanding,
} from "./webAppRouting";
import { DESKTOP_BREAKPOINT } from "./desktopLayoutDetection";

const mockedIsNativeApp = vi.mocked(isNativeApp);

afterEach(() => {
  mockedIsNativeApp.mockReturnValue(false);
  clearWebWebsiteIntent();
});

describe("webAppRouting (web)", () => {
  it("1. web `/` is landing; home entry is `/app`", () => {
    expect(isNativeAppShell()).toBe(false);
    expect(isWebLandingPath("/")).toBe(true);
    expect(isWebLandingPath(Paths.home)).toBe(true);
    expect(isWebLandingPath("/app")).toBe(false);
    expect(appHomePath()).toBe(WEB_APP_HOME_PATH);
    expect(appHomePath()).toBe("/app");
    expect(isAppHomePath("/")).toBe(false);
    expect(isAppHomePath("/app")).toBe(true);
  });

  it("2. interactive tabs include `/app` Home and exclude landing", () => {
    expect(isInteractiveAppTabPath("/")).toBe(false);
    expect(isInteractiveAppTabPath("/app")).toBe(true);
    expect(isInteractiveAppTabPath("/people")).toBe(true);
    expect(isInteractiveAppTabPath("/messages")).toBe(true);
    expect(isInteractiveAppTabPath("/u/me")).toBe(true);
  });
});

describe("webAppRouting (native)", () => {
  it("3. native `/` remains Home; `/app` is not required", () => {
    mockedIsNativeApp.mockReturnValue(true);
    expect(isNativeAppShell()).toBe(true);
    expect(isWebLandingPath("/")).toBe(false);
    expect(appHomePath()).toBe(Paths.home);
    expect(appHomePath()).toBe("/");
    expect(isAppHomePath("/")).toBe(true);
    expect(isAppHomePath("/app")).toBe(false);
    expect(isInteractiveAppTabPath("/")).toBe(true);
    expect(isInteractiveAppTabPath("/app")).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
  });
});

describe("webAppRouting (3E marketing-first)", () => {
  it("4. web never auto-enters /app from landing (mobile or desktop)", () => {
    expect(isDesktopWebViewport(DESKTOP_BREAKPOINT)).toBe(true);
    expect(shouldMobileWebAutoEnterAppFromLanding(DESKTOP_BREAKPOINT)).toBe(
      false
    );
    expect(shouldMobileWebAutoEnterAppFromLanding(390)).toBe(false);
    expect(shouldMobileWebAutoEnterAppFromLanding(1200)).toBe(false);
  });
});
