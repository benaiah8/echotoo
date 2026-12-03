/**
 * Group Up creator face. Reuses Discover photo filtering and feed Echo
 * resolution. Does not write profile data or invent initials.
 *
 * Priority: real non-Google photo → stored Echo / preset avatar → deterministic Echo.
 */
import { avatarDisplayUrl } from "../avatarDisplayUrl";
import { isAvatarPresetValue } from "../avatarPresets";
import {
  isGoogleOAuthProviderPhotoUrl,
} from "./discoverProfilePhotoSelection";
import { resolvePeopleFeedEchoPreset } from "./peopleFeedLayout";

export type GroupUpCreatorFace = {
  kind: "photo" | "echo";
  src: string | null;
};

export function resolveGroupUpCreatorFace(input: {
  avatarUrl: string | null;
  echoPreset: string | null;
  userId: string | null;
  /** Image failed after a photo URL was chosen. */
  photoFailed?: boolean;
}): GroupUpCreatorFace {
  const raw = typeof input.avatarUrl === "string" ? input.avatarUrl.trim() : "";
  const googleLetter =
    Boolean(raw) &&
    isGoogleOAuthProviderPhotoUrl(raw) &&
    !isAvatarPresetValue(raw);
  const presetAvatar = raw && isAvatarPresetValue(raw) ? raw : null;
  const photoSrc =
    !input.photoFailed && raw && !googleLetter && !presetAvatar
      ? avatarDisplayUrl(raw) ?? null
      : null;
  if (photoSrc) return { kind: "photo", src: photoSrc };

  const assigned = resolvePeopleFeedEchoPreset(
    {
      echo_preset: input.echoPreset,
      avatar_url: presetAvatar,
      user_id: input.userId,
    },
    input.userId ? null : "group-up-creator"
  );
  const assignedSrc = avatarDisplayUrl(assigned);
  if (assignedSrc) return { kind: "echo", src: assignedSrc };

  const fallback = resolvePeopleFeedEchoPreset(
    { user_id: input.userId },
    input.userId ?? "group-up-creator"
  );
  return { kind: "echo", src: avatarDisplayUrl(fallback) ?? null };
}
