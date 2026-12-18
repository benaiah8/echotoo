/**
 * Viewer-scoped client cleanup when the session generation changes account.
 * In-memory stores clear before this function returns, and App dispatches the
 * new user after that. Async feed storage deletion keeps the current
 * generation's keys. Does not cancel in-flight HTTP.
 */
import { clearMessagesUnreadStore } from "./messagesUnreadStore";
import { clearMessagesActivitiesAttentionStore } from "./messagesActivitiesAttentionStore";
import { clearRequestsAttention } from "./requestsAttentionStore";
import { clearCompanyAnnouncementStore } from "./companyAnnouncementStore";
import { clearCachedProfile } from "./profileCache";
import { EDIT_POST_DATA_KEY } from "./editPostBootstrap";
import { clearAllFollowStatusCache } from "./followStatusCache";
import { dataCache } from "./dataCache";
import { invalidateAllPairUpCache } from "./pairUpCache";
import { clearMatchDeckSession } from "./matchDeckSession";
import { clearDiscoverRecentSeenHistory } from "./people/discoverCandidateRotation";
import { clearAllNotificationCountCache } from "./notificationCountCache";
import { clearAllLastActivitiesVisitedAt } from "./messagesActivitiesVisitPrefs";
import { clearAllNotificationListCaches } from "./notificationListCache";
import { clearAllInviteDataCache } from "./inviteDataCache";
import { clearBlockedUserCache } from "./blockStatusCache";
import { clearDmInboxCache } from "./dmInboxCache";
import { clearDmMessagesCache } from "./dmMessagesCache";
import { clearDmPrivateImageCache } from "./dmImage/privateImageCache";
import { clearDmConversationParticipantsCache } from "./dmConversationParticipantsCache";
import { clearGroupConversationIdentityCache } from "./groupConversationIdentityCache";
import { clearListMyConversationsInflight } from "../api/services/messaging";
import { clearAllCommentsClientCache } from "../api/services/comments";
import { requestManager } from "./requestManager";
import {
  clearViewerIdentityBinding,
  readViewerBinding,
} from "./viewerIdentity";
import { clearPeoplePhotoBrowseGate } from "./peoplePhotoBrowseGate";
import { invalidateProfileByUserIdCache } from "../api/services/follows";

export function runPreviousAccountCleanup(): void {
  requestManager.abandonStaleSessionRequests();
  clearMessagesUnreadStore();
  clearMessagesActivitiesAttentionStore();
  clearRequestsAttention();
  clearCompanyAnnouncementStore();
  clearAllFollowStatusCache();
  invalidateAllPairUpCache();
  clearMatchDeckSession();
  clearDiscoverRecentSeenHistory();
  clearAllNotificationCountCache();
  clearAllLastActivitiesVisitedAt();
  clearAllNotificationListCaches();
  clearAllInviteDataCache();
  clearBlockedUserCache();
  clearDmInboxCache();
  clearDmMessagesCache();
  clearDmPrivateImageCache();
  clearDmConversationParticipantsCache();
  clearGroupConversationIdentityCache();
  clearListMyConversationsInflight();
  clearAllCommentsClientCache();
  // Discover photo-requirement latch must not survive account boundaries.
  clearPeoplePhotoBrowseGate();

  try {
    const binding = readViewerBinding();
    const prevAuthUserId = binding?.authUserId ?? null;
    const profileId = localStorage.getItem("my_profile_id");
    if (profileId) clearCachedProfile(profileId);
    // Drop dedupe + any remaining rows for this auth user so the next login
    // cannot resolve eligibility from a thin prime or stale in-flight promise.
    if (prevAuthUserId) {
      invalidateProfileByUserIdCache(prevAuthUserId);
    }
    clearViewerIdentityBinding();
    localStorage.removeItem(EDIT_POST_DATA_KEY);
  } catch (error) {
    console.debug("[session] Failed to clear profile id / edit post data:", error);
  }

  // Memory feed rows drop before return. Storage deletion is async and
  // skips keys for the generation that is current when the delete runs.
  void dataCache.clearFeedCache().catch((error) => {
    console.warn("[session] Failed to clear feed cache:", error);
  });
}
