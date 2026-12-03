import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const migrationPath = join(
  root,
  "supabase/migrations/20261129120100_comments_rls_command_policies.sql"
);
const migration = readFileSync(migrationPath, "utf8");
const commentsApi = readFileSync(
  join(root, "src/api/services/comments.ts"),
  "utf8"
);
const notifyMigration = readFileSync(
  join(root, "supabase/migrations/20260831120000_comment_notification_post_type.sql"),
  "utf8"
);

describe("comments RLS command-policy migration", () => {
  it("drops the permissive ALL policy and adds command-specific policies", () => {
    expect(migration).toContain(
      'DROP POLICY IF EXISTS "Allow all comment operations" ON public.comments'
    );
    expect(migration).toContain(
      "CREATE POLICY comments_select_via_post ON public.comments"
    );
    expect(migration).toContain(
      "CREATE POLICY comments_insert_own_visible ON public.comments"
    );
    expect(migration).toContain(
      "CREATE POLICY comments_update_own ON public.comments"
    );
    expect(migration).toContain(
      "CREATE POLICY comments_delete_own ON public.comments"
    );
    expect(migration).not.toMatch(
      /CREATE POLICY[\s\S]*FOR ALL[\s\S]*USING\s*\(\s*true\s*\)/
    );
  });

  it("requires authenticated own-author INSERT with can_view_post", () => {
    const insertStart = migration.indexOf(
      "CREATE POLICY comments_insert_own_visible"
    );
    const insertBlock = migration.slice(
      insertStart,
      migration.indexOf("CREATE POLICY comments_update_own")
    );
    expect(insertBlock).toContain("FOR INSERT");
    expect(insertBlock).toContain("TO authenticated");
    expect(insertBlock).toContain("author_id = auth.uid()");
    expect(insertBlock).toContain("public.can_view_post(post_id)");
    expect(insertBlock).toContain("auth.uid() IS NOT NULL");
  });

  it("allows normal top-level comments and rejects forged author_id via WITH CHECK", () => {
    const insertStart = migration.indexOf(
      "CREATE POLICY comments_insert_own_visible"
    );
    const insertBlock = migration.slice(
      insertStart,
      migration.indexOf("CREATE POLICY comments_update_own")
    );
    // Normal comments: parent_id IS NULL is explicitly allowed.
    expect(insertBlock).toContain("parent_id IS NULL");
    // Forged author_id cannot pass author_id = auth.uid().
    expect(insertBlock).toMatch(/author_id\s*=\s*auth\.uid\(\)/);
  });

  it("allows replies only to same-post non-deleted parents", () => {
    const insertStart = migration.indexOf(
      "CREATE POLICY comments_insert_own_visible"
    );
    const insertBlock = migration.slice(
      insertStart,
      migration.indexOf("CREATE POLICY comments_update_own")
    );
    expect(insertBlock).toContain("parent.post_id = post_id");
    expect(insertBlock).toContain("COALESCE(parent.is_deleted, false) = false");
    // Cross-post reply fails parent.post_id = post_id.
    // Soft-deleted parent fails is_deleted check.
  });

  it("selects own comments for authors and requires can_view_post for other viewers", () => {
    const selectStart = migration.indexOf(
      "CREATE POLICY comments_select_via_post"
    );
    const selectBlock = migration.slice(
      selectStart,
      migration.indexOf("CREATE POLICY comments_insert_own_visible")
    );
    expect(selectBlock).toContain("FOR SELECT");
    expect(selectBlock).toContain("author_id = auth.uid()");
    expect(selectBlock).toContain("OR public.can_view_post(post_id)");
    // Authors keep edit/soft-delete returning paths after losing post visibility.
    // Other viewers still need can_view_post (private/followers/blocked/unpublished).
  });

  it("uses a unique migration version after discover_creator_rotation", () => {
    expect(migrationPath.replace(/\\/g, "/")).toContain(
      "20261129120100_comments_rls_command_policies.sql"
    );
    const discover = join(
      root,
      "supabase/migrations/20261129120000_discover_creator_rotation.sql"
    );
    expect(() => readFileSync(discover, "utf8")).not.toThrow();
    expect(() =>
      readFileSync(
        join(
          root,
          "supabase/migrations/20261129120000_comments_rls_command_policies.sql"
        ),
        "utf8"
      )
    ).toThrow();
  });

  it("limits update/delete to the comment author and freezes identity fields", () => {
    expect(migration).toContain("CREATE POLICY comments_update_own");
    expect(migration).toContain("CREATE POLICY comments_delete_own");
    expect(migration).toMatch(
      /comments_update_own[\s\S]*USING \(author_id = auth\.uid\(\)\)[\s\S]*WITH CHECK \(author_id = auth\.uid\(\)\)/
    );
    expect(migration).toMatch(
      /comments_delete_own[\s\S]*USING \(author_id = auth\.uid\(\)\)/
    );
    expect(migration).toContain("comments_enforce_immutable_keys");
    expect(migration).toContain("BEFORE UPDATE ON public.comments");
    expect(migration).toContain("NEW.author_id IS DISTINCT FROM OLD.author_id");
    expect(migration).toContain("NEW.post_id IS DISTINCT FROM OLD.post_id");
    expect(migration).toContain("NEW.parent_id IS DISTINCT FROM OLD.parent_id");
  });

  it("preserves notification and comment-count triggers and soft-delete client flow", () => {
    expect(migration).not.toContain("DROP TRIGGER IF EXISTS trigger_notify_comment");
    expect(migration).not.toContain("DROP TRIGGER IF EXISTS trg_comments_refresh_count");
    expect(migration).not.toContain("CREATE OR REPLACE FUNCTION public.notify_comment");
    expect(notifyMigration).toContain("trigger_notify_comment");
    expect(commentsApi).toContain("export const updateComment");
    expect(commentsApi).toContain("export const deleteComment");
    expect(commentsApi).toContain("is_deleted: true");
    expect(commentsApi).toContain('author_id: userId');
  });

  it("does not weaken grants into a new ALL true policy or touch DM/People scopes", () => {
    expect(migration).not.toContain("dm_image");
    expect(migration).not.toContain("people_");
    expect(migration).not.toContain("USING (true)");
    expect(migration).not.toContain("WITH CHECK (true)");
  });
});
