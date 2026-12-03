/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  MOBILE_WEB_INSTALL_DISMISS_TTL_MS,
  MOBILE_WEB_INSTALL_DISMISS_UNTIL_MS_KEY,
  dismissMobileWebInstallBanner,
  isEditableFocusTarget,
  isMobileWebInstallDismissed,
  isMobileWebUserAgent,
  resolveMobileWebInstallCtaLabel,
  resolveMobileWebInstallPlatform,
  resolveMobileWebInstallStoreUrl,
  shouldShowMobileWebInstallBanner,
} from "./mobileWebInstallBanner";
import { APP_STORE_URL, PLAY_STORE_URL } from "./storeLinks";

const root = join(__dirname, "../..");

function memoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => {
      map.set(k, String(v));
    },
    removeItem: (k: string) => {
      map.delete(k);
    },
    clear: () => map.clear(),
  };
}

describe("mobileWebInstallBanner helpers", () => {
  beforeEach(() => {
    vi.stubGlobal("localStorage", memoryStorage());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("detects mobile user agents and platforms", () => {
    expect(isMobileWebUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)")).toBe(
      true
    );
    expect(
      isMobileWebUserAgent("Mozilla/5.0 (Linux; Android 14; Pixel 8)")
    ).toBe(true);
    expect(isMobileWebUserAgent("Mozilla/5.0 (Windows NT 10.0; Win64)")).toBe(
      false
    );
    expect(resolveMobileWebInstallPlatform("iPad")).toBe("ios");
    expect(resolveMobileWebInstallPlatform("Android 14")).toBe("android");
    expect(resolveMobileWebInstallPlatform("Macintosh")).toBe(null);
  });

  it("resolves store URLs only from storeLinks", () => {
    expect(resolveMobileWebInstallStoreUrl("ios")).toBe(
      String(APP_STORE_URL).trim()
    );
    expect(resolveMobileWebInstallStoreUrl("android")).toBe(
      String(PLAY_STORE_URL).trim()
    );
    expect(resolveMobileWebInstallStoreUrl("ios")).toContain("apps.apple.com");
    expect(resolveMobileWebInstallStoreUrl("android")).toContain(
      "play.google.com"
    );
  });

  it("uses platform-specific CTA labels", () => {
    expect(resolveMobileWebInstallCtaLabel("ios")).toBe(
      "Download on the App Store"
    );
    expect(resolveMobileWebInstallCtaLabel("android")).toBe(
      "Get it on Google Play"
    );
  });

  it("dismisses for about seven days with safe storage", () => {
    const now = 1_700_000_000_000;
    expect(isMobileWebInstallDismissed(now)).toBe(false);
    dismissMobileWebInstallBanner(now);
    expect(
      Number(localStorage.getItem(MOBILE_WEB_INSTALL_DISMISS_UNTIL_MS_KEY))
    ).toBe(now + MOBILE_WEB_INSTALL_DISMISS_TTL_MS);
    expect(isMobileWebInstallDismissed(now + 1000)).toBe(true);
    expect(
      isMobileWebInstallDismissed(now + MOBILE_WEB_INSTALL_DISMISS_TTL_MS + 1)
    ).toBe(false);
  });

  it("does not throw when localStorage is unavailable", () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(() => dismissMobileWebInstallBanner()).not.toThrow();
    expect(isMobileWebInstallDismissed()).toBe(false);
  });

  it("gates visibility for native, desktop, links, and dismissal", () => {
    const base = {
      isNativeApp: false,
      isDesktopLayout: false,
      userAgent: "iPhone",
      pathname: "/",
      now: 1_700_000_000_000,
    };
    expect(shouldShowMobileWebInstallBanner(base)).toBe(true);
    expect(
      shouldShowMobileWebInstallBanner({ ...base, isNativeApp: true })
    ).toBe(false);
    expect(
      shouldShowMobileWebInstallBanner({ ...base, isDesktopLayout: true })
    ).toBe(false);
    expect(
      shouldShowMobileWebInstallBanner({ ...base, pathname: "/links" })
    ).toBe(false);
    expect(
      shouldShowMobileWebInstallBanner({
        ...base,
        pathname: "/support-echotoo",
      })
    ).toBe(false);
    expect(
      shouldShowMobileWebInstallBanner({
        ...base,
        userAgent: "Windows NT",
      })
    ).toBe(false);

    dismissMobileWebInstallBanner(base.now);
    expect(shouldShowMobileWebInstallBanner(base)).toBe(false);
  });

  it("recognizes editable focus targets for keyboard suppress", () => {
    const input = document.createElement("input");
    const div = document.createElement("div");
    expect(isEditableFocusTarget(input)).toBe(true);
    expect(isEditableFocusTarget(div)).toBe(false);
  });
});

describe("mobileWebInstallBanner wiring", () => {
  it("mounts from AppFloatingChrome and keeps InstallAppButton", () => {
    const chrome = readFileSync(
      join(root, "src/components/AppFloatingChrome.tsx"),
      "utf8"
    );
    expect(chrome).toContain('import MobileWebInstallBanner from "./MobileWebInstallBanner"');
    expect(chrome).toContain("<MobileWebInstallBanner />");
    expect(chrome).toContain("<InstallAppButton />");
    expect(chrome).toContain("pathname === Paths.links");
  });

  it("component uses storeLinks helpers and refined copy without logo", () => {
    const src = readFileSync(
      join(root, "src/components/MobileWebInstallBanner.tsx"),
      "utf8"
    );
    expect(src).toContain("isNativeApp");
    expect(src).toContain("useIsDesktopLayout");
    expect(src).toContain("resolveMobileWebInstallStoreUrl");
    expect(src).toContain("resolveMobileWebInstallCtaLabel");
    expect(src).toContain("Get the app for a better experience");
    expect(src).toContain("openExternalUrl");
    expect(src).toContain("dismissMobileWebInstallBanner");
    expect(src).toContain("z-[28]");
    expect(src).not.toContain("getOwlLogoPath");
    expect(src).not.toContain("<img");
    expect(src).not.toContain("play.google.com/store");
    expect(src).not.toContain("apps.apple.com");
  });
});
