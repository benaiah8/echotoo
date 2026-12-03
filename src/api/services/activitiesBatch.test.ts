import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    rpc: (...args: unknown[]) => rpc(...args),
  },
}));

const hasCachedActivities = vi.fn();
const setCachedActivities = vi.fn();
const markActivitiesPending = vi.fn();
const clearActivitiesPending = vi.fn();

vi.mock("../../lib/activitiesCache", () => ({
  hasCachedActivities: (...args: unknown[]) => hasCachedActivities(...args),
  setCachedActivities: (...args: unknown[]) => setCachedActivities(...args),
  markActivitiesPending: (...args: unknown[]) => markActivitiesPending(...args),
  clearActivitiesPending: (...args: unknown[]) =>
    clearActivitiesPending(...args),
}));

import {
  batchFetchActivitiesForPosts,
  filterPostIdsForActivitiesRpc,
} from "./activitiesBatch";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";
const UUID_C = "33333333-3333-4333-8333-333333333333";

describe("filterPostIdsForActivitiesRpc", () => {
  it("passes valid UUID lists through unchanged (order preserved)", () => {
    expect(filterPostIdsForActivitiesRpc([UUID_A, UUID_B])).toEqual([
      UUID_A,
      UUID_B,
    ]);
  });

  it("keeps only valid UUIDs from mixed lists and preserves first-seen order", () => {
    expect(
      filterPostIdsForActivitiesRpc([
        "draft-local-1",
        UUID_B,
        "1:not-a-uuid",
        UUID_A,
        UUID_B,
        "",
        "   ",
      ])
    ).toEqual([UUID_B, UUID_A]);
  });

  it("returns empty for invalid-only input", () => {
    expect(
      filterPostIdsForActivitiesRpc(["draft-x", "cycle:abc", "nope"])
    ).toEqual([]);
  });
});

describe("batchFetchActivitiesForPosts", () => {
  beforeEach(() => {
    rpc.mockReset();
    hasCachedActivities.mockReset();
    setCachedActivities.mockReset();
    markActivitiesPending.mockReset();
    clearActivitiesPending.mockReset();
    hasCachedActivities.mockReturnValue(false);
    rpc.mockResolvedValue({ data: [], error: null });
  });

  it("sends only valid UUIDs to the RPC and associates cache writes with those ids", async () => {
    rpc.mockResolvedValue({
      data: [
        {
          post_id: UUID_A,
          images: ["https://cdn.example/a.jpg"],
          order_idx: 0,
        },
      ],
      error: null,
    });

    await batchFetchActivitiesForPosts([
      "draft-preview",
      UUID_A,
      "1:" + UUID_C,
      UUID_C,
    ]);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith("get_activities_for_posts_sanitized", {
      p_post_ids: [UUID_A, UUID_C],
    });
    expect(markActivitiesPending).toHaveBeenCalledWith(UUID_A);
    expect(markActivitiesPending).toHaveBeenCalledWith(UUID_C);
    expect(markActivitiesPending).not.toHaveBeenCalledWith("draft-preview");
    expect(setCachedActivities).toHaveBeenCalledWith(UUID_A, [
      { images: ["https://cdn.example/a.jpg"], order_idx: 0 },
    ]);
    expect(setCachedActivities).toHaveBeenCalledWith(UUID_C, []);
    expect(clearActivitiesPending).toHaveBeenCalledWith(UUID_A);
    expect(clearActivitiesPending).toHaveBeenCalledWith(UUID_C);
  });

  it("does not call the RPC for empty or invalid-only lists", async () => {
    await batchFetchActivitiesForPosts([]);
    await batchFetchActivitiesForPosts(["draft-1", "not-uuid"]);
    expect(rpc).not.toHaveBeenCalled();
    expect(markActivitiesPending).not.toHaveBeenCalled();
  });

  it("skips ids already cached and does not RPC when none remain", async () => {
    hasCachedActivities.mockImplementation((id: string) => id === UUID_A);
    await batchFetchActivitiesForPosts([UUID_A]);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("still surfaces genuine RPC failures via existing warn path (no success cache)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    rpc.mockResolvedValue({
      data: null,
      error: { message: "boom", code: "57014" },
    });

    await batchFetchActivitiesForPosts([UUID_A]);

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(setCachedActivities).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(clearActivitiesPending).toHaveBeenCalledWith(UUID_A);
    warn.mockRestore();
  });
});
