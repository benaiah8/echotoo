import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setCachedAvatar = vi.fn();

vi.mock("./avatarCache", () => ({
  setCachedAvatar: (...args: unknown[]) => setCachedAvatar(...args),
}));

describe("dmConversationParticipantsCache", () => {
  beforeEach(async () => {
    setCachedAvatar.mockClear();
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
    const participants = await import("./dmConversationParticipantsCache");
    participants.__resetDmConversationParticipantsCacheForTests();
    const identity = await import("./groupConversationIdentityCache");
    identity.__resetGroupConversationIdentityCacheForTests();
    identity.clearGroupConversationIdentityCache();
  });

  afterEach(async () => {
    const participants = await import("./dmConversationParticipantsCache");
    participants.__resetDmConversationParticipantsCacheForTests();
    const identity = await import("./groupConversationIdentityCache");
    identity.__resetGroupConversationIdentityCacheForTests();
    identity.clearGroupConversationIdentityCache();
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("preserves distinct joined_at through cache round-trip", async () => {
    const {
      setDmConversationParticipantsCache,
      getDmConversationParticipantsCache,
      participantsEntryToMemberRows,
    } = await import("./dmConversationParticipantsCache");
    const { deriveMemberPreviewFromMembers } = await import(
      "./groupConversationIdentityCache"
    );

    const members = [
      {
        user_id: "u-old",
        role: "admin",
        joined_at: "2024-01-01T00:00:00.000Z",
        display_name: "Old",
        username: "old",
        avatar_url: null,
      },
      {
        user_id: "u-new",
        role: "member",
        joined_at: "2025-08-01T00:00:00.000Z",
        display_name: "New",
        username: "new",
        avatar_url: null,
      },
    ];

    setDmConversationParticipantsCache("viewer-1", "conv-1", members);
    const entry = getDmConversationParticipantsCache("viewer-1", "conv-1");
    expect(entry?.members.map((m) => m.joined_at)).toEqual([
      "2024-01-01T00:00:00.000Z",
      "2025-08-01T00:00:00.000Z",
    ]);

    const rows = participantsEntryToMemberRows(entry!);
    expect(rows.map((m) => m.joined_at)).toEqual([
      "2024-01-01T00:00:00.000Z",
      "2025-08-01T00:00:00.000Z",
    ]);
    expect(rows[0].joined_at).not.toBe(rows[1].joined_at);
    expect(deriveMemberPreviewFromMembers(rows).map((m) => m.userId)).toEqual([
      "u-new",
      "u-old",
    ]);
  });

  it("Arch-5A.1: preserves Echo through toMeta round-trip", async () => {
    const {
      setDmConversationParticipantsCache,
      getDmConversationParticipantsCache,
      participantsEntryToMemberRows,
    } = await import("./dmConversationParticipantsCache");

    const ECHO = "preset:owl_11";
    const MANAGED =
      "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/avatar/face.webp";
    const GOOGLE =
      "https://lh3.googleusercontent.com/a/ACg8ocExample=s96-c";
    const LEGACY = "https://cdn.example.com/legacy-face.webp";

    setDmConversationParticipantsCache("viewer-1", "conv-echo", [
      {
        user_id: "u-photo",
        role: "member",
        joined_at: "2025-01-01T00:00:00.000Z",
        display_name: "Photo",
        username: "photo",
        avatar_url: MANAGED,
        echo_preset: ECHO,
      },
      {
        user_id: "u-echo",
        role: "member",
        joined_at: "2025-01-02T00:00:00.000Z",
        display_name: "Echo",
        username: "echo",
        avatar_url: null,
        echo_preset: ECHO,
      },
      {
        user_id: "u-legacy",
        role: "member",
        joined_at: "2025-01-03T00:00:00.000Z",
        display_name: "Legacy",
        username: "legacy",
        avatar_url: LEGACY,
        echo_preset: null,
      },
      {
        user_id: "u-google",
        role: "member",
        joined_at: "2025-01-04T00:00:00.000Z",
        display_name: "Google",
        username: "google",
        avatar_url: GOOGLE,
        echo_preset: ECHO,
      },
      {
        user_id: "u-omit",
        role: "member",
        joined_at: "2025-01-05T00:00:00.000Z",
        display_name: "Omit",
        username: "omit",
        avatar_url: null,
      },
    ]);

    const entry = getDmConversationParticipantsCache("viewer-1", "conv-echo");
    expect(entry?.members).toHaveLength(5);
    expect(entry?.members[0].user_id).toBe("u-photo");
    expect(entry?.members[0].echo_preset).toBe(ECHO);
    expect(entry?.members[1].echo_preset).toBe(ECHO);
    expect(entry?.members[2].echo_preset).toBeNull();
    expect(entry?.members[3].echo_preset).toBe(ECHO);
    expect(
      Object.prototype.hasOwnProperty.call(entry!.members[4], "echo_preset"),
    ).toBe(false);

    const rows = participantsEntryToMemberRows(entry!);
    expect(rows[0].echo_preset).toBe(ECHO);
    expect(rows[1].echo_preset).toBe(ECHO);
    expect(rows[2].echo_preset).toBeNull();
    expect(rows[3].echo_preset).toBe(ECHO);
    expect(Object.prototype.hasOwnProperty.call(rows[4], "echo_preset")).toBe(
      false,
    );

    // Managed / Echo / legacy / Google+Echo resolve to admissible faces.
    expect(setCachedAvatar).toHaveBeenCalledWith("u-photo", MANAGED);
    expect(setCachedAvatar).toHaveBeenCalledWith("u-echo", ECHO);
    expect(setCachedAvatar).toHaveBeenCalledWith("u-legacy", LEGACY);
    expect(setCachedAvatar).toHaveBeenCalledWith("u-google", ECHO);
  });

  it("Arch-5A.1: omitted Echo does not invent null on round-trip", async () => {
    const {
      setDmConversationParticipantsCache,
      participantsEntryToMemberRows,
      getDmConversationParticipantsCache,
    } = await import("./dmConversationParticipantsCache");

    setDmConversationParticipantsCache("viewer-1", "conv-omit", [
      {
        user_id: "u1",
        role: "admin",
        joined_at: "2025-01-01T00:00:00.000Z",
        display_name: "A",
        username: "a",
        avatar_url: null,
      },
    ]);
    const rows = participantsEntryToMemberRows(
      getDmConversationParticipantsCache("viewer-1", "conv-omit")!,
    );
    expect(Object.prototype.hasOwnProperty.call(rows[0], "echo_preset")).toBe(
      false,
    );
  });
});
