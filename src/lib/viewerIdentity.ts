/**
 * The signed-in auth user owns the viewer profile id.
 * A stored profile id is not authoritative until it is bound to that auth user.
 * This was not the cause of the accepted follow-request failure.
 */

import { getSessionSnapshot } from "./sessionOwnership";

export const VIEWER_PROFILE_ID_KEY = "my_profile_id";
export const VIEWER_BINDING_KEY = "echotoo_viewer_binding";

export type ViewerBinding = {
  authUserId: string;
  profileId: string;
};

export function readViewerBinding(): ViewerBinding | null {
  try {
    const raw = localStorage.getItem(VIEWER_BINDING_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ViewerBinding>;
    if (!parsed.authUserId || !parsed.profileId) return null;
    return { authUserId: parsed.authUserId, profileId: parsed.profileId };
  } catch {
    return null;
  }
}

/** Profile id for this auth user, or null when the stored id belongs to someone else. */
export function readBoundViewerProfileId(authUserId: string | null): string | null {
  if (!authUserId) return null;
  const binding = readViewerBinding();
  if (!binding || binding.authUserId !== authUserId) return null;
  return binding.profileId;
}

/**
 * Persist the pair only while this auth user is still the session user.
 * A late resolution from the previous account does not publish.
 */
export function rememberViewerIdentity(
  authUserId: string,
  profileId: string
): boolean {
  if (!authUserId || !profileId) return false;
  const snap = getSessionSnapshot();
  if (snap.phase === "guest") return false;
  if (snap.phase === "authenticated" && snap.userId !== authUserId) return false;
  // Uninitialized is the cold start before the session fence adopts the auth client.
  // A different authenticated user still cannot receive this pair.
  try {
    const binding: ViewerBinding = { authUserId, profileId };
    localStorage.setItem(VIEWER_BINDING_KEY, JSON.stringify(binding));
    localStorage.setItem(VIEWER_PROFILE_ID_KEY, profileId);
    return true;
  } catch {
    return false;
  }
}

export function clearViewerIdentityBinding(): void {
  try {
    localStorage.removeItem(VIEWER_BINDING_KEY);
    localStorage.removeItem(VIEWER_PROFILE_ID_KEY);
  } catch {
    /* ignore */
  }
}
