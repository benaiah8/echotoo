import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { type NotificationWithActor } from "../../types/notification";
import { markNotificationAsRead } from "../../api/services/notifications";
import { getViewerId } from "../../api/services/follows";
import { formatDistanceToNow } from "date-fns";
import Avatar from "../ui/Avatar";
import { profileByUsername } from "../../router/Paths";

interface Props {
  notification: NotificationWithActor;
  onMarkAsRead: (id: string) => void;
  compact?: boolean;
  activityCalm?: boolean;
  initialFollowStatus?: "none" | "pending" | "following" | "friends";
}

function historyLabel(
  direction: "sent" | "received" | null,
  status: string,
  name: string
): string {
  if (direction === "sent") {
    if (status === "approved") return `You follow ${name}`;
    if (status === "declined") return `${name} declined your request`;
    return `You requested to follow ${name}`;
  }
  if (status === "approved") return `You approved ${name}'s request`;
  if (status === "declined") return `You declined ${name}'s request`;
  return `${name} requested to follow you`;
}

export default function FollowRequestNotificationItem({
  notification,
  onMarkAsRead,
  compact = false,
  activityCalm = false,
}: Props) {
  const effectiveCompact = compact || activityCalm;
  const followerProfileId = notification.additional_data?.follower_profile_id;
  const followingProfileId = notification.additional_data?.following_profile_id;
  const requestStatus =
    typeof notification.additional_data?.follow_request_status === "string"
      ? notification.additional_data.follow_request_status
      : "pending";
  const [direction, setDirection] = useState<"sent" | "received" | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getViewerId().then((viewerId) => {
      if (cancelled || !viewerId) return;
      if (viewerId === followerProfileId) setDirection("sent");
      else setDirection("received");
    });
    return () => {
      cancelled = true;
    };
  }, [followerProfileId, followingProfileId]);

  const actorName =
    notification.actor?.display_name ||
    notification.actor?.username ||
    "Someone";
  const linkTo = notification.actor?.username
    ? profileByUsername(notification.actor.username)
    : "#";
  const timeAgo = formatDistanceToNow(new Date(notification.created_at), {
    addSuffix: true,
  });
  const text = historyLabel(direction, requestStatus, actorName);
  const waiting = direction === "sent" && requestStatus === "pending";

  const markRead = () => {
    if (notification.is_read) return;
    void markNotificationAsRead(notification.id)
      .then(() => onMarkAsRead(notification.id))
      .catch(() => undefined);
  };

  return (
    <div
      className={`flex w-full gap-3 ${
        effectiveCompact ? "py-2" : "rounded-lg border-b-2 border-b-[var(--border)] p-3"
      }`}
    >
      <Avatar
        variant="default"
        url={notification.actor?.avatar_url || undefined}
        echoPreset={notification.actor?.echo_preset}
        name={actorName}
        size={effectiveCompact ? 32 : 48}
      />
      <div className="min-w-0 flex-1">
        <p
          className={`text-sm ${
            notification.is_read ? "text-[var(--text)]/70" : "text-[var(--text)]"
          }`}
        >
          {text}
        </p>
        <div className="mt-0.5 text-xs text-[var(--text)]/50">{timeAgo}</div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {waiting ? (
            <span className="rounded-full border border-blue-500/30 bg-blue-500/20 px-3 py-1 text-xs text-blue-500">
              Waiting
            </span>
          ) : null}
          <Link
            to={linkTo}
            onClick={markRead}
            className="rounded-full border border-blue-500/20 bg-blue-500/10 px-3 py-1 text-xs text-blue-500"
          >
            View Profile
          </Link>
        </div>
      </div>
    </div>
  );
}
