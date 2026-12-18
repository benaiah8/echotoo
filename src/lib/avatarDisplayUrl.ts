import { imgUrlPublic } from "./img";
import {
  getAvatarPresetUrl,
  getAvatarPresets,
  isAvatarPresetValue,
} from "./avatarPresets";
import { isGoogleOAuthProviderPhotoUrl } from "./people/discoverProfilePhotoSelection";
import {
  normalizeEchoPreset,
  PROFILE_PHOTOS_MAX,
} from "./profilePhotos";
import { listManagedOwnUploadedProfilePhotos } from "./profilePhotoParticipationEligibility";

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
 * True when `value` is a Vite-resolved owl asset URL (not a semantic `preset:` token).
 * Those URLs must not be stored as avatar_cache identity tokens.
 */
export function isResolvedAvatarPresetAssetUrl(
  value: string | null | undefined,
): boolean {
  const path = trimmed(value);
  if (!path || isAvatarPresetValue(path)) return false;
  return getAvatarPresets().some((preset) => preset.url === path);
}

/**
 * Semantic face token allowed in `avatar_cache` for a userId:
 * managed/legacy loadable photo, or a resolvable Echo `preset:owl_*` token.
 * Not a paint/network success check. Not Phase C participation.
 */
export function isAdmissibleAvatarCacheValue(
  value: string | null | undefined,
): boolean {
  const path = trimmed(value);
  if (!path) return false;
  if (isAvatarPresetValue(path)) {
    return Boolean(getAvatarPresetUrl(path));
  }
  if (isResolvedAvatarPresetAssetUrl(path)) return false;
  return isLoadableUploadedAvatar(path);
}

/**
 * Remote (or storage) faces that may use `preloadAvatar` / `new Image()`.
 * Echo presets resolve to bundled WebP and must not enter this pathway.
 */
export function isPreloadableAvatarFace(
  value: string | null | undefined,
): boolean {
  return isLoadableUploadedAvatar(value);
}

/**
 * Display-oriented uploaded photos (paintable faces).
 * Walks the full source array, keeps loadable uploads in order, then caps at
 * {@link PROFILE_PHOTOS_MAX}. Leading Google / Echo / unloadable entries must
 * not hide later supported photos (unlike {@link normalizeProfilePhotos}, which
 * caps before filtering and is for storage/API shape — not presentation).
 *
 * Do **not** use for Discover / Duo / Group / Open Plan participation gates;
 * use {@link listManagedOwnUploadedProfilePhotos} / policy eligibility instead.
 */
export function listQualifyingUploadedProfilePhotos(
  value: readonly (string | null | undefined)[] | null | undefined,
): string[] {
  if (!Array.isArray(value)) return [];

  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== "string") continue;
    const path = item.trim();
    if (!path || seen.has(path)) continue;
    if (!isLoadableUploadedAvatar(path)) continue;
    seen.add(path);
    out.push(path);
    if (out.length >= PROFILE_PHOTOS_MAX) break;
  }
  return out;
}

/** True when ≥1 displayable uploaded profile photo is present. */
export function hasQualifyingUploadedProfilePhoto(
  value: string[] | null | undefined,
): boolean {
  return listQualifyingUploadedProfilePhotos(value).length > 0;
}

/** First displayable uploaded photo (product primary face), or null. */
export function primaryQualifyingUploadedProfilePhoto(
  value: string[] | null | undefined,
): string | null {
  return listQualifyingUploadedProfilePhotos(value)[0] ?? null;
}

/**
 * Normalize `profile_photos` for user-driven writes:
 * keep only this viewer's canonical managed avatar keys, preserve order, cap at 3.
 * Drops Google, Echo, arbitrary HTTPS, and other users' managed paths.
 * Does not verify storage-object existence (backend remains authoritative).
 */
export function normalizeQualifyingProfilePhotosForWrite(
  value: string[] | null | undefined,
  userId: string | null | undefined,
): string[] {
  return listManagedOwnUploadedProfilePhotos(value, userId);
}

/**
 * Primary circle face from identity fields already in memory.
 * Qualifying `profile_photos` win over legacy `avatar_url` (which may still
 * be a Google letter). Echo is last-resort personality fallback.
 */
export function resolvePrimaryProfileFaceUrl(args: {
  avatar_url?: string | null;
  profile_photos?: string[] | null;
  echo_preset?: string | null;
  cachedUrl?: string | null;
}): string | undefined {
  const fromPhotos = primaryQualifyingUploadedProfilePhoto(args.profile_photos);
  if (fromPhotos) return fromPhotos;

  const avatar = trimmed(args.avatar_url);
  if (isLoadableUploadedAvatar(avatar)) return avatar;

  const cached = trimmed(args.cachedUrl);
  if (isLoadableUploadedAvatar(cached)) return cached;

  const preset = [
    normalizeEchoPreset(args.echo_preset) ?? "",
    isAvatarPresetValue(avatar) ? avatar : "",
    isAvatarPresetValue(cached) ? cached : "",
  ]
    .map((value) => trimmed(value))
    .find((value) => isAvatarPresetValue(value) && Boolean(avatarDisplayUrl(value)));

  return preset;
}

/**
 * Circle face already in memory: loadable upload, then a stored Echo preset.
 * Does not invent a preset from a name or id.
 * When `profilePhotos` is provided, the first qualifying upload wins.
 */
export function resolveCircleAvatarSource(args: {
  url?: string | null;
  echoPreset?: string | null;
  cachedUrl?: string | null;
  profilePhotos?: string[] | null;
}): string | undefined {
  return resolvePrimaryProfileFaceUrl({
    avatar_url: args.url,
    profile_photos: args.profilePhotos,
    echo_preset: args.echoPreset,
    cachedUrl: args.cachedUrl,
  });
}
