/**
 * M6.5B.3 — Bounded pin-window lookup (source/SQL contract).
 * Does NOT prove live database behavior; migration is local-only / not applied.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const MIGRATION =
  "supabase/migrations/20270101120000_group_message_pin_window_lookup.sql";

function sql(): string {
  return readFileSync(join(process.cwd(), MIGRATION), "utf8");
}

function fnBody(): string {
  const s = sql();
  const start = s.indexOf(
    "CREATE OR REPLACE FUNCTION public.get_conversation_message_window("
  );
  const end = s.indexOf(
    "COMMENT ON FUNCTION public.get_conversation_message_window(uuid, uuid, integer, integer)"
  );
  expect(start).toBeGreaterThan(-1);
  expect(end).toBeGreaterThan(start);
  return s.slice(start, end);
}

describe("M6.5B.3 migration presence", () => {
  it("is a single additive migration after pins foundation", () => {
    const names = readdirSync(join(process.cwd(), "supabase/migrations")).filter(
      (n) => n.includes("pin_window")
    );
    expect(names).toEqual([
      "20270101120000_group_message_pin_window_lookup.sql",
    ]);
    expect(MIGRATION > "supabase/migrations/20261230120000_").toBe(true);
    expect(sql().length).toBeGreaterThan(2000);
  });

  it("21) does not rewrite existing messaging RPCs", () => {
    const s = sql();
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.send_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.update_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.list_messages/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.pin_group_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.unpin_group_message/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.list_group_message_pins/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.reserve_dm_image_upload/i
    );
    expect(s).not.toMatch(
      /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+public\.commit_dm_image_message/i
    );
  });
});

describe("M6.5B.3 get_conversation_message_window auth and pin rules", () => {
  const body = fnBody();

  it("1/3) active member; dissolved rejected; group only", () => {
    expect(body).toContain("SECURITY DEFINER");
    expect(body).toMatch(/SET search_path TO public,\s*pg_temp/);
    expect(body).toContain("auth.uid()");
    expect(body).toContain("Not authenticated");
    expect(body).toContain("m.left_at IS NULL");
    expect(body).toContain("Not a member of this conversation");
    expect(body).toContain("Group has been deleted");
    expect(body).toContain("v_kind <> 'group'");
  });

  it("2) former member rejected via left_at", () => {
    expect(body).toContain("AND m.left_at IS NULL");
  });

  it("4) cross-conversation target rejected", () => {
    expect(body).toContain("m.conversation_id = p_conversation_id");
    expect(body).toContain("m.id = p_message_id");
  });

  it("5) history cutoff enforced on target and neighbors", () => {
    expect(body).toContain("history_visible_after");
    expect(body).toContain("m.created_at >= v_history_visible_after");
    expect(body).toContain("v_target.created_at < v_history_visible_after");
    expect(body).toContain("'not_visible'");
  });

  it("12) removed pin handled safely (available=false)", () => {
    expect(body).toContain("conversation_message_pins");
    expect(body).toContain("'pin_unavailable'");
    expect(body).toContain("'available', false");
  });

  it("11) missing/deleted message unavailable", () => {
    expect(body).toContain("'message_unavailable'");
  });
});

describe("M6.5B.3 window bounds and ordering", () => {
  const body = fnBody();

  it("6) target included exactly once via jsonb_build_array", () => {
    expect(body).toContain("jsonb_build_array(v_target_json)");
    expect(body).toMatch(
      /v_older[\s\S]{0,80}\|\|[\s\S]{0,40}jsonb_build_array\(v_target_json\)[\s\S]{0,40}\|\|/
    );
  });

  it("7/9/10) older/newer bounded; invalid/excessive limits rejected", () => {
    expect(body).toContain("Invalid window limit");
    expect(body).toContain("Window limit too large");
    expect(body).toContain("p_before_limit > 30");
    expect(body).toContain("p_after_limit > 30");
    expect(body).toContain("p_before_limit < 0");
    expect(body).toContain("LIMIT v_older_fetch");
    expect(body).toContain("LIMIT v_newer_fetch");
    expect(body).toContain("v_before + 1");
    expect(body).toContain("v_after + 1");
  });

  it("8) equal timestamps ordered by id keyset", () => {
    expect(body).toContain("m.created_at = v_target.created_at");
    expect(body).toContain("m.id < v_target.id");
    expect(body).toContain("m.id > v_target.id");
    expect(body).toContain("ORDER BY m.created_at DESC, m.id DESC");
    expect(body).toContain("ORDER BY m.created_at ASC, m.id ASC");
  });

  it("uses keyset not OFFSET", () => {
    expect(body).not.toMatch(/\bOFFSET\b/i);
  });
});

describe("M6.5B.3 JSON compatibility and privacy", () => {
  const body = fnBody();

  it("13–17) list_messages field set preserved", () => {
    for (const field of [
      "m.id",
      "m.conversation_id",
      "m.sender_user_id",
      "m.body",
      "m.client_message_id",
      "m.created_at",
      "m.edited_at",
      "m.message_kind",
      "m.reference_type",
      "m.reference_id",
      "m.reference_snapshot",
      "m.reply_to_message_id",
      "m.reply_snapshot",
      "image_expires_at",
      "image_expired_at",
    ]) {
      expect(body).toContain(field);
    }
  });

  it("18) no private Storage paths in return shape", () => {
    expect(body).toContain("LEFT JOIN public.dm_image_objects");
    expect(body).not.toMatch(/img\.object_path|AS object_path/i);
    expect(body).not.toMatch(/\bsigned_url\b/i);
  });

  it("19–20) grants and no unread/push", () => {
    const s = sql();
    expect(s).toMatch(
      /REVOKE ALL ON FUNCTION public\.get_conversation_message_window\(uuid, uuid, integer, integer\)\s+FROM PUBLIC, anon/
    );
    expect(s).toMatch(
      /GRANT EXECUTE ON FUNCTION public\.get_conversation_message_window\(uuid, uuid, integer, integer\)\s+TO authenticated/
    );
    expect(s).not.toMatch(
      /GRANT\s+(INSERT|UPDATE|DELETE|ALL)\s+ON\s+(TABLE\s+)?public\.(messages|conversation_message_pins)/i
    );
    expect(body).not.toMatch(/unread_count\s*=/);
    expect(body).not.toContain("enqueue_dm_push_outbox_for_message");
    expect(body).toContain("does NOT touch unread_count or push outbox");
  });

  it("documents index reuse and pin requirement", () => {
    const s = sql();
    expect(s).toContain("messages_conversation_created_id_desc_idx");
    expect(s).toContain("Target MUST still exist in conversation_message_pins");
  });
});
