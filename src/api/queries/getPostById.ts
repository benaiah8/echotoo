import { supabase } from "../../lib/supabaseClient";
import { contentGeographicFromRow } from "../../lib/contentGeographic";
import { authoritativeUpdatedAt } from "../../lib/contentFreshness";
import { type FeedItem } from "./getPublicFeed";
import { seedSocialActionsFromFeedItem } from "../../lib/seedSocialActionsFromFeed";
import { engagementFields } from "../../lib/postEngagement";

const TTL_MS = 120_000; // 2 minutes

/** Verbose post-detail cache + query logs. Off by default. */
const DEBUG_POST_DETAIL_QUERY = false;
const postDetailDbg = (...a: Parameters<typeof console.log>) => {
  if (!DEBUG_POST_DETAIL_QUERY) return;
  console.log(...a);
};

// In-flight deduplication: concurrent identical requests share one RPC call
const postDetailInFlight = new Map<
  string,
  Promise<{ data: FeedItem | null; error: any }>
>();

// Short TTL in-memory cache: reopening same post within TTL returns cached value
const postDetailCache = new Map<
  string,
  { ts: number; value: { data: FeedItem | null; error: any } }
>();

function cacheKey(postId: string, viewerUserId: string | null): string {
  return `post:${postId}:${viewerUserId ?? "null"}`;
}

// [OPTIMIZATION: Phase 3.4] Optimized version using PostgreSQL function
// Returns post with all related data (follow_status, is_liked, is_saved, rsvp_data, comment_count, etc.)
export async function getPostByIdOptimized(
  postId: string,
  viewerUserId: string | null = null
): Promise<{ data: FeedItem | null; error: any }> {
  if (!postId || postId.startsWith("draft-")) {
    return { data: null, error: { message: "draft_post" } };
  }

  const key = cacheKey(postId, viewerUserId);

  // Cache hit (within TTL)
  const cached = postDetailCache.get(key);
  if (cached && Date.now() - cached.ts < TTL_MS) {
    postDetailDbg("[detail-cache] hit", key);
    if (cached.value.data) {
      seedSocialActionsFromFeedItem(cached.value.data, viewerUserId);
    }
    return cached.value;
  }

  // In-flight: return existing promise
  let promise = postDetailInFlight.get(key);
  if (promise) {
    postDetailDbg("[detail-cache] in-flight", key);
    return promise;
  }

  // Miss: fetch and store
  postDetailDbg("[detail-cache] miss -> fetch", key);
  promise = getPostByIdOptimizedImpl(postId, viewerUserId)
    .then((result) => {
      postDetailCache.set(key, { ts: Date.now(), value: result });
      return result;
    })
    .finally(() => {
      postDetailInFlight.delete(key);
    });
  postDetailInFlight.set(key, promise);
  return promise;
}

/** Deletes all cache and in-flight entries for a post (call after edit/delete) */
export function invalidatePostDetailCache(postId: string): void {
  const prefix = `post:${postId}:`;
  for (const key of Array.from(postDetailCache.keys())) {
    if (key.startsWith(prefix)) postDetailCache.delete(key);
  }
  for (const key of Array.from(postDetailInFlight.keys())) {
    if (key.startsWith(prefix)) postDetailInFlight.delete(key);
  }
}

/** Clears cached post-detail responses for this viewer (e.g. after block/unblock). */
export function invalidatePostDetailCacheForViewer(
  viewerUserId: string | null
): void {
  const suffix = `:${viewerUserId ?? "null"}`;
  for (const key of Array.from(postDetailCache.keys())) {
    if (key.endsWith(suffix)) postDetailCache.delete(key);
  }
  for (const key of Array.from(postDetailInFlight.keys())) {
    if (key.endsWith(suffix)) postDetailInFlight.delete(key);
  }
}

async function getPostByIdOptimizedImpl(
  postId: string,
  viewerUserId: string | null
): Promise<{ data: FeedItem | null; error: any }> {
  try {
    postDetailDbg("[getPostByIdOptimized] Starting query with params:", {
      postId,
      viewerUserId: viewerUserId ? "[REDACTED]" : null,
    });

    const { data, error } = await supabase.rpc(
      "get_post_detail_with_related_data",
      {
        p_post_id: postId,
        p_viewer_user_id: viewerUserId || null,
      }
    );

    if (error) {
      console.error("[getPostByIdOptimized] RPC error:", error);
      return { data: null, error };
    }

    if (!data || !data.post) {
      console.warn("[getPostByIdOptimized] Post not found or access denied");
      return {
        data: null,
        error: { message: "Post not found or access denied" },
      };
    }

    const post = data.post;

    // Map to FeedItem format (compatible with PostDetailBody)
    const feedItem: FeedItem = {
      id: post.id,
      type: post.type,
      caption: post.caption,
      is_anonymous: post.is_anonymous,
      anonymous_name: post.anonymous_name,
      anonymous_avatar: post.anonymous_avatar,
      created_at: post.created_at,
      selected_dates: post.selected_dates,
      ...contentGeographicFromRow(post),
      ...authoritativeUpdatedAt(post),
      tags: post.tags,
      author_id: post.author_id,
      author: post.author,
      follow_status: post.follow_status as
        | "none"
        | "pending"
        | "following"
        | "friends"
        | undefined,
      is_liked: post.is_liked,
      is_saved: post.is_saved,
      ...engagementFields({
        type: post.type,
        like_count: post.like_count,
        effective_like_count: post.effective_like_count,
        save_count: post.save_count,
        effective_save_count: post.effective_save_count,
        rating_average: post.rating_average,
        effective_rating_average: post.effective_rating_average,
        rating_count: post.rating_count,
        effective_rating_count: post.effective_rating_count,
      }),
      comment_count: post.comment_count ?? 0,
      has_images: post.has_images,
      rsvp_data: post.rsvp_data || null,
      // Additional fields for PostDetailBody compatibility
      status: post.status,
      visibility: post.visibility,
      rsvp_capacity: post.rsvp_capacity,
      is_recurring: post.is_recurring,
      recurrence_days: post.recurrence_days,
      rating_enabled: post.rating_enabled,
      viewer_rating: post.viewer_rating ?? null,
      // Activities are included in the post object from PostgreSQL
      activities: post.activities || [],
      duo_own_active:
        typeof post.duo_own_active === "boolean"
          ? post.duo_own_active
          : post.duo_own_active === null
            ? null
            : undefined,
      group_own_active:
        typeof post.group_own_active === "boolean"
          ? post.group_own_active
          : post.group_own_active === null
            ? null
            : undefined,
      discoverable_group_count:
        typeof post.discoverable_group_count === "number" &&
        Number.isFinite(post.discoverable_group_count)
          ? Math.max(0, Math.floor(post.discoverable_group_count))
          : post.discoverable_group_count === null
            ? null
            : undefined,
    };

    seedSocialActionsFromFeedItem(feedItem, viewerUserId || null);

    postDetailDbg("[getPostByIdOptimized] Query result:", {
      postId: feedItem.id,
      hasActivities: feedItem.activities?.length || 0,
      error: null,
    });

    return { data: feedItem, error: null };
  } catch (error: any) {
    console.error("[getPostByIdOptimized] Unexpected error:", error);
    return { data: null, error };
  }
}

// Legacy function - kept for backward compatibility
// [DEPRECATED] Use getPostByIdOptimized for better performance
export async function getPostById(id: string) {
  const { data, error } = await supabase
    .from("posts")
    .select(
      `
  id,
  type,
  caption,
  created_at,
  author_id,
  visibility,
  is_anonymous,
  anonymous_name,
  anonymous_avatar,
  rsvp_capacity,
  selected_dates,
  is_recurring,
  recurrence_days,
  tags,
  author:profiles!posts_author_id_fkey(
    id,
    display_name,
    username,
    avatar_url,
    echo_preset
  ),
  activities:activities(
    title,
    images,
    order_idx,
    location_name,
    location_desc,
    location_url,
    location_notes,
    additional_info,
    tags
  )
`
    )
    .eq("id", id)
    .order("order_idx", { foreignTable: "activities", ascending: true })
    .limit(1)
    .single();
  if (error) throw error;
  return data;
}
