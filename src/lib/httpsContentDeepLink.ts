/**
 * HTTPS content deep links (App Links / Universal Links) → in-app post detail paths.
 * Trusted host only: www.echotoo.com over HTTPS.
 * Does not handle OAuth custom schemes or push payloads.
 */

import type { Location, NavigateFunction } from "react-router-dom";
import { isPostDetailRoutePath } from "./inviteOverlayHistory";
import { sanitizeInternalTargetPath } from "./notifications/notificationRouteResolver";
import type { PostDetailNavigateState } from "./postDetailNavigationState";
import { postDetailPath } from "../router/Paths";
import { appHomePath } from "./webAppRouting";

export const HTTPS_CONTENT_DEEP_LINK_HOST = "www.echotoo.com";

/** Same shape used for published post IDs elsewhere in the app. */
const CONTENT_DEEP_LINK_UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type HttpsContentDeepLink = {
  type: "hangout" | "experience";
  id: string;
  /** Sanitized in-app path (`/hangout|:uuid` or `/experience/:uuid`). */
  path: string;
};

const PATH_RE = /^\/(hangout|experience)\/([^/]+)\/?$/i;

export function isContentDeepLinkUuid(value: string): boolean {
  return CONTENT_DEEP_LINK_UUID.test(value.trim());
}

/**
 * Parse a raw CapApp URL. Returns null for OAuth schemes, foreign hosts,
 * non-HTTPS, unsupported paths, or malformed UUIDs.
 */
export function parseHttpsContentDeepLink(
  rawUrl: string
): HttpsContentDeepLink | null {
  const trimmed = typeof rawUrl === "string" ? rawUrl.trim() : "";
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.hostname.toLowerCase() !== HTTPS_CONTENT_DEEP_LINK_HOST) {
    return null;
  }

  const match = PATH_RE.exec(parsed.pathname);
  if (!match) return null;

  const type = match[1].toLowerCase() as "hangout" | "experience";
  const id = match[2].trim();
  if (!isContentDeepLinkUuid(id)) return null;

  const candidate = postDetailPath(type, id);
  const path = sanitizeInternalTargetPath(candidate);
  if (!path) return null;
  if (path !== candidate) return null;

  return { type, id, path };
}

/** Suppress repeated launch + appUrlOpen for the same post within a short window. */
const DEDUP_WINDOW_MS = 2500;
let lastClaimedPath: string | null = null;
let lastClaimedAt = 0;

export function claimHttpsContentDeepLinkNavigation(
  path: string,
  now: number = Date.now()
): boolean {
  if (
    lastClaimedPath === path &&
    now - lastClaimedAt < DEDUP_WINDOW_MS
  ) {
    return false;
  }
  lastClaimedPath = path;
  lastClaimedAt = now;
  return true;
}

/** Test-only reset for dedup state. */
export function resetHttpsContentDeepLinkDedupForTests(): void {
  lastClaimedPath = null;
  lastClaimedAt = 0;
}

/**
 * Fallback underlay when opening a content detail while already on a detail route
 * without a prior background. Resolved at call time so web uses `/app` and native `/`
 * without freezing a path at module init.
 */
function defaultContentDetailBackground(): Location {
  return {
    pathname: appHomePath(),
    search: "",
    hash: "",
    key: "default",
    state: null,
  };
}

/**
 * Navigate using the same Post Detail overlay contract as feed / push modal opens.
 * No-op when already on the target path.
 */
export function navigateHttpsContentDeepLink(
  navigate: NavigateFunction,
  location: Location,
  link: HttpsContentDeepLink
): void {
  if (location.pathname === link.path) return;

  let backgroundLocation: Location = location;
  if (isPostDetailRoutePath(location.pathname)) {
    const prior = (
      location.state as { backgroundLocation?: Location } | null
    )?.backgroundLocation;
    backgroundLocation = prior ?? defaultContentDetailBackground();
  }

  const state: PostDetailNavigateState = { backgroundLocation };
  navigate(link.path, { state });
}
