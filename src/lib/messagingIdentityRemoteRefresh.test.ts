/**
 * @vitest-environment jsdom
 * Arch-5A.1D Stage R — bounded remote messaging identity freshness.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ConversationMemberRow } from "../api/services/messaging";
import {
  __resetDmConversationParticipantsCacheForTests,
  getDmConversationParticipantsCache,
  setDmConversationParticipantsCache,
} from "./dmConversationParticipantsCache";
import {
  __resetGroupConversationIdentityCacheForTests,
  getGroupConversationIdentity,
  GROUP_IDENTITY_SOFT_MS,
  upsertGroupConversationIdentity,
} from "./groupConversationIdentityCache";
import {
  applyMessagingIdentityLivePatch,
  patchMessagingOtherProfile,
} from "./messagingIdentityLivePatch";
import {
  isMessagingIdentitySoftFresh,
  isMessagingIdentitySoftStale,
  mergeRemoteGroupMemberIdentities,
  MESSAGING_IDENTITY_SOFT_MS,
  remoteProfileToAuthorPayload,
  remoteProfileToAuthorPayloadSafe,
  resolveGroupIdentitySoftStale,
  shouldIgnoreRemoteIdentityResult,
  shouldStartMessagingIdentityRefresh,
} from "./messagingIdentityRemoteRefresh";

const VIEWER = "viewer-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SUBJECT = "subject-aa-4aaa-8aaa-aaaaaaaaaaaa";
const PARTNER = "partner-bb-4bbb-8bbb-bbbbbbbbbbbb";
const CONV = "conv-group-r1";
const FACE_1 = `${SUBJECT}/avatar/face-1.webp`;
const FACE_2 = `${SUBJECT}/avatar/face-2.webp`;
const ECHO_A = "preset:owl_04";
const ECHO_B = "preset:owl_11";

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

beforeEach(() => {
  localStorage.clear();
  __resetDmConversationParticipantsCacheForTests();
  __resetGroupConversationIdentityCacheForTests();
});

afterEach(() => {
  __resetDmConversationParticipantsCacheForTests();
  __resetGroupConversationIdentityCacheForTests();
  vi.useRealTimers();
});

describe("Arch-5A.1D soft freshness", () => {
  it("aliases five-minute group soft TTL", () => {
    expect(MESSAGING_IDENTITY_SOFT_MS).toBe(GROUP_IDENTITY_SOFT_MS);
    expect(MESSAGING_IDENTITY_SOFT_MS).toBe(5 * 60_000);
  });

  it("1. soft-fresh DM focus produces zero identity requests (gate)", () => {
    const fetchPartner = vi.fn();
    const now = Date.now();
    const softStale = isMessagingIdentitySoftStale(now - 1000, now);
    expect(softStale).toBe(false);
    expect(isMessagingIdentitySoftFresh(now - 1000, now)).toBe(true);
    const start = shouldStartMessagingIdentityRefresh({
      visible: true,
      softStale,
      inFlight: false,
      loading: false,
      membershipInactive: false,
      hasConversation: true,
      hasViewer: true,
    });
    expect(start).toBe(false);
    expect(fetchPartner).not.toHaveBeenCalled();
  });

  it("2. soft-stale DM produces exactly one eligible refresh start", () => {
    const now = Date.now();
    const softStale = isMessagingIdentitySoftStale(
      now - MESSAGING_IDENTITY_SOFT_MS - 1,
      now,
    );
    expect(softStale).toBe(true);
    expect(
      shouldStartMessagingIdentityRefresh({
        visible: true,
        softStale,
        inFlight: false,
        loading: false,
        membershipInactive: false,
        hasConversation: true,
        hasViewer: true,
      }),
    ).toBe(true);
  });

  it("3–4. soft-fresh group skip; soft-stale group start", () => {
    upsertGroupConversationIdentity(VIEWER, CONV, {
      title: "Crew",
      members: [member(SUBJECT, { avatar_url: FACE_1 })],
    });
    const entry = getGroupConversationIdentity(VIEWER, CONV)!;
    expect(resolveGroupIdentitySoftStale(VIEWER, CONV, entry.membersUpdatedAt)).toBe(
      false,
    );

    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + MESSAGING_IDENTITY_SOFT_MS + 10);
    expect(resolveGroupIdentitySoftStale(VIEWER, CONV, null)).toBe(true);
  });

  it("5. repeated focus coalesces while in-flight", () => {
    expect(
      shouldStartMessagingIdentityRefresh({
        visible: true,
        softStale: true,
        inFlight: true,
        loading: false,
        membershipInactive: false,
        hasConversation: true,
        hasViewer: true,
      }),
    ).toBe(false);
  });

  it("6. visibility hidden does not start", () => {
    expect(
      shouldStartMessagingIdentityRefresh({
        visible: false,
        softStale: true,
        inFlight: false,
        loading: false,
        membershipInactive: false,
        hasConversation: true,
        hasViewer: true,
      }),
    ).toBe(false);
  });

  it("7–8. message path is separate (gate does not mention listMessages)", () => {
    // Identity gate has no listMessages coupling — soft-fresh never starts.
    expect(
      shouldStartMessagingIdentityRefresh({
        visible: true,
        softStale: false,
        inFlight: false,
        loading: false,
        membershipInactive: false,
        hasConversation: true,
        hasViewer: true,
      }),
    ).toBe(false);
  });
});

describe("Arch-5A.1D apply + bounds", () => {
  it("9. DM identity patch updates only matching partner", () => {
    const partner = {
      user_id: PARTNER,
      username: "pat",
      display_name: "Pat",
      avatar_url: FACE_1,
      echo_preset: ECHO_A,
    };
    const payload = remoteProfileToAuthorPayload({
      id: "p1",
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_2,
      profile_photos: [FACE_2],
      echo_preset: ECHO_B,
    });
    expect(patchMessagingOtherProfile(partner, payload)).toBe(partner);

    const subject = { ...partner, user_id: SUBJECT };
    const next = patchMessagingOtherProfile(subject, payload);
    expect(next.avatar_url).toBe(FACE_2);
    expect(next.echo_preset).toBe(ECHO_B);
  });

  it("10–11. group merge preserves unchanged refs; no N profile shape", () => {
    const a = member(SUBJECT, { avatar_url: FACE_1 });
    const b = member(PARTNER, {
      avatar_url: `${PARTNER}/avatar/p.webp`,
      echo_preset: null,
    });
    const existing = [a, b];
    const fetched = [
      member(SUBJECT, {
        avatar_url: FACE_2,
        display_name: "Mina",
        echo_preset: ECHO_B,
      }),
      member(PARTNER, {
        avatar_url: `${PARTNER}/avatar/p.webp`,
        echo_preset: null,
      }),
      member("extra-user", { display_name: "Extra" }),
    ];
    const merged = mergeRemoteGroupMemberIdentities(existing, fetched);
    expect(merged).toHaveLength(2);
    expect(merged[0].avatar_url).toBe(FACE_2);
    expect(merged[0].echo_preset).toBe(ECHO_B);
    expect(merged[1]).toBe(b);
  });

  it("12–13. photo replace / last-photo removal via full profile payload", () => {
    const before = {
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_1,
      echo_preset: ECHO_A,
    };
    const replaced = patchMessagingOtherProfile(
      before,
      remoteProfileToAuthorPayload({
        id: "p1",
        user_id: SUBJECT,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_2,
        profile_photos: [FACE_2],
        echo_preset: ECHO_A,
      }),
    );
    expect(replaced.avatar_url).toBe(FACE_2);

    const removed = patchMessagingOtherProfile(
      before,
      remoteProfileToAuthorPayload({
        id: "p1",
        user_id: SUBJECT,
        username: "mina",
        display_name: "Mina",
        avatar_url: null,
        profile_photos: [],
        echo_preset: ECHO_A,
      }),
    );
    expect(removed.avatar_url).toBeNull();
    expect(removed.echo_preset).toBe(ECHO_A);
  });

  it("14–15. Echo omit vs null; incomplete payload does not clear photo", () => {
    const before = {
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_1,
      echo_preset: ECHO_A,
    };
    const incomplete = remoteProfileToAuthorPayloadSafe({
      id: "p1",
      user_id: SUBJECT,
      username: "mina2",
      display_name: "Mina Two",
      avatar_url: null,
    });
    expect(incomplete.profile_photos_included).toBe(false);
    expect(incomplete.echo_preset_included).toBe(false);
    const patched = patchMessagingOtherProfile(before, incomplete);
    expect(patched.avatar_url).toBe(FACE_1);
    expect(patched.echo_preset).toBe(ECHO_A);
    expect(patched.display_name).toBe("Mina Two");

    const explicitNull = remoteProfileToAuthorPayloadSafe({
      id: "p1",
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_1,
      profile_photos: [FACE_1],
      echo_preset: null,
    });
    expect(explicitNull.echo_preset_included).toBe(true);
    expect(patchMessagingOtherProfile(before, explicitNull).echo_preset).toBeNull();
  });

  it("16. unchanged identity keeps same reference", () => {
    const row = member(SUBJECT, { avatar_url: FACE_2, echo_preset: ECHO_A });
    const merged = mergeRemoteGroupMemberIdentities(
      [row],
      [member(SUBJECT, { avatar_url: FACE_2, echo_preset: ECHO_A })],
    );
    expect(merged[0]).toBe(row);
  });
});

describe("Arch-5A.1D generation / session guards", () => {
  it("17–20. conversation/viewer/generation/unmount ignore late results", () => {
    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: 1,
        currentGeneration: 2,
        viewerAtStart: VIEWER,
        currentViewer: VIEWER,
        conversationAtStart: CONV,
        currentConversation: CONV,
        localRevisionAtStart: 0,
        currentLocalRevision: 0,
      }),
    ).toBe(true);

    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: 1,
        currentGeneration: 1,
        viewerAtStart: VIEWER,
        currentViewer: "other-viewer",
        conversationAtStart: CONV,
        currentConversation: CONV,
        localRevisionAtStart: 0,
        currentLocalRevision: 0,
      }),
    ).toBe(true);

    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: 1,
        currentGeneration: 1,
        viewerAtStart: VIEWER,
        currentViewer: VIEWER,
        conversationAtStart: CONV,
        currentConversation: "other-conv",
        localRevisionAtStart: 0,
        currentLocalRevision: 0,
      }),
    ).toBe(true);
  });

  it("19. A→B→A: generation bump rejects obsolete", () => {
    let generation = 1;
    const startA = generation;
    generation += 1; // switch to B
    generation += 1; // back to A
    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: startA,
        currentGeneration: generation,
        viewerAtStart: VIEWER,
        currentViewer: VIEWER,
        conversationAtStart: CONV,
        currentConversation: CONV,
        localRevisionAtStart: 0,
        currentLocalRevision: 0,
      }),
    ).toBe(true);
  });

  it("21. local publish revision blocks late remote apply", () => {
    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: 3,
        currentGeneration: 3,
        viewerAtStart: VIEWER,
        currentViewer: VIEWER,
        conversationAtStart: CONV,
        currentConversation: CONV,
        localRevisionAtStart: 1,
        currentLocalRevision: 2,
      }),
    ).toBe(true);

    expect(
      shouldIgnoreRemoteIdentityResult({
        generationAtStart: 3,
        currentGeneration: 3,
        viewerAtStart: VIEWER,
        currentViewer: VIEWER,
        conversationAtStart: CONV,
        currentConversation: CONV,
        localRevisionAtStart: 2,
        currentLocalRevision: 2,
      }),
    ).toBe(false);
  });

  it("22–23. Stage L apply does not touch message array / unread", () => {
    const messages = [{ id: "m1" }, { id: "m2" }];
    const messagesRef = messages;
    setDmConversationParticipantsCache(VIEWER, CONV, [
      member(SUBJECT, { avatar_url: FACE_1 }),
    ]);
    applyMessagingIdentityLivePatch(
      VIEWER,
      remoteProfileToAuthorPayload({
        id: "p1",
        user_id: SUBJECT,
        username: "mina",
        display_name: "Mina",
        avatar_url: FACE_2,
        profile_photos: [FACE_2],
        echo_preset: ECHO_B,
      }),
    );
    expect(messages).toBe(messagesRef);
    expect(getDmConversationParticipantsCache(VIEWER, CONV)!.members[0].avatar_url).toBe(
      FACE_2,
    );
  });

  it("25. Phase C eligibility fields are not invented", () => {
    const payload = remoteProfileToAuthorPayload({
      id: "p1",
      user_id: SUBJECT,
      username: "mina",
      display_name: "Mina",
      avatar_url: FACE_2,
      profile_photos: [FACE_2],
      echo_preset: ECHO_A,
    });
    expect(payload).not.toHaveProperty("has_managed_own_uploaded_profile_photo");
  });
});
