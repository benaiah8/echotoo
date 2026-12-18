import { contentGeographicFromRow } from "../../lib/contentGeographic";
import { authoritativeUpdatedAt } from "../../lib/contentFreshness";
import { supabase } from "../../lib/supabaseClient";
import { trackUsage } from "../../lib/usageAnalytics";
import { requestManager } from "../../lib/requestManager";
import { isDraftPostId } from "../../lib/drafts";
import { getViewerAuthUserId } from "./follows";
import { invalidateOnSave } from "../../lib/cacheInvalidation";
import { recordCollectionMembershipChange } from "../../lib/collectionMembership";
import { emitPostChanged } from "../../lib/postEvents";
import { viewerMutationWasSuperseded } from "../../lib/requestOutcome";
import { getSessionGeneration } from "../../lib/sessionOwnership";
import type { LatestCommentPreview } from "../../lib/latestCommentPreview";
import { normalizeLatestCommentPreview } from "../../lib/latestCommentPreview";

export interface SavedPost {
  id: string;
  user_id: string;
  post_id: string;
  created_at: string;
}

export interface SavedPostWithDetails {
  id: string;
  post_id: string;
  created_at: string;
  posts: {
    id: string;
    caption: string;
    type: "experience" | "hangout";
    visibility: "public" | "friends" | "private";
    is_anonymous: boolean;
    created_at: string;
    author_id: string;
    profiles: {
      username: string;
      display_name: string;
      avatar_url: string;
      /** Compact Echo from get_user_posts_saved_with_related_data (Arch-5B.2b). */
      echo_preset?: string | null;
    };
    activities: {
      id: string;
      activity_type: string;
      image_url: string;
      description: string;
      location_notes: string;
      location_url: string;
      additional_info: any;
      tags: string[];
    }[];
    slot0_location_name?: string | null;
    slot0_location_url?: string | null;
    slot0_key_info?: { title: string; value: string }[] | null;
    latest_comment_preview?: LatestCommentPreview | null;
  };
}

/**
 * Save a post for the current user
 */
export async function savePost(
  postId: string
): Promise<{ data: SavedPost | null; error: any }> {
  try {
    const capturedGeneration = getSessionGeneration();
    const userId = await getViewerAuthUserId();
    if (!userId) throw new Error("Not authenticated");

    // Use upsert to handle duplicate saves gracefully (prevents 409 errors)
    const { data, error } = await supabase
      .from("saved_posts")
      .upsert(
        {
          user_id: userId,
          post_id: postId,
        },
        {
          onConflict: "user_id,post_id", // Handle duplicate constraint
          ignoreDuplicates: false, // Return the existing row if duplicate
        }
      )
      .select("*")
      .single();

    // Invalidate cache when saving
    if (!error) {
      const stale = viewerMutationWasSuperseded(capturedGeneration);
      if (stale) return { data: null, error: stale };
      recordCollectionMembershipChange({
        collection: "saved",
        userId,
        postId,
        member: true,
        generation: capturedGeneration,
      });
      invalidateOnSave(postId, userId);
      emitPostChanged(postId, { viewerSaved: true });
      try {
        trackUsage("post_save");
      } catch {
        /* analytics must not affect save */
      }
    }

    return { data, error };
  } catch (error) {
    console.error("Save post error:", error);
    return { data: null, error };
  }
}

/**
 * Unsave a post for the current user
 */
export async function unsavePost(
  postId: string
): Promise<{ data: any; error: any }> {
  try {
    const capturedGeneration = getSessionGeneration();
    const userId = await getViewerAuthUserId();
    if (!userId) throw new Error("Not authenticated");

    const { data, error } = await supabase
      .from("saved_posts")
      .delete()
      .eq("user_id", userId)
      .eq("post_id", postId);

    // Invalidate cache when unsaving
    if (!error) {
      const stale = viewerMutationWasSuperseded(capturedGeneration);
      if (stale) return { data: null, error: stale };
      recordCollectionMembershipChange({
        collection: "saved",
        userId,
        postId,
        member: false,
        generation: capturedGeneration,
      });
      invalidateOnSave(postId, userId);
      emitPostChanged(postId, { viewerSaved: false });
      try {
        trackUsage("post_unsave");
      } catch {
        /* analytics must not affect unsave */
      }
    }

    return { data, error };
  } catch (error) {
    console.error("Unsave post error:", error);
    return { data: null, error };
  }
}

/**
 * Check if a post is saved by the current user
 */
export async function isPostSaved(
  postId: string
): Promise<{ data: boolean; error: any }> {
  try {
    if (isDraftPostId(postId)) {
      return { data: false, error: null };
    }
    const userId = await getViewerAuthUserId();
    if (!userId) throw new Error("Not authenticated");

    const { data, error } = await supabase
      .from("saved_posts")
      .select("id")
      .eq("user_id", userId)
      .eq("post_id", postId)
      .maybeSingle(); // Use maybeSingle instead of single to handle 0 rows gracefully

    if (error) {
      console.error("Check saved post error:", error);
      return { data: false, error };
    }

    return { data: !!data, error: null };
  } catch (error) {
    console.error("Check saved post error:", error);
    return { data: false, error };
  }
}

/**
 * [OPTIMIZATION: Phase 3.3] Optimized version using PostgreSQL function
 * Returns SavedPostWithDetails format with all related data included
 */
export async function getSavedPostsOptimized(
  userId: string,
  viewerUserId: string | null = null,
  limit = 20,
  offset = 0
): Promise<{
  data: SavedPostWithDetails[] | null;
  error: any;
}> {
  const dedupeKey = `saved_posts_${userId}_${offset}_${limit}_${
    viewerUserId || "null"
  }`;

  try {
    const execResult = await requestManager.execute(
      dedupeKey,
      async (signal: AbortSignal) => {
        if (signal.aborted) throw new Error("Request aborted");

        const { data, error } = await supabase.rpc(
          "get_user_posts_saved_with_related_data",
          {
            p_user_id: userId,
            p_viewer_user_id: viewerUserId || null,
            p_limit: limit,
            p_offset: offset,
          }
        );

        if (signal.aborted) throw new Error("Request aborted");
        return { data, error };
      },
      "high"
    );

    const { data, error } = execResult.data || {
      data: null,
      error: execResult.error,
    };

    if (error) {
      console.error("[getSavedPostsOptimized] RPC error:", error);
      return { data: null, error };
    }

    if (!data || !data.posts) {
      console.warn("[getSavedPostsOptimized] Invalid response structure");
      return { data: null, error: new Error("Missing request result") };
    }

    // Transform PostgreSQL result to SavedPostWithDetails format
    // Pass through like_count, comment_count, is_liked, is_saved, follow_status when RPC returns them
    const result: SavedPostWithDetails[] = data.posts.map((post: any) => ({
      id: post.saved_post_id,
      post_id: post.id,
      created_at: post.saved_at,
      posts: {
        id: post.id,
        caption: post.caption,
        type: post.type,
        visibility: "public" as const, // Default, privacy already filtered in SQL
        is_anonymous: post.is_anonymous || false,
        anonymous_name: post.anonymous_name,
        anonymous_avatar: post.anonymous_avatar,
        created_at: post.created_at,
        author_id: post.author_id,
        profiles: {
          username: post.author?.username || null,
          display_name: post.author?.display_name || null,
          avatar_url: post.author?.avatar_url || null,
          ...(Object.prototype.hasOwnProperty.call(
            post.author ?? {},
            "echo_preset",
          )
            ? { echo_preset: post.author?.echo_preset ?? null }
            : {}),
        },
        activities: post.activities || [],
        like_count: post.like_count,
        save_count: post.save_count,
        effective_like_count: post.effective_like_count,
        effective_save_count: post.effective_save_count,
        comment_count: post.comment_count,
        is_liked: post.is_liked,
        is_saved: post.is_saved,
        follow_status: post.follow_status,
        has_images: post.has_images,
        slot0_location_name: post.slot0_location_name ?? null,
        slot0_location_url: post.slot0_location_url ?? null,
        slot0_key_info: post.slot0_key_info ?? null,
        latest_comment_preview: normalizeLatestCommentPreview(
          post.latest_comment_preview,
        ),
        selected_dates: Array.isArray(post.selected_dates) ? post.selected_dates : null,
        ...contentGeographicFromRow(post),
        ...authoritativeUpdatedAt(post),
      } as SavedPostWithDetails["posts"],
    }));

    if (import.meta.env.DEV) {
      console.log("[saved] getSavedPostsOptimized RETURN", {
        dedupeKey,
        offset,
        limit,
      });
    }
    return { data: result, error: null };
  } catch (error: any) {
    console.error("[getSavedPostsOptimized] Error:", error);
    return { data: null, error };
  }
}
