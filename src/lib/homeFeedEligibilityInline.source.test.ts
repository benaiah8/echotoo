import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const PREVIOUS =
  "supabase/migrations/20261114120000_recurring_hangout_expiration.sql";
const NEXT =
  "supabase/migrations/20261126120000_home_feed_inline_eligibility_predicates.sql";

const OLD_PREDICATE = `      AND (
        p_viewer_user_id IS NULL
        OR NOT public.users_are_blocked_pair(p_viewer_user_id, p.author_id)
      )
      -- V1.1: hide non-ready attached video from Home Feed for everyone (including creator).
      AND NOT public.post_has_nonready_attached_video(p.id)`;

const NEW_PREDICATE = `      AND (
        p_viewer_user_id IS NULL
        OR p.author_id IS NULL
        OR p.author_id = p_viewer_user_id
        OR NOT EXISTS (
          SELECT 1
          FROM public.user_blocks ub
          WHERE (ub.blocker_user_id = p_viewer_user_id AND ub.blocked_user_id = p.author_id)
             OR (ub.blocker_user_id = p.author_id AND ub.blocked_user_id = p_viewer_user_id)
        )
      )
      -- V1.1: hide non-ready attached video from Home Feed for everyone (including creator).
      -- Same predicate as post_has_nonready_attached_video. The helper stays for other callers.
      AND NOT EXISTS (
        SELECT 1
        FROM public.post_media pm
        WHERE pm.post_id = p.id
          AND pm.video_status IN ('pending', 'uploading', 'processing')
      )`;

const NONREADY = new Set(["pending", "uploading", "processing"]);

type Block = readonly [string, string];

function helperBlocked(
  viewer: string | null,
  author: string | null,
  blocks: readonly Block[],
): boolean {
  if (viewer == null || author == null || viewer === author) return false;
  return blocks.some(
    ([left, right]) =>
      (left === viewer && right === author) ||
      (left === author && right === viewer),
  );
}

function hasNonreadyVideo(statuses: readonly (string | null)[]): boolean {
  return statuses.some((status) => status != null && NONREADY.has(status));
}

function previousKeeps(
  viewer: string | null,
  author: string | null,
  blocks: readonly Block[],
  statuses: readonly (string | null)[],
): boolean {
  const blocked =
    viewer != null && helperBlocked(viewer, author, blocks);
  return !blocked && !hasNonreadyVideo(statuses);
}

function nextKeeps(
  viewer: string | null,
  author: string | null,
  blocks: readonly Block[],
  statuses: readonly (string | null)[],
): boolean {
  const blocked =
    viewer != null &&
    author != null &&
    viewer !== author &&
    blocks.some(
      ([left, right]) =>
        (left === viewer && right === author) ||
        (left === author && right === viewer),
    );
  return !blocked && !hasNonreadyVideo(statuses);
}

function read(relativePath: string): string {
  return readFileSync(join(process.cwd(), relativePath), "utf8");
}

function feedStatement(sql: string): string {
  const marker = "CREATE OR REPLACE FUNCTION public.get_feed_with_related_data";
  const start = sql.indexOf(marker);
  const region = sql.slice(start);
  const close = region.indexOf("$function$;");
  if (start < 0 || close < 0) throw new Error("feed function not found");
  return region.slice(0, close + "$function$;".length);
}

describe("home feed eligibility inline predicates", () => {
  const previous = feedStatement(read(PREVIOUS));
  const next = feedStatement(read(NEXT));

  it("changes only the eligible_base block and video predicates", () => {
    expect(next.split(NEW_PREDICATE).length - 1).toBe(1);
    expect(next.includes(OLD_PREDICATE)).toBe(false);
    expect(next.replace(NEW_PREDICATE, OLD_PREDICATE)).toBe(previous);
  });

  it("keeps page-scoped Duo and Group block checks on the helper", () => {
    expect(next.match(/users_are_blocked_pair/g)).toHaveLength(4);
    expect(next).not.toContain("post_has_nonready_attached_video(");
    expect(next).toContain(
      "NOT public.users_are_blocked_pair(p_viewer_user_id, o.creator_id)",
    );
    expect(next).toContain(
      "NOT public.users_are_blocked_pair(p_viewer_user_id, sp.author_id)",
    );
  });

  it("does not add indexes, timeouts, or calendar changes", () => {
    const file = read(NEXT);
    expect(file).not.toContain("CREATE INDEX");
    expect(file).not.toContain("statement_timeout");
    expect(file).not.toContain("get_home_hangout_occurrence_day_counts");
    expect(file.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1);
  });

  it("preserves filters, recurrence calls, count, order, and response keys", () => {
    expect(next).toContain("COALESCE(p.status, 'published') = 'published'");
    expect(next).toContain("author_profile.deleted_at IS NULL");
    expect(next).toContain("p.visibility = 'friends'");
    expect(next).toContain("author_profile.is_private = false");
    expect(next).toContain("p_friends_only");
    expect(next).toContain("p_occurs_on");
    expect(next).toContain("p_occurs_from");
    expect(next).toContain("Africa/Addis_Ababa");
    expect(next).toContain("post_recurrence_series_is_open");
    expect(next).toContain("post_recurrence_covers_addis_day");
    expect(next).toContain("generate_series");
    expect(next).toContain("regexp_split_to_table");
    expect(next).toContain("p.tags && p_tags");
    expect(next).toContain("LIMIT p_limit");
    expect(next).toContain("OFFSET p_offset");
    expect(next).toContain("true_total_cte");
    expect(next).toContain("ORDER BY created_at DESC, id DESC");
    expect(next).toContain("ORDER BY p.created_at DESC, p.id DESC");
    expect(next).toContain("ORDER BY fp.created_at DESC");
    for (const key of [
      "first_image_url",
      "has_images",
      "image_count",
      "latest_comment_preview",
      "duo_own_active",
      "group_own_active",
      "discoverable_group_count",
      "discoverable_pair_count",
      "post_media",
      "slot0_key_info",
    ]) {
      expect(next).toContain(`'${key}'`);
    }
    expect(read(PREVIOUS)).toContain("p_recurrence_ends_on - 29");
  });

  it("keeps the same include/exclude result for the controlled eligibility matrix", () => {
    const viewer = "viewer";
    const author = "author";
    const other = "other";
    const blocks: Block[] = [[viewer, author]];
    const reverse: Block[] = [[author, viewer]];
    const self: Block[] = [[viewer, viewer]];
    const cases: Array<{
      name: string;
      viewer: string | null;
      author: string | null;
      blocks: readonly Block[];
      statuses: readonly (string | null)[];
      keep: boolean;
    }> = [
      { name: "guest public ready", viewer: null, author, blocks: [], statuses: ["ready"], keep: true },
      { name: "guest ignores a stored block", viewer: null, author, blocks, statuses: ["ready"], keep: true },
      { name: "no block", viewer, author: other, blocks: [], statuses: ["ready"], keep: true },
      { name: "forward block", viewer, author, blocks, statuses: ["ready"], keep: false },
      { name: "reverse block", viewer, author, blocks: reverse, statuses: ["ready"], keep: false },
      { name: "self pair is not a block", viewer, author: viewer, blocks: self, statuses: ["ready"], keep: true },
      { name: "null author is not a block", viewer, author: null, blocks, statuses: ["ready"], keep: true },
      { name: "null viewer and null author", viewer: null, author: null, blocks, statuses: [], keep: true },
      { name: "pending video", viewer, author: other, blocks: [], statuses: ["pending"], keep: false },
      { name: "uploading video", viewer, author: other, blocks: [], statuses: ["uploading"], keep: false },
      { name: "processing video", viewer, author: other, blocks: [], statuses: ["processing"], keep: false },
      { name: "ready video", viewer, author: other, blocks: [], statuses: ["ready"], keep: true },
      { name: "failed video", viewer, author: other, blocks: [], statuses: ["failed"], keep: true },
      { name: "null video status", viewer, author: other, blocks: [], statuses: [null], keep: true },
      { name: "no media", viewer, author: other, blocks: [], statuses: [], keep: true },
      { name: "one processing among ready", viewer, author: other, blocks: [], statuses: ["ready", "processing"], keep: false },
      { name: "creator still hidden while processing", viewer, author: viewer, blocks: [], statuses: ["processing"], keep: false },
      { name: "blocked and processing", viewer, author, blocks, statuses: ["pending"], keep: false },
    ];

    for (const row of cases) {
      const before = previousKeeps(row.viewer, row.author, row.blocks, row.statuses);
      const after = nextKeeps(row.viewer, row.author, row.blocks, row.statuses);
      expect(before, row.name).toBe(row.keep);
      expect(after, row.name).toBe(before);
    }
  });
});
