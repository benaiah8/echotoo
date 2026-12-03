import { describe, expect, it } from "vitest";
import {
  appendCombinedDiscoverItems,
  presentCombinedDiscoverItems,
  uniqueCombinedDiscoverItems,
} from "./combinedDiscoverPresentation";
import type {
  CombinedDiscoverItem,
  OpenPlanCandidate,
  PairUpCandidate,
} from "./types";

function event(
  id: string,
  creatorId: string,
  extras?: Partial<PairUpCandidate>
): CombinedDiscoverItem {
  return {
    kind: "event",
    row: {
      opportunity_id: id,
      source_post_id: `post-${id}`,
      creator_id: creatorId,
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
      ...extras,
    },
  };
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

describe("combinedDiscoverPresentation", () => {
  it("preserves server order and dedupes by opportunity id", () => {
    const items = [
      event("e1", "u1"),
      plan("p1"),
      event("e1", "u1"),
      event("e2", "u2"),
    ];
    expect(uniqueCombinedDiscoverItems(items).map((row) => row.row.opportunity_id)).toEqual([
      "e1",
      "p1",
      "e2",
    ]);
    expect(
      appendCombinedDiscoverItems([event("e1", "u1")], [event("e1", "u1"), plan("p1")])
        .map((row) => row.row.opportunity_id)
    ).toEqual(["e1", "p1"]);
  });

  it("groups consecutive events by person and lets plans break runs", () => {
    const blocks = presentCombinedDiscoverItems([
      event("e1", "u1"),
      event("e2", "u1"),
      plan("p1"),
      event("e3", "u1"),
      event("e4", "u2"),
    ]);
    expect(blocks).toHaveLength(4);
    expect(blocks[0]).toMatchObject({
      type: "events",
      appearance: {
        personKey: expect.any(String),
        opportunities: [
          expect.objectContaining({ opportunity_id: "e1" }),
          expect.objectContaining({ opportunity_id: "e2" }),
        ],
      },
    });
    expect(blocks[1]).toMatchObject({
      type: "plan",
      row: { opportunity_id: "p1" },
    });
    expect(blocks[2]).toMatchObject({
      type: "events",
      appearance: {
        opportunities: [expect.objectContaining({ opportunity_id: "e3" })],
      },
    });
    expect(blocks[3]).toMatchObject({
      type: "events",
      appearance: {
        opportunities: [expect.objectContaining({ opportunity_id: "e4" })],
      },
    });
    expect(blocks[0]!.type === "events" && blocks[2]!.type === "events").toBe(true);
    if (blocks[0]!.type === "events" && blocks[2]!.type === "events") {
      expect(blocks[0].appearance.appearanceKey).not.toBe(
        blocks[2].appearance.appearanceKey
      );
    }
  });
});
