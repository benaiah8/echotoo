/**
 * M3.4 — action eligibility, quote helpers, parent lookup (no network).
 */
import { describe, expect, it } from "vitest";
import type { MessageRow } from "../../api/services/messaging";
import {
  MESSAGE_REPLY_SEND_ENABLED,
  copyableTextFromMessage,
  findLoadedReplyParent,
  messageHasReplyQuote,
  messageSupportsReplyActions,
  replyQuoteSecondaryFromSnapshot,
} from "./messageReply";

function msg(
  partial: Partial<MessageRow> &
    Pick<MessageRow, "id" | "message_kind" | "body">
): MessageRow {
  return {
    conversation_id: "c1",
    sender_user_id: "u1",
    client_message_id: "cm",
    created_at: "2026-01-01T00:00:00.000Z",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    ...partial,
  };
}

describe("M3.4 message action eligibility", () => {
  it("allows Reply on text, image, shared_post — not match_context", () => {
    expect(messageSupportsReplyActions("text")).toBe(true);
    expect(messageSupportsReplyActions("image")).toBe(true);
    expect(messageSupportsReplyActions("shared_post")).toBe(true);
    expect(messageSupportsReplyActions("match_context")).toBe(false);
  });

  it("copies text / shared note only", () => {
    expect(
      copyableTextFromMessage(msg({ id: "1", message_kind: "text", body: "Hi" }))
    ).toBe("Hi");
    expect(
      copyableTextFromMessage(
        msg({ id: "2", message_kind: "image", body: "" })
      )
    ).toBeNull();
    expect(
      copyableTextFromMessage(
        msg({
          id: "3",
          message_kind: "shared_post",
          body: "Note",
          reference_type: "post",
          reference_id: "p",
          reference_snapshot: { v: 1, post_type: "hangout" },
        })
      )
    ).toBe("Note");
  });
});

describe("M3.4 quote / parent lookup", () => {
  it("renders snapshot labels without fetching parents", () => {
    expect(
      replyQuoteSecondaryFromSnapshot({
        v: 1,
        message_id: "p",
        sender_user_id: "u",
        message_kind: "image",
        attachment_label: "Photo",
      })
    ).toBe("Photo");
    expect(
      replyQuoteSecondaryFromSnapshot({
        v: 1,
        message_id: "p",
        sender_user_id: "u",
        message_kind: "shared_post",
        attachment_label: "Shared post",
      })
    ).toBe("Shared post");
    expect(
      replyQuoteSecondaryFromSnapshot({
        v: 1,
        message_id: "p",
        sender_user_id: "u",
        message_kind: "text",
        body_excerpt: "ሰላም",
      })
    ).toBe("ሰላም");
  });

  it("finds loaded parents only from the in-memory page", () => {
    const parent = msg({ id: "parent", message_kind: "text", body: "A" });
    const child = msg({
      id: "child",
      message_kind: "text",
      body: "B",
      reply_to_message_id: "parent",
      reply_snapshot: {
        v: 1,
        message_id: "parent",
        sender_user_id: "u1",
        message_kind: "text",
        body_excerpt: "A",
      },
    });
    expect(messageHasReplyQuote(child)).toBe(true);
    expect(findLoadedReplyParent([parent, child], "parent")?.id).toBe(
      "parent"
    );
    expect(findLoadedReplyParent([child], "parent")).toBeNull();
  });

  it("keeps send gate OFF under Vitest", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(MESSAGE_REPLY_SEND_ENABLED).toBe(false);
  });
});
