/**
 * M6.5B.4 — Pure helpers for pinned-message bounded window navigation.
 * Backend RPC remains authority; client validates shape before rendering.
 */

import type {
  ConversationMessageWindowResult,
  MessageRow,
} from "../../api/services/messaging";

export const PIN_MESSAGE_WINDOW_JUMP_LOADING_COPY = "Finding message…";

export const PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY = "Back to latest";

export type PinWindowValidationOk = {
  ok: true;
  messages: MessageRow[];
  has_older: boolean;
  has_newer: boolean;
};

export type PinWindowValidationErr = {
  ok: false;
  code:
    | "shape"
    | "conversation_mismatch"
    | "target_mismatch"
    | "unavailable"
    | "target_missing"
    | "target_duplicate"
    | "duplicate_ids"
    | "order";
  reason: string | null;
};

export type PinWindowValidationResult =
  | PinWindowValidationOk
  | PinWindowValidationErr;

/** Strict chronological ASC on (created_at, id). */
export function isMessageWindowChronologicalAsc(
  messages: readonly Pick<MessageRow, "id" | "created_at">[]
): boolean {
  for (let i = 1; i < messages.length; i++) {
    const prev = messages[i - 1]!;
    const cur = messages[i]!;
    const pt = Date.parse(prev.created_at);
    const ct = Date.parse(cur.created_at);
    if (!Number.isFinite(pt) || !Number.isFinite(ct)) return false;
    if (pt < ct) continue;
    if (pt > ct) return false;
    if (prev.id < cur.id) continue;
    return false;
  }
  return true;
}

export function messageWindowHasDuplicateIds(
  messages: readonly Pick<MessageRow, "id">[]
): boolean {
  const seen = new Set<string>();
  for (const m of messages) {
    if (seen.has(m.id)) return true;
    seen.add(m.id);
  }
  return false;
}

/**
 * Validate an available window before replacing the timeline.
 * Rejects mismatches, missing/dupe target, dupe ids, and non-chrono order.
 */
export function validateAvailablePinMessageWindow(input: {
  requestedConversationId: string;
  requestedMessageId: string;
  result: ConversationMessageWindowResult;
}): PinWindowValidationResult {
  const cid = (input.requestedConversationId ?? "").trim();
  const mid = (input.requestedMessageId ?? "").trim();
  const r = input.result;

  if (!cid || !mid) {
    return { ok: false, code: "shape", reason: null };
  }
  if (r.conversation_id !== cid) {
    return { ok: false, code: "conversation_mismatch", reason: r.reason };
  }
  if (r.target_message_id !== mid) {
    return { ok: false, code: "target_mismatch", reason: r.reason };
  }
  if (!r.available) {
    return { ok: false, code: "unavailable", reason: r.reason };
  }
  if (!Array.isArray(r.messages)) {
    return { ok: false, code: "shape", reason: r.reason };
  }
  if (messageWindowHasDuplicateIds(r.messages)) {
    return { ok: false, code: "duplicate_ids", reason: r.reason };
  }
  const targetHits = r.messages.filter((m) => m.id === mid);
  if (targetHits.length === 0) {
    return { ok: false, code: "target_missing", reason: r.reason };
  }
  if (targetHits.length > 1) {
    return { ok: false, code: "target_duplicate", reason: r.reason };
  }
  if (!isMessageWindowChronologicalAsc(r.messages)) {
    return { ok: false, code: "order", reason: r.reason };
  }
  return {
    ok: true,
    messages: r.messages,
    has_older: r.has_older === true,
    has_newer: r.has_newer === true,
  };
}

/** Concise copy for unavailable / rejected window lookups. */
export function groupPinWindowUserFacingError(
  error: unknown,
  reason?: string | null
): string {
  const reasonKey = (reason ?? "").trim().toLowerCase();
  if (reasonKey === "pin_unavailable") {
    return "Pinned message is no longer available.";
  }
  if (reasonKey === "not_visible") {
    return "Message isn't visible in your history.";
  }
  if (reasonKey === "message_unavailable") {
    return "Message isn't available.";
  }

  let raw = "";
  if (error && typeof (error as { message?: unknown }).message === "string") {
    raw = (error as { message: string }).message;
  } else if (error instanceof Error && error.message) {
    raw = error.message;
  } else if (typeof error === "string") {
    raw = error;
  }
  const lower = raw.toLowerCase();
  if (lower.includes("group has been deleted")) {
    return "This group has been deleted.";
  }
  if (lower.includes("not a member")) {
    return "You're no longer in this group.";
  }
  if (lower.includes("pins are only supported")) {
    return "Pins are only available in groups.";
  }
  if (lower.includes("not authenticated")) {
    return "Not authenticated.";
  }
  if (lower.includes("conversation not found")) {
    return "Conversation not found.";
  }
  return "Couldn't open pinned message.";
}
