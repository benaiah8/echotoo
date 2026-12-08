/**
 * Viewer-scoped client cleanup when the session generation changes account.
 * Does not cancel in-flight HTTP. Callers drop those results with
 * `sessionStillOwns` / `SessionSuperseded`. Does not run on token refresh.
 */
import { clearMessagesUnreadStore } from "./messagesUnreadStore";
import { clearMessagesActivitiesAttentionStore } from "./messagesActivitiesAttentionStore";
import { clearRequestsAttention } from "./requestsAttentionStore";
import { clearCompanyAnnouncementStore } from "./companyAnnouncementStore";
import { clearCachedProfile } from "./profileCache";
import { EDIT_POST_DATA_KEY } from "./editPostBootstrap";
import { clearAllFollowStatusCache } from "./followStatusCache";

export function runPreviousAccountCleanup(): void {
  clearMessagesUnreadStore();
  clearMessagesActivitiesAttentionStore();
  clearRequestsAttention();
  clearCompanyAnnouncementStore();
  clearAllFollowStatusCache();

  import("./dataCache").then(({ dataCache }) => {
    dataCache.clearFeedCache().catch((error) => {
      console.warn("[session] Failed to clear feed cache:", error);
    });
  });

  import("./pairUpCache")
    .then(({ invalidateAllPairUpCache }) => {
      invalidateAllPairUpCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear Pair Up cache:", error);
    });
  import("./matchDeckSession")
    .then(({ clearMatchDeckSession }) => {
      clearMatchDeckSession();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear Match Deck session:", error);
    });
  import("./people/discoverCandidateRotation")
    .then(({ clearDiscoverRecentSeenHistory }) => {
      clearDiscoverRecentSeenHistory();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear Discover recent-seen:", error);
    });

  try {
    const profileId = localStorage.getItem("my_profile_id");
    if (profileId) clearCachedProfile(profileId);
    localStorage.removeItem("my_profile_id");
    localStorage.removeItem(EDIT_POST_DATA_KEY);
  } catch (error) {
    console.debug("[session] Failed to clear profile id / edit post data:", error);
  }

  import("./notificationCountCache")
    .then(({ clearAllNotificationCountCache }) => {
      clearAllNotificationCountCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear notification count cache:", error);
    });

  import("./messagesActivitiesVisitPrefs")
    .then(({ clearAllLastActivitiesVisitedAt }) => {
      clearAllLastActivitiesVisitedAt();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear Activities visit prefs:", error);
    });

  import("./notificationListCache")
    .then(({ clearAllNotificationListCaches }) => {
      clearAllNotificationListCaches();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear notification list cache:", error);
    });

  import("./inviteDataCache")
    .then(({ clearAllInviteDataCache }) => {
      clearAllInviteDataCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear invite data cache:", error);
    });

  import("./blockStatusCache")
    .then(({ clearBlockedUserCache }) => {
      clearBlockedUserCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear blocked user cache:", error);
    });

  import("./dmInboxCache")
    .then(({ clearDmInboxCache }) => {
      clearDmInboxCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear DM inbox cache:", error);
    });

  import("./dmMessagesCache")
    .then(({ clearDmMessagesCache }) => {
      clearDmMessagesCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear DM messages cache:", error);
    });

  import("./dmImage/privateImageCache")
    .then(({ clearDmPrivateImageCache }) => {
      clearDmPrivateImageCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear DM private image cache:", error);
    });

  import("./dmConversationParticipantsCache")
    .then(({ clearDmConversationParticipantsCache }) => {
      clearDmConversationParticipantsCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear DM participants cache:", error);
    });

  import("./groupConversationIdentityCache")
    .then(({ clearGroupConversationIdentityCache }) => {
      clearGroupConversationIdentityCache();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear group identity cache:", error);
    });

  import("../api/services/messaging")
    .then(({ clearListMyConversationsInflight }) => {
      clearListMyConversationsInflight();
    })
    .catch((error) => {
      console.warn("[session] Failed to clear listMyConversations inflight:", error);
    });
}
