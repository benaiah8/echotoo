/**
 * M4.2 — Edit sent messages database foundation (source/SQL contract).
 * Does NOT prove live database behavior; migration is local-only / not applied.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20261227120000_message_edit_foundation.sql";

function sql(): string {
  return readFileSync(join(process.cwd(), MIGRATION), "utf8");
}

function updateBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.update_message("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.update_message(uuid, text)"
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

function clientJsonBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.dm_message_client_json("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.dm_message_client_json(public.messages)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

describe("M4.2 message edit foundation migration presence", () => {
  it("is a single new local migration file after reply foundation", () => {
    const names = readdirSync(join(process.cwd(), "supabase/migrations")).filter(
      (n) => n.includes("message_edit")
    );
    expect(names).toEqual(["20261227120000_message_edit_foundation.sql"]);
    expect(sql().length).toBeGreaterThan(1000);
    expect(MIGRATION > "supabase/migrations/20261224120000_").toBe(true);
  });
});

describe("M4.2 schema", () => {
  const s = sql();

  it("adds edited_at only (nullable timestamptz)", () => {
    expect(s).toContain(
      "ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL"
    );
    expect(s).not.toMatch(/ADD COLUMN IF NOT EXISTS reply_/);
    expect(s).not.toMatch(/CREATE TABLE/i);
    expect(s).not.toMatch(/CREATE INDEX/i);
  });

  it("does not rewrite identity or reply columns", () => {
    expect(s).not.toMatch(/DROP COLUMN/i);
    expect(s).not.toMatch(
      /SET\s+created_at\s*=/i
    );
    expect(s).not.toMatch(
      /SET\s+client_message_id\s*=/i
    );
    expect(s).not.toMatch(
      /SET\s+message_kind\s*=/i
    );
    expect(s).not.toMatch(
      /SET\s+reply_to_message_id\s*=/i
    );
    expect(s).not.toMatch(
      /SET\s+reply_snapshot\s*=/i
    );
  });
});

describe("M4.2 update_message ownership and access", () => {
  const body = updateBody();

  it("is SECURITY DEFINER with fixed search_path", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toMatch(/SET search_path TO public,\s*pg_temp/);
  });

  it("requires auth.uid() and sender ownership", () => {
    expect(body).toContain("auth.uid()");
    expect(body).toContain("Not authenticated");
    expect(body).toContain("Only the sender can edit this message");
    expect(body).toContain("v_msg.sender_user_id <> v_me");
  });

  it("requires active membership", () => {
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("cm.left_at IS NULL");
  });

  it("rejects dissolved groups", () => {
    expect(body).toContain("v_kind = 'group'");
    expect(body).toContain("v_dissolved_at IS NOT NULL");
    expect(body).toContain("Group has been deleted");
  });

  it("handles blocked and direct-denied access", () => {
    expect(body).toContain("users_are_blocked_pair");
    expect(body).toContain("Cannot message this user");
    expect(body).toContain("dm_direct_access_mode");
    expect(body).toContain("DM_DIRECT_ACCESS_DENIED");
    expect(body).toContain("v_mode = 'denied'");
  });

  it("only allows text messages", () => {
    expect(body).toContain("message_kind <> 'text'");
    expect(body).toContain("Only text messages can be edited");
    expect(body).toContain("m.message_kind = 'text'");
    expect(body).not.toMatch(/message_kind\s*=\s*'image'/);
    expect(body).not.toMatch(/message_kind\s*=\s*'shared_post'/);
    expect(body).not.toMatch(/message_kind\s*=\s*'match_context'/);
  });

  it("rejects empty/whitespace bodies with send_message normalization", () => {
    expect(body).toContain("btrim(COALESCE(p_body, ''))");
    expect(body).toContain("length(v_body) = 0");
    expect(body).toContain("Message body is empty");
  });

  it("uses atomic UPDATE that re-checks eligibility", () => {
    expect(body).toContain("UPDATE public.messages m");
    expect(body).toContain("body = v_body");
    expect(body).toContain("edited_at = now()");
    expect(body).toContain("m.sender_user_id = v_me");
    expect(body).toContain("Message is no longer editable");
    expect(body).not.toContain("INSERT INTO public.messages");
  });

  it("preserves reply metadata and does not touch child snapshots", () => {
    expect(body).not.toContain("reply_to_message_id =");
    expect(body).not.toContain("reply_snapshot =");
    expect(body).not.toContain("build_message_reply_snapshot");
    // No broad rewrite of other messages' snapshots
    expect(body).not.toMatch(
      /UPDATE\s+public\.messages[\s\S]{0,80}reply_snapshot/i
    );
  });

  it("sets edited_at and returns client JSON message", () => {
    expect(body).toContain("edited_at = now()");
    expect(body).toContain("public.dm_message_client_json(v_msg)");
    expect(body).toContain("'message'");
  });
});

describe("M4.2 / M4.5A conversation tip preview", () => {
  const body = updateBody();

  it("locks conversations FOR UPDATE before tip preview write", () => {
    const lockAt = body.indexOf("FOR UPDATE");
    const previewAt = body.indexOf("last_message_preview = v_preview");
    expect(lockAt).toBeGreaterThan(-1);
    expect(previewAt).toBeGreaterThan(lockAt);
    expect(body).toMatch(
      /FROM public\.conversations c\s+WHERE c\.id = v_msg\.conversation_id\s+FOR UPDATE/
    );
  });

  it("refreshes preview only via UPDATE WHERE keyset NOT EXISTS (incl. equal timestamps)", () => {
    expect(body).toContain("newer.created_at > v_msg.created_at");
    expect(body).toContain("newer.created_at = v_msg.created_at");
    expect(body).toContain("newer.id > v_msg.id");
    expect(body).toContain("last_message_preview = v_preview");
    expect(body).toContain("left(v_body, 200)");
    // Tip predicate must live on the conversations UPDATE, not an unlocked pre-check alone.
    const updateConversationsAt = body.indexOf(
      "UPDATE public.conversations c"
    );
    const notExistsAt = body.indexOf(
      "AND NOT EXISTS",
      updateConversationsAt
    );
    expect(updateConversationsAt).toBeGreaterThan(-1);
    expect(notExistsAt).toBeGreaterThan(updateConversationsAt);
    // No unlocked SELECT … INTO v_is_latest before the lock.
    expect(body).not.toContain("v_is_latest");
  });

  it("does not bump tip time, sender, unread, or push", () => {
    expect(body).not.toContain("last_message_at =");
    expect(body).not.toContain("last_message_sender_id =");
    expect(body).not.toMatch(/unread_count\s*=/);
    expect(body).not.toContain("enqueue_dm_push_outbox_for_message");
    expect(body).not.toContain("send-dm-push");
    expect(body).not.toContain("net.http_post");
    expect(body).toContain("does NOT touch unread_count or push outbox");
  });

  it("does not rely solely on last_message_at equality for tip detection", () => {
    expect(body).not.toMatch(
      /last_message_at\s*=\s*v_msg\.created_at/
    );
  });
});

describe("M4.2 read contracts", () => {
  it("dm_message_client_json includes edited_at with existing fields", () => {
    const j = clientJsonBody();
    expect(j).toContain("'edited_at', p_msg.edited_at");
    expect(j).toContain("'reply_to_message_id'");
    expect(j).toContain("'reply_snapshot'");
    expect(j).toContain("'created_at'");
    expect(j).toContain("'client_message_id'");
  });

  it("list_messages selects edited_at without dropping reply/image/history", () => {
    const l = listBody();
    expect(l).toContain("m.edited_at");
    expect(l).toContain("m.reply_to_message_id");
    expect(l).toContain("m.reply_snapshot");
    expect(l).toContain("image_expires_at");
    expect(l).toContain("history_visible_after");
    expect(l).toContain("LEFT JOIN public.dm_image_objects");
    // Still a single messages page query + image join (no per-message parent join)
    expect(l).not.toMatch(/JOIN\s+public\.messages\s+parent/i);
  });
});

describe("M4.2 security grants", () => {
  const s = sql();

  it("grants EXECUTE on update_message only to authenticated", () => {
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.update_message\(uuid, text\)\s+FROM PUBLIC, anon/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.update_message\(uuid, text\)\s+TO authenticated/
    );
  });

  it("does not grant direct UPDATE on messages to clients", () => {
    expect(s).not.toMatch(
      /GRANT\s+UPDATE\s+ON\s+(TABLE\s+)?public\.messages/i
    );
    expect(s).not.toMatch(
      /GRANT\s+ALL\s+ON\s+(TABLE\s+)?public\.messages/i
    );
    expect(s).not.toMatch(/CREATE POLICY[\s\S]{0,80}UPDATE/i);
  });

  it("keeps dm_message_client_json revoked from clients", () => {
    expect(s).toContain(
      "REVOKE ALL ON FUNCTION public.dm_message_client_json(public.messages)"
    );
    expect(s).toContain("FROM PUBLIC, anon, authenticated");
  });
});

describe("M4.2 Realtime compatibility review", () => {
  const s = sql();

  it("does not set REPLICA IDENTITY FULL; documents UPDATE filter rationale", () => {
    expect(s).not.toMatch(
      /^\s*ALTER\s+TABLE[\s\S]{0,80}REPLICA\s+IDENTITY\s+FULL/im
    );
    expect(s).toContain("replica identity = default (PK)");
    expect(s).toContain("UPDATE payloads include the full NEW row");
    expect(s).toContain("conversation_id");
    expect(s).toContain("is immutable on edit");
    expect(s).toContain("set REPLICA IDENTITY FULL (see Realtime note below)");
  });
});

describe("M4.2 preserves send/list grant surface", () => {
  const s = sql();

  it("re-grants list_messages to authenticated only", () => {
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.list_messages\(uuid, integer, timestamptz, uuid\)\s+FROM PUBLIC, anon/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.list_messages\(uuid, integer, timestamptz, uuid\)\s+TO authenticated/
    );
  });

  it("does not drop or replace send_message", () => {
    expect(s).not.toMatch(/DROP\s+FUNCTION[\s\S]{0,40}send_message/i);
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.send_message/i
    );
  });
});
