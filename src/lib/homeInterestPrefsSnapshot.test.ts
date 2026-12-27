import { beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_INTEREST_PREFERENCES } from "./interestPreferences";
import {
  clearInterestPreferencesSnapshot,
  interestPreferencesLoadFailed,
  markInterestPreferencesLoadFailed,
  readInterestPreferencesSnapshot,
  rememberInterestPreferencesSnapshot,
  resetInterestPreferencesSnapshotForTests,
} from "./homeInterestPrefsSnapshot";

const coffee = {
  ...DEFAULT_INTEREST_PREFERENCES,
  home_interested_tags: ["coffee"],
};

describe("interest preference snapshot", () => {
  beforeEach(() => {
    resetInterestPreferencesSnapshotForTests();
  });

  it("reuses a snapshot only for the same viewer", () => {
    rememberInterestPreferencesSnapshot("viewer-a", coffee);
    expect(readInterestPreferencesSnapshot("viewer-a")?.home_interested_tags).toEqual(["coffee"]);
    expect(readInterestPreferencesSnapshot("viewer-b")).toBeNull();
  });

  it("keeps the last successful snapshot when a later read fails", () => {
    rememberInterestPreferencesSnapshot("viewer-a", coffee);
    markInterestPreferencesLoadFailed("viewer-a");
    expect(interestPreferencesLoadFailed("viewer-a")).toBe(true);
    expect(readInterestPreferencesSnapshot("viewer-a")?.home_interested_tags).toEqual(["coffee"]);
  });

  it("does not invent empty preferences when a read fails with no snapshot", () => {
    markInterestPreferencesLoadFailed("viewer-a");
    expect(readInterestPreferencesSnapshot("viewer-a")).toBeNull();
    expect(interestPreferencesLoadFailed("viewer-a")).toBe(false);
  });

  it("clears another account snapshot on sign-out", () => {
    rememberInterestPreferencesSnapshot("viewer-a", coffee);
    clearInterestPreferencesSnapshot();
    expect(readInterestPreferencesSnapshot("viewer-a")).toBeNull();
  });
});
