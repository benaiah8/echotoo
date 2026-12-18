import { supabase } from "./supabaseClient";
import {
  isLoadableUploadedAvatar,
  normalizeQualifyingProfilePhotosForWrite,
  resolvePrimaryProfileFaceUrl,
} from "./avatarDisplayUrl";
import { tryResolvePhotoPromptRecoveryAfterPhotoWrite } from "./pairUpPhotoPromptStore";
import {
  normalizeEchoPreset,
  uniqueOrderedProfilePhotos,
} from "./profilePhotos";
import { publishVerifiedViewerFace } from "./viewerAvatarPresentation";

/** Shared identity select for profile photo / echo updates. */
export const IDENTITY_PROFILE_SELECT =
  "id, user_id, username, display_name, avatar_url, profile_photos, echo_preset, bio, xp, member_no, instagram_url, tiktok_url, telegram_url, is_private, social_media_public, p2p_discover_enabled";

export type ProfileIdentityRow = {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_photos?: string[] | null;
  echo_preset?: string | null;
  bio: string | null;
  xp: number | null;
  member_no: number | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  telegram_url: string | null;
  is_private?: boolean | null;
  social_media_public?: boolean | null;
  p2p_discover_enabled?: boolean | null;
};

export type ProfileIdentityCachePayload = {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  profile_photos: string[];
  echo_preset: string | null;
  bio: string | null;
  xp: number;
  member_no: number | null;
  instagram_url: string | null;
  tiktok_url: string | null;
  telegram_url: string | null;
  is_private: boolean | null;
  social_media_public: boolean | null;
  p2p_discover_enabled: boolean | null;
};

export function buildProfileIdentityCachePayload(
  row: ProfileIdentityRow,
): ProfileIdentityCachePayload {
  const photos = uniqueOrderedProfilePhotos(row.profile_photos);
  const echo = normalizeEchoPreset(row.echo_preset);
  const avatar = row.avatar_url ?? null;

  return {
    id: row.id,
    user_id: row.user_id,
    username: row.username ?? null,
    display_name: row.display_name ?? null,
    avatar_url: avatar,
    profile_photos: photos,
    echo_preset: echo,
    bio: row.bio ?? null,
    xp: row.xp ?? 0,
    member_no: row.member_no ?? null,
    instagram_url: row.instagram_url ?? null,
    tiktok_url: row.tiktok_url ?? null,
    telegram_url: row.telegram_url ?? null,
    is_private: row.is_private ?? null,
    social_media_public: row.social_media_public ?? null,
    p2p_discover_enabled: row.p2p_discover_enabled ?? null,
  };
}

/**
 * Sync user-keyed avatar_cache from a complete identity payload.
 * Call before `profile:updated` so listeners cannot re-seed a removed face.
 * Empty resolved face clears that user only (not a rejected Google write).
 */
export function syncAuthoritativeIdentityFace(args: {
  userId: string;
  avatar_url?: string | null;
  profile_photos?: string[] | null;
  echo_preset?: string | null;
  displayName?: string | null;
}): void {
  const userId = typeof args.userId === "string" ? args.userId.trim() : "";
  if (!userId) return;

  const face =
    resolvePrimaryProfileFaceUrl({
      avatar_url: args.avatar_url,
      profile_photos: args.profile_photos,
      echo_preset: args.echo_preset,
    }) ?? null;
  const uploadFace =
    face && isLoadableUploadedAvatar(face) ? face : null;
  publishVerifiedViewerFace({
    userId,
    face: uploadFace,
    displayName: args.displayName ?? null,
    echoOrPresetFace: uploadFace ? null : face,
  });
}

/** Publish authoritative identity row to profile cache, avatar cache, and profile:updated. */
export async function publishProfileIdentityToCaches(
  row: ProfileIdentityRow,
): Promise<ProfileIdentityCachePayload> {
  const payload = buildProfileIdentityCachePayload(row);

  const { setCachedProfile } = await import("./profileCache");

  setCachedProfile(payload as Parameters<typeof setCachedProfile>[0]);
  // Face replace/clear before event — Arch-3 must not keep a removed photo.
  syncAuthoritativeIdentityFace({
    userId: row.user_id,
    avatar_url: payload.avatar_url,
    profile_photos: payload.profile_photos,
    echo_preset: payload.echo_preset,
    displayName: payload.display_name ?? null,
  });

  window.dispatchEvent(
    new CustomEvent("profile:updated", {
      detail: {
        id: row.id,
        user_id: row.user_id,
        profile: payload,
        // Photo/Echo/face publication — in-place author patch; retain Home feeds.
        feedInvalidation: "identity" as const,
      },
    }),
  );

  return payload;
}

/**
 * Update profile_photos and publish returned identity row (avatar_url from DB trigger).
 * Writes only this viewer's canonical managed avatar keys (Google/Echo/HTTPS/cross-user dropped).
 */
export async function updateProfilePhotosInDb(
  profileId: string,
  nextPhotos: string[],
  userId: string,
): Promise<ProfileIdentityRow> {
  const unique = normalizeQualifyingProfilePhotosForWrite(
    uniqueOrderedProfilePhotos(nextPhotos),
    userId,
  );
  const { data, error: upErr } = await supabase
    .from("profiles")
    .update({ profile_photos: unique })
    .eq("id", profileId)
    .select(IDENTITY_PROFILE_SELECT)
    .maybeSingle();
  if (upErr) throw upErr;
  if (!data) throw new Error("Profile update returned no row.");
  await publishProfileIdentityToCaches(data as ProfileIdentityRow);
  // Authoritative write path — unlock backend-rejection recovery when a new
  // managed-own path was committed for the same viewer (no Storage poll).
  tryResolvePhotoPromptRecoveryAfterPhotoWrite({
    userId,
    photos: unique,
  });
  return data as ProfileIdentityRow;
}
