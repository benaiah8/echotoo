/**
 * M6.4A / M6.5A — Client helpers for group message pinning
 * (eligibility, errors, safe previews). Authorization remains on server RPCs.
 */

import type {
  GroupMessagePinRow,
  MessageKind,
  MessageRow,
  PinGroupMessageResult,
} from "../../api/services/messaging";

/** Same kinds as reply actions — match_context is never pinnable. */
export function messageSupportsPinActions(kind: MessageKind): boolean {
  return kind === "text" || kind === "image" || kind === "shared_post";
}

const PIN_PREVIEW_EXCERPT_MAX = 140;

/** Safe display line from list_group_message_pins preview fields. */
export function pinPreviewPrimaryLine(
  pin: Pick<GroupMessagePinRow, "preview_text" | "preview_label" | "message_kind">
): string {
  const text = (pin.preview_text ?? "").trim();
  if (text) {
    return text.length <= PIN_PREVIEW_EXCERPT_MAX
      ? text
      : text.slice(0, PIN_PREVIEW_EXCERPT_MAX);
  }
  const label = (pin.preview_label ?? "").trim();
  if (label) return label;
  if (pin.message_kind === "image") return "Photo";
  if (pin.message_kind === "shared_post") return "Shared post";
  return "Message";
}

export function pinPreviewFieldsFromMessage(
  message: Pick<MessageRow, "message_kind" | "body" | "image_expired_at" | "image_expires_at">
): { preview_text: string | null; preview_label: string | null } {
  const kind = message.message_kind;
  if (kind === "text") {
    const t = (message.body ?? "").trim();
    if (!t) return { preview_text: null, preview_label: null };
    return {
      preview_text:
        t.length <= PIN_PREVIEW_EXCERPT_MAX
          ? t
          : t.slice(0, PIN_PREVIEW_EXCERPT_MAX),
      preview_label: null,
    };
  }
  if (kind === "shared_post") {
    const t = (message.body ?? "").trim();
    return {
      preview_text: t
        ? t.length <= PIN_PREVIEW_EXCERPT_MAX
          ? t
          : t.slice(0, PIN_PREVIEW_EXCERPT_MAX)
        : null,
      preview_label: "Shared post",
    };
  }
  if (kind === "image") {
    const expired =
      (typeof message.image_expired_at === "string" &&
        message.image_expired_at.trim().length > 0) ||
      (typeof message.image_expires_at === "string" &&
        Number.isFinite(Date.parse(message.image_expires_at)) &&
        Date.parse(message.image_expires_at) <= Date.now());
    return {
      preview_text: null,
      preview_label: expired ? "Photo expired" : "Photo",
    };
  }
  return { preview_text: null, preview_label: null };
}

/** Optimistic header row after successful pin (no extra list RPC). */
export function buildOptimisticGroupPinRow(
  message: MessageRow,
  pin: PinGroupMessageResult
): GroupMessagePinRow | null {
  if (!messageSupportsPinActions(message.message_kind)) return null;
  const previews = pinPreviewFieldsFromMessage(message);
  return {
    conversation_id: pin.conversation_id,
    message_id: pin.message_id,
    pinned_by: pin.pinned_by,
    pinned_at: pin.pinned_at,
    sender_user_id: message.sender_user_id,
    created_at: message.created_at,
    edited_at: message.edited_at ?? null,
    message_kind: message.message_kind,
    reply_to_message_id: message.reply_to_message_id ?? null,
    preview_text: previews.preview_text,
    preview_label: previews.preview_label,
  };
}

/** Newest-pinned first; hard-cap 5. */
export function mergePinnedMessageRows(
  prev: GroupMessagePinRow[],
  next: GroupMessagePinRow
): GroupMessagePinRow[] {
  const without = prev.filter((p) => p.message_id !== next.message_id);
  return [next, ...without].slice(0, 5);
}

export function removePinnedMessageRow(
  prev: GroupMessagePinRow[],
  messageId: string
): GroupMessagePinRow[] {
  return prev.filter((p) => p.message_id !== messageId);
}

/** M6.5B.2 — Unloaded pin tap copy (no older pagination / no backend window yet). */
export const PIN_MESSAGE_NOT_LOADED_COPY =
  "Original message isn't loaded yet.";

export function isPinnedMessageLoaded(
  messages: readonly Pick<MessageRow, "id">[],
  messageId: string | null | undefined
): boolean {
  const id = (messageId ?? "").trim();
  if (!id) return false;
  return messages.some((m) => m.id === id);
}

export function canShowMessagePinAction(input: {
  isGroup: boolean;
  isGroupAdmin: boolean;
  membershipInactive: boolean;
  message: Pick<MessageRow, "message_kind">;
}): boolean {
  if (!input.isGroup) return false;
  if (input.membershipInactive) return false;
  if (!input.isGroupAdmin) return false;
  return messageSupportsPinActions(input.message.message_kind);
}

function rpcLikeMessage(error: unknown): string {
  if (!error) return "";
  if (typeof (error as { message?: unknown })?.message === "string") {
    return (error as { message: string }).message;
  }
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === "string") return error;
  return "";
}

/** Concise user-facing copy for pin/unpin RPC failures. */
export function groupPinUserFacingError(error: unknown): string {
  const raw = rpcLikeMessage(error);
  const lower = raw.toLowerCase();
  if (raw.includes("PIN_LIMIT_REACHED") || lower.includes("pin_limit")) {
    return "You can pin up to 5 messages.";
  }
  if (lower.includes("admin access required")) {
    return "Only group admins can pin messages.";
  }
  if (lower.includes("group has been deleted")) {
    return "This group has been deleted.";
  }
  if (lower.includes("pins are only supported")) {
    return "Pins are only available in groups.";
  }
  if (lower.includes("message not found")) {
    return "Message not found.";
  }
  if (lower.includes("not a member")) {
    return "You're no longer in this group.";
  }
  if (lower.includes("not authenticated")) {
    return "Not authenticated.";
  }
  if (lower.includes("this message cannot be pinned")) {
    return "This message can't be pinned.";
  }
  return "Couldn't update pin.";
}
