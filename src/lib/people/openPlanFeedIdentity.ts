/**
 * Open Plans portrait source.
 * Drops Google OAuth letter avatars the same way Discover/Duo do.
 * Carries a trimmed public display name for the feed card.
 * Never attaches a user id or username, and never rewrites stored URLs.
 */
import { isAvatarPresetValue } from "../avatarPresets";
import type { ProfileIdentityMediaSource } from "../profileIdentityMedia";
import {
  filterDiscoverPresentationPhotos,
  isGoogleOAuthProviderPhotoUrl,
} from "./discoverProfilePhotoSelection";

function trimmedDisplayName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function openPlanFeedIdentitySource(input: {
  profile_photos: readonly string[];
  echo_preset: string | null;
  avatar_url: string | null;
  display_name?: string | null;
}): ProfileIdentityMediaSource {
  const profile_photos = filterDiscoverPresentationPhotos(
    input.profile_photos,
    null
  );
  let avatar_url = input.avatar_url;
  if (
    profile_photos.length === 0 &&
    avatar_url &&
    isGoogleOAuthProviderPhotoUrl(avatar_url) &&
    !isAvatarPresetValue(avatar_url)
  ) {
    avatar_url = null;
  }
  return {
    profile_photos,
    echo_preset: input.echo_preset,
    avatar_url,
    display_name: trimmedDisplayName(input.display_name),
    username: null,
  };
}

/** Request composer snapshot. Same portrait, never the host display name. */
export function openPlanComposerIdentitySource(input: {
  profile_photos: readonly string[];
  echo_preset: string | null;
  avatar_url: string | null;
  display_name?: string | null;
}): ProfileIdentityMediaSource {
  return {
    ...openPlanFeedIdentitySource(input),
    display_name: null,
    username: null,
  };
}
