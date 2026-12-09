/**
 * The follows row is the relationship. Notification rows are delivery.
 * A duplicate insert is not proof of pending or approved.
 * A declined row stays declined until a product decision says otherwise.
 */

export type FollowRowStatus = "pending" | "approved" | "declined";

export type ViewerRelationship =
  | "none"
  | "pending"
  | "following"
  | "friends"
  | "declined";

export function persistedFollowUpdate(
  rows: readonly { status?: string | null }[] | null | undefined,
  expected: "approved" | "declined"
): boolean {
  return !!rows?.some((row) => row.status === expected);
}

export function projectViewerRelationship(
  outgoing: FollowRowStatus | null | undefined,
  incomingApproved: boolean
): ViewerRelationship {
  if (outgoing === "pending") return "pending";
  if (outgoing === "declined") return "declined";
  if (outgoing === "approved") return incomingApproved ? "friends" : "following";
  return "none";
}

export type DuplicateFollowOutcome = {
  error: { message: string; code: string } | null;
  status: "pending" | "approved" | "declined" | null;
};

/** A unique-violation insert must be read back. It is not a successful new request. */
export function outcomeForExistingFollow(
  status: FollowRowStatus | null
): DuplicateFollowOutcome {
  if (status === "pending") return { error: null, status: "pending" };
  if (status === "approved") return { error: null, status: "approved" };
  if (status === "declined") {
    return {
      error: {
        message: "This follow request was declined",
        code: "relationship_declined",
      },
      status: "declined",
    };
  }
  return {
    error: {
      message: "Follow relationship could not be confirmed",
      code: "relationship_unconfirmed",
    },
    status: null,
  };
}

export type IncomingFollowRow = {
  follower_id: string;
  following_id: string;
  created_at: string;
  follower_user_id: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

export type RelationshipNotification = {
  id: string;
  user_id: string;
  actor_id: string | null;
  type: string;
  entity_type: string;
  entity_id: string;
  additional_data: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
  actor?: {
    id: string;
    username: string | null;
    display_name: string | null;
    avatar_url: string | null;
  } | null;
};

/**
 * Pending incoming follows stay visible when no notification was created.
 * An existing notification for the same follower is not duplicated.
 */
/** Activities page length ignores relationship-backed rows so they do not stop the next page. */
export function activityNotificationCount(
  rows: readonly { additional_data?: Record<string, unknown> | null }[]
): number {
  return rows.filter((row) => row.additional_data?.relationship_backed !== true)
    .length;
}

export function activityPageHasMore(
  rows: readonly { additional_data?: Record<string, unknown> | null }[],
  pageSize: number
): boolean {
  return activityNotificationCount(rows) === pageSize;
}

/**
 * The bell stays a "newer than last visit" signal.
 * A pending follow with no notification can light it.
 * A failed follow read must not look like "nothing pending".
 */
export function latestActivityAttentionMs(
  notificationMs: number | null,
  pendingFollowMs: number | null,
  pendingReadFailed: boolean
): number | null | "unchanged" {
  if (pendingReadFailed && notificationMs == null) return "unchanged";
  if (notificationMs == null) return pendingFollowMs;
  if (pendingFollowMs == null) return notificationMs;
  return Math.max(notificationMs, pendingFollowMs);
}

export function mergeIncomingFollowRequests<T extends RelationshipNotification>(
  notifications: readonly T[],
  incoming: readonly IncomingFollowRow[],
  recipientUserId: string
): T[] {
  const covered = new Set<string>();
  for (const notification of notifications) {
    const follower = notification.additional_data?.follower_profile_id;
    if (typeof follower === "string" && follower) covered.add(follower);
  }
  const additions: T[] = [];
  for (const row of incoming) {
    if (covered.has(row.follower_id)) continue;
    covered.add(row.follower_id);
    additions.push({
      id: `follow-row:${row.follower_id}`,
      user_id: recipientUserId,
      actor_id: row.follower_user_id,
      type: "follow",
      entity_type: "post",
      entity_id: row.follower_id,
      additional_data: {
        follow_request_status: "pending",
        follower_profile_id: row.follower_id,
        following_profile_id: row.following_id,
        relationship_backed: true,
      },
      is_read: false,
      created_at: row.created_at,
      actor: row.follower_user_id
        ? {
            id: row.follower_user_id,
            username: row.username,
            display_name: row.display_name,
            avatar_url: row.avatar_url,
          }
        : null,
    } as unknown as T);
  }
  return [...additions, ...notifications].sort((a, b) =>
    a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0
  );
}
