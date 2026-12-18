/**
 * Compact messaging face → avatar_cache (Arch-5A.1).
 * Shared by DM participant cache and group conversation identity cache.
 */
import { setCachedAvatar } from "./avatarCache";
import { resolvePrimaryProfileFaceUrl } from "./avatarDisplayUrl";

/**
 * Prime user-keyed avatar_cache with the compact resolved face.
 * Google-only avatar_url is rejected by admission; Echo token is used instead.
 * Does not clear on empty thin meta (no authoritative removal here).
 */
export function primeMessagingParticipantAvatarCache(m: {
  user_id?: string | null;
  userId?: string | null;
  avatar_url?: string | null;
  avatarUrl?: string | null;
  echo_preset?: string | null;
  echoPreset?: string | null;
}): void {
  const userId = (
    typeof m.user_id === "string"
      ? m.user_id
      : typeof m.userId === "string"
        ? m.userId
        : ""
  ).trim();
  if (!userId) return;

  const avatar_url =
    m.avatar_url !== undefined
      ? m.avatar_url
      : m.avatarUrl !== undefined
        ? m.avatarUrl
        : null;
  const echoRaw =
    m.echo_preset !== undefined
      ? m.echo_preset
      : m.echoPreset !== undefined
        ? m.echoPreset
        : null;

  const face = resolvePrimaryProfileFaceUrl({
    avatar_url,
    echo_preset: echoRaw,
    profile_photos: null,
  });
  if (!face) return;
  setCachedAvatar(userId, face);
}
