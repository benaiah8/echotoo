/**
 * Phase 2A / 2A.2 / 3E — web landing vs interactive app home.
 * Native Capacitor keeps `/` as Home; web uses `/` for marketing and `/app` as Home entry.
 * Phase 3E: marketing-first on all web viewports (no mobile auto-enter to `/app`).
 */

import { Paths } from "../router/Paths";
import { DESKTOP_BREAKPOINT } from "./desktopLayoutDetection";
import { isNativeApp } from "./storage/utils/capacitorDetection";

/** Interactive web-app Home entry (alias for Home Feed). */
export const WEB_APP_HOME_PATH = "/app" as const;

/**
 * Session flag: user explicitly chose the marketing website (View Website).
 * Still set by WelcomeModal / desktop View Website controls for analytics-style
 * session continuity; Phase 3E no longer uses it to gate `/` rendering.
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
 * Phase 3E: always false — web `/` stays on the marketing homepage for all
 * viewports. Kept as a stable helper so existing tests/call sites can assert
 * the no-auto-enter contract without reintroducing the redirect.
 *
 * @deprecated Do not use to drive navigation. Prefer rendering LandingPage as-is.
 */
export function shouldMobileWebAutoEnterAppFromLanding(
  _width?: number | null
): boolean {
  return false;
}
