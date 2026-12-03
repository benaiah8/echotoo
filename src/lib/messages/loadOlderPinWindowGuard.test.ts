/**
 * M6.6B — Load Older × anchored pin-window race (behavior-level).
 */
import { describe, expect, it, beforeEach } from "vitest";
import type {
  MessageListCursor,
  MessageRow,
} from "../../api/services/messaging";
import { dedupePrepend } from "../dmMessageMerge";
import {
  clearDmMessagesCache,
  getDmMessagesCache,
  setDmMessagesCache,
} from "../dmMessagesCache";
import { decideLoadOlderCompletion } from "./loadOlderPinWindowGuard";

function msg(
  partial: Partial<MessageRow> & Pick<MessageRow, "id" | "created_at">
): MessageRow {
  return {
    conversation_id: "c1",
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

type Timeline = {
  messages: MessageRow[];
  hasMoreOlder: boolean;
  olderCursor: MessageListCursor | null;
};

/**
 * Mirrors DirectMessagePage post-await Load Older apply path with the M6.6B guard.
 */
function completeLoadOlder(input: {
  requestConversationId: string;
  activeConversationId: string;
  requestGeneration: number;
  activeGeneration: number;
  pinWindowActive: boolean;
  rendered: Timeline;
  snapshot: Timeline | null;
  olderPageChronological: MessageRow[];
  pageHasMore: boolean;
  pageNextCursor: MessageListCursor | null;
  viewer: string;
}): {
  decision: ReturnType<typeof decideLoadOlderCompletion>;
  rendered: Timeline;
  snapshot: Timeline | null;
} {
  const decision = decideLoadOlderCompletion({
    requestConversationId: input.requestConversationId,
    activeConversationId: input.activeConversationId,
    requestGeneration: input.requestGeneration,
    activeGeneration: input.activeGeneration,
    pinWindowActive: input.pinWindowActive,
  });

  if (decision.action === "discard") {
    return {
      decision,
      rendered: input.rendered,
      snapshot: input.snapshot,
    };
  }

  const merged = dedupePrepend(
    input.rendered.messages,
    input.olderPageChronological
  );
  setDmMessagesCache(
    input.viewer,
    input.requestConversationId,
    merged,
    input.pageHasMore,
    input.pageNextCursor
  );
  return {
    decision,
    rendered: {
      messages: merged,
      hasMoreOlder: input.pageHasMore,
      olderCursor: input.pageNextCursor,
    },
    snapshot: input.snapshot,
  };
}

describe("decideLoadOlderCompletion", () => {
  it("applies when conversation/gen match and pin window is inactive", () => {
    expect(
      decideLoadOlderCompletion({
        requestConversationId: "c1",
        activeConversationId: "c1",
        requestGeneration: 3,
        activeGeneration: 3,
        pinWindowActive: false,
      })
    ).toEqual({ action: "apply" });
  });

  it("discards when pin window is active", () => {
    expect(
      decideLoadOlderCompletion({
        requestConversationId: "c1",
        activeConversationId: "c1",
        requestGeneration: 3,
        activeGeneration: 3,
        pinWindowActive: true,
      })
    ).toEqual({ action: "discard", reason: "pin_window_active" });
  });

  it("discards stale generation and conversation changes", () => {
    expect(
      decideLoadOlderCompletion({
        requestConversationId: "c1",
        activeConversationId: "c1",
        requestGeneration: 2,
        activeGeneration: 3,
        pinWindowActive: false,
      })
    ).toEqual({ action: "discard", reason: "stale_request" });

    expect(
      decideLoadOlderCompletion({
        requestConversationId: "c1",
        activeConversationId: "c2",
        requestGeneration: 3,
        activeGeneration: 3,
        pinWindowActive: false,
      })
    ).toEqual({ action: "discard", reason: "conversation_changed" });
  });
});

describe("M6.6B Load Older × pin-window race simulation", () => {
  const viewer = "viewer-1";
  const cursorA: MessageListCursor = {
    created_at: "2026-01-01T00:00:10.000Z",
    id: "m10",
  };
  const cursorB: MessageListCursor = {
    created_at: "2026-01-01T00:00:01.000Z",
    id: "m01",
  };

  beforeEach(() => {
    clearDmMessagesCache();
  });

  it("1–8) in-flight older page does not contaminate window, cache, or snapshot", () => {
    const latest: Timeline = {
      messages: [
        msg({ id: "m10", created_at: "2026-01-01T00:00:10.000Z" }),
        msg({ id: "m20", created_at: "2026-01-01T00:00:20.000Z" }),
      ],
      hasMoreOlder: true,
      olderCursor: cursorA,
    };
    // Authoritative latest cache before the race.
    setDmMessagesCache(
      viewer,
      "c1",
      latest.messages,
      latest.hasMoreOlder,
      latest.olderCursor
    );

    const windowTimeline: Timeline = {
      messages: [
        msg({ id: "p0", created_at: "2025-06-01T00:00:00.000Z" }),
        msg({ id: "pin", created_at: "2025-06-01T00:00:01.000Z" }),
        msg({ id: "p2", created_at: "2025-06-01T00:00:02.000Z" }),
      ],
      hasMoreOlder: false,
      olderCursor: null,
    };
    const snapshot: Timeline = { ...latest, messages: [...latest.messages] };

    // Load Older started in normal timeline (gen=1), then pin window opened.
    const olderPage = [
      msg({ id: "m01", created_at: "2026-01-01T00:00:01.000Z" }),
      msg({ id: "m05", created_at: "2026-01-01T00:00:05.000Z" }),
    ];

    const result = completeLoadOlder({
      requestConversationId: "c1",
      activeConversationId: "c1",
      requestGeneration: 1,
      activeGeneration: 1,
      pinWindowActive: true,
      rendered: windowTimeline,
      snapshot,
      olderPageChronological: olderPage,
      pageHasMore: true,
      pageNextCursor: cursorB,
      viewer,
    });

    expect(result.decision).toEqual({
      action: "discard",
      reason: "pin_window_active",
    });
    // 5) Anchored window unchanged
    expect(result.rendered.messages.map((m) => m.id)).toEqual([
      "p0",
      "pin",
      "p2",
    ]);
    expect(result.rendered.hasMoreOlder).toBe(false);
    expect(result.rendered.olderCursor).toBeNull();
    // 6) Cache not contaminated
    const cache = getDmMessagesCache(viewer, "c1");
    expect(cache?.messages.map((m) => m.id)).toEqual(["m10", "m20"]);
    expect(cache?.hasMoreOlder).toBe(true);
    expect(cache?.olderCursor).toEqual(cursorA);
    // 7) Snapshot/cursors intact
    expect(result.snapshot?.messages.map((m) => m.id)).toEqual(["m10", "m20"]);
    expect(result.snapshot?.hasMoreOlder).toBe(true);
    expect(result.snapshot?.olderCursor).toEqual(cursorA);
    expect(new Set(result.rendered.messages.map((m) => m.id)).size).toBe(3);

    // 8) Back to latest restores snapshot (normal timeline)
    const restored = result.snapshot!;
    expect(restored.messages.map((m) => m.id)).toEqual(["m10", "m20"]);

    // 9) Normal Load Older still works after restore (pin window inactive)
    const after = completeLoadOlder({
      requestConversationId: "c1",
      activeConversationId: "c1",
      requestGeneration: 2,
      activeGeneration: 2,
      pinWindowActive: false,
      rendered: restored,
      snapshot: null,
      olderPageChronological: olderPage,
      pageHasMore: true,
      pageNextCursor: cursorB,
      viewer,
    });
    expect(after.decision).toEqual({ action: "apply" });
    expect(after.rendered.messages.map((m) => m.id)).toEqual([
      "m01",
      "m05",
      "m10",
      "m20",
    ]);
    expect(after.rendered.hasMoreOlder).toBe(true);
    expect(after.rendered.olderCursor).toEqual(cursorB);
    expect(getDmMessagesCache(viewer, "c1")?.messages.map((m) => m.id)).toEqual(
      ["m01", "m05", "m10", "m20"]
    );
    expect(
      new Set(after.rendered.messages.map((m) => m.id)).size
    ).toBe(after.rendered.messages.length);
  });

  it("chat switch discards stale Load Older without cache write", () => {
    setDmMessagesCache(
      viewer,
      "c1",
      [msg({ id: "m10", created_at: "2026-01-01T00:00:10.000Z" })],
      true,
      cursorA
    );
    const rendered: Timeline = {
      messages: [msg({ id: "x", created_at: "2026-02-01T00:00:00.000Z" })],
      hasMoreOlder: false,
      olderCursor: null,
    };
    const result = completeLoadOlder({
      requestConversationId: "c1",
      activeConversationId: "c2",
      requestGeneration: 1,
      activeGeneration: 2,
      pinWindowActive: false,
      rendered,
      snapshot: null,
      olderPageChronological: [
        msg({ id: "old", created_at: "2026-01-01T00:00:01.000Z" }),
      ],
      pageHasMore: false,
      pageNextCursor: null,
      viewer,
    });
    expect(result.decision.action).toBe("discard");
    expect(result.rendered.messages.map((m) => m.id)).toEqual(["x"]);
    // c1 cache untouched; no false exhaustion written
    expect(getDmMessagesCache(viewer, "c1")?.hasMoreOlder).toBe(true);
    expect(getDmMessagesCache(viewer, "c1")?.messages.map((m) => m.id)).toEqual([
      "m10",
    ]);
  });

  it("stale generation does not clear a newer owner's apply path", () => {
    // Older gen=1 discarded; newer gen=2 can still apply.
    const base: Timeline = {
      messages: [msg({ id: "m10", created_at: "2026-01-01T00:00:10.000Z" })],
      hasMoreOlder: true,
      olderCursor: cursorA,
    };
    const stale = completeLoadOlder({
      requestConversationId: "c1",
      activeConversationId: "c1",
      requestGeneration: 1,
      activeGeneration: 2,
      pinWindowActive: false,
      rendered: base,
      snapshot: null,
      olderPageChronological: [
        msg({ id: "stale", created_at: "2026-01-01T00:00:01.000Z" }),
      ],
      pageHasMore: false,
      pageNextCursor: null,
      viewer,
    });
    expect(stale.decision).toEqual({
      action: "discard",
      reason: "stale_request",
    });
    expect(stale.rendered.hasMoreOlder).toBe(true);

    const fresh = completeLoadOlder({
      requestConversationId: "c1",
      activeConversationId: "c1",
      requestGeneration: 2,
      activeGeneration: 2,
      pinWindowActive: false,
      rendered: base,
      snapshot: null,
      olderPageChronological: [
        msg({ id: "m01", created_at: "2026-01-01T00:00:01.000Z" }),
      ],
      pageHasMore: true,
      pageNextCursor: cursorB,
      viewer,
    });
    expect(fresh.decision).toEqual({ action: "apply" });
    expect(fresh.rendered.hasMoreOlder).toBe(true);
    expect(fresh.rendered.olderCursor).toEqual(cursorB);
  });
});
