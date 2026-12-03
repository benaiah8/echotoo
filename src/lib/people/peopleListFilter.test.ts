import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  peopleListFilterCacheKey,
  peopleListRpcArgs,
} from "./peopleListFilter";

const SQL = readFileSync(
  resolve(
    process.cwd(),
    "supabase/migrations/20261128120000_people_list_search_and_date_filters.sql"
  ),
  "utf8"
);

function fnBody(name: string): string {
  const start = SQL.indexOf(`CREATE OR REPLACE FUNCTION public.${name}(`);
  const end = SQL.indexOf("GRANT EXECUTE ON FUNCTION public." + name, start);
  if (start < 0 || end < 0) throw new Error(name);
  return SQL.slice(start, end);
}

describe("people list filter keys", () => {
  it("leaves the unfiltered cache key empty", () => {
    expect(peopleListFilterCacheKey(null)).toBe("");
    expect(peopleListFilterCacheKey({ query: "  " })).toBe("");
    expect(peopleListRpcArgs(null)).toEqual({});
  });

  it("changes the key when the query, dates, or kind change", () => {
    const ada = peopleListFilterCacheKey({ query: "Ada" });
    const ada2 = peopleListFilterCacheKey({ query: "ada" });
    const week = peopleListFilterCacheKey({
      occursFrom: "2026-11-18",
      occursTo: "2026-11-24",
    });
    expect(ada).toBe(ada2);
    expect(ada).not.toBe(week);
    expect(peopleListRpcArgs({ query: "Ada" })).toEqual({ p_query: "Ada" });
    expect(
      peopleListRpcArgs(
        { sourceKind: "hangout", query: "Ada" },
        { includeSourceKind: true }
      ).p_source_kind
    ).toBe("hangout");
    expect(
      peopleListRpcArgs({ sourceKind: "all" }, { includeSourceKind: true })
        .p_source_kind
    ).toBeUndefined();
  });
});

describe("people list filter migration", () => {
  it("drops the old signatures and defaults every new argument", () => {
    expect(SQL).toContain(
      "DROP FUNCTION IF EXISTS public.list_discover_pair_up_candidates(integer, text);"
    );
    expect(SQL).toContain("p_query text DEFAULT NULL");
    expect(SQL).toContain("NULLIF(lower(btrim(p_query)), '')");
    expect(SQL).toContain("p_occurs_from date DEFAULT NULL");
    expect(SQL).toContain("p_occurs_to date DEFAULT NULL");
    expect(SQL).toContain("p_source_kind text DEFAULT NULL");
  });

  it("searches creator identity and not the post caption", () => {
    for (const name of [
      "list_discover_pair_up_candidates",
      "list_pair_up_candidates",
      "list_group_up_candidates",
    ]) {
      const body = fnBody(name);
      expect(body).toContain(
        "people_profile_name_matches(pr.display_name, pr.username, v_query)"
      );
      expect(body).not.toContain(
        "people_profile_name_matches(p.caption"
      );
    }
    const open = fnBody("list_open_plan_candidates");
    expect(open).not.toContain("p_query");
    expect(open).not.toContain("people_profile_name_matches");
    expect(open).not.toContain("display_name");
    expect(open).not.toContain("username");
    expect(open).toContain("o.occurs_at > now()");
  });

  it("filters before pagination and keeps unfiltered order", () => {
    const discover = fnBody("list_discover_pair_up_candidates");
    expect(discover.indexOf("people_profile_name_matches")).toBeLessThan(
      discover.indexOf("LIMIT (v_limit + 1)")
    );
    expect(discover).toContain(
      "ORDER BY u.interested DESC, u.created_at DESC, u.id DESC"
    );
    expect(discover).toContain("users_are_blocked_pair");
    expect(discover).toContain("p2p_discover_enabled");
    const duo = fnBody("list_pair_up_candidates");
    expect(duo.indexOf("people_profile_name_matches")).toBeLessThan(
      duo.indexOf("LIMIT v_per_source")
    );
    expect(duo).toContain("ORDER BY src_rn ASC, created_at DESC, id DESC");
  });

  it("uses Addis dates and rejects a cursor from another filter", () => {
    expect(SQL).toContain("Africa/Addis_Ababa");
    expect(SQL).toContain("post_recurrence_series_is_open");
    expect(SQL).toContain("WHEN 1 THEN 'MO'");
    const discover = fnBody("list_discover_pair_up_candidates");
    expect(discover).toContain("v_cursor_json ->> 'f'");
    expect(discover).toContain("'f', v_filter_fp");
    const group = fnBody("list_group_up_candidates");
    expect(group).toContain("p.type = v_source_kind");
    expect(group).toContain("p.type = 'experience'");
    expect(group).toContain("WHEN v_filter_fp IS NULL THEN jsonb_build_object");
  });

  it("revokes helper execute from anon and authenticated and keeps lists definer", () => {
    expect(SQL).toContain(
      "REVOKE ALL ON FUNCTION public.people_profile_name_matches(text, text, text)\n  FROM PUBLIC, anon, authenticated;"
    );
    expect(SQL).toContain(
      "REVOKE ALL ON FUNCTION public.people_post_occurs_in_addis_range(uuid, date, date)\n  FROM PUBLIC, anon, authenticated;"
    );
    const nameHelper = SQL.slice(
      SQL.indexOf("CREATE OR REPLACE FUNCTION public.people_profile_name_matches"),
      SQL.indexOf("CREATE OR REPLACE FUNCTION public.people_post_occurs_in_addis_range")
    );
    const dateHelper = SQL.slice(
      SQL.indexOf("CREATE OR REPLACE FUNCTION public.people_post_occurs_in_addis_range"),
      SQL.indexOf("CREATE OR REPLACE FUNCTION public.list_pair_up_candidates")
    );
    expect(nameHelper.slice(0, nameHelper.indexOf("$function$"))).not.toContain(
      "SECURITY DEFINER"
    );
    expect(dateHelper.slice(0, dateHelper.indexOf("$function$"))).not.toContain(
      "SECURITY DEFINER"
    );
    expect(fnBody("list_group_up_candidates")).toContain("SECURITY DEFINER");
    expect(fnBody("list_open_plan_candidates")).toContain("SECURITY DEFINER");
    expect(fnBody("list_discover_pair_up_candidates")).toContain("SECURITY DEFINER");
  });
});

/** Mirrors encode(..., 'base64') plus the People URL-safe cursor steps. */
function peopleCursorToken(json: string): string {
  const b64 = Buffer.from(json, "utf8").toString("base64");
  const wrapped = b64.replace(/(.{76})/g, "$1\n");
  expect(wrapped.length).toBeGreaterThan(76);
  const stripped = wrapped.replace(/\s+/g, "");
  return stripped.replace(/=+$/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function readPeopleCursor(token: string): Record<string, unknown> {
  let raw = token.trim().replace(/-/g, "+").replace(/_/g, "/");
  raw = raw.replace(/\s+/g, "");
  while (raw.length % 4 !== 0) raw += "=";
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8")) as Record<string, unknown>;
}

describe("Group and Open Plans cursor wrap", () => {
  it("round-trips a long filtered cursor and an unfiltered cursor", () => {
    const group = fnBody("list_group_up_candidates");
    const open = fnBody("list_open_plan_candidates");
    for (const body of [group, open]) {
      expect(body).toContain("E'\\\\s+'");
      expect(body).toContain("IS DISTINCT FROM v_filter_fp");
    }
    expect(group).toContain("WHEN v_filter_fp IS NULL THEN jsonb_build_object");
    expect(open).toContain("jsonb_strip_nulls");

    const filtered = {
      o: "2026-11-18T21:15:00.123456+00:00",
      c: "2026-11-18T18:04:11.654321+00:00",
      i: "11111111-2222-4333-8444-555555555555",
      f: "a".repeat(32),
    };
    const token = peopleCursorToken(JSON.stringify(filtered));
    expect(token.includes("\n")).toBe(false);
    expect(readPeopleCursor(`${token.slice(0, 76)}\n${token.slice(76)}`)).toEqual(filtered);

    const unfiltered = {
      o: "2026-11-18T21:15:00.123456+00:00",
      c: "2026-11-18T18:04:11.654321+00:00",
      i: "11111111-2222-4333-8444-555555555555",
    };
    const plain = readPeopleCursor(peopleCursorToken(JSON.stringify(unfiltered)));
    expect(plain.f).toBeUndefined();
    expect(plain.i).toBe(unfiltered.i);
    expect(filtered.f === "b".repeat(32)).toBe(false);
  });
});
