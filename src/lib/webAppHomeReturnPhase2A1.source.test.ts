/**
 * Phase 2A.1 — app-Home return paths (web `/app`, native `/`).
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

vi.mock("./storage/utils/capacitorDetection", () => ({
  isNativeApp: vi.fn(() => false),
}));

import { isNativeApp } from "./storage/utils/capacitorDetection";
import { appHomePath, WEB_APP_HOME_PATH } from "./webAppRouting";
import {
  navigateHttpsContentDeepLink,
  parseHttpsContentDeepLink,
} from "./httpsContentDeepLink";
import type { Location } from "react-router-dom";

const mockedIsNativeApp = vi.mocked(isNativeApp);
const UUID = "11111111-1111-4111-8111-111111111111";
const UUID2 = "22222222-2222-4222-8222-222222222222";

function loc(pathname: string, state: unknown = null): Location {
  return { pathname, search: "", hash: "", key: "k", state };
}

afterEach(() => {
  mockedIsNativeApp.mockReturnValue(false);
});

describe("Phase 2A.1 app-Home return paths", () => {
  const modal = read("src/components/PostDetailModal.tsx");
  const deepLinkSrc = read("src/lib/httpsContentDeepLink.ts");
  const onboarding = read("src/components/onboarding/OnboardingFlow.tsx");
  const policy = read("src/components/policy/PolicyPageLayout.tsx");
  const ownProfile = read("src/pages/OwnProfilePage.tsx");
  const viewWebsite = read("src/components/WebViewWebsiteControl.tsx");

  it("1. web Post Detail fallback → /app (source + helper)", () => {
    expect(modal).toContain("navigate(appHomePath(), { replace: true })");
    expect(modal).not.toContain('navigate("/", { replace: true })');
    expect(appHomePath()).toBe("/app");
    expect(appHomePath()).toBe(WEB_APP_HOME_PATH);
  });

  it("2. native Post Detail fallback → / (helper)", () => {
    mockedIsNativeApp.mockReturnValue(true);
    expect(appHomePath()).toBe("/");
    expect(modal).toContain("navigate(appHomePath(), { replace: true })");
  });

  it("3. web content deep-link background → /app", () => {
    mockedIsNativeApp.mockReturnValue(false);
    const navigate = vi.fn();
    const link = parseHttpsContentDeepLink(
      `https://www.echotoo.com/experience/${UUID2}`
    )!;
    navigateHttpsContentDeepLink(navigate, loc(`/hangout/${UUID}`), link);
    expect(
      (navigate.mock.calls[0][1] as { state: { backgroundLocation: Location } })
        .state.backgroundLocation.pathname
    ).toBe("/app");
  });

  it("4. native content deep-link background → /", () => {
    mockedIsNativeApp.mockReturnValue(true);
    const navigate = vi.fn();
    const link = parseHttpsContentDeepLink(
      `https://www.echotoo.com/experience/${UUID2}`
    )!;
    navigateHttpsContentDeepLink(navigate, loc(`/hangout/${UUID}`), link);
    expect(
      (navigate.mock.calls[0][1] as { state: { backgroundLocation: Location } })
        .state.backgroundLocation.pathname
    ).toBe("/");
  });

  it("5–6. web/native onboarding completion uses appHomePath", () => {
    expect(onboarding).toContain("navigate(appHomePath())");
    expect(onboarding).not.toContain('navigate("/")');
    mockedIsNativeApp.mockReturnValue(false);
    expect(appHomePath()).toBe("/app");
    mockedIsNativeApp.mockReturnValue(true);
    expect(appHomePath()).toBe("/");
  });

  it("7. background-location Back behavior preserved (source)", () => {
    expect(modal).toContain("if (backgroundLocation)");
    expect(modal).toContain("pathname, search, hash, state: bgState");
    expect(deepLinkSrc).toContain("prior ?? defaultContentDetailBackground()");
  });

  it("8. intentional marketing `/` exits remain; no blanket rewrite", () => {
    expect(policy).toContain('navigate("/")');
    expect(ownProfile).toContain('navigate("/")');
    expect(viewWebsite).toContain("to={Paths.home}");
    expect(deepLinkSrc).not.toContain("const DEFAULT_BACKGROUND");
  });
});

