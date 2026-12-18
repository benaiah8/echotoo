/**
 * [OPTIMIZATION FILE: Phase 3]
 *
 * This file contains the unified cache invalidation system.
 *
 * Optimizations included:
 * - Cache: Unified invalidation for all related caches
 * - Event: Event-based cache invalidation
 * - Smart: Only clears what's needed, updates when possible
 *
 * Related optimizations:
 * - See: src/lib/requestManager.ts for request deduplication
 */

import { clearCachedProfile, setCachedProfile } from "./profileCache";
import { clearCachedFollowStatus } from "./followStatusCache";
import {
  clearCachedFollowRequestStatus,
  clearAllFollowRequestStatusCache,
} from "./followRequestStatusCache";
import { clearCachedFollowCounts } from "./followCountsCache";
import { clearCachedNotificationSettings } from "./notificationSettingsCache";
import { clearPrivacyCache } from "./postPrivacyFilter";
import { dataCache } from "./dataCache";
import { clearCachedAvatar } from "./avatarCache";
import { clearMutualFriendsCache } from "./mutualFriendsCache";
import { invalidatePostDetailCache } from "../api/queries/getPostById";
import { invalidatePairUpForPost } from "./pairUpCache";
import { clearCachedRSVPData } from "./rsvpCache";
import {
  classifyProfileUpdateFeedInvalidation,
  invalidateCachesAfterProfileDisplayUpdate,
  parseProfileAuthorDisplayPayload,
} from "./profileAuthorSync";

const DEBUG_CACHE_INVALIDATION = false;

/**
 * [OPTIMIZATION: Phase 3 - Cache] Cache relationship mapping
 * Why: Maps which caches need to be invalidated when a profile changes
 */
interface CacheRelationships {
  profile: string[]; // Related profile IDs
  followStatus: string[]; // Profile IDs involved in follow relationships
  followRequestStatus: string[]; // Profile IDs involved in follow requests
  followCounts: string[]; // Profile IDs whose counts need updating
  notificationSettings: string[]; // Profile IDs whose notification settings changed
  privacy: string[]; // Profile IDs whose privacy settings changed
  posts: string[]; // User IDs whose posts need refreshing
  avatar: string[]; // User IDs whose avatars changed
}

/**
 * [OPTIMIZATION: Phase 3 - Cache] Unified cache invalidation function
 * Why: Single function to invalidate all related caches, prevents cache inconsistencies
 *
 * @param profileId - The profile ID that changed
 * @param relationships - Which related caches to invalidate
 * @param updateData - Optional: Update cache instead of invalidating (prevents flicker)
 */
export function invalidateRelatedCaches(
  profileId: string,
  relationships: Partial<CacheRelationships> = {},
  updateData?: {
    profile?: any;
    followStatus?: { viewerId: string; targetId: string; status: any };
    followCounts?: { profileId: string; following: number; followers: number };
    avatar?: { userId: string; avatarUrl: string };
  }
): void {
  if (DEBUG_CACHE_INVALIDATION) {
    console.log(
      "[CacheInvalidation] Invalidating caches for profile:",
      profileId,
      relationships
    );
  }

  // [OPTIMIZATION: Phase 3 - Smart] Update cache instead of invalidating when possible
  // Why: Prevents flicker, shows updated data immediately
  if (updateData?.profile) {
    setCachedProfile(updateData.profile);
    if (DEBUG_CACHE_INVALIDATION) {
      console.log(
        "[CacheInvalidation] Updated profile cache instead of invalidating"
      );
    }
  } else if (relationships.profile?.includes(profileId)) {
    clearCachedProfile(profileId);
  }

  // Invalidate follow status caches
  if (relationships.followStatus) {
    relationships.followStatus.forEach((id) => {
      clearCachedFollowStatus(id);
    });
  }

  // Invalidate follow request status caches
  if (
    relationships.followRequestStatus &&
    relationships.followRequestStatus.length > 0
  ) {
    // Note: followRequestStatus cache requires both follower and following IDs
    // For now, we clear all if any profile in the relationship changes
    // In production, you'd want to track both IDs for more precise clearing
    // Clear all follow request status cache when any relationship changes
    // This is safe because follow request status is checked frequently
    clearAllFollowRequestStatusCache();
  }

  // Invalidate follow counts caches
  if (relationships.followCounts) {
    relationships.followCounts.forEach((id) => {
      clearCachedFollowCounts(id);
    });
  }

  // Invalidate notification settings caches
  if (relationships.notificationSettings) {
    relationships.notificationSettings.forEach((id) => {
      clearCachedNotificationSettings(id);
    });
  }

  // Invalidate privacy caches
  if (relationships.privacy) {
    relationships.privacy.forEach((id) => {
      clearPrivacyCache(id);
    });
  }

  // Invalidate profile posts caches
  // [PHASE D.1] Use dataCache instead of profilePostsCache
  if (relationships.posts) {
    relationships.posts.forEach((userId) => {
      dataCache.delete(`profile_created_${userId}`);
      dataCache.delete(`profile_interacted_${userId}`);
      dataCache.delete(`profile_saved_${userId}`);
    });
  }

  // Invalidate avatar caches
  if (relationships.avatar) {
    relationships.avatar.forEach((userId) => {
      clearCachedAvatar(userId);
    });
  }
}

/**
 * [OPTIMIZATION: Phase 3 - Event] Event-based cache invalidation
 * Why: Automatically invalidates caches when profile or follow status changes
 */
export function setupCacheInvalidationListeners(): void {
  // Listen for profile updates
  window.addEventListener("profile:updated", (event: any) => {
    const profileId = event.detail?.id;
    if (!profileId) return;

    if (DEBUG_CACHE_INVALIDATION) {
      console.log("[CacheInvalidation] Profile updated event:", profileId);
    }

    const profilePayload = parseProfileAuthorDisplayPayload(event.detail);
    const postsUserId = profilePayload?.user_id ?? null;
    const feedKind = classifyProfileUpdateFeedInvalidation(event.detail);

    // Do not clear profile row here — FullScreenProfileCreation / editors write fresh
    // data first; clearing caused stale UI and races with OwnProfilePage. Still
    // refresh counts and post list caches.
    invalidateRelatedCaches(profileId, {
      followCounts: [profileId],
      posts: postsUserId ? [postsUserId] : [],
    });

    // Thin / XP-only: no author payload → no Home wipe.
    // Identity-only: targeted author list caches; retain Home persistence.
    // Structural / ambiguous: full Home wipe (privacy/visibility safety).
    if (postsUserId && feedKind !== "thin") {
      invalidateCachesAfterProfileDisplayUpdate(postsUserId, {
        wipeHomeFeed: feedKind === "structural",
      }).catch((error) => {
        console.warn(
          "[CacheInvalidation] Failed to clear author display caches:",
          error
        );
      });
    }
  });

  // Listen for follow status changes
  window.addEventListener("follow:changed", (event: any) => {
    const targetId = event.detail?.targetId;
    if (!targetId) return;

    if (DEBUG_CACHE_INVALIDATION) {
      console.log("[CacheInvalidation] Follow changed event:", targetId);
    }

    // Invalidate follow-related caches
    invalidateRelatedCaches(targetId, {
      followStatus: [targetId],
      followCounts: [targetId],
    });
  });
}

/**
 * [OPTIMIZATION: Phase 3 - Smart] Smart cache invalidation for profile updates
 * Why: Only invalidates what's needed, updates when possible
 */
export function invalidateProfileCaches(
  profileId: string,
  changes: {
    profile?: boolean;
    followStatus?: boolean;
    followCounts?: boolean;
    privacy?: boolean;
    avatar?: boolean;
    posts?: boolean;
  } = {}
): void {
  const relationships: Partial<CacheRelationships> = {};

  if (changes.profile) relationships.profile = [profileId];
  if (changes.followStatus) relationships.followStatus = [profileId];
  if (changes.followCounts) relationships.followCounts = [profileId];
  if (changes.privacy) relationships.privacy = [profileId];
  if (changes.avatar) relationships.avatar = [profileId];
  if (changes.posts) relationships.posts = [profileId];

  invalidateRelatedCaches(profileId, relationships);
}

/**
 * [OPTIMIZATION: Phase 3 - Smart] Smart cache invalidation for follow changes
 * Why: Only invalidates follow-related caches, not everything
 */
export function invalidateFollowCaches(
  followerId: string,
  followingId: string
): void {
  invalidateRelatedCaches(followerId, {
    followStatus: [followerId, followingId],
    followCounts: [followerId, followingId],
    followRequestStatus: [followerId, followingId],
  });

  // [OPTIMIZATION: Phase 1.2 - Horizontal Rail] Clear mutual friends cache for both users
  // Why: Mutual friends list changes when follow relationships change
  try {
    clearMutualFriendsCache(followerId);
    clearMutualFriendsCache(followingId);
  } catch (error) {
    console.warn(
      "[CacheInvalidation] Failed to clear mutual friends cache:",
      error
    );
  }
}

/**
 * [Step 5] Invalidate caches after like/unlike.
 * Touches: post detail (is_liked), feed (cards), profile interacted tab.
 */
export function invalidateOnLike(postId: string, userId: string): void {
  invalidatePostDetailCache(postId);
  dataCache.delete(`profile_interacted_${userId}`);
  dataCache.clearFeedCache().catch(() => {});
}

/**
 * Save and unsave already patch mounted bookmarks through post:changed.
 * Saved collection membership is reconciled separately. Do not drop the Home
 * feed cache for a bookmark change.
 */
export function invalidateOnSave(postId: string, _userId: string): void {
  invalidatePostDetailCache(postId);
}

/**
 * [Step 5] Invalidate caches after RSVP change.
 * Touches: post detail (rsvp_data), RSVP cache.
 */
export function invalidateOnRSVP(postId: string): void {
  invalidatePostDetailCache(postId);
  clearCachedRSVPData(postId);
}

/**
 * [Step 5] Invalidate caches after add/delete comment.
 * Touches: post detail (comment_count). Comments cache is handled by comments service.
 */
export function invalidateOnComment(postId: string): void {
  invalidatePostDetailCache(postId);
}

/** Drop Pair Up cache for a deleted source post. */
export function invalidateOnPostDelete(postId: string): void {
  invalidatePostDetailCache(postId);
  invalidatePairUpForPost(postId);
  void import("./publishedMedia").then(({ invalidatePublishedMedia }) => {
    invalidatePublishedMedia(postId);
  });
}
