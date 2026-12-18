import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./featureFlags", async () => {
  const actual = await vi.importActual<typeof import("./featureFlags")>("./featureFlags");
  return {
    ...actual,
    GEOGRAPHIC_PRIVATE_CLIENT_ENABLED: true,
  };
});

const rpc = vi.fn();

vi.mock("./supabaseClient", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

import { publishPreparedContent, type ContentPlaceSelection } from "./contentLocation";

const lasVegas: ContentPlaceSelection = {
  geonameId: 5506956,
  name: "Las Vegas",
  admin1Name: "Nevada",
  countryCode: "US",
  countryName: "United States",
  timeZone: "America/Los_Angeles",
};

const postId = "a5555555-5555-5555-5555-555555555555";

function draftRow(status: string, country: string | null) {
  return {
    data: {
      post: {
        id: postId,
        status,
        discovery_country_code: country,
      },
    },
    error: null,
  };
}

describe("draft-first content publishing", () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it("prepares a draft, assigns the selected city, then publishes that draft", async () => {
    rpc
      .mockResolvedValueOnce(draftRow("draft", null))
      .mockResolvedValueOnce({ data: { post_id: postId }, error: null })
      .mockResolvedValueOnce({
        data: { created: true, status: "published" },
        error: null,
      });

    const result = await publishPreparedContent({
      postId,
      payload: {
        type: "hangout",
        caption: "Evening",
        selected_dates: ["2026-07-16T16:00:00.000Z"],
        activities: [{ title: "Show" }],
      },
      place: lasVegas,
      selectedDatesIso: ["2026-07-16T16:00:00.000Z"],
    });

    expect(rpc.mock.calls.map((call) => call[0])).toEqual([
      "owner_prepare_content_draft",
      "set_post_discovery_place",
      "publish_draft_with_its_place",
    ]);
    const prepared = rpc.mock.calls[0][1] as { p_payload: Record<string, unknown> };
    expect(prepared.p_payload.selected_dates).toBeUndefined();
    expect(prepared.p_payload.activities).toEqual([{ title: "Show" }]);
    const placed = rpc.mock.calls[1][1] as {
      p_place_id: number;
      p_wall_clock: Array<{ hours: number }>;
    };
    expect(placed.p_place_id).toBe(5506956);
    expect(placed.p_wall_clock[0].hours).toBe(new Date("2026-07-16T16:00:00.000Z").getHours());
    expect(result.created).toBe(true);
    expect(result.post.discovery_timezone).toBe("America/Los_Angeles");
  });

  it("leaves the draft in place when the city assignment fails", async () => {
    rpc
      .mockResolvedValueOnce(draftRow("draft", null))
      .mockResolvedValueOnce({ data: null, error: { message: "international publishing is not active" } });

    await expect(
      publishPreparedContent({
        postId,
        payload: { type: "experience", caption: "Note", activities: [{ title: "Stop" }] },
        place: lasVegas,
        selectedDatesIso: [],
      })
    ).rejects.toThrow("The draft was saved, but the city was not assigned.");
    expect(rpc.mock.calls.map((call) => call[0])).toEqual([
      "owner_prepare_content_draft",
      "set_post_discovery_place",
    ]);
  });

  it("does not assign or publish again when the classified post already exists", async () => {
    rpc.mockResolvedValueOnce(draftRow("published", "US"));
    const result = await publishPreparedContent({
      postId,
      payload: { type: "hangout", caption: "Evening", activities: [{ title: "Show" }] },
      place: lasVegas,
      selectedDatesIso: [],
    });
    expect(result.created).toBe(false);
    expect(rpc.mock.calls.map((call) => call[0])).toEqual(["owner_prepare_content_draft"]);
  });
});
