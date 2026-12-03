import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SQL = "supabase/migrations/20261226120000_report_reviewer_management.sql";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8").replace(/\r\n/g, "\n");
}

function body(sql: string, signature: string): string {
  const marker = `FUNCTION public.${signature}`;
  const start = sql.indexOf(marker);
  expect(start, signature).toBeGreaterThan(-1);
  const next = sql.indexOf("\nCREATE ", start + marker.length);
  const end = next === -1 ? sql.length : next;
  return sql.slice(start, end);
}

describe("report reviewer management migration", () => {
  const sql = read(SQL);

  it("adds the manager flag without promoting a row or replacing the reviewer helper", () => {
    expect(sql).toContain(
      "ADD COLUMN can_manage_reviewers boolean NOT NULL DEFAULT false"
    );
    expect(sql).not.toMatch(/^\s*UPDATE\b/im);
    expect(sql).not.toMatch(/CREATE\s+(OR\s+REPLACE\s+)?FUNCTION\s+public\.is_report_reviewer\s*\(/i);
    expect(sql).not.toMatch(/DROP\s+FUNCTION\s+public\.is_report_reviewer/i);
    expect(sql).not.toMatch(/DROP\s+CONSTRAINT\s+report_reviewers_user_id_fkey/i);
    expect(sql).not.toMatch(/ALTER\s+COLUMN\s+user_id/i);
    expect(sql).not.toMatch(/DROP\s+COLUMN\s+created_at/i);
  });

  it("keeps direct client writes closed on both tables", () => {
    expect(sql).not.toMatch(
      /GRANT\s+[^;]*\b(INSERT|UPDATE|DELETE|TRUNCATE)\b[^;]*ON\s+TABLE\s+public\.report_reviewers/i
    );
    expect(sql).not.toMatch(
      /GRANT\s+[^;]*ON\s+TABLE\s+public\.report_reviewers/i
    );
    expect(sql).toContain(
      "REVOKE ALL ON TABLE public.report_reviewer_audit FROM PUBLIC, anon, authenticated"
    );
    expect(sql).toContain("ENABLE ROW LEVEL SECURITY");
    expect(sql).not.toMatch(/GRANT\s+[^;]*ON\s+TABLE\s+public\.report_reviewer_audit/i);
    expect(sql).not.toMatch(/\bauth\.users\b/);
    expect(sql.toLowerCase()).not.toContain("email");
  });

  it("defines a zero-argument manager helper and revokes public execution", () => {
    const helper = body(sql, "is_report_reviewer_manager()");
    expect(helper).toContain("SECURITY DEFINER");
    expect(helper).toContain("SET search_path TO public, pg_temp");
    expect(helper).toContain("rr.user_id = auth.uid()");
    expect(helper).toContain("rr.can_manage_reviewers IS TRUE");
    expect(helper).not.toContain("p_user_id");
    expect(sql).toContain(
      "REVOKE ALL ON FUNCTION public.is_report_reviewer_manager() FROM PUBLIC, anon"
    );
    expect(sql).toContain(
      "GRANT EXECUTE ON FUNCTION public.is_report_reviewer_manager() TO authenticated"
    );
  });

  it("requires a manager before every management RPC returns or writes", () => {
    for (const signature of [
      "list_report_reviewers()",
      "search_profiles_for_reviewer_grant(p_username text)",
      "grant_report_reviewer(p_user_id uuid)",
      "revoke_report_reviewer(p_user_id uuid)",
      "list_report_reviewer_audit(p_limit integer)",
    ]) {
      const fn = body(sql, signature);
      expect(fn).toContain("SECURITY DEFINER");
      expect(fn).toContain("SET search_path TO public, pg_temp");
      expect(fn).toContain("RAISE EXCEPTION 'Not authenticated'");
      expect(fn).toContain("RAISE EXCEPTION 'Not authorized'");
      expect(fn.indexOf("auth.uid()")).toBeLessThan(
        fn.indexOf("is_report_reviewer_manager()")
      );
      expect(fn.indexOf("is_report_reviewer_manager()")).toBeLessThan(
        Math.min(
          ...["RETURN QUERY", "INSERT INTO", "DELETE FROM", "PERFORM pg_advisory_xact_lock"]
            .map((token) => {
              const at = fn.indexOf(token);
              return at === -1 ? Number.POSITIVE_INFINITY : at;
            })
        )
      );
      const name = signature.slice(0, signature.indexOf("("));
      expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${name}`);
      expect(sql).toContain("FROM PUBLIC, anon");
      expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${name}`);
      expect(sql).toContain("TO authenticated");
    }
  });

  it("grants a regular administrator and audits only a new row", () => {
    const grant = body(sql, "grant_report_reviewer(p_user_id uuid)");
    expect(grant).toContain(
      "INSERT INTO public.report_reviewers (user_id, can_manage_reviewers)"
    );
    expect(grant).toContain("VALUES (p_user_id, false)");
    expect(grant).toContain("ON CONFLICT (user_id) DO NOTHING");
    expect(grant.indexOf("ON CONFLICT (user_id) DO NOTHING")).toBeLessThan(
      grant.indexOf("INSERT INTO public.report_reviewer_audit")
    );
    expect(grant).toContain("IF v_inserted IS NULL THEN");
    expect(grant).toContain("'already_administrator'");
    expect(grant).toContain("VALUES ('grant', v_actor, p_user_id)");
    expect(grant).toContain("pr.deleted_at IS NULL");
    expect(grant).toContain("pg_advisory_xact_lock(872341)");
    const grantLock = grant.indexOf("pg_advisory_xact_lock(872341)");
    const grantAfterLock = grant.slice(grantLock);
    expect(grantAfterLock.indexOf("is_report_reviewer_manager()")).toBeGreaterThan(0);
    expect(grantAfterLock.indexOf("is_report_reviewer_manager()")).toBeLessThan(
      grantAfterLock.indexOf("INSERT INTO public.report_reviewers")
    );
    expect(grant).not.toContain("can_manage_reviewers = true");
    expect(grant).not.toContain("SET can_manage_reviewers");
  });

  it("locks revoke and refuses the last administrator or last manager", () => {
    const revoke = body(sql, "revoke_report_reviewer(p_user_id uuid)");
    expect(revoke).toContain("pg_advisory_xact_lock(872341)");
    const revokeLock = revoke.indexOf("pg_advisory_xact_lock(872341)");
    const revokeAfterLock = revoke.slice(revokeLock);
    expect(revokeAfterLock.indexOf("is_report_reviewer_manager()")).toBeGreaterThan(0);
    expect(revokeAfterLock.indexOf("is_report_reviewer_manager()")).toBeLessThan(
      revokeAfterLock.indexOf("FOR UPDATE")
    );
    expect(revoke.indexOf("pg_advisory_xact_lock(872341)")).toBeLessThan(
      revoke.indexOf("FOR UPDATE")
    );
    expect(revoke.indexOf("FOR UPDATE")).toBeLessThan(
      revoke.indexOf("RAISE EXCEPTION 'Last administrator'")
    );
    expect(revoke.indexOf("RAISE EXCEPTION 'Last administrator'")).toBeLessThan(
      revoke.indexOf("RAISE EXCEPTION 'Last admin manager'")
    );
    expect(revoke.indexOf("RAISE EXCEPTION 'Last admin manager'")).toBeLessThan(
      revoke.indexOf("DELETE FROM public.report_reviewers")
    );
    expect(revoke).toContain("IF v_admins <= 1 THEN");
    expect(revoke).toContain("IF v_flag IS TRUE AND v_managers <= 1 THEN");
    expect(revoke).toContain("'not_administrator'");
    expect(revoke).toContain("VALUES ('revoke', v_actor, p_user_id)");
    expect(revoke.indexOf("DELETE FROM public.report_reviewers")).toBeLessThan(
      revoke.indexOf("INSERT INTO public.report_reviewer_audit")
    );
  });

  it("caps search and audit reads", () => {
    const search = body(sql, "search_profiles_for_reviewer_grant(p_username text)");
    expect(search).toContain("char_length(v_raw) < 2");
    expect(search).toContain("pr.deleted_at IS NULL");
    expect(search).toContain("LIMIT 8");
    const escapeBackslash = search.indexOf("replace(v_pattern, E'\\\\', E'\\\\\\\\')");
    const escapePercent = search.indexOf("replace(v_pattern, '%', E'\\\\%')");
    const escapeUnderscore = search.indexOf("replace(v_pattern, '_', E'\\\\_')");
    expect(escapeBackslash).toBeGreaterThan(-1);
    expect(escapePercent).toBeGreaterThan(escapeBackslash);
    expect(escapeUnderscore).toBeGreaterThan(escapePercent);
    expect(search).toContain("LIKE v_pattern ESCAPE E'\\\\'");
    expect(search).not.toContain("ESCAPE E'\\\\\\\\'");
    expect(search).not.toContain("auth.users");

    const audit = body(sql, "list_report_reviewer_audit(p_limit integer)");
    expect(audit).toContain("LEAST(GREATEST(COALESCE(p_limit, 50), 1), 50)");
    expect(audit).toContain("a.actor_user_id");
    expect(audit).toContain("a.target_user_id");
    expect(audit).toContain("a.action");
  });

  it("records only grant and revoke actions", () => {
    expect(sql).toContain(
      "CONSTRAINT report_reviewer_audit_action_check CHECK (action = ANY (ARRAY['grant'::text, 'revoke'::text]))"
    );
    expect(sql).toContain("actor_user_id uuid NOT NULL");
    expect(sql).toContain("target_user_id uuid NOT NULL");
  });
});
