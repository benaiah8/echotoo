/**
 * M4.3 / M4.4 / M4.6A — Client edit contract helpers (DM + group).
 * Save via update_message is gated to local Vite development until a
 * deliberate production frontend activation.
 */

import type { MessageKind, MessageRow } from "../../api/services/messaging";

/**
 * Local Vite development only (`import.meta.env.DEV` + MODE `development`).
 * Production builds, Capacitor release builds, `vite preview`, and Vitest
 * (`MODE === "test"`) stay OFF.
 *
 * When false, intended edits must not call update_message and must not
 * fall through to send_message / a new row.
 */
export const MESSAGE_EDIT_ENABLED: boolean =
  import.meta.env.DEV === true && import.meta.env.MODE === "development";

export function isMessageEditEnabled(): boolean {
  return MESSAGE_EDIT_ENABLED === true;
}

export const MESSAGE_EDIT_BACKEND_UNAVAILABLE =
  "MESSAGE_EDIT_BACKEND_UNAVAILABLE";

/** Local composer edit chip (not persisted until Save succeeds). */
export type ComposerEditTarget = {
  messageId: string;
  conversationId: string;
  originalBody: string;
};

/**
 * Gate for edit pipeline: when edit Save is intended but backend/UI gate is off,
 * block — never fall through to send_message / a new row.
 */
export function assertMessageEditAllowed():
  | { ok: true }
  | { ok: false; code: typeof MESSAGE_EDIT_BACKEND_UNAVAILABLE } {
  if (!MESSAGE_EDIT_ENABLED) {
    return { ok: false, code: MESSAGE_EDIT_BACKEND_UNAVAILABLE };
  }
  return { ok: true };
}

/** Only plain text bubbles support Edit (not image / shared_post / match_context). */
export function messageSupportsEditActions(kind: MessageKind): boolean {
  return kind === "text";
}

/** Own text messages only — used for the floating action menu Edit pill. */
export function canShowMessageEditAction(
  message: Pick<MessageRow, "message_kind" | "sender_user_id">,
  viewerUserId: string | null | undefined
): boolean {
  const viewer = (viewerUserId ?? "").trim();
  if (!viewer) return false;
  if (!messageSupportsEditActions(message.message_kind)) return false;
  return message.sender_user_id === viewer;
}

export function messageShowsEditedMarker(
  message: Pick<MessageRow, "edited_at">
): boolean {
  const raw = message.edited_at;
  return typeof raw === "string" && raw.trim().length > 0;
}
