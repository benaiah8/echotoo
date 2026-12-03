import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { gregorianMonthLength } from "../../api/queries/getPeopleOpportunityDayCounts";

const sql = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261130120000_people_opportunity_day_counts.sql"),
  "utf8"
);
const phase1 = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261128120000_people_list_search_and_date_filters.sql"),
  "utf8"
);
const rotation = readFileSync(
  resolve(process.cwd(), "supabase/migrations/20261129120000_discover_creator_rotation.sql"),
  "utf8"
);

function slice(from: string, to: string): string {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`missing ${from} .. ${to}`);
  return sql.slice(start, end);
}

describe("people opportunity day count migration", () => {
  it("is a new authenticated function and leaves the pending list migrations alone", () => {
    expect(sql).toContain(
      "CREATE OR REPLACE FUNCTION public.get_people_opportunity_day_counts("
    );
    expect(sql).toContain("auth.uid()");
    expect(sql).toContain("SECURITY DEFINER");
    expect(sql).toContain("SET search_path TO public, pg_temp");
    expect(sql).toContain("FROM PUBLIC, anon");
    expect(sql).toContain("TO authenticated");
    expect(sql).not.toContain("TO anon");
    expect(sql).not.toContain("get_home_hangout_occurrence_day_counts");
    expect(phase1).not.toContain("get_people_opportunity_day_counts");
    expect(rotation).not.toContain("get_people_opportunity_day_counts");
  });

  it("returns every day of the month and counts distinct opportunities once per day", () => {
    expect(sql).toContain("date_trunc('month', p_month_start)::date");
    expect(sql).toContain("interval '1 month' - interval '1 day'");
    expect(sql).toContain("generate_series(v_month_start, v_month_end, interval '1 day')");
    expect(sql).toContain("SELECT DISTINCT e.opportunity_id, md.day");
    expect(sql).toContain("Africa/Addis_Ababa");
    expect(sql).not.toContain("LIMIT");
    expect(gregorianMonthLength(2026, 2)).toBe(28);
    expect(gregorianMonthLength(2028, 2)).toBe(29);
    expect(gregorianMonthLength(2026, 11)).toBe(30);
    expect(gregorianMonthLength(2026, 12)).toBe(31);
  });

  it("keeps list eligibility and excludes Group Yours and Plans name search", () => {
    expect(sql).toContain("'discover_events', 'discover_plans', 'duo', 'group_new'");
    expect(sql).not.toContain("group_yours");
    expect(sql).toContain("users_are_blocked_pair");
    expect(sql).toContain("p2p_discover_enabled");
    expect(sql).toContain("people_source_is_eligible");
    expect(sql).toContain("open_plan_source_is_eligible");
    expect(sql).toContain("group_up_source_is_eligible");
    expect(sql).toContain("is_private");
    expect(sql).toContain("v_source_count > 500");
    const plans = slice("-- surface:discover_plans", "-- surface:duo");
    expect(plans).not.toContain("display_name");
    expect(plans).not.toContain("username");
    expect(plans).not.toContain("people_profile_name_matches");
    expect(plans).toContain("o.occurs_at > now()");
    const events = slice("-- surface:discover_events", "-- surface:discover_plans");
    expect(events).toContain("people_profile_name_matches");
    expect(events).toContain("p.type = 'hangout'");
    const group = slice("-- surface:group_new", "opportunity_day AS");
    expect(group).toContain("p.type::text = v_kind");
    expect(group).not.toContain("p.type = v_kind");
    expect(group).toContain("o.kind = 'group_up'");
    expect(group).toContain("people_profile_name_matches");
  });
});
