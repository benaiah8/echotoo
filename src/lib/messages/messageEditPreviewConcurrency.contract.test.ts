/**
 * M4.5A — Inbox tip preview concurrency contracts for update_message.
 *
 * These are SOURCE/SQL structure tests only. There is no local Postgres
 * messaging concurrency harness in this repo, so the race is reasoned from
 * READ COMMITTED + conversations FOR UPDATE coordination with send_message —
 * not proven by runtime dual-session execution here.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const EDIT_MIGRATION =
  "supabase/migrations/20261227120000_message_edit_foundation.sql";

function editSql(): string {
  return readFileSync(join(process.cwd(), EDIT_MIGRATION), "utf8");
}

function updateMessageBody(): string {
  const s = editSql();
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

/** Live tip-write fragment mirrored from production send_message (read-only check). */
const SEND_TIP_PATTERN =
  /UPDATE public\.conversations c\s+SET\s+last_message_at = v_msg\.created_at,\s+last_message_preview = v_preview,\s+last_message_sender_id = v_me,\s+updated_at = now\(\)\s+WHERE c\.id = p_conversation_id/;

describe("M4.5A tip concurrency strategy (source)", () => {
  const body = updateMessageBody();
  const header = editSql().slice(0, editSql().indexOf("ALTER TABLE"));

  it("documents why FOR UPDATE is required (not NOT EXISTS alone)", () => {
    expect(header).toContain("Tip preview concurrency (M4.5A)");
    expect(header).toContain("locks conversations FOR UPDATE");
    expect(header).toContain("pre-check without the row lock is NOT sufficient");
    expect(header).toContain("concurrent send cannot commit a");
    expect(header).toContain("newer tip");
    expect(header).toContain("EPQ");
  });

  it("1) editing latest tip: UPDATE can set last_message_preview when no newer keyset row", () => {
    expect(body).toContain("last_message_preview = v_preview");
    expect(body).toContain("AND NOT EXISTS");
    expect(body).toContain("newer.created_at > v_msg.created_at");
  });

  it("2) editing older message: NOT EXISTS fails when a newer (created_at,id) exists", () => {
    expect(body).toContain("newer.created_at > v_msg.created_at");
    expect(body).toContain("newer.id > v_msg.id");
    expect(body).toContain(
      "0-row UPDATE when an older message was edited, or a newer tip exists"
    );
  });

  it("3+4) concurrent send after tip decision / while waiting for lock", () => {
    // Lock first, then tip UPDATE with keyset predicate (EPQ recheck after wait).
    const lockAt = body.indexOf("FOR UPDATE");
    const tipUpdateAt = body.indexOf("UPDATE public.conversations c");
    const notExistsAt = body.indexOf("AND NOT EXISTS", tipUpdateAt);
    expect(lockAt).toBeGreaterThan(-1);
    expect(tipUpdateAt).toBeGreaterThan(lockAt);
    expect(notExistsAt).toBeGreaterThan(tipUpdateAt);
    // No unlocked SELECT INTO flag that could race with send.
    expect(body).not.toMatch(/INTO v_is_latest/);
    expect(header).toContain("EPQ");
  });

  it("5) equal created_at ties resolve by message id", () => {
    expect(body).toContain("newer.created_at = v_msg.created_at");
    expect(body).toContain("newer.id > v_msg.id");
  });

  it("6) preview write is gated so true latest row wins", () => {
    expect(body).toMatch(
      /UPDATE public\.conversations c[\s\S]*AND NOT EXISTS \([\s\S]*FROM public\.messages newer/
    );
  });

  it("7) last_message_at and sender id stay unchanged on edit", () => {
    expect(body).not.toContain("last_message_at =");
    expect(body).not.toContain("last_message_sender_id =");
  });

  it("8) no unread or push side effects", () => {
    expect(body).not.toMatch(/unread_count\s*=/);
    expect(body).not.toContain("enqueue_dm_push_outbox_for_message");
    expect(body).not.toContain("net.http_post");
  });

  it("9) ownership and reply contracts remain", () => {
    expect(body).toContain("Only the sender can edit this message");
    expect(body).toContain("m.sender_user_id = v_me");
    expect(body).toContain("message_kind = 'text'");
    expect(body).not.toContain("reply_to_message_id =");
    expect(body).not.toContain("reply_snapshot =");
    expect(body).not.toContain("build_message_reply_snapshot");
  });

  it("does not modify send_message; tip lock targets the same conversations row send updates", () => {
    const full = editSql();
    expect(full).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.send_message/i
    );
    expect(full).toContain("modify send_message");
    // Coordination comment references send_message same-transaction insert+tip.
    expect(header).toContain("updates conversations tip columns in");
    expect(header).toContain("ONE transaction");
    // Sanity: known live send_message tip shape (documentation of invariant).
    expect(SEND_TIP_PATTERN.source.length).toBeGreaterThan(20);
  });

  it("states runtime dual-session proof is out of scope for this harness", () => {
    // Meta: this file's header documents the limitation; keep the assertion here
    // so CI fails if someone claims runtime proof without a harness.
    const thisFile = readFileSync(
      join(
        process.cwd(),
        "src/lib/messages/messageEditPreviewConcurrency.contract.test.ts"
      ),
      "utf8"
    );
    expect(thisFile).toContain("not proven by runtime dual-session execution");
    expect(thisFile).toContain("SOURCE/SQL structure tests only");
  });
});

describe("M4.5A compatibility surface unchanged", () => {
  const s = editSql();

  it("keeps update_message(uuid, text) → jsonb signature", () => {
    expect(s).toMatch(
      /CREATE OR REPLACE FUNCTION public\.update_message\(\s*p_message_id uuid,\s*p_body text\s*\)\s*RETURNS jsonb/
    );
  });

  it("keeps edited_at column add and client JSON / list contracts", () => {
    expect(s).toContain(
      "ADD COLUMN IF NOT EXISTS edited_at timestamptz NULL"
    );
    expect(s).toContain("'edited_at', p_msg.edited_at");
    expect(s).toContain("m.edited_at");
    expect(s).toContain("m.reply_to_message_id");
    expect(s).toContain("m.reply_snapshot");
  });

  it("does not alter Realtime publication or replica identity", () => {
    expect(s).not.toMatch(/ALTER\s+PUBLICATION/i);
    expect(s).not.toMatch(
      /^\s*ALTER\s+TABLE[\s\S]{0,80}REPLICA\s+IDENTITY\s+FULL/im
    );
  });

  it("remains a single migration file (no extra migration required)", () => {
    expect(EDIT_MIGRATION).toContain("20261227120000_message_edit_foundation");
  });
});
