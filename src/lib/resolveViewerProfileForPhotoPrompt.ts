import {
  inspectCachedProfileByUserId,
  inspectCachedProfile,
} from "./profileCache";
import { normalizeProfilePhotos } from "./profilePhotos";

export type ResolvedViewerProfileForPhotoPrompt = {
  profileId: string;
  userId: string;
  photos: string[];
};

type CachedProfileRow = {
  id: string;
  user_id: string;
  profile_photos?: string[] | null;
};

function fromCachedRow(
  cached: CachedProfileRow,
  userId: string,
): ResolvedViewerProfileForPhotoPrompt | null {
  if (!cached.id || cached.user_id !== userId) return null;
  return {
    profileId: cached.id,
    userId: cached.user_id,
    photos: normalizeProfilePhotos(cached.profile_photos),
  };
}

/**
 * Cache-only viewer profile for photo-prompt decisions.
 * Never performs a Profile SELECT — returns null on cache miss.
 * Thin primes that omit `profile_photos` also return null so eligibility
 * stays UNKNOWN instead of false NO-PHOTO.
 */
export function getCachedViewerProfileForPhotoPrompt(
  userId: string,
): ResolvedViewerProfileForPhotoPrompt | null {
  if (!userId) return null;

  const byUser = inspectCachedProfileByUserId(userId);
  if (byUser?.data) {
    if (!byUser.profilePhotosKnown) return null;
    return fromCachedRow(byUser.data, userId);
  }

  const storedProfileId =
    typeof localStorage !== "undefined"
      ? localStorage.getItem("my_profile_id")
      : null;

  if (storedProfileId) {
    const hit = inspectCachedProfile(storedProfileId);
    if (hit?.data && hit.profilePhotosKnown) {
      return fromCachedRow(hit.data, userId);
    }
  }

  return null;
}
