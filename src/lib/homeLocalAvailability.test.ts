import { describe, expect, it } from "vitest";
import {
  homeAvailabilityMessage,
  isCityAvailabilityRequest,
  readHomeLocalAvailability,
  type HomeLocalAvailability,
} from "./homeLocalAvailability";

const ready = (value: Omit<HomeLocalAvailability, "scope"> & { scope?: string }) => ({
  status: "ready" as const,
  value: { scope: "paris", ...value },
});

describe("home local availability", () => {
  it("shows followed posts in a quiet city without repeating an empty feed", () => {
    const message = homeAvailabilityMessage({
      geographic: true,
      mode: "international",
      filtered: false,
      closed: false,
      city: "Paris",
      scope: "paris",
      availability: ready({ localPostCount: 0, localUpcomingEventCount: 0, feedCount: 3 }),
    });
    expect(message).toEqual({
      kind: "quiet",
      title: "It's quiet in Paris",
      body: "No local posts or upcoming events yet. You're seeing posts from people you follow.",
    });
    expect(
      homeAvailabilityMessage({
        geographic: true,
        mode: "international",
        filtered: false,
        closed: false,
        city: "Paris",
        scope: "paris",
        availability: ready({ localPostCount: 0, localUpcomingEventCount: 0, feedCount: 0 }),
      })
    ).toBeNull();
  });

  it("shows missing events only when local posts exist", () => {
    expect(
      homeAvailabilityMessage({
        geographic: true,
        mode: "ethiopia",
        filtered: false,
        closed: false,
        city: "Addis Ababa",
        scope: "paris",
        availability: ready({
          scope: "paris",
          localPostCount: 4,
          localUpcomingEventCount: 0,
          feedCount: 4,
        }),
      })?.kind
    ).toBe("no-events");
    expect(
      homeAvailabilityMessage({
        geographic: true,
        mode: "international",
        filtered: false,
        closed: false,
        city: "Paris",
        scope: "paris",
        availability: ready({ localPostCount: 2, localUpcomingEventCount: 1, feedCount: 3 }),
      })
    ).toBeNull();
  });

  it("hides the notice for filters, legacy, failure, loading, and another city", () => {
    const base = {
      geographic: true,
      mode: "international" as const,
      filtered: false,
      closed: false,
      city: "Paris",
      scope: "paris",
      availability: ready({ localPostCount: 0, localUpcomingEventCount: 0, feedCount: 2 }),
    };
    expect(homeAvailabilityMessage({ ...base, filtered: true })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, mode: "legacy" })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, mode: "unset" })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, closed: true })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, geographic: false })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, availability: { status: "unavailable", scope: "paris" } })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, availability: { status: "empty" } })).toBeNull();
    expect(homeAvailabilityMessage({ ...base, scope: "lyon" })).toBeNull();
  });

  it("accepts only an unfiltered first page and ignores an older response", () => {
    expect(isCityAvailabilityRequest({ offset: 0 })).toBe(true);
    expect(isCityAvailabilityRequest({ offset: 12 })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, type: "hangout" })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, tags: ["music"] })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, search: "coffee" })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, friendsOnly: true })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, occursOn: "2026-12-18" })).toBe(false);
    expect(isCityAvailabilityRequest({ offset: 0, includeUntagged: false })).toBe(false);
    expect(readHomeLocalAvailability({ count: 3 })).toBeNull();
    expect(readHomeLocalAvailability({
      local_post_count: 0,
      local_upcoming_event_count: 0,
      count: 3,
    })).toMatchObject({ localPostCount: 0, localUpcomingEventCount: 0, feedCount: 3 });
  });
});
