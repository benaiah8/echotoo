import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../lib/supabaseClient", () => ({
  supabase: {
    rpc: vi.fn(),
  },
}));

vi.mock("./follows", () => ({
  getViewerAuthUserId: vi.fn(),
}));

import { supabase } from "../../lib/supabaseClient";
import { getViewerAuthUserId } from "./follows";
import {
  clearMyExcludedTags,
  clearMyInterestedTags,
  getMyInterestPreferences,
  markInterestOnboardingComplete,
  saveMyInterestPreferences,
  setMyApplyInterestsToPeople,
  setMyIncludeUntagged,
} from "./interestPreferences";

const rpc = vi.mocked(supabase.rpc);
const getAuth = vi.mocked(getViewerAuthUserId);

const samplePrefs = {
  home_interested_tags: ["coffee"],
  home_excluded_tags: ["loud"],
  home_include_untagged: true,
  apply_interests_to_people: false,
  interest_onboarding_completed: false,
};

describe("interestPreferences service", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuth.mockResolvedValue("user-1");
  });

  it("rejects anonymous read", async () => {
    getAuth.mockResolvedValue(null);
    await expect(getMyInterestPreferences()).rejects.toThrow(
      "Not authenticated"
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it("reads via get_my_interest_preferences", async () => {
    rpc.mockResolvedValue({ data: samplePrefs, error: null } as never);
    const prefs = await getMyInterestPreferences();
    expect(rpc).toHaveBeenCalledWith("get_my_interest_preferences");
    expect(prefs.home_interested_tags).toEqual(["coffee"]);
  });

  it("saves normalized tags and overlapping exclusions win", async () => {
    rpc.mockResolvedValue({
      data: {
        home_interested_tags: ["coffee"],
        home_excluded_tags: ["tea"],
        home_include_untagged: true,
        apply_interests_to_people: false,
        interest_onboarding_completed: false,
      },
      error: null,
    } as never);

    await saveMyInterestPreferences({
      home_interested_tags: ["#Coffee", "Tea"],
      home_excluded_tags: ["tea"],
    });

    expect(rpc).toHaveBeenCalledWith(
      "set_my_interest_preferences",
      expect.objectContaining({
        p_interested_tags: ["coffee", "tea"],
        p_excluded_tags: ["tea"],
      })
    );
  });

  it("clear helpers send empty arrays only for that field", async () => {
    rpc.mockResolvedValue({
      data: {
        ...samplePrefs,
        home_interested_tags: [],
      },
      error: null,
    } as never);

    await clearMyInterestedTags();
    expect(rpc).toHaveBeenCalledWith("set_my_interest_preferences", {
      p_interested_tags: [],
    });

    rpc.mockClear();
    rpc.mockResolvedValue({
      data: { ...samplePrefs, home_excluded_tags: [] },
      error: null,
    } as never);
    await clearMyExcludedTags();
    expect(rpc).toHaveBeenCalledWith("set_my_interest_preferences", {
      p_excluded_tags: [],
    });
  });

  it("toggle helpers only patch booleans", async () => {
    rpc.mockResolvedValue({
      data: { ...samplePrefs, home_include_untagged: false },
      error: null,
    } as never);
    await setMyIncludeUntagged(false);
    expect(rpc).toHaveBeenCalledWith("set_my_interest_preferences", {
      p_include_untagged: false,
    });

    rpc.mockClear();
    rpc.mockResolvedValue({
      data: { ...samplePrefs, apply_interests_to_people: true },
      error: null,
    } as never);
    await setMyApplyInterestsToPeople(true);
    expect(rpc).toHaveBeenCalledWith("set_my_interest_preferences", {
      p_apply_interests_to_people: true,
    });

    rpc.mockClear();
    rpc.mockResolvedValue({
      data: { ...samplePrefs, interest_onboarding_completed: true },
      error: null,
    } as never);
    await markInterestOnboardingComplete();
    expect(rpc).toHaveBeenCalledWith("set_my_interest_preferences", {
      p_interest_onboarding_completed: true,
    });
  });

  it("does not call RPC when patch is empty", async () => {
    rpc.mockResolvedValue({ data: samplePrefs, error: null } as never);
    await saveMyInterestPreferences({});
    // Falls back to get
    expect(rpc).toHaveBeenCalledWith("get_my_interest_preferences");
    expect(rpc).not.toHaveBeenCalledWith(
      "set_my_interest_preferences",
      expect.anything()
    );
  });

  it("surfaces RPC errors", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "Not authenticated" },
    } as never);
    await expect(getMyInterestPreferences()).rejects.toThrow(
      "Not authenticated"
    );
  });
});
