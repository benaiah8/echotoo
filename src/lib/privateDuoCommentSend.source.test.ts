import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SQL = "supabase/migrations/20261229120000_private_duo_comment_send.sql";
const ACCESS =
  "supabase/migrations/20261231120000_private_duo_comment_access_correction.sql";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");
}

describe("private duo comment send", () => {
  const sql = read(SQL);
  const authEnd = sql.indexOf("INSERT INTO public.conversations");
  const beforeWrite = sql.slice(0, authEnd);
  const send = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.send_duo_comment"));

  it("authorizes an active unexpired Duo before any conversation write", () => {
    expect(beforeWrite).toContain("v_me uuid := auth.uid()");
    expect(beforeWrite).toContain("p2p_discover_enabled IS TRUE");
    expect(beforeWrite).toContain("o.status = 'active'");
    expect(beforeWrite).toContain("o.creator_id = p_recipient_user_id");
    expect(beforeWrite).toContain("o.discoverable_until > now()");
    expect(beforeWrite).toContain("people_source_is_eligible(p_source_post_id)");
    expect(beforeWrite).toContain("can_view_post_as(v_me, p_source_post_id)");
    expect(beforeWrite).toContain(
      "can_view_post_as(p_recipient_user_id, p_source_post_id)"
    );
    expect(beforeWrite).toContain("users_are_blocked_pair(v_me, p_recipient_user_id)");
    expect(beforeWrite).toContain("DUO_COMMENT_NOT_AVAILABLE");
    expect(beforeWrite).not.toContain("INSERT INTO public.conversations");
    expect(beforeWrite).not.toContain("INSERT INTO public.messages");
  });

  it("keeps the one-comment exception and does not grant ordinary access", () => {
    expect(send).toContain("DUO_COMMENT_ALREADY_SENT");
    expect(send).toContain("messages_duo_comment_per_post_uniq");
    expect(send).toContain("'origin', 'duo'");
    expect(send).toContain(
      "IF v_mode = 'denied' AND NOT COALESCE(v_recipient_private, false) THEN"
    );
    expect(send).toContain("RAISE EXCEPTION 'DM_DIRECT_ACCESS_DENIED'");
    expect(send).toContain("dm_direct_assert_can_send_new");
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.dm_direct_access_grants/i);
    expect(sql).not.toMatch(/INSERT\s+INTO\s+public\.social_opportunity_interests/i);
    expect(sql).not.toMatch(
      /CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\.(dm_direct_access_mode|get_or_create_direct_conversation|send_shared_post_message|send_message)\s*\(/i
    );
  });

  it("preserves Duo preview, unread count, and the existing push helper", () => {
    expect(send).toContain("v_push_preview := 'Sent you a Duo comment'");
    expect(send).toContain("Duo comment · ");
    expect(send).toContain("last_message_preview = v_inbox_preview");
    expect(send).toContain("unread_count = m.unread_count + 1");
    expect(send).toContain("enqueue_dm_push_outbox_for_message(");
    expect(send).toContain("send-dm-push");
    expect(send.indexOf("enqueue_dm_push_outbox_for_message(")).toBeGreaterThan(
      send.indexOf("v_inserted := true")
    );
  });

  it("returns only the same Duo send before rejecting a second comment", () => {
    const exact = send.indexOf("m.reference_id = p_source_post_id");
    const already = send.indexOf("RAISE EXCEPTION 'DUO_COMMENT_ALREADY_SENT'");
    expect(exact).toBeGreaterThan(-1);
    expect(already).toBeGreaterThan(exact);
    expect(send.slice(exact, already)).toContain("m.reference_snapshot->>'origin' = 'duo'");
    expect(send.slice(exact, already)).toContain("m.message_kind = 'shared_post'");
    expect(send.slice(exact, already)).toContain("'created', false");
    expect(send).toContain(
      "RAISE EXCEPTION 'client_message_id does not match this Duo comment'"
    );
    expect(send).not.toMatch(/SET\s+left_at\s*=\s*NULL/i);
    expect(send).toContain("cm.left_at IS NOT NULL");
  });

  it("rolls a duplicate back and grants execute only to authenticated", () => {
    expect(send).toContain("WHEN unique_violation THEN");
    expect(send).toContain("RAISE EXCEPTION 'DUO_COMMENT_ALREADY_SENT'");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path TO public, pg_temp");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.send_duo_comment(uuid, uuid, text, uuid)"
    );
    expect(sql).toContain("FROM PUBLIC, anon");
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.send_duo_comment(uuid, uuid, text, uuid)"
    );
    expect(sql).toContain("TO authenticated");
    expect(sql).not.toMatch(/GRANT\s+EXECUTE[\s\S]*TO\s+anon/i);
  });
});

describe("private duo comment access correction", () => {
  const mode = read(ACCESS);

  it("keeps Duo messages out of the in-flight request branch only", () => {
    const qualifying = mode.indexOf("INTO v_from_has_qualifying");
    const recipientQualifying = mode.indexOf("INTO v_to_has_qualifying");
    const inflight = mode.indexOf("INTO v_from_has_inflight");
    const mutual = mode.indexOf(
      "IF COALESCE(v_from_has_qualifying, false)\n       AND COALESCE(v_to_has_qualifying, false) THEN"
    );
    const inflightReturn = mode.indexOf(
      "AND COALESCE(v_from_has_inflight, false)\n     AND NOT COALESCE(v_to_has_qualifying, false) THEN"
    );
    expect(qualifying).toBeGreaterThan(-1);
    expect(recipientQualifying).toBeGreaterThan(qualifying);
    expect(inflight).toBeGreaterThan(recipientQualifying);
    expect(mutual).toBeGreaterThan(inflight);
    expect(inflightReturn).toBeGreaterThan(mutual);
    expect(mode.slice(qualifying, recipientQualifying)).not.toContain("origin");
    expect(mode.slice(recipientQualifying, inflight)).toContain(
      "COALESCE(m.reference_snapshot->>'origin', '') <> 'duo'"
    );
    expect(mode.slice(inflight, mutual)).not.toContain("<> 'duo'");
    expect(mode).toContain("RETURN 'full'");
    expect(mode).toContain("users_are_blocked_pair(p_from_user_id, p_to_user_id)");
    expect(mode).toContain("f.status = 'approved'");
    expect(mode).toContain("g.access_mode = 'full'");
    expect(mode).toContain("g.access_mode = 'request'");
    expect(mode).toContain("COALESCE(v_target_private, false) = false");
    expect(mode).toContain("REVOKE ALL ON FUNCTION public.dm_direct_access_mode(uuid, uuid, uuid)");
    expect(mode).not.toMatch(
      /GRANT\s+EXECUTE\s+ON\s+FUNCTION\s+public\.dm_direct_access_mode/i
    );
    expect(mode).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\.send_duo_comment/i);
  });
});
