/**
 * Phase 4C — Combined progressive presentation contracts (define before wire).
 */
import { describe, expect, it } from "vitest";
import {
  areDiscoverAcceptedRowIdsEqual,
  planDiscoverPresentationChunks,
  planDiscoverStagedSession,
  refreshDiscoverPresentedRowsFromAccepted,
  shouldSkipEquivalentDiscoverStaging,
} from "./discoverStagedPresentation";
import {
  presentCombinedDiscoverItems,
  type CombinedDiscoverItem,
} from "./combinedDiscoverPresentation";
import {
  COMBINED_STAGED_PRESENT_ENV,
  fromCombinedStagedRows,
  isCombinedDiscoverStagedPresentationEnabled,
  shouldGateCombinedRpcPaginationForStaging,
  shouldUseCombinedDiscoverStagedPresentation,
  toCombinedStagedRows,
  __setCombinedStagedPresentForTests,
} from "./combinedDiscoverStagedPresentation";
import type { OpenPlanCandidate, PairUpCandidate } from "./types";

function event(id: string, creator: string): CombinedDiscoverItem {
  const row: PairUpCandidate = {
    opportunity_id: id,
    source_post_id: `post-${id}`,
    creator_id: creator,
    description: null,
    discoverable_until: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    display_name: "Ada",
    username: "ada",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    expressed_by_me: false,
    duo_match_state: "none",
    duo_commented_by_me: false,
    viewer_has_active_pair_up: false,
    profile_id: null,
    bio: null,
    source_caption: null,
    source_type: "hangout",
    source_created_at: null,
    source_selected_dates: [],
    source_is_recurring: null,
    source_recurrence_days: [],
    is_seen: false,
  };
  return { kind: "event", row };
}

function plan(id: string): CombinedDiscoverItem {
  const row: OpenPlanCandidate = {
    opportunity_id: id,
    source_post_id: `post-${id}`,
    description: null,
    occurs_at: "2026-11-22T12:00:00.000Z",
    occurs_time_explicit: true,
    discoverable_until: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    bio: null,
    display_name: null,
    source_caption: "Plan",
    source_type: null,
    my_request_status: null,
  };
  return { kind: "plan", row };
}

describe("combinedDiscoverStagedPresentation gate", () => {
  it("defaults on unless the rebuild rollback env is false", () => {
    __setCombinedStagedPresentForTests(null);
    expect(COMBINED_STAGED_PRESENT_ENV).toBe("VITE_COMBINED_STAGED_PRESENT");
    expect(isCombinedDiscoverStagedPresentationEnabled()).toBe(true);
    __setCombinedStagedPresentForTests(false);
    expect(isCombinedDiscoverStagedPresentationEnabled()).toBe(false);
    __setCombinedStagedPresentForTests(true);
    expect(isCombinedDiscoverStagedPresentationEnabled()).toBe(true);
    expect(
      shouldUseCombinedDiscoverStagedPresentation({
        enabled: true,
        rpcMode: true,
        acceptedCount: 0,
      })
    ).toBe(false);
    expect(
      shouldUseCombinedDiscoverStagedPresentation({
        enabled: true,
        rpcMode: true,
        acceptedCount: 1,
      })
    ).toBe(false);
    expect(
      shouldUseCombinedDiscoverStagedPresentation({
        enabled: true,
        rpcMode: true,
        acceptedCount: 5,
      })
    ).toBe(true);
    expect(
      shouldUseCombinedDiscoverStagedPresentation({
        enabled: true,
        rpcMode: false,
        acceptedCount: 5,
      })
    ).toBe(false);
    __setCombinedStagedPresentForTests(null);
  });
});

describe("combined staged row adapter + ranking fidelity", () => {
  it("round-trips zero/one/multiple mixed items preserving server order", () => {
    expect(fromCombinedStagedRows(toCombinedStagedRows([]))).toEqual([]);
    const one = [event("e1", "u1")];
    expect(fromCombinedStagedRows(toCombinedStagedRows(one))).toEqual(one);
    const mixed = [
      event("e1", "u1"),
      event("e2", "u1"),
      plan("p1"),
      event("e3", "u2"),
    ];
    const staged = toCombinedStagedRows(mixed);
    expect(staged.map((row) => row.opportunity_id)).toEqual([
      "e1",
      "e2",
      "p1",
      "e3",
    ]);
    expect(fromCombinedStagedRows(staged)).toEqual(mixed);
  });

  it("keeps appearance keys stable as consecutive events grow across chunks", () => {
    const full = [
      event("e1", "u1"),
      event("e2", "u1"),
      plan("p1"),
      event("e3", "u1"),
    ];
    const prefix1 = presentCombinedDiscoverItems(full.slice(0, 1));
    const prefix2 = presentCombinedDiscoverItems(full.slice(0, 2));
    const all = presentCombinedDiscoverItems(full);
    expect(prefix1[0]?.type).toBe("events");
    expect(prefix2[0]?.type).toBe("events");
    if (prefix1[0]?.type === "events" && prefix2[0]?.type === "events") {
      expect(prefix1[0].appearance.appearanceKey).toBe(
        prefix2[0].appearance.appearanceKey
      );
      expect(prefix2[0].appearance.opportunities.map((r) => r.opportunity_id)).toEqual([
        "e1",
        "e2",
      ]);
    }
    expect(all.map((b) => b.type)).toEqual(["events", "plan", "events"]);
    if (all[0]?.type === "events" && prefix2[0]?.type === "events") {
      expect(all[0].appearance.appearanceKey).toBe(
        prefix2[0].appearance.appearanceKey
      );
    }
  });

  it("plans break runs so chunk boundaries do not merge across plans", () => {
    const items = [event("e1", "u1"), plan("p1"), event("e2", "u1")];
    const blocks = presentCombinedDiscoverItems(items);
    expect(blocks).toHaveLength(3);
    expect(blocks[0]?.type).toBe("events");
    expect(blocks[1]?.type).toBe("plan");
    expect(blocks[2]?.type).toBe("events");
    if (blocks[0]?.type === "events" && blocks[2]?.type === "events") {
      expect(blocks[0].appearance.appearanceKey).not.toBe(
        blocks[2].appearance.appearanceKey
      );
    }
  });
});

describe("combined staging reuses Discover session planners", () => {
  it("plans keep_prefix on pagination append without reshuffling", () => {
    const accepted = toCombinedStagedRows([
      event("e1", "u1"),
      event("e2", "u1"),
      plan("p1"),
      event("e3", "u2"),
      plan("p2"),
    ]);
    const presented = accepted.slice(0, 2);
    const session = planDiscoverStagedSession(accepted, presented);
    expect(session.mode).toBe("keep_prefix");
    expect(session.immediate.map((r) => r.opportunity_id)).toEqual([
      "e1",
      "e2",
    ]);
    expect(session.remaining.map((r) => r.opportunity_id)).toEqual([
      "p1",
      "e3",
      "p2",
    ]);
    expect(
      planDiscoverPresentationChunks(session.remaining.length).length
    ).toBeGreaterThan(0);
  });

  it("refreshes same-id content without length churn", () => {
    const presented = toCombinedStagedRows([event("e1", "u1"), plan("p1")]);
    const baseEvent = event("e1", "u1");
    if (baseEvent.kind !== "event") throw new Error("expected event");
    const updatedEvent: CombinedDiscoverItem = {
      kind: "event",
      row: { ...baseEvent.row, source_caption: "updated" },
    };
    const acceptedRows = toCombinedStagedRows([updatedEvent, plan("p1")]);
    const refreshed = refreshDiscoverPresentedRowsFromAccepted(
      presented,
      acceptedRows
    );
    expect(refreshed.changed).toBe(true);
    expect(refreshed.rows).toHaveLength(2);
    expect(refreshed.rows[0]!.item.kind).toBe("event");
    if (refreshed.rows[0]!.item.kind === "event") {
      expect(refreshed.rows[0]!.item.row.source_caption).toBe("updated");
    }
    expect(
      areDiscoverAcceptedRowIdsEqual(refreshed.rows, acceptedRows.slice(0, 2))
    ).toBe(true);
  });

  it("skips equivalent staging restarts when already covering accepted", () => {
    expect(
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: "2:e1,e2",
        activeSignature: "2:e1,e2",
        presentedCount: 2,
        acceptedCount: 2,
        stagingActive: false,
      })
    ).toBe(true);
  });
});

describe("combined pagination vs staging gate", () => {
  it("blocks settle-rearm / loadMore while staging withholds presented rows", () => {
    expect(
      shouldGateCombinedRpcPaginationForStaging({
        stagingActive: true,
        presentedCount: 2,
        acceptedCount: 10,
      })
    ).toBe(true);
    expect(
      shouldGateCombinedRpcPaginationForStaging({
        stagingActive: false,
        presentedCount: 10,
        acceptedCount: 10,
      })
    ).toBe(false);
    expect(
      shouldGateCombinedRpcPaginationForStaging({
        stagingActive: false,
        presentedCount: 4,
        acceptedCount: 10,
      })
    ).toBe(true);
  });
});
