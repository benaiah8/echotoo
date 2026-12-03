import { imgUrlPublic } from "./img";
import { getAvatarPresetUrl, isAvatarPresetValue } from "./avatarPresets";
import { isGoogleOAuthProviderPhotoUrl } from "./people/discoverProfilePhotoSelection";
import { normalizeEchoPreset } from "./profilePhotos";

/**
 * Resolves `profiles.avatar_url` (and similar) for display/load:
 * - `preset:*` → bundled owl asset URL
 * - otherwise existing storage / URL semantics via imgUrlPublic
 */
export function avatarDisplayUrl(
  path?: string | null,
  bucket?: string,
): string | undefined {
  if (path == null || path === "") return undefined;

  if (isAvatarPresetValue(path)) {
    return getAvatarPresetUrl(path);
  }

  return imgUrlPublic(path, bucket);
}

function trimmed(value: string | null | undefined): string {
  return typeof value === "string" ? value.trim() : "";
}

/** Uploaded face that can be painted. Presets and Google letter images are not photos. */
export function isLoadableUploadedAvatar(
  value: string | null | undefined,
): boolean {
  const path = trimmed(value);
  if (!path || isGoogleOAuthProviderPhotoUrl(path) || isAvatarPresetValue(path)) {
    return false;
  }
  return Boolean(avatarDisplayUrl(path));
}

/**
 * Circle face already in memory: loadable upload, then a stored Echo preset.
 * Does not invent a preset from a name or id.
 */
export function resolveCircleAvatarSource(args: {
  url?: string | null;
  echoPreset?: string | null;
  cachedUrl?: string | null;
}): string | undefined {
  const url = trimmed(args.url);
  const cached = trimmed(args.cachedUrl);

  if (isLoadableUploadedAvatar(url)) return url;
  if (!url && isLoadableUploadedAvatar(cached)) return cached;

  const storedPreset = [url, !url ? cached : "", normalizeEchoPreset(args.echoPreset) ?? ""]
    .map((value) => trimmed(value))
    .find((value) => isAvatarPresetValue(value) && Boolean(avatarDisplayUrl(value)));

  return storedPreset;
}
