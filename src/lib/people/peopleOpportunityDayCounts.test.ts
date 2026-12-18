import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  acceptPeopleDayCountWrite,
  clearPeopleOpportunityDayCountCache,
  loadPeopleOpportunityDayCounts,
  peopleOpportunityDayCountCacheKey,
  peopleOpportunityDayCountView,
} from "./peopleOpportunityDayCountCache";

const rpcMock = vi.fn();
const getSessionMock = vi.fn();

vi.mock("../supabaseClient", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpcMock(...args),
    auth: {
      getSession: () => getSessionMock(),
    },
  },
}));

describe("people opportunity day count client", () => {
  it("keeps Duo independent of the browsing location", () => {
    const cache = readFileSync("src/lib/people/peopleOpportunityDayCountCache.ts", "utf8");
    const query = readFileSync("src/api/queries/getPeopleOpportunityDayCounts.ts", "utf8");
    const sql = readFileSync(
      "supabase/migrations/20270115130000_duo_calendar_without_browsing_city.sql",
      "utf8"
    );
    const peopleFilter = readFileSync("src/pages/people/PeopleFilterSheet.tsx", "utf8");
    expect(cache).toContain('params.surface === "duo" ? "" : discoveryRequestScope()');
    expect(query).toContain('params.surface === "duo"');
    expect(query).toContain('if (params.surface !== "duo")');
    expect(query).toContain("geographicRpcDisposition");
    const duoAt = sql.indexOf("WHERE v_surface = 'duo'");
    const groupAt = sql.indexOf("WHERE v_surface = 'group_new'");
    const duo = sql.slice(duoAt, sql.indexOf("UNION ALL", duoAt));
    expect(duo).not.toContain("discovery_candidate_post_ids");
    expect(duo).toContain("discovery_international_release_enabled()");
    expect(duo).toContain("coalesce(p.status, 'published') = 'published'");
    expect(sql.split("INNER JOIN public.discovery_candidate_post_ids").length - 1).toBe(3);
    expect(sql.lastIndexOf("discovery_candidate_post_ids", groupAt)).toBeGreaterThan(duoAt);
    const deck = sql.slice(sql.indexOf("FUNCTION public.list_pair_up_candidates"));
    expect(deck).toContain("discovery_international_release_enabled()");
    expect(deck).not.toContain("discovery_candidate_post_ids");
    expect(deck).not.toContain("planDiscoveryRpc");
    expect(peopleFilter).toContain('surface !== "duo"');
    expect(peopleFilter).toContain("openDiscoveryLocationSheet({ coverFilters: true })");
    expect(peopleFilter).toContain('locationCoversFilters ? "hidden"');
  });

  beforeEach(() => {
    rpcMock.mockReset();
    getSessionMock.mockReset();
    clearPeopleOpportunityDayCountCache();
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "user-a" } } } });
  });

  it("isolates cache keys by user, surface, month, query, and group kind", () => {
    const base = {
      userId: "user-a",
      surface: "discover_events" as const,
      monthStartYmd: "2026-11-01",
      query: "Ada",
    };
    expect(peopleOpportunityDayCountCacheKey(base)).not.toBe(
      peopleOpportunityDayCountCacheKey({ ...base, userId: "user-b" })
    );
    expect(peopleOpportunityDayCountCacheKey(base)).not.toBe(
      peopleOpportunityDayCountCacheKey({ ...base, surface: "duo" })
    );
    expect(peopleOpportunityDayCountCacheKey(base)).not.toBe(
      peopleOpportunityDayCountCacheKey({ ...base, monthStartYmd: "2026-12-01" })
    );
    expect(peopleOpportunityDayCountCacheKey(base)).not.toBe(
      peopleOpportunityDayCountCacheKey({ ...base, query: "ben" })
    );
    const plans = { ...base, surface: "discover_plans" as const };
    expect(peopleOpportunityDayCountCacheKey(plans)).toBe(
      peopleOpportunityDayCountCacheKey({ ...plans, query: "secret organizer" })
    );
    expect(
      peopleOpportunityDayCountCacheKey({
        ...base,
        surface: "group_new",
        sourceKind: "hangout",
      })
    ).not.toBe(
      peopleOpportunityDayCountCacheKey({
        ...base,
        surface: "group_new",
        sourceKind: "experience",
      })
    );
  });

  it("drops the previous surface while a new key is loading", () => {
    const ready = {
      status: "ready" as const,
      countsByYmd: new Map([["2026-11-02", 3]]),
    };
    expect(
      peopleOpportunityDayCountView({
        enabled: true,
        requestKey: "duo|2026-11",
        previousKey: "discover_events|2026-11",
        previous: ready,
        peeked: null,
      })
    ).toEqual({ status: "loading" });
  });

  it("rejects a superseded write and an unknown surface", async () => {
    expect(
      acceptPeopleDayCountWrite({
        requestKey: "a",
        activeKey: "b",
        generation: 1,
        activeGeneration: 1,
      })
    ).toBe(false);
    expect(
      acceptPeopleDayCountWrite({
        requestKey: "a",
        activeKey: "a",
        generation: 1,
        activeGeneration: 2,
      })
    ).toBe(false);

    const unsupported = await loadPeopleOpportunityDayCounts({
      surface: "group_yours",
      monthYmd: "2026-11-01",
    });
    expect(unsupported.status).toBe("error");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("shares one Plans request and does not send the organizer query", async () => {
    let resolveRpc: (value: unknown) => void = () => {};
    rpcMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveRpc = resolve;
        })
    );

    const first = loadPeopleOpportunityDayCounts({
      surface: "discover_plans",
      monthYmd: "2026-11-18",
      query: "Ada",
    });
    await vi.waitFor(() => {
      expect(rpcMock).toHaveBeenCalledTimes(1);
    });
    const second = loadPeopleOpportunityDayCounts({
      surface: "discover_plans",
      monthYmd: "2026-11-18",
      query: "Ben",
    });
    expect(rpcMock).toHaveBeenCalledTimes(1);
    expect(rpcMock.mock.calls[0]?.[1]).toEqual({
      p_month_start: "2026-11-01",
      p_surface: "discover_plans",
    });

    resolveRpc({
      data: [
        { day: "2026-11-01", opportunity_count: 0 },
        { day: "2026-11-02", opportunity_count: 4 },
      ],
      error: null,
    });
    const [a, b] = await Promise.all([first, second]);
    expect(a.status).toBe("ready");
    expect(b.status).toBe("ready");
    if (a.status === "ready") expect(a.countsByYmd.get("2026-11-02")).toBe(4);
  });

  it("does not cache an aborted request", async () => {
    const controller = new AbortController();
    controller.abort();
    const stopped = await loadPeopleOpportunityDayCounts({
      surface: "duo",
      monthYmd: "2026-11-01",
      signal: controller.signal,
    });
    expect(stopped.status).toBe("error");
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("does not let a superseded request overwrite the cache", async () => {
    const resolvers: Array<(value: unknown) => void> = [];
    rpcMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        })
    );
    const first = loadPeopleOpportunityDayCounts({
      surface: "duo",
      monthYmd: "2026-12-01",
    });
    await vi.waitFor(() => expect(resolvers).toHaveLength(1));
    const second = loadPeopleOpportunityDayCounts({
      surface: "duo",
      monthYmd: "2026-12-01",
      forceRefresh: true,
    });
    await vi.waitFor(() => expect(resolvers).toHaveLength(2));
    resolvers[0]?.({
      data: [{ day: "2026-12-01", opportunity_count: 1 }],
      error: null,
    });
    resolvers[1]?.({
      data: [{ day: "2026-12-01", opportunity_count: 9 }],
      error: null,
    });
    const [stale, fresh] = await Promise.all([first, second]);
    expect(stale.status).toBe("error");
    expect(fresh.status).toBe("ready");
    if (fresh.status === "ready") expect(fresh.countsByYmd.get("2026-12-01")).toBe(9);

    const cached = await loadPeopleOpportunityDayCounts({
      surface: "duo",
      monthYmd: "2026-12-01",
    });
    expect(cached.status).toBe("ready");
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });

  it("returns empty when every day is zero and does not cache across users", async () => {
    rpcMock.mockResolvedValue({
      data: [{ day: "2026-11-01", opportunity_count: 0 }],
      error: null,
    });
    const empty = await loadPeopleOpportunityDayCounts({
      surface: "discover_events",
      monthYmd: "2026-11-01",
    });
    expect(empty.status).toBe("empty");

    getSessionMock.mockResolvedValue({ data: { session: { user: { id: "user-b" } } } });
    rpcMock.mockResolvedValue({
      data: [{ day: "2026-11-01", opportunity_count: 2 }],
      error: null,
    });
    const other = await loadPeopleOpportunityDayCounts({
      surface: "discover_events",
      monthYmd: "2026-11-01",
    });
    expect(other.status).toBe("ready");
    expect(rpcMock).toHaveBeenCalledTimes(2);
  });
});
