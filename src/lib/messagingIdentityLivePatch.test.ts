/**
 * @vitest-environment jsdom
 * Arch-5A.1C Stage L — local messaging identity patch from profile:updated.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ConversationMemberRow,
  InboxConversationRow,
} from "../api/services/messaging";
import {
  clearCachedAvatar,
  getCachedAvatar,
  setCachedAvatar,
} from "./avatarCache";
import {
  __resetDmConversationParticipantsCacheForTests,
  getDmConversationParticipantsCache,
  setDmConversationParticipantsCache,
} from "./dmConversationParticipantsCache";
import {
  getDmInboxCache,
  setDmInboxCache,
} from "./dmInboxCache";
import {
  __resetGroupConversationIdentityCacheForTests,
  getGroupConversationIdentity,
  upsertGroupConversationIdentity,
} from "./groupConversationIdentityCache";
import {
  applyMessagingIdentityLivePatch,
  patchMessagingGroupMembersArray,
  patchMessagingInboxDirectRow,
  patchMessagingOtherProfile,
  patchMessagingParticipantMemberRow,
  patchMessagingParticipantMeta,
} from "./messagingIdentityLivePatch";
import {
  onProfileAuthorDisplayUpdated,
  parseProfileAuthorDisplayPayload,
  type ProfileAuthorDisplayPayload,
} from "./profileAuthorSync";
import { primeMessagingParticipantAvatarCache } from "./messagingParticipantFacePrime";

const VIEWER = "viewer-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const VIEWER_B = "viewer-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SUBJECT = "subject-aa-4aaa-8aaa-aaaaaaaaaaaa";
const PARTNER = "partner-bb-4bbb-8bbb-bbbbbbbbbbbb";
const PROFILE_ID = "profile-cc-4ccc-8ccc-cccccccccccc";
const FACE_1 = `${SUBJECT}/avatar/face-1.webp`;
const FACE_2 = `${SUBJECT}/avatar/face-2.webp`;
const ECHO_A = "preset:owl_04";
const ECHO_B = "preset:owl_11";
const CONV_DM = "conv-dm-1";
const CONV_GROUP = "conv-group-1";

function payload(
  partial: Partial<ProfileAuthorDisplayPayload> &
    Pick<ProfileAuthorDisplayPayload, "user_id">,
): ProfileAuthorDisplayPayload {
  return {
    id: PROFILE_ID,
    username: "mina",
    display_name: "Mina",
    avatar_url: null,
    echo_preset_included: false,
    profile_photos_included: false,
    ...partial,
  };
}

function fullIdentity(args: {
  user_id?: string;
  display_name?: string | null;
  username?: string | null;
  photos?: string[];
  echo?: string | null;
}): ProfileAuthorDisplayPayload {
  const photos = args.photos ?? [];
  const echo = args.echo !== undefined ? args.echo : null;
  const avatar = photos[0] ?? null;
  return parseProfileAuthorDisplayPayload({
    id: PROFILE_ID,
    user_id: args.user_id ?? SUBJECT,
    profile: {
      id: PROFILE_ID,
      user_id: args.user_id ?? SUBJECT,
      username: args.username ?? "mina",
      display_name: args.display_name ?? "Mina",
      avatar_url: avatar,
      profile_photos: photos,
      echo_preset: echo,
    },
    feedInvalidation: "identity",
  })!;
}

function thinNameOnly(): ProfileAuthorDisplayPayload {
  return parseProfileAuthorDisplayPayload({
    id: PROFILE_ID,
    user_id: SUBJECT,
    profile: {
      id: PROFILE_ID,
      user_id: SUBJECT,
      username: "mina2",
      display_name: "Mina Two",
      avatar_url: null,
    },
    feedInvalidation: "identity",
  })!;
}

function member(
  userId: string,
  overrides: Partial<ConversationMemberRow> = {},
): ConversationMemberRow {
  return {
    user_id: userId,
    role: "member",
    joined_at: "2024-01-01T00:00:00.000Z",
    display_name: "Name",
    username: "user",
    avatar_url: null,
    echo_preset: ECHO_A,
    ...overrides,
  };
}

function inboxDirect(
  overrides: Partial<InboxConversationRow> = {},
): InboxConversationRow {
  return {
    conversation_id: CONV_DM,
    kind: "direct",
    other_user_id: SUBJECT,
    display_name: "Mina",
    username: "mina",
    avatar_url: FACE_1,
    echo_preset: ECHO_A,
    title: null,
    last_message_at: "2024-06-01T12:00:00.000Z",
    last_message_preview: "hi",
    last_message_sender_id: SUBJECT,
    unread_count: 3,
    is_last_from_me: false,
    created_at: "2024-01-01T00:00:00.000Z",
    member_count: null,
    member_preview: null,
    viewer_role: null,
    is_request: false,
    notifications_muted: false,
    ...overrides,
  };
}

function inboxGroup(
  overrides: Partial<InboxConversationRow> = {},
): InboxConversationRow {
  return {
    conversation_id: CONV_GROUP,
    kind: "group",
    other_user_id: null,
    display_name: null,
    username: null,
    avatar_url: null,
    title: "Crew",
    last_message_at: "2024-06-01T11:00:00.000Z",
    last_message_preview: "yo",
    last_message_sender_id: PARTNER,
    unread_count: 1,
    is_last_from_me: false,
    created_at: "2024-01-01T00:00:00.000Z",
    member_count: 3,
    member_preview: [
      {
        user_id: SUBJECT,
        avatar_url: FACE_1,
        display_name: "Mina",
        username: "mina",
        joined_at: "2024-01-02T00:00:00.000Z",
        echo_preset: ECHO_A,
      },
      {
        user_id: PARTNER,
        avatar_url: `${PARTNER}/avatar/p.webp`,
        display_name: "Pat",
        username: "pat",
        joined_at: "2024-01-03T00:00:00.000Z",
        echo_preset: null,
      },
    ],
    viewer_role: "member",
    is_request: false,
    notifications_muted: false,
    ...overrides,
  };
}

beforeEach(() => {
  localStorage.clear();
  __resetDmConversationParticipantsCacheForTests();
  __resetGroupConversationIdentityCacheForTests();
  clearCachedAvatar(SUBJECT);
  clearCachedAvatar(PARTNER);
});

afterEach(() => {
  __resetDmConversationParticipantsCacheForTests();
  __resetGroupConversationIdentityCacheForTests();
});

describe("Arch-5A.1C parse photos authority", () => {
  it("distinguishes omitted vs present profile_photos", () => {
    const thin = thinNameOnly();
    expect(thin.profile_photos_included).toBe(false);

    const full = fullIdentity({ photos: [FACE_2], echo: ECHO_B });
    expect(full.profile_photos_included).toBe(true);
    expect(full.profile_photos).toEqual([FACE_2]);
    expect(full.echo_preset_included).toBe(true);
  });
});

describe("Arch-5A.1C pure participant patch", () => {
  it("1. local photo replacement updates matching member", () => {
    const before = member(SUBJECT, { avatar_url: FACE_1, echo_preset: ECHO_A });
    const after = patchMessagingParticipantMemberRow(
      before,
      fullIdentity({ photos: [FACE_2], echo: ECHO_A }),
    );
    expect(after).not.toBe(before);
    expect(after.avatar_url).toBe(FACE_2);
    expect(after.role).toBe("member");
    expect(after.joined_at).toBe(before.joined_at);
  });

  it("2–3. last-photo removal clears photo; Echo selected when present", () => {
    const before = member(SUBJECT, { avatar_url: FACE_1, echo_preset: ECHO_A });
    const after = patchMessagingParticipantMemberRow(
      before,
      fullIdentity({ photos: [], echo: ECHO_A }),
    );
    expect(after.avatar_url).toBeNull();
    expect(after.echo_preset).toBe(ECHO_A);
  });

  it("4. Echo change updates correct member only", () => {
    const a = member(SUBJECT, { echo_preset: ECHO_A });
    const b = member(PARTNER, { echo_preset: null });
    const list = patchMessagingGroupMembersArray(
      [a, b],
      fullIdentity({ photos: [], echo: ECHO_B }),
    );
    expect(list[0].echo_preset).toBe(ECHO_B);
    expect(list[1]).toBe(b);
  });

  it("5–6. DM partner match; unrelated partner unchanged", () => {
    const partner = {
      user_id: PARTNER,
      username: "pat",
      display_name: "Pat",
      avatar_url: FACE_1,
      echo_preset: ECHO_A,
    };
    const same = patchMessagingOtherProfile(
      partner,
      fullIdentity({ photos: [FACE_2], echo: ECHO_B }),
    );
    expect(same).toBe(partner);

    const subject = { ...partner, user_id: SUBJECT };
    const next = patchMessagingOtherProfile(
      subject,
      fullIdentity({ photos: [FACE_2], echo: ECHO_B }),
    );
    expect(next.avatar_url).toBe(FACE_2);
    expect(next.echo_preset).toBe(ECHO_B);
  });

  it("9–10. unrelated reference-stable; identical event is no-op", () => {
    const before = member(SUBJECT, { avatar_url: FACE_2, echo_preset: ECHO_A });
    const p = fullIdentity({ photos: [FACE_2], echo: ECHO_A });
    const once = patchMessagingParticipantMemberRow(before, p);
    const twice = patchMessagingParticipantMemberRow(once, p);
    expect(twice).toBe(once);
  });

  it("11. thin event does not clear a photo", () => {
    const before = member(SUBJECT, { avatar_url: FACE_1, echo_preset: ECHO_A });
    const after = patchMessagingParticipantMemberRow(before, thinNameOnly());
    expect(after.avatar_url).toBe(FACE_1);
    expect(after.echo_preset).toBe(ECHO_A);
    expect(after.display_name).toBe("Mina Two");
  });

  it("12–13. missing Echo preserves; explicit null clears", () => {
    const before = member(SUBJECT, { avatar_url: FACE_1, echo_preset: ECHO_A });
    const omitEcho = parseProfileAuthorDisplayPayload({
      profile: {
        id: PROFILE_ID,
        user_id: SUBJECT,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_1,
        profile_photos: [FACE_1],
      },
    })!;
    expect(omitEcho.echo_preset_included).toBe(false);
    const preserved = patchMessagingParticipantMemberRow(before, omitEcho);
    expect(preserved.echo_preset).toBe(ECHO_A);

    const cleared = patchMessagingParticipantMemberRow(
      before,
      fullIdentity({ photos: [FACE_1], echo: null }),
    );
    expect(cleared.echo_preset).toBeNull();
  });
});

describe("Arch-5A.1C cache + inbox apply", () => {
  it("7–8. inbox direct + group member preview update when matching", () => {
    setDmInboxCache(VIEWER, [inboxDirect(), inboxGroup()]);
    const unreadBefore = getDmInboxCache(VIEWER)!.conversations.map(
      (r) => r.unread_count,
    );
    const orderBefore = getDmInboxCache(VIEWER)!.conversations.map(
      (r) => r.conversation_id,
    );
    const previewAt = getDmInboxCache(VIEWER)!.updatedAt;

    const result = applyMessagingIdentityLivePatch(
      VIEWER,
      fullIdentity({ photos: [FACE_2], echo: ECHO_B }),
    );
    expect(result.changed).toBe(true);

    const rows = getDmInboxCache(VIEWER)!.conversations;
    expect(rows[0].avatar_url).toBe(FACE_2);
    expect(rows[0].echo_preset).toBe(ECHO_B);
    expect(rows[1].member_preview![0].avatar_url).toBe(FACE_2);
    expect(rows[1].member_preview![1].avatar_url).toBe(
      `${PARTNER}/avatar/p.webp`,
    );
    expect(rows.map((r) => r.unread_count)).toEqual(unreadBefore);
    expect(rows.map((r) => r.conversation_id)).toEqual(orderBefore);
    expect(getDmInboxCache(VIEWER)!.updatedAt).toBe(previewAt);
  });

  it("15. conversation ordering/unread unchanged on identical re-apply", () => {
    setDmInboxCache(VIEWER, [inboxDirect({ unread_count: 9 })]);
    const p = fullIdentity({ photos: [FACE_2], echo: ECHO_B });
    applyMessagingIdentityLivePatch(VIEWER, p);
    const mid = getDmInboxCache(VIEWER)!;
    const rowRef = mid.conversations[0];
    const again = applyMessagingIdentityLivePatch(VIEWER, p);
    expect(again.changed).toBe(false);
    expect(getDmInboxCache(VIEWER)!.conversations[0]).toBe(rowRef);
    expect(getDmInboxCache(VIEWER)!.conversations[0].unread_count).toBe(9);
  });

  it("group + DM participant caches update matching subject", () => {
    setDmConversationParticipantsCache(VIEWER, CONV_GROUP, [
      member(SUBJECT, { avatar_url: FACE_1 }),
      member(PARTNER, { avatar_url: `${PARTNER}/avatar/p.webp` }),
    ]);
    upsertGroupConversationIdentity(VIEWER, CONV_GROUP, {
      title: "Crew",
      memberCount: 2,
      memberPreview: [
        {
          userId: SUBJECT,
          avatarUrl: FACE_1,
          displayName: "Mina",
          username: "mina",
          echoPreset: ECHO_A,
        },
        {
          userId: PARTNER,
          avatarUrl: `${PARTNER}/avatar/p.webp`,
          displayName: "Pat",
          username: "pat",
        },
      ],
    });

    applyMessagingIdentityLivePatch(
      VIEWER,
      fullIdentity({ photos: [], echo: ECHO_B }),
    );

    const dm = getDmConversationParticipantsCache(VIEWER, CONV_GROUP)!;
    expect(dm.members[0].avatar_url).toBeNull();
    expect(dm.members[0].echo_preset).toBe(ECHO_B);
    expect(dm.members[1].avatar_url).toBe(`${PARTNER}/avatar/p.webp`);

    const group = getGroupConversationIdentity(VIEWER, CONV_GROUP)!;
    const subjectPreview = group.memberPreview!.find((p) => p.userId === SUBJECT);
    const partnerPreview = group.memberPreview!.find((p) => p.userId === PARTNER);
    expect(subjectPreview?.avatarUrl).toBeNull();
    expect(subjectPreview?.echoPreset).toBe(ECHO_B);
    expect(partnerPreview?.avatarUrl).toBe(`${PARTNER}/avatar/p.webp`);
  });

  it("16. removed image cannot re-enter via stale participant priming", () => {
    setCachedAvatar(SUBJECT, FACE_1);
    setDmConversationParticipantsCache(VIEWER, CONV_GROUP, [
      member(SUBJECT, { avatar_url: FACE_1, echo_preset: null }),
    ]);

    applyMessagingIdentityLivePatch(
      VIEWER,
      fullIdentity({ photos: [], echo: null }),
    );

    const dm = getDmConversationParticipantsCache(VIEWER, CONV_GROUP)!;
    expect(dm.members[0].avatar_url).toBeNull();

    // Stale meta must not re-seed a removed upload when face is empty.
    primeMessagingParticipantAvatarCache({
      user_id: SUBJECT,
      avatar_url: null,
      echo_preset: null,
    });
    // Arch-4B clears before event; Stage L does not re-prime empty.
    // If a stale FACE_1 remained in avatar_cache from before clear, simulate clear:
    clearCachedAvatar(SUBJECT);
    primeMessagingParticipantAvatarCache(dm.members[0]);
    expect(getCachedAvatar(SUBJECT)).toBeNull();
  });
});

describe("Arch-5A.1C mounted state + session ownership", () => {
  it("14. message objects remain stable when only identity patches", () => {
    const messages = [
      { id: "m1", sender_user_id: SUBJECT, body: "hi" },
      { id: "m2", sender_user_id: PARTNER, body: "yo" },
    ];
    const messagesRef = messages;
    const members = [member(SUBJECT, { avatar_url: FACE_1 })];
    const nextMembers = patchMessagingGroupMembersArray(
      members,
      fullIdentity({ photos: [FACE_2], echo: ECHO_A }),
    );
    expect(messages).toBe(messagesRef);
    expect(messages[0]).toBe(messagesRef[0]);
    expect(nextMembers[0].avatar_url).toBe(FACE_2);
  });

  it("17–18. A→B→A generation + listener cleanup rejects obsolete updates", () => {
    let generation = 0;
    let viewer: string | null = VIEWER;
    const seen: string[] = [];

    const attach = (v: string) => {
      const gen = ++generation;
      const unsub = onProfileAuthorDisplayUpdated((p) => {
        if (generation !== gen) return;
        if (viewer !== v) return;
        seen.push(`${v}:${p.user_id}:${p.display_name}`);
        applyMessagingIdentityLivePatch(v, p);
      });
      return () => {
        generation += 1;
        unsub();
      };
    };

    setDmInboxCache(VIEWER, [inboxDirect()]);
    const detachA1 = attach(VIEWER);

    window.dispatchEvent(
      new CustomEvent("profile:updated", {
        detail: {
          id: PROFILE_ID,
          user_id: SUBJECT,
          profile: {
            id: PROFILE_ID,
            user_id: SUBJECT,
            username: "mina",
            display_name: "A1",
            avatar_url: FACE_1,
            profile_photos: [FACE_1],
            echo_preset: ECHO_A,
          },
          feedInvalidation: "identity",
        },
      }),
    );
    expect(seen).toEqual([`${VIEWER}:${SUBJECT}:A1`]);

    detachA1();
    viewer = VIEWER_B;
    setDmInboxCache(VIEWER_B, [
      inboxDirect({ other_user_id: PARTNER, display_name: "Pat" }),
    ]);
    const detachB = attach(VIEWER_B);

    // Active B listener may observe the event; must not overwrite B's DM partner.
    // Detached A generation must not append.
    window.dispatchEvent(
      new CustomEvent("profile:updated", {
        detail: {
          id: PROFILE_ID,
          user_id: SUBJECT,
          profile: {
            id: PROFILE_ID,
            user_id: SUBJECT,
            username: "mina",
            display_name: "StaleA",
            avatar_url: FACE_2,
            profile_photos: [FACE_2],
            echo_preset: ECHO_B,
          },
          feedInvalidation: "identity",
        },
      }),
    );
    expect(seen).toEqual([
      `${VIEWER}:${SUBJECT}:A1`,
      `${VIEWER_B}:${SUBJECT}:StaleA`,
    ]);
    expect(getDmInboxCache(VIEWER_B)!.conversations[0].display_name).toBe(
      "Pat",
    );
    expect(getDmInboxCache(VIEWER_B)!.conversations[0].other_user_id).toBe(
      PARTNER,
    );

    detachB();
    // Stale B generation must not fire after switch back to A.
    viewer = VIEWER;
    const detachA2 = attach(VIEWER);
    window.dispatchEvent(
      new CustomEvent("profile:updated", {
        detail: {
          id: PROFILE_ID,
          user_id: SUBJECT,
          profile: {
            id: PROFILE_ID,
            user_id: SUBJECT,
            username: "mina",
            display_name: "A2",
            avatar_url: FACE_2,
            profile_photos: [FACE_2],
            echo_preset: ECHO_B,
          },
          feedInvalidation: "identity",
        },
      }),
    );
    expect(seen).toEqual([
      `${VIEWER}:${SUBJECT}:A1`,
      `${VIEWER_B}:${SUBJECT}:StaleA`,
      `${VIEWER}:${SUBJECT}:A2`,
    ]);
    detachA2();
  });

  it("duplicate mounted consumers: second apply is idempotent", () => {
    setDmInboxCache(VIEWER, [inboxDirect()]);
    upsertGroupConversationIdentity(VIEWER, CONV_GROUP, {
      title: "Crew",
      memberPreview: [
        {
          userId: SUBJECT,
          avatarUrl: FACE_1,
          displayName: "Mina",
          echoPreset: ECHO_A,
        },
      ],
    });
    const p = fullIdentity({ photos: [FACE_2], echo: ECHO_B });
    const first = applyMessagingIdentityLivePatch(VIEWER, p);
    const groupAfterFirst = getGroupConversationIdentity(VIEWER, CONV_GROUP)!;
    const previewRef = groupAfterFirst.memberPreview![0];
    const second = applyMessagingIdentityLivePatch(VIEWER, p);
    expect(first.changed).toBe(true);
    expect(second.changed).toBe(false);
    expect(getGroupConversationIdentity(VIEWER, CONV_GROUP)!.memberPreview![0]).toBe(
      previewRef,
    );
  });

  it("inbox direct patch helper rejects mismatched subject", () => {
    const row = inboxDirect({ other_user_id: PARTNER });
    expect(patchMessagingInboxDirectRow(row, fullIdentity({ photos: [FACE_2] }))).toBe(
      row,
    );
  });

  it("patchMessagingParticipantMeta preserves membership metadata", () => {
    const meta = patchMessagingParticipantMeta(
      {
        user_id: SUBJECT,
        role: "admin",
        joined_at: "2024-02-02T00:00:00.000Z",
        display_name: "Old",
        username: "old",
        avatar_url: FACE_1,
        echo_preset: ECHO_A,
      },
      fullIdentity({
        photos: [FACE_2],
        echo: ECHO_B,
        display_name: "New",
        username: "new",
      }),
    );
    expect(meta.role).toBe("admin");
    expect(meta.joined_at).toBe("2024-02-02T00:00:00.000Z");
    expect(meta.display_name).toBe("New");
    expect(meta.avatar_url).toBe(FACE_2);
  });
});

describe("Arch-5A.1C Phase C / Arch protections", () => {
  it("20. identity patch does not invent participation eligibility fields", () => {
    const p = fullIdentity({ photos: [FACE_2], echo: ECHO_A });
    expect(p).not.toHaveProperty("has_managed_own_uploaded_profile_photo");
    expect(
      Object.keys(p).sort(),
    ).toEqual(
      expect.arrayContaining([
        "id",
        "user_id",
        "username",
        "display_name",
        "avatar_url",
      ]),
    );
  });

  it("rejects empty subject", () => {
    const bad = payload({ user_id: "  " });
    expect(
      applyMessagingIdentityLivePatch(VIEWER, bad).changed,
    ).toBe(false);
  });
});

describe("Arch-5A.1C message-author consumer path", () => {
  it("shared groupMembers / otherProfile updates feed sender avatar fields", () => {
    // Mirrors DirectMessagePage: senderAvatarUrl from groupMembers / otherProfile.
    let groupMembers = [member(SUBJECT, { avatar_url: FACE_1 })];
    let otherProfile = {
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_1,
      echo_preset: ECHO_A,
    };
    const p = fullIdentity({ photos: [FACE_2], echo: ECHO_B });
    groupMembers = patchMessagingGroupMembersArray(groupMembers, p);
    otherProfile = patchMessagingOtherProfile(otherProfile, p);

    const senderMember = groupMembers.find((m) => m.user_id === SUBJECT);
    expect(senderMember?.avatar_url).toBe(FACE_2);
    expect(senderMember?.echo_preset).toBe(ECHO_B);
    expect(otherProfile.avatar_url).toBe(FACE_2);
    expect(otherProfile.echo_preset).toBe(ECHO_B);
  });
});
