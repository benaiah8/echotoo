/**
 * Phase 2A / 2A.2 — web landing vs interactive app home.
 * Native Capacitor keeps `/` as Home; web uses `/` for marketing and `/app` as Home entry.
 * Phase 2A.2: desktop landing-first; mobile web auto-enters `/app` unless website intent is set.
 */

import { Paths } from "../router/Paths";
import { DESKTOP_BREAKPOINT } from "./desktopLayoutDetection";
import { isNativeApp } from "./storage/utils/capacitorDetection";

/** Interactive web-app Home entry (alias for Home Feed). */
export const WEB_APP_HOME_PATH = "/app" as const;

/**
 * Session flag: user explicitly chose the marketing website (View Website).
 * Prevents mobile auto-entry from bouncing intentional `/` visits back to `/app`.
 */
export const WEB_WEBSITE_INTENT_KEY = "echotoo_web_website_intent_v1";

/** True when running the Capacitor native shell (iOS/Android). */
export function isNativeAppShell(): boolean {
  return isNativeApp();
}

/**
 * Path to open/refresh the Home tab.
 * Native: `/`. Web: `/app` (so `/` can stay the marketing landing).
 */
export function appHomePath(): string {
  return isNativeAppShell() ? Paths.home : WEB_APP_HOME_PATH;
}

/** Web marketing landing at `/` (never true on native). */
export function isWebLandingPath(pathname: string): boolean {
  if (isNativeAppShell()) return false;
  const p = pathname.trim() || "/";
  return p === "/" || p === Paths.home;
}

/** Home Feed route for the current platform. */
export function isAppHomePath(pathname: string): boolean {
  const p = pathname.trim() || "/";
  if (isNativeAppShell()) {
    return p === "/" || p === Paths.home || p === "/games";
  }
  return p === WEB_APP_HOME_PATH || p === "/app";
}

/** Tab chrome / PersistentTabContainer should mount for this path. */
export function isInteractiveAppTabPath(pathname: string): boolean {
  if (isWebLandingPath(pathname)) return false;
  if (isAppHomePath(pathname)) return true;
  return (
    pathname === "/people" ||
    pathname === "/messages" ||
    pathname === "/notifications" ||
    pathname === "/profile" ||
    pathname === "/u/me" ||
    pathname === "/me" ||
    (pathname.startsWith("/u/") && !pathname.includes("/create"))
  );
}

/** Sync desktop viewport check (avoids useIsDesktopLayout's initial false flash). */
export function isDesktopWebViewport(
  width: number | null | undefined = typeof window !== "undefined"
    ? window.innerWidth
    : null
): boolean {
  if (isNativeAppShell()) return false;
  if (width == null || !Number.isFinite(width)) return false;
  return width >= DESKTOP_BREAKPOINT;
}

export function markWebWebsiteIntent(): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(WEB_WEBSITE_INTENT_KEY, "1");
  } catch {
    /* noop */
  }
}

export function clearWebWebsiteIntent(): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(WEB_WEBSITE_INTENT_KEY);
  } catch {
    /* noop */
  }
}

export function hasWebWebsiteIntent(): boolean {
  try {
    if (typeof sessionStorage === "undefined") return false;
    return sessionStorage.getItem(WEB_WEBSITE_INTENT_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Mobile web first open of `/` should enter `/app` (replace).
 * Skips: native, desktop viewport, and explicit View Website intent.
 */
export function shouldMobileWebAutoEnterAppFromLanding(
  width: number | null | undefined = typeof window !== "undefined"
    ? window.innerWidth
    : null
): boolean {
  if (isNativeAppShell()) return false;
  if (isDesktopWebViewport(width)) return false;
  if (hasWebWebsiteIntent()) return false;
  return true;
}
