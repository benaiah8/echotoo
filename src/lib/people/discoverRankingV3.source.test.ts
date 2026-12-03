import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20270105120000_discover_ranking_v3_window.sql"
  ),
  "utf8"
).replace(/\r\n/g, "\n");

function branch(marker: string, next: string): string {
  const start = migration.indexOf(marker);
  const end = migration.indexOf(next, start + marker.length);
  if (start < 0 || end < 0) throw new Error(marker);
  return migration.slice(start, end);
}

const v2 = branch("IF p_window IS NULL THEN", "-- Explicit window 0..7.");
const v3 = branch("-- Explicit window 0..7.", "DROP FUNCTION IF EXISTS");

type Row = {
  id: string;
  creatorId: string;
  createdAt: string;
  interested: 0 | 1;
  rel: 0 | 1 | 2;
  tg: -1 | 0 | 1;
};

function residue(creatorId: string): number {
  const hex = createHash("md5").update(creatorId).digest("hex");
  return parseInt(hex.slice(0, 2), 16) % 8;
}

function creatorRn(rows: Row[]): Map<string, number> {
  const grouped = new Map<string, Row[]>();
  for (const row of rows) {
    const key = `${row.interested}:${row.creatorId}`;
    grouped.set(key, [...(grouped.get(key) ?? []), row]);
  }
  const ranks = new Map<string, number>();
  for (const group of grouped.values()) {
    const ordered = [...group].sort((a, b) =>
      a.createdAt === b.createdAt
        ? a.id < b.id
          ? 1
          : -1
        : a.createdAt < b.createdAt
          ? 1
          : -1
    );
    ordered.forEach((row, index) => ranks.set(row.id, index + 1));
  }
  return ranks;
}

function compare(a: Row, b: Row, window: number, ranks: Map<string, number>): number {
  const keys = [
    b.interested - a.interested,
    (ranks.get(a.id) ?? 0) - (ranks.get(b.id) ?? 0),
    b.rel - a.rel,
    b.tg - a.tg,
    (residue(b.creatorId) === window ? 1 : 0) -
      (residue(a.creatorId) === window ? 1 : 0),
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0,
    a.id < b.id ? 1 : a.id > b.id ? -1 : 0,
  ];
  return keys.find((key) => key !== 0) ?? 0;
}

function sortWindow(rows: Row[], window: number): Row[] {
  const ranks = creatorRn(rows);
  return [...rows].sort((a, b) => compare(a, b, window, ranks));
}

function after(rows: Row[], cursor: Row, window: number): Row[] {
  const ordered = sortWindow(rows, window);
  const ranks = creatorRn(rows);
  return ordered.filter((row) => compare(cursor, row, window, ranks) < 0);
}

describe("Discover ranking v3 migration contract", () => {
  it("adds the six-argument function and drops only the five-argument overload", () => {
    expect(migration).toContain("p_window integer DEFAULT NULL");
    expect(migration).toContain(
      "DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text, text, date, date);"
    );
    expect(migration).toContain(
      "GRANT EXECUTE ON FUNCTION public.list_discover_pair_up_candidates(integer, text, text, date, date, integer)"
    );
    expect(migration).toContain("SECURITY DEFINER");
    expect(migration).not.toContain("list_open_plan_candidates");
    expect(migration).not.toContain("list_pair_up_candidates");
    expect(migration).not.toContain("list_group_up_candidates");
    expect(migration).not.toContain("get_feed_with_related_data");
    expect(migration).not.toContain("ORDER BY random()");
    expect(migration).not.toContain("hashtext");
    expect(migration).not.toContain("CREATE TABLE");
    expect(migration).not.toContain("CREATE INDEX");
  });

  it("keeps the null window on the v2 order and cursor", () => {
    expect(v2).toContain("v_cursor_v IS DISTINCT FROM 2");
    expect(v2).toContain("'v', 2");
    expect(v2).toContain(
      "ORDER BY r.interested DESC, r.creator_rn ASC, r.created_at DESC, r.id DESC"
    );
    expect(v2).not.toContain("'v', 3");
    expect(v2).not.toContain("interest_preferences");
    expect(v2).toContain("v_cursor_json ->> 'f'");
    expect(v2).toContain("users_are_blocked_pair");
    expect(v2).toContain("author_profile.is_private");
    expect(v2).toContain("people_source_is_eligible");
  });

  it("rejects a v2 cursor on the v3 path and a v3 cursor on the v2 path", () => {
    expect(v2).toContain("v_cursor_v IS DISTINCT FROM 2");
    expect(v3).toContain("v_cursor_v IS DISTINCT FROM 3");
    expect(v3).toContain("v_cursor_pv IS DISTINCT FROM 1");
    expect(v3).toContain("v_cursor_w IS DISTINCT FROM p_window");
    expect(v3).toContain("(v_cursor_json ->> 'u') IS DISTINCT FROM v_viewer_fp");
    expect(v3).toContain("(v_cursor_json ->> 'pref') IS DISTINCT FROM v_pref_fp");
    expect(v3).toContain("v_cursor_json ->> 'f'");
    expect(migration).toContain("p_window < 0 OR p_window > 7");
  });

  it("ranks v3 with one preference read and strips private fields", () => {
    expect(v3).toContain(
      "ORDER BY\n      r.interested DESC,\n      r.creator_rn ASC,\n      r.rel DESC,\n      r.tg DESC,\n      r.ft DESC,\n      r.created_at DESC,\n      r.id DESC"
    );
    expect(v3).toContain("f.status = 'approved'");
    expect(v3).toContain("vf.following_id = pr.id");
    expect(v3).toContain("message_kind = 'shared_post'");
    expect(v3).toContain("IF NOT FOUND OR v_apply IS NOT TRUE THEN");
    expect(v3).toContain("p.tags && v_excluded THEN -1");
    expect(v3).toContain("p.tags && v_interested THEN 1");
    expect(v3).toContain(
      "get_byte(decode(md5(o.creator_id::text), 'hex'), 0) % 8 = p_window"
    );
    expect(v3).toContain("elem - 'interested' - 'creator_rn' - 'rel' - 'tg' - 'ft'");
    expect(v3).not.toContain("'home_interested_tags'");
    expect(v3).not.toContain("'home_excluded_tags'");
    expect(v3).not.toContain("'apply_interests_to_people'");
    expect(v3.match(/FROM public\.interest_preferences ip/g)).toHaveLength(1);
  });
});

describe("Discover ranking v3 keyset fixtures", () => {
  const followed = "00000000-0000-4000-8000-000000000001";
  const stranger = "00000000-0000-4000-8000-000000000002";
  const duoOnly = "00000000-0000-4000-8000-000000000003";

  function row(partial: Partial<Row> & Pick<Row, "id" | "creatorId">): Row {
    return {
      createdAt: "2026-11-20T00:00:00.000Z",
      interested: 0,
      rel: 0,
      tg: 0,
      ...partial,
    };
  }

  it("places a followed first card ahead of an unfamiliar first card, and behind inbound interest", () => {
    const rows = [
      row({ id: "u", creatorId: stranger, rel: 0, createdAt: "2026-11-23T00:00:00.000Z" }),
      row({ id: "f", creatorId: followed, rel: 2, createdAt: "2026-11-01T00:00:00.000Z" }),
      row({
        id: "in",
        creatorId: stranger,
        interested: 1,
        rel: 0,
        createdAt: "2026-10-01T00:00:00.000Z",
      }),
    ];
    expect(sortWindow(rows, 0).map((item) => item.id)).toEqual(["in", "f", "u"]);
  });

  it("keeps a followed creator's second card behind an unfamiliar first card", () => {
    const rows = [
      row({ id: "f1", creatorId: followed, rel: 2, createdAt: "2026-11-20T00:00:00.000Z" }),
      row({ id: "f2", creatorId: followed, rel: 2, createdAt: "2026-11-01T00:00:00.000Z" }),
      row({ id: "u1", creatorId: stranger, rel: 0, createdAt: "2026-11-19T00:00:00.000Z" }),
    ];
    expect(sortWindow(rows, 0).map((item) => item.id)).toEqual(["f1", "u1", "f2"]);
  });

  it("ranks a positive Duo signal above unfamiliar and below an approved follow", () => {
    const rows = [
      row({ id: "d", creatorId: duoOnly, rel: 1 }),
      row({ id: "f", creatorId: followed, rel: 2, createdAt: "2026-11-01T00:00:00.000Z" }),
      row({ id: "u", creatorId: stranger, rel: 0, createdAt: "2026-11-23T00:00:00.000Z" }),
    ];
    expect(sortWindow(rows, 0).map((item) => item.id)).toEqual(["f", "d", "u"]);
  });

  it("lets an excluded tag demote one opportunity without marking the creator's other opportunity", () => {
    const rows = [
      row({ id: "bad", creatorId: followed, tg: -1, createdAt: "2026-11-23T00:00:00.000Z" }),
      row({ id: "ok", creatorId: followed, tg: 0, createdAt: "2026-11-01T00:00:00.000Z" }),
      row({ id: "other", creatorId: stranger, tg: 0, createdAt: "2026-11-02T00:00:00.000Z" }),
    ];
    const ordered = sortWindow(rows, 0);
    expect(ordered.find((item) => item.id === "ok")?.tg).toBe(0);
    expect(ordered.map((item) => item.id)).toEqual(["other", "bad", "ok"]);
  });

  it("keeps a neutral tier when the preference flag is off", () => {
    const rows = [
      row({ id: "a", creatorId: followed, tg: 0, createdAt: "2026-11-01T00:00:00.000Z" }),
      row({ id: "b", creatorId: stranger, tg: 0, createdAt: "2026-11-23T00:00:00.000Z" }),
    ];
    expect(sortWindow(rows, 0).map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("returns the same creator from a one-creator pool at window 0 and window 1", () => {
    const rows = [
      row({ id: "only", creatorId: followed }),
      row({ id: "older", creatorId: followed, createdAt: "2026-11-01T00:00:00.000Z" }),
    ];
    expect(sortWindow(rows, 0).map((item) => item.id)).toEqual(["only", "older"]);
    expect(sortWindow(rows, 1).map((item) => item.id)).toEqual(["only", "older"]);
  });

  it("moves a featured residue ahead of the same relationship band", () => {
    const featured = "creator-window-1";
    const other = "creator-window-other";
    expect(residue(featured)).not.toBe(residue(other));
    const window = residue(featured);
    const rows = [
      row({
        id: "plain",
        creatorId: other,
        createdAt: "2026-11-23T00:00:00.000Z",
      }),
      row({
        id: "lead",
        creatorId: featured,
        createdAt: "2026-11-01T00:00:00.000Z",
      }),
    ];
    expect(sortWindow(rows, window)[0]?.id).toBe("lead");
    if (residue(other) !== (window + 1) % 8) {
      expect(sortWindow(rows, (window + 1) % 8)[0]?.id).toBe("plain");
    }
  });

  it("pages a window without repeating an opportunity id", () => {
    const rows = [
      row({ id: "a", creatorId: followed, rel: 2 }),
      row({ id: "b", creatorId: stranger, rel: 0, createdAt: "2026-11-22T00:00:00.000Z" }),
      row({ id: "c", creatorId: duoOnly, rel: 1, createdAt: "2026-11-21T00:00:00.000Z" }),
      row({ id: "d", creatorId: followed, rel: 2, createdAt: "2026-11-01T00:00:00.000Z" }),
    ];
    const ordered = sortWindow(rows, 0);
    const first = ordered.slice(0, 2);
    const rest = after(rows, first[1]!, 0);
    const seen = new Set(first.map((item) => item.id));
    expect(rest.every((item) => !seen.has(item.id))).toBe(true);
    expect([...first, ...rest].map((item) => item.id)).toEqual(
      ordered.map((item) => item.id)
    );
  });
});
