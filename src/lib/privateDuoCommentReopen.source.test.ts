import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const SQL = "supabase/migrations/20270102120000_private_duo_comment_reopen.sql";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");
}

describe("private duo comment reopen", () => {
  const sql = read(SQL);
  const lookup = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION public.get_my_duo_comment"));

  it("returns the caller's own comment only after the existing gates", () => {
    const sent = lookup.indexOf("'status', 'sent'");
    const privateBranch = lookup.indexOf("v_private_denied := true");
    expect(lookup.indexOf("users_are_blocked_pair(v_me, p_other_user_id)")).toBeGreaterThan(-1);
    expect(lookup.indexOf("mem.left_at IS NULL")).toBeLessThan(privateBranch);
    expect(privateBranch).toBeLessThan(sent);
    expect(lookup.slice(lookup.indexOf("v_mode IS DISTINCT FROM 'full'"), privateBranch)).toContain(
      "pr.deleted_at IS NULL"
    );
    expect(lookup.slice(lookup.indexOf("v_mode IS DISTINCT FROM 'full'"), privateBranch)).toContain(
      "COALESCE(pr.is_private, false)"
    );
    expect(lookup.slice(lookup.indexOf("v_mode IS DISTINCT FROM 'full'"), privateBranch)).toContain(
      "can_view_post_as(v_me, p_post_id)"
    );
    expect(lookup).toContain("msg.sender_user_id = v_me");
    expect(lookup).toContain("msg.reference_id = p_post_id");
    expect(lookup).toContain("msg.reference_snapshot->>'origin' = 'duo'");
    expect(lookup).toContain("c.direct_user_low = v_low");
    expect(lookup).toContain("c.direct_user_high = v_high");
  });

  it("keeps the sent, absent, and unavailable response shape", () => {
    expect(lookup).toContain("'status', 'sent'");
    expect(lookup).toContain("'status', 'absent'");
    expect(lookup).toContain("'status', 'unavailable'");
    expect(lookup).toContain("'body', v_msg.body");
    expect(lookup).toContain("'id', v_msg.id");
    expect(lookup).toContain("'created_at', v_msg.created_at");
    expect(lookup).toContain("'conversation_id', v_msg.conversation_id");
    expect(lookup).toContain("'reference_id', v_msg.reference_id");
    expect(lookup).toContain("IF v_private_denied THEN");
    expect(lookup.indexOf("IF v_private_denied THEN")).toBeLessThan(
      lookup.lastIndexOf("'status', 'absent'")
    );
  });

  it("does not write access or replace the send and mode functions", () => {
    expect(lookup).toContain("STABLE");
    expect(lookup).toContain("SECURITY DEFINER");
    expect(lookup).toContain("SET search_path TO public, pg_temp");
    expect(lookup).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
    expect(lookup).not.toMatch(/SET\s+left_at\s*=\s*NULL/i);
    expect(sql).not.toMatch(
      /CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\.(dm_direct_access_mode|send_duo_comment|send_message|send_shared_post_message)\s*\(/i
    );
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.get_my_duo_comment(uuid, uuid)"
    );
    expect(sql).toContain("FROM PUBLIC, anon");
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.get_my_duo_comment(uuid, uuid)"
    );
    expect(sql).toContain("TO authenticated");
    expect(sql).not.toMatch(/GRANT\s+EXECUTE[\s\S]*TO\s+anon/i);
  });
});
