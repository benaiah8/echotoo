import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { InboxConversationRow } from "../../api/services/messaging";
import { inboxRowNavigateState } from "./InboxConversationRowItem";
import {
  destinationFromInboxRow,
  mergeShareGridDestinations,
  personDestination,
  shareMemberPreviewFromInbox,
} from "../../lib/shareToMessagesSend";
import type { ConversationMemberRow } from "../../api/services/messaging";
import type { InviteThreadParticipant } from "../../api/services/inviteThreads";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

/** Mirrors DirectMessagePage conversationMemberToMentionParticipant. */
function conversationMemberToMentionParticipant(
  m: ConversationMemberRow
): InviteThreadParticipant {
  return {
    user_id: m.user_id,
    username: m.username,
    display_name: m.display_name,
    avatar_url: m.avatar_url,
    ...(m.echo_preset !== undefined ? { echo_preset: m.echo_preset } : {}),
  };
}

function directRow(
  overrides: Partial<InboxConversationRow> = {}
): InboxConversationRow {
  return {
    conversation_id: "d1",
    kind: "direct",
    other_user_id: "u-peer",
    display_name: "Peer",
    username: "peer",
    avatar_url: null,
    echo_preset: "preset:owl_04",
    title: null,
    last_message_at: "2025-01-02T00:00:00.000Z",
    last_message_preview: "hi",
    last_message_sender_id: "u-peer",
    unread_count: 3,
    is_last_from_me: false,
    created_at: "2025-01-01T00:00:00.000Z",
    member_count: null,
    member_preview: null,
    viewer_role: null,
    is_request: false,
    notifications_muted: false,
    ...overrides,
  };
}

function groupRow(
  overrides: Partial<InboxConversationRow> = {}
): InboxConversationRow {
  return {
    conversation_id: "g1",
    kind: "group",
    other_user_id: null,
    display_name: null,
    username: null,
    avatar_url: null,
    title: "Hike",
    last_message_at: "2025-01-03T00:00:00.000Z",
    last_message_preview: "yo",
    last_message_sender_id: "u1",
    unread_count: 1,
    is_last_from_me: false,
    created_at: "2025-01-01T00:00:00.000Z",
    member_count: 2,
    member_preview: [
      {
        user_id: "u1",
        avatar_url: null,
        display_name: "One",
        username: "one",
        joined_at: "2025-06-01T00:00:00.000Z",
        echo_preset: "preset:owl_11",
      },
      {
        user_id: "u2",
        avatar_url: "https://cdn.example/u2.jpg",
        display_name: "Two",
        username: "two",
        joined_at: "2024-01-01T00:00:00.000Z",
        echo_preset: null,
      },
    ],
    viewer_role: "admin",
    is_request: false,
    notifications_muted: false,
    ...overrides,
  };
}

describe("M9.4 Messaging echo avatar UI wiring", () => {
  it("wires direct inbox Avatar echoPreset", () => {
    const src = read("src/components/messages/InboxConversationRowItem.tsx");
    expect(src).toContain("echoPreset={row.echo_preset}");
    expect(src).toContain("url={row.avatar_url}");
  });

  it("maps group inbox member_preview echo into stack members + navigate state", () => {
    const src = read("src/components/messages/InboxConversationRowItem.tsx");
    expect(src).toContain("echoPreset: m.echo_preset");
    expect(src).toContain("otherEchoPreset: row.echo_preset");

    const state = inboxRowNavigateState(groupRow(), {
      pathname: "/messages",
      search: "",
      hash: "",
      key: "k",
      state: null,
    });
    expect(state.memberPreview).toEqual([
      {
        userId: "u1",
        avatarUrl: null,
        displayName: "One",
        username: "one",
        echoPreset: "preset:owl_11",
      },
      {
        userId: "u2",
        avatarUrl: "https://cdn.example/u2.jpg",
        displayName: "Two",
        username: "two",
        echoPreset: null,
      },
    ]);

    const directState = inboxRowNavigateState(directRow(), {
      pathname: "/messages",
      search: "",
      hash: "",
      key: "k",
      state: null,
    });
    expect(directState.otherEchoPreset).toBe("preset:owl_04");
    expect(directState.otherAvatarUrl).toBeUndefined();
  });

  it("passes echoPreset through GroupMemberAvatarStack Avatar slots", () => {
    const src = read("src/components/messages/GroupMemberAvatarStack.tsx");
    expect(src).toContain("echoPreset?: string | null");
    expect(src).toContain("echoPreset={member.echoPreset}");
  });

  it("wires group sender Avatar echo from conversation members", () => {
    const src = read("src/pages/messages/DirectMessagePage.tsx");
    expect(src).toContain("senderMember?.echo_preset");
    expect(src).toContain("echoPreset={senderEchoPreset}");
    expect(src).toContain("otherEchoPreset");
    expect(src).toContain("echo_preset: m.echo_preset");
    // No new profile fetches for Echo in Messaging consumers.
    expect(src).not.toMatch(/getProfileByUserId\([^\)]*echo/i);
  });

  it("share-picker recent people/direct carry Echo; photo still present when available", () => {
    const withPhoto = destinationFromInboxRow(
      directRow({
        avatar_url: "https://cdn.example/peer.jpg",
        echo_preset: "preset:owl_04",
      })
    );
    expect(withPhoto.avatarUrl).toBe("https://cdn.example/peer.jpg");
    expect(withPhoto.echoPreset).toBe("preset:owl_04");

    const preview = shareMemberPreviewFromInbox(groupRow().member_preview);
    expect(preview?.[0]).toMatchObject({
      userId: "u1",
      avatarUrl: null,
      echoPreset: "preset:owl_11",
    });
    expect(preview?.[1]).toMatchObject({
      userId: "u2",
      avatarUrl: "https://cdn.example/u2.jpg",
      echoPreset: null,
    });

    const grid = mergeShareGridDestinations({
      recentRows: [groupRow(), directRow()],
      searchQuery: "",
      people: [],
    });
    const direct = grid.find(
      (d) => d.kind === "conversation" && d.conversationKind === "direct"
    );
    expect(direct && "echoPreset" in direct ? direct.echoPreset : null).toBe(
      "preset:owl_04"
    );

    const person = personDestination({
      userId: "p1",
      label: "Pat",
      avatarUrl: null,
      echoPreset: "preset:owl_07",
    });
    expect(person.echoPreset).toBe("preset:owl_07");
  });

  it("wires share tile/summary and group people sheet Echo props", () => {
    const tile = read("src/components/messages/ShareDestinationTile.tsx");
    expect(tile).toContain("echoPreset={tile.echoPreset}");

    const summary = read(
      "src/components/messages/SelectedShareDestinationsSummary.tsx"
    );
    expect(summary).toContain("echoPreset={destination.echoPreset}");

    const people = read("src/components/messages/GroupPeopleSheet.tsx");
    expect(people).toContain("echoPreset: m.echo_preset");

    const addPeople = read("src/components/messages/AddPeoplePicker.tsx");
    expect(addPeople).toContain("echoPreset: row.echo_preset ?? null");
  });

  it("maps mention participants with echo and wires suggestion Avatar", () => {
    const mapped = conversationMemberToMentionParticipant({
      user_id: "u1",
      role: "member",
      joined_at: "2025-01-01T00:00:00.000Z",
      display_name: "One",
      username: "one",
      avatar_url: null,
      echo_preset: "preset:owl_16",
    });
    expect(mapped.echo_preset).toBe("preset:owl_16");

    const missing = conversationMemberToMentionParticipant({
      user_id: "u2",
      role: "member",
      joined_at: "2025-01-01T00:00:00.000Z",
      display_name: "Two",
      username: "two",
      avatar_url: "https://cdn.example/two.jpg",
    });
    expect(
      Object.prototype.hasOwnProperty.call(missing, "echo_preset")
    ).toBe(false);

    const mention = read(
      "src/components/notifications/invite-thread/MentionSuggestionList.tsx"
    );
    expect(mention).toContain("echoPreset={p.echo_preset}");
    expect(mention).toContain("url={p.avatar_url || undefined}");
  });

  it("keeps missing/null Echo safe and does not invent presets", () => {
    const older = inboxRowNavigateState(
      directRow({ echo_preset: undefined }),
      { pathname: "/messages", search: "", hash: "", key: "k", state: null }
    );
    expect(
      Object.prototype.hasOwnProperty.call(older, "otherEchoPreset")
    ).toBe(false);

    const explicitNull = destinationFromInboxRow(
      directRow({ echo_preset: null })
    );
    expect(explicitNull.echoPreset).toBeNull();

    const stack = read("src/components/messages/GroupMemberAvatarStack.tsx");
    expect(stack).not.toMatch(/preset:owl_\d+/);
    expect(stack).not.toContain("normalizeEchoPreset");
  });

  it("preserves unread counts and relative order in share recent grid", () => {
    const a = directRow({
      conversation_id: "d-new",
      unread_count: 5,
      last_message_at: "2025-01-10T00:00:00.000Z",
    });
    const b = directRow({
      conversation_id: "d-old",
      other_user_id: "u-old",
      unread_count: 2,
      last_message_at: "2025-01-01T00:00:00.000Z",
      echo_preset: "preset:owl_02",
    });
    const grid = mergeShareGridDestinations({
      recentRows: [a, b],
      searchQuery: "",
      people: [],
    });
    expect(grid.map((d) => ("conversationId" in d ? d.conversationId : d.userId))).toEqual([
      "d-new",
      "d-old",
    ]);
    expect(a.unread_count).toBe(5);
    expect(b.unread_count).toBe(2);
  });

  it("does not add Messaging per-user Echo fetches in wired consumers", () => {
    const files = [
      "src/components/messages/InboxConversationRowItem.tsx",
      "src/components/messages/GroupMemberAvatarStack.tsx",
      "src/components/messages/ShareDestinationTile.tsx",
      "src/components/messages/GroupPeopleSheet.tsx",
      "src/components/messages/ShareToMessagesDrawer.tsx",
    ];
    for (const file of files) {
      const src = read(file);
      expect(src).not.toMatch(/getProfileByUserId/);
      expect(src).not.toMatch(/from\("profiles"\)/);
      expect(src).not.toMatch(/\.select\([^\)]*echo_preset/);
    }
  });
});
