import { describe, expect, it } from "vitest";
import {
  applyPublishingSchedule,
  browsingPlaceSuggestion,
  contentPlaceClock,
  devicePlaceSuggestion,
  cityPickFollowUp,
  contentCanvasCityVisible,
  editedAssignmentNeedsPlaceWrite,
  geographicAssignmentDroppedFor,
  explicitRemoteContentCity,
  remotePostNeedsDateConfirmation,
  planEditedGeographicSave,
  resetPendingContentPlaceForTests,
  resolveContentLocationDefault,
  setPendingContentPlace,
  syncComposerPlace,
  type ContentPlaceSelection,
} from "./contentLocation";
import { getPostScheduleLabel } from "./postScheduleLabel";
import { wallTimeToUtc } from "./timeZones";
import { legacyDiscoveryIdentity, type DiscoveryIdentity } from "./discoveryIdentity";
import type { DiscoveryLocationState } from "./discoveryLocation";

const lasVegas: ContentPlaceSelection = {
  geonameId: 5506956,
  name: "Las Vegas",
  admin1Name: "Nevada",
  countryCode: "US",
  countryName: "United States",
  timeZone: "America/Los_Angeles",
};

const guadalajara: ContentPlaceSelection = {
  geonameId: 4005539,
  name: "Guadalajara",
  admin1Name: "Jalisco",
  countryCode: "MX",
  countryName: "Mexico",
  timeZone: "America/Mexico_City",
};

const addis: ContentPlaceSelection = {
  geonameId: 344979,
  name: "Addis Ababa",
  admin1Name: "Addis Ababa",
  countryCode: "ET",
  countryName: "Ethiopia",
  timeZone: "Africa/Addis_Ababa",
};

function state(partial: Partial<DiscoveryLocationState>): DiscoveryLocationState {
  return {
    basis: "inherited",
    source: "legacy",
    label: null,
    permission: "unknown",
    offline: false,
    lastAttemptAt: null,
    lastFix: null,
    identity: legacyDiscoveryIdentity,
    ...partial,
  };
}

describe("content location defaults", () => {
  it("uses an explicit city ahead of a managed publishing city", () => {
    const resolved = resolveContentLocationDefault({
      explicit: lasVegas,
      managed: addis,
      device: guadalajara,
      browsing: addis,
      assigned: true,
      kind: "post",
    });
    expect(resolved).toEqual({ place: lasVegas, source: "explicit" });
  });

  it("uses the assigned account city and ignores the manager browsing city", () => {
    const resolved = resolveContentLocationDefault({
      explicit: null,
      managed: lasVegas,
      device: guadalajara,
      browsing: addis,
      assigned: true,
      kind: "post",
    });
    expect(resolved).toEqual({ place: lasVegas, source: "managed" });
  });

  it("requires a city when a managed account has none", () => {
    const resolved = resolveContentLocationDefault({
      explicit: null,
      managed: null,
      device: guadalajara,
      browsing: addis,
      assigned: true,
      kind: "post",
    });
    expect(resolved.source).toBe("required");
    expect(resolved.place).toBeNull();
  });

  it("uses a confirmed device city for a normal post and ignores the browsing city", () => {
    const resolved = resolveContentLocationDefault({
      explicit: null,
      managed: null,
      device: guadalajara,
      browsing: lasVegas,
      assigned: false,
      kind: "post",
    });
    expect(resolved).toEqual({ place: guadalajara, source: "device" });
  });

  it("asks for a city when the only location is a browsing choice", () => {
    const resolved = resolveContentLocationDefault({
      explicit: null,
      managed: null,
      device: null,
      browsing: lasVegas,
      assigned: false,
      kind: "post",
    });
    expect(resolved).toEqual({ place: null, source: "required" });
  });

  it("lets an event city be chosen explicitly and does not copy the device city", () => {
    const automatic = resolveContentLocationDefault({
      explicit: null,
      managed: null,
      device: guadalajara,
      browsing: lasVegas,
      assigned: false,
      kind: "event",
    });
    const chosen = resolveContentLocationDefault({
      explicit: lasVegas,
      managed: null,
      device: guadalajara,
      browsing: guadalajara,
      assigned: false,
      kind: "event",
    });
    expect(automatic).toEqual({ place: null, source: "required" });
    expect(chosen).toEqual({ place: lasVegas, source: "explicit" });
  });

  it("keeps an explicit earlier city ahead of the current device city", () => {
    const resolved = resolveContentLocationDefault({
      explicit: lasVegas,
      managed: null,
      device: guadalajara,
      browsing: guadalajara,
      assigned: false,
      kind: "post",
    });
    expect(resolved).toEqual({ place: lasVegas, source: "explicit" });
  });

  it("does not suggest Addis from an inherited or unresolved identity", () => {
    const inherited = state({
      basis: "inherited",
      label: "Addis Ababa",
      identity: {
        ...legacyDiscoveryIdentity,
        placeId: 344979,
        countryCode: "ET",
      } as DiscoveryIdentity,
    });
    const unresolved = state({
      basis: "unresolved",
      identity: { ...legacyDiscoveryIdentity, mode: "unset", timeZone: null },
    });
    expect(browsingPlaceSuggestion(inherited)).toBeNull();
    expect(browsingPlaceSuggestion(unresolved)).toBeNull();
    expect(devicePlaceSuggestion(state({
      source: "manual",
      basis: "chosen",
      label: "Las Vegas",
      identity: {
        ...legacyDiscoveryIdentity,
        mode: "international",
        placeId: 5506956,
        countryCode: "US",
        timeZone: "America/Los_Angeles",
      },
    }))).toBeNull();
    expect(devicePlaceSuggestion(state({
      source: "automatic",
      basis: "chosen",
      label: "Guadalajara",
      identity: {
        ...legacyDiscoveryIdentity,
        mode: "international",
        placeId: 4005539,
        countryCode: "MX",
        timeZone: "America/Mexico_City",
      },
    }))?.name).toBe("Guadalajara");
    expect(devicePlaceSuggestion(state({
      source: "automatic",
      basis: "chosen",
      label: "Las Vegas (Vegas), Nevada, United States",
      identity: {
        ...legacyDiscoveryIdentity,
        mode: "international",
        placeId: 5506956,
        countryCode: "US",
        timeZone: "America/Los_Angeles",
      },
    }))?.name).toBe("Las Vegas");
  });

  it("leaves the production schedule unchanged while publishing is disabled", () => {
    const dates = ["2026-07-16T02:00:00.000Z"];
    expect(applyPublishingSchedule(dates)).toBe(dates);
  });

  it("names the event zone only when it differs from the discovery zone", () => {
    const different = getPostScheduleLabel({
      type: "experience",
      createdAt: "2026-07-15T12:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      eventTimeZone: "America/Los_Angeles",
    });
    const same = getPostScheduleLabel({
      type: "experience",
      createdAt: "2026-07-15T12:00:00.000Z",
      timeZone: "Africa/Addis_Ababa",
      eventTimeZone: "Africa/Addis_Ababa",
    });
    expect(different.label).toContain("Times are Pacific Time");
    expect(same.label).not.toContain("Times are");
  });

  it("requires a city when a normal post has no confirmed device city", () => {
    expect(
      syncComposerPlace({
        kind: "post",
        explicit: null,
        device: null,
        keepSaved: false,
      })
    ).toEqual({ place: null, source: "required" });
    expect(
      syncComposerPlace({
        kind: "post",
        explicit: null,
        device: guadalajara,
        keepSaved: false,
      })
    ).toEqual({ place: guadalajara, source: "device" });
    expect(
      syncComposerPlace({
        kind: "event",
        explicit: lasVegas,
        device: addis,
        keepSaved: false,
      }).place?.name
    ).toBe("Las Vegas");
    expect(
      syncComposerPlace({
        kind: "post",
        explicit: null,
        device: addis,
        keepSaved: true,
      }).source
    ).toBe("kept");
  });

  it("shows a remote city and an event city, and keeps a local post clear", () => {
    expect(contentCanvasCityVisible({
      kind: "post",
      source: "device",
      placeId: 344979,
      devicePlaceId: 344979,
    })).toBe(false);
    expect(contentCanvasCityVisible({
      kind: "post",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
    })).toBe(true);
    expect(contentCanvasCityVisible({
      kind: "event",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
    })).toBe(true);
    expect(explicitRemoteContentCity({
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
    })).toBe(true);
    expect(explicitRemoteContentCity({
      source: "device",
      placeId: 344979,
      devicePlaceId: 344979,
    })).toBe(false);
    expect(remotePostNeedsDateConfirmation({
      editing: false,
      kind: "post",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
      hasSchedule: false,
    })).toBe(true);
    expect(remotePostNeedsDateConfirmation({
      editing: false,
      kind: "post",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
      hasSchedule: true,
    })).toBe(false);
    expect(remotePostNeedsDateConfirmation({
      editing: true,
      kind: "post",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
      hasSchedule: false,
    })).toBe(false);
    expect(remotePostNeedsDateConfirmation({
      editing: false,
      kind: "event",
      source: "explicit",
      placeId: 5506956,
      devicePlaceId: 344979,
      hasSchedule: false,
    })).toBe(false);
    expect(cityPickFollowUp({ kind: "event", hasSchedule: false })).toBe("date");
    expect(cityPickFollowUp({ kind: "event", hasSchedule: true })).toBe("none");
    expect(cityPickFollowUp({ kind: "post", hasSchedule: false })).toBe("none");
  });

  it("keeps a Las Vegas wall time out of the Addis zone", () => {
    const wall = { year: 2026, month: 7, day: 16, hours: 19, minutes: 0 };
    const vegas = wallTimeToUtc(wall, "America/Los_Angeles").utc.toISOString();
    const addisTime = wallTimeToUtc(wall, "Africa/Addis_Ababa").utc.toISOString();
    expect(vegas).not.toBe(addisTime);
    expect(vegas).toBe("2026-07-17T02:00:00.000Z");
  });

  it("rewrites an edited city or schedule and leaves an unchanged assignment alone", () => {
    const saved = ["2026-07-17T02:00:00.000Z"];
    expect(
      editedAssignmentNeedsPlaceWrite({
        placeId: 5506956,
        dates: saved,
        originalPlaceId: 5506956,
        originalDates: ["2026-07-17T02:00:00+00:00"],
      })
    ).toBe(false);
    expect(
      editedAssignmentNeedsPlaceWrite({
        placeId: 5506956,
        dates: ["2026-07-17T03:00:00.000Z"],
        originalPlaceId: 5506956,
        originalDates: saved,
      })
    ).toBe(true);
    expect(
      editedAssignmentNeedsPlaceWrite({
        placeId: 344979,
        dates: saved,
        originalPlaceId: 5506956,
        originalDates: saved,
      })
    ).toBe(true);
    setPendingContentPlace(lasVegas);
    expect(planEditedGeographicSave(saved)).toEqual({
      omitSchedule: false,
      attachPlace: false,
    });
    resetPendingContentPlaceForTests();
  });

  it("blocks an ordinary publish only when an assigned city would be discarded", () => {
    expect(geographicAssignmentDroppedFor({
      clientEnabled: true,
      writesEnabled: false,
      hasPlace: true,
    })).toBe(true);
    expect(geographicAssignmentDroppedFor({
      clientEnabled: true,
      writesEnabled: false,
      hasPlace: false,
    })).toBe(false);
    expect(geographicAssignmentDroppedFor({
      clientEnabled: true,
      writesEnabled: true,
      hasPlace: true,
    })).toBe(false);
    expect(geographicAssignmentDroppedFor({
      clientEnabled: false,
      writesEnabled: false,
      hasPlace: true,
    })).toBe(false);
  });

  it("keeps the place timezone for a later scheduling group", () => {
    expect(contentPlaceClock(lasVegas)).toEqual({
      placeId: 5506956,
      timeZone: "America/Los_Angeles",
    });
  });
});
