import React from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { type NotificationWithActor } from "../../types/notification";
import { markNotificationAsRead } from "../../api/services/notifications";
import { formatDistanceToNow } from "date-fns";
import Avatar from "../ui/Avatar";
import { Paths, profileByUsername } from "../../router/Paths";
import InviteNotificationItem from "./InviteNotificationItem";
import FollowRequestNotificationItem from "./FollowRequestNotificationItem";
import {
  postTypeCreatedPhrase,
  postTypeNotificationPhrase,
} from "../../lib/postTypeLabels";
import {
  notificationNavigateState,
  resolveCommentNotificationPostPath,
} from "../../lib/notifications/commentNotificationRoute";

interface Props {
  notification: NotificationWithActor;
  onMarkAsRead: (id: string) => void;
  compact?: boolean;
  /** Denser, calmer row for activity stream (not invite cards) */
  activityCalm?: boolean;
  showGoToPostButton?: boolean;
  // [OPTIMIZATION: Phase 1 - Batch] Pre-loaded follow status for follow request notifications
  batchedFollowStatus?: "none" | "pending" | "following" | "friends";
  /** Brief highlight from push deep-link (invite rows). */
  highlighted?: boolean;
}

const getNotificationText = (notification: NotificationWithActor): string => {
  const actorName =
    notification.actor?.display_name ||
    notification.actor?.username ||
    "Someone";

  switch (notification.type) {
    case "like":
      return `${actorName} liked your post`;
    case "follow":
      return `${actorName} started following you`;
    case "comment":
      const commentPreview = notification.additional_data?.comment_text || "";
      return commentPreview
        ? `${actorName} commented: "${commentPreview}"`
        : `${actorName} commented on your post`;
    case "invite":
      return `${actorName} invited you to an event`;
    case "saved":
      return `${actorName} saved your post`;
    case "rsvp":
      // Check if this is an invite acceptance
      const inviteStatus = notification.additional_data?.status;
      const postCaption =
        notification.additional_data?.post_caption || "an event";
      const postType = notification.additional_data?.post_type || "hangout";

      if (inviteStatus === "accepted") {
        return `${actorName} accepted your invite to ${postTypeNotificationPhrase(postType)}`;
      } else if (inviteStatus === "declined") {
        return `${actorName} declined your invite to ${postTypeNotificationPhrase(postType)}`;
      }
      // Fallback to generic RSVP text
      return `${actorName} RSVP'd to your event`;
    case "post":
      return `${actorName} ${postTypeCreatedPhrase(notification.entity_type)}`;
    default:
      return "New notification";
  }
};

const getNotificationLink = (notification: NotificationWithActor): string => {
  if (notification.type === "follow") {
    // Link to the follower's profile
    return notification.actor?.username
      ? profileByUsername(notification.actor.username)
      : "#";
  }

  // For invites, link to the post/page
  if (notification.type === "invite") {
    if (notification.additional_data?.post_id) {
      return `${Paths.experience}/${notification.additional_data.post_id}`;
    }
    return notification.entity_id
      ? `${Paths.experience}/${notification.entity_id}`
      : "#";
  }

  // For likes, comments, saved, RSVP - link to the post
  if (notification.additional_data?.post_id) {
    if (notification.type === "comment") {
      return resolveCommentNotificationPostPath(
        notification.additional_data.post_id,
        notification.additional_data.post_type
      );
    }
    return `${Paths.experience}/${notification.additional_data.post_id}`;
  }

  // Fallback to the entity ID if available
  if (
    notification.entity_type === "post" ||
    notification.entity_type === "experience" ||
    notification.entity_type === "hangout"
  ) {
    return `${Paths.experience}/${notification.entity_id}`;
  }

  return "#";
};

export default function NotificationItem({
  notification,
  onMarkAsRead,
  compact = false,
  activityCalm = false,
  showGoToPostButton = true,
  batchedFollowStatus,
  highlighted = false,
}: Props) {
  const location = useLocation();
  const navigate = useNavigate();

  // Use specialized component for invite notifications
  if (notification.type === "invite") {
    return (
      <InviteNotificationItem
        notification={notification}
        onMarkAsRead={onMarkAsRead}
        compact={compact}
        showGoToPostButton={showGoToPostButton}
        highlighted={highlighted}
      />
    );
  }

  // Use specialized component for follow request notifications
  // Check if this is a follow request (has follow_request_status in additional_data)
  if (
    notification.type === "follow" &&
    notification.additional_data?.follow_request_status
  ) {
    return (
      <FollowRequestNotificationItem
        notification={notification}
        onMarkAsRead={onMarkAsRead}
        compact={compact}
        activityCalm={activityCalm}
        initialFollowStatus={batchedFollowStatus}
      />
    );
  }

  const handleClick = async () => {
    if (!notification.is_read) {
      try {
        await markNotificationAsRead(notification.id);
        onMarkAsRead(notification.id);
      } catch (error) {
        console.error("Failed to mark notification as read:", error);
      }
    }
  };

  const linkTo = getNotificationLink(notification);
  const linkState = notificationNavigateState(notification.type, location);
  const notificationText = getNotificationText(notification);
  const timeAgo = formatDistanceToNow(new Date(notification.created_at), {
    addSuffix: true,
  });

  const getBorderColor = () => {
    switch (notification.type) {
      case "like":
        return "border-l-red-500";
      case "follow":
        return "border-l-green-500";
      case "comment":
        return "border-l-yellow-500";
      case "invite":
        return "border-l-blue-500";
      case "saved":
        return "border-l-pink-500";
      case "rsvp":
        return "border-l-purple-500";
      default:
        return "border-l-blue-500";
    }
  };

  const getButtonColor = () => {
    switch (notification.type) {
      case "like":
        return "bg-red-500 hover:bg-red-600";
      case "follow":
        return "bg-green-500 hover:bg-green-600";
      case "comment":
        return "bg-yellow-500 hover:bg-yellow-600";
      case "invite":
        return "bg-blue-500 hover:bg-blue-600";
      case "saved":
        return "bg-pink-500 hover:bg-pink-600";
      case "rsvp":
        return "bg-purple-500 hover:bg-purple-600";
      default:
        return "bg-blue-500 hover:bg-blue-600";
    }
  };

  const getSubtleButtonColor = () => {
    switch (notification.type) {
      case "like":
        return "text-red-500 bg-red-500/10 border-red-500/20 hover:bg-red-500/20";
      case "follow":
        return "text-green-500 bg-green-500/10 border-green-500/20 hover:bg-green-500/20";
      case "comment":
        return "text-yellow-500 bg-yellow-500/10 border-yellow-500/20 hover:bg-yellow-500/20";
      case "invite":
        return "text-blue-500 bg-blue-500/10 border-blue-500/20 hover:bg-blue-500/20";
      case "saved":
        return "text-pink-500 bg-pink-500/10 border-pink-500/20 hover:bg-pink-500/20";
      case "rsvp":
        return "text-purple-500 bg-purple-500/10 border-purple-500/20 hover:bg-purple-500/20";
      default:
        return "text-blue-500 bg-blue-500/10 border-blue-500/20 hover:bg-blue-500/20";
    }
  };

  if (activityCalm) {
    return (
      <Link
        to={linkTo}
        state={linkState}
        onClick={handleClick}
        className="flex w-full items-start gap-2.5 py-2.5 pl-0.5 pr-0 transition-colors text-left bg-transparent hover:bg-[color-mix(in_oklab,var(--text)_4%,transparent)]"
      >
        <Avatar
          variant="default"
          url={notification.actor?.avatar_url || undefined}
          echoPreset={notification.actor?.echo_preset}
          name={
            notification.actor?.display_name ||
            notification.actor?.username ||
            undefined
          }
          size={28}
          onClick={() => {}}
        />
        <div className="flex-1 min-w-0 flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p
              className={`text-[13px] leading-snug ${
                notification.is_read
                  ? "text-[var(--text)]/65"
                  : "text-[var(--text)]/90"
              }`}
            >
              {notificationText}
            </p>
            <div className="text-[11px] text-[var(--text)]/45 mt-0.5">
              {timeAgo}
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {!notification.is_read && (
              <div className="h-1.5 w-1.5 rounded-full bg-sky-500/80" />
            )}
            {showGoToPostButton && (
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleClick();
                  navigate(linkTo, {
                    state: linkState,
                  });
                }}
                className="px-2 py-0.5 text-[11px] rounded-full border border-[var(--border)]/70 text-[var(--text)]/80 hover:bg-[var(--text)]/5"
              >
                {notification.type === "follow" ? "Profile" : "Open"}
              </button>
            )}
          </div>
        </div>
      </Link>
    );
  }

  if (compact) {
    return (
      <div
        className={`p-2 border-b border-[var(--border)] last:border-b-0 border-l-3 ${getBorderColor()}`}
      >
        <div className="flex items-center gap-2">
          <Avatar
            variant="default"
            url={notification.actor?.avatar_url || undefined}
            echoPreset={notification.actor?.echo_preset}
            name={
              notification.actor?.display_name ||
              notification.actor?.username ||
              undefined
            }
            size={24}
          />
          <div className="flex-1 min-w-0">
            <p
              className={`text-xs ${
                notification.is_read
                  ? "text-[var(--text)]/70"
                  : "text-[var(--text)]"
              }`}
            >
              {notificationText}
            </p>
            <div className="text-xs text-[var(--text)]/50 mt-0.5">
              {timeAgo}
            </div>
          </div>
          {showGoToPostButton && (
            <Link
              to={linkTo}
              state={linkState}
              onClick={handleClick}
              className={`px-2 py-1 text-xs rounded-full transition-colors border ${getSubtleButtonColor()}`}
            >
              {notification.type === "follow" ? "Go to profile" : "Go to post"}
            </Link>
          )}
        </div>
      </div>
    );
  }

  return (
    <Link
      to={linkTo}
      state={linkState}
      onClick={handleClick}
      className={`w-full rounded-lg p-2 gap-2 flex transition-colors bg-[var(--surface-2)] hover:bg-[var(--surface-2)]/80 border-l-2 ${getBorderColor()}`}
    >
      <div className="flex-shrink-0">
        <Avatar
          variant="default"
          url={notification.actor?.avatar_url || undefined}
          echoPreset={notification.actor?.echo_preset}
          name={
            notification.actor?.display_name ||
            notification.actor?.username ||
            undefined
          }
          size={32}
          onClick={() => {}}
        />
      </div>

      <div className="flex-1 min-w-0 flex items-center justify-between">
        <div className="flex-1 min-w-0">
          <p
            className={`text-xs leading-relaxed ${
              notification.is_read
                ? "text-[var(--text)]/70"
                : "text-[var(--text)]"
            }`}
          >
            {notificationText}
          </p>
          <div className="text-xs text-[var(--text)]/50 mt-0.5">{timeAgo}</div>
        </div>

        <div className="flex items-center gap-2 ml-2">
          {!notification.is_read && (
            <div className="w-1.5 h-1.5 bg-blue-500 rounded-full flex-shrink-0" />
          )}
          {showGoToPostButton && (
            <button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                handleClick();
                navigate(linkTo, { state: linkState });
              }}
              className={`px-2 py-1 text-xs rounded-full transition-colors border ${getSubtleButtonColor()}`}
            >
              {notification.type === "follow" ? "Go to profile" : "Go to post"}
            </button>
          )}
        </div>
      </div>
    </Link>
  );
}
