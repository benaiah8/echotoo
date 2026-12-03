import { DM_IMAGE_DOWNLOAD_TTL_SEC, DM_IMAGE_MAX_BYTES } from "../../../supabase/functions/_shared/dmImage/policy";
import type { MessageRow } from "../../api/services/messaging";

export { DM_IMAGE_MAX_BYTES };

const GIF_EXTENSIONS = new Set([".gif"]);
const BLOCKED_EXTENSIONS = new Set([
  ".gif",
  ".pdf",
  ".mp4",
  ".mov",
  ".webm",
  ".mkv",
  ".avi",
]);

function extensionOf(name: string): string {
  const index = name.lastIndexOf(".");
  if (index < 0) return "";
  return name.slice(index).toLowerCase();
}

/** Reject GIFs, video, and documents before compression. */
export function dmImageAttachmentRejection(file: {
  name?: string;
  type?: string;
}): string | null {
  const type = (file.type ?? "").split(";")[0]?.trim().toLowerCase() ?? "";
  const ext = extensionOf(file.name ?? "");
  if (type === "image/gif" || GIF_EXTENSIONS.has(ext)) {
    return "GIFs aren't supported. Choose a still photo.";
  }
  if (type.startsWith("video/") || BLOCKED_EXTENSIONS.has(ext)) {
    return "Only a still photo can be sent.";
  }
  if (type && !type.startsWith("image/")) {
    return "Only a still photo can be sent.";
  }
  return null;
}

export function dmImageByteLengthAllowed(byteLength: number): boolean {
  return (
    Number.isInteger(byteLength) &&
    byteLength > 0 &&
    byteLength <= DM_IMAGE_MAX_BYTES
  );
}

export function isDmImageExpired(
  message: Pick<MessageRow, "message_kind" | "image_expires_at" | "image_expired_at">,
  nowMs: number
): boolean {
  if (message.message_kind !== "image") return false;
  if (message.image_expired_at) return true;
  const expiresAt = message.image_expires_at
    ? Date.parse(message.image_expires_at)
    : NaN;
  return Number.isFinite(expiresAt) && expiresAt <= nowMs;
}

/** Refresh shortly before the 120-second signed URL expires. */
export function signedUrlRefreshAt(
  nowMs: number,
  ttlSec: number = DM_IMAGE_DOWNLOAD_TTL_SEC
): number {
  const ttlMs = Math.max(1, ttlSec) * 1000;
  const leadMs = Math.min(25_000, Math.floor(ttlMs / 4));
  return nowMs + Math.max(15_000, ttlMs - leadMs);
}

export function signedUrlNeedsRefresh(refreshAfterMs: number, nowMs: number): boolean {
  return nowMs >= refreshAfterMs;
}

export function uploadFailureAllowsCommit(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes("already exists") ||
    lower.includes("duplicate") ||
    lower.includes("the resource already exists")
  );
}

export function dmImageSendErrorMessage(code: string): string {
  if (code.includes("DM_STRANGER_LIMIT_REACHED")) {
    return "You can't send another message until they reply.";
  }
  if (
    code.includes("Cannot message this user") ||
    code.includes("DM_DIRECT_ACCESS_DENIED")
  ) {
    return "You can't message this person.";
  }
  if (code.includes("DM_IMAGE_RESERVATION_EXPIRED")) {
    return "That photo took too long to send. Please choose it again.";
  }
  if (code.includes("DM_IMAGE_UNSUPPORTED_FORMAT")) {
    return "This photo format isn't supported. Use a JPEG or WebP photo.";
  }
  if (code.includes("DM_IMAGE_OBJECT_NOT_READY")) {
    return "The photo didn't finish uploading. Please try again.";
  }
  if (code.includes("DM_IMAGE_RESERVATION_LIMIT")) {
    return "Please wait for the current photo to finish, then try again.";
  }
  // M5.4A: group auth failures from reserve/commit (Edge may still map
  // "Group has been deleted" to HTTP 500; body error string is used when present).
  if (code.includes("Group has been deleted")) {
    return "This group has been deleted.";
  }
  if (code.includes("Not a member") || code.includes("Not a participant")) {
    return "You're no longer in this conversation.";
  }
  if (code.includes("Unauthorized") || code.includes("Not authenticated")) {
    return "Please sign in again.";
  }
  return "Could not send photo.";
}

export function pendingPhotoResolved(
  messages: Array<Pick<MessageRow, "client_message_id">>,
  clientMessageId: string
): boolean {
  const id = clientMessageId.trim();
  if (!id) return false;
  return messages.some((message) => message.client_message_id === id);
}

export type DmComposeSendPlan =
  | { mode: "none"; reason: string | null }
  | { mode: "text_only"; reason: string | null }
  | { mode: "photo_only"; reason: string | null }
  | { mode: "both"; reason: string | null };

/**
 * Decide independent photo/text sends under the request-mode remaining-slot cap.
 * Full/unlocked conversations may send both. One remaining slot prefers text.
 */
export function planIndependentDmComposeSend(input: {
  hasText: boolean;
  hasPhoto: boolean;
  isGroup: boolean;
  unlocked: boolean;
  canSend: boolean;
  messagesRemaining: number | null;
  qualifyingSentCount: number;
}): DmComposeSendPlan {
  const hasText = input.hasText;
  const hasPhoto = input.hasPhoto;
  if (!hasText && !hasPhoto) {
    return { mode: "none", reason: null };
  }

  if (input.isGroup || input.unlocked) {
    if (hasText && hasPhoto) return { mode: "both", reason: null };
    if (hasPhoto) return { mode: "photo_only", reason: null };
    return { mode: "text_only", reason: null };
  }

  if (!input.canSend) {
    return {
      mode: "none",
      reason: "You can't send another message until they reply.",
    };
  }

  const remaining =
    typeof input.messagesRemaining === "number" &&
    Number.isFinite(input.messagesRemaining)
      ? Math.max(0, Math.floor(input.messagesRemaining))
      : Math.max(0, 2 - Math.max(0, Math.floor(input.qualifyingSentCount)));

  if (remaining <= 0) {
    return {
      mode: "none",
      reason: "You can't send another message until they reply.",
    };
  }

  if (remaining === 1) {
    if (hasText && hasPhoto) {
      return {
        mode: "text_only",
        reason:
          "Only one message left until they reply. Your photo was kept unsent.",
      };
    }
    if (hasText) return { mode: "text_only", reason: null };
    return { mode: "photo_only", reason: null };
  }

  if (hasText && hasPhoto) return { mode: "both", reason: null };
  if (hasPhoto) return { mode: "photo_only", reason: null };
  return { mode: "text_only", reason: null };
}
