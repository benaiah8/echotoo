import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildGroupUpFcmPayload,
  GROUP_UP_REQUEST_ACCEPTED_PUSH_BODY,
  GROUP_UP_REQUEST_PUSH_BODY,
} from "../../supabase/functions/_shared/push/payloadBuilders";
import { NOTIFICATION_KINDS } from "./notifications/notificationKinds";
import { resolveNotificationRoute } from "./notifications/notificationRouteResolver";

const SQL = resolve(
  __dirname,
  "../../supabase/migrations/20261130120200_group_up_request_push.sql"
);
const OLD_PUSH = resolve(
  __dirname,
  "../../supabase/migrations/20261106120000_group_up_request_approval_push.sql"
);
const NOTE_MIG = resolve(
  __dirname,
  "../../supabase/migrations/20261115120000_group_up_request_note.sql"
);
const EDGE = resolve(
  __dirname,
  "../../supabase/functions/send-group-up-push/index.ts"
);
const REQUESTS_UI = resolve(
  __dirname,
  "../pages/messages/MessagesInboxPage.tsx"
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

describe("Group Up request push integration SQL", () => {
  const sql = readFileSync(SQL, "utf8").replace(/\r\n/g, "\n");
  const requestBody = functionBody(sql, "request_group_up");
  const acceptBody = functionBody(sql, "accept_group_up_request");
  const enqueueBody = functionBody(sql, "enqueue_group_up_push");
  const deliveryBody = functionBody(sql, "group_up_push_delivery_state");
  const claimBody = functionBody(sql, "claim_group_up_push_outbox_batch");
  const finishBody = functionBody(sql, "finish_group_up_push_outbox_row");

  it("preserves request_group_up(uuid, text) and optional notes", () => {
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.request_group_up(\n  p_opportunity_id uuid,\n  p_note text DEFAULT NULL"
    );
    expect(requestBody).toContain("note");
    expect(requestBody).toContain("Group Up request note is too long");
    expect(requestBody).toContain("v_note");
    expect(sql).not.toMatch(
      /DROP FUNCTION IF EXISTS public\.request_group_up\(uuid\);/
    );
  });

  it("enqueues organizer request push only after a new pending insert", () => {
    const insertAt = requestBody.indexOf(
      "INSERT INTO public.group_up_requests"
    );
    const createdAt = requestBody.indexOf("v_created := true");
    const enqueueAt = requestBody.indexOf(
      "PERFORM public.enqueue_group_up_push(v_req.id, 'request')"
    );
    const kickAt = requestBody.indexOf(
      "PERFORM public.kick_group_up_push_drain(v_req.id)"
    );
    expect(insertAt).toBeGreaterThan(0);
    expect(createdAt).toBeGreaterThan(insertAt);
    expect(enqueueAt).toBeGreaterThan(createdAt);
    expect(kickAt).toBeGreaterThan(enqueueAt);
    expect(requestBody.match(/enqueue_group_up_push/g)?.length).toBe(1);
  });

  it("does not enqueue for existing pending/accepted or race recovery", () => {
    const earlyReturn = requestBody.slice(
      requestBody.indexOf("IF v_req.status = 'pending' OR v_req.status = 'accepted'"),
      requestBody.indexOf("IF v_req.status = 'declined'")
    );
    expect(earlyReturn).toContain("RETURN jsonb_build_object");
    expect(earlyReturn).not.toContain("enqueue_group_up_push");

    const race = requestBody.slice(
      requestBody.indexOf("WHEN unique_violation THEN"),
      requestBody.indexOf("IF v_created THEN")
    );
    expect(race).toContain("v_created := false");
    expect(race).not.toContain("enqueue_group_up_push");
    expect(requestBody).toContain("Cannot request your own Group Up");
  });

  it("enqueues acceptance push only after membership is granted", () => {
    const grantTrue = acceptBody.indexOf("v_membership_granted := true");
    const enqueueAt = acceptBody.indexOf(
      "PERFORM public.enqueue_group_up_push(v_req.id, 'accepted')"
    );
    expect(grantTrue).toBeGreaterThan(0);
    expect(enqueueAt).toBeGreaterThan(grantTrue);
    expect(acceptBody).toContain("IF v_membership_granted THEN");
    expect(acceptBody.match(/enqueue_group_up_push/g)?.length).toBe(1);

    const alreadyAccepted = acceptBody.slice(
      acceptBody.indexOf("IF v_req.status = 'accepted'"),
      acceptBody.indexOf("IF v_req.status IN ('withdrawn'")
    );
    expect(alreadyAccepted).toContain("RETURN jsonb_build_object");
    expect(alreadyAccepted).not.toContain("enqueue_group_up_push");

    const unavailable = acceptBody.slice(
      acceptBody.indexOf("'group_unavailable'"),
      acceptBody.indexOf("PERFORM public._lock_group_conversation")
    );
    expect(unavailable).not.toContain("enqueue_group_up_push");
  });

  it("keeps outbox private, unique, and note-free", () => {
    expect(sql).toContain("UNIQUE (request_id, event_kind)");
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.group_up_push_outbox"
    );
    expect(sql).toContain("FROM PUBLIC, anon, authenticated");
    expect(enqueueBody).toContain("ON CONFLICT (request_id, event_kind) DO NOTHING");
    expect(enqueueBody).toContain("Someone wants to join your group.");
    expect(enqueueBody).toContain(
      "You''re in! Your Group Up request was accepted."
    );
    expect(enqueueBody).not.toContain("r.note");
    expect(enqueueBody).not.toContain("display_name");
    expect(sql).toContain("never includes request notes");
  });

  it("skips withdrawn/declined/stale before delivery and supports retry", () => {
    expect(deliveryBody).toContain("IF p_event_kind = 'request'");
    expect(deliveryBody).toContain("v_status = 'pending'");
    expect(deliveryBody).toContain("RETURN 'stale'");
    expect(deliveryBody).toContain("RETURN 'current'");
    expect(claimBody).toContain("FOR UPDATE SKIP LOCKED");
    expect(claimBody).toContain("interval '5 minutes'");
    expect(finishBody).toContain("'skipped_stale'");
    expect(finishBody).toContain("'pending'");
    expect(sql).toContain("flush-group-up-push-outbox");
    expect(sql).toContain("send-group-up-push");
  });

  it("does not reintroduce the outdated single-arg request RPC from the old migration", () => {
    const old = readFileSync(OLD_PUSH, "utf8");
    expect(old).toContain(
      "CREATE OR REPLACE FUNCTION public.request_group_up(p_opportunity_id uuid)"
    );
    expect(sql).toContain("p_note text DEFAULT NULL");
    expect(sql).toContain("Does NOT apply 20261106120000");

    const note = readFileSync(NOTE_MIG, "utf8");
    expect(note).toContain("Does NOT include group_up_request_approval_push");
  });

  it("leaves Requests tab UI and Edge Function contract unchanged", () => {
    const ui = readFileSync(REQUESTS_UI, "utf8");
    expect(ui).toContain("InboxRequestsSwitch");
    expect(ui).toContain("deriveRequestsAttention");
    const edge = readFileSync(EDGE, "utf8");
    expect(edge).toContain("claim_group_up_push_outbox_batch");
    expect(edge).toContain("group_up_push_delivery_state");
    expect(edge).toContain('event_kind: "request" | "accepted"');
  });
});

describe("Group Up push payload routing compatibility", () => {
  it("routes incoming request to Messages Requests", () => {
    const data = buildGroupUpFcmPayload({
      eventKind: "request",
      requestId: "req-1",
      opportunityId: "opp-1",
      body: GROUP_UP_REQUEST_PUSH_BODY,
    });
    expect(data.type).toBe("group_up_request");
    expect(JSON.stringify(data)).not.toMatch(/note|display_name|username/i);
    const route = resolveNotificationRoute(data);
    expect(route.supported).toBe(true);
    if (route.supported) {
      expect(route.kind).toBe(NOTIFICATION_KINDS.GROUP_UP_REQUEST);
      expect(route.path).toBe("/messages?tab=requests&requestId=req-1");
    }
  });

  it("routes acceptance to the group conversation", () => {
    const data = buildGroupUpFcmPayload({
      eventKind: "accepted",
      requestId: "req-1",
      opportunityId: "opp-1",
      conversationId: "conv-9",
      body: GROUP_UP_REQUEST_ACCEPTED_PUSH_BODY,
    });
    expect(data.type).toBe("group_up_request_accepted");
    const route = resolveNotificationRoute(data);
    expect(route.supported).toBe(true);
    if (route.supported) {
      expect(route.path).toBe("/messages/conv-9");
    }
  });
});
