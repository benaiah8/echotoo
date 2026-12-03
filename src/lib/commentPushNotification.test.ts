import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildPostRouteFcmPayload } from "../../supabase/functions/_shared/push/payloadBuilders";
import { inAppNotificationFromPushData } from "./notifications/inAppNotificationFromPushData";
import {
  NOTIFICATION_KIND_META,
  NOTIFICATION_KINDS,
} from "./notifications/notificationKinds";
import { resolveNotificationRoute } from "./notifications/notificationRouteResolver";

const SQL = resolve(
  __dirname,
  "../../supabase/migrations/20261130120100_comment_push_notifications.sql"
);
const OPEN_PLAN_PUSH = resolve(
  __dirname,
  "../../supabase/migrations/20260907120000_open_plan_request_push.sql"
);
const PREV_NOTIFY = resolve(
  __dirname,
  "../../supabase/migrations/20260831120000_comment_notification_post_type.sql"
);
const EDGE = resolve(
  __dirname,
  "../../supabase/functions/send-comment-push/index.ts"
);
const DM_PUSH = resolve(
  __dirname,
  "../../supabase/functions/send-dm-push/index.ts"
);
const RLS = resolve(
  __dirname,
  "../../supabase/migrations/20261129120100_comments_rls_command_policies.sql"
);

function functionBody(sql: string, name: string): string {
  const needle = `CREATE OR REPLACE FUNCTION public.${name}`;
  const start = sql.indexOf(needle);
  expect(start).toBeGreaterThanOrEqual(0);
  const next = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.",
    start + needle.length
  );
  return next === -1 ? sql.slice(start) : sql.slice(start, next);
}

describe("comment push SQL", () => {
  const sql = readFileSync(SQL, "utf8").replace(/\r\n/g, "\n");
  const notifyBody = functionBody(sql, "notify_comment");
  const eligibleBody = functionBody(sql, "comment_notify_recipient_eligible");
  const deliveryBody = functionBody(sql, "comment_push_delivery_state");
  const enqueueBody = functionBody(sql, "enqueue_comment_push");
  const claimBody = functionBody(sql, "claim_comment_push_outbox_batch");
  const finishBody = functionBody(sql, "finish_comment_push_outbox_row");

  it("notifies post author on top-level comments and excludes the commenter", () => {
    expect(notifyBody).toContain("post_author_id IS DISTINCT FROM NEW.author_id");
    expect(notifyBody).toContain("array_append(recipients, post_author_id)");
    expect(notifyBody).toContain("create_notification");
    expect(notifyBody).toContain("enqueue_comment_push");
    expect(notifyBody).toContain("Someone commented on your post.");
  });

  it("notifies post creator and parent author on replies with deduplication", () => {
    expect(notifyBody).toContain("NEW.parent_id IS NOT NULL");
    expect(notifyBody).toContain("parent_author_id");
    expect(notifyBody).toContain("NOT (parent_author_id = ANY (recipients))");
    expect(notifyBody).toContain("Someone replied to your comment.");
    expect(notifyBody).toContain("FOREACH recipient IN ARRAY recipients");
  });

  it("gates recipients on self, blocks, deleted profiles, and can_view_post_as", () => {
    expect(eligibleBody).toContain("p_recipient_user_id = p_actor_user_id");
    expect(eligibleBody).toContain("pr.deleted_at IS NULL");
    expect(eligibleBody).toContain("users_are_blocked_pair");
    expect(eligibleBody).toContain("can_view_post_as");
    expect(notifyBody).toContain("comment_notify_recipient_eligible");
    expect(enqueueBody).toContain("comment_notify_recipient_eligible");
  });

  it("marks soft-deleted comments and ineligible recipients stale before send", () => {
    expect(deliveryBody).toContain("COALESCE(c.is_deleted, false)");
    expect(deliveryBody).toContain("RETURN 'stale'");
    expect(deliveryBody).toContain("RETURN 'current'");
    expect(deliveryBody).toContain("comment_notify_recipient_eligible");
  });

  it("uses unique outbox key and open-plan style claim/finish retry", () => {
    expect(sql).toContain("UNIQUE (comment_id, recipient_user_id)");
    expect(enqueueBody).toContain(
      "ON CONFLICT (comment_id, recipient_user_id) DO NOTHING"
    );
    expect(claimBody).toContain("FOR UPDATE SKIP LOCKED");
    expect(claimBody).toContain("interval '5 minutes'");
    expect(finishBody).toContain("skipped_stale");
    expect(finishBody).toContain("'pending'");
    expect(sql).toContain("flush-comment-push-outbox");
    expect(sql).toContain("send-comment-push");
  });

  it("does not put raw comment content into push outbox body", () => {
    expect(enqueueBody).not.toContain("NEW.content");
    expect(notifyBody).toContain("LEFT(NEW.content, 100)");
    expect(notifyBody).toContain("'comment_text'");
    expect(sql).not.toContain("dm_push_outbox");
    expect(sql).not.toContain("send-dm-push");
  });

  it("does not modify comment RLS or unrelated open-plan enqueue", () => {
    const rls = readFileSync(RLS, "utf8");
    expect(sql).not.toContain("comments_insert_own_visible");
    expect(sql).not.toContain("DROP POLICY");
    expect(rls).not.toContain("comment_push_outbox");
    const openPlan = readFileSync(OPEN_PLAN_PUSH, "utf8");
    expect(openPlan).not.toContain("comment_push_outbox");
    const prev = readFileSync(PREV_NOTIFY, "utf8");
    expect(prev).toContain("No reply fan-out");
  });
});

describe("send-comment-push edge", () => {
  const edge = readFileSync(EDGE, "utf8");

  it("drains via claim/send/finish with activity_comment payload", () => {
    expect(edge).toContain('drain_outbox !== true');
    expect(edge).toContain("claim_comment_push_outbox_batch");
    expect(edge).toContain("finish_comment_push_outbox_row");
    expect(edge).toContain("comment_push_delivery_state");
    expect(edge).toContain('type: "activity_comment"');
    expect(edge).toContain("buildPostRouteFcmPayload");
    expect(edge).toContain("loadPushDeviceTargets");
    expect(edge).toContain("sendPushToDeviceTargets");
    expect(edge).toContain('androidDelivery: "notification_and_data"');
    expect(edge).toContain("skipped_stale");
    expect(edge).not.toContain("dm_push_outbox");
    expect(edge).not.toContain("send-dm-push");
  });

  it("leaves DM push sender unchanged", () => {
    const dm = readFileSync(DM_PUSH, "utf8");
    expect(dm).not.toContain("comment_push_outbox");
    expect(dm).not.toContain("activity_comment");
  });
});

describe("activity_comment payload and navigation", () => {
  it("builds FCM data with type, postId, postType, actorId", () => {
    const payload = buildPostRouteFcmPayload({
      type: "activity_comment",
      title: "New comment",
      body: "Someone commented on your post.",
      postId: "post-1",
      postType: "hangout",
      actorId: "actor-1",
    });
    expect(payload).toEqual({
      type: "activity_comment",
      title: "New comment",
      body: "Someone commented on your post.",
      postId: "post-1",
      postType: "hangout",
      actorId: "actor-1",
    });
  });

  it("marks ACTIVITY_COMMENT pushCapable and keeps scrollToComments routing", () => {
    expect(NOTIFICATION_KIND_META[NOTIFICATION_KINDS.ACTIVITY_COMMENT]).toEqual(
      {
        routable: true,
        pushCapable: true,
        bannerCapable: true,
      }
    );
    const route = resolveNotificationRoute({
      type: "activity_comment",
      postId: "post-1",
      postType: "hangout",
    });
    expect(route.supported).toBe(true);
    expect(route.kind).toBe(NOTIFICATION_KINDS.ACTIVITY_COMMENT);
    if (route.supported) {
      expect(route.scrollToComments).toBe(true);
      expect(route.path).toContain("post-1");
    }
  });

  it("keeps foreground banner wording compatible with inbox comment kind", () => {
    const banner = inAppNotificationFromPushData({
      type: "activity_comment",
      title: "New comment",
      body: "Someone commented on your post.",
      postId: "post-1",
      postType: "experience",
      actorId: "actor-1",
    });
    expect(banner?.kind).toBe(NOTIFICATION_KINDS.ACTIVITY_COMMENT);
    expect(banner?.title).toBe("New comment");
  });
});

function classifyCommentPushVerification(input: {
  rpcError: boolean;
  state: string | null;
}): "send" | "stale" | "retry" {
  if (input.rpcError) return "retry";
  if (input.state === "current") return "send";
  if (input.state === "stale") return "stale";
  return "retry";
}

describe("comment push freshness classification", () => {
  it("sends current, skips stale, retries RPC errors", () => {
    expect(
      classifyCommentPushVerification({ rpcError: false, state: "current" })
    ).toBe("send");
    expect(
      classifyCommentPushVerification({ rpcError: false, state: "stale" })
    ).toBe("stale");
    expect(
      classifyCommentPushVerification({ rpcError: true, state: null })
    ).toBe("retry");
  });
});
