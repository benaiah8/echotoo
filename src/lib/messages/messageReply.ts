/**
 * M3.3 / M3.6G — Client reply contract helpers (DM + group).
 * Send of p_reply_to_message_id is gated to local Vite development until a
 * deliberate production frontend activation.
 */

import type { MessageKind, MessageRow } from "../../api/services/messaging";

/**
 * Local Vite development only (`import.meta.env.DEV` + MODE `development`).
 * Production builds, Capacitor release builds, `vite preview`, and Vitest
 * (`MODE === "test"`) stay OFF.
 *
 * When false, intended replies must not call send_message (3-arg or 4-arg)
 * and must not silently send as a normal message.
 */
export const MESSAGE_REPLY_SEND_ENABLED: boolean =
  import.meta.env.DEV === true && import.meta.env.MODE === "development";

export function isMessageReplySendEnabled(): boolean {
  return MESSAGE_REPLY_SEND_ENABLED === true;
}

export const MESSAGE_REPLY_BACKEND_UNAVAILABLE =
  "MESSAGE_REPLY_BACKEND_UNAVAILABLE";

export type MessageReplySnapshot = {
  v: 1;
  message_id: string;
  sender_user_id: string;
  message_kind: MessageKind;
  body_excerpt?: string | null;
  attachment_label?: string | null;
};

/** Local composer reply chip (not persisted until send succeeds). */
export type ComposerReplyTarget = {
  messageId: string;
  conversationId: string;
  senderUserId: string;
  /** Resolved from member/profile data at begin-reply; never invented from raw ids. */
  senderLabel: string;
  messageKind: MessageKind;
  bodyExcerpt: string | null;
  attachmentLabel: string | null;
};

const EXCERPT_MAX = 140;

export function attachmentLabelForMessageKind(
  kind: MessageKind
): string | null {
  if (kind === "image") return "Photo";
  if (kind === "shared_post") return "Shared post";
  if (kind === "match_context") return "Match";
  return null;
}

export function excerptForReplyPreview(m: MessageRow): string | null {
  if (m.message_kind === "text") {
    const t = (m.body ?? "").trim();
    if (!t) return null;
    return t.length <= EXCERPT_MAX ? t : t.slice(0, EXCERPT_MAX);
  }
  if (m.message_kind === "match_context") {
    const t = (m.body ?? "").trim();
    if (!t) return null;
    return t.length <= EXCERPT_MAX ? t : t.slice(0, EXCERPT_MAX);
  }
  if (m.message_kind === "shared_post") {
    const note = (m.body ?? "").trim();
    if (!note) return null;
    return note.length <= EXCERPT_MAX ? note : note.slice(0, EXCERPT_MAX);
  }
  return null;
}

export function replyPreviewSecondaryLine(target: {
  bodyExcerpt: string | null;
  attachmentLabel: string | null;
  messageKind: MessageKind;
}): string {
  const excerpt = (target.bodyExcerpt ?? "").trim();
  if (excerpt) return excerpt;
  const label =
    (target.attachmentLabel ?? "").trim() ||
    attachmentLabelForMessageKind(target.messageKind);
  if (label) return label;
  return "Message";
}

export function buildComposerReplyTarget(
  message: MessageRow,
  senderLabel: string
): ComposerReplyTarget {
  const label = senderLabel.trim() || "Member";
  return {
    messageId: message.id,
    conversationId: message.conversation_id,
    senderUserId: message.sender_user_id,
    senderLabel: label,
    messageKind: message.message_kind,
    bodyExcerpt: excerptForReplyPreview(message),
    attachmentLabel: attachmentLabelForMessageKind(message.message_kind),
  };
}

export function parseMessageReplySnapshot(
  raw: unknown
): MessageReplySnapshot | null {
  if (raw == null) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const v = o.v;
  if (v !== 1 && v !== "1") return null;
  const message_id =
    typeof o.message_id === "string" ? o.message_id.trim() : "";
  const sender_user_id =
    typeof o.sender_user_id === "string" ? o.sender_user_id.trim() : "";
  const kindRaw =
    typeof o.message_kind === "string" ? o.message_kind.trim() : "";
  const message_kind =
    kindRaw === "text" ||
    kindRaw === "shared_post" ||
    kindRaw === "match_context" ||
    kindRaw === "image"
      ? kindRaw
      : null;
  if (!message_id || !sender_user_id || !message_kind) return null;

  const body_excerpt =
    typeof o.body_excerpt === "string"
      ? o.body_excerpt
      : o.body_excerpt == null
        ? null
        : null;
  const attachment_label =
    typeof o.attachment_label === "string"
      ? o.attachment_label
      : o.attachment_label == null
        ? null
        : null;

  return {
    v: 1,
    message_id,
    sender_user_id,
    message_kind,
    body_excerpt,
    attachment_label,
  };
}

export function parseReplyFields(raw: Record<string, unknown>): {
  reply_to_message_id: string | null;
  reply_snapshot: MessageReplySnapshot | null;
} {
  const idRaw = raw.reply_to_message_id;
  const reply_to_message_id =
    typeof idRaw === "string" && idRaw.trim() ? idRaw.trim() : null;
  const reply_snapshot = parseMessageReplySnapshot(raw.reply_snapshot);
  return { reply_to_message_id, reply_snapshot };
}

/**
 * Gate for send pipeline: when a reply is intended but backend is off,
 * block — never fall through to a normal send.
 */
export function assertReplySendAllowed(
  replyToMessageId: string | null | undefined
): { ok: true } | { ok: false; code: typeof MESSAGE_REPLY_BACKEND_UNAVAILABLE } {
  const id = (replyToMessageId ?? "").trim();
  if (!id) return { ok: true };
  if (!MESSAGE_REPLY_SEND_ENABLED) {
    return { ok: false, code: MESSAGE_REPLY_BACKEND_UNAVAILABLE };
  }
  return { ok: true };
}

/** Reply / Copy actions — not match_context system cards. */
export function messageSupportsReplyActions(kind: MessageKind): boolean {
  return kind === "text" || kind === "image" || kind === "shared_post";
}

/** Plain text suitable for clipboard; null when Copy should be hidden. */
export function copyableTextFromMessage(m: MessageRow): string | null {
  if (m.message_kind === "text") {
    const t = (m.body ?? "").trim();
    return t.length > 0 ? t : null;
  }
  if (m.message_kind === "shared_post") {
    const t = (m.body ?? "").trim();
    return t.length > 0 ? t : null;
  }
  return null;
}

export function replyQuoteSecondaryFromSnapshot(
  snap: MessageReplySnapshot
): string {
  return replyPreviewSecondaryLine({
    bodyExcerpt: snap.body_excerpt ?? null,
    attachmentLabel: snap.attachment_label ?? null,
    messageKind: snap.message_kind,
  });
}

/**
 * Parent deleted (FK SET NULL) or never loaded — still show snapshot when present.
 * No network fetch; caller decides scroll vs unavailable.
 */
export function findLoadedReplyParent(
  messages: readonly MessageRow[],
  replyToMessageId: string | null | undefined
): MessageRow | null {
  const id = (replyToMessageId ?? "").trim();
  if (!id) return null;
  return messages.find((m) => m.id === id) ?? null;
}

export function messageHasReplyQuote(m: MessageRow): boolean {
  return !!m.reply_snapshot || !!(m.reply_to_message_id ?? "").trim();
}
