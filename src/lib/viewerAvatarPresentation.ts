/**
 * Viewer BottomTab / legacy presentation keys.
 *
 * `my_avatar_url` is unscoped and must never seed the authenticated viewer face.
 * Prefer {@link getCachedAvatar} keyed by auth user id.
 */
import {
  clearCachedAvatar,
  getCachedAvatar,
  preloadAvatar,
  setCachedAvatar,
} from "./avatarCache";
import {
  isAdmissibleAvatarCacheValue,
  isLoadableUploadedAvatar,
} from "./avatarDisplayUrl";
import { isAvatarPresetValue } from "./avatarPresets";
import { getSessionSnapshot } from "./sessionOwnership";

export const LEGACY_VIEWER_AVATAR_URL_KEY = "my_avatar_url";
export const LEGACY_VIEWER_DISPLAY_NAME_KEY = "my_display_name";
export const LEGACY_VIEWER_USER_ID_KEY = "my_user_id";

export function clearLegacyViewerPresentationKeys(): void {
  try {
    localStorage.removeItem(LEGACY_VIEWER_AVATAR_URL_KEY);
    localStorage.removeItem(LEGACY_VIEWER_DISPLAY_NAME_KEY);
    localStorage.removeItem(LEGACY_VIEWER_USER_ID_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Loadable face already owned by this auth user in the viewer-scoped cache.
 * Never reads unscoped `my_avatar_url`.
 * Photo-only: Echo preset tokens are rejected (see {@link readViewerScopedFaceToken}).
 */
export function readViewerScopedCachedAvatar(
  userId: string | null | undefined,
): string | null {
  if (typeof userId !== "string" || !userId.trim()) return null;
  const cached = getCachedAvatar(userId.trim());
  if (cached && isLoadableUploadedAvatar(cached)) return cached;
  return null;
}

/**
 * Compact viewer face token from the auth-user-scoped avatar cache:
 * managed/legacy upload, or Echo `preset:` when that is what was published.
 * Never reads unscoped `my_avatar_url`.
 */
export function readViewerScopedFaceToken(
  userId: string | null | undefined,
): string | null {
  if (typeof userId !== "string" || !userId.trim()) return null;
  const cached = getCachedAvatar(userId.trim());
  if (cached && isAdmissibleAvatarCacheValue(cached)) return cached;
  return null;
}

/**
 * Split a scoped face token into Avatar `url` vs `echoPreset` props.
 * Does not invent Echo; does not read legacy keys.
 */
export function splitViewerFaceToken(token: string | null | undefined): {
  url: string | null;
  echoPreset: string | null;
} {
  const trimmed =
    typeof token === "string" && token.trim() ? token.trim() : null;
  if (!trimmed) return { url: null, echoPreset: null };
  if (isAvatarPresetValue(trimmed)) {
    return { url: null, echoPreset: trimmed };
  }
  return { url: trimmed, echoPreset: null };
}

/**
 * Persist a verified current-viewer face into the user-scoped cache.
 * Optionally mirrors legacy unscoped keys only while the session user matches.
 *
 * Authoritative no-face (neither upload nor Echo): clears that user's avatar_cache
 * entry so Arch-3 cannot resurrect a removed photo. Invalid/unsupported values are
 * never passed here as a deletion signal — callers must resolve the face first.
 * Identical tokens skip cache writes (no TTL bump).
 */
export function publishVerifiedViewerFace(args: {
  userId: string;
  face: string | null;
  displayName?: string | null;
  /** Echo / preset tokens may be cached for Avatar fallback without legacy URL. */
  echoOrPresetFace?: string | null;
}): void {
  const userId = args.userId.trim();
  if (!userId) return;

  const snap = getSessionSnapshot();
  const sessionMatches =
    snap.phase === "authenticated" && snap.userId === userId;

  const uploadFace =
    args.face && isLoadableUploadedAvatar(args.face) ? args.face.trim() : null;
  const echoRaw =
    typeof args.echoOrPresetFace === "string"
      ? args.echoOrPresetFace.trim()
      : "";
  const echoFace = !uploadFace && echoRaw ? echoRaw : null;
  const prevToken = getCachedAvatar(userId);

  if (uploadFace) {
    if (prevToken !== uploadFace) {
      setCachedAvatar(userId, uploadFace);
      preloadAvatar(uploadFace);
    }
    if (sessionMatches) {
      try {
        localStorage.setItem(LEGACY_VIEWER_AVATAR_URL_KEY, uploadFace);
        localStorage.setItem(LEGACY_VIEWER_USER_ID_KEY, userId);
      } catch {
        /* ignore */
      }
    }
  } else if (echoFace) {
    if (prevToken !== echoFace) {
      setCachedAvatar(userId, echoFace);
    }
    if (sessionMatches) {
      try {
        localStorage.removeItem(LEGACY_VIEWER_AVATAR_URL_KEY);
        localStorage.setItem(LEGACY_VIEWER_USER_ID_KEY, userId);
      } catch {
        /* ignore */
      }
    }
  } else {
    // Authoritative empty identity — clear per-user cache (not a rejected write).
    if (prevToken) {
      clearCachedAvatar(userId);
    }
    if (sessionMatches) {
      try {
        localStorage.removeItem(LEGACY_VIEWER_AVATAR_URL_KEY);
        localStorage.setItem(LEGACY_VIEWER_USER_ID_KEY, userId);
      } catch {
        /* ignore */
      }
    }
  }

  if (sessionMatches) {
    try {
      if (args.displayName) {
        localStorage.setItem(LEGACY_VIEWER_DISPLAY_NAME_KEY, args.displayName);
      } else {
        localStorage.removeItem(LEGACY_VIEWER_DISPLAY_NAME_KEY);
      }
    } catch {
      /* ignore */
    }
  }
}

/**
 * True when a cache write for `userId` is allowed for this URL.
 * Paint success alone is not ownership. Feed/public cards pass the author's
 * own URL with the author's id — that is caller-verified, not proven here.
 * Viewer surfaces should disable automatic Avatar cache writes.
 */
export function shouldPersistAvatarUrlToUserCache(args: {
  userId: string | null | undefined;
  url: string | null | undefined;
  /** When false, never persist (viewer chrome / BottomTab). */
  persistUrlToCache: boolean;
}): boolean {
  if (!args.persistUrlToCache) return false;
  const userId = typeof args.userId === "string" ? args.userId.trim() : "";
  const url = typeof args.url === "string" ? args.url.trim() : "";
  if (!userId || !url) return false;
  return true;
}
