/**
 * M3.2 — Reply-to-message database foundation (source/SQL contract).
 * Does NOT prove live database behavior; migration is local-only / not applied.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20261224120000_message_reply_foundation.sql";

function sql(): string {
  return readFileSync(join(process.cwd(), MIGRATION), "utf8");
}

function sendBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.send_message("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.send_message(uuid, text, uuid, uuid)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

function listBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.list_messages("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.list_messages(uuid, integer, timestamptz, uuid)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

function snapshotHelper(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.build_message_reply_snapshot("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.build_message_reply_snapshot"
  );
  return s.slice(start, end);
}

describe("M3.2 message reply foundation migration presence", () => {
  it("is a single new local migration file", () => {
    const names = readdirSync(join(process.cwd(), "supabase/migrations")).filter(
      (n) => n.includes("message_reply")
    );
    expect(names).toEqual(["20261224120000_message_reply_foundation.sql"]);
    expect(sql().length).toBeGreaterThan(1000);
  });
});

describe("M3.2 columns and constraints", () => {
  const s = sql();

  it("adds reply_to_message_id and reply_snapshot only", () => {
    expect(s).toContain("ADD COLUMN IF NOT EXISTS reply_to_message_id uuid NULL");
    expect(s).toContain("ADD COLUMN IF NOT EXISTS reply_snapshot jsonb NULL");
    expect(s).not.toMatch(/ADD COLUMN IF NOT EXISTS reference_/);
  });

  it("uses ON DELETE SET NULL FK to messages(id)", () => {
    expect(s).toContain("messages_reply_to_message_id_fkey");
    expect(s).toContain("REFERENCES public.messages (id)");
    expect(s).toContain("ON DELETE SET NULL");
  });

  it("does not change message_kind or reuse reference_* for replies", () => {
    expect(s).not.toMatch(
      /DROP\s+CONSTRAINT[\s\S]{0,40}messages_kind_shape_check/i
    );
    expect(s).not.toMatch(
      /ADD\s+CONSTRAINT[\s\S]{0,40}messages_kind_shape_check/i
    );
    expect(s).not.toMatch(/message_kind\s*=\s*'reply'/);
    expect(s).toContain("Does NOT reuse reference_*");
  });

  it("requires snapshot object when reply_to is set", () => {
    expect(s).toContain("messages_reply_to_requires_snapshot_check");
    expect(s).toContain("reply_to_message_id IS NULL");
    expect(s).toContain("jsonb_typeof(reply_snapshot) = 'object'");
  });

  it("does not add unnecessary reply indexes", () => {
    expect(s).not.toMatch(/CREATE INDEX[\s\S]{0,40}reply_to/i);
  });
});

describe("M3.2 send_message compatibility strategy", () => {
  const s = sql();
  const body = sendBody();

  it("drops the 3-arg identity before creating 4-arg with DEFAULT NULL", () => {
    expect(s).toContain(
      "DROP FUNCTION IF EXISTS public.send_message(uuid, text, uuid);"
    );
    expect(s).toContain("p_reply_to_message_id uuid DEFAULT NULL");
    const dropAt = s.indexOf(
      "DROP FUNCTION IF EXISTS public.send_message(uuid, text, uuid);"
    );
    const createAt = s.search(
      /CREATE OR REPLACE FUNCTION public\.send_message\(\s*p_conversation_id uuid,\s*p_body text,\s*p_client_message_id uuid,\s*p_reply_to_message_id uuid DEFAULT NULL/
    );
    expect(dropAt).toBeGreaterThan(-1);
    expect(createAt).toBeGreaterThan(dropAt);
  });

  it("preserves ordinary text send when reply id is null", () => {
    expect(body).toContain("IF v_reply_id IS NOT NULL THEN");
    expect(body).toContain("v_reply_id,");
    expect(body).toContain("v_reply_snapshot");
  });

  it("keeps client_message_id idempotency before reply validation", () => {
    const idempotent = body.indexOf(
      "Idempotent short-circuit before mutable gates"
    );
    const replyResolve = body.indexOf("Resolve reply target");
    expect(idempotent).toBeGreaterThan(-1);
    expect(replyResolve).toBeGreaterThan(idempotent);
    expect(body).toContain(
      "ON CONFLICT (conversation_id, sender_user_id, client_message_id) DO NOTHING"
    );
  });

  it("attributes sender from auth.uid() only", () => {
    expect(body).toContain("v_me uuid := auth.uid()");
    expect(body).toContain("v_me,");
    expect(body).not.toContain("p_sender");
  });

  it("rejects nonexistent, cross-conversation, and history-inaccessible targets", () => {
    expect(body).toContain("Reply target not found");
    expect(body).toContain(
      "Reply target must belong to the same conversation"
    );
    expect(body).toContain("Reply target not visible");
    expect(body).toContain("history_visible_after");
    expect(body).toContain(
      "v_reply_target.created_at < v_history_visible_after"
    );
  });

  it("preserves membership, access gates, notifications, and last-message updates", () => {
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("dm_direct_access_mode");
    expect(body).toContain("enqueue_dm_push_outbox_for_message");
    expect(body).toContain("last_message_preview = v_preview");
    expect(body).toContain("unread_count = m.unread_count + 1");
  });

  it("returns full client message shape including reply fields", () => {
    expect(body).toContain("public.dm_message_client_json(v_msg)");
    expect(s).toContain("'reply_to_message_id', p_msg.reply_to_message_id");
    expect(s).toContain("'reply_snapshot', p_msg.reply_snapshot");
    expect(s).toContain("'message_kind', p_msg.message_kind");
  });

  it("grants execute only to authenticated; search_path pinned", () => {
    expect(body).toContain("SET search_path TO public, pg_temp");
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.send_message\(uuid, text, uuid, uuid\)/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.send_message\(uuid, text, uuid, uuid\)\s+TO authenticated/
    );
  });
});

describe("M3.2 server-built snapshot", () => {
  const helper = snapshotHelper();
  const body = sendBody();

  it("builds snapshot in SQL and never accepts client snapshot args", () => {
    expect(helper).toContain("'v', 1");
    expect(helper).toContain("'message_id', p_target.id");
    expect(helper).toContain("'sender_user_id', p_target.sender_user_id");
    expect(helper).toContain("left(btrim(COALESCE(p_target.body, '')), 140)");
    expect(body).toContain(
      "v_reply_snapshot := public.build_message_reply_snapshot(v_reply_target)"
    );
    expect(sql()).not.toContain("p_reply_snapshot");
  });

  it("labels image and shared_post without storage paths", () => {
    expect(helper).toContain("WHEN 'image' THEN 'Photo'");
    expect(helper).toContain("WHEN 'shared_post' THEN 'Shared post'");
    expect(helper).not.toContain("object_path");
    expect(helper).not.toContain("signed");
    expect(helper).not.toContain("storage.objects");
  });

  it("revokes client execute on snapshot helper", () => {
    expect(sql()).toMatch(
      /REVOKE ALL ON FUNCTION public\.build_message_reply_snapshot\(public\.messages\)\s+FROM PUBLIC, anon, authenticated/
    );
  });
});

describe("M3.2 list_messages contract", () => {
  const list = listBody();

  it("returns reply metadata without parent joins", () => {
    expect(list).toContain("m.reply_to_message_id");
    expect(list).toContain("m.reply_snapshot");
    expect(list).not.toMatch(/JOIN\s+public\.messages\s+\w+\s+ON/i);
  });

  it("preserves keyset pagination, history visibility, and image expiry", () => {
    expect(list).toContain("history_visible_after");
    expect(list).toContain("p_before_created_at");
    expect(list).toContain("p_before_id");
    expect(list).toContain("image_expires_at");
    expect(list).toContain("image_expired_at");
    expect(list).toContain("ORDER BY m.created_at DESC, m.id DESC");
    expect(list).toContain("'has_more', v_has_more");
    expect(list).toContain("'next_cursor', v_next_cursor");
  });

  it("keeps existing typed fields", () => {
    expect(list).toContain("m.message_kind");
    expect(list).toContain("m.reference_type");
    expect(list).toContain("m.reference_id");
    expect(list).toContain("m.reference_snapshot");
  });
});

describe("M3.2 RLS / grants / typed cards", () => {
  const s = sql();

  it("does not broaden client table write grants or add INSERT policies", () => {
    expect(s).not.toMatch(
      /GRANT\s+(INSERT|UPDATE|DELETE|ALL)\b[\s\S]{0,60}ON TABLE public\.messages/i
    );
    expect(s).not.toMatch(/CREATE POLICY/i);
    expect(s).not.toContain("ENABLE ROW LEVEL SECURITY");
  });

  it("does not grant snapshot/client-json helpers to authenticated", () => {
    expect(s).toContain(
      "REVOKE ALL ON FUNCTION public.build_message_reply_snapshot(public.messages)"
    );
    expect(s).toContain(
      "REVOKE ALL ON FUNCTION public.dm_message_client_json(public.messages)"
    );
    expect(s).not.toMatch(
      /GRANT EXECUTE ON FUNCTION public\.build_message_reply_snapshot/
    );
  });

  it("documents local-only / no db push from divergent history", () => {
    expect(s).toContain("Do not apply via supabase db push");
    expect(s).toContain("Local migration only");
  });
});

describe("M3.2 ownership fence", () => {
  it("does not touch DirectMessagePage or non-messaging product surfaces", () => {
    const s = sql();
    expect(s).not.toContain("DirectMessagePage");
    expect(s).not.toContain("BottomDrawer");
    expect(s).not.toContain("interest_preferences");
    expect(s).not.toContain("get_feed_with_related_data");
  });
});
