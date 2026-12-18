/**
 * Sync embedded post.author display after profile display name / username / Echo changes.
 * Clears stale caches and patches visible feed items by author_id.
 *
 * Arch-4B.1: Echo omit vs null; identical identity → null patch.
 * Arch-4B.2: selective Home feed wipe — identity-only events retain persistence.
 */

import { applyPostPatch } from "./applyPostPatch";
import { dataCache } from "./dataCache";
import { clearAllPersistedHomeFeeds } from "./homeFeedListCache";
import {
  clearPersistedProfilePosts,
  type ProfilePostListTab,
} from "./profilePostListCache";

/** How `profile:updated` should treat persisted Home feed caches. */
export type ProfileUpdateFeedInvalidation = "identity" | "structural";

export type ProfileAuthorDisplayPayload = {
  id: string;
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  /**
   * When true, `echo_preset` was present on the event profile (including explicit null).
   * When false/omitted, existing author echo must be preserved.
   */
  echo_preset_included?: boolean;
  echo_preset?: string | null;
  /**
   * When true, `profile_photos` was present on the event profile (including []).
   * When false, existing photo/avatar must be preserved — omit never means removal.
   */
  profile_photos_included?: boolean;
  profile_photos?: string[];
};

/**
 * Classify Home-feed invalidation for a `profile:updated` detail.
 *
 * - `identity`: photo/Echo/display/name — in-place author patch; retain Home persistence.
 * - `structural`: privacy/visibility/authorization — wipe Home persistence (safe default).
 * - `thin`: no parseable profile — no author-list/Home wipe from this helper.
 *
 * Ambiguous legacy events without `feedInvalidation` → structural (safe).
 */
export function classifyProfileUpdateFeedInvalidation(
  detail: unknown,
): "identity" | "structural" | "thin" {
  if (!detail || typeof detail !== "object") return "thin";
  const d = detail as Record<string, unknown>;
  const flagged = d.feedInvalidation;
  if (flagged === "identity" || flagged === "structural") return flagged;

  const profile = d.profile;
  if (!profile || typeof profile !== "object") return "thin";

  // Parseable profile without an explicit flag — retain prior wipe behavior.
  return "structural";
}

const PROFILE_POST_TABS: ProfilePostListTab[] = [
  "created",
  "interacted",
  "saved",
];

export function parseProfileAuthorDisplayPayload(
  detail: unknown
): ProfileAuthorDisplayPayload | null {
  if (!detail || typeof detail !== "object") return null;
  const profile = (detail as { profile?: unknown }).profile;
  if (!profile || typeof profile !== "object") return null;
  const p = profile as Record<string, unknown>;
  if (typeof p.user_id !== "string" || !p.user_id) return null;
  if (typeof p.id !== "string" || !p.id) return null;

  const echoIncluded = Object.prototype.hasOwnProperty.call(p, "echo_preset");
  let echo_preset: string | null | undefined;
  if (echoIncluded) {
    echo_preset =
      typeof p.echo_preset === "string"
        ? p.echo_preset
        : p.echo_preset === null
          ? null
          : null;
  }

  const photosIncluded = Object.prototype.hasOwnProperty.call(
    p,
    "profile_photos",
  );
  let profile_photos: string[] | undefined;
  if (photosIncluded) {
    profile_photos = Array.isArray(p.profile_photos)
      ? p.profile_photos.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
  }

  return {
    id: p.id,
    user_id: p.user_id,
    username: typeof p.username === "string" ? p.username : null,
    display_name: typeof p.display_name === "string" ? p.display_name : null,
    avatar_url: typeof p.avatar_url === "string" ? p.avatar_url : null,
    ...(echoIncluded
      ? { echo_preset_included: true as const, echo_preset: echo_preset ?? null }
      : { echo_preset_included: false as const }),
    ...(photosIncluded
      ? {
          profile_photos_included: true as const,
          profile_photos: profile_photos ?? [],
        }
      : { profile_photos_included: false as const }),
  };
}

export type InvalidateProfileDisplayCachesOptions = {
  /**
   * When true (default), clear all persisted Home feeds + in-memory feed cache.
   * Identity-only updates pass false and rely on in-place author patches.
   */
  wipeHomeFeed?: boolean;
};

/**
 * Clear caches that embed author display objects.
 * Home persistence wipe is opt-in via {@link InvalidateProfileDisplayCachesOptions.wipeHomeFeed}.
 */
export async function invalidateCachesAfterProfileDisplayUpdate(
  userId: string,
  options?: InvalidateProfileDisplayCachesOptions,
): Promise<void> {
  if (!userId) return;

  dataCache.delete(`profile_created_${userId}`);
  dataCache.delete(`profile_interacted_${userId}`);
  dataCache.delete(`profile_saved_${userId}`);

  for (const tab of PROFILE_POST_TABS) {
    clearPersistedProfilePosts(tab, userId);
  }

  const wipeHome = options?.wipeHomeFeed !== false;
  if (wipeHome) {
    clearAllPersistedHomeFeeds();
    await dataCache.clearFeedCache();
  }
}

/**
 * Patch one post item when it belongs to the updated profile.
 * Skips anonymous posts. Returns null when no patch is needed (including identical identity).
 */
export function patchPostAuthorForProfileUpdate<T extends Record<string, unknown>>(
  item: T,
  profile: ProfileAuthorDisplayPayload
): T | null {
  if (item.is_anonymous === true) return null;

  const authorId = item.author_id;
  if (typeof authorId !== "string" || authorId !== profile.user_id) return null;

  const existing =
    item.author && typeof item.author === "object"
      ? (item.author as Record<string, unknown>)
      : null;

  const nextId =
    profile.id || (typeof existing?.id === "string" ? existing.id : "");
  const hadEchoKey = existing != null && "echo_preset" in existing;
  const prevEcho =
    hadEchoKey &&
    (typeof existing?.echo_preset === "string" || existing?.echo_preset === null)
      ? (existing.echo_preset as string | null)
      : undefined;

  const authorPatch: {
    id: string;
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
    echo_preset?: string | null;
  } = {
    id: nextId,
    username: profile.username,
    display_name: profile.display_name,
    avatar_url: profile.avatar_url,
  };

  if (profile.echo_preset_included) {
    authorPatch.echo_preset = profile.echo_preset ?? null;
  } else if (hadEchoKey) {
    authorPatch.echo_preset = prevEcho ?? null;
  }

  if (
    existing &&
    existing.id === authorPatch.id &&
    existing.username === authorPatch.username &&
    existing.display_name === authorPatch.display_name &&
    existing.avatar_url === authorPatch.avatar_url &&
    (!("echo_preset" in authorPatch) ||
      existing.echo_preset === authorPatch.echo_preset)
  ) {
    return null;
  }

  return applyPostPatch(item, {
    author: authorPatch,
  }) as T;
}

/** Listen for profile:updated with a full profile payload (display fields). */
export function onProfileAuthorDisplayUpdated(
  handler: (profile: ProfileAuthorDisplayPayload) => void
): () => void {
  const wrapped = (e: Event) => {
    const profile = parseProfileAuthorDisplayPayload(
      (e as CustomEvent).detail
    );
    if (profile) handler(profile);
  };
  window.addEventListener("profile:updated", wrapped);
  return () => window.removeEventListener("profile:updated", wrapped);
}
