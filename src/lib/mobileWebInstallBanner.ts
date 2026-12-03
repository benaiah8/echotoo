/**
 * Mobile web install banner — visibility + dismissal only.
 * Store destinations come from {@link storeLinks} (env overrides preserved).
 */

import {
  APP_STORE_URL,
  PLAY_STORE_URL,
  hasAppStoreUrl,
  hasPlayStoreUrl,
} from "./storeLinks";

export const MOBILE_WEB_INSTALL_DISMISS_UNTIL_MS_KEY =
  "echotoo_mobile_web_install_dismiss_until_ms_v1";

/** ~7 days */
export const MOBILE_WEB_INSTALL_DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export type MobileWebInstallPlatform = "ios" | "android";

export function isMobileWebUserAgent(
  ua: string = typeof navigator !== "undefined" ? navigator.userAgent : ""
): boolean {
  return /iPhone|iPad|iPod|Android/i.test(ua);
}

export function resolveMobileWebInstallPlatform(
  ua: string = typeof navigator !== "undefined" ? navigator.userAgent : ""
): MobileWebInstallPlatform | null {
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  return null;
}

/**
 * Platform store URL from existing {@link storeLinks} helpers only.
 * Returns null when the platform URL is unavailable (e.g. empty Play URL
 * in the iOS App Store web build).
 */
export function resolveMobileWebInstallStoreUrl(
  platform: MobileWebInstallPlatform
): string | null {
  if (platform === "ios") {
    return hasAppStoreUrl() ? String(APP_STORE_URL).trim() : null;
  }
  return hasPlayStoreUrl() ? String(PLAY_STORE_URL).trim() : null;
}

/** Platform store CTA copy for the mobile web install banner. */
export function resolveMobileWebInstallCtaLabel(
  platform: MobileWebInstallPlatform
): string {
  if (__ECHOTOO_IOS_BUILD__) {
    return "Download on the App Store";
  }
  return platform === "ios"
    ? "Download on the App Store"
    : "Get it on Google Play";
}

export function readMobileWebInstallDismissUntilMs(): number | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(MOBILE_WEB_INSTALL_DISMISS_UNTIL_MS_KEY);
    if (raw == null || raw === "") return null;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export function isMobileWebInstallDismissed(now: number = Date.now()): boolean {
  const until = readMobileWebInstallDismissUntilMs();
  if (until == null) return false;
  return now < until;
}

/** Persist dismissal for {@link MOBILE_WEB_INSTALL_DISMISS_TTL_MS}. Safe if storage throws. */
export function dismissMobileWebInstallBanner(now: number = Date.now()): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(
      MOBILE_WEB_INSTALL_DISMISS_UNTIL_MS_KEY,
      String(now + MOBILE_WEB_INSTALL_DISMISS_TTL_MS)
    );
  } catch {
    /* noop — in-memory hide still applied by caller */
  }
}

export function isEditableFocusTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

export type MobileWebInstallVisibilityInput = {
  isNativeApp: boolean;
  isDesktopLayout: boolean;
  userAgent: string;
  pathname: string;
  now?: number;
};

/**
 * Whether the banner may render (caller still applies keyboard/focus suppress).
 * Never shown in native Capacitor shells or desktop web layout.
 */
export function shouldShowMobileWebInstallBanner(
  input: MobileWebInstallVisibilityInput
): boolean {
  if (input.isNativeApp) return false;
  if (input.isDesktopLayout) return false;
  if (input.pathname === "/links" || input.pathname === "/support-echotoo") {
    return false;
  }
  const platform = resolveMobileWebInstallPlatform(input.userAgent);
  if (!platform) return false;
  if (!resolveMobileWebInstallStoreUrl(platform)) return false;
  if (isMobileWebInstallDismissed(input.now ?? Date.now())) return false;
  return true;
}
