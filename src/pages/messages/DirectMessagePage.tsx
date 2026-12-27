/**
 * Phase 1B/2/3 — persistent 1:1 text DM screen.
 * Load older + Realtime INSERT + debounced mark-read + focus merge.
 */

import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  differenceInCalendarDays,
  format,
  isSameDay,
  isToday,
  isYesterday,
} from "date-fns";
import {
  PiArrowLeft,
  PiBellSlash,
  PiCheck,
  PiGearSix,
  PiPaperPlaneRight,
} from "react-icons/pi";
import toast from "react-hot-toast";
import Avatar from "../../components/ui/Avatar";
import ChooserPillAvatar from "../../components/create/ChooserPillAvatar";
import GroupPeopleSheet from "../../components/messages/GroupPeopleSheet";
import GroupMemberAvatarStack, {
  type GroupMemberAvatarStackMember,
} from "../../components/messages/GroupMemberAvatarStack";
import GroupSettingsSheet from "../../components/messages/GroupSettingsSheet";
import AddPeoplePicker from "../../components/messages/AddPeoplePicker";
import DmImageBubble from "../../components/messages/DmImageBubble";
import DmPrivateImageLightbox from "../../components/messages/DmPrivateImageLightbox";
import { DmComposerImagePlus } from "../../components/messages/DmComposerImagePlus";
import SharedPostMessageCard from "../../components/messages/SharedPostMessageCard";
import MatchContextMessage from "../../components/messages/MatchContextMessage";
import PlanSourceContextBar from "../../components/messages/PlanSourceContextBar";
import MentionSuggestionList from "../../components/notifications/invite-thread/MentionSuggestionList";
import {
  filterMentionParticipants,
  mentionInsertForParticipant,
  parseActiveMentionQuery,
} from "../../components/notifications/invite-thread/inviteThreadMentionAutocomplete";
import type { InviteThreadParticipant } from "../../api/services/inviteThreads";
import ConfirmDialog from "../../components/ui/ConfirmDialog";
import { navigateToPostDetailInApp } from "../../lib/navigateToPostDetailInApp";
import {
  getSessionGeneration,
  sessionStillOwns,
} from "../../lib/sessionOwnership";
import { sharedPostInboxPreview } from "../../lib/messages/sharedPostInboxPreview";
import { getMyGroupUpForConversation } from "../../api/services/groupUp";
import type { GroupUpSourceContext } from "../../lib/people/types";
import {
  collectSharedPostReferenceIds,
  useSharedPostResolution,
} from "../../hooks/useSharedPostResolution";
import {
  NEAR_BOTTOM_THRESHOLD_PX,
  INVITE_THREAD_SCROLL_PAD_TOP_PX,
  CONVERSATION_BOTTOM_FADE_PX,
  useInviteThreadKeyboardLayout,
} from "../../components/notifications/invite-thread/useInviteThreadKeyboardLayout";
import {
  inviteThreadHeaderBackArrowClass,
  inviteThreadHeaderBackButtonClass,
  inviteThreadHeaderSidePillBorderClass,
  inviteThreadHeaderSidePillSizeClass,
} from "../../components/notifications/invite-thread/InviteThreadOverlayLayout";
import { useOverlayEdgeSwipeDismiss } from "../../hooks/useOverlayEdgeSwipeDismiss";
import { useOverlayContentSwipeDismiss } from "../../hooks/useOverlayContentSwipeDismiss";
import { useOverlayBackgroundScrollLock } from "../../hooks/useOverlayBackgroundScrollLock";
import { isNativeApp } from "../../lib/storage/utils/capacitorDetection";
import {
  createClientMessageId,
  DM_MESSAGING_UNAVAILABLE_COPY,
  dissolveGroupConversation,
  getDirectMessagingAccess,
  isDmDirectAccessDeniedError,
  isDmStrangerLimitError,
  leaveConversation,
  listConversationMembers,
  getConversationMessageWindow,
  listGroupMessagePins,
  listMessages,
  markConversationRead,
  PIN_MESSAGE_WINDOW_DEFAULT_LIMIT,
  pinGroupMessage,
  removeConversationMember,
  sendMessage,
  setConversationNotificationsMuted,
  unpinGroupMessage,
  updateGroupDetails,
  updateMessage,
  type ConversationMemberRow,
  type DirectMessagingAccess,
  type GroupMessagePinRow,
  type MessageKind,
  type MessageListCursor,
  type MessageRow,
} from "../../api/services/messaging";
import { sendDirectImageMessage } from "../../api/services/dmImage";
import {
  dmImageAttachmentRejection,
  isDmImageExpired,
  pendingPhotoResolved,
  planIndependentDmComposeSend,
} from "../../lib/dmImage/clientPolicy";
import { rememberDmSenderImagePreview } from "../../lib/dmImage/privateImageCache";
import {
  prepareDmImageFile,
  yieldForDmImageUi,
} from "../../lib/dmImage/prepareDmImage";
import {
  DM_PROGRAMMATIC_SCROLL_IGNORE_MS,
  DM_USER_SCROLL_DELTA_PX,
  movementExceedsScrollIntent,
  shouldIgnoreProgrammaticScroll,
  wheelExceedsScrollIntent,
} from "../../lib/dmImage/dmScrollIntent";
import { isCameraUserCancellation, pickImagesFromLibrary } from "../../lib/mediaAcquisition";
import {
  getProfileByUserId,
  getViewerAuthUserId,
} from "../../api/services/follows";
import {
  appendDmMessageCache,
  getDmMessagesCache,
  isDmMessagesUsable,
  patchDmMessageCache,
  removeDmMessagesCache,
  setDmMessagesCache,
  DM_MESSAGES_FRESH_MS,
} from "../../lib/dmMessagesCache";
import {
  applyMessageEditToList,
  dedupePrepend,
  mergeNewestPage,
  messageKey,
  tipFromMessages,
} from "../../lib/dmMessageMerge";
import {
  decideFailedInitialListHandling,
  inboxTipIsNewerThanThread,
  readInboxLastMessageAt,
  shouldSkipFocusNewestReconcile,
  shouldSkipSoftNewestAfterFailedOpenRecovery,
  threadTipCreatedAtFromMessages,
} from "../../lib/dmThreadReconcile";
import {
  MESSAGE_REPLY_BACKEND_UNAVAILABLE,
  MESSAGE_REPLY_SEND_ENABLED,
  buildComposerReplyTarget,
  copyableTextFromMessage,
  findLoadedReplyParent,
  messageHasReplyQuote,
  messageSupportsReplyActions,
  type ComposerReplyTarget,
} from "../../lib/messages/messageReply";
import {
  MESSAGE_EDIT_BACKEND_UNAVAILABLE,
  canShowMessageEditAction,
  messageShowsEditedMarker,
  type ComposerEditTarget,
} from "../../lib/messages/messageEdit";
import {
  buildOptimisticGroupPinRow,
  canShowMessagePinAction,
  groupPinUserFacingError,
  isPinnedMessageLoaded,
  mergePinnedMessageRows,
  PIN_MESSAGE_NOT_LOADED_COPY,
  removePinnedMessageRow,
} from "../../lib/messages/groupMessagePins";
import {
  groupPinWindowUserFacingError,
  PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY,
  PIN_MESSAGE_WINDOW_JUMP_LOADING_COPY,
  validateAvailablePinMessageWindow,
} from "../../lib/messages/groupMessagePinWindow";
import { decideLoadOlderCompletion } from "../../lib/messages/loadOlderPinWindowGuard";
import { canShowMessageTextSizeAction } from "../../lib/messages/dmMessageTextSize";
import DmMessageActionTarget from "../../components/messages/DmMessageActionTarget";
import DmMessageActionsSheet from "../../components/messages/DmMessageActionsSheet";
import DmGroupPinnedMessagesStrip from "../../components/messages/DmGroupPinnedMessagesStrip";
import DmComposerReplyPreview from "../../components/messages/DmComposerReplyPreview";
import DmComposerEditPreview from "../../components/messages/DmComposerEditPreview";
import DmReplyQuote from "../../components/messages/DmReplyQuote";
import { hapticImpactLight } from "../../lib/hapticsLight";
import type { MenuAnchorRect } from "../../lib/messages/dmMessageActionMenuPosition";
import {
  getDmConversationParticipantsCache,
  participantsEntryToMemberRows,
  removeDmConversationParticipantsCache,
  setDmConversationParticipantsCache,
} from "../../lib/dmConversationParticipantsCache";
import {
  deriveMemberPreviewFromMembers,
  getGroupConversationIdentity,
  setGroupConversationIdentitySourceContext,
  upsertGroupConversationIdentity,
} from "../../lib/groupConversationIdentityCache";
import {
  getDmInboxCache,
  patchDmInboxConversationSummary,
  patchDmInboxIsRequest,
  patchDmInboxNotificationsMuted,
  patchDmInboxUnread,
  removeDmInboxConversation,
  shouldPromoteRequestAfterReply,
} from "../../lib/dmInboxCache";
import {
  applyMessagingIdentityLivePatch,
  patchMessagingGroupMembersArray,
  patchMessagingOtherProfile,
} from "../../lib/messagingIdentityLivePatch";
import {
  isMessagingIdentitySoftStale,
  mergeRemoteGroupMemberIdentities,
  remoteProfileToAuthorPayload,
  resolveGroupIdentitySoftStale,
  shouldIgnoreRemoteIdentityResult,
  shouldStartMessagingIdentityRefresh,
} from "../../lib/messagingIdentityRemoteRefresh";
import { onProfileAuthorDisplayUpdated } from "../../lib/profileAuthorSync";
import {
  clearConversationUnread,
  setActiveConversationId,
} from "../../lib/messagesUnreadStore";
import { invalidateGroupUpIncoming } from "../../lib/groupUpIncomingCache";
import { invalidateGroupUpMemberships } from "../../lib/groupUpMembershipsCache";
import { invalidateGroupUpOwnForPost } from "../../lib/groupUpCache";
import { invalidateGroupUpRequestGroups } from "../../lib/groupUpRequestGroupsCache";
import { invalidateGroupUpSourceList } from "../../lib/groupUpSourceListCache";
import {
  emitConversationPreviewPatch,
  emitInboxRequestPromoted,
  subscribeConversationPreviewPatches,
} from "../../lib/conversationPreviewEvents";
import { logDmRealtime } from "../../lib/messagesRealtimeDebug";
import { useDirectConversationRealtime } from "../../hooks/useDirectConversationRealtime";
import { watchConversationMembersRealtime } from "../../lib/conversationMembersRealtimeAuth";
import { supabase } from "../../lib/supabaseClient";
import { getErrorMessage } from "../../lib/errorHandling";
import { MESSAGES_TAB_REFRESH_EVENT } from "../../lib/homeRefreshEvents";
import { blurActiveEditableFirst } from "../../lib/blurActiveEditableFirst";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import {
  dismissConversationOverlay,
  isGroupManageConversationLaunch,
} from "../../lib/messages/dismissConversationNav";
import { SOCIAL_OVERLAY_LAYER } from "../../lib/socialOverlayLayers";
import { profileByUsername } from "../../router/Paths";

const DM_CONTENT_SWIPE_EXCLUDE_SELECTOR = [
  "[data-no-overlay-swipe]",
  "[data-dm-image-bubble]",
  "img[alt='Photo']",
  "[data-mention-row]",
  "a[href]",
  "button",
  '[role="button"]',
  "input",
  "textarea",
  "select",
  '[contenteditable="true"]',
].join(",");

/** M3B scroll stickiness — pin_bottom / free / pin_anchor (target_message reserved, unused). */
type DmScrollStickiness = "pin_bottom" | "free" | "pin_anchor";

/** Max draft height — matches Invite thread composer. */
const DRAFT_TEXTAREA_MAX_PX = 220;

/** Outer + inner radius when draft is multiline (rounded rect, not stadium). */
const COMPOSER_MULTILINE_CORNER_PX = 21;

/** Single-line composer only — equal inset on all four sides of the outer pill. */
const COMPOSER_PILL_INSET_PX = 6;

/** Shared fixed height for draft shell + send (pill mode). */
const COMPOSER_TRACK_HEIGHT_PX = 34;

/** Textarea line box inside the bordered draft shell (shell has 1px top+bottom border). */
const COMPOSER_PILL_TEXT_LINE_HEIGHT_PX = COMPOSER_TRACK_HEIGHT_PX - 2;

/** Total outer pill height (border-box) in single-line mode. */
const COMPOSER_PILL_OUTER_HEIGHT_PX =
  COMPOSER_TRACK_HEIGHT_PX + 2 * COMPOSER_PILL_INSET_PX + 4;

/** Thin DM composer scroll-pad floor (Invite default remains 148). */
const DM_SCROLL_PAD_BOTTOM_FALLBACK_PX = 76;

type OtherProfile = {
  user_id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  echo_preset: string | null;
};

type LocationState = {
  kind?: "direct" | "group";
  otherUserId?: string;
  otherDisplayName?: string;
  otherUsername?: string;
  otherAvatarUrl?: string;
  /** Instant direct Echo seed from inbox (optional). */
  otherEchoPreset?: string | null;
  memberCount?: number;
  groupTitle?: string;
  /** Instant group avatar stack seed from inbox (camelCase). */
  memberPreview?: GroupMemberAvatarStackMember[];
  isRequest?: boolean;
  notificationsMuted?: boolean;
};

function rpcLikeMessage(error: unknown, fallback: string): string {
  if (isDmDirectAccessDeniedError(error)) {
    return DM_MESSAGING_UNAVAILABLE_COPY;
  }
  if (typeof (error as { message?: string })?.message === "string") {
    return (error as { message: string }).message;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function isQualifyingMessageKind(kind: MessageKind | string): boolean {
  return kind === "text" || kind === "shared_post" || kind === "image";
}

function unlockMessagingAccess(
  prev: DirectMessagingAccess
): DirectMessagingAccess {
  return {
    ...prev,
    unlocked: true,
    can_send: true,
    messages_remaining: null,
    restriction: null,
    is_request: false,
  };
}

function forceWaitingMessagingAccess(
  prev: DirectMessagingAccess | null,
  conversationId: string
): DirectMessagingAccess {
  if (prev) {
    return {
      ...prev,
      unlocked: false,
      can_send: false,
      messages_remaining: 0,
      qualifying_sent_count: Math.max(prev.qualifying_sent_count, 2),
      restriction: "waiting_for_reply",
      is_request: false,
    };
  }
  return {
    conversation_id: conversationId,
    kind: "direct",
    unlocked: false,
    can_send: false,
    qualifying_sent_count: 2,
    messages_remaining: 0,
    restriction: "waiting_for_reply",
    is_request: false,
  };
}

/** Bump local restricted count from previous access (pure). */
function computeBumpedAccess(
  prev: DirectMessagingAccess
): DirectMessagingAccess {
  const nextCount = prev.qualifying_sent_count + 1;
  if (nextCount >= 2) {
    return {
      ...prev,
      qualifying_sent_count: nextCount,
      messages_remaining: 0,
      can_send: false,
      restriction: "waiting_for_reply",
      is_request: false,
    };
  }
  return {
    ...prev,
    qualifying_sent_count: nextCount,
    messages_remaining: Math.max(0, 2 - nextCount),
    can_send: true,
    restriction: null,
  };
}

function partnerFirstName(profile: OtherProfile | null): string {
  const display = profile?.display_name?.trim();
  if (display) return display;
  const username = profile?.username?.trim();
  if (username) return username;
  return "them";
}

function inboxPreviewFromMessage(m: MessageRow): string {
  if (m.message_kind === "image") {
    return isDmImageExpired(m, Date.now()) ? "Photo expired" : "Photo";
  }
  if (m.message_kind === "match_context") {
    return (m.body ?? "").trim().slice(0, 200) || "Match";
  }
  if (m.message_kind === "shared_post") {
    const snap = m.reference_snapshot;
    const postType =
      snap && "post_type" in snap && snap.post_type === "experience"
        ? "experience"
        : "hangout";
    const origin =
      snap && "origin" in snap && snap.origin === "duo" ? "duo" : null;
    return sharedPostInboxPreview({
      note: m.body,
      postType,
      origin,
    });
  }
  return (m.body ?? "").slice(0, 200);
}

/** Mine/other text bubble chrome — shared by plain text and shared_post notes. */
function dmTextBubbleClass(mine: boolean): string {
  return `min-w-0 rounded-[1.15rem] px-3.5 py-2.5 text-[length:var(--dm-bubble-font-size,14px)] leading-snug shadow-sm ${
    mine
      ? "bg-gradient-to-br from-amber-100/95 via-yellow-50/98 to-amber-50/88 text-neutral-900/[0.91] ring-1 ring-amber-200/55 app-dark:from-amber-300/34 app-dark:via-amber-400/22 app-dark:to-amber-500/26 app-dark:text-[var(--text)]/[0.94] app-dark:ring-amber-400/22"
      : "bg-[color-mix(in_oklab,var(--surface-2)_84%,var(--bg))] text-[var(--text)]/88 ring-1 ring-black/[0.04] app-dark:bg-[color-mix(in_oklab,var(--surface-2)_56%,var(--bg))] app-dark:text-[var(--text)]/92 app-dark:ring-white/[0.08]"
  }`;
}

/** Same fill and text as a normal bubble. The ring is replaced by the gradient frame. */
function duoCommentBubbleClass(mine: boolean): string {
  return dmTextBubbleClass(mine)
    .replace(" ring-1 ring-amber-200/55", "")
    .replace(" app-dark:ring-amber-400/22", "")
    .replace(" ring-1 ring-black/[0.04]", "")
    .replace(" app-dark:ring-white/[0.08]", "");
}

/** Border only. Opaque underpaint stops the gradient from tinting the fill. */
const duoCommentFrameClass =
  "min-w-0 max-w-full rounded-[calc(1.15rem+1.5px)] bg-[linear-gradient(115deg,#f97316_0%,#eab308_20%,#22c55e_40%,#22d3ee_60%,#3b82f6_80%,#a855f7_100%)] p-[1.5px]";

function sharedPostNote(body: string): string | null {
  const note = body.trim();
  return note.length > 0 ? note : null;
}

function sharedPostFallbackType(
  m: MessageRow
): "hangout" | "experience" | null {
  const snap = m.reference_snapshot;
  if (!snap || !("post_type" in snap)) return null;
  const t = snap.post_type;
  return t === "hangout" || t === "experience" ? t : null;
}

function isDuoCommentMessage(m: MessageRow): boolean {
  const snap = m.reference_snapshot;
  return (
    m.message_kind === "shared_post" &&
    !!snap &&
    "origin" in snap &&
    snap.origin === "duo"
  );
}

function isMalformedSharedPost(m: MessageRow): boolean {
  if (m.message_kind !== "shared_post") return false;
  const refId = (m.reference_id ?? "").trim();
  if (!refId || m.reference_type !== "post") return true;
  const snap = m.reference_snapshot;
  if (!snap || !("post_type" in snap) || snap.v !== 1) return true;
  if (snap.post_type !== "hangout" && snap.post_type !== "experience") {
    return true;
  }
  return false;
}

function sameLocalCalendarDay(aIso: string, bIso: string): boolean {
  const a = new Date(aIso);
  const b = new Date(bIso);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return false;
  return isSameDay(a, b);
}

/** Centered day-separator label: Today / Yesterday / weekday / short date. */
function formatDmDayLabel(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (isToday(d)) return "Today";
  if (isYesterday(d)) return "Yesterday";
  const daysAgo = differenceInCalendarDays(new Date(), d);
  if (daysAgo >= 0 && daysAgo < 7) return format(d, "EEEE");
  if (d.getFullYear() !== new Date().getFullYear()) {
    return format(d, "MMM d, yyyy");
  }
  return format(d, "MMM d");
}

function formatDmMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return format(d, "p");
}

function shouldShowDaySeparator(
  messages: MessageRow[],
  index: number
): boolean {
  if (index === 0) return true;
  const prev = messages[index - 1];
  const cur = messages[index];
  if (!prev?.created_at || !cur?.created_at) return true;
  return !sameLocalCalendarDay(prev.created_at, cur.created_at);
}

/** Last bubble in a consecutive same-sender run (or before a day boundary). */
function isEndOfSenderRun(messages: MessageRow[], index: number): boolean {
  const cur = messages[index];
  if (!cur) return false;
  const next = messages[index + 1];
  if (!next) return true;
  if (next.sender_user_id !== cur.sender_user_id) return true;
  if (
    cur.created_at &&
    next.created_at &&
    !sameLocalCalendarDay(cur.created_at, next.created_at)
  ) {
    return true;
  }
  return false;
}

/** First bubble in a consecutive same-sender run (or after a day boundary). */
function isStartOfSenderRun(messages: MessageRow[], index: number): boolean {
  const cur = messages[index];
  if (!cur) return false;
  if (index === 0) return true;
  const prev = messages[index - 1];
  if (!prev) return true;
  if (prev.sender_user_id !== cur.sender_user_id) return true;
  if (
    cur.created_at &&
    prev.created_at &&
    !sameLocalCalendarDay(prev.created_at, cur.created_at)
  ) {
    return true;
  }
  return false;
}

function memberPrimaryLabel(m: ConversationMemberRow | undefined): string {
  if (!m) return "Member";
  return (
    m.display_name?.trim() || m.username?.trim() || "Member"
  );
}

function formatMemberCountLabel(count: number): string {
  return count === 1 ? "1 member" : `${count} members`;
}

function conversationMemberToMentionParticipant(
  m: ConversationMemberRow
): InviteThreadParticipant {
  return {
    user_id: m.user_id,
    username: m.username,
    display_name: m.display_name,
    avatar_url: m.avatar_url,
    ...(m.echo_preset !== undefined ? { echo_preset: m.echo_preset } : {}),
  };
}

function sanitizeRouteMemberPreview(
  raw: unknown
): GroupMemberAvatarStackMember[] | null {
  if (!Array.isArray(raw)) return null;
  const out: GroupMemberAvatarStackMember[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const o = item as Record<string, unknown>;
    const userId =
      typeof o.userId === "string"
        ? o.userId.trim()
        : typeof o.user_id === "string"
          ? o.user_id.trim()
          : "";
    if (!userId) continue;
    const member: GroupMemberAvatarStackMember = {
      userId,
      avatarUrl:
        typeof o.avatarUrl === "string"
          ? o.avatarUrl
          : typeof o.avatar_url === "string"
            ? o.avatar_url
            : null,
      displayName:
        typeof o.displayName === "string"
          ? o.displayName
          : typeof o.display_name === "string"
            ? o.display_name
            : null,
      username:
        typeof o.username === "string" ? o.username : null,
    };
    if ("echoPreset" in o) {
      const echo = o.echoPreset;
      if (typeof echo === "string" || echo === null) {
        member.echoPreset = echo;
      }
    } else if ("echo_preset" in o) {
      const echo = o.echo_preset;
      if (typeof echo === "string" || echo === null) {
        member.echoPreset = echo;
      }
    }
    out.push(member);
    if (out.length >= 3) break;
  }
  return out;
}

export default function DirectMessagePage() {
  const { conversationId: conversationIdParam } = useParams<{
    conversationId: string;
  }>();
  const conversationId = (conversationIdParam ?? "").trim();
  const navigate = useNavigate();
  const location = useLocation();
  const locationState = (location.state as LocationState | null) ?? null;
  const routeOtherUserId = locationState?.otherUserId?.trim();
  const routeOtherDisplayName = locationState?.otherDisplayName?.trim() || null;
  const routeOtherUsername = locationState?.otherUsername?.trim() || null;
  const routeOtherAvatarUrl = locationState?.otherAvatarUrl?.trim() || null;
  const routeOtherEchoPreset =
    locationState &&
    Object.prototype.hasOwnProperty.call(locationState, "otherEchoPreset")
      ? typeof locationState.otherEchoPreset === "string"
        ? locationState.otherEchoPreset
        : locationState.otherEchoPreset === null
          ? null
          : undefined
      : undefined;
  const routeMemberCount =
    typeof locationState?.memberCount === "number" &&
    Number.isFinite(locationState.memberCount)
      ? Math.max(0, Math.floor(locationState.memberCount))
      : null;
  const routeGroupTitle = locationState?.groupTitle?.trim() || null;
  const routeMemberPreview = sanitizeRouteMemberPreview(
    locationState?.memberPreview
  );
  const routeKind =
    locationState?.kind === "group" || locationState?.kind === "direct"
      ? locationState.kind
      : null;
  const routeNotificationsMuted =
    typeof locationState?.notificationsMuted === "boolean"
      ? locationState.notificationsMuted
      : null;

  const [viewerUserId, setViewerUserId] = useState<string | null>(null);
  const [conversationKind, setConversationKind] = useState<
    "direct" | "group" | null
  >(() => routeKind);
  const isGroup = conversationKind === "group";
  const [groupTitle, setGroupTitle] = useState<string | null>(routeGroupTitle);
  const [groupDescription, setGroupDescription] = useState<string | null>(
    null
  );
  const [groupCreatedBy, setGroupCreatedBy] = useState<string | null>(null);
  const [groupMembers, setGroupMembers] = useState<ConversationMemberRow[]>(
    []
  );
  const [seededMemberCount, setSeededMemberCount] = useState<number | null>(
    routeMemberCount
  );
  const [notificationsMuted, setNotificationsMuted] = useState(
    routeNotificationsMuted === true
  );
  const [groupUpSourceContext, setGroupUpSourceContext] =
    useState<GroupUpSourceContext | null>(null);
  const [sourceContextExpanded, setSourceContextExpanded] = useState(false);
  const headerDockRef = useRef<HTMLDivElement>(null);
  const [headerDockHeightPx, setHeaderDockHeightPx] = useState(0);
  const [muteBusy, setMuteBusy] = useState(false);
  const [peopleSheetOpen, setPeopleSheetOpen] = useState(false);
  const [peopleManageMode, setPeopleManageMode] = useState(false);
  const [settingsSheetOpen, setSettingsSheetOpen] = useState(false);
  const [addPeopleOpen, setAddPeopleOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [leaveBusy, setLeaveBusy] = useState(false);
  const [dissolveConfirmOpen, setDissolveConfirmOpen] = useState(false);
  const [dissolveBusy, setDissolveBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<{
    userId: string;
    label: string;
  } | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [membershipInactive, setMembershipInactive] = useState(false);
  const [otherUserId, setOtherUserId] = useState<string | null>(
    routeOtherUserId || null
  );
  const [otherProfile, setOtherProfile] = useState<OtherProfile | null>(() => {
    if (!routeOtherUserId) return null;
    if (
      !routeOtherDisplayName &&
      !routeOtherUsername &&
      !routeOtherAvatarUrl &&
      routeOtherEchoPreset === undefined
    ) {
      return null;
    }
    return {
      user_id: routeOtherUserId,
      username: routeOtherUsername,
      display_name: routeOtherDisplayName,
      avatar_url: routeOtherAvatarUrl,
      echo_preset:
        routeOtherEchoPreset !== undefined ? routeOtherEchoPreset : null,
    };
  });
  const [messages, setMessages] = useState<MessageRow[]>([]);
  const { entries: sharedPostEntries, ensureResolved: ensureSharedPostsResolved } =
    useSharedPostResolution(conversationId);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  /** M8.2B — Non-blocking refresh failure while cached messages stay visible. */
  const [newestRefreshError, setNewestRefreshError] = useState<string | null>(
    null
  );
  const [draft, setDraft] = useState("");
  const [composerCaret, setComposerCaret] = useState(0);
  /** M4.4: one active edit target for the shared DM/group composer. */
  const [editTarget, setEditTarget] = useState<ComposerEditTarget | null>(null);
  const [editSaving, setEditSaving] = useState(false);
  /** M3.3: one active reply target for the shared DM/group composer. */
  const [replyTarget, setReplyTarget] = useState<ComposerReplyTarget | null>(
    null
  );
  /** M3.4.1: at most one floating message action menu. */
  const [messageActions, setMessageActions] = useState<{
    message: MessageRow;
    senderLabel: string;
    anchorRect: MenuAnchorRect;
    align: "start" | "end";
    scrollParent: HTMLElement | null;
  } | null>(null);
  /** M6.4A / M6.5A: full pin rows for open group (RPC list; no Realtime). */
  const [groupPins, setGroupPins] = useState<GroupMessagePinRow[]>([]);
  const [groupPinsExpanded, setGroupPinsExpanded] = useState(false);
  const [pinActionBusy, setPinActionBusy] = useState(false);
  const pinListGenRef = useRef(0);
  const pinActionBusyRef = useRef(false);
  /**
   * M6.5B.4 — Anchored historical window mode (Option B).
   * Replaces the rendered timeline with a validated RPC window; latest
   * pagination state is held in latestTimelineSnapshotRef until restore.
   */
  const [pinWindowMode, setPinWindowMode] = useState<{
    targetMessageId: string;
    hasOlder: boolean;
    hasNewer: boolean;
  } | null>(null);
  const pinWindowModeRef = useRef<typeof pinWindowMode>(null);
  pinWindowModeRef.current = pinWindowMode;
  const [pinWindowJumpLoading, setPinWindowJumpLoading] = useState(false);
  const pinWindowLookupGenRef = useRef(0);
  const pinWindowLookupInFlightRef = useRef(false);
  const pendingPinJumpIdRef = useRef<string | null>(null);
  const latestTimelineSnapshotRef = useRef<{
    messages: MessageRow[];
    hasMoreOlder: boolean;
    olderCursor: MessageListCursor | null;
  } | null>(null);
  const hasMoreOlderRef = useRef(false);
  const olderCursorRef = useRef<MessageListCursor | null>(null);
  /** M6.6B — invalidate in-flight Load Older on chat switch / supersede. */
  const loadOlderGenRef = useRef(0);
  const pinnedMessageIds = useMemo(() => {
    const ids = new Set<string>();
    for (const p of groupPins) ids.add(p.message_id);
    return ids;
  }, [groupPins]);
  const [highlightedMessageId, setHighlightedMessageId] = useState<
    string | null
  >(null);
  const highlightClearTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const [mentionSuggestionsDismissed, setMentionSuggestionsDismissed] =
    useState(false);
  const [sending, setSending] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [photoUi, setPhotoUi] = useState<{
    clientMessageId: string;
    previewUrl: string;
    phase: "ready" | "sending" | "failed";
    error: string | null;
  } | null>(null);
  const [photoPreparing, setPhotoPreparing] = useState(false);
  /** M5.6A/B: one private fullscreen image viewer (DM + group). */
  const [privateImageViewer, setPrivateImageViewer] = useState<{
    messageId: string;
    hintSrc: string;
    image_expires_at: string | null;
    image_expired_at: string | null;
  } | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const photoAttemptRef = useRef<{
    clientMessageId: string;
    blob: Blob;
    contentType: "image/jpeg" | "image/webp";
    previewUrl: string;
    /** When true, preview URL was handed to privateImageCache — do not revoke. */
    previewOwnedByCache: boolean;
  } | null>(null);
  const photoBusyRef = useRef(false);
  /** Stable text idempotency key until that text send succeeds or draft body changes. */
  const textClientMessageIdRef = useRef<string | null>(null);
  const textAttemptBodyRef = useRef<string | null>(null);
  const textAttemptReplyIdRef = useRef<string | null>(null);
  const textBusyRef = useRef(false);
  const replyTargetRef = useRef<ComposerReplyTarget | null>(null);
  replyTargetRef.current = replyTarget;
  const editTargetRef = useRef<ComposerEditTarget | null>(null);
  editTargetRef.current = editTarget;
  /** Draft text captured when entering edit mode — restored on Cancel. */
  const draftBeforeEditRef = useRef<string | null>(null);
  const editBusyRef = useRef(false);
  /** Only genuine user scroll movement may flip stickiness to free. */
  const userScrollIntentRef = useRef(false);
  /** Ignore scroll events from programmatic pin / ResizeObserver adjustments. */
  const programmaticScrollIgnoreUntilRef = useRef(0);
  const touchScrollStartRef = useRef<{ x: number; y: number } | null>(null);

  const markProgrammaticScroll = useCallback(() => {
    userScrollIntentRef.current = false;
    programmaticScrollIgnoreUntilRef.current =
      Date.now() + DM_PROGRAMMATIC_SCROLL_IGNORE_MS;
  }, []);
  const [messagingAccess, setMessagingAccess] =
    useState<DirectMessagingAccess | null>(null);
  const [hasMoreOlder, setHasMoreOlder] = useState(false);
  const [olderCursor, setOlderCursor] = useState<MessageListCursor | null>(
    null
  );
  hasMoreOlderRef.current = hasMoreOlder;
  olderCursorRef.current = olderCursor;
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [loadOlderError, setLoadOlderError] = useState<string | null>(null);
  const [composerInputShape, setComposerInputShape] = useState<
    "pill" | "multiline"
  >("pill");

  const pendingScrollRestoreRef = useRef<{
    prevHeight: number;
    prevTop: number;
    returnStickiness: "pin_bottom" | "free";
  } | null>(null);
  /** M3B: scroll stickiness state machine (ref-driven; no UI). */
  const stickinessRef = useRef<DmScrollStickiness>("pin_bottom");
  const shouldPinBottomRef = useRef(true);
  const messageListContentRef = useRef<HTMLDivElement>(null);
  const setStickiness = useCallback((mode: DmScrollStickiness) => {
    stickinessRef.current = mode;
    shouldPinBottomRef.current = mode === "pin_bottom";
  }, []);
  /**
   * M6.5B.4 / M8.2C — Leave anchored window, restore latest contiguous timeline,
   * then soft-reconcile newest (covers tips missed while Realtime only patched
   * the snapshot / inbox during the historical view).
   */
  const restoreLatestFromPinWindow = useCallback(() => {
    // Invalidate in-flight pin lookups and Load Older before swapping timelines.
    pinWindowLookupGenRef.current += 1;
    pinWindowLookupInFlightRef.current = false;
    pendingPinJumpIdRef.current = null;
    setPinWindowJumpLoading(false);
    loadOlderGenRef.current += 1;
    pendingScrollRestoreRef.current = null;

    const snap = latestTimelineSnapshotRef.current;
    latestTimelineSnapshotRef.current = null;

    // Eager exit so Realtime INSERT and reconcile see the latest timeline
    // (state updates alone would leave pinWindowModeRef stale until render).
    pinWindowModeRef.current = null;
    setPinWindowMode(null);

    if (snap) {
      // Eager messagesRef so the immediate soft reconcile merges onto latest,
      // not the historical window still painted until the next render.
      messagesRef.current = snap.messages;
      hasMoreOlderRef.current = snap.hasMoreOlder;
      olderCursorRef.current = snap.olderCursor;
      setMessages(snap.messages);
      setHasMoreOlder(snap.hasMoreOlder);
      setOlderCursor(snap.olderCursor);
    }
    setStickiness("pin_bottom");

    // M8.2C — Existing soft reconcile path (tip-ahead / !syncOk / skip when synced).
    // Do not force: synchronized snapshots skip the network.
    reconcileNewestRef.current?.({ force: false });
  }, [setStickiness]);
  const messagesRef = useRef<MessageRow[]>([]);
  messagesRef.current = messages;
  const messagingAccessRef = useRef<DirectMessagingAccess | null>(null);
  messagingAccessRef.current = messagingAccess;
  const countedQualifyingIdsRef = useRef<Set<string>>(new Set());
  const markReadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastMarkedTipRef = useRef<MessageListCursor | null>(null);
  const accessFetchedAtRef = useRef<number>(0);
  const focusMergeInFlightRef = useRef(false);
  /** M1-0: newest-page listMessages succeeded for this open session (not Realtime health). */
  const newestListSyncOkRef = useRef(false);
  const lastSuccessfulNewestListAtRef = useRef(0);
  const focusMergeGenerationRef = useRef(0);
  const pendingForceReconcileRef = useRef(false);
  /**
   * M8.2B — Initial listMessages failed with usable cache; one auto recovery
   * is allowed for this open cycle (via post-open soft reconcile).
   */
  const failedOpenNewestNeedsRecoveryRef = useRef(false);
  const openNewestAutoRecoveryDoneRef = useRef(false);
  const reconcileNewestRef = useRef<(opts?: { force?: boolean }) => void>(
    () => {}
  );
  const viewerUserIdRef = useRef<string | null>(null);
  viewerUserIdRef.current = viewerUserId;
  /** Arch-5A.1C: invalidate in-flight identity handlers on viewer change / unmount. */
  const identityPatchGenerationRef = useRef(0);
  /** Arch-5A.1D Stage R: separate from message focusMergeGenerationRef. */
  const identityRefreshGenerationRef = useRef(0);
  const identityRefreshInFlightRef = useRef(false);
  /** Bumped on local Stage L apply so late remote responses cannot overwrite. */
  const identityLocalRevisionRef = useRef(0);
  /** Soft-fresh stamp for DM partner / mount-scoped identity. */
  const identityFreshAtRef = useRef<number | null>(null);
  const otherUserIdRef = useRef<string | null>(null);
  otherUserIdRef.current = otherUserId;
  const groupMembersRef = useRef(groupMembers);
  groupMembersRef.current = groupMembers;
  const conversationIdRef = useRef<string | undefined>(conversationId);
  conversationIdRef.current = conversationId;
  const isGroupRef = useRef(isGroup);
  isGroupRef.current = isGroup;
  const membershipInactiveRef = useRef(membershipInactive);
  membershipInactiveRef.current = membershipInactive;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const maybeRefreshParticipantIdentityRef = useRef<() => void>(() => {});
  const draftTextareaRef = useRef<HTMLTextAreaElement>(null);
  const pendingCaretAfterMentionRef = useRef<number | null>(null);

  // Arch-5A.1C Stage L — local profile:updated → mounted messaging identity.
  useEffect(() => {
    const viewer = viewerUserId;
    if (!viewer) return;
    const generation = ++identityPatchGenerationRef.current;
    const unsub = onProfileAuthorDisplayUpdated((payload) => {
      if (identityPatchGenerationRef.current !== generation) return;
      if (viewerUserIdRef.current !== viewer) return;

      applyMessagingIdentityLivePatch(viewer, payload);

      const subject = payload.user_id;
      const touchesPartner = otherUserIdRef.current === subject;
      const touchesMember = groupMembersRef.current.some(
        (m) => m.user_id === subject,
      );

      setOtherProfile((prev) => {
        if (!prev) return prev;
        return patchMessagingOtherProfile(prev, payload);
      });
      setGroupMembers((prev) => patchMessagingGroupMembersArray(prev, payload));

      if (touchesPartner || touchesMember) {
        identityLocalRevisionRef.current += 1;
        identityFreshAtRef.current = Date.now();
      }
    });
    return () => {
      identityPatchGenerationRef.current += 1;
      identityRefreshGenerationRef.current += 1;
      identityRefreshInFlightRef.current = false;
      unsub();
    };
  }, [viewerUserId]);
  const prevMentionAtIndexRef = useRef<number | null>(null);
  const prevMentionQueryRef = useRef<string | null>(null);
  const lastComposerSelectionRef = useRef<{
    start: number;
    end: number;
    valueLength: number;
  }>({ start: 0, end: 0, valueLength: 0 });
  const mentionListboxRef = useRef<HTMLDivElement | null>(null);
  /** Per-conversation: at most one cold members RPC for mentions. */
  const mentionMembersFetchAttemptedRef = useRef<string | null>(null);
  const mentionMembersFetchInFlightRef = useRef(false);
  const threadChannelHealthyRef = useRef(false);

  const patchInboxPreviewFromLiveMessage = useCallback((incoming: MessageRow) => {
    const viewer = viewerUserIdRef.current;
    if (!viewer) return;
    const is_last_from_me = incoming.sender_user_id === viewer;
    const preview = inboxPreviewFromMessage(incoming);
    patchDmInboxConversationSummary(viewer, incoming.conversation_id, {
      last_message_at: incoming.created_at,
      last_message_preview: preview,
      last_message_sender_id: incoming.sender_user_id,
      is_last_from_me,
    });
    emitConversationPreviewPatch({
      conversationId: incoming.conversation_id,
      preview,
      lastMessageAt: incoming.created_at,
      senderUserId: incoming.sender_user_id,
    });
    logDmRealtime("inbox-patch", {
      conversationId: incoming.conversation_id,
      preview,
    });
  }, []);

  useEffect(() => {
    const id = conversationId.trim();
    if (!id) return;
    setActiveConversationId(id);
    return () => {
      setActiveConversationId(null);
    };
  }, [conversationId]);

  /**
   * Synchronously bump restricted access from the live ref + counted-id set.
   * Avoids functional setState races where Realtime marks an id counted before
   * a pending updater runs and returns stale prev (stuck on "1 message left").
   */
  const applyOwnQualifyingBump = useCallback((messageId: string): boolean => {
    const id = (messageId ?? "").trim();
    if (!id) return false;
    if (countedQualifyingIdsRef.current.has(id)) return false;
    const prev = messagingAccessRef.current;
    if (!prev || prev.unlocked || prev.restriction === "blocked") return false;
    countedQualifyingIdsRef.current.add(id);
    const next = computeBumpedAccess(prev);
    messagingAccessRef.current = next;
    setMessagingAccess(next);
    return true;
  }, []);

  const applyUnlockAccess = useCallback(() => {
    const prev = messagingAccessRef.current;
    if (!prev || prev.unlocked) return;
    const next = unlockMessagingAccess(prev);
    messagingAccessRef.current = next;
    setMessagingAccess(next);
  }, []);

  const syncDraftTextareaHeight = useCallback(() => {
    const el = draftTextareaRef.current;
    if (!el) return;
    el.style.height = "0px";
    const scrollH = el.scrollHeight;
    const cs = getComputedStyle(el);
    const pt = parseFloat(cs.paddingTop) || 0;
    const pb = parseFloat(cs.paddingBottom) || 0;
    const fontSize = parseFloat(cs.fontSize || "16");
    let lhParsed = parseFloat(cs.lineHeight);
    if (!Number.isFinite(lhParsed) || lhParsed < 8) {
      lhParsed = fontSize * 1.45;
    }
    const lineHeightPx = lhParsed;

    /** Text block height excluding vertical padding (avoids false multiline from py-*). */
    const innerContentH = scrollH - pt - pb;
    const multiline =
      el.value.includes("\n") || innerContentH > Math.ceil(lineHeightPx * 1.15);

    const next = Math.min(scrollH, DRAFT_TEXTAREA_MAX_PX);
    const minScrollOneLine = Math.ceil(lineHeightPx + pt + pb);
    el.style.height = `${Math.max(next, minScrollOneLine)}px`;

    setComposerInputShape((prev) => {
      const nextShape = multiline ? "multiline" : "pill";
      return prev === nextShape ? prev : nextShape;
    });
  }, []);

  const captureComposerSelection = useCallback(
    (el: HTMLTextAreaElement | null, valueLength: number) => {
      if (!el) return;
      const rawS = el.selectionStart;
      const rawE = el.selectionEnd;
      if (typeof rawS !== "number" || typeof rawE !== "number") return;
      const lo = Math.min(rawS, rawE);
      const hi = Math.max(rawS, rawE);
      lastComposerSelectionRef.current = {
        start: Math.max(0, Math.min(valueLength, lo)),
        end: Math.max(0, Math.min(valueLength, hi)),
        valueLength,
      };
    },
    []
  );

  useLayoutEffect(() => {
    const pending = pendingCaretAfterMentionRef.current;
    if (pending != null) {
      pendingCaretAfterMentionRef.current = null;
      const el = draftTextareaRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(pending, pending);
        setComposerCaret(pending);
        captureComposerSelection(el, el.value.length);
      }
    }
    syncDraftTextareaHeight();
  }, [draft, syncDraftTextareaHeight, captureComposerSelection]);

  useEffect(() => {
    if (!conversationId || conversationKind !== "group") {
      setGroupUpSourceContext(null);
      return;
    }
    const viewer = viewerUserId;
    if (viewer) {
      const cached = getGroupConversationIdentity(viewer, conversationId);
      if (cached?.sourceContext) {
        setGroupUpSourceContext(cached.sourceContext);
      }
    }
    let cancelled = false;
    void getMyGroupUpForConversation(conversationId)
      .then((state) => {
        if (cancelled) return;
        setGroupUpSourceContext(state.sourceContext);
        const v = viewerUserIdRef.current;
        if (v) {
          setGroupConversationIdentitySourceContext(
            v,
            conversationId,
            state.sourceContext
          );
        }
      })
      .catch(() => {
        if (!cancelled) setGroupUpSourceContext(null);
      });
    return () => {
      cancelled = true;
    };
  }, [conversationId, conversationKind, viewerUserId]);

  useEffect(() => {
    setSourceContextExpanded(false);
    setGroupPinsExpanded(false);
  }, [conversationId]);

  const headerDockNeedsExtraMeasure =
    isGroup &&
    !membershipInactive &&
    (!!groupUpSourceContext || groupPins.length > 0);

  useEffect(() => {
    if (!headerDockNeedsExtraMeasure) {
      setHeaderDockHeightPx(0);
      return;
    }
    const el = headerDockRef.current;
    if (!el) return;
    const measure = () => {
      setHeaderDockHeightPx(el.getBoundingClientRect().height);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [
    headerDockNeedsExtraMeasure,
    groupUpSourceContext,
    sourceContextExpanded,
    groupPinsExpanded,
    groupPins.length,
    isGroup,
    groupTitle,
    notificationsMuted,
    membershipInactive,
  ]);

  const planSourceContextExtraPx = headerDockNeedsExtraMeasure
    ? Math.max(
        0,
        Math.ceil(headerDockHeightPx - INVITE_THREAD_SCROLL_PAD_TOP_PX)
      )
    : 0;

  const {
    scrollLayerRef,
    bottomChromeOuterRef,
    bottomChromeContentRef,
    scrollPadTop,
    scrollPadBottom,
    bottomChromeOuterHeightPx,
    composerBottomGap,
    keyboardOpen,
    composerFocused,
    onComposerFocus,
    onComposerBlur,
    scrollToBottomAfterSend,
  } = useInviteThreadKeyboardLayout({
    open: true,
    measureChrome: true,
    remeasureDeps: [
      submitError,
      draft,
      composerInputShape,
      hasMoreOlder,
      planSourceContextExtraPx,
      photoUi?.phase ?? null,
      photoUi?.previewUrl ?? null,
      photoPreparing,
    ],
    scrollPadTopExtraPx: planSourceContextExtraPx,
    scrollPadBottomFallbackPx: DM_SCROLL_PAD_BOTTOM_FALLBACK_PX,
    scrollPadBottomFadePx: CONVERSATION_BOTTOM_FADE_PX,
    shouldPinBottomRef,
  });

  // M3B: only meaningful user scroll movement updates stickiness (not touchstart alone).
  useEffect(() => {
    const el = scrollLayerRef.current;
    if (!el) return;
    userScrollIntentRef.current = false;
    touchScrollStartRef.current = null;

    const onWheel = (event: WheelEvent) => {
      if (wheelExceedsScrollIntent(event.deltaY, DM_USER_SCROLL_DELTA_PX)) {
        userScrollIntentRef.current = true;
      }
    };
    const onTouchStart = (event: TouchEvent) => {
      const touch = event.touches[0];
      if (!touch) return;
      touchScrollStartRef.current = { x: touch.clientX, y: touch.clientY };
    };
    const onTouchMove = (event: TouchEvent) => {
      const start = touchScrollStartRef.current;
      const touch = event.touches[0];
      if (!start || !touch) return;
      if (
        movementExceedsScrollIntent(
          touch.clientX - start.x,
          touch.clientY - start.y,
          DM_USER_SCROLL_DELTA_PX
        )
      ) {
        userScrollIntentRef.current = true;
      }
    };
    const onTouchEnd = () => {
      touchScrollStartRef.current = null;
    };
    const onScroll = () => {
      if (stickinessRef.current === "pin_anchor") return;
      if (
        shouldIgnoreProgrammaticScroll(
          Date.now(),
          programmaticScrollIgnoreUntilRef.current
        )
      ) {
        return;
      }
      if (!userScrollIntentRef.current) return;
      const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (distance > NEAR_BOTTOM_THRESHOLD_PX) {
        setStickiness("free");
      } else {
        setStickiness("pin_bottom");
      }
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: true });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
      el.removeEventListener("scroll", onScroll);
    };
  }, [scrollLayerRef, conversationId, setStickiness]);

  // M3B: content height growth re-pins when pin_bottom (shared_post / images / separators).
  useEffect(() => {
    const content = messageListContentRef.current;
    if (!content) return;
    let prevHeight = content.scrollHeight;
    const ro = new ResizeObserver(() => {
      const nextHeight = content.scrollHeight;
      const delta = nextHeight - prevHeight;
      prevHeight = nextHeight;
      if (delta === 0) return;
      if (stickinessRef.current !== "pin_bottom") return;
      const el = scrollLayerRef.current;
      if (!el) return;
      markProgrammaticScroll();
      el.scrollTop += delta;
    });
    ro.observe(content);
    return () => {
      ro.disconnect();
    };
  }, [scrollLayerRef, conversationId, loading, loadError, markProgrammaticScroll]);

  const dismissConversation = useCallback(() => {
    dismissConversationOverlay(navigate, location.state);
  }, [navigate, location.state]);

  useOverlayBackgroundScrollLock(true);

  const mentionParticipants = useMemo(() => {
    if (!isGroup) return [] as InviteThreadParticipant[];
    return groupMembers.map(conversationMemberToMentionParticipant);
  }, [isGroup, groupMembers]);

  const activeMentionToken = useMemo(() => {
    if (!isGroup || membershipInactive) return null;
    return parseActiveMentionQuery(draft, composerCaret);
  }, [isGroup, membershipInactive, draft, composerCaret]);

  const mentionSuggestions = useMemo(
    () =>
      filterMentionParticipants(
        mentionParticipants,
        viewerUserId,
        activeMentionToken?.query ?? "",
        5
      ),
    [mentionParticipants, viewerUserId, activeMentionToken?.query]
  );

  const showGroupMentionSuggestions =
    isGroup &&
    !membershipInactive &&
    !sending &&
    !loadError &&
    activeMentionToken != null &&
    !mentionSuggestionsDismissed &&
    mentionSuggestions.length > 0;

  useEffect(() => {
    const at = activeMentionToken?.atIndex ?? null;
    const q = activeMentionToken?.query ?? "";
    if (at == null) {
      setMentionSuggestionsDismissed(false);
      prevMentionAtIndexRef.current = null;
      prevMentionQueryRef.current = null;
      return;
    }
    if (
      prevMentionAtIndexRef.current !== null &&
      prevMentionAtIndexRef.current !== at
    ) {
      setMentionSuggestionsDismissed(false);
    }
    if (
      prevMentionQueryRef.current !== null &&
      prevMentionQueryRef.current !== q
    ) {
      setMentionSuggestionsDismissed(false);
    }
    prevMentionAtIndexRef.current = at;
    prevMentionQueryRef.current = q;
  }, [activeMentionToken?.atIndex, activeMentionToken?.query]);

  const gestureDisabled =
    keyboardOpen ||
    composerFocused ||
    peopleSheetOpen ||
    settingsSheetOpen ||
    addPeopleOpen ||
    leaveConfirmOpen ||
    dissolveConfirmOpen ||
    !!removeTarget ||
    !!messageActions ||
    !!privateImageViewer ||
    showGroupMentionSuggestions;

  const { overlayMotionStyle, edgeStripProps, playAnimatedDismiss } =
    useOverlayEdgeSwipeDismiss({
      active: true,
      engageSwipe: true,
      gestureDisabled,
      // M3D.1: Post Details narrow edge — not Invite 42vw strip (blocks avatar taps).
      edgeStripLeftInsetPx: isNativeApp() ? 8 : 12,
      edgeStripZClass: "z-[28]",
      onDismiss: dismissConversation,
      resetToken: conversationId,
    });

  useEffect(() => {
    return subscribeAndroidHardwareBack(() => {
      if (blurActiveEditableFirst()) return;
      // M5.6A: close private image viewer before conversation dismiss.
      if (privateImageViewer) {
        setPrivateImageViewer(null);
        return;
      }
      if (messageActions) {
        setMessageActions(null);
        return;
      }
      if (editTargetRef.current) {
        const restored = draftBeforeEditRef.current;
        draftBeforeEditRef.current = null;
        setEditTarget(null);
        setEditSaving(false);
        editBusyRef.current = false;
        setDraft(restored ?? "");
        setSubmitError(null);
        return;
      }
      if (removeTarget) {
        setRemoveTarget(null);
        return;
      }
      if (leaveConfirmOpen) {
        setLeaveConfirmOpen(false);
        return;
      }
      if (dissolveConfirmOpen) {
        setDissolveConfirmOpen(false);
        return;
      }
      if (addPeopleOpen) {
        setAddPeopleOpen(false);
        return;
      }
      if (settingsSheetOpen) {
        setSettingsSheetOpen(false);
        return;
      }
      if (peopleSheetOpen) {
        setPeopleSheetOpen(false);
        setPeopleManageMode(false);
        return;
      }
      playAnimatedDismiss();
    });
  }, [
    addPeopleOpen,
    dissolveConfirmOpen,
    leaveConfirmOpen,
    messageActions,
    peopleSheetOpen,
    playAnimatedDismiss,
    privateImageViewer,
    removeTarget,
    settingsSheetOpen,
  ]);

  const { panelSwipeProps, contentSwipeMotionStyle } =
    useOverlayContentSwipeDismiss({
      active: true,
      engageSwipe: true,
      gestureDisabled,
      startZoneMaxXVw: 0.45,
      startZoneMaxPx: 180,
      leftInsetPx: isNativeApp() ? 8 : 12,
      excludeSelector: DM_CONTENT_SWIPE_EXCLUDE_SELECTOR,
      commitThresholdPx: 48,
      horizontalLockPx: 12,
      onSwipeCommit: playAnimatedDismiss,
      resetToken: conversationId,
    });

  const effectiveOverlayMotionStyle = contentSwipeMotionStyle
    ? { ...overlayMotionStyle, ...contentSwipeMotionStyle }
    : overlayMotionStyle;

  const scheduleMarkRead = useCallback(
    (tip: MessageListCursor | null) => {
      if (
        typeof document !== "undefined" &&
        document.visibilityState === "hidden"
      ) {
        return;
      }
      if (!conversationId || !tip?.created_at || !tip?.id) return;

      const viewer = viewerUserIdRef.current;
      let localUnread: number | null = null;
      if (viewer) {
        const inbox = getDmInboxCache(viewer);
        const row = inbox?.conversations.find(
          (r) => r.conversation_id === conversationId
        );
        if (row) localUnread = row.unread_count;
      }
      const last = lastMarkedTipRef.current;
      if (
        localUnread === 0 &&
        last &&
        last.id === tip.id &&
        last.created_at === tip.created_at
      ) {
        return;
      }

      if (markReadTimerRef.current) clearTimeout(markReadTimerRef.current);
      markReadTimerRef.current = setTimeout(() => {
        markReadTimerRef.current = null;
        if (
          typeof document !== "undefined" &&
          document.visibilityState === "hidden"
        ) {
          return;
        }
        lastMarkedTipRef.current = {
          created_at: tip.created_at,
          id: tip.id,
        };
        const viewerForPatch = viewerUserIdRef.current;
        if (viewerForPatch) {
          patchDmInboxUnread(viewerForPatch, conversationId, 0);
        }
        clearConversationUnread(conversationId);
        void markConversationRead(conversationId, tip);
      }, 400);
    },
    [conversationId]
  );

  const handleRealtimeInsert = useCallback(
    (incoming: MessageRow) => {
      if (incoming.conversation_id !== conversationId) return;

      const fromSelf =
        !!viewerUserId && incoming.sender_user_id === viewerUserId;
      const qualifying = isQualifyingMessageKind(incoming.message_kind);

      const alreadyInView = messagesRef.current.some(
        (m) =>
          m.id === incoming.id ||
          m.client_message_id === incoming.client_message_id ||
          messageKey(m) === messageKey(incoming)
      );

      // Access transitions even when the row was already appended by handleSend
      // (Realtime must not skip bump/unlock solely because the message list deduped).
      if (qualifying) {
        if (fromSelf) {
          applyOwnQualifyingBump(incoming.id);
        } else if (viewerUserId && incoming.sender_user_id !== viewerUserId) {
          applyUnlockAccess();
        }
      }

      // M6.5B.4: while viewing a disjoint pin window, keep tip inserts on the
      // restored latest snapshot + cache only — never fake continuity in-view.
      if (pinWindowModeRef.current) {
        const snap = latestTimelineSnapshotRef.current;
        if (snap) {
          const alreadyInSnap = snap.messages.some(
            (m) =>
              m.id === incoming.id ||
              m.client_message_id === incoming.client_message_id ||
              messageKey(m) === messageKey(incoming)
          );
          if (!alreadyInSnap) {
            latestTimelineSnapshotRef.current = {
              ...snap,
              messages: [...snap.messages, incoming],
            };
          }
        }
        appendDmMessageCache(
          viewerUserIdRef.current ?? "",
          conversationId,
          incoming
        );
        patchInboxPreviewFromLiveMessage(incoming);
        if (
          incoming.message_kind === "shared_post" &&
          incoming.reference_type === "post" &&
          incoming.reference_id
        ) {
          void ensureSharedPostsResolved([incoming.reference_id]);
        }
        scheduleMarkRead({
          created_at: incoming.created_at,
          id: incoming.id,
        });
        return;
      }

      if (alreadyInView) return;

      setMessages((prev) => {
        if (
          prev.some(
            (m) =>
              m.id === incoming.id ||
              m.client_message_id === incoming.client_message_id
          )
        ) {
          return prev;
        }
        return [...prev, incoming];
      });
      appendDmMessageCache(
        viewerUserIdRef.current ?? "",
        conversationId,
        incoming
      );
      patchInboxPreviewFromLiveMessage(incoming);

      if (
        incoming.message_kind === "shared_post" &&
        incoming.reference_type === "post" &&
        incoming.reference_id
      ) {
        void ensureSharedPostsResolved([incoming.reference_id]);
      }

      if (fromSelf) {
        setStickiness("pin_bottom");
      }
      if (stickinessRef.current === "pin_bottom" || fromSelf) {
        scrollToBottomAfterSend();
      }
      scheduleMarkRead({
        created_at: incoming.created_at,
        id: incoming.id,
      });
    },
    [
      conversationId,
      viewerUserId,
      scrollToBottomAfterSend,
      scheduleMarkRead,
      ensureSharedPostsResolved,
      applyOwnQualifyingBump,
      applyUnlockAccess,
      setStickiness,
      patchInboxPreviewFromLiveMessage,
    ]
  );

  /**
   * M4.3 — Realtime UPDATE: patch body/edited_at in place.
   * Never append, reorder, bump unread, mark-read, or scroll.
   * Tip-only inbox preview refresh keeps last_message_at unchanged.
   */
  const handleRealtimeUpdate = useCallback(
    (incoming: MessageRow) => {
      if (incoming.conversation_id !== conversationId) return;
      if (!(incoming.id ?? "").trim()) return;

      const tipSource = pinWindowModeRef.current
        ? latestTimelineSnapshotRef.current?.messages ?? messagesRef.current
        : messagesRef.current;
      const tip = tipFromMessages(tipSource);
      const isTip = !!tip && tip.id === incoming.id;

      setMessages((prev) => {
        const { messages, patched } = applyMessageEditToList(prev, incoming);
        return patched ? messages : prev;
      });

      if (pinWindowModeRef.current && latestTimelineSnapshotRef.current) {
        const { messages: snapNext, patched } = applyMessageEditToList(
          latestTimelineSnapshotRef.current.messages,
          incoming
        );
        if (patched) {
          latestTimelineSnapshotRef.current = {
            ...latestTimelineSnapshotRef.current,
            messages: snapNext,
          };
        }
      }

      patchDmMessageCache(
        viewerUserIdRef.current ?? "",
        conversationId,
        incoming
      );

      if (!isTip) return;

      const viewer = viewerUserIdRef.current;
      if (!viewer) return;
      const preview = inboxPreviewFromMessage(incoming);
      // Preview only — do not change last_message_at / sender / unread.
      patchDmInboxConversationSummary(viewer, incoming.conversation_id, {
        last_message_preview: preview,
      });
      emitConversationPreviewPatch({
        conversationId: incoming.conversation_id,
        preview,
        // Omit lastMessageAt / senderUserId so inbox preserves sort + sender.
      });
    },
    [conversationId]
  );

  useDirectConversationRealtime({
    conversationId,
    enabled:
      !!conversationId && !loading && !loadError && !membershipInactive,
    onInsert: handleRealtimeInsert,
    onUpdate: handleRealtimeUpdate,
    onStatus: (status) => {
      threadChannelHealthyRef.current = status === "SUBSCRIBED";
    },
  });

  // Own membership becomes inactive while this group is open → exit gracefully.
  useEffect(() => {
    const me = (viewerUserId ?? "").trim();
    const id = conversationId.trim();
    if (
      !me ||
      !id ||
      conversationKind !== "group" ||
      loading ||
      loadError ||
      membershipInactive
    ) {
      return;
    }

    let cancelled = false;
    const stop = watchConversationMembersRealtime({
      expectedUserId: me,
      isCurrent: () => !cancelled && (viewerUserId ?? "").trim() === me,
      subscribe: () =>
        supabase
          .channel(`dm-membership:${id}:${me}`)
          .on(
            "postgres_changes",
            {
              event: "UPDATE",
              schema: "public",
              table: "conversation_members",
              filter: `user_id=eq.${me}`,
            },
            (payload) => {
              const row = payload.new as {
                conversation_id?: string;
                left_at?: string | null;
              };
              if (row.conversation_id !== id) return;
              if (row.left_at == null) return;
              setMembershipInactive(true);
              setPeopleSheetOpen(false);
              setPeopleManageMode(false);
              setSettingsSheetOpen(false);
              setAddPeopleOpen(false);
              setLeaveConfirmOpen(false);
              setDissolveConfirmOpen(false);
              setRemoveTarget(null);
              toast("You are no longer in this group");
              playAnimatedDismiss();
            }
          )
          .subscribe(),
    });

    return () => {
      cancelled = true;
      stop();
    };
  }, [
    viewerUserId,
    conversationId,
    conversationKind,
    loading,
    loadError,
    membershipInactive,
    playAnimatedDismiss,
  ]);

  // Resolve conversation kind + messages (deep-link safe; inbox seeds kind/title for groups).
  useEffect(() => {
    if (!conversationId) {
      setLoading(false);
      setLoadError("Missing conversation.");
      return;
    }

    let cancelled = false;
    /** M8.2B — Track whether this open painted usable cache before list settles. */
    let paintedFromCache = false;

    (async () => {
      setLoading(true);
      setLoadError(null);
      setNewestRefreshError(null);
      setLoadOlderError(null);
      setMembershipInactive(false);
      setPeopleSheetOpen(false);
      setPeopleManageMode(false);
      setSettingsSheetOpen(false);
      setAddPeopleOpen(false);
      setLeaveConfirmOpen(false);
      setDissolveConfirmOpen(false);
      setRemoveTarget(null);
      // Keep inbox-seeded group/direct kind so header does not flash "Message"/"M".
      setConversationKind(routeKind);
      setMessagingAccess(null);
      accessFetchedAtRef.current = 0;
      newestListSyncOkRef.current = false;
      lastSuccessfulNewestListAtRef.current = 0;
      focusMergeGenerationRef.current += 1;
      identityRefreshGenerationRef.current += 1;
      identityRefreshInFlightRef.current = false;
      identityFreshAtRef.current = null;
      pendingForceReconcileRef.current = false;
      failedOpenNewestNeedsRecoveryRef.current = false;
      openNewestAutoRecoveryDoneRef.current = false;
      setNewestRefreshError(null);
      lastMarkedTipRef.current = null;
      countedQualifyingIdsRef.current = new Set();
      setGroupTitle(routeGroupTitle);
      setGroupDescription(null);
      setGroupCreatedBy(null);
      // M3B: restore participant / identity cache for group header (no members RPC on open).
      setGroupMembers([]);
      setSeededMemberCount(routeMemberCount);
      setStickiness("pin_bottom");
      pendingScrollRestoreRef.current = null;
      setComposerCaret(0);
      setReplyTarget(null);
      // Exit edit mode safely on conversation switch; restore unsent draft.
      if (editTargetRef.current) {
        const restored = draftBeforeEditRef.current;
        draftBeforeEditRef.current = null;
        setEditTarget(null);
        setEditSaving(false);
        editBusyRef.current = false;
        setDraft(restored ?? "");
      } else {
        draftBeforeEditRef.current = null;
        setEditTarget(null);
        setEditSaving(false);
        editBusyRef.current = false;
      }
      setMessageActions(null);
      pinListGenRef.current += 1;
      pinActionBusyRef.current = false;
      setPinActionBusy(false);
      setGroupPins([]);
      setGroupPinsExpanded(false);
      pinWindowLookupGenRef.current += 1;
      pinWindowLookupInFlightRef.current = false;
      pendingPinJumpIdRef.current = null;
      latestTimelineSnapshotRef.current = null;
      setPinWindowMode(null);
      setPinWindowJumpLoading(false);
      loadOlderGenRef.current += 1;
      setLoadingOlder(false);
      setHighlightedMessageId(null);
      if (highlightClearTimerRef.current) {
        clearTimeout(highlightClearTimerRef.current);
        highlightClearTimerRef.current = null;
      }
      textAttemptReplyIdRef.current = null;
      setMentionSuggestionsDismissed(false);
      pendingCaretAfterMentionRef.current = null;
      prevMentionAtIndexRef.current = null;
      prevMentionQueryRef.current = null;
      mentionMembersFetchAttemptedRef.current = null;
      mentionMembersFetchInFlightRef.current = false;
      if (routeNotificationsMuted != null) {
        setNotificationsMuted(routeNotificationsMuted);
      }

      try {
        const viewer = await getViewerAuthUserId();
        if (cancelled) return;
        if (!viewer) {
          setLoadError("Not authenticated.");
          setLoading(false);
          return;
        }
        setViewerUserId(viewer);

        const identity = getGroupConversationIdentity(viewer, conversationId);
        if (identity && !cancelled) {
          if (routeKind == null) {
            setConversationKind("group");
          }
          if (identity.title) {
            setGroupTitle((prev) => prev || identity.title);
          }
          if (
            typeof identity.memberCount === "number" &&
            identity.memberCount >= 0
          ) {
            setSeededMemberCount((prev) =>
              prev != null ? prev : identity.memberCount
            );
          }
          if (identity.members && identity.members.length > 0) {
            setGroupMembers(identity.members);
            setSeededMemberCount(identity.members.length);
            identityFreshAtRef.current =
              typeof identity.membersUpdatedAt === "number"
                ? identity.membersUpdatedAt
                : Date.now();
          }
          if (identity.sourceContext) {
            setGroupUpSourceContext(identity.sourceContext);
          }
        }

        if (!identity?.members?.length) {
          // Prefer identity.members (real joined_at). Participants fallback also
          // preserves joined_at after Phase 1 cache corrections.
          const cachedParticipants = getDmConversationParticipantsCache(
            viewer,
            conversationId
          );
          if (cachedParticipants && !cancelled) {
            const rows = participantsEntryToMemberRows(cachedParticipants);
            setGroupMembers(rows);
            setSeededMemberCount(
              cachedParticipants.memberCount > 0
                ? cachedParticipants.memberCount
                : rows.length
            );
            identityFreshAtRef.current = cachedParticipants.updatedAt;
          }
        }

        if (routeKind == null && !identity) {
          const inbox = getDmInboxCache(viewer);
          const cachedRow = inbox?.conversations.find(
            (r) => r.conversation_id === conversationId
          );
          if (cachedRow?.kind === "group") {
            setConversationKind("group");
            if (cachedRow.title?.trim()) {
              setGroupTitle((prev) => prev || cachedRow.title!.trim());
            }
            if (typeof cachedRow.member_count === "number") {
              setSeededMemberCount((prev) =>
                prev != null ? prev : cachedRow.member_count
              );
            }
            upsertGroupConversationIdentity(viewer, conversationId, {
              title: cachedRow.title?.trim() ? cachedRow.title.trim() : null,
              memberCount:
                typeof cachedRow.member_count === "number"
                  ? cachedRow.member_count
                  : null,
            });
          } else if (cachedRow?.kind === "direct") {
            setConversationKind("direct");
          }
        }

        if (routeNotificationsMuted == null) {
          const inbox = getDmInboxCache(viewer);
          const cachedRow = inbox?.conversations.find(
            (r) => r.conversation_id === conversationId
          );
          if (cachedRow) {
            setNotificationsMuted(cachedRow.notifications_muted === true);
          } else {
            const { data: memberRow } = await supabase
              .from("conversation_members")
              .select("notifications_muted")
              .eq("conversation_id", conversationId)
              .eq("user_id", viewer)
              .is("left_at", null)
              .maybeSingle();
            if (!cancelled && memberRow) {
              setNotificationsMuted(
                (memberRow as { notifications_muted?: boolean })
                  .notifications_muted === true
              );
            }
          }
        }

        const cached = getDmMessagesCache(viewer, conversationId);
        const hasCachedMessages = !!(cached && cached.messages.length > 0);
        if (hasCachedMessages && cached) {
          paintedFromCache = true;
          setMessages(cached.messages);
          setHasMoreOlder(cached.hasMoreOlder);
          setOlderCursor(cached.olderCursor);
          setLoading(false);
          void ensureSharedPostsResolved(
            collectSharedPostReferenceIds(cached.messages)
          );
        }

        const { data: conv, error: convErr } = await supabase
          .from("conversations")
          .select(
            "id, kind, title, description, created_by, direct_user_low, direct_user_high"
          )
          .eq("id", conversationId)
          .maybeSingle();

        if (cancelled) return;
        if (convErr) {
          setLoadError(rpcLikeMessage(convErr, "Could not load conversation."));
          setLoading(false);
          return;
        }
        if (!conv) {
          setLoadError("Conversation not found.");
          setLoading(false);
          return;
        }

        const kindRaw =
          typeof conv.kind === "string" ? conv.kind.trim() : "";
        const kind: "direct" | "group" | null =
          kindRaw === "group"
            ? "group"
            : kindRaw === "direct"
              ? "direct"
              : null;
        if (!kind) {
          setLoadError("Unsupported conversation type.");
          setLoading(false);
          return;
        }
        setConversationKind(kind);

        // Always reconcile newest page on open. Paint from cache above; merge
        // when usable so older session pages stay and the inbox tip cannot outrun history.
        const cacheUsable = !!(cached && isDmMessagesUsable(cached));
        const silentMerge = cacheUsable && hasCachedMessages;

        if (kind === "group") {
          setOtherUserId(null);
          setOtherProfile(null);
          setMessagingAccess(null);
          const title =
            typeof conv.title === "string" && conv.title.trim()
              ? conv.title.trim()
              : routeGroupTitle;
          setGroupTitle(title);
          upsertGroupConversationIdentity(viewer, conversationId, {
            title,
            memberCount:
              typeof routeMemberCount === "number" ? routeMemberCount : null,
          });
          const descRaw =
            typeof conv.description === "string" ? conv.description.trim() : "";
          setGroupDescription(descRaw.length > 0 ? descRaw : null);
          const createdBy =
            typeof conv.created_by === "string" && conv.created_by.trim()
              ? conv.created_by.trim()
              : null;
          setGroupCreatedBy(createdBy);

          const sessionGeneration = getSessionGeneration();
          const listResult = await listMessages(conversationId);
          if (cancelled) return;
          if (!sessionStillOwns(sessionGeneration)) {
            setLoading(false);
            return;
          }

          if (listResult.error || !listResult.data) {
            // Keep painted cache; do not advance read on failed newest-page fetch.
            newestListSyncOkRef.current = false;
            const failureMode = decideFailedInitialListHandling(
              hasCachedMessages
            );
            if (failureMode === "blocking_load_error") {
              setLoadError(
                rpcLikeMessage(listResult.error, "Could not load messages.")
              );
            } else {
              // M8.2B — Preserve cache; one post-open soft recovery will run.
              failedOpenNewestNeedsRecoveryRef.current = true;
              openNewestAutoRecoveryDoneRef.current = false;
            }
            setLoading(false);
            return;
          }

          const chronological = [...listResult.data.messages].reverse();
          if (silentMerge && cached) {
            setMessages((prev) => {
              const merged = mergeNewestPage(prev, chronological);
              setDmMessagesCache(
                viewer,
                conversationId,
                merged,
                cached.hasMoreOlder,
                cached.olderCursor
              );
              return merged;
            });
            // Preserve older-page pagination from the painted cache/session.
          } else {
            setMessages(chronological);
            setHasMoreOlder(listResult.data.has_more);
            setOlderCursor(listResult.data.next_cursor);
            setDmMessagesCache(
              viewer,
              conversationId,
              chronological,
              listResult.data.has_more,
              listResult.data.next_cursor
            );
          }
          newestListSyncOkRef.current = true;
          lastSuccessfulNewestListAtRef.current = Date.now();
          void ensureSharedPostsResolved(
            collectSharedPostReferenceIds(chronological)
          );
          scheduleMarkRead(tipFromMessages(chronological));
          setLoading(false);
          return;
        }

        // Direct: resolve partner (route hint optional).
        let resolvedOther = routeOtherUserId || null;
        if (!resolvedOther) {
          const low =
            typeof conv.direct_user_low === "string"
              ? conv.direct_user_low
              : null;
          const high =
            typeof conv.direct_user_high === "string"
              ? conv.direct_user_high
              : null;
          if (low && high) {
            resolvedOther =
              viewer === low ? high : viewer === high ? low : null;
          }
        }
        if (!resolvedOther) {
          setLoadError("Could not resolve the other participant.");
          setLoading(false);
          return;
        }

        setOtherUserId(resolvedOther);

        const seedComplete =
          !!routeOtherUserId &&
          routeOtherUserId === resolvedOther &&
          !!(
            routeOtherDisplayName ||
            routeOtherUsername ||
            routeOtherAvatarUrl ||
            routeOtherEchoPreset !== undefined
          );

        if (seedComplete) {
          setOtherProfile({
            user_id: resolvedOther,
            username: routeOtherUsername,
            display_name: routeOtherDisplayName,
            avatar_url: routeOtherAvatarUrl,
            echo_preset:
              routeOtherEchoPreset !== undefined
                ? routeOtherEchoPreset
                : null,
          });
          identityFreshAtRef.current = Date.now();
        }

        const needProfile = !seedComplete;

        const [listResult, profile, accessResult] = await Promise.all([
          listMessages(conversationId),
          needProfile
            ? getProfileByUserId(resolvedOther)
            : Promise.resolve(null),
          getDirectMessagingAccess(conversationId),
        ]);

        if (cancelled) return;

        const listOk = !listResult.error && !!listResult.data;
        if (!listOk) {
          // Keep painted cache; do not advance read on failed newest-page fetch.
          newestListSyncOkRef.current = false;
          const failureMode = decideFailedInitialListHandling(
            hasCachedMessages
          );
          if (failureMode === "blocking_load_error") {
            setLoadError(
              rpcLikeMessage(listResult.error, "Could not load messages.")
            );
            setLoading(false);
            return;
          }
          // M8.2B — Preserve cache; one post-open soft recovery will run.
          failedOpenNewestNeedsRecoveryRef.current = true;
          openNewestAutoRecoveryDoneRef.current = false;
        } else {
          const chronological = [...listResult.data!.messages].reverse();
          if (silentMerge && cached) {
            setMessages((prev) => {
              const merged = mergeNewestPage(prev, chronological);
              setDmMessagesCache(
                viewer,
                conversationId,
                merged,
                cached.hasMoreOlder,
                cached.olderCursor
              );
              return merged;
            });
            // Preserve older-page pagination from the painted cache/session.
          } else {
            setMessages(chronological);
            setHasMoreOlder(listResult.data!.has_more);
            setOlderCursor(listResult.data!.next_cursor);
            setDmMessagesCache(
              viewer,
              conversationId,
              chronological,
              listResult.data!.has_more,
              listResult.data!.next_cursor
            );
          }
          newestListSyncOkRef.current = true;
          lastSuccessfulNewestListAtRef.current = Date.now();
          void ensureSharedPostsResolved(
            collectSharedPostReferenceIds(chronological)
          );
          scheduleMarkRead(tipFromMessages(chronological));
        }

        if (!accessResult.error && accessResult.data) {
          setMessagingAccess(accessResult.data);
          accessFetchedAtRef.current = Date.now();
        } else if (accessResult.error) {
          console.warn(
            "[DirectMessagePage] getDirectMessagingAccess",
            accessResult.error
          );
        }

        if (needProfile) {
          if (profile) {
            setOtherProfile({
              user_id: profile.user_id,
              username: profile.username,
              display_name: profile.display_name,
              avatar_url: profile.avatar_url,
              echo_preset: profile.echo_preset ?? null,
            });
            identityFreshAtRef.current = Date.now();
          } else {
            setOtherProfile((prev) =>
              prev?.user_id === resolvedOther
                ? prev
                : {
                    user_id: resolvedOther,
                    username: null,
                    display_name: null,
                    avatar_url: null,
                    echo_preset: null,
                  }
            );
          }
        }
      } catch (e) {
        if (!cancelled) {
          const hasVisibleCache =
            paintedFromCache || messagesRef.current.length > 0;
          if (
            decideFailedInitialListHandling(hasVisibleCache) ===
            "preserve_cache_and_recover"
          ) {
            // M8.2B — Do not hide cached timeline behind blocking loadError.
            newestListSyncOkRef.current = false;
            failedOpenNewestNeedsRecoveryRef.current = true;
            openNewestAutoRecoveryDoneRef.current = false;
            setNewestRefreshError(
              rpcLikeMessage(e, "Could not refresh messages.")
            );
          } else {
            setLoadError(rpcLikeMessage(e, "Could not open conversation."));
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    conversationId,
    routeOtherUserId,
    routeOtherDisplayName,
    routeOtherUsername,
    routeOtherAvatarUrl,
    routeOtherEchoPreset,
    routeMemberCount,
    routeGroupTitle,
    routeKind,
    routeNotificationsMuted,
    scheduleMarkRead,
    ensureSharedPostsResolved,
    setStickiness,
  ]);

  // Mounted focus/reconnect: merge newest page; preserve older loaded pages.
  // M1-0: skip only after confirmed list sync + tip covered — never SUBSCRIBED alone.
  useEffect(() => {
    if (!conversationId || loading || loadError || membershipInactive) return;

    const reconcile = async (opts?: { force?: boolean }) => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      // M6.5B.4: do not merge newest page into a disjoint pin window view.
      if (pinWindowModeRef.current) return;
      const force = opts?.force === true;
      if (focusMergeInFlightRef.current) {
        if (force) pendingForceReconcileRef.current = true;
        return;
      }

      const viewer = viewerUserIdRef.current;
      const inboxLastMessageAt = readInboxLastMessageAt(
        viewer,
        conversationId,
        getDmInboxCache
      );
      const threadTipCreatedAt = threadTipCreatedAtFromMessages(
        messagesRef.current
      );
      const tipAhead = inboxTipIsNewerThanThread({
        inboxLastMessageAt,
        threadTipCreatedAt,
      });
      const now = Date.now();

      // M8.2B — After one failed-open auto recovery, do not soft-hammer the network.
      if (
        shouldSkipSoftNewestAfterFailedOpenRecovery({
          force,
          tipAhead,
          autoRecoveryDone: openNewestAutoRecoveryDoneRef.current,
          failedOpenNeedsRecovery: failedOpenNewestNeedsRecoveryRef.current,
          syncOk: newestListSyncOkRef.current,
          lastSuccessfulFetchAt: lastSuccessfulNewestListAtRef.current,
          now,
          freshMs: DM_MESSAGES_FRESH_MS,
        })
      ) {
        return;
      }

      if (
        shouldSkipFocusNewestReconcile({
          force,
          syncOk: newestListSyncOkRef.current,
          lastSuccessfulFetchAt: lastSuccessfulNewestListAtRef.current,
          now,
          freshMs: DM_MESSAGES_FRESH_MS,
          inboxLastMessageAt,
          threadTipCreatedAt,
        })
      ) {
        return;
      }

      const recoveringFailedOpen =
        failedOpenNewestNeedsRecoveryRef.current && !force;

      logDmRealtime("thread-reconcile", {
        conversationId,
        tip_ahead: tipAhead,
        sync_ok: newestListSyncOkRef.current,
        channel_subscribed: threadChannelHealthyRef.current,
        forceMerge: force || tipAhead || !newestListSyncOkRef.current,
        failed_open_recovery: failedOpenNewestNeedsRecoveryRef.current,
      });

      focusMergeInFlightRef.current = true;
      const generation = ++focusMergeGenerationRef.current;
      try {
        const shouldRepinAfterMerge =
          stickinessRef.current === "pin_bottom";

        const accessFresh =
          accessFetchedAtRef.current > 0 &&
          Date.now() - accessFetchedAtRef.current < DM_MESSAGES_FRESH_MS;
        const accessPromise =
          conversationKind === "direct" && !accessFresh
            ? getDirectMessagingAccess(conversationId)
            : null;

        const sessionGeneration = getSessionGeneration();
        const { data, error } = await listMessages(conversationId);
        if (
          generation !== focusMergeGenerationRef.current ||
          !sessionStillOwns(sessionGeneration)
        ) {
          return;
        }
        // M6.6B: same class of race as Load Older — do not merge newest into
        // an anchored pin window (or overwrite its rendered timeline).
        if (pinWindowModeRef.current) {
          return;
        }
        if (error || !data) {
          newestListSyncOkRef.current = false;
          // M8.2B — Bound automatic recovery after a definitive failed attempt.
          if (recoveringFailedOpen) {
            openNewestAutoRecoveryDoneRef.current = true;
          }
          if (failedOpenNewestNeedsRecoveryRef.current) {
            setNewestRefreshError(
              rpcLikeMessage(error, "Could not refresh messages.")
            );
          }
          if (accessPromise) {
            const accessResult = await accessPromise;
            if (
              generation === focusMergeGenerationRef.current &&
              !accessResult.error &&
              accessResult.data
            ) {
              setMessagingAccess(accessResult.data);
              accessFetchedAtRef.current = Date.now();
            }
          }
          return;
        }

        newestListSyncOkRef.current = true;
        lastSuccessfulNewestListAtRef.current = Date.now();
        if (recoveringFailedOpen) {
          openNewestAutoRecoveryDoneRef.current = true;
        }
        failedOpenNewestNeedsRecoveryRef.current = false;
        setNewestRefreshError(null);

        const newestChronological = [...data.messages].reverse();
        setMessages((prev) => {
          const merged = mergeNewestPage(prev, newestChronological);
          if (viewer) {
            setDmMessagesCache(
              viewer,
              conversationId,
              merged,
              hasMoreOlder,
              olderCursor
            );
          }
          return merged;
        });
        void ensureSharedPostsResolved(
          collectSharedPostReferenceIds(newestChronological)
        );
        // Keep hasMoreOlder / olderCursor from current session (do not reset).
        scheduleMarkRead(tipFromMessages(newestChronological));
        if (
          shouldRepinAfterMerge &&
          stickinessRef.current === "pin_bottom"
        ) {
          scrollToBottomAfterSend();
        }

        if (accessPromise) {
          const accessResult = await accessPromise;
          if (
            generation === focusMergeGenerationRef.current &&
            !accessResult.error &&
            accessResult.data
          ) {
            setMessagingAccess(accessResult.data);
            accessFetchedAtRef.current = Date.now();
          }
        }
      } finally {
        focusMergeInFlightRef.current = false;
        if (
          pendingForceReconcileRef.current &&
          generation === focusMergeGenerationRef.current
        ) {
          pendingForceReconcileRef.current = false;
          void reconcile({ force: true });
        }
      }
    };

    reconcileNewestRef.current = (opts) => {
      void reconcile(opts);
    };

    /**
     * Arch-5A.1D Stage R — sibling of message reconcile.
     * Soft-stale identity only; never calls listMessages / reconcile.
     */
    const maybeRefreshParticipantIdentity = () => {
      const visible =
        typeof document === "undefined" ||
        document.visibilityState !== "hidden";
      const viewer = viewerUserIdRef.current;
      const convId = conversationIdRef.current?.trim() || "";
      const group = isGroupRef.current;

      let softStale = false;
      if (group && viewer && convId) {
        softStale = resolveGroupIdentitySoftStale(
          viewer,
          convId,
          identityFreshAtRef.current,
        );
      } else {
        softStale = isMessagingIdentitySoftStale(identityFreshAtRef.current);
      }

      if (
        !shouldStartMessagingIdentityRefresh({
          visible,
          softStale,
          inFlight: identityRefreshInFlightRef.current,
          loading: loadingRef.current,
          membershipInactive: membershipInactiveRef.current,
          hasConversation: Boolean(convId),
          hasViewer: Boolean(viewer),
        })
      ) {
        return;
      }

      identityRefreshInFlightRef.current = true;
      const generationAtStart = identityRefreshGenerationRef.current;
      const localRevisionAtStart = identityLocalRevisionRef.current;
      const viewerAtStart = viewer!;
      const conversationAtStart = convId;

      void (async () => {
        try {
          if (group) {
            const { data, error } =
              await listConversationMembers(conversationAtStart);
            if (
              shouldIgnoreRemoteIdentityResult({
                generationAtStart,
                currentGeneration: identityRefreshGenerationRef.current,
                viewerAtStart,
                currentViewer: viewerUserIdRef.current,
                conversationAtStart,
                currentConversation: conversationIdRef.current ?? null,
                localRevisionAtStart,
                currentLocalRevision: identityLocalRevisionRef.current,
              })
            ) {
              return;
            }
            if (error || !data?.members) return;

            setGroupMembers((prev) => {
              const merged = mergeRemoteGroupMemberIdentities(
                prev,
                data.members,
              );
              if (merged !== prev && viewerUserIdRef.current) {
                setDmConversationParticipantsCache(
                  viewerUserIdRef.current,
                  conversationAtStart,
                  merged,
                );
              }
              return merged;
            });
            identityFreshAtRef.current = Date.now();
            return;
          }

          const partner = otherUserIdRef.current?.trim() || "";
          if (!partner) return;

          const profile = await getProfileByUserId(partner, { force: true });
          if (
            shouldIgnoreRemoteIdentityResult({
              generationAtStart,
              currentGeneration: identityRefreshGenerationRef.current,
              viewerAtStart,
              currentViewer: viewerUserIdRef.current,
              conversationAtStart,
              currentConversation: conversationIdRef.current ?? null,
              localRevisionAtStart,
              currentLocalRevision: identityLocalRevisionRef.current,
            })
          ) {
            return;
          }
          if (!profile || profile.user_id !== partner) return;

          const payload = remoteProfileToAuthorPayload(profile);
          applyMessagingIdentityLivePatch(viewerAtStart, payload);
          setOtherProfile((prev) => {
            if (!prev) {
              return {
                user_id: profile.user_id,
                username: profile.username,
                display_name: profile.display_name,
                avatar_url: profile.avatar_url,
                echo_preset: profile.echo_preset ?? null,
              };
            }
            return patchMessagingOtherProfile(prev, payload);
          });
          identityFreshAtRef.current = Date.now();
        } finally {
          if (generationAtStart === identityRefreshGenerationRef.current) {
            identityRefreshInFlightRef.current = false;
          } else {
            identityRefreshInFlightRef.current = false;
          }
        }
      })();
    };

    maybeRefreshParticipantIdentityRef.current = maybeRefreshParticipantIdentity;

    const onFocus = () => {
      void reconcile({ force: false });
      maybeRefreshParticipantIdentity();
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        if (markReadTimerRef.current) {
          clearTimeout(markReadTimerRef.current);
          markReadTimerRef.current = null;
        }
        return;
      }
      // Same gate as focus — tip/syncOk decide; avoid refetch when already current.
      void reconcile({ force: false });
      maybeRefreshParticipantIdentity();
    };

    const unsubPreview = subscribeConversationPreviewPatches((patch) => {
      if (patch.conversationId.trim() !== conversationId.trim()) return;
      const tipAt = patch.lastMessageAt ?? null;
      if (
        !inboxTipIsNewerThanThread({
          inboxLastMessageAt: tipAt,
          threadTipCreatedAt: threadTipCreatedAtFromMessages(
            messagesRef.current
          ),
        })
      ) {
        return;
      }
      void reconcile({ force: true });
    });

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);

    // M8.2A / M8.2B — One soft post-open reconcile when this open cycle is ready.
    // Covers tip-ahead during the Realtime-off loading gap and the single
    // failed-open-with-cache recovery. Skip gate avoids redundant listMessages
    // when already synced; no continuous retry loop.
    void reconcile({ force: false });
    maybeRefreshParticipantIdentity();

    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      unsubPreview();
      // Invalidate in-flight post-open / focus merges on unmount or re-arm.
      focusMergeGenerationRef.current += 1;
      identityRefreshGenerationRef.current += 1;
      identityRefreshInFlightRef.current = false;
      pendingForceReconcileRef.current = false;
      maybeRefreshParticipantIdentityRef.current = () => {};
      if (reconcileNewestRef.current) {
        reconcileNewestRef.current = () => {};
      }
    };
  }, [
    conversationId,
    conversationKind,
    loading,
    loadError,
    membershipInactive,
    hasMoreOlder,
    olderCursor,
    scrollToBottomAfterSend,
    scheduleMarkRead,
    ensureSharedPostsResolved,
  ]);

  useEffect(() => {
    return () => {
      if (markReadTimerRef.current) clearTimeout(markReadTimerRef.current);
    };
  }, []);

  // Restore scroll after Load older prepend; exit pin_anchor.
  useLayoutEffect(() => {
    const pending = pendingScrollRestoreRef.current;
    if (!pending) return;
    const el = scrollLayerRef.current;
    pendingScrollRestoreRef.current = null;
    if (el) {
      el.scrollTop = el.scrollHeight - pending.prevHeight + pending.prevTop;
    }
    setStickiness(pending.returnStickiness);
  }, [messages, scrollLayerRef, setStickiness]);

  // M3B: pin bottom after initial load / cache paint / newest-tip merge when pin_bottom.
  // messageId deep links are intentionally ignored for scroll (URL may remain).
  const newestTipId =
    messages.length > 0 ? messages[messages.length - 1]?.id ?? null : null;
  useLayoutEffect(() => {
    if (loading || loadError) return;
    if (stickinessRef.current !== "pin_bottom") return;
    markProgrammaticScroll();
    scrollToBottomAfterSend();
  }, [
    loading,
    loadError,
    conversationId,
    newestTipId,
    scrollToBottomAfterSend,
    markProgrammaticScroll,
  ]);

  const handleLoadOlder = useCallback(async () => {
    if (
      !conversationId ||
      !hasMoreOlder ||
      !olderCursor ||
      loadingOlder ||
      loading ||
      pinWindowModeRef.current
    ) {
      return;
    }

    const requestConversationId = conversationId;
    const requestCursor = olderCursor;
    const gen = ++loadOlderGenRef.current;
    setLoadingOlder(true);
    setLoadOlderError(null);
    try {
      const el = scrollLayerRef.current;
      const returnStickiness: "pin_bottom" | "free" =
        stickinessRef.current === "pin_bottom" ? "pin_bottom" : "free";
      setStickiness("pin_anchor");
      if (el) {
        pendingScrollRestoreRef.current = {
          prevHeight: el.scrollHeight,
          prevTop: el.scrollTop,
          returnStickiness,
        };
      }

      const sessionGeneration = getSessionGeneration();
      const { data, error } = await listMessages(
        requestConversationId,
        20,
        requestCursor
      );

      if (!sessionStillOwns(sessionGeneration)) {
        pendingScrollRestoreRef.current = null;
        return;
      }

      // M6.6B: revalidate after await — never merge into an anchored pin window
      // or write a contaminated page into dmMessagesCache.
      const decision = decideLoadOlderCompletion({
        requestConversationId,
        activeConversationId: conversationId,
        requestGeneration: gen,
        activeGeneration: loadOlderGenRef.current,
        pinWindowActive: !!pinWindowModeRef.current,
      });
      if (decision.action === "discard") {
        // Drop pending Load Older scroll restore. Do not touch messages, cache,
        // cursors, snapshot, or pin-window stickiness — gen bump / open effect
        // / Back to latest own those.
        pendingScrollRestoreRef.current = null;
        return;
      }

      if (error || !data) {
        pendingScrollRestoreRef.current = null;
        setStickiness(returnStickiness);
        setLoadOlderError(
          rpcLikeMessage(error, "Could not load older messages.")
        );
        return;
      }

      const olderChronological = [...data.messages].reverse();
      setMessages((prev) => {
        const merged = dedupePrepend(prev, olderChronological);
        const viewer = viewerUserIdRef.current;
        if (viewer) {
          setDmMessagesCache(
            viewer,
            requestConversationId,
            merged,
            data.has_more,
            data.next_cursor
          );
        }
        return merged;
      });
      void ensureSharedPostsResolved(
        collectSharedPostReferenceIds(olderChronological)
      );
      setHasMoreOlder(data.has_more);
      setOlderCursor(data.next_cursor);
    } catch (e) {
      const decision = decideLoadOlderCompletion({
        requestConversationId,
        activeConversationId: conversationId,
        requestGeneration: gen,
        activeGeneration: loadOlderGenRef.current,
        pinWindowActive: !!pinWindowModeRef.current,
      });
      if (decision.action === "discard") {
        pendingScrollRestoreRef.current = null;
        return;
      }
      const pending = pendingScrollRestoreRef.current;
      pendingScrollRestoreRef.current = null;
      setStickiness(pending?.returnStickiness ?? "free");
      setLoadOlderError(rpcLikeMessage(e, "Could not load older messages."));
    } finally {
      if (loadOlderGenRef.current === gen) {
        setLoadingOlder(false);
      }
    }
  }, [
    conversationId,
    hasMoreOlder,
    olderCursor,
    loadingOlder,
    loading,
    scrollLayerRef,
    ensureSharedPostsResolved,
    setStickiness,
  ]);

  const trimmedDraft = draft.trim();
  const accessBlocksSend =
    conversationKind === "direct" &&
    messagingAccess != null &&
    !messagingAccess.can_send;
  const photoSending = photoUi?.phase === "sending";
  const photoNeedsReselect =
    photoUi?.phase === "failed" &&
    (photoUi.error?.includes("choose it again") ?? false);
  const canSendPhoto = !!photoUi && !photoSending && !photoNeedsReselect;
  const editSaveDisabled =
    editSaving ||
    trimmedDraft.length === 0 ||
    !conversationId ||
    membershipInactive ||
    !!loadError;
  const sendDisabled = editTarget
    ? editSaveDisabled
    : sending ||
      photoSending ||
      photoPreparing ||
      (!canSendPhoto && trimmedDraft.length === 0) ||
      !conversationId ||
      membershipInactive ||
      accessBlocksSend;

  const releasePhotoAttempt = useCallback(() => {
    const attempt = photoAttemptRef.current;
    if (attempt && !attempt.previewOwnedByCache) {
      try {
        URL.revokeObjectURL(attempt.previewUrl);
      } catch {
        /* ignore */
      }
    }
    photoAttemptRef.current = null;
    setPhotoUi(null);
  }, []);

  const removeSelectedPhoto = useCallback(() => {
    if (photoBusyRef.current || photoUi?.phase === "sending") return;
    releasePhotoAttempt();
    setSubmitError(null);
  }, [photoUi?.phase, releasePhotoAttempt]);

  const appendCommittedImage = useCallback(
    (message: MessageRow, created: boolean) => {
      if (pinWindowModeRef.current) {
        restoreLatestFromPinWindow();
      }
      setMessages((prev) => {
        if (
          prev.some(
            (m) =>
              m.id === message.id ||
              m.client_message_id === message.client_message_id
          )
        ) {
          return prev;
        }
        return [...prev, message];
      });
      appendDmMessageCache(
        viewerUserIdRef.current ?? "",
        conversationId,
        message
      );
      patchInboxPreviewFromLiveMessage(message);
      if (created && message.message_kind === "image") {
        const wasRequest = messagingAccessRef.current?.is_request === true;
        if (
          wasRequest &&
          shouldPromoteRequestAfterReply({
            wasRequest: true,
            delivered: true,
            messageKind: "image",
          })
        ) {
          applyUnlockAccess();
          const viewer = viewerUserIdRef.current;
          if (viewer) {
            patchDmInboxIsRequest(viewer, conversationId, false);
            emitInboxRequestPromoted(conversationId);
          }
          window.dispatchEvent(new CustomEvent(MESSAGES_TAB_REFRESH_EVENT));
        } else {
          applyOwnQualifyingBump(message.id);
        }
      }
      markProgrammaticScroll();
      setStickiness("pin_bottom");
      scrollToBottomAfterSend();
      scheduleMarkRead({
        created_at: message.created_at,
        id: message.id,
      });
    },
    [
      conversationId,
      restoreLatestFromPinWindow,
      scrollToBottomAfterSend,
      scheduleMarkRead,
      applyOwnQualifyingBump,
      applyUnlockAccess,
      setStickiness,
      patchInboxPreviewFromLiveMessage,
      markProgrammaticScroll,
    ]
  );

  const runPhotoSend = useCallback(async () => {
    const attempt = photoAttemptRef.current;
    if (!attempt || !conversationId || photoBusyRef.current || membershipInactive) {
      return;
    }
    if (accessBlocksSend) return;
    photoBusyRef.current = true;
    setPhotoUi({
      clientMessageId: attempt.clientMessageId,
      previewUrl: attempt.previewUrl,
      phase: "sending",
      error: null,
    });
    setSubmitError(null);
    try {
      const { data, error } = await sendDirectImageMessage({
        conversationId,
        clientMessageId: attempt.clientMessageId,
        blob: attempt.blob,
        contentType: attempt.contentType,
      });
      if (error || !data) {
        const code = (error as { dmCode?: string } | null)?.dmCode ?? "";
        if (isDmStrangerLimitError({ message: code })) {
          const next = forceWaitingMessagingAccess(
            messagingAccessRef.current,
            conversationId
          );
          messagingAccessRef.current = next;
          setMessagingAccess(next);
        }
        setPhotoUi({
          clientMessageId: attempt.clientMessageId,
          previewUrl: attempt.previewUrl,
          phase: "failed",
          error: rpcLikeMessage(error, "Could not send photo."),
        });
        return;
      }
      const viewer = viewerUserIdRef.current ?? "";
      if (viewer) {
        rememberDmSenderImagePreview(
          viewer,
          data.message.id,
          attempt.blob,
          attempt.previewUrl
        );
        attempt.previewOwnedByCache = true;
      }
      appendCommittedImage(data.message, data.created === true);
      releasePhotoAttempt();
    } catch (error) {
      setPhotoUi({
        clientMessageId: attempt.clientMessageId,
        previewUrl: attempt.previewUrl,
        phase: "failed",
        error: rpcLikeMessage(error, "Could not send photo."),
      });
    } finally {
      photoBusyRef.current = false;
    }
  }, [
    accessBlocksSend,
    appendCommittedImage,
    conversationId,
    membershipInactive,
    releasePhotoAttempt,
  ]);

  const beginPhotoFile = useCallback(
    async (file: File) => {
      // M5.4A: same picker/upload path for DM + group; backend enforces membership.
      if (
        !conversationId ||
        membershipInactive ||
        accessBlocksSend ||
        photoBusyRef.current ||
        editTargetRef.current
      ) {
        return;
      }
      photoBusyRef.current = true;
      setPhotoPreparing(true);
      const rejected = dmImageAttachmentRejection(file);
      if (rejected) {
        photoBusyRef.current = false;
        setPhotoPreparing(false);
        setSubmitError(rejected);
        return;
      }
      let prepared: Awaited<ReturnType<typeof prepareDmImageFile>>;
      try {
        // Extra frame so setPhotoPreparing(true) can paint before encode.
        await yieldForDmImageUi();
        prepared = await prepareDmImageFile(file);
      } catch (error) {
        photoBusyRef.current = false;
        setPhotoPreparing(false);
        const message = error instanceof Error ? error.message : "";
        setSubmitError(
          message === "DM_IMAGE_TOO_LARGE"
            ? "This photo is too large to send."
            : message === "Not a supported image file" ||
                message.includes("Only a still photo")
              ? "Only a still photo can be sent."
              : message.includes("GIF")
                ? message
                : message.includes("HEIC") || message.includes("HEIF")
                  ? "Couldn't read this HEIC photo on this device. Try a JPEG or PNG."
                  : message.includes("Could not encode image")
                    ? "Couldn't prepare that photo. Try a JPEG or PNG."
                    : "Couldn't prepare that photo."
        );
        return;
      }
      if (photoAttemptRef.current) {
        URL.revokeObjectURL(photoAttemptRef.current.previewUrl);
      }
      const previewUrl = URL.createObjectURL(prepared.blob);
      const clientMessageId = createClientMessageId();
      photoAttemptRef.current = {
        clientMessageId,
        blob: prepared.blob,
        contentType: prepared.contentType,
        previewUrl,
        previewOwnedByCache: false,
      };
      setPhotoUi({
        clientMessageId,
        previewUrl,
        phase: "ready",
        error: null,
      });
      photoBusyRef.current = false;
      setPhotoPreparing(false);
    },
    [accessBlocksSend, conversationId, membershipInactive]
  );

  const handlePickPhoto = useCallback(async () => {
    if (
      photoBusyRef.current ||
      accessBlocksSend ||
      membershipInactive ||
      editTargetRef.current
    ) {
      return;
    }
    if (!isNativeApp()) {
      photoInputRef.current?.click();
      return;
    }
    try {
      const picked = await pickImagesFromLibrary({ maxCount: 1 });
      if (picked.failedCount > 0 && picked.files.length === 0) {
        setSubmitError("Couldn't read that photo.");
        return;
      }
      const file = picked.files[0];
      if (file) await beginPhotoFile(file);
    } catch (error) {
      if (!isCameraUserCancellation(error)) {
        setSubmitError("Couldn't open your photos.");
      }
    }
  }, [accessBlocksSend, beginPhotoFile, membershipInactive]);

  useEffect(() => {
    const id = photoUi?.clientMessageId;
    if (!id || !pendingPhotoResolved(messages, id)) return;
    releasePhotoAttempt();
  }, [messages, photoUi?.clientMessageId, releasePhotoAttempt]);

  useEffect(() => {
    return () => {
      const attempt = photoAttemptRef.current;
      if (attempt) URL.revokeObjectURL(attempt.previewUrl);
    };
  }, []);

  useEffect(() => {
    releasePhotoAttempt();
    textClientMessageIdRef.current = null;
    textAttemptBodyRef.current = null;
    textAttemptReplyIdRef.current = null;
    setPrivateImageViewer(null);
  }, [conversationId, releasePhotoAttempt]);

  // M5.4A: inactive/dissolved membership clears staged photo (never treat as sent).
  useEffect(() => {
    if (!membershipInactive) return;
    if (photoBusyRef.current) return;
    releasePhotoAttempt();
  }, [membershipInactive, releasePhotoAttempt]);

  const clearReplyTarget = useCallback(() => {
    setReplyTarget(null);
  }, []);

  const cancelEditMessage = useCallback(() => {
    const restored = draftBeforeEditRef.current;
    draftBeforeEditRef.current = null;
    setEditTarget(null);
    setEditSaving(false);
    editBusyRef.current = false;
    setDraft(restored ?? "");
    setSubmitError(null);
  }, []);

  const beginEditMessage = useCallback(
    (message: MessageRow) => {
      if (!conversationId) return;
      if (message.conversation_id !== conversationId) return;
      if (!canShowMessageEditAction(message, viewerUserId)) return;
      // Mutual exclusion with Reply.
      setReplyTarget(null);
      if (draftBeforeEditRef.current == null) {
        draftBeforeEditRef.current = draft;
      }
      setEditTarget({
        messageId: message.id,
        conversationId: message.conversation_id,
        originalBody: message.body,
      });
      setDraft(message.body);
      setComposerCaret(message.body.length);
      if (submitError) setSubmitError(null);
      requestAnimationFrame(() => {
        const el = draftTextareaRef.current;
        if (!el) return;
        el.focus();
        const len = el.value.length;
        try {
          el.setSelectionRange(len, len);
        } catch {
          /* ignore */
        }
      });
    },
    [conversationId, draft, submitError, viewerUserId]
  );

  const saveEditMessage = useCallback(async () => {
    const active = editTargetRef.current;
    if (!active || !conversationId) return;
    if (active.conversationId !== conversationId) {
      setSubmitError("Edit target is from another conversation.");
      return;
    }
    if (editBusyRef.current || editSaving) return;
    const body = draft.trim();
    if (!body) {
      setSubmitError("Message body is empty");
      return;
    }

    editBusyRef.current = true;
    setEditSaving(true);
    try {
      const { data, error } = await updateMessage(active.messageId, body);
      if (error || !data?.message) {
        const msg = String(
          (error as { message?: string } | null)?.message ?? error ?? ""
        );
        if (
          msg.includes(MESSAGE_EDIT_BACKEND_UNAVAILABLE) ||
          msg === MESSAGE_EDIT_BACKEND_UNAVAILABLE
        ) {
          setSubmitError("Editing isn’t available yet.");
        } else {
          setSubmitError(rpcLikeMessage(error, "Could not save edit."));
        }
        // Preserve edit target + composer text + prior draft snapshot.
        return;
      }

      const updated = data.message;
      const { messages: nextList, patched } = applyMessageEditToList(
        messagesRef.current,
        updated
      );
      if (patched) setMessages(nextList);
      patchDmMessageCache(
        viewerUserIdRef.current ?? "",
        conversationId,
        updated
      );

      const tip = tipFromMessages(patched ? nextList : messagesRef.current);
      if (tip?.id === updated.id) {
        const viewer = viewerUserIdRef.current;
        if (viewer) {
          const preview = inboxPreviewFromMessage(updated);
          patchDmInboxConversationSummary(viewer, updated.conversation_id, {
            last_message_preview: preview,
          });
          emitConversationPreviewPatch({
            conversationId: updated.conversation_id,
            preview,
          });
        }
      }

      const restored = draftBeforeEditRef.current;
      draftBeforeEditRef.current = null;
      setEditTarget(null);
      setDraft(restored ?? "");
      setSubmitError(null);
    } finally {
      editBusyRef.current = false;
      setEditSaving(false);
    }
  }, [conversationId, draft, editSaving]);

  const resolveMessageSenderLabel = useCallback(
    (message: MessageRow): string => {
      const mine =
        !!viewerUserId && message.sender_user_id === viewerUserId;
      if (mine) return "You";
      if (isGroup) {
        const member = groupMembers.find(
          (row) => row.user_id === message.sender_user_id
        );
        return memberPrimaryLabel(member);
      }
      return (
        otherProfile?.display_name?.trim() ||
        otherProfile?.username?.trim() ||
        "Member"
      );
    },
    [viewerUserId, isGroup, groupMembers, otherProfile]
  );

  const resolveSnapshotSenderLabel = useCallback(
    (senderUserId: string): string => {
      if (viewerUserId && senderUserId === viewerUserId) return "You";
      if (isGroup) {
        const member = groupMembers.find((row) => row.user_id === senderUserId);
        return memberPrimaryLabel(member);
      }
      if (otherUserId && senderUserId === otherUserId) {
        return (
          otherProfile?.display_name?.trim() ||
          otherProfile?.username?.trim() ||
          "Member"
        );
      }
      return "Member";
    },
    [viewerUserId, isGroup, groupMembers, otherUserId, otherProfile]
  );

  const closeMessageActions = useCallback(() => {
    setMessageActions(null);
  }, []);

  /** Top of fixed composer chrome — excludes reply preview + input from the menu band. */
  const getMessageActionObstructionTop = useCallback((): number | null => {
    const el = bottomChromeOuterRef.current;
    if (!el) return null;
    const top = el.getBoundingClientRect().top;
    return Number.isFinite(top) ? top : null;
  }, [bottomChromeOuterRef]);

  const openMessageActions = useCallback(
    (message: MessageRow) => {
      if (!messageSupportsReplyActions(message.message_kind)) return;
      const root = scrollLayerRef.current;
      const safeId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(message.id)
          : message.id.replace(/["\\]/g, "");
      const row =
        root?.querySelector(`[data-dm-message-id="${safeId}"]`) ?? null;
      const target =
        row?.querySelector("[data-dm-message-action-target]") ?? row;
      const rect =
        target instanceof HTMLElement
          ? target.getBoundingClientRect()
          : null;
      if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const mine =
        !!viewerUserId && message.sender_user_id === viewerUserId;
      setMessageActions({
        message,
        senderLabel: resolveMessageSenderLabel(message),
        anchorRect: {
          top: rect.top,
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          width: rect.width,
          height: rect.height,
        },
        align: mine ? "end" : "start",
        scrollParent: scrollLayerRef.current,
      });
    },
    [resolveMessageSenderLabel, scrollLayerRef, viewerUserId]
  );

  const beginReplyToMessage = useCallback(
    (message: MessageRow) => {
      if (!conversationId) return;
      if (message.conversation_id !== conversationId) return;
      if (!messageSupportsReplyActions(message.message_kind)) return;
      // Mutual exclusion with Edit — restore pre-edit draft first.
      if (editTargetRef.current) {
        const restored = draftBeforeEditRef.current;
        draftBeforeEditRef.current = null;
        setEditTarget(null);
        setEditSaving(false);
        editBusyRef.current = false;
        if (restored != null) setDraft(restored);
      }
      setReplyTarget(
        buildComposerReplyTarget(message, resolveMessageSenderLabel(message))
      );
      if (submitError) setSubmitError(null);
    },
    [conversationId, resolveMessageSenderLabel, submitError]
  );

  const flashHighlightMessage = useCallback((messageId: string) => {
    if (highlightClearTimerRef.current) {
      clearTimeout(highlightClearTimerRef.current);
    }
    setHighlightedMessageId(messageId);
    highlightClearTimerRef.current = setTimeout(() => {
      setHighlightedMessageId(null);
      highlightClearTimerRef.current = null;
    }, 1400);
  }, []);

  const scrollToLoadedMessage = useCallback(
    (messageId: string) => {
      const id = messageId.trim();
      if (!id) return false;
      const root = scrollLayerRef.current;
      const safeId =
        typeof CSS !== "undefined" && typeof CSS.escape === "function"
          ? CSS.escape(id)
          : id.replace(/["\\]/g, "");
      const el =
        root?.querySelector(`[data-dm-message-id="${safeId}"]`) ?? null;
      if (!el || !(el instanceof HTMLElement)) return false;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      flashHighlightMessage(id);
      return true;
    },
    [scrollLayerRef, flashHighlightMessage]
  );

  /**
   * M6.5B.2 / M6.5B.4 — Loaded pin: scroll in place.
   * Unloaded: bounded window RPC → temporary anchored timeline (Option B).
   */
  const handleSelectPinnedMessage = useCallback(
    (pin: GroupMessagePinRow) => {
      if (!isGroup || membershipInactive || !conversationId) return;
      if (pin.conversation_id !== conversationId) return;
      const messageId = (pin.message_id ?? "").trim();
      if (!messageId) return;

      // Collapse before scroll so the dock height / backdrop do not fight layout.
      setGroupPinsExpanded(false);

      if (isPinnedMessageLoaded(messagesRef.current, messageId)) {
        setStickiness("free");
        const jumped = scrollToLoadedMessage(messageId);
        if (!jumped) {
          toast(PIN_MESSAGE_NOT_LOADED_COPY, { duration: 1800 });
        }
        return;
      }

      // Single-flight: ignore rapid duplicate taps while a lookup is in flight.
      if (pinWindowLookupInFlightRef.current) return;

      const gen = ++pinWindowLookupGenRef.current;
      pinWindowLookupInFlightRef.current = true;
      setPinWindowJumpLoading(true);
      toast(PIN_MESSAGE_WINDOW_JUMP_LOADING_COPY, { duration: 1200 });

      void (async () => {
        try {
          const { data, error } = await getConversationMessageWindow(
            conversationId,
            messageId,
            PIN_MESSAGE_WINDOW_DEFAULT_LIMIT,
            PIN_MESSAGE_WINDOW_DEFAULT_LIMIT
          );
          if (pinWindowLookupGenRef.current !== gen) return;
          if (error || !data) {
            toast.error(groupPinWindowUserFacingError(error), {
              duration: 2200,
            });
            return;
          }
          if (
            data.conversation_id !== conversationId ||
            data.target_message_id !== messageId
          ) {
            toast.error(groupPinWindowUserFacingError(null), {
              duration: 2200,
            });
            return;
          }
          if (!data.available) {
            toast(groupPinWindowUserFacingError(null, data.reason), {
              duration: 2200,
            });
            return;
          }

          const validated = validateAvailablePinMessageWindow({
            requestedConversationId: conversationId,
            requestedMessageId: messageId,
            result: data,
          });
          if (!validated.ok) {
            toast(
              groupPinWindowUserFacingError(
                null,
                validated.code === "unavailable" ? validated.reason : null
              ),
              { duration: 2200 }
            );
            return;
          }

          // Snapshot the contiguous latest timeline once; later window replaces
          // do not nest snapshots on top of a prior window view.
          if (!pinWindowModeRef.current) {
            latestTimelineSnapshotRef.current = {
              messages: [...messagesRef.current],
              hasMoreOlder: hasMoreOlderRef.current,
              olderCursor: olderCursorRef.current,
            };
          }

          // M8.2C — Drop in-flight Back-to-latest newest merges before painting
          // the historical window; eager pin ref so post-await reconcile bails.
          focusMergeGenerationRef.current += 1;
          pendingForceReconcileRef.current = false;
          const nextPinMode = {
            targetMessageId: messageId,
            hasOlder: validated.has_older,
            hasNewer: validated.has_newer,
          };
          pinWindowModeRef.current = nextPinMode;

          setMessages(validated.messages);
          // Window is not a keyset page — hide Load older and clear cursors.
          // Never write pin windows into dmMessagesCache.
          setHasMoreOlder(false);
          setOlderCursor(null);
          setLoadOlderError(null);
          setPinWindowMode(nextPinMode);
          setStickiness("free");
          pendingPinJumpIdRef.current = messageId;
          void ensureSharedPostsResolved(
            collectSharedPostReferenceIds(validated.messages)
          );
        } catch (e) {
          if (pinWindowLookupGenRef.current !== gen) return;
          toast.error(groupPinWindowUserFacingError(e), { duration: 2200 });
        } finally {
          if (pinWindowLookupGenRef.current === gen) {
            pinWindowLookupInFlightRef.current = false;
            setPinWindowJumpLoading(false);
          }
        }
      })();
    },
    [
      conversationId,
      ensureSharedPostsResolved,
      isGroup,
      membershipInactive,
      scrollToLoadedMessage,
      setStickiness,
    ]
  );

  // M6.5B.4: scroll/highlight after the anchored window commits to the DOM.
  useLayoutEffect(() => {
    const id = pendingPinJumpIdRef.current;
    if (!id || !pinWindowMode) return;
    if (!isPinnedMessageLoaded(messages, id)) return;
    markProgrammaticScroll();
    const jumped = scrollToLoadedMessage(id);
    if (jumped) {
      pendingPinJumpIdRef.current = null;
    }
  }, [
    messages,
    pinWindowMode,
    scrollToLoadedMessage,
    markProgrammaticScroll,
  ]);

  const activateReplyQuote = useCallback(
    (replyToMessageId: string | null | undefined) => {
      const id = (replyToMessageId ?? "").trim();
      if (!id) {
        toast("Original unavailable", { duration: 1800 });
        return;
      }
      const parent = findLoadedReplyParent(messagesRef.current, id);
      if (!parent) {
        toast("Original not loaded", { duration: 1800 });
        return;
      }
      void scrollToLoadedMessage(id);
    },
    [scrollToLoadedMessage]
  );

  useEffect(() => {
    return () => {
      if (highlightClearTimerRef.current) {
        clearTimeout(highlightClearTimerRef.current);
      }
    };
  }, []);

  const runTextSend = useCallback(async () => {
    if (!conversationId || membershipInactive || textBusyRef.current) return;
    // M4.4: never create a new message while editing.
    if (editTargetRef.current) return;
    const body = trimmedDraft;
    if (!body) return;

    const activeReply = replyTargetRef.current;
    if (
      activeReply &&
      activeReply.conversationId !== conversationId
    ) {
      setSubmitError("Reply target is from another conversation.");
      return;
    }
    const replyToMessageId = activeReply?.messageId ?? null;

    // M3.3 gate: do not silently send a normal message when a reply is intended.
    if (replyToMessageId && !MESSAGE_REPLY_SEND_ENABLED) {
      setSubmitError("Replies aren’t available yet.");
      return;
    }

    if (
      !textClientMessageIdRef.current ||
      textAttemptBodyRef.current !== body ||
      textAttemptReplyIdRef.current !== replyToMessageId
    ) {
      textClientMessageIdRef.current = createClientMessageId();
      textAttemptBodyRef.current = body;
      textAttemptReplyIdRef.current = replyToMessageId;
    }
    const clientMessageId = textClientMessageIdRef.current;
    const wasRequest = messagingAccessRef.current?.is_request === true;

    textBusyRef.current = true;
    setSending(true);
    try {
      const { data, error } = await sendMessage(
        conversationId,
        body,
        clientMessageId,
        { replyToMessageId }
      );
      if (error || !data) {
        if (
          error instanceof Error &&
          error.message === MESSAGE_REPLY_BACKEND_UNAVAILABLE
        ) {
          setSubmitError("Replies aren’t available yet.");
          return;
        }
        if (isDmStrangerLimitError(error)) {
          const next = forceWaitingMessagingAccess(
            messagingAccessRef.current,
            conversationId
          );
          messagingAccessRef.current = next;
          setMessagingAccess(next);
          return;
        }
        setSubmitError(rpcLikeMessage(error, "Could not send message."));
        return;
      }

      // Leave anchored pin window so the send lands on the latest timeline.
      if (pinWindowModeRef.current) {
        restoreLatestFromPinWindow();
      }

      setMessages((prev) => {
        const key = messageKey(data.message);
        if (
          prev.some(
            (m) =>
              m.id === data.message.id ||
              m.client_message_id === data.message.client_message_id ||
              messageKey(m) === key
          )
        ) {
          return prev;
        }
        return [...prev, data.message];
      });
      appendDmMessageCache(
        viewerUserIdRef.current ?? "",
        conversationId,
        data.message
      );
      patchInboxPreviewFromLiveMessage(data.message);

      if (
        wasRequest &&
        shouldPromoteRequestAfterReply({
          wasRequest: true,
          delivered: true,
          messageKind: data.message.message_kind,
        })
      ) {
        applyUnlockAccess();
        const viewer = viewerUserIdRef.current;
        if (viewer) {
          patchDmInboxIsRequest(viewer, conversationId, false);
          emitInboxRequestPromoted(conversationId);
        }
        window.dispatchEvent(new CustomEvent(MESSAGES_TAB_REFRESH_EVENT));
      } else if (
        data.created === true &&
        isQualifyingMessageKind(data.message.message_kind)
      ) {
        applyOwnQualifyingBump(data.message.id);
      }

      textClientMessageIdRef.current = null;
      textAttemptBodyRef.current = null;
      textAttemptReplyIdRef.current = null;
      setReplyTarget(null);
      setDraft("");
      setComposerCaret(0);
      setMentionSuggestionsDismissed(false);
      markProgrammaticScroll();
      setStickiness("pin_bottom");
      scrollToBottomAfterSend();
      scheduleMarkRead({
        created_at: data.message.created_at,
        id: data.message.id,
      });
    } catch (e) {
      if (isDmStrangerLimitError(e)) {
        const next = forceWaitingMessagingAccess(
          messagingAccessRef.current,
          conversationId
        );
        messagingAccessRef.current = next;
        setMessagingAccess(next);
      } else {
        setSubmitError(rpcLikeMessage(e, "Could not send message."));
      }
    } finally {
      textBusyRef.current = false;
      setSending(false);
    }
  }, [
    conversationId,
    trimmedDraft,
    membershipInactive,
    restoreLatestFromPinWindow,
    scrollToBottomAfterSend,
    scheduleMarkRead,
    applyOwnQualifyingBump,
    applyUnlockAccess,
    setStickiness,
    patchInboxPreviewFromLiveMessage,
    markProgrammaticScroll,
  ]);

  const handleSend = useCallback(async () => {
    if (photoPreparing) return;
    if (!conversationId || membershipInactive) return;
    // M4.4: editing uses Save — never sendMessage / photo while edit mode is on.
    if (editTargetRef.current) return;
    if (accessBlocksSend) return;

    const wantPhoto =
      canSendPhoto && !photoSending && !photoBusyRef.current;
    const wantText =
      trimmedDraft.length > 0 && !sending && !textBusyRef.current;
    if (!wantPhoto && !wantText) return;

    const access = messagingAccessRef.current;
    const plan = planIndependentDmComposeSend({
      hasText: wantText,
      hasPhoto: wantPhoto,
      isGroup,
      unlocked: access?.unlocked === true || isGroup,
      canSend: access ? access.can_send : true,
      messagesRemaining: access?.messages_remaining ?? null,
      qualifyingSentCount: access?.qualifying_sent_count ?? 0,
    });

    if (plan.mode === "none") {
      if (plan.reason) setSubmitError(plan.reason);
      return;
    }

    setSubmitError(plan.reason);

    const tasks: Array<Promise<void>> = [];
    if (
      (plan.mode === "both" || plan.mode === "text_only") &&
      wantText
    ) {
      tasks.push(runTextSend());
    }
    if (
      (plan.mode === "both" || plan.mode === "photo_only") &&
      wantPhoto
    ) {
      tasks.push(runPhotoSend());
    }
    if (tasks.length === 0) return;
    await Promise.allSettled(tasks);
  }, [
    accessBlocksSend,
    canSendPhoto,
    conversationId,
    isGroup,
    membershipInactive,
    photoPreparing,
    photoSending,
    runPhotoSend,
    runTextSend,
    sending,
    trimmedDraft.length,
  ]);

  const partnerLabel = partnerFirstName(otherProfile);
  const showWaitingComposer =
    !isGroup &&
    messagingAccess != null &&
    (messagingAccess.restriction === "waiting_for_reply" ||
      messagingAccess.restriction === "blocked" ||
      messagingAccess.restriction === "private" ||
      !messagingAccess.can_send);
  const isBlockedComposer =
    messagingAccess?.restriction === "blocked" ||
    messagingAccess?.restriction === "private";
  const composerHelperKind: "limit" | "request" | null = (() => {
    if (isGroup || !messagingAccess || showWaitingComposer) return null;
    if (messagingAccess.is_request) return "request";
    if (messagingAccess.unlocked) return null;
    if (messagingAccess.qualifying_sent_count <= 1) return "limit";
    return null;
  })();
  const composerHelperText = (() => {
    if (!composerHelperKind || !messagingAccess) return null;
    if (composerHelperKind === "request") {
      return "Reply to move this conversation to Inbox.";
    }
    if (messagingAccess.qualifying_sent_count <= 0) {
      return `You can send up to 2 messages until ${partnerLabel} replies.`;
    }
    if (messagingAccess.qualifying_sent_count === 1) {
      return `1 message left until ${partnerLabel} replies.`;
    }
    return null;
  })();

  const membersByUserId = useMemo(() => {
    const map = new Map<string, ConversationMemberRow>();
    for (const m of groupMembers) {
      map.set(m.user_id, m);
    }
    return map;
  }, [groupMembers]);

  const groupMemberCount = groupMembers.length;
  const displayMemberCount =
    groupMemberCount > 0
      ? groupMemberCount
      : seededMemberCount != null && seededMemberCount > 0
        ? seededMemberCount
        : 0;
  const groupHeaderTitle = groupTitle?.trim() || "Group";
  const groupHeaderSubtitle =
    displayMemberCount > 0
      ? formatMemberCountLabel(displayMemberCount)
      : null;

  const groupAvatarStack = useMemo(() => {
    if (!isGroup) {
      return {
        status: "loading" as const,
        members: [] as GroupMemberAvatarStackMember[],
      };
    }
    if (groupMembers.length > 0) {
      return {
        status: "ready" as const,
        members: deriveMemberPreviewFromMembers(groupMembers),
      };
    }
    if (routeMemberPreview) {
      return {
        status:
          routeMemberPreview.length === 0
            ? ("empty" as const)
            : ("ready" as const),
        members: routeMemberPreview,
      };
    }
    const identity =
      viewerUserId && conversationId
        ? getGroupConversationIdentity(viewerUserId, conversationId)
        : null;
    if (identity?.memberPreview) {
      return {
        status:
          identity.memberPreview.length === 0
            ? ("empty" as const)
            : ("ready" as const),
        members: identity.memberPreview,
      };
    }
    if (seededMemberCount === 0) {
      return {
        status: "empty" as const,
        members: [] as GroupMemberAvatarStackMember[],
      };
    }
    return {
      status: "loading" as const,
      members: [] as GroupMemberAvatarStackMember[],
    };
  }, [
    isGroup,
    groupMembers,
    routeMemberPreview,
    viewerUserId,
    conversationId,
    seededMemberCount,
  ]);

  const viewerGroupMember = useMemo(() => {
    if (!viewerUserId) return null;
    return groupMembers.find((m) => m.user_id === viewerUserId) ?? null;
  }, [groupMembers, viewerUserId]);
  const isGroupAdmin = viewerGroupMember?.role === "admin";

  const messageActionsCanPin =
    !!messageActions &&
    canShowMessagePinAction({
      isGroup,
      isGroupAdmin,
      membershipInactive,
      message: messageActions.message,
    }) &&
    !pinnedMessageIds.has(messageActions.message.id);

  const messageActionsCanUnpin =
    !!messageActions &&
    canShowMessagePinAction({
      isGroup,
      isGroupAdmin,
      membershipInactive,
      message: messageActions.message,
    }) &&
    pinnedMessageIds.has(messageActions.message.id);

  /** M6.4A / M6.5A: load pins once per open group; no polling / Realtime. */
  useEffect(() => {
    if (!isGroup || !conversationId || membershipInactive || loading) {
      if (!isGroup || membershipInactive) {
        pinListGenRef.current += 1;
        setGroupPins([]);
        setGroupPinsExpanded(false);
      }
      return;
    }
    const id = conversationId;
    const gen = ++pinListGenRef.current;
    let cancelled = false;
    void (async () => {
      const { data, error } = await listGroupMessagePins(id);
      if (cancelled || pinListGenRef.current !== gen) return;
      if (error || !data || data.conversation_id !== id) return;
      setGroupPins(data.pins.slice(0, 5));
    })();
    return () => {
      cancelled = true;
    };
  }, [isGroup, conversationId, membershipInactive, loading]);

  const handlePinMessage = useCallback(async () => {
    if (!conversationId || !messageActions || pinActionBusyRef.current) return;
    const message = messageActions.message;
    if (
      !canShowMessagePinAction({
        isGroup,
        isGroupAdmin,
        membershipInactive,
        message,
      })
    ) {
      return;
    }
    const gen = pinListGenRef.current;
    const cid = conversationId;
    const mid = message.id;
    pinActionBusyRef.current = true;
    setPinActionBusy(true);
    try {
      const { data, error } = await pinGroupMessage(cid, mid);
      if (pinListGenRef.current !== gen) return;
      if (error || !data) {
        toast.error(groupPinUserFacingError(error));
        return;
      }
      const optimistic = buildOptimisticGroupPinRow(message, data);
      if (optimistic) {
        setGroupPins((prev) => mergePinnedMessageRows(prev, optimistic));
      }
      void hapticImpactLight();
      toast.success(data.already_pinned ? "Already pinned" : "Pinned", {
        duration: 1400,
      });
      closeMessageActions();
    } finally {
      pinActionBusyRef.current = false;
      setPinActionBusy(false);
    }
  }, [
    closeMessageActions,
    conversationId,
    isGroup,
    isGroupAdmin,
    membershipInactive,
    messageActions,
  ]);

  const handleUnpinMessage = useCallback(async () => {
    if (!conversationId || !messageActions || pinActionBusyRef.current) return;
    const message = messageActions.message;
    if (
      !canShowMessagePinAction({
        isGroup,
        isGroupAdmin,
        membershipInactive,
        message,
      })
    ) {
      return;
    }
    const gen = pinListGenRef.current;
    const cid = conversationId;
    const mid = message.id;
    pinActionBusyRef.current = true;
    setPinActionBusy(true);
    try {
      const { data, error } = await unpinGroupMessage(cid, mid);
      if (pinListGenRef.current !== gen) return;
      if (error || !data) {
        toast.error(groupPinUserFacingError(error));
        return;
      }
      setGroupPins((prev) => removePinnedMessageRow(prev, data.message_id));
      void hapticImpactLight();
      toast.success("Unpinned", { duration: 1400 });
      closeMessageActions();
    } finally {
      pinActionBusyRef.current = false;
      setPinActionBusy(false);
    }
  }, [
    closeMessageActions,
    conversationId,
    isGroup,
    isGroupAdmin,
    membershipInactive,
    messageActions,
  ]);

  useEffect(() => {
    if (groupPins.length === 0 && groupPinsExpanded) {
      setGroupPinsExpanded(false);
    }
  }, [groupPins.length, groupPinsExpanded]);

  const activeMemberIds = useMemo(
    () => groupMembers.map((m) => m.user_id),
    [groupMembers]
  );

  const refreshGroupMembers = useCallback(async () => {
    if (!conversationId) return;
    const { data, error } = await listConversationMembers(conversationId);
    if (error || !data) {
      toast.error(getErrorMessage(error) || "Could not refresh members.");
      return;
    }
    setGroupMembers(data.members);
    setSeededMemberCount(data.members.length);
    const viewer = viewerUserIdRef.current;
    if (viewer) {
      setDmConversationParticipantsCache(
        viewer,
        conversationId,
        data.members
      );
    }
  }, [conversationId]);

  /**
   * Mentions need the full member list. Warm caches hydrate on open; cold groups
   * get at most one background list_conversation_members (same bridge as refreshGroupMembers).
   */
  useEffect(() => {
    if (!isGroup || !conversationId || membershipInactive || loading) return;
    if (groupMembers.length > 0) {
      mentionMembersFetchAttemptedRef.current = conversationId;
      return;
    }
    if (mentionMembersFetchAttemptedRef.current === conversationId) return;
    if (mentionMembersFetchInFlightRef.current) return;

    const id = conversationId;
    mentionMembersFetchAttemptedRef.current = id;
    mentionMembersFetchInFlightRef.current = true;
    let cancelled = false;
    void (async () => {
      try {
        const { data, error } = await listConversationMembers(id);
        if (cancelled) return;
        if (error || !data) return;
        setGroupMembers(data.members);
        setSeededMemberCount(data.members.length);
        const viewer = viewerUserIdRef.current;
        if (viewer) {
          setDmConversationParticipantsCache(viewer, id, data.members);
        }
      } finally {
        if (!cancelled) {
          mentionMembersFetchInFlightRef.current = false;
        }
      }
    })();
    return () => {
      cancelled = true;
      mentionMembersFetchInFlightRef.current = false;
    };
  }, [
    isGroup,
    conversationId,
    membershipInactive,
    loading,
    groupMembers.length,
  ]);

  const insertMentionParticipant = useCallback(
    (p: InviteThreadParticipant) => {
      if (!isGroup || membershipInactive) return;
      const el = draftTextareaRef.current;
      const currentDraft = el?.value ?? draft;
      const len = currentDraft.length;

      let caretForParse: number;
      const focused = el != null && document.activeElement === el;
      const rawS = el?.selectionStart;
      const rawE = el?.selectionEnd;
      const domLooksValid =
        focused &&
        typeof rawS === "number" &&
        typeof rawE === "number" &&
        rawS >= 0 &&
        rawS <= len &&
        rawE >= 0 &&
        rawE <= len;

      if (domLooksValid) {
        caretForParse = Math.min(rawS as number, rawE as number);
      } else {
        const snap = lastComposerSelectionRef.current;
        const lo = Math.min(snap.start, snap.end);
        caretForParse = Math.max(0, Math.min(len, lo));
      }

      const token = parseActiveMentionQuery(currentDraft, caretForParse);
      if (!token) return;
      const ins = mentionInsertForParticipant(p);
      const before = currentDraft.slice(0, token.atIndex);
      const after = currentDraft.slice(caretForParse);
      const next = before + ins + after;
      const pos = before.length + ins.length;
      pendingCaretAfterMentionRef.current = pos;
      setMentionSuggestionsDismissed(false);
      setDraft(next);
    },
    [draft, isGroup, membershipInactive]
  );

  /** Lightweight title/description reconcile when opening Settings (no messages/members). */
  const refreshGroupDetails = useCallback(async () => {
    if (!conversationId) return;
    try {
      const { data, error } = await supabase
        .from("conversations")
        .select("title, description")
        .eq("id", conversationId)
        .maybeSingle();
      if (error || !data) return;
      const title =
        typeof data.title === "string" && data.title.trim()
          ? data.title.trim()
          : null;
      setGroupTitle(title);
      const viewer = viewerUserIdRef.current;
      if (viewer && conversationId) {
        upsertGroupConversationIdentity(viewer, conversationId, { title });
      }
      const descRaw =
        typeof data.description === "string" ? data.description.trim() : "";
      setGroupDescription(descRaw.length > 0 ? descRaw : null);
    } catch {
      /* keep already-loaded local values */
    }
  }, [conversationId]);

  const openGroupSettings = useCallback(() => {
    setPeopleSheetOpen(false);
    setPeopleManageMode(false);
    setSettingsSheetOpen(true);
    void refreshGroupDetails();
    void refreshGroupMembers();
  }, [refreshGroupDetails, refreshGroupMembers]);

  const handleToggleNotificationsMuted = useCallback(async () => {
    if (!conversationId || muteBusy) return;
    const nextMuted = !notificationsMuted;
    setMuteBusy(true);
    try {
      const { data, error } = await setConversationNotificationsMuted(
        conversationId,
        nextMuted
      );
      if (error || !data) {
        toast.error("Couldn't update notification settings.");
        return;
      }
      const muted = data.notifications_muted;
      setNotificationsMuted(muted);
      const viewer = viewerUserIdRef.current;
      if (viewer) {
        patchDmInboxNotificationsMuted(viewer, conversationId, muted);
      }
      toast.success(
        muted ? "Notifications muted" : "Notifications unmuted"
      );
    } finally {
      setMuteBusy(false);
    }
  }, [conversationId, muteBusy, notificationsMuted]);

  const openGroupPeople = useCallback(
    (manageMode = false) => {
      setSettingsSheetOpen(false);
      setPeopleManageMode(manageMode);
      setPeopleSheetOpen(true);
      void refreshGroupMembers();
    },
    [refreshGroupMembers]
  );

  const handleLeaveGroupRequest = useCallback(() => {
    setSettingsSheetOpen(false);
    setLeaveConfirmOpen(true);
  }, []);

  const handleDeleteGroupRequest = useCallback(() => {
    setSettingsSheetOpen(false);
    setDissolveConfirmOpen(true);
  }, []);

  const handleSaveGroupDetails = useCallback(
    async (nextTitle: string, nextDescription: string | null) => {
      const { data, error } = await updateGroupDetails(
        conversationId,
        nextTitle,
        nextDescription
      );
      if (error || !data) {
        return { error: error || new Error("Could not save group details.") };
      }
      setGroupTitle(data.title);
      setGroupDescription(data.description);
    },
    [conversationId]
  );

  const handleConfirmLeave = useCallback(async () => {
    if (leaveBusy) return;
    setLeaveBusy(true);
    try {
      const { error } = await leaveConversation(conversationId);
      if (error) {
        toast.error(getErrorMessage(error) || "Could not leave group.");
        return;
      }
      const viewer = viewerUserIdRef.current;
      if (viewer) {
        removeDmConversationParticipantsCache(viewer, conversationId);
      }
      setLeaveConfirmOpen(false);
      setSettingsSheetOpen(false);
      setPeopleSheetOpen(false);
      setPeopleManageMode(false);
      setAddPeopleOpen(false);
      setMembershipInactive(true);
      playAnimatedDismiss();
    } catch (e) {
      toast.error(getErrorMessage(e) || "Could not leave group.");
    } finally {
      setLeaveBusy(false);
    }
  }, [leaveBusy, conversationId, playAnimatedDismiss]);

  const handleConfirmDissolveGroup = useCallback(async () => {
    if (dissolveBusy || membershipInactive) return;
    setDissolveBusy(true);
    try {
      const { data, error } = await dissolveGroupConversation(conversationId);
      if (error || !data?.dissolved) {
        toast.error(getErrorMessage(error) || "Could not delete group.");
        return;
      }

      const viewer = viewerUserIdRef.current;
      const sourcePostId = groupUpSourceContext?.source_post_id?.trim() || null;
      if (viewer) {
        removeDmMessagesCache(viewer, conversationId);
        removeDmConversationParticipantsCache(viewer, conversationId);
        removeDmInboxConversation(viewer, conversationId);
        invalidateGroupUpMemberships(viewer);
        invalidateGroupUpIncoming(viewer);
        invalidateGroupUpRequestGroups(viewer);
      }
      if (sourcePostId) {
        invalidateGroupUpOwnForPost(sourcePostId);
        invalidateGroupUpSourceList(sourcePostId);
      }
      clearConversationUnread(conversationId);
      setGroupUpSourceContext(null);
      setDissolveConfirmOpen(false);
      setSettingsSheetOpen(false);
      setPeopleSheetOpen(false);
      setPeopleManageMode(false);
      setAddPeopleOpen(false);
      setMembershipInactive(true);
      playAnimatedDismiss();
    } catch (e) {
      toast.error(getErrorMessage(e) || "Could not delete group.");
    } finally {
      setDissolveBusy(false);
    }
  }, [
    dissolveBusy,
    membershipInactive,
    conversationId,
    groupUpSourceContext?.source_post_id,
    playAnimatedDismiss,
  ]);

  const handleConfirmRemove = useCallback(async () => {
    if (!removeTarget || removeBusy) return;
    setRemoveBusy(true);
    try {
      const { error } = await removeConversationMember(
        conversationId,
        removeTarget.userId
      );
      if (error) {
        toast.error(getErrorMessage(error) || "Could not remove member.");
        return;
      }
      setRemoveTarget(null);
      await refreshGroupMembers();
    } catch (e) {
      toast.error(getErrorMessage(e) || "Could not remove member.");
    } finally {
      setRemoveBusy(false);
    }
  }, [removeTarget, removeBusy, conversationId, refreshGroupMembers]);

  const headerTitle = isGroup
    ? groupHeaderTitle
    : otherProfile?.display_name?.trim() ||
      otherProfile?.username?.trim() ||
      "Message";
  const headerSubtitle = isGroup
    ? null
    : otherProfile?.username?.trim()
      ? `@${otherProfile.username.trim()}`
      : null;
  const showHeaderSubtitle =
    !!headerSubtitle &&
    headerSubtitle.toLowerCase() !==
      `@${(otherProfile?.display_name || "").trim().toLowerCase()}`;
  const otherProfilePath =
    !isGroup && otherProfile?.username?.trim()
      ? profileByUsername(otherProfile.username.trim())
      : null;

  const safeHorizontalPad =
    "pl-[max(1rem,env(safe-area-inset-left,0px))] pr-[max(1rem,env(safe-area-inset-right,0px))]";

  /** Home-like breathing: safe-area + ~8px (matches Home scrolled `8px + safe-area`). */
  const headerTopPad = "calc(8px + var(--safe-area-top-layout))";

  const showMessageList = !loading && !loadError;

  const mutedHeaderIcon = notificationsMuted ? (
    <PiBellSlash
      className="h-3.5 w-3.5 shrink-0 text-[var(--text)]/42"
      aria-label="Notifications muted"
    />
  ) : null;

  const conversationShellZ = isGroupManageConversationLaunch(location.state)
    ? SOCIAL_OVERLAY_LAYER.socialConversation
    : "z-[110]";

  return (
    <div
      className={`fixed inset-0 ${conversationShellZ} isolate overflow-hidden bg-[var(--bg)] text-[var(--text)]`}
      style={effectiveOverlayMotionStyle}
    >
      {/* Home-matching top gradient from physical overlay top (not a solid status slab) */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-0 right-0 top-0 z-[19]"
        style={{
          height: "calc(66px + var(--safe-area-top-layout))",
          width: "100%",
          background: "var(--gradient-from-top)",
        }}
      />

      {/* Header dock — pill + optional Group Up source context */}
      <div
        ref={headerDockRef}
        className="pointer-events-none absolute left-0 right-0 top-0 z-30 overflow-visible"
        style={{
          paddingTop: headerTopPad,
        }}
      >
        <div
          className={`pointer-events-auto relative mx-auto w-full max-w-lg overflow-visible ${safeHorizontalPad}`}
        >
          <div
            className={[
              "relative z-20 box-border w-full min-w-0 overflow-visible rounded-full",
              "border border-[var(--bottom-tab-border)] p-1.5",
              "shadow-[0_2px_10px_rgba(0,0,0,0.12),0_0_0_1px_var(--bottom-tab-pill-ring)]",
              "app-dark:shadow-[0_2px_12px_rgba(0,0,0,0.28),0_0_0_1px_var(--bottom-tab-pill-ring)]",
              isGroup
                ? "min-h-[48px] items-center"
                : "h-[48px] min-h-[48px] max-h-[48px]",
            ].join(" ")}
          >
            {/* Blur on a sibling layer so overflow (borders / member count) is not clipped */}
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 rounded-full bg-[var(--glass-bg)] backdrop-blur-[var(--glass-blur)] [-webkit-backdrop-filter:blur(var(--glass-blur))]"
            />
            <div className="relative z-10 flex h-full min-h-[32px] w-full items-center justify-between overflow-visible">
            <div className="relative z-10 shrink-0">
              <button
                type="button"
                onClick={playAnimatedDismiss}
                className={inviteThreadHeaderBackButtonClass}
                aria-label="Back"
              >
                <PiArrowLeft
                  className={inviteThreadHeaderBackArrowClass}
                  aria-hidden
                />
              </button>
            </div>

            {isGroup ? (
              <button
                type="button"
                onClick={openGroupSettings}
                className="absolute left-1/2 top-1/2 z-0 flex max-w-[calc(100%-9.5rem)] -translate-x-1/2 -translate-y-1/2 items-start gap-1.5 rounded-md px-1 py-0.5 text-left outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-amber-400/40"
                aria-label="Group settings"
              >
                <span className="mt-[2px] flex h-[14px] w-[14px] shrink-0 items-center justify-center text-[var(--text)]/72 app-dark:text-white/78">
                  <PiGearSix className="h-3.5 w-3.5" aria-hidden />
                </span>
                <span
                  className="mt-[3px] h-3 w-px shrink-0 bg-[var(--text)]/20 app-dark:bg-white/24"
                  aria-hidden
                />
                <span className="flex min-w-0 flex-1 items-start gap-1">
                  <span className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[var(--text)] line-clamp-2">
                    {headerTitle}
                  </span>
                  {mutedHeaderIcon ? (
                    <span className="mt-[2px] shrink-0">{mutedHeaderIcon}</span>
                  ) : null}
                </span>
              </button>
            ) : otherProfilePath ? (
              <Link
                to={otherProfilePath}
                aria-label={`View ${headerTitle}`}
                className="absolute left-1/2 top-1/2 z-0 flex max-w-[calc(100%-8.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col items-center rounded-md px-1 py-0.5 text-center leading-tight outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-amber-400/40"
              >
                <p className="flex max-w-full items-center justify-center gap-1 truncate text-sm font-semibold text-[var(--text)]">
                  <span className="truncate">{headerTitle}</span>
                  {mutedHeaderIcon}
                </p>
                {showHeaderSubtitle ? (
                  <p className="max-w-full truncate text-[11px] text-[var(--text)]/55">
                    {headerSubtitle}
                  </p>
                ) : null}
              </Link>
            ) : (
              <div className="pointer-events-none absolute left-1/2 top-1/2 z-0 flex max-w-[calc(100%-8.5rem)] -translate-x-1/2 -translate-y-1/2 flex-col items-center px-1 text-center leading-tight">
                <p className="flex max-w-full items-center justify-center gap-1 truncate text-sm font-semibold text-[var(--text)]">
                  <span className="truncate">{headerTitle}</span>
                  {mutedHeaderIcon}
                </p>
                {showHeaderSubtitle ? (
                  <p className="truncate text-[11px] text-[var(--text)]/55">
                    {headerSubtitle}
                  </p>
                ) : null}
              </div>
            )}

            <div className="relative z-10 flex shrink-0 items-center justify-end gap-1.5 overflow-visible">
              {isGroup ? (
                <button
                  type="button"
                  onClick={() => openGroupPeople(false)}
                  aria-label="Group people"
                  className="relative flex min-h-[32px] min-w-[44px] cursor-pointer items-center justify-center overflow-visible rounded-full border border-transparent bg-transparent px-0.5 shadow-none outline-none backdrop-blur-none transition-opacity focus-visible:ring-2 focus-visible:ring-amber-400/40"
                >
                  <GroupMemberAvatarStack
                    members={groupAvatarStack.members}
                    status={groupAvatarStack.status}
                    size={32}
                    layout="horizontal"
                  />
                  {displayMemberCount > 0 ? (
                    <div className="pointer-events-none absolute bottom-0 left-1/2 z-20 flex h-5 min-w-5 -translate-x-1/2 translate-y-1/2 items-center justify-center rounded-full border border-amber-500/70 bg-amber-400 px-1.5 text-[10px] font-semibold leading-none tabular-nums text-neutral-900 ring-2 ring-[var(--bg)]">
                      {displayMemberCount}
                    </div>
                  ) : null}
                </button>
              ) : otherProfilePath ? (
                <Link
                  to={otherProfilePath}
                  aria-label={`View ${headerTitle}`}
                  className="shrink-0 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
                >
                  <ChooserPillAvatar
                    url={otherProfile?.avatar_url}
                    echoPreset={otherProfile?.echo_preset}
                    name={headerTitle}
                    userId={otherUserId}
                    className={inviteThreadHeaderSidePillSizeClass}
                    borderClassName={inviteThreadHeaderSidePillBorderClass}
                  />
                </Link>
              ) : (
                <ChooserPillAvatar
                  url={otherProfile?.avatar_url}
                  echoPreset={otherProfile?.echo_preset}
                  name={headerTitle}
                  userId={otherUserId}
                  className={inviteThreadHeaderSidePillSizeClass}
                  borderClassName={inviteThreadHeaderSidePillBorderClass}
                />
              )}
            </div>
            </div>
          </div>

          {isGroup && groupUpSourceContext ? (
            <div
              className="relative z-10 -mt-3 overflow-hidden rounded-t-none rounded-b-2xl border-x border-b border-[var(--bottom-tab-border)] border-t-0 bg-[var(--glass-bg)] shadow-[0_2px_10px_rgba(0,0,0,0.08)] backdrop-blur-[var(--glass-blur)] [-webkit-backdrop-filter:blur(var(--glass-blur))] app-dark:shadow-[0_2px_12px_rgba(0,0,0,0.22)]"
            >
              <PlanSourceContextBar
                variant="thread"
                sourceContext={groupUpSourceContext}
                expanded={sourceContextExpanded}
                onToggleExpand={() =>
                  setSourceContextExpanded((expanded) => !expanded)
                }
                onTap={() =>
                  navigateToPostDetailInApp(
                    navigate,
                    location,
                    groupUpSourceContext.post_type,
                    groupUpSourceContext.source_post_id
                  )
                }
              />
            </div>
          ) : null}

          {isGroup && !membershipInactive && groupPins.length > 0 ? (
            <DmGroupPinnedMessagesStrip
              pins={groupPins}
              expanded={groupPinsExpanded}
              tuckUnderHeader={!groupUpSourceContext}
              onToggleExpand={() =>
                setGroupPinsExpanded((open) => !open)
              }
              onCollapse={() => setGroupPinsExpanded(false)}
              onSelectPin={handleSelectPinnedMessage}
            />
          ) : null}

          <div className="pb-2.5" />
        </div>
      </div>

      {/* Messages */}
      <div
        ref={scrollLayerRef}
        {...panelSwipeProps}
        className={`absolute inset-0 overflow-y-auto overscroll-contain [-webkit-overflow-scrolling:touch] ${safeHorizontalPad}`}
        style={{
          paddingTop: scrollPadTop,
          paddingBottom: scrollPadBottom,
          touchAction: "pan-y",
        }}
      >
        <div
          ref={messageListContentRef}
          className="mx-auto flex min-h-full w-full max-w-lg flex-col justify-end pb-2"
        >
          {loading && messages.length === 0 ? (
            <p className="py-8 text-center text-sm text-[var(--text)]/60">
              Loading…
            </p>
          ) : loadError ? (
            <p className="py-8 text-center text-sm text-red-500/90" role="alert">
              {loadError}
            </p>
          ) : (
            <>
          {newestRefreshError && showMessageList ? (
            <div
              className="mb-2 flex flex-col items-center gap-1.5 px-3 pt-2"
              role="status"
              data-dm-newest-refresh-error=""
            >
              <p className="text-center text-[11px] text-red-500/90">
                {newestRefreshError}
              </p>
              <button
                type="button"
                data-dm-newest-refresh-retry=""
                className="rounded-full border border-[var(--border)] bg-[var(--surface-2)]/90 px-3 py-1 text-[11px] font-medium text-[var(--text)]/80"
                onClick={() => {
                  reconcileNewestRef.current?.({ force: true });
                }}
              >
                Retry
              </button>
            </div>
          ) : null}
          {showMessageList && messages.length === 0 && !photoUi ? (
            <p className="py-8 text-center text-sm text-[var(--text)]/50">
              No messages yet. Say hello.
            </p>
          ) : (
            <>
              {pinWindowMode ? (
                <div className="mb-3 flex flex-col items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    data-dm-pin-window-back-to-latest=""
                    onClick={restoreLatestFromPinWindow}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface-2)]/90 px-3 py-1.5 text-[11px] font-medium text-[var(--text)]/75 transition-opacity"
                  >
                    {PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY}
                  </button>
                  {pinWindowJumpLoading ? (
                    <p className="text-center text-[11px] text-[var(--text)]/55">
                      {PIN_MESSAGE_WINDOW_JUMP_LOADING_COPY}
                    </p>
                  ) : null}
                </div>
              ) : hasMoreOlder ? (
                <div className="mb-3 flex flex-col items-center gap-1.5 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleLoadOlder()}
                    disabled={loadingOlder || !olderCursor}
                    className="rounded-full border border-[var(--border)] bg-[var(--surface-2)]/90 px-3 py-1.5 text-[11px] font-medium text-[var(--text)]/75 transition-opacity disabled:pointer-events-none disabled:opacity-45"
                  >
                    {loadingOlder ? "Loading…" : "Load older messages"}
                  </button>
                  {loadOlderError ? (
                    <p
                      className="text-center text-[11px] text-red-500/90"
                      role="alert"
                    >
                      {loadOlderError}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <ul className="flex flex-col">
                {messages.map((m, index) => {
                  const mine =
                    !!viewerUserId && m.sender_user_id === viewerUserId;
                  const showDaySep = shouldShowDaySeparator(messages, index);
                  const showTime = isEndOfSenderRun(messages, index);
                  const showSenderStart =
                    isGroup && !mine && isStartOfSenderRun(messages, index);
                  const dayLabel = showDaySep
                    ? formatDmDayLabel(m.created_at)
                    : "";
                  const timeLabel = showTime
                    ? formatDmMessageTime(m.created_at)
                    : "";
                  const senderMember = isGroup
                    ? membersByUserId.get(m.sender_user_id)
                    : undefined;
                  const senderLabel = isGroup
                    ? memberPrimaryLabel(senderMember)
                    : headerTitle;
                  const senderAvatarUrl = isGroup
                    ? senderMember?.avatar_url
                    : otherProfile?.avatar_url;
                  const senderEchoPreset = isGroup
                    ? senderMember?.echo_preset
                    : otherProfile?.echo_preset;
                  const senderAvatarUserId = isGroup
                    ? senderMember?.user_id ?? null
                    : otherUserId;
                  const senderProfilePath = isGroup
                    ? senderMember?.username?.trim()
                      ? profileByUsername(senderMember.username.trim())
                      : null
                    : otherProfilePath;
                  const isMatchContext = m.message_kind === "match_context";
                  const matchSnapshot =
                    isMatchContext &&
                    m.reference_snapshot &&
                    "subtype" in m.reference_snapshot
                      ? m.reference_snapshot
                      : null;
                  const isSharedPost = m.message_kind === "shared_post";
                  const sharedNote = isSharedPost
                    ? sharedPostNote(m.body)
                    : null;
                  const sharedMalformed = isSharedPost
                    ? isMalformedSharedPost(m)
                    : false;
                  const sharedRefId = isSharedPost
                    ? (m.reference_id ?? "").trim()
                    : "";
                  const sharedEntry = sharedRefId
                    ? sharedPostEntries[sharedRefId]
                    : undefined;
                  const sharedCardStatus = sharedMalformed
                    ? ("malformed" as const)
                    : (sharedEntry?.status ?? "pending");

                  if (isMatchContext) {
                    return (
                      <Fragment key={messageKey(m)}>
                        {showDaySep && dayLabel ? (
                          <li className="mb-4 mt-3 flex justify-center first:mt-1">
                            <span className="rounded-full bg-[color-mix(in_oklab,var(--surface-2)_60%,transparent)] px-3 py-0.5 text-[10px] font-medium text-[var(--text)]/40 shadow-sm backdrop-blur-sm tabular-nums">
                              {dayLabel}
                            </span>
                          </li>
                        ) : null}
                        <li className="mb-3 flex justify-center last:mb-1">
                          {matchSnapshot ? (
                            <MatchContextMessage snapshot={matchSnapshot} />
                          ) : null}
                        </li>
                      </Fragment>
                    );
                  }

                  const replySnap = m.reply_snapshot ?? null;
                  const showReplyQuote = messageHasReplyQuote(m) && !!replySnap;
                  const replyParentLoaded = findLoadedReplyParent(
                    messages,
                    m.reply_to_message_id
                  );
                  const replyOriginalStatus = !replySnap
                    ? ("unavailable" as const)
                    : !(m.reply_to_message_id ?? "").trim()
                      ? ("unavailable" as const)
                      : replyParentLoaded
                        ? ("loaded" as const)
                        : ("not_loaded" as const);
                  const canMessageActions = messageSupportsReplyActions(
                    m.message_kind
                  );
                  /** Scroll-to-parent flash only — no amber selection ring for the action menu. */
                  const isScrollFlash = highlightedMessageId === m.id;

                  const replyQuoteEl = showReplyQuote && replySnap ? (
                    <DmReplyQuote
                      snapshot={replySnap}
                      senderLabel={resolveSnapshotSenderLabel(
                        replySnap.sender_user_id
                      )}
                      mine={mine}
                      originalStatus={replyOriginalStatus}
                      onActivate={() =>
                        activateReplyQuote(m.reply_to_message_id)
                      }
                    />
                  ) : messageHasReplyQuote(m) && !replySnap ? (
                    <p
                      className={`mb-1.5 text-[10px] leading-none ${
                        mine
                          ? "text-neutral-700/45 app-dark:text-[var(--text)]/40"
                          : "text-[var(--text)]/38"
                      }`}
                      data-dm-reply-quote-missing
                    >
                      Original unavailable
                    </p>
                  ) : null;

                  const bubbleBody = isSharedPost ? (
                    <div className="flex min-w-0 max-w-full flex-col gap-1.5">
                      {replyQuoteEl}
                      {isDuoCommentMessage(m) ? (
                        <p className="text-[11px] font-medium leading-none text-orange-800 supports-[background-clip:text]:bg-gradient-to-r supports-[background-clip:text]:from-orange-700 supports-[background-clip:text]:via-amber-500 supports-[background-clip:text]:to-yellow-400 supports-[background-clip:text]:bg-clip-text supports-[background-clip:text]:text-transparent app-dark:text-amber-200 app-dark:supports-[background-clip:text]:from-orange-300 app-dark:supports-[background-clip:text]:via-amber-200 app-dark:supports-[background-clip:text]:to-yellow-200">
                          Duo comment
                        </p>
                      ) : null}
                      {sharedNote ? (
                        isDuoCommentMessage(m) ? (
                          <div className={duoCommentFrameClass}>
                            <div className="overflow-hidden rounded-[1.15rem] bg-[var(--bg)]">
                              <div className={duoCommentBubbleClass(mine)}>
                                <p className="whitespace-pre-wrap break-words">
                                  {sharedNote}
                                </p>
                              </div>
                            </div>
                          </div>
                        ) : (
                          <div className={dmTextBubbleClass(mine)}>
                            <p className="whitespace-pre-wrap break-words">
                              {sharedNote}
                            </p>
                          </div>
                        )
                      ) : null}
                      <SharedPostMessageCard
                        status={sharedCardStatus}
                        data={sharedEntry?.data}
                        fallbackPostType={sharedPostFallbackType(m)}
                        onOpen={
                          sharedCardStatus === "ready" && sharedEntry?.data
                            ? () =>
                                navigateToPostDetailInApp(
                                  navigate,
                                  location,
                                  sharedEntry.data!.post_type,
                                  sharedEntry.data!.id
                                )
                            : undefined
                        }
                        onRetry={
                          sharedCardStatus === "error" && sharedRefId
                            ? () => {
                                void ensureSharedPostsResolved([sharedRefId]);
                              }
                            : undefined
                        }
                      />
                    </div>
                  ) : m.message_kind === "image" ? (
                    <div className="flex min-w-0 max-w-full flex-col">
                      {replyQuoteEl}
                      <DmImageBubble
                        message={m}
                        mine={mine}
                        viewerUserId={viewerUserId}
                        preferEager={m.id === newestTipId}
                        onOpenImage={(src) => {
                          setPrivateImageViewer({
                            messageId: m.id,
                            hintSrc: src,
                            image_expires_at: m.image_expires_at ?? null,
                            image_expired_at: m.image_expired_at ?? null,
                          });
                        }}
                      />
                    </div>
                  ) : (
                    <div className={dmTextBubbleClass(mine)}>
                      {replyQuoteEl}
                      <p className="whitespace-pre-wrap break-words">{m.body}</p>
                    </div>
                  );

                  return (
                    <Fragment key={messageKey(m)}>
                      {showDaySep && dayLabel ? (
                        <li className="mb-4 mt-3 flex justify-center first:mt-1">
                          <span className="rounded-full bg-[color-mix(in_oklab,var(--surface-2)_60%,transparent)] px-3 py-0.5 text-[10px] font-medium text-[var(--text)]/40 shadow-sm backdrop-blur-sm tabular-nums">
                            {dayLabel}
                          </span>
                        </li>
                      ) : null}
                      <li
                        data-dm-message-id={m.id}
                        className={`mb-3 flex last:mb-1 ${
                          mine ? "justify-end" : "justify-start"
                        } ${
                          isScrollFlash
                            ? "rounded-2xl bg-[color-mix(in_oklab,var(--text)_5%,transparent)]"
                            : ""
                        }`}
                      >
                        <div
                          className={`flex min-w-0 max-w-[min(100%,79%,20.35rem)] flex-col gap-1 ${
                            mine ? "items-end" : "items-start"
                          }`}
                        >
                          <div
                            className={`flex min-w-0 max-w-full items-start gap-1.5 ${
                              mine ? "flex-row-reverse" : "flex-row"
                            }`}
                          >
                            {/* Group only: incoming avatars. 1:1 DM uses header avatar. */}
                            {!mine && isGroup ? (
                              <span className="flex h-[44px] min-w-[44px] shrink-0 items-start justify-center pt-[1px]">
                                {!showSenderStart ? (
                                  <span className="h-[30px] w-[30px]" aria-hidden />
                                ) : senderProfilePath ? (
                                  <Link
                                    to={senderProfilePath}
                                    aria-label={`View ${senderLabel}`}
                                    className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
                                  >
                                    <Avatar
                                      url={senderAvatarUrl}
                                      echoPreset={senderEchoPreset}
                                      name={senderLabel}
                                      userId={senderAvatarUserId}
                                      size={30}
                                      tightLineBox
                                      disableInnerPointer
                                      className="rounded-full"
                                    />
                                  </Link>
                                ) : (
                                  <Avatar
                                    url={senderAvatarUrl}
                                    echoPreset={senderEchoPreset}
                                    name={senderLabel}
                                    userId={senderAvatarUserId}
                                    size={30}
                                    tightLineBox
                                    className="rounded-full"
                                  />
                                )}
                              </span>
                            ) : null}
                            {canMessageActions ? (
                              <DmMessageActionTarget
                                disabled={!!messageActions || membershipInactive}
                                onOpenActions={() => openMessageActions(m)}
                              >
                                {bubbleBody}
                              </DmMessageActionTarget>
                            ) : (
                              bubbleBody
                            )}
                          </div>
                          {showTime && timeLabel ? (
                            <p
                              className={`px-0.5 text-[10px] tabular-nums leading-none text-[var(--text)]/40 ${
                                mine
                                  ? "text-right"
                                  : isGroup
                                    ? "pl-[calc(44px+0.375rem)] text-left"
                                    : "text-left"
                              }`}
                              data-dm-message-time
                            >
                              <span>{timeLabel}</span>
                              {messageShowsEditedMarker(m) ? (
                                <span
                                  className="font-normal normal-case tracking-normal text-[var(--text)]/34"
                                  data-dm-message-edited
                                >
                                  {" "}
                                  · edited
                                </span>
                              ) : null}
                            </p>
                          ) : null}
                        </div>
                      </li>
                    </Fragment>
                  );
                })}
              </ul>
            </>
          )}
            </>
          )}
        </div>
      </div>

      {/* Bottom message fade — above composer; does not cover input */}
      <div
        aria-hidden
        className="pointer-events-none absolute left-0 right-0 z-[19] h-7 bg-gradient-to-t from-[var(--bg)] to-transparent"
        style={{
          bottom: `${bottomChromeOuterHeightPx}px`,
        }}
      />

      {/* Composer */}
      <div
        ref={bottomChromeOuterRef}
        className={`pointer-events-none absolute bottom-0 left-0 right-0 z-20 bg-[var(--bg)] ${safeHorizontalPad}`}
        style={{ paddingBottom: composerBottomGap }}
      >
        <div
          ref={bottomChromeContentRef}
          className="mx-auto flex w-full max-w-lg flex-col items-center gap-1.5 pb-1"
        >
          {submitError ? (
            <p
              className="pointer-events-auto max-w-lg text-center text-xs text-red-500/95"
              role="alert"
            >
              {submitError}
            </p>
          ) : null}

          {composerHelperText && composerHelperKind === "limit" ? (
            <p
              className="pointer-events-none max-w-lg rounded-full bg-amber-400/18 px-3 py-1 text-center text-[12px] font-medium leading-snug text-amber-900/90 ring-1 ring-amber-500/25 app-dark:bg-amber-400/16 app-dark:text-amber-200/92 app-dark:ring-amber-400/28"
              role="status"
            >
              {composerHelperText}
            </p>
          ) : null}

          {composerHelperText && composerHelperKind === "request" ? (
            <p
              className="pointer-events-none max-w-lg rounded-full bg-amber-400/10 px-3 py-1 text-center text-[11px] leading-snug text-amber-900/72 ring-1 ring-amber-500/15 app-dark:bg-amber-400/10 app-dark:text-amber-200/70 app-dark:ring-amber-400/18"
              role="status"
            >
              {composerHelperText}
            </p>
          ) : null}

          {showWaitingComposer ? (
            <>
              {!isBlockedComposer ? (
                <p
                  className="pointer-events-none max-w-lg px-2 text-center text-[11px] leading-snug text-[var(--text)]/48"
                  role="status"
                >
                  You can continue messaging once they reply or you become
                  friends.
                </p>
              ) : null}
              <div
                className="pointer-events-none flex w-full max-w-lg items-center justify-center border-2 border-neutral-400/55 bg-neutral-200/90 px-4 shadow-[inset_0_1px_0_0_rgba(255,255,255,0.35)] app-dark:border-white/28 app-dark:bg-[color-mix(in_oklab,var(--surface-2)_72%,#0a0a0b)] app-dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                style={{
                  borderRadius: 9999,
                  boxSizing: "border-box",
                  height: COMPOSER_PILL_OUTER_HEIGHT_PX,
                  minHeight: COMPOSER_PILL_OUTER_HEIGHT_PX,
                  maxHeight: COMPOSER_PILL_OUTER_HEIGHT_PX,
                }}
                role="status"
                aria-live="polite"
              >
                <p className="truncate px-1 text-center text-[13px] font-medium leading-none text-neutral-800 app-dark:text-[var(--text)]/88">
                  {isBlockedComposer
                    ? "Messaging is unavailable."
                    : `Waiting for ${partnerLabel} to reply.`}
                </p>
              </div>
            </>
          ) : (
          <>
          {photoUi && !editTarget ? (
            <div className="pointer-events-auto flex w-full max-w-lg justify-start px-1">
              <div className="relative">
                <img
                  src={photoUi.previewUrl}
                  alt=""
                  decoding="async"
                  className={`h-24 w-24 rounded-2xl object-cover ring-1 ring-amber-500/35 ${
                    photoUi.phase === "sending" ? "opacity-70" : ""
                  }`}
                />
                {photoUi.phase === "sending" ? (
                  <p className="mt-1 text-[10px] leading-none text-[var(--text)]/60">
                    Sending photo…
                  </p>
                ) : null}
                {photoUi.phase === "failed" && photoUi.error ? (
                  <p className="mt-1 max-w-40 text-[10px] leading-snug text-red-500/95" role="alert">
                    {photoUi.error}
                  </p>
                ) : null}
                {photoUi.phase !== "sending" ? (
                  <button
                    type="button"
                    onClick={removeSelectedPhoto}
                    aria-label="Remove photo"
                    className="absolute -right-2 -top-2 flex h-7 w-7 items-center justify-center rounded-full border border-neutral-900/55 bg-white text-neutral-900 shadow-sm app-dark:border-white/80 app-dark:bg-neutral-950 app-dark:text-white"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      aria-hidden
                    >
                      <path d="M18 6 6 18" />
                      <path d="m6 6 12 12" />
                    </svg>
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
          <div className="pointer-events-auto relative w-full max-w-lg">
            {showGroupMentionSuggestions ? (
              <MentionSuggestionList
                suggestions={mentionSuggestions}
                onSelect={insertMentionParticipant}
                listboxRef={mentionListboxRef}
              />
            ) : null}
          {editTarget ? (
            <DmComposerEditPreview onCancel={cancelEditMessage} />
          ) : replyTarget ? (
            <DmComposerReplyPreview
              target={replyTarget}
              showSender={isGroup}
              onCancel={clearReplyTarget}
            />
          ) : null}
          <div
            className={`flex w-full max-w-lg gap-2 border-2 border-neutral-900/17 bg-[color-mix(in_oklab,var(--surface-2)_26%,transparent)] shadow-[inset_0_1px_0_0_rgba(255,255,255,0.18)] backdrop-blur-xl app-dark:border-white/28 app-dark:bg-[color-mix(in_oklab,var(--surface-2)_18%,transparent)] app-dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.08)] ${
              composerInputShape === "pill" ? "overflow-visible p-0" : "p-1.5"
            } ${
              composerInputShape === "multiline"
                ? "min-h-0 items-end"
                : "items-center"
            }`}
            style={{
              borderRadius:
                composerInputShape === "pill"
                  ? 9999
                  : COMPOSER_MULTILINE_CORNER_PX,
              ...(composerInputShape === "pill"
                ? {
                    boxSizing: "border-box",
                    height: COMPOSER_PILL_OUTER_HEIGHT_PX,
                    minHeight: COMPOSER_PILL_OUTER_HEIGHT_PX,
                    maxHeight: COMPOSER_PILL_OUTER_HEIGHT_PX,
                    padding: COMPOSER_PILL_INSET_PX,
                  }
                : {}),
            }}
          >
            <div
              className={`relative min-h-0 min-w-0 flex-1 ${
                composerInputShape === "multiline" ? "self-end" : ""
              }`}
            >
              <div
                className={`relative overflow-hidden border border-neutral-900/14 bg-[color-mix(in_oklab,var(--surface-2)_52%,var(--bg))] px-3 shadow-[inset_0_1px_2px_rgba(0,0,0,0.05)] app-dark:border-white/14 app-dark:bg-[color-mix(in_oklab,var(--surface-2)_36%,var(--bg))] app-dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.2)] ${
                  composerInputShape === "pill" ? "box-border" : "min-h-0"
                }`}
                style={{
                  borderRadius:
                    composerInputShape === "pill"
                      ? 9999
                      : COMPOSER_MULTILINE_CORNER_PX,
                  ...(composerInputShape === "pill"
                    ? {
                        height: COMPOSER_TRACK_HEIGHT_PX,
                        minHeight: COMPOSER_TRACK_HEIGHT_PX,
                        maxHeight: COMPOSER_TRACK_HEIGHT_PX,
                      }
                    : {}),
                }}
              >
                <textarea
                  ref={draftTextareaRef}
                  value={draft}
                  onChange={(e) => {
                    const v = e.target.value;
                    const sel = e.target.selectionStart ?? v.length;
                    setDraft(v);
                    setComposerCaret(sel);
                    captureComposerSelection(e.currentTarget, v.length);
                    if (submitError) setSubmitError(null);
                  }}
                  onSelect={(e) => {
                    const len = e.currentTarget.value.length;
                    const sel = e.currentTarget.selectionStart ?? len;
                    setComposerCaret(sel);
                    captureComposerSelection(e.currentTarget, len);
                  }}
                  onClick={(e) => {
                    const len = e.currentTarget.value.length;
                    const sel = e.currentTarget.selectionStart ?? len;
                    setComposerCaret(sel);
                    captureComposerSelection(e.currentTarget, len);
                  }}
                  onKeyUp={(e) => {
                    const len = e.currentTarget.value.length;
                    const sel = e.currentTarget.selectionStart ?? len;
                    setComposerCaret(sel);
                    captureComposerSelection(e.currentTarget, len);
                  }}
                  onFocus={onComposerFocus}
                  onBlur={onComposerBlur}
                  onKeyDown={(e) => {
                    // M2: Enter / Return / Shift+Enter insert a newline (native
                    // textarea). Never send from the keyboard — Send button only.
                    // Do not preventDefault on Enter (preserves IME, e.g. Amharic).
                    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                    if (
                      e.key === "Escape" &&
                      showGroupMentionSuggestions
                    ) {
                      e.preventDefault();
                      setMentionSuggestionsDismissed(true);
                      return;
                    }
                    if (e.key === "Escape" && editTargetRef.current) {
                      e.preventDefault();
                      cancelEditMessage();
                    }
                  }}
                  enterKeyHint="enter"
                  placeholder={editTarget ? "Edit message…" : "Message…"}
                  aria-label={editTarget ? "Edit message" : "Message"}
                  rows={1}
                  disabled={
                    sending ||
                    editSaving ||
                    !!loadError ||
                    membershipInactive
                  }
                  className={`box-border w-full resize-none border-0 bg-transparent text-base text-[var(--text)] placeholder:text-[var(--text)]/38 focus:outline-none focus:ring-0 disabled:opacity-50 ${
                    composerInputShape === "pill"
                      ? "py-0 leading-none"
                      : "py-1.5 leading-[1.45]"
                  }`}
                  style={{
                    maxHeight: DRAFT_TEXTAREA_MAX_PX,
                    overflowY: "auto",
                    ...(composerInputShape === "pill"
                      ? {
                          height: COMPOSER_PILL_TEXT_LINE_HEIGHT_PX,
                          minHeight: COMPOSER_PILL_TEXT_LINE_HEIGHT_PX,
                          lineHeight: `${COMPOSER_PILL_TEXT_LINE_HEIGHT_PX}px`,
                        }
                      : {}),
                  }}
                />
              </div>
            </div>

            <input
              ref={photoInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
              className="hidden"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (file) void beginPhotoFile(file);
              }}
            />
            <button
              type="button"
              onClick={() => void handlePickPhoto()}
              disabled={
                !!editTarget ||
                photoSending ||
                photoPreparing ||
                sending ||
                !!loadError ||
                membershipInactive ||
                accessBlocksSend
              }
              aria-label="Add a photo"
              aria-hidden={!!editTarget}
              tabIndex={editTarget ? -1 : undefined}
              className={`flex shrink-0 items-center justify-center rounded-full border text-base transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/45 disabled:pointer-events-none disabled:opacity-40 ${
                editTarget ? "hidden" : ""
              } ${composerInputShape === "pill" ? "" : "h-9 w-9"} ${
                composerInputShape === "multiline" ? "self-end" : "self-center"
              } ${
                photoSending ||
                photoPreparing ||
                sending ||
                !!loadError ||
                membershipInactive ||
                accessBlocksSend
                  ? "border-neutral-900/22 bg-[color-mix(in_oklab,var(--surface-2)_34%,transparent)] text-neutral-700/88 shadow-sm app-dark:border-white/32 app-dark:bg-white/[0.1] app-dark:text-white/72 app-dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                  : "border-amber-500/42 bg-gradient-to-br from-amber-200/90 via-amber-100/82 to-yellow-50/74 text-amber-950/90 shadow-sm app-dark:border-amber-400/38 app-dark:from-amber-400/55 app-dark:via-amber-500/42 app-dark:to-amber-600/38 app-dark:text-amber-50/94"
              }`}
              style={
                composerInputShape === "pill"
                  ? {
                      width: COMPOSER_TRACK_HEIGHT_PX,
                      height: COMPOSER_TRACK_HEIGHT_PX,
                      minWidth: COMPOSER_TRACK_HEIGHT_PX,
                      minHeight: COMPOSER_TRACK_HEIGHT_PX,
                    }
                  : undefined
              }
            >
              <DmComposerImagePlus className="h-[1.2rem] w-[1.2rem]" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (editTarget) {
                  void saveEditMessage();
                  return;
                }
                void handleSend();
              }}
              disabled={sendDisabled || !!loadError || membershipInactive}
              aria-label={
                editTarget
                  ? editSaving
                    ? "Saving…"
                    : "Save edit"
                  : sending || photoSending
                    ? "Sending…"
                    : "Send message"
              }
              data-dm-composer-primary={editTarget ? "save" : "send"}
              className={`flex shrink-0 items-center justify-center rounded-full border text-base transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/45 disabled:pointer-events-none ${
                composerInputShape === "pill" ? "" : "h-9 w-9"
              } ${
                composerInputShape === "multiline"
                  ? "self-end"
                  : "self-center"
              } ${
                sendDisabled && !(sending || editSaving)
                  ? "border-neutral-900/22 bg-[color-mix(in_oklab,var(--surface-2)_34%,transparent)] text-neutral-700/88 shadow-sm app-dark:border-white/32 app-dark:bg-white/[0.1] app-dark:text-white/72 app-dark:shadow-[inset_0_1px_0_0_rgba(255,255,255,0.06)]"
                  : "border-amber-500/42 bg-gradient-to-br from-amber-200/90 via-amber-100/82 to-yellow-50/74 text-amber-950/90 shadow-sm app-dark:border-amber-400/38 app-dark:from-amber-400/55 app-dark:via-amber-500/42 app-dark:to-amber-600/38 app-dark:text-amber-50/94"
              } ${sending || editSaving ? "opacity-90" : ""}`}
              style={
                composerInputShape === "pill"
                  ? {
                      width: COMPOSER_TRACK_HEIGHT_PX,
                      height: COMPOSER_TRACK_HEIGHT_PX,
                      minWidth: COMPOSER_TRACK_HEIGHT_PX,
                      minHeight: COMPOSER_TRACK_HEIGHT_PX,
                    }
                  : undefined
              }
            >
              {sending || photoSending || editSaving ? (
                <span className="text-xs font-semibold leading-none tracking-tighter text-current">
                  …
                </span>
              ) : editTarget ? (
                <PiCheck className="h-[1.2rem] w-[1.2rem]" aria-hidden />
              ) : (
                <PiPaperPlaneRight
                  className="h-[1.2rem] w-[1.2rem]"
                  aria-hidden
                />
              )}
            </button>
          </div>
          </div>
          </>
          )}
        </div>
      </div>

      <div {...edgeStripProps} />

      {isGroup ? (
        <>
          <GroupPeopleSheet
            open={peopleSheetOpen}
            onClose={() => {
              setPeopleSheetOpen(false);
              setPeopleManageMode(false);
            }}
            title={groupHeaderTitle}
            memberCountLabel={groupHeaderSubtitle}
            members={groupMembers}
            createdByUserId={groupCreatedBy}
            safeHorizontalPadClass={safeHorizontalPad}
            manageMode={peopleManageMode}
            viewerUserId={viewerUserId}
            onRemoveMember={(userId) => {
              const m = groupMembers.find((row) => row.user_id === userId);
              const label =
                m?.display_name?.trim() ||
                m?.username?.trim() ||
                "this member";
              setRemoveTarget({ userId, label });
            }}
          />
          <GroupSettingsSheet
            open={settingsSheetOpen}
            onClose={() => setSettingsSheetOpen(false)}
            conversationId={conversationId}
            title={groupHeaderTitle}
            description={groupDescription}
            isGroupAdmin={isGroupAdmin}
            notificationsMuted={notificationsMuted}
            muteBusy={muteBusy}
            onToggleMute={() => void handleToggleNotificationsMuted()}
            onOpenPeople={() => openGroupPeople(false)}
            onAddPeople={() => setAddPeopleOpen(true)}
            onManagePeople={() => openGroupPeople(true)}
            onLeaveGroup={handleLeaveGroupRequest}
            onDeleteGroup={
              isGroupAdmin ? handleDeleteGroupRequest : undefined
            }
            onSaveDetails={handleSaveGroupDetails}
          />
          <AddPeoplePicker
            open={addPeopleOpen}
            onClose={() => setAddPeopleOpen(false)}
            conversationId={conversationId}
            activeMemberIds={activeMemberIds}
            activeMemberCount={groupMemberCount}
            onAdded={refreshGroupMembers}
          />
          <ConfirmDialog
            open={leaveConfirmOpen}
            onClose={() => {
              if (!leaveBusy) setLeaveConfirmOpen(false);
            }}
            onConfirm={() => void handleConfirmLeave()}
            title="Leave this group?"
            message="You will stop receiving messages from this group."
            confirmLabel="Leave"
            confirmVariant="dangerSoft"
            isLoading={leaveBusy}
            higherZIndex
          />
          <ConfirmDialog
            open={dissolveConfirmOpen}
            onClose={() => {
              if (!dissolveBusy) setDissolveConfirmOpen(false);
            }}
            onConfirm={() => void handleConfirmDissolveGroup()}
            title="Delete group?"
            message="This will end the group for everyone and remove it from Messages. This can’t be undone."
            confirmLabel="Delete group"
            confirmVariant="dangerSoft"
            isLoading={dissolveBusy}
            higherZIndex
          />
          <ConfirmDialog
            open={!!removeTarget}
            onClose={() => {
              if (!removeBusy) setRemoveTarget(null);
            }}
            onConfirm={() => void handleConfirmRemove()}
            title="Remove member?"
            message={
              removeTarget
                ? `Remove ${removeTarget.label} from this group?`
                : "Remove this member from the group?"
            }
            confirmLabel="Remove"
            confirmVariant="dangerSoft"
            isLoading={removeBusy}
            higherZIndex
          />
        </>
      ) : null}
      <DmPrivateImageLightbox
        open={!!privateImageViewer}
        viewerUserId={viewerUserId}
        message={
          privateImageViewer
            ? {
                id: privateImageViewer.messageId,
                message_kind: "image",
                image_expires_at: privateImageViewer.image_expires_at,
                image_expired_at: privateImageViewer.image_expired_at,
              }
            : null
        }
        hintSrc={privateImageViewer?.hintSrc ?? null}
        onClose={() => setPrivateImageViewer(null)}
      />
      <DmMessageActionsSheet
        open={!!messageActions}
        onClose={closeMessageActions}
        anchorRect={messageActions?.anchorRect ?? null}
        align={messageActions?.align ?? "start"}
        scrollParent={messageActions?.scrollParent ?? null}
        getObstructionTop={getMessageActionObstructionTop}
        canCopy={
          !!messageActions &&
          !!copyableTextFromMessage(messageActions.message)
        }
        canEdit={
          !!messageActions &&
          canShowMessageEditAction(messageActions.message, viewerUserId)
        }
        canPin={messageActionsCanPin}
        canUnpin={messageActionsCanUnpin}
        canTextSize={
          !!messageActions &&
          !membershipInactive &&
          canShowMessageTextSizeAction(messageActions.message.message_kind)
        }
        pinBusy={pinActionBusy}
        onReply={() => {
          if (!messageActions) return;
          beginReplyToMessage(messageActions.message);
          closeMessageActions();
        }}
        onEdit={() => {
          if (!messageActions) return;
          beginEditMessage(messageActions.message);
          closeMessageActions();
        }}
        onPin={() => {
          void handlePinMessage();
        }}
        onUnpin={() => {
          void handleUnpinMessage();
        }}
        onCopy={() => {
          if (!messageActions) return;
          const text = copyableTextFromMessage(messageActions.message);
          if (!text) {
            closeMessageActions();
            return;
          }
          void (async () => {
            try {
              await navigator.clipboard.writeText(text);
              void hapticImpactLight();
              toast.success("Copied", { duration: 1400 });
            } catch {
              toast.error("Could not copy");
            } finally {
              closeMessageActions();
            }
          })();
        }}
      />
    </div>
  );
}
