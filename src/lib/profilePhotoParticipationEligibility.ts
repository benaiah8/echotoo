/**
 * Pure mirrors of C6A profile-photo participation eligibility SQL.
 * Keep aligned with:
 *   supabase/migrations/20270117120000_profile_photo_participation_eligibility.sql
 *
 * Does not touch Storage, DB, or network. Object-existence is a separate SQL check.
 */

import {
  isManagedProfilePhotoStoragePath,
  PROFILE_PHOTOS_MAX,
  PROFILE_PHOTO_STORAGE_KIND,
} from "./profilePhotos";

export const PROFILE_PHOTO_REQUIRED_ERROR_ID = "profile_photo_required";

/** Exact RAISE shape future mutation RPCs must emit (MESSAGE / DETAIL / HINT). */
export const PROFILE_PHOTO_REQUIRED_ERROR_CONTRACT = {
  message: PROFILE_PHOTO_REQUIRED_ERROR_ID,
  detail: PROFILE_PHOTO_REQUIRED_ERROR_ID,
  hint: PROFILE_PHOTO_REQUIRED_ERROR_ID,
  errcode: "P0001",
} as const;

/**
 * SQL: public.is_canonical_own_avatar_object_path(p_user_id, p_path)
 * Same acceptance rules as {@link isManagedProfilePhotoStoragePath}.
 */
export function isCanonicalOwnAvatarObjectPath(
  userId: string | null | undefined,
  path: string | null | undefined,
): boolean {
  return isManagedProfilePhotoStoragePath(path, userId);
}

/**
 * Soft client participation list: own canonical managed avatar keys only.
 * Does **not** verify `storage.objects` existence — backend remains authoritative
 * for missing, deleted, or forged objects.
 *
 * Google URLs, Echo presets, arbitrary HTTPS, and other users' paths never qualify.
 */
export function listManagedOwnUploadedProfilePhotos(
  profilePhotos: readonly (string | null | undefined)[] | null | undefined,
  userId: string | null | undefined,
): string[] {
  if (typeof userId !== "string" || !userId.trim()) return [];
  if (!Array.isArray(profilePhotos)) return [];

  // Walk the full array before capping — Google/HTTPS siblings must not hide a
  // later managed-own key (normalizeProfilePhotos would truncate first).
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of profilePhotos) {
    if (typeof item !== "string") continue;
    const path = item.trim();
    if (!path || seen.has(path)) continue;
    if (!isCanonicalOwnAvatarObjectPath(userId, path)) continue;
    seen.add(path);
    out.push(path);
    if (out.length >= PROFILE_PHOTOS_MAX) break;
  }
  return out;
}

/** Soft client participation: ≥1 own canonical managed avatar key in memory. */
export function hasManagedOwnUploadedProfilePhoto(
  profilePhotos: readonly (string | null | undefined)[] | null | undefined,
  userId: string | null | undefined,
): boolean {
  return listManagedOwnUploadedProfilePhotos(profilePhotos, userId).length > 0;
}

/**
 * Pure eligibility over an in-memory photo array + known-existing object keys.
 * Mirrors SQL loop: first canonical own path that exists in `existingObjectNames`.
 * Prefer {@link hasManagedOwnUploadedProfilePhoto} for cache-only UI gates.
 */
export function viewerHasQualifyingUploadedProfilePhoto(args: {
  userId: string | null | undefined;
  profilePhotos: readonly (string | null | undefined)[] | null | undefined;
  /** Object `name` values known to exist in storage.objects for bucket `media`. */
  existingMediaObjectNames: ReadonlySet<string> | readonly string[];
}): boolean {
  const { userId, profilePhotos } = args;
  if (typeof userId !== "string" || !userId.trim()) return false;
  if (!profilePhotos || profilePhotos.length === 0) return false;

  const existing =
    args.existingMediaObjectNames instanceof Set
      ? args.existingMediaObjectNames
      : new Set(args.existingMediaObjectNames);

  for (const path of listManagedOwnUploadedProfilePhotos(profilePhotos, userId)) {
    if (existing.has(path)) return true;
  }
  return false;
}

/** Build a canonical own avatar object key for tests / fixtures. */
export function buildCanonicalOwnAvatarObjectPath(
  userId: string,
  filename: string,
): string {
  return `${userId.trim()}/${PROFILE_PHOTO_STORAGE_KIND}/${filename}`;
}
