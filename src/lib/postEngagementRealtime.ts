/**
 * Central Supabase Realtime listener for post engagement (cross-account sync).
 * Debounces per post, fetches authoritative snapshot, emits absolute patches via post:changed.
 */

import type { RealtimePostgresChangesPayload } from "@supabase/supabase-js";
import { supabase } from "./supabaseClient";
import { authorizeConversationMembersRealtime, watchConversationMembersRealtime } from "./conversationMembersRealtimeAuth";
import {
  createEngagementRecoveryState,
  reduceEngagementRecovery,
  type EngagementRecoveryState,
} from "./postEngagementRealtimeRecovery";
import { emitPostChanged, type PostPatch } from "./postEvents";
import { fetchPostEngagementSnapshot } from "../api/queries/fetchPostEngagementSnapshot";
import { invalidatePostDetailCache } from "../api/queries/getPostById";
import { isDraftPostId } from "./drafts";
import { getSessionGeneration, sessionStillOwns } from "./sessionOwnership";
import {
  beginSnapshotFetch,
  canEmitSnapshot,
  clearSnapshotGenState,
  createSnapshotGenState,
  markSnapshotEmitted,
} from "./postEngagementSnapshotOrdering";

const CHANNEL_NAME = "post-engagement-sync";
const DEBOUNCE_MS = 350;
/** Posts this session already patched. Recovery refetches these, not the feed. */
const RECONCILE_POST_CAP = 12;

let activeViewerId: string | null = null;
let stopWatch: (() => void) | null = null;
let stopVisibility: (() => void) | null = null;
let recovery: EngagementRecoveryState = createEngagementRecoveryState();
const recentPostIds: string[] = [];
const debounceTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Per-post fetch gens + last successfully emitted gen (cleared on stop). */
const snapshotGenState = createSnapshotGenState();

function resolvePostId(
  payload: RealtimePostgresChangesPayload<Record<string, unknown>>
): string | null {
  const row = (payload.new ?? payload.old) as Record<string, unknown> | null;
  if (!row) return null;
  const postId = row.post_id ?? row.id;
  return typeof postId === "string" ? postId : null;
}

export function shouldHandlePostsUpdate(
  payload: RealtimePostgresChangesPayload<Record<string, unknown>>
): boolean {
  const n = payload.new as Record<string, unknown> | null | undefined;
  const o = payload.old as Record<string, unknown> | null | undefined;
  if (!n) return false;
  if (!o) return true;
  // like_count is maintained by trg_post_likes_refresh_count. A change wakes the
  // existing snapshot fetch, so a later post_likes SELECT restriction can drop
  // the like-row subscription after installed clients ship this listener.
  const keys = [
    "like_count",
    "rating_average",
    "rating_count",
    "rating_enabled",
  ] as const;
  return keys.some((k) => n[k] !== o[k]);
}

function rememberPost(postId: string) {
  const existing = recentPostIds.indexOf(postId);
  if (existing >= 0) recentPostIds.splice(existing, 1);
  recentPostIds.push(postId);
  if (recentPostIds.length > RECONCILE_POST_CAP) recentPostIds.shift();
}

function scheduleEngagementRefresh(postId: string) {
  if (isDraftPostId(postId)) return;
  const capturedGeneration = getSessionGeneration();
  rememberPost(postId);
  const existing = debounceTimers.get(postId);
  if (existing) clearTimeout(existing);
  debounceTimers.set(
    postId,
    setTimeout(() => {
      debounceTimers.delete(postId);
      if (!sessionStillOwns(capturedGeneration)) return;
      void flushEngagementSnapshot(postId);
    }, DEBOUNCE_MS)
  );
}

async function flushEngagementSnapshot(postId: string) {
  const viewerId = activeViewerId;
  if (!viewerId) return;

  // Assign a fetch gen. Emit if this gen is newer than last *successful* emit —
  // a failed newer fetch must not discard a still-useful older success.
  const gen = beginSnapshotFetch(snapshotGenState, postId);

  const snap = await fetchPostEngagementSnapshot(postId, viewerId);
  if (activeViewerId !== viewerId) return;
  if (!snap || !canEmitSnapshot(snapshotGenState, postId, gen, true)) return;

  const patch: PostPatch = {
    likeCount: snap.likeCount,
    saveCount: snap.saveCount,
    effectiveLikeCount: snap.effectiveLikeCount,
    effectiveSaveCount: snap.effectiveSaveCount,
    commentCount: snap.commentCount,
    viewerLiked: snap.viewerLiked,
    viewerSaved: snap.viewerSaved,
    ratingAverage: snap.ratingAverage,
    ratingCount: snap.ratingCount,
    effectiveRatingAverage: snap.effectiveRatingAverage,
    effectiveRatingCount: snap.effectiveRatingCount,
    viewerRating: snap.viewerRating,
  };
  if (snap.ratingEnabled !== null) {
    patch.ratingEnabled = snap.ratingEnabled;
  }

  invalidatePostDetailCache(postId);
  emitPostChanged(postId, patch);
  markSnapshotEmitted(snapshotGenState, postId, gen);
}

function attachListeners(ch: ReturnType<typeof supabase.channel>) {
  const onEngagementTable = (
    payload: RealtimePostgresChangesPayload<Record<string, unknown>>
  ) => {
    const postId = resolvePostId(payload);
    if (postId) scheduleEngagementRefresh(postId);
  };

  ch.on(
    "postgres_changes",
    {
      event: "INSERT",
      schema: "public",
      table: "post_likes",
    },
    onEngagementTable
  )
    .on(
      "postgres_changes",
      {
        event: "DELETE",
        schema: "public",
        table: "post_likes",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "saved_posts",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "DELETE",
        schema: "public",
        table: "saved_posts",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "INSERT",
        schema: "public",
        table: "comments",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "comments",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "DELETE",
        schema: "public",
        table: "comments",
      },
      onEngagementTable
    )
    .on(
      "postgres_changes",
      {
        event: "UPDATE",
        schema: "public",
        table: "posts",
      },
      (payload: RealtimePostgresChangesPayload<Record<string, unknown>>) => {
        if (!shouldHandlePostsUpdate(payload)) return;
        const postId = resolvePostId(payload);
        if (postId) scheduleEngagementRefresh(postId);
      }
    );
}

function applyRecovery(
  viewerUserId: string,
  event: Parameters<typeof reduceEngagementRecovery>[1],
  requestReplace?: () => void
) {
  const decision = reduceEngagementRecovery(recovery, event);
  recovery = decision.state;
  if (decision.setAuth) {
    void authorizeConversationMembersRealtime(
      viewerUserId,
      () => activeViewerId === viewerUserId
    );
  }
  if (decision.replace) requestReplace?.();
  if (decision.reconcile) void reconcileKnownPosts(viewerUserId);
}

async function reconcileKnownPosts(viewerUserId: string) {
  const ids = recentPostIds.slice();
  try {
    for (const postId of ids) {
      if (activeViewerId !== viewerUserId) return;
      await flushEngagementSnapshot(postId);
    }
  } finally {
    if (activeViewerId === viewerUserId) {
      applyRecovery(viewerUserId, { type: "reconcile-finished" });
    }
  }
}

/**
 * Start listening for engagement changes. Idempotent for the same viewer id.
 * Call after session is established.
 */
export function startPostEngagementRealtime(viewerUserId: string): void {
  if (!viewerUserId) return;
  if (stopWatch && activeViewerId === viewerUserId) return;

  stopPostEngagementRealtime();
  activeViewerId = viewerUserId;
  recovery = createEngagementRecoveryState();

  if (typeof document !== "undefined") {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") return;
      applyRecovery(viewerUserId, { type: "foreground" });
    };
    document.addEventListener("visibilitychange", onVisibility);
    stopVisibility = () => {
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  stopWatch = watchConversationMembersRealtime({
    expectedUserId: viewerUserId,
    isCurrent: () => activeViewerId === viewerUserId,
    subscribe: (hooks) => {
      const ch = supabase.channel(CHANNEL_NAME);
      attachListeners(ch);
      ch.subscribe((status) => {
        if (import.meta.env.DEV && status === "SUBSCRIBED") {
          console.debug("[postEngagementRealtime] subscribed");
        }
        if (status === "CHANNEL_ERROR") {
          console.warn("[postEngagementRealtime] channel error");
        }
        applyRecovery(viewerUserId, { type: "status", status }, hooks?.requestReplace);
      });
      return ch;
    },
  });
}

/**
 * Tear down channel and pending debouncers (logout / unmount).
 */
export function stopPostEngagementRealtime(): void {
  debounceTimers.forEach((t) => clearTimeout(t));
  debounceTimers.clear();
  clearSnapshotGenState(snapshotGenState);
  recentPostIds.splice(0, recentPostIds.length);
  recovery = createEngagementRecoveryState();
  stopVisibility?.();
  stopVisibility = null;
  stopWatch?.();
  stopWatch = null;
  activeViewerId = null;
}
