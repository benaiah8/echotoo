/**
 * M6.5B.4 — Bounded pin-window validation helpers (source-level; no device QA).
 */
import { describe, expect, it } from "vitest";
import type {
  ConversationMessageWindowResult,
  MessageRow,
} from "../../api/services/messaging";
import {
  groupPinWindowUserFacingError,
  isMessageWindowChronologicalAsc,
  messageWindowHasDuplicateIds,
  PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY,
  validateAvailablePinMessageWindow,
} from "./groupMessagePinWindow";

function row(
  partial: Partial<MessageRow> & Pick<MessageRow, "id" | "created_at">
): MessageRow {
  return {
    conversation_id: "c1",
    sender_user_id: "u1",
    body: "hi",
    client_message_id: `client-${partial.id}`,
    message_kind: "text",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    edited_at: null,
    reply_to_message_id: null,
    reply_snapshot: null,
    ...partial,
  };
}

function windowResult(
  overrides: Partial<ConversationMessageWindowResult> & {
    messages: MessageRow[];
  }
): ConversationMessageWindowResult {
  return {
    conversation_id: "c1",
    target_message_id: "t1",
    available: true,
    reason: null,
    has_older: false,
    has_newer: false,
    ...overrides,
  };
}

describe("M6.5B.4 pin window validation", () => {
  it("3) accepts a chrono window with the target exactly once", () => {
    const messages = [
      row({ id: "a", created_at: "2026-01-01T00:00:00.000Z" }),
      row({ id: "t1", created_at: "2026-01-01T00:00:01.000Z" }),
      row({ id: "b", created_at: "2026-01-01T00:00:02.000Z" }),
    ];
    const result = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({ messages, has_older: true, has_newer: true }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.messages.map((m) => m.id)).toEqual(["a", "t1", "b"]);
      expect(result.has_older).toBe(true);
      expect(result.has_newer).toBe(true);
    }
  });

  it("4) rejects conversation mismatch", () => {
    const result = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({
        conversation_id: "other",
        messages: [row({ id: "t1", created_at: "2026-01-01T00:00:00.000Z" })],
      }),
    });
    expect(result).toEqual({
      ok: false,
      code: "conversation_mismatch",
      reason: null,
    });
  });

  it("5) rejects missing or duplicate target", () => {
    const missing = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({
        messages: [row({ id: "x", created_at: "2026-01-01T00:00:00.000Z" })],
      }),
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe("target_missing");

    const dup = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({
        messages: [
          row({ id: "t1", created_at: "2026-01-01T00:00:00.000Z" }),
          row({ id: "t1", created_at: "2026-01-01T00:00:01.000Z" }),
        ],
      }),
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(["target_duplicate", "duplicate_ids"]).toContain(dup.code);
    }
  });

  it("6) rejects non-chronological order", () => {
    expect(
      isMessageWindowChronologicalAsc([
        row({ id: "b", created_at: "2026-01-01T00:00:02.000Z" }),
        row({ id: "a", created_at: "2026-01-01T00:00:01.000Z" }),
      ])
    ).toBe(false);
    const result = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({
        messages: [
          row({ id: "t1", created_at: "2026-01-01T00:00:02.000Z" }),
          row({ id: "a", created_at: "2026-01-01T00:00:01.000Z" }),
        ],
      }),
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe("order");
  });

  it("7) preserves Reply/Edit/image expiry fields on accepted rows", () => {
    const messages = [
      row({
        id: "t1",
        created_at: "2026-01-01T00:00:00.000Z",
        edited_at: "2026-01-01T00:05:00.000Z",
        reply_to_message_id: "parent",
        reply_snapshot: {
          v: 1,
          message_id: "parent",
          sender_user_id: "u2",
          message_kind: "text",
          body_excerpt: "hi",
        },
        image_expires_at: null,
        image_expired_at: null,
      }),
    ];
    const result = validateAvailablePinMessageWindow({
      requestedConversationId: "c1",
      requestedMessageId: "t1",
      result: windowResult({ messages }),
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.messages[0]?.edited_at).toBe("2026-01-01T00:05:00.000Z");
      expect(result.messages[0]?.reply_to_message_id).toBe("parent");
      expect(result.messages[0]?.reply_snapshot?.body_excerpt).toBe("hi");
    }
  });

  it("8) detects duplicate ids", () => {
    expect(
      messageWindowHasDuplicateIds([
        { id: "a" },
        { id: "b" },
        { id: "a" },
      ])
    ).toBe(true);
  });

  it("15) unavailable reasons map to concise copy", () => {
    expect(groupPinWindowUserFacingError(null, "pin_unavailable")).toBe(
      "Pinned message is no longer available."
    );
    expect(groupPinWindowUserFacingError(null, "not_visible")).toBe(
      "Message isn't visible in your history."
    );
    expect(
      groupPinWindowUserFacingError({ message: "Not a member of this conversation" })
    ).toBe("You're no longer in this group.");
  });

  it("exposes back-to-latest copy", () => {
    expect(PIN_MESSAGE_WINDOW_BACK_TO_LATEST_COPY).toBe("Back to latest");
  });
});
