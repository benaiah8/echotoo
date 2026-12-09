import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reconcileIncomingFollowRows } from "./incomingFollowRequests";

describe("incoming follow requests", () => {
  it("drops a resolved request from an older read and keeps a current one", () => {
    const server = [
      { followerId: "a", followingId: "me", createdAt: "2026-01-01T00:00:00.000Z" },
      { followerId: "b", followingId: "me", createdAt: "2026-01-02T00:00:00.000Z" },
    ];
    const hidden = new Set(["a"]);
    const stale = reconcileIncomingFollowRows(server, hidden, 1, 2);
    expect(stale.rows.map((row) => row.followerId)).toEqual(["b"]);
    expect(stale.hidden.has("a")).toBe(true);

    const current = reconcileIncomingFollowRows(
      [{ followerId: "b", followingId: "me", createdAt: "2026-01-02T00:00:00.000Z" }],
      hidden,
      2,
      2
    );
    expect(current.rows.map((row) => row.followerId)).toEqual(["b"]);
    expect(current.hidden.size).toBe(0);
  });

  it("does not treat a failed empty read as confirmed empty", () => {
    const kept = reconcileIncomingFollowRows([], new Set(["a"]), 1, 2);
    expect(kept.rows).toEqual([]);
    expect(kept.hidden.has("a")).toBe(false);
  });

  it("records that Activities no longer renders follow actions", () => {
    const item = readFileSync(
      join(process.cwd(), "src/components/notifications/FollowRequestNotificationItem.tsx"),
      "utf8"
    );
    expect(item).not.toContain("approveFollowRequest");
    expect(item).not.toContain("declineFollowRequest");
    expect(item).not.toContain("getFollowStatus");
    const list = readFileSync(
      join(process.cwd(), "src/components/notifications/NotificationList.tsx"),
      "utf8"
    );
    const load = list.slice(
      list.indexOf("const loadNotifications"),
      list.indexOf("const loadNotificationsRef")
    );
    expect(load).not.toContain("getBatchFollowStatuses");
    const requests = readFileSync(
      join(process.cwd(), "src/pages/messages/MessagesInboxPage.tsx"),
      "utf8"
    );
    expect(requests).toContain('type: "dm_request"');
    expect(requests).toContain('type: "open_plan_request_group"');
    expect(requests).toContain('type: "group_up_request_group"');
    expect(requests).toContain('type: "follow_request"');
  });
});
