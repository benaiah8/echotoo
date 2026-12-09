/**
 * Page-0 request attention for the Messages dot.
 * Does not hydrate inbox or request-list React state.
 */
import { listMyGroupUpRequestGroups } from "../api/services/groupUp";
import { listMyOpenPlanRequestGroups } from "../api/services/openPlans";
import { getDmInboxCache } from "./dmInboxCache";
import { sumGroupUpRequestNewCount } from "./groupUpRequestGroupsCache";
import {
  openPlanPendingCount,
  openPlanUnseenCount,
} from "./openPlanRequestSeen";
import { deriveRequestsAttention } from "./requestsAttention";
import { setRequestsAttention } from "./requestsAttentionStore";
import { incomingFollowPendingCount, loadIncomingFollowRequests } from "./incomingFollowRequests";

export async function refreshRequestsAttentionBadge(
  userId: string,
  isCurrent: () => boolean = () => true
): Promise<void> {
  const id = userId.trim();
  if (!id || !isCurrent()) return;
  const [openPlan, groupUp] = await Promise.all([
    listMyOpenPlanRequestGroups({ limit: 20 }).catch(() => null),
    listMyGroupUpRequestGroups({ limit: 20 }).catch(() => null),
  ]);
  if (!isCurrent() || !openPlan || !groupUp) return;
  const followPending = incomingFollowPendingCount();
  let resolvedFollowPending = followPending ?? 0;
  try {
    const follow = await loadIncomingFollowRequests({
      hydrate: false,
      force: true,
    });
    if (!isCurrent()) return;
    if (follow.phase === "ready" || follow.rows.length > 0) {
      resolvedFollowPending = follow.rows.length;
    } else if (followPending != null) {
      resolvedFollowPending = followPending;
    }
  } catch {
    if (followPending == null) resolvedFollowPending = 0;
  }
  let groupPending = 0;
  for (const group of groupUp.groups) {
    groupPending += Math.max(0, Math.floor(group.pending_count || 0));
  }
  const cached = getDmInboxCache(id);
  const unreadDm = cached
    ? cached.conversations.filter(
        (row) => row.is_request && row.unread_count > 0
      ).length
    : 0;
  const { attention } = deriveRequestsAttention({
    unreadRequestConversations: unreadDm,
    openPlanPending: openPlanPendingCount(openPlan.groups),
    openPlanUnseen: openPlanUnseenCount(id, openPlan.groups),
    groupUpPending: groupPending,
    groupUpNew: sumGroupUpRequestNewCount(groupUp.groups),
    incomingFollowPending: resolvedFollowPending,
  });
  if (!isCurrent()) return;
  setRequestsAttention(id, attention);
}
