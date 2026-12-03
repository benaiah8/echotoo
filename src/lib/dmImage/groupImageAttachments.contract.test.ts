/**
 * M5.2 — Group image attachments backend foundation (source/SQL contract).
 * Does NOT prove live database behavior; migration is local-only / not applied.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20261228120000_group_image_attachments_foundation.sql";
const PRIOR =
  "supabase/migrations/20261127120000_dm_image_messages.sql";

function sql(): string {
  return readFileSync(join(process.cwd(), MIGRATION), "utf8");
}

function priorSql(): string {
  return readFileSync(join(process.cwd(), PRIOR), "utf8");
}

function reserveBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.reserve_dm_image_upload("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.reserve_dm_image_upload(uuid, uuid)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

function commitBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.commit_dm_image_message("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.commit_dm_image_message(uuid, uuid, uuid, text, integer)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

describe("M5.2 migration presence", () => {
  it("is a single new local migration after edit foundation", () => {
    const names = readdirSync(join(process.cwd(), "supabase/migrations")).filter(
      (n) => n.includes("group_image")
    );
    expect(names).toEqual([
      "20261228120000_group_image_attachments_foundation.sql",
    ]);
    expect(MIGRATION > "supabase/migrations/20261227120000_").toBe(true);
    expect(sql().length).toBeGreaterThan(2000);
  });

  it("does not rewrite prior image migration or Edge contracts", () => {
    const s = sql();
    expect(s).not.toMatch(/^\s*CREATE TABLE/im);
    expect(s).not.toMatch(/^\s*INSERT INTO storage\.buckets/im);
    expect(s).not.toMatch(/^\s*CREATE POLICY/im);
    expect(s).not.toMatch(/^\s*ALTER TABLE public\.messages/im);
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.send_message/i
    );
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.update_message/i
    );
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.list_dm_image_sign_targets/i
    );
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.lookup_dm_image_reservation/i
    );
  });
});

describe("M5.2 reserve_dm_image_upload", () => {
  const body = reserveBody();

  it("1) preserves DM block + access mode + stranger caps", () => {
    expect(body).toContain("v_kind = 'direct'");
    expect(body).toContain("users_are_blocked_pair");
    expect(body).toContain("dm_direct_access_mode");
    expect(body).toContain("DM_DIRECT_ACCESS_DENIED");
    expect(body).toContain("DM_STRANGER_LIMIT_REACHED");
    expect(body).toContain("v_mode = 'request'");
  });

  it("2–3) active group member can reserve; non-group unsupported kinds still reject", () => {
    expect(body).toContain("v_kind = 'group'");
    expect(body).toContain("Group has been deleted");
    expect(body).toContain("DM_IMAGE_DIRECT_ONLY");
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("left_at IS NULL");
    expect(body).toContain("FOR UPDATE");
  });

  it("4–6) departed/dissolved rejected; pending limits preserved", () => {
    expect(body).toContain("v_dissolved_at IS NOT NULL");
    expect(body).toContain("DM_IMAGE_RESERVATION_LIMIT");
    expect(body).toContain("DM_IMAGE_RESERVATION_EXPIRED");
    expect(body).toContain("now() + interval '15 minutes'");
    expect(body).toContain(">= 3");
  });

  it("preserves signed-only path shape and no Storage grants", () => {
    expect(body).toContain("'r/' ||");
    expect(sql()).not.toMatch(/GRANT\s+.+\s+ON\s+TABLE\s+storage/i);
    expect(sql()).not.toMatch(/CREATE POLICY/i);
  });
});

describe("M5.2 commit_dm_image_message", () => {
  const body = commitBody();

  it("7–9) group commit path + membership/dissolved recheck", () => {
    expect(body).toContain("v_kind = 'group'");
    expect(body).toContain("Group has been deleted");
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("dm_image_require_service_role");
    expect(body).toContain("FOR UPDATE");
  });

  it("10–13) reservation mismatch/expiry/validation/idempotency preserved", () => {
    expect(body).toContain("DM_IMAGE_RESERVATION_EXPIRED");
    expect(body).toContain("DM_IMAGE_UNSUPPORTED_FORMAT");
    expect(body).toContain("DM_IMAGE_OBJECT_NOT_READY");
    expect(body).toContain("DM_IMAGE_CLIENT_ID_CONFLICT");
    expect(body).toContain("1572864");
    expect(body).toContain("dm_image_magic_format");
    expect(body).toContain(
      "ON CONFLICT (conversation_id, sender_user_id, client_message_id) DO NOTHING"
    );
    expect(body).toContain(
      "v_res.conversation_id IS DISTINCT FROM p_conversation_id"
    );
  });

  it("14–15) group push uses kind/title; DM push stays direct with NULL title", () => {
    expect(body).toContain("enqueue_dm_push_outbox_for_message");
    expect(body).toContain("v_kind,");
    expect(body).toContain(
      "CASE WHEN v_kind = 'group' THEN v_group_name ELSE NULL END"
    );
    // Must not hardcode push kind as direct-only anymore.
    expect(body).not.toMatch(
      /enqueue_dm_push_outbox_for_message\(\s*[\s\S]*?'Photo',\s*'direct',\s*NULL/
    );
  });

  it("16) unread/preview updates unchanged", () => {
    expect(body).toContain("last_message_preview = 'Photo'");
    expect(body).toContain("unread_count = m.unread_count + 1");
    expect(body).toContain("inbox_hidden_at = NULL");
    expect(body).toContain("last_message_at = v_msg.created_at");
  });

  it("keeps service_role-only EXECUTE; no path in return payload", () => {
    const s = sql();
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.commit_dm_image_message\(uuid, uuid, uuid, text, integer\)\s+FROM PUBLIC, anon, authenticated/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.commit_dm_image_message\(uuid, uuid, uuid, text, integer\)\s+TO service_role/
    );
    expect(body).not.toContain("'object_path'");
    expect(body).toContain("'message_kind', v_msg.message_kind");
  });
});

describe("M5.2 security and compatibility surface", () => {
  const s = sql();

  it("17) does not alter signing RPC (membership-based remains)", () => {
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.list_dm_image_sign_targets/i
    );
    const prior = priorSql();
    expect(prior).toContain("list_dm_image_sign_targets");
    expect(prior).toContain("history_visible_after");
    expect(prior).toContain("left_at IS NULL");
  });

  it("18–19) no new Storage grants; no path leakage helpers added", () => {
    expect(s).not.toMatch(/GRANT\s+.+\s+ON\s+storage/i);
    expect(s).not.toMatch(/GRANT\s+UPDATE\s+ON\s+TABLE\s+public\.messages/i);
    expect(s).not.toMatch(/GRANT\s+ALL\s+ON\s+FUNCTION/i);
    expect(s).not.toContain("TO PUBLIC");
  });

  it("20) Reply/Edit RPCs untouched", () => {
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.update_message/i
    );
    expect(s).not.toMatch(
      /CREATE OR REPLACE FUNCTION public\.send_message/i
    );
    expect(s).not.toMatch(/^\s*.*reply_snapshot\s*=/m);
    expect(s).not.toMatch(/^\s*.*edited_at\s*=/m);
  });

  it("preserves authenticated EXECUTE on reserve only", () => {
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.reserve_dm_image_upload\(uuid, uuid\)\s+FROM PUBLIC, anon/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.reserve_dm_image_upload\(uuid, uuid\)\s+TO authenticated/
    );
  });
});

describe("M5.2 runtime verification note", () => {
  it("documents that these are source contracts only", () => {
    const thisFile = readFileSync(
      join(process.cwd(), "src/lib/dmImage/groupImageAttachments.contract.test.ts"),
      "utf8"
    );
    expect(thisFile).toContain("Does NOT prove live database behavior");
    expect(thisFile).toContain("local-only / not applied");
  });
});
