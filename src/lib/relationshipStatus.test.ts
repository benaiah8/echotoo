import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetFollowStatusCacheForTests,
  followStatusRevision,
  getCachedFollowStatus,
  setCachedFollowStatus,
} from "./followStatusCache";
import {
  activityNotificationCount,
  activityPageHasMore,
  latestActivityAttentionMs,
  mergeIncomingFollowRequests,
  outcomeForExistingFollow,
  persistedFollowUpdate,
  projectViewerRelationship,
} from "./relationshipStatus";

describe("relationship status", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
    });
    __resetFollowStatusCacheForTests();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("projects the follows row, including pending and declined", () => {
    expect(projectViewerRelationship("pending", false)).toBe("pending");
    expect(projectViewerRelationship("approved", false)).toBe("following");
    expect(projectViewerRelationship("approved", true)).toBe("friends");
    expect(projectViewerRelationship("declined", false)).toBe("declined");
    expect(projectViewerRelationship(null, false)).toBe("none");
  });

  it("does not treat a duplicate insert as a new pending or approved request", () => {
    expect(outcomeForExistingFollow("pending").status).toBe("pending");
    expect(outcomeForExistingFollow("approved").error).toBeNull();
    const declined = outcomeForExistingFollow("declined");
    expect(declined.error?.code).toBe("relationship_declined");
    expect(outcomeForExistingFollow(null).error?.code).toBe(
      "relationship_unconfirmed"
    );
  });

  it("accepts a newer approved read that matches the pending revision", () => {
    expect(setCachedFollowStatus("viewer", "later", "pending")).toBe(true);
    const seen = followStatusRevision("viewer", "later");
    expect(setCachedFollowStatus("viewer", "later", "following", seen)).toBe(
      true
    );
    expect(getCachedFollowStatus("viewer", "later")).toBe("following");
    expect(setCachedFollowStatus("viewer", "later", "pending", seen)).toBe(
      false
    );
    expect(getCachedFollowStatus("viewer", "later")).toBe("following");
  });

  it("does not treat a zero-row follow update as persisted", () => {
    expect(persistedFollowUpdate(null, "approved")).toBe(false);
    expect(persistedFollowUpdate([], "declined")).toBe(false);
    expect(persistedFollowUpdate([{ status: "pending" }], "approved")).toBe(
      false
    );
    expect(persistedFollowUpdate([{ status: "approved" }], "approved")).toBe(
      true
    );
  });

  it("does not let an older read replace a newer relationship", () => {
    expect(setCachedFollowStatus("viewer", "target", "pending")).toBe(true);
    const pendingSeen = followStatusRevision("viewer", "target");
    expect(setCachedFollowStatus("viewer", "target", "following")).toBe(true);
    expect(
      setCachedFollowStatus("viewer", "target", "pending", pendingSeen)
    ).toBe(false);
    expect(setCachedFollowStatus("viewer", "target", "pending")).toBe(false);
    expect(getCachedFollowStatus("viewer", "target")).toBe("following");

    const approvedSeen = followStatusRevision("viewer", "target");
    expect(setCachedFollowStatus("viewer", "target", "none")).toBe(true);
    expect(
      setCachedFollowStatus("viewer", "target", "following", approvedSeen)
    ).toBe(false);
    expect(setCachedFollowStatus("viewer", "target", "following")).toBe(false);
    expect(getCachedFollowStatus("viewer", "target")).toBe("none");
  });

  it("keeps activity paging and attention independent of relationship rows", () => {
    const notifications = Array.from({ length: 10 }, (_, index) => ({
      additional_data: { id: index },
    }));
    const withRequest = [
      { additional_data: { relationship_backed: true } },
      ...notifications,
    ];
    expect(activityPageHasMore(withRequest, 10)).toBe(true);
    expect(activityNotificationCount(withRequest)).toBe(10);
    expect(
      latestActivityAttentionMs(1_000, 2_000, false)
    ).toBe(2_000);
    expect(latestActivityAttentionMs(null, null, true)).toBe("unchanged");
    expect(latestActivityAttentionMs(1_000, null, true)).toBe(1_000);
  });

  it("keeps an incoming request when notification creation did not", () => {
    const merged = mergeIncomingFollowRequests(
      [
        {
          id: "note-1",
          user_id: "recipient-user",
          actor_id: "other",
          type: "like",
          entity_type: "post",
          entity_id: "post-1",
          additional_data: {},
          is_read: false,
          created_at: "2026-01-01T00:00:00.000Z",
          actor: null,
        },
      ],
      [
        {
          follower_id: "follower-profile",
          following_id: "recipient-profile",
          created_at: "2026-01-02T00:00:00.000Z",
          follower_user_id: "follower-user",
          username: "ada",
          display_name: "Ada",
          avatar_url: null,
        },
      ],
      "recipient-user"
    );
    expect(
      (merged[0].additional_data as { relationship_backed?: boolean })
        .relationship_backed
    ).toBe(true);
    expect(
      (merged[0].additional_data as { follow_request_status?: string })
        .follow_request_status
    ).toBe("pending");
    expect(merged).toHaveLength(2);
    const again = mergeIncomingFollowRequests(merged, [
      {
        follower_id: "follower-profile",
        following_id: "recipient-profile",
        created_at: "2026-01-02T00:00:00.000Z",
        follower_user_id: "follower-user",
        username: "ada",
        display_name: "Ada",
        avatar_url: null,
      },
    ], "recipient-user");
    expect(
      again.filter(
        (row) =>
          (row.additional_data as { follower_profile_id?: string })
            .follower_profile_id === "follower-profile"
      )
    ).toHaveLength(1);
  });

  it("records the source boundaries for batch failure and duplicate follows", () => {
    const follows = readFileSync(
      join(process.cwd(), "src/api/services/follows.ts"),
      "utf8"
    );
    const batch = follows.slice(
      follows.indexOf("export async function getBatchFollowStatuses"),
      follows.indexOf("export async function follow")
    );
    expect(batch).toContain("throw error");
    expect(batch).not.toContain("return {};\n  }");
    const duplicate = follows.slice(
      follows.indexOf('followError.code === "23505"'),
      follows.indexOf("return { error: followError }")
    );
    expect(duplicate).toContain("outcomeForExistingFollow");
    expect(duplicate).not.toContain("treating as success");
    const notice = follows.slice(
      follows.indexOf("async function finishFollowResolutionNotice"),
      follows.indexOf("export async function approveFollowRequest")
    );
    expect(notice).not.toContain("notification_settings");
    expect(follows).toContain("persistedFollowUpdate(updated, \"approved\")");
    const profile = readFileSync(
      join(process.cwd(), "src/pages/OtherProfilePage.tsx"),
      "utf8"
    );
    expect(profile).toContain("revalidate: true");
    const row = readFileSync(
      join(process.cwd(), "src/components/messages/IncomingFollowRequestRow.tsx"),
      "utf8"
    );
    expect(row).toContain('aria-label={pendingAction === "accept"');
    expect(row).toContain("Follow request");
    expect(row).not.toContain("Requested to follow you");
    expect(row).not.toContain("min-w-[6.5rem]");
    const followFn = follows.slice(
      follows.indexOf("export async function follow("),
      follows.indexOf("async function finishFollowResolutionNotice")
    );
    expect(followFn).not.toContain("follow_request_status");
  });
});
