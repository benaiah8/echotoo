import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InboxConversationRow } from "../api/services/messaging";

vi.mock("./avatarCache", () => ({
  setCachedAvatar: vi.fn(),
}));

function olderInboxRow(id: string): InboxConversationRow {
  return {
    conversation_id: id,
    kind: "direct",
    other_user_id: "u-peer",
    display_name: "Peer",
    username: "peer",
    avatar_url: "https://example.com/peer.jpg",
    title: null,
    last_message_at: "2025-01-02T00:00:00.000Z",
    last_message_preview: "hi",
    last_message_sender_id: "u-peer",
    unread_count: 4,
    is_last_from_me: false,
    created_at: "2025-01-01T00:00:00.000Z",
    member_count: null,
    member_preview: null,
    viewer_role: null,
    is_request: false,
    notifications_muted: false,
  };
}

describe("Messaging echo_preset cache/identity (M9.3)", () => {
  beforeEach(async () => {
    const store: Record<string, string> = {};
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store[key] ?? null,
      setItem: (key: string, value: string) => {
        store[key] = String(value);
      },
      removeItem: (key: string) => {
        delete store[key];
      },
    });
    const identity = await import("./groupConversationIdentityCache");
    identity.__resetGroupConversationIdentityCacheForTests();
    identity.clearGroupConversationIdentityCache();
    const inbox = await import("./dmInboxCache");
    inbox.clearDmInboxCache();
  });

  afterEach(async () => {
    const identity = await import("./groupConversationIdentityCache");
    identity.__resetGroupConversationIdentityCacheForTests();
    identity.clearGroupConversationIdentityCache();
    const inbox = await import("./dmInboxCache");
    inbox.clearDmInboxCache();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("loads older inbox cache rows that omit echo_preset", async () => {
    const { setDmInboxCache, getDmInboxCache } = await import("./dmInboxCache");
    setDmInboxCache("viewer-1", [olderInboxRow("d1")]);
    const entry = getDmInboxCache("viewer-1");
    expect(entry?.conversations).toHaveLength(1);
    expect(
      Object.prototype.hasOwnProperty.call(
        entry!.conversations[0],
        "echo_preset"
      )
    ).toBe(false);
    expect(entry!.conversations[0].unread_count).toBe(4);
  });

  it("summary patches do not erase existing echo_preset or avatar", async () => {
    const {
      setDmInboxCache,
      patchDmInboxConversationSummary,
      getDmInboxCache,
    } = await import("./dmInboxCache");

    const row: InboxConversationRow = {
      ...olderInboxRow("d1"),
      echo_preset: "preset:owl_04",
    };
    setDmInboxCache("viewer-1", [row]);
    patchDmInboxConversationSummary("viewer-1", "d1", {
      last_message_preview: "later",
      last_message_at: "2025-01-09T00:00:00.000Z",
      last_message_sender_id: "u-peer",
      is_last_from_me: false,
    });

    const next = getDmInboxCache("viewer-1")!.conversations[0];
    expect(next.echo_preset).toBe("preset:owl_04");
    expect(next.avatar_url).toBe("https://example.com/peer.jpg");
    expect(next.last_message_preview).toBe("later");
    expect(next.unread_count).toBe(4);
  });

  it("unread patches leave echo_preset and ordering intact", async () => {
    const {
      setDmInboxCache,
      patchDmInboxUnread,
      getDmInboxCache,
      inboxConversationSortAt,
    } = await import("./dmInboxCache");

    const newer: InboxConversationRow = {
      ...olderInboxRow("d-new"),
      conversation_id: "d-new",
      echo_preset: "preset:owl_01",
      last_message_at: "2025-01-10T00:00:00.000Z",
      unread_count: 1,
    };
    const older: InboxConversationRow = {
      ...olderInboxRow("d-old"),
      conversation_id: "d-old",
      echo_preset: "preset:owl_02",
      last_message_at: "2025-01-01T00:00:00.000Z",
      unread_count: 9,
    };
    setDmInboxCache("viewer-1", [newer, older]);
    patchDmInboxUnread("viewer-1", "d-old", 0);

    const rows = getDmInboxCache("viewer-1")!.conversations;
    expect(rows.map((r) => r.conversation_id)).toEqual(["d-new", "d-old"]);
    expect(inboxConversationSortAt(rows[0])).toBeGreaterThan(
      inboxConversationSortAt(rows[1])
    );
    expect(rows[0].echo_preset).toBe("preset:owl_01");
    expect(rows[1].echo_preset).toBe("preset:owl_02");
    expect(rows[1].unread_count).toBe(0);
  });

  it("seeds group identity echo from inbox member_preview", async () => {
    const { setDmInboxCache } = await import("./dmInboxCache");
    const { getGroupConversationIdentity } = await import(
      "./groupConversationIdentityCache"
    );

    const group: InboxConversationRow = {
      conversation_id: "g1",
      kind: "group",
      other_user_id: null,
      display_name: null,
      username: null,
      avatar_url: null,
      title: "Plan",
      last_message_at: null,
      last_message_preview: null,
      last_message_sender_id: null,
      unread_count: 0,
      is_last_from_me: false,
      created_at: "2025-01-01T00:00:00.000Z",
      member_count: 2,
      member_preview: [
        {
          user_id: "u1",
          avatar_url: "https://example.com/u1.jpg",
          display_name: "One",
          username: "one",
          joined_at: "2025-01-01T00:00:00.000Z",
          echo_preset: "preset:owl_11",
        },
      ],
      viewer_role: "member",
      is_request: false,
      notifications_muted: false,
    };

    setDmInboxCache("viewer-1", [group]);
    const entry = getGroupConversationIdentity("viewer-1", "g1");
    expect(entry?.memberPreview?.[0]).toMatchObject({
      userId: "u1",
      avatarUrl: "https://example.com/u1.jpg",
      echoPreset: "preset:owl_11",
    });
  });

  it("partial preview patches do not erase existing avatar/echo", async () => {
    const {
      upsertGroupConversationIdentity,
      getGroupConversationIdentity,
    } = await import("./groupConversationIdentityCache");

    upsertGroupConversationIdentity("viewer-1", "g1", {
      title: "Plan",
      memberCount: 2,
      memberPreview: [
        {
          userId: "u1",
          avatarUrl: "https://example.com/u1.jpg",
          displayName: "One",
          username: "one",
          joinedAt: "2025-01-01T00:00:00.000Z",
          echoPreset: "preset:owl_11",
        },
      ],
      previewUpdatedAt: 100,
    });

    upsertGroupConversationIdentity("viewer-1", "g1", {
      memberPreview: [
        {
          userId: "u1",
          displayName: "One Updated",
          username: "one",
          joinedAt: "2025-01-01T00:00:00.000Z",
          // avatarUrl / echoPreset omitted on purpose
        },
      ],
      previewUpdatedAt: 200,
    });

    const entry = getGroupConversationIdentity("viewer-1", "g1");
    expect(entry?.memberPreview?.[0]).toMatchObject({
      userId: "u1",
      displayName: "One Updated",
      avatarUrl: "https://example.com/u1.jpg",
      echoPreset: "preset:owl_11",
    });
  });

  it("full members refresh preserves prior echo when new rows omit it", async () => {
    const {
      setGroupConversationIdentityMembers,
      getGroupConversationIdentity,
    } = await import("./groupConversationIdentityCache");

    setGroupConversationIdentityMembers("viewer-1", "g1", [
      {
        user_id: "u1",
        role: "admin",
        joined_at: "2025-01-01T00:00:00.000Z",
        display_name: "One",
        username: "one",
        avatar_url: "https://example.com/u1.jpg",
        echo_preset: "preset:owl_16",
      },
    ]);

    setGroupConversationIdentityMembers("viewer-1", "g1", [
      {
        user_id: "u1",
        role: "admin",
        joined_at: "2025-01-01T00:00:00.000Z",
        display_name: "One",
        username: "one",
        avatar_url: "https://example.com/u1.jpg",
        // echo_preset omitted (older client / partial)
      },
    ]);

    const entry = getGroupConversationIdentity("viewer-1", "g1");
    expect(entry?.members?.[0].echo_preset).toBe("preset:owl_16");
    expect(entry?.memberPreview?.[0].echoPreset).toBe("preset:owl_16");
  });

  it("persists echoPreset across identity disk hydrate", async () => {
    const {
      upsertGroupConversationIdentity,
      getGroupConversationIdentity,
      __resetGroupConversationIdentityCacheForTests,
    } = await import("./groupConversationIdentityCache");

    upsertGroupConversationIdentity("viewer-1", "g1", {
      title: "Camp",
      memberCount: 1,
      memberPreview: [
        {
          userId: "u1",
          avatarUrl: null,
          displayName: "One",
          echoPreset: "preset:owl_03",
        },
      ],
    });

    __resetGroupConversationIdentityCacheForTests();
    const again = getGroupConversationIdentity("viewer-1", "g1");
    expect(again?.memberPreview?.[0]?.echoPreset).toBe("preset:owl_03");
  });
});
