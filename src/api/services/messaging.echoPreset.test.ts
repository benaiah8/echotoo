import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    rpc: vi.fn(),
    auth: {
      getUser: vi.fn(async () => ({ data: { user: { id: "viewer-1" } } })),
    },
  },
}));

const baseDirect = {
  conversation_id: "d1",
  kind: "direct",
  other_user_id: "u-peer",
  display_name: "Peer",
  username: "peer",
  avatar_url: "https://example.com/peer.jpg",
  title: null,
  last_message_at: "2025-01-02T00:00:00.000Z",
  last_message_preview: "hi",
  last_message_sender_id: "u-peer",
  unread_count: 2,
  is_last_from_me: false,
  created_at: "2025-01-01T00:00:00.000Z",
  member_count: null,
  is_request: false,
  notifications_muted: false,
  viewer_role: null,
};

const baseGroup = {
  conversation_id: "g1",
  kind: "group",
  other_user_id: null,
  display_name: null,
  username: null,
  avatar_url: null,
  title: "Hike",
  last_message_at: "2025-01-03T00:00:00.000Z",
  last_message_preview: "yo",
  last_message_sender_id: "u-new",
  unread_count: 1,
  is_last_from_me: false,
  created_at: "2025-01-01T00:00:00.000Z",
  member_count: 2,
  is_request: false,
  notifications_muted: false,
  viewer_role: "admin",
};

describe("Messaging echo_preset parsers (M9.3)", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.resetModules();
  });

  it("parses direct inbox echo_preset", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          { ...baseDirect, echo_preset: "preset:owl_04" },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data, error } = await listMyConversations(40);
    expect(error).toBeNull();
    expect(data!.conversations[0].echo_preset).toBe("preset:owl_04");
    expect(data!.conversations[0].unread_count).toBe(2);
  });

  it("parses group member_preview echo_preset", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          {
            ...baseGroup,
            member_preview: [
              {
                user_id: "u-new",
                avatar_url: null,
                display_name: "New",
                username: "new",
                joined_at: "2025-06-01T00:00:00.000Z",
                echo_preset: "preset:owl_11",
              },
              {
                user_id: "u-old",
                avatar_url: "https://example.com/a.jpg",
                display_name: "Old",
                username: "old",
                joined_at: "2024-01-01T00:00:00.000Z",
                echo_preset: null,
              },
            ],
          },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data } = await listMyConversations(40);
    expect(data!.conversations[0].member_preview).toEqual([
      {
        user_id: "u-new",
        avatar_url: null,
        display_name: "New",
        username: "new",
        joined_at: "2025-06-01T00:00:00.000Z",
        echo_preset: "preset:owl_11",
      },
      {
        user_id: "u-old",
        avatar_url: "https://example.com/a.jpg",
        display_name: "Old",
        username: "old",
        joined_at: "2024-01-01T00:00:00.000Z",
        echo_preset: null,
      },
    ]);
  });

  it("parses conversation member echo_preset", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        members: [
          {
            user_id: "u1",
            role: "admin",
            joined_at: "2025-01-01T00:00:00.000Z",
            display_name: "One",
            username: "one",
            avatar_url: null,
            echo_preset: "preset:owl_16",
          },
        ],
      },
      error: null,
    } as never);

    const { listConversationMembers } = await import("./messaging");
    const { data, error } = await listConversationMembers("g1");
    expect(error).toBeNull();
    expect(data!.members[0].echo_preset).toBe("preset:owl_16");
  });

  it("keeps missing echo_preset absent for older payloads", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          {
            ...baseDirect,
            // no echo_preset key
          },
          {
            ...baseGroup,
            member_preview: [
              {
                user_id: "u-new",
                avatar_url: null,
                display_name: "New",
                username: "new",
                joined_at: "2025-06-01T00:00:00.000Z",
              },
            ],
          },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data } = await listMyConversations(40);
    expect(
      Object.prototype.hasOwnProperty.call(data!.conversations[0], "echo_preset")
    ).toBe(false);
    expect(
      Object.prototype.hasOwnProperty.call(
        data!.conversations[1].member_preview![0],
        "echo_preset"
      )
    ).toBe(false);
  });

  it("preserves explicit null echo_preset", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [{ ...baseDirect, echo_preset: null }],
        members: [
          {
            user_id: "u1",
            role: "member",
            joined_at: "2025-01-01T00:00:00.000Z",
            display_name: "One",
            username: "one",
            avatar_url: null,
            echo_preset: null,
          },
        ],
      },
      error: null,
    } as never);

    const messaging = await import("./messaging");
    const inbox = await messaging.listMyConversations(40);
    expect(inbox.data!.conversations[0].echo_preset).toBeNull();

    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        members: [
          {
            user_id: "u1",
            role: "member",
            joined_at: "2025-01-01T00:00:00.000Z",
            display_name: "One",
            username: "one",
            avatar_url: null,
            echo_preset: null,
          },
        ],
      },
      error: null,
    } as never);
    const members = await messaging.listConversationMembers("g1");
    expect(members.data!.members[0].echo_preset).toBeNull();
  });

  it("treats invalid echo_preset as null without inventing a preset", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          { ...baseDirect, echo_preset: 42 },
          {
            ...baseGroup,
            conversation_id: "g2",
            member_preview: [
              {
                user_id: "u-bad",
                avatar_url: null,
                display_name: "Bad",
                username: "bad",
                joined_at: "2025-06-01T00:00:00.000Z",
                echo_preset: "   ",
              },
            ],
          },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data } = await listMyConversations(40);
    expect(data!.conversations[0].echo_preset).toBeNull();
    expect(data!.conversations[1].member_preview![0].echo_preset).toBeNull();
  });

  it("retains a real preset value verbatim (trimmed)", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          { ...baseDirect, echo_preset: "  preset:owl_07  " },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data } = await listMyConversations(40);
    expect(data!.conversations[0].echo_preset).toBe("preset:owl_07");
  });

  it("preserves inbox ordering and unread counts with echo fields present", async () => {
    const { supabase } = await import("../../lib/supabaseClient");
    vi.mocked(supabase.rpc).mockResolvedValue({
      data: {
        conversations: [
          {
            ...baseGroup,
            echo_preset: null,
            member_preview: [],
            unread_count: 5,
            last_message_at: "2025-01-05T00:00:00.000Z",
          },
          {
            ...baseDirect,
            echo_preset: "preset:owl_04",
            unread_count: 3,
            last_message_at: "2025-01-04T00:00:00.000Z",
          },
        ],
      },
      error: null,
    } as never);

    const { listMyConversations } = await import("./messaging");
    const { data } = await listMyConversations(40);
    expect(data!.conversations.map((c) => c.conversation_id)).toEqual([
      "g1",
      "d1",
    ]);
    expect(data!.conversations.map((c) => c.unread_count)).toEqual([5, 3]);
  });
});
