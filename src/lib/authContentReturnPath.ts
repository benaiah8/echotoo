/**
 * Preserve shared Hangout / Experience destinations across auth (incl. OAuth).
 * Only internal validated post-detail paths; cleared after one successful restore
 * or when auth starts from a non-content page (avoids stale redirects).
 */

import { isContentDeepLinkUuid } from "./httpsContentDeepLink";
import { sanitizeInternalTargetPath } from "./notifications/notificationRouteResolver";
import { postDetailPath } from "../router/Paths";

export const AUTH_CONTENT_RETURN_PATH_KEY =
  "echotoo_auth_content_return_path_v1";

/** Drop unused destinations after 30 minutes. */
export const AUTH_CONTENT_RETURN_TTL_MS = 30 * 60 * 1000;

const PATH_RE = /^\/(hangout|experience)\/([^/]+)\/?$/i;

type Stored = { path: string; savedAt: number };

/**
 * Accept only `/hangout|:uuid` or `/experience/:uuid` with a publish-shaped UUID.
 */
export function parseAuthContentReturnPath(
  raw: unknown
): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const safe = sanitizeInternalTargetPath(trimmed);
  if (!safe) return null;

  const match = PATH_RE.exec(safe);
  if (!match) return null;

  const type = match[1].toLowerCase() as "hangout" | "experience";
  const id = match[2].trim();
  if (!isContentDeepLinkUuid(id)) return null;

  const canonical = postDetailPath(type, id);
  const again = sanitizeInternalTargetPath(canonical);
  if (!again || again !== canonical) return null;
  return canonical;
}

function readStored(now: number = Date.now()): Stored | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    const raw = sessionStorage.getItem(AUTH_CONTENT_RETURN_PATH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Stored>;
    if (
      typeof parsed?.path !== "string" ||
      typeof parsed?.savedAt !== "number" ||
      !Number.isFinite(parsed.savedAt)
    ) {
      return null;
    }
    if (now - parsed.savedAt > AUTH_CONTENT_RETURN_TTL_MS) {
      clearAuthContentReturnPath();
      return null;
    }
    const path = parseAuthContentReturnPath(parsed.path);
    if (!path) {
      clearAuthContentReturnPath();
      return null;
    }
    return { path, savedAt: parsed.savedAt };
  } catch {
    return null;
  }
}

export function clearAuthContentReturnPath(): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(AUTH_CONTENT_RETURN_PATH_KEY);
  } catch {
    /* noop */
  }
}

export function peekAuthContentReturnPath(
  now: number = Date.now()
): string | null {
  return readStored(now)?.path ?? null;
}

/** One-shot read; clears storage whether or not a path is returned. */
export function consumeAuthContentReturnPath(
  now: number = Date.now()
): string | null {
  const stored = readStored(now);
  clearAuthContentReturnPath();
  return stored?.path ?? null;
}

/**
 * When auth UI opens on a shared post, remember it.
 * When auth opens elsewhere, clear any stale shared destination.
 */
export function syncAuthContentReturnPathForAuthStart(
  pathname: string,
  now: number = Date.now()
): void {
  const path = parseAuthContentReturnPath(pathname);
  if (!path) {
    clearAuthContentReturnPath();
    return;
  }
  try {
    if (typeof sessionStorage === "undefined") return;
    const payload: Stored = { path, savedAt: now };
    sessionStorage.setItem(
      AUTH_CONTENT_RETURN_PATH_KEY,
      JSON.stringify(payload)
    );
  } catch {
    /* noop */
  }
}

/**
 * Destination for AuthCallback `finish` (and similar). Consumes storage once.
 * Falls back to `fallback` (default `/`) when nothing valid is stored.
 */
export function resolveAuthFinishPath(
  fallback: string = "/",
  now: number = Date.now()
): string {
  return consumeAuthContentReturnPath(now) ?? fallback;
}
