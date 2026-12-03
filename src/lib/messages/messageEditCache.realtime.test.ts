/**
 * M4.3 — Edit patch / merge / cache / Realtime source contracts.
 */
import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { MessageRow } from "../../api/services/messaging";
import {
  applyMessageEditToList,
  mergeNewestPage,
  preferMessageRowForMerge,
  tipFromMessages,
} from "../dmMessageMerge";
import {
  appendDmMessageCache,
  clearDmMessagesCache,
  getDmMessagesCache,
  patchDmMessageCache,
  setDmMessagesCache,
} from "../dmMessagesCache";
import {
  clearDmInboxCache,
  getDmInboxCache,
  patchDmInboxConversationSummary,
  setDmInboxCache,
} from "../dmInboxCache";
import type { InboxConversationRow } from "../../api/services/messaging";

function msg(
  partial: Partial<MessageRow> & Pick<MessageRow, "id" | "created_at">
): MessageRow {
  return {
    conversation_id: "conv-1",
    sender_user_id: "u1",
    body: partial.body ?? partial.id,
    client_message_id: partial.client_message_id ?? `client-${partial.id}`,
    message_kind: "text",
    reference_type: null,
    reference_id: null,
    reference_snapshot: null,
    ...partial,
  };
}

function inboxRow(
  partial: Partial<InboxConversationRow> & { conversation_id: string }
): InboxConversationRow {
  return {
    kind: "direct",
    other_user_id: "u2",
    display_name: "Other",
    username: "other",
    avatar_url: null,
    title: null,
    last_message_at: "2026-01-01T00:02:00Z",
    last_message_preview: "tip",
    last_message_sender_id: "u1",
    unread_count: 3,
    is_last_from_me: true,
    created_at: "2026-01-01T00:00:00Z",
    member_count: null,
    member_preview: null,
    viewer_role: null,
    is_request: false,
    notifications_muted: false,
    ...partial,
  };
}

afterEach(() => {
  clearDmMessagesCache();
  clearDmInboxCache();
});

describe("applyMessageEditToList", () => {
  it("patches existing message without append/reorder", () => {
    const list = [
      msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "a" }),
      msg({ id: "2", created_at: "2026-01-01T00:01:00Z", body: "b" }),
    ];
    const { messages, patched } = applyMessageEditToList(list, {
      ...list[0],
      body: "a-edited",
      edited_at: "2026-01-01T00:05:00Z",
    });
    expect(patched).toBe(true);
    expect(messages.map((m) => m.id)).toEqual(["1", "2"]);
    expect(messages[0].body).toBe("a-edited");
    expect(messages[0].edited_at).toBe("2026-01-01T00:05:00Z");
    expect(messages[1].body).toBe("b");
  });

  it("handles cache miss safely (no append)", () => {
    const list = [
      msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "a" }),
    ];
    const { messages, patched } = applyMessageEditToList(list, {
      ...list[0],
      id: "missing",
      body: "x",
      edited_at: "2026-01-01T00:05:00Z",
    });
    expect(patched).toBe(false);
    expect(messages).toBe(list);
  });

  it("preserves reply metadata and image timing on patch", () => {
    const list = [
      msg({
        id: "1",
        created_at: "2026-01-01T00:00:00Z",
        body: "a",
        reply_to_message_id: "p1",
        reply_snapshot: {
          v: 1,
          message_id: "p1",
          sender_user_id: "u2",
          message_kind: "text",
          body_excerpt: "hi",
        },
        message_kind: "image",
        image_expires_at: "2026-02-01T00:00:00Z",
        image_expired_at: null,
      }),
    ];
    const { messages } = applyMessageEditToList(list, {
      ...list[0],
      body: "",
      edited_at: "2026-01-01T00:05:00Z",
      reply_to_message_id: null,
      reply_snapshot: null,
      image_expires_at: null,
    });
    expect(messages[0].reply_to_message_id).toBe("p1");
    expect(messages[0].reply_snapshot?.body_excerpt).toBe("hi");
    expect(messages[0].image_expires_at).toBe("2026-02-01T00:00:00Z");
  });
});

describe("stale fetch vs newer edit", () => {
  it("mergeNewestPage does not overwrite newer edited_at with stale list row", () => {
    const edited = msg({
      id: "1",
      created_at: "2026-01-01T00:00:00Z",
      body: "edited-live",
      edited_at: "2026-01-01T00:10:00Z",
    });
    const stalePage = [
      msg({
        id: "1",
        created_at: "2026-01-01T00:00:00Z",
        body: "old",
        edited_at: null,
      }),
      msg({ id: "2", created_at: "2026-01-01T00:01:00Z", body: "mid" }),
    ];
    const merged = mergeNewestPage([edited], stalePage);
    expect(merged.find((m) => m.id === "1")?.body).toBe("edited-live");
    expect(merged.find((m) => m.id === "1")?.edited_at).toBe(
      "2026-01-01T00:10:00Z"
    );
    expect(merged.map((m) => m.id)).toEqual(["1", "2"]);
  });

  it("preferMessageRowForMerge keeps newer edit body", () => {
    const existing = msg({
      id: "1",
      created_at: "2026-01-01T00:00:00Z",
      body: "new",
      edited_at: "2026-01-01T00:10:00Z",
    });
    const incoming = msg({
      id: "1",
      created_at: "2026-01-01T00:00:00Z",
      body: "old",
      edited_at: null,
    });
    expect(preferMessageRowForMerge(existing, incoming).body).toBe("new");
  });
});

describe("patchDmMessageCache", () => {
  it("patches by id and preserves pagination cursors", () => {
    setDmMessagesCache(
      "viewer",
      "conv-1",
      [
        msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "a" }),
        msg({ id: "2", created_at: "2026-01-01T00:01:00Z", body: "b" }),
      ],
      true,
      { created_at: "2026-01-01T00:00:00Z", id: "1" }
    );
    const ok = patchDmMessageCache(
      "viewer",
      "conv-1",
      msg({
        id: "2",
        created_at: "2026-01-01T00:01:00Z",
        body: "b2",
        edited_at: "2026-01-01T00:05:00Z",
      })
    );
    expect(ok).toBe(true);
    const entry = getDmMessagesCache("viewer", "conv-1");
    expect(entry?.messages.find((m) => m.id === "2")?.body).toBe("b2");
    expect(entry?.hasMoreOlder).toBe(true);
    expect(entry?.olderCursor).toEqual({
      created_at: "2026-01-01T00:00:00Z",
      id: "1",
    });
  });

  it("no-ops on cache miss", () => {
    expect(
      patchDmMessageCache(
        "viewer",
        "missing",
        msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "x" })
      )
    ).toBe(false);
  });

  it("does not treat edit patch as append", () => {
    setDmMessagesCache(
      "viewer",
      "conv-1",
      [msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "a" })],
      false,
      null
    );
    appendDmMessageCache(
      "viewer",
      "conv-1",
      msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "a" })
    );
    patchDmMessageCache(
      "viewer",
      "conv-1",
      msg({
        id: "1",
        created_at: "2026-01-01T00:00:00Z",
        body: "edited",
        edited_at: "2026-01-01T00:05:00Z",
      })
    );
    expect(getDmMessagesCache("viewer", "conv-1")?.messages).toHaveLength(1);
  });
});

describe("inbox tip preview on edit", () => {
  it("updates latest preview without changing unread or last_message_at", () => {
    setDmInboxCache("viewer", [
      inboxRow({
        conversation_id: "conv-1",
        last_message_at: "2026-01-01T00:02:00Z",
        last_message_preview: "old tip",
        unread_count: 4,
      }),
    ]);
    const next = patchDmInboxConversationSummary("viewer", "conv-1", {
      last_message_preview: "edited tip",
    });
    expect(next?.[0].last_message_preview).toBe("edited tip");
    expect(next?.[0].last_message_at).toBe("2026-01-01T00:02:00Z");
    expect(next?.[0].unread_count).toBe(4);
  });

  it("older-message edit leaves tip preview alone when only tip is patched", () => {
    const list = [
      msg({ id: "1", created_at: "2026-01-01T00:00:00Z", body: "old" }),
      msg({ id: "2", created_at: "2026-01-01T00:02:00Z", body: "tip" }),
    ];
    const tip = tipFromMessages(list);
    expect(tip?.id).toBe("2");
    const isTip = tip?.id === "1";
    expect(isTip).toBe(false);
  });
});

describe("Realtime UPDATE wiring (source)", () => {
  const hook = () =>
    readFileSync(
      join(process.cwd(), "src/hooks/useDirectConversationRealtime.ts"),
      "utf8"
    );
  const page = () =>
    readFileSync(
      join(process.cwd(), "src/pages/messages/DirectMessagePage.tsx"),
      "utf8"
    );

  it("uses one channel with INSERT and UPDATE (no second subscription)", () => {
    const src = hook();
    expect(src).toContain('event: "INSERT"');
    expect(src).toContain('event: "UPDATE"');
    expect(src).toContain(".channel(channelName)");
    expect(src.match(/\.channel\(/g)?.length).toBe(1);
    expect(src).not.toContain("setInterval");
    expect(src).not.toMatch(/\bpoll\b/i);
  });

  it("DirectMessagePage wires onUpdate and does not mark-read on edit", () => {
    const src = page();
    expect(src).toContain("onUpdate: handleRealtimeUpdate");
    expect(src).toContain("applyMessageEditToList");
    expect(src).toContain("patchDmMessageCache");
    const updateStart = src.indexOf("const handleRealtimeUpdate");
    const updateEnd = src.indexOf("useDirectConversationRealtime({");
    const block = src.slice(updateStart, updateEnd);
    expect(block).not.toContain("scheduleMarkRead");
    expect(block).not.toContain("appendDmMessageCache");
    expect(block).not.toContain("unread_count");
    expect(block).toContain("last_message_preview: preview");
    expect(block).not.toContain("last_message_at:");
  });

  it("DM and group share the same DirectMessagePage update path", () => {
    const src = page();
    expect(src).toContain("handleRealtimeUpdate");
    expect(src).toContain('conversationKind !== "group"');
  });
});
