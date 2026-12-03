/**
 * M3.3 / M3.6G — reply client helpers + send gate.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { MessageRow } from "../../api/services/messaging";
import { parseMessageRow, parseRealtimeMessageRow } from "../../api/services/messaging";
import {
  MESSAGE_REPLY_BACKEND_UNAVAILABLE,
  MESSAGE_REPLY_SEND_ENABLED,
  assertReplySendAllowed,
  attachmentLabelForMessageKind,
  buildComposerReplyTarget,
  excerptForReplyPreview,
  parseMessageReplySnapshot,
  parseReplyFields,
  replyPreviewSecondaryLine,
} from "./messageReply";

function baseMessage(
  overrides: Partial<MessageRow> & Pick<MessageRow, "message_kind" | "body">
): MessageRow {
  return {
    id: "msg-1",
    conversation_id: "conv-1",
    sender_user_id: "user-a",
    client_message_id: "client-1",
    created_at: "2026-01-01T00:00:00.000Z",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    reply_to_message_id: null,
    reply_snapshot: null,
    ...overrides,
  };
}

describe("MESSAGE_REPLY_SEND_ENABLED gate", () => {
  it("stays OFF under Vitest (MODE=test) and uses DEV+development source gate", () => {
    expect(import.meta.env.MODE).toBe("test");
    expect(MESSAGE_REPLY_SEND_ENABLED).toBe(false);
    const gateSrc = readFileSync(
      join(process.cwd(), "src/lib/messages/messageReply.ts"),
      "utf8"
    );
    expect(gateSrc).toContain('import.meta.env.DEV === true');
    expect(gateSrc).toContain('import.meta.env.MODE === "development"');
    expect(gateSrc).not.toMatch(
      /MESSAGE_REPLY_SEND_ENABLED(?::\s*boolean)?\s*=\s*true\s*;/
    );
    expect(gateSrc).not.toMatch(
      /MESSAGE_REPLY_SEND_ENABLED(?::\s*boolean)?\s*=\s*false\s*;/
    );
  });

  it("allows ordinary sends without a reply id", () => {
    expect(assertReplySendAllowed(null)).toEqual({ ok: true });
    expect(assertReplySendAllowed("")).toEqual({ ok: true });
  });

  it("blocks intended replies while gate is inactive (Vitest)", () => {
    expect(assertReplySendAllowed("parent-1")).toEqual({
      ok: false,
      code: MESSAGE_REPLY_BACKEND_UNAVAILABLE,
    });
  });
});

describe("reply preview labels and excerpts", () => {
  it("builds text excerpt and DM/group composer target", () => {
    const m = baseMessage({
      message_kind: "text",
      body: "ሰላም hello world",
    });
    expect(excerptForReplyPreview(m)).toBe("ሰላም hello world");
    const target = buildComposerReplyTarget(m, "Ada");
    expect(target.senderLabel).toBe("Ada");
    expect(target.messageId).toBe("msg-1");
    expect(target.conversationId).toBe("conv-1");
    expect(replyPreviewSecondaryLine(target)).toBe("ሰላም hello world");
  });

  it("uses Photo for image and Shared post for shared_post", () => {
    expect(attachmentLabelForMessageKind("image")).toBe("Photo");
    expect(attachmentLabelForMessageKind("shared_post")).toBe("Shared post");
    const image = buildComposerReplyTarget(
      baseMessage({ message_kind: "image", body: "" }),
      "Ben"
    );
    expect(replyPreviewSecondaryLine(image)).toBe("Photo");
    const shared = buildComposerReplyTarget(
      {
        ...baseMessage({
          message_kind: "shared_post",
          body: "",
          reference_type: "post",
          reference_id: "post-1",
          reference_snapshot: { v: 1, post_type: "hangout" },
        }),
      },
      "Cara"
    );
    expect(replyPreviewSecondaryLine(shared)).toBe("Shared post");
  });

  it("prefers shared-post note excerpt when present", () => {
    const shared = buildComposerReplyTarget(
      {
        ...baseMessage({
          message_kind: "shared_post",
          body: "Come join",
          reference_type: "post",
          reference_id: "post-1",
          reference_snapshot: { v: 1, post_type: "hangout" },
        }),
      },
      "Dana"
    );
    expect(replyPreviewSecondaryLine(shared)).toBe("Come join");
  });
});

describe("parse reply metadata (old + new shapes)", () => {
  it("parses messages without reply fields", () => {
    const row = parseMessageRow({
      id: "a",
      conversation_id: "c",
      sender_user_id: "s",
      body: "hi",
      client_message_id: "cm",
      created_at: "2026-01-01T00:00:00.000Z",
      message_kind: "text",
    });
    expect(row?.reply_to_message_id).toBeNull();
    expect(row?.reply_snapshot).toBeNull();
  });

  it("parses list/send reply fields and Realtime payloads", () => {
    const snap = {
      v: 1,
      message_id: "parent",
      sender_user_id: "s2",
      message_kind: "text",
      body_excerpt: "ሰላም",
    };
    expect(parseMessageReplySnapshot(snap)?.body_excerpt).toBe("ሰላም");
    const row = parseMessageRow({
      id: "child",
      conversation_id: "c",
      sender_user_id: "s",
      body: "reply body",
      client_message_id: "cm",
      created_at: "2026-01-01T00:01:00.000Z",
      message_kind: "text",
      reply_to_message_id: "parent",
      reply_snapshot: snap,
    });
    expect(row?.reply_to_message_id).toBe("parent");
    expect(row?.reply_snapshot?.body_excerpt).toBe("ሰላም");

    const live = parseRealtimeMessageRow({
      id: "child2",
      conversation_id: "c",
      sender_user_id: "s",
      body: "rt",
      client_message_id: "cm2",
      created_at: "2026-01-01T00:02:00.000Z",
      message_kind: "text",
      reply_to_message_id: "parent",
      reply_snapshot: snap,
    });
    expect(live?.reply_to_message_id).toBe("parent");
    expect(parseReplyFields({}).reply_to_message_id).toBeNull();
  });

  it("ignores forged/invalid snapshot objects", () => {
    expect(
      parseMessageReplySnapshot({
        v: 1,
        message_id: "x",
        // missing sender / kind
      })
    ).toBeNull();
  });
});
