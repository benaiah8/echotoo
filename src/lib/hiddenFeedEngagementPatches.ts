/**
 * Deferred engagement patches for ProgressiveFeed while Home stays mounted but hidden
 * (persistent tab). Avoids engagement-driven setState until visibility restores.
 *
 * Structural / privacy / content patches are not deferred (caller applies immediately).
 * Pending entries never insert posts — flush only patches existing rows.
 */

import { applyPostPatch } from "./applyPostPatch";
import type { PostPatch } from "./postEvents";

/** Must apply immediately (privacy, authorship, content, boost). */
const IMMEDIATE_PATCH_KEYS: ReadonlyArray<keyof PostPatch> = [
  "visibility",
  "author_id",
  "author",
  "caption",
  "tags",
  "selected_dates",
  "rsvp_capacity",
  "is_recurring",
  "recurrence_days",
  "activities",
  "first_image_url",
  "has_images",
  "image_count",
  "social_discovery_boosted_at",
  "updated_at",
  "media_order",
  "discovery_place_id",
  "discovery_country_code",
  "discovery_label",
  "discovery_timezone",
];

const ENGAGEMENT_PATCH_KEYS: ReadonlyArray<keyof PostPatch> = [
  "likesDelta",
  "likeCount",
  "effectiveLikeCount",
  "viewerLiked",
  "savesDelta",
  "saveCount",
  "effectiveSaveCount",
  "viewerSaved",
  "commentsDelta",
  "commentCount",
  "viewerFollowStatus",
  "ratingAverage",
  "ratingCount",
  "effectiveRatingAverage",
  "effectiveRatingCount",
  "viewerRating",
  "ratingEnabled",
];

export type HiddenEngagementPendingEntry = {
  patch: PostPatch;
  /**
   * Emit-order seq from the feed listener. Only used after Realtime snapshot
   * supersession so later emits are not older in-flight fetches.
   */
  seq: number;
};

export type HiddenEngagementPendingMap = Map<
  string,
  HiddenEngagementPendingEntry
>;

export function createHiddenEngagementPendingMap(): HiddenEngagementPendingMap {
  return new Map();
}

/** True when the patch only touches engagement / follow / rating fields. */
export function isEngagementOnlyPostPatch(patch: PostPatch): boolean {
  if (!patch || typeof patch !== "object") return false;
  let sawEngagement = false;
  for (const key of Object.keys(patch) as Array<keyof PostPatch>) {
    if (patch[key] === undefined) continue;
    if (IMMEDIATE_PATCH_KEYS.includes(key)) return false;
    if (ENGAGEMENT_PATCH_KEYS.includes(key)) {
      sawEngagement = true;
      continue;
    }
    // Unknown keys: treat as immediate (conservative).
    return false;
  }
  return sawEngagement;
}

/**
 * Merge two patches for the same post. `later` is a newer emit (post-supersession).
 * Absolute fields in `later` replace; deltas accumulate only when `later` has no absolute.
 */
export function mergePostPatches(earlier: PostPatch, later: PostPatch): PostPatch {
  const out: PostPatch = { ...earlier };

  const applyAbsoluteOrDelta = (
    absKey:
      | "likeCount"
      | "saveCount"
      | "commentCount"
      | "effectiveLikeCount"
      | "effectiveSaveCount",
    deltaKey: "likesDelta" | "savesDelta" | "commentsDelta"
  ) => {
    if (typeof later[absKey] === "number") {
      (out as PostPatch)[absKey] = later[absKey] as number;
      delete (out as PostPatch)[deltaKey];
      return;
    }
    if (later[deltaKey] !== undefined) {
      if (typeof out[absKey] === "number") {
        (out as PostPatch)[absKey] = Math.max(
          0,
          (out[absKey] as number) + (later[deltaKey] as number)
        );
        delete (out as PostPatch)[deltaKey];
      } else {
        (out as PostPatch)[deltaKey] =
          ((out[deltaKey] as number | undefined) ?? 0) +
          (later[deltaKey] as number);
      }
    }
  };

  applyAbsoluteOrDelta("likeCount", "likesDelta");
  applyAbsoluteOrDelta("saveCount", "savesDelta");
  applyAbsoluteOrDelta("commentCount", "commentsDelta");

  if (typeof later.effectiveLikeCount === "number") {
    out.effectiveLikeCount = later.effectiveLikeCount;
  }
  if (typeof later.effectiveSaveCount === "number") {
    out.effectiveSaveCount = later.effectiveSaveCount;
  }

  if (later.viewerLiked !== undefined) out.viewerLiked = later.viewerLiked;
  if (later.viewerSaved !== undefined) out.viewerSaved = later.viewerSaved;
  if (later.viewerFollowStatus !== undefined) {
    out.viewerFollowStatus = later.viewerFollowStatus;
  }
  if (later.ratingAverage !== undefined) out.ratingAverage = later.ratingAverage;
  if (later.ratingCount !== undefined) out.ratingCount = later.ratingCount;
  if (later.effectiveRatingAverage !== undefined) {
    out.effectiveRatingAverage = later.effectiveRatingAverage;
  }
  if (later.effectiveRatingCount !== undefined) {
    out.effectiveRatingCount = later.effectiveRatingCount;
  }
  if (later.viewerRating !== undefined) out.viewerRating = later.viewerRating;
  if (later.ratingEnabled !== undefined) out.ratingEnabled = later.ratingEnabled;

  for (const key of IMMEDIATE_PATCH_KEYS) {
    if (later[key] !== undefined) {
      (out as Record<string, unknown>)[key] = later[key] as unknown;
    }
  }

  return out;
}

/**
 * Enqueue for a retained post only. Capacity is tied to retained feed size so
 * we never drop a patch for a still-mounted post (no silent required-state loss).
 * Returns false if not enqueued (caller should apply immediately or ignore).
 */
export function enqueueHiddenEngagementPatch(
  pending: HiddenEngagementPendingMap,
  postId: string,
  patch: PostPatch,
  opts: {
    nextSeq: number;
    retainedPostIds: ReadonlySet<string>;
  }
): boolean {
  if (!postId || !isEngagementOnlyPostPatch(patch)) return false;
  if (!opts.retainedPostIds.has(postId)) return false;

  const existing = pending.get(postId);
  if (existing && opts.nextSeq < existing.seq) {
    // Stale emit relative to already-queued newer emit — ignore.
    return false;
  }

  const merged = existing
    ? mergePostPatches(existing.patch, patch)
    : { ...patch };
  pending.set(postId, { patch: merged, seq: opts.nextSeq });

  // Drop entries for posts no longer retained (deleted / pruned / blocked).
  for (const id of [...pending.keys()]) {
    if (!opts.retainedPostIds.has(id)) pending.delete(id);
  }

  return true;
}

export function clearHiddenEngagementPending(
  pending: HiddenEngagementPendingMap
): void {
  pending.clear();
}

export function deleteHiddenEngagementPendingPost(
  pending: HiddenEngagementPendingMap,
  postId: string
): void {
  pending.delete(postId);
}

export function deleteHiddenEngagementPendingByAuthor(
  pending: HiddenEngagementPendingMap,
  authorId: string,
  items: ReadonlyArray<{ id: string; author_id?: string | null }>
): void {
  for (const item of items) {
    if (item.author_id === authorId) pending.delete(item.id);
  }
}

/** Soft-refresh head rows are server-fresh — pending must not overwrite them. */
export function dropHiddenEngagementPendingForIds(
  pending: HiddenEngagementPendingMap,
  postIds: Iterable<string>
): void {
  for (const id of postIds) pending.delete(id);
}

/**
 * Apply all pending patches in one pass. Never inserts posts.
 * Clears the map. Returns the same array reference if nothing changed.
 */
export function flushHiddenEngagementPatchesToItems<
  T extends Record<string, unknown> & { id: string },
>(items: T[], pending: HiddenEngagementPendingMap): T[] {
  if (!pending.size || !items.length) {
    pending.clear();
    return items;
  }

  let changed = false;
  const next = items.map((item) => {
    const entry = pending.get(item.id);
    if (!entry) return item;
    changed = true;
    return applyPostPatch(item, entry.patch) as T;
  });

  pending.clear();
  return changed ? next : items;
}
