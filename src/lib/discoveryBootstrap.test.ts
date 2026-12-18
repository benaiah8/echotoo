import { describe, expect, it } from "vitest";
import { decidePreferenceRestore, type ServerDiscoveryPreference } from "./discoveryBootstrap";

const chosen: ServerDiscoveryPreference = {
  origin: "chosen",
  mode: "manual",
  countryCode: "US",
  placeId: 5506956,
  radiusMeters: 50000,
  timeZone: "America/Los_Angeles",
  latitude: 36.17,
  longitude: -115.14,
  updatedAt: "2026-12-10T12:00:00+00:00",
};

const legacy: ServerDiscoveryPreference = {
  ...chosen,
  origin: "legacy_addis",
  countryCode: null,
  placeId: null,
  latitude: null,
  longitude: null,
  updatedAt: "2026-12-01T00:00:00+00:00",
};

const empty = { classified: null, serverUpdatedAt: null, localChoiceAt: null };

describe("preference restoration", () => {
  it("keeps an established account on the inherited city when this device has no key", () => {
    expect(decidePreferenceRestore({
      requestFailed: false,
      preference: legacy,
      local: empty,
      choiceEpochAtStart: 0,
      choiceEpochNow: 0,
    }).action).toBe("apply-server");
  });

  it("keeps a saved manual city and a newer server row over a stale device copy", () => {
    const same = decidePreferenceRestore({
      requestFailed: false,
      preference: chosen,
      local: { classified: "chosen", serverUpdatedAt: chosen.updatedAt, localChoiceAt: null },
      choiceEpochAtStart: 1,
      choiceEpochNow: 1,
    });
    const newer = decidePreferenceRestore({
      requestFailed: false,
      preference: { ...chosen, updatedAt: "2026-12-11T00:00:00+00:00" },
      local: { classified: "chosen", serverUpdatedAt: chosen.updatedAt, localChoiceAt: 1 },
      choiceEpochAtStart: 1,
      choiceEpochNow: 1,
    });
    expect(same.action).toBe("keep-local");
    expect(newer.action).toBe("apply-server");
  });

  it("does not let a late response replace a newer explicit choice", () => {
    expect(decidePreferenceRestore({
      requestFailed: false,
      preference: chosen,
      local: { classified: "chosen", serverUpdatedAt: null, localChoiceAt: 5 },
      choiceEpochAtStart: 1,
      choiceEpochNow: 2,
    }).action).toBe("keep-local");
  });

  it("leaves a new account unresolved and does not treat a failed read as no row", () => {
    expect(decidePreferenceRestore({
      requestFailed: false,
      preference: null,
      local: empty,
      choiceEpochAtStart: 0,
      choiceEpochNow: 0,
    }).action).toBe("unresolved");
    expect(decidePreferenceRestore({
      requestFailed: true,
      preference: null,
      local: empty,
      choiceEpochAtStart: 0,
      choiceEpochNow: 0,
    }).action).toBe("failed");
    expect(decidePreferenceRestore({
      requestFailed: true,
      preference: null,
      local: { classified: "chosen", serverUpdatedAt: chosen.updatedAt, localChoiceAt: null },
      choiceEpochAtStart: 0,
      choiceEpochNow: 0,
    }).action).toBe("keep-local");
  });

  it("keeps a pending local choice ahead of a newer server row", () => {
    expect(decidePreferenceRestore({
      requestFailed: false,
      preference: { ...chosen, updatedAt: "2026-12-12T00:00:00+00:00" },
      local: {
        classified: "chosen",
        serverUpdatedAt: chosen.updatedAt,
        localChoiceAt: null,
        choicePending: true,
      },
      choiceEpochAtStart: 3,
      choiceEpochNow: 3,
    }).action).toBe("keep-local");
  });

  it("keeps an unsynced device choice when the server still has the inherited row", () => {
    expect(decidePreferenceRestore({
      requestFailed: false,
      preference: legacy,
      local: { classified: "chosen", serverUpdatedAt: null, localChoiceAt: 9 },
      choiceEpochAtStart: 1,
      choiceEpochNow: 1,
    }).action).toBe("keep-local");
  });
});
