/**
 * Phase 3E — Home Feed viewer authorization contract (static SQL review).
 * Does not execute SQL or prove live DB authorization by itself.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const MIGRATION =
  "supabase/migrations/20261202120000_home_feed_interest_preferences.sql";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function feedBody(sql: string): string {
  const start = sql.indexOf(
    "CREATE OR REPLACE FUNCTION public.get_feed_with_related_data"
  );
  const end = sql.indexOf("$function$;", start);
  if (start < 0 || end < 0) throw new Error("feed function missing");
  return sql.slice(start, end + "$function$;".length);
}

function functionInner(sql: string): string {
  const body = feedBody(sql);
  const a = body.indexOf("AS $function$");
  const b = body.lastIndexOf("$function$");
  return body.slice(a, b);
}

/**
 * Pure mirror of the SQL resolution rule for documentation/unit clarity.
 * Authenticated → JWT uid; anon/service without user JWT → null (public-only).
 * Client-supplied viewer is never authoritative.
 */
function resolveAuthoritativeFeedViewer(args: {
  authUid: string | null;
  clientViewerUserId: string | null;
}): string | null {
  void args.clientViewerUserId;
  return args.authUid;
}

describe("home feed viewer authorization (Phase 3E)", () => {
  const sql = read(MIGRATION);
  const body = feedBody(sql);
  const inner = functionInner(sql);
  const client = read("src/api/queries/getPublicFeed.ts");

  it("keeps p_viewer_user_id in the signature for API compatibility", () => {
    expect(body).toMatch(
      /p_viewer_user_id uuid DEFAULT NULL::uuid/
    );
  });

  it("binds one authoritative viewer from auth.uid() and ignores client param in body", () => {
    expect(inner).toContain("v_viewer_user_id := auth.uid()");
    expect(inner).toContain("Ignore client p_viewer_user_id for authz");
    // Strip comments; client param must not appear in executable SQL body.
    const executable = inner
      .split("\n")
      .filter((line) => !/^\s*--/.test(line))
      .join("\n");
    expect(executable).not.toContain("p_viewer_user_id");
    // All authz / personalization paths use the local variable.
    expect(inner).toContain("user_id = v_viewer_user_id");
    expect(inner).toContain("blocker_user_id = v_viewer_user_id");
    expect(inner).toContain("p.author_id = v_viewer_user_id");
    expect(inner).toContain(
      "users_are_blocked_pair(v_viewer_user_id, o.creator_id)"
    );
    expect(inner).toContain("user_like.user_id = v_viewer_user_id");
    expect(inner).toContain("user_save.user_id = v_viewer_user_id");
    expect(inner).toContain("user_rsvp.user_id = v_viewer_user_id");
  });

  it("preserves privacy, friends, and block gates on the authoritative viewer", () => {
    expect(inner).toContain("author_profile.is_private = false");
    expect(inner).toContain("p.visibility = 'friends'");
    expect(inner).toContain("mutual_follow.status = 'approved'");
    expect(inner).toContain("user_blocks ub");
    expect(inner).toContain("v_viewer_user_id IS NULL");
  });

  it("preserves interest preference semantics", () => {
    expect(inner).toContain("p_interested_tags");
    expect(inner).toContain("p_exclude_tags");
    expect(inner).toContain("p_include_untagged");
    expect(inner).toContain("interest_bucket");
    expect(inner).toContain("WHEN COALESCE(p_friends_only, false) THEN 0");
  });

  it("does not introduce a second feed overload", () => {
    const creates = sql.match(
      /CREATE OR REPLACE FUNCTION public\.get_feed_with_related_data/g
    );
    expect(creates).toHaveLength(1);
    expect(sql).toContain("DROP FUNCTION IF EXISTS public.get_feed_with_related_data(");
  });

  it("documents anon/service_role without JWT as public-only", () => {
    expect(sql).toContain(
      "Anon / no JWT (including service_role without a user JWT) => NULL viewer => public-only"
    );
  });

  it("unit-mirrors resolution: auth A + client B => A; anon + client B => null", () => {
    expect(
      resolveAuthoritativeFeedViewer({
        authUid: "user-a",
        clientViewerUserId: "user-b",
      })
    ).toBe("user-a");
    expect(
      resolveAuthoritativeFeedViewer({
        authUid: "user-a",
        clientViewerUserId: "user-a",
      })
    ).toBe("user-a");
    expect(
      resolveAuthoritativeFeedViewer({
        authUid: null,
        clientViewerUserId: "user-b",
      })
    ).toBeNull();
    expect(
      resolveAuthoritativeFeedViewer({
        authUid: null,
        clientViewerUserId: null,
      })
    ).toBeNull();
  });

  it("app Home Feed caller still sends session user id (compat; server is authoritative)", () => {
    expect(client).toContain("p_viewer_user_id: viewerUserId || null");
    expect(client).toContain("session?.user?.id");
    expect(client).toContain('"get_feed_with_related_data"');
  });
});
