import { describe, expect, it } from "vitest";
import {
  discoverPairUpDeckOwnsPresentation,
  pairUpActivationShouldForceProfileRefresh,
  pairUpProfileUpdateDisposition,
  pairUpSurfaceActive,
} from "./pairUpProfileRefresh";

describe("pairUp profile update ownership", () => {
  it("does not revalidate a hidden or inactive deck", () => {
    expect(
      pairUpSurfaceActive({
        peopleActive: false,
        enabled: true,
        followBrowsing: true,
      })
    ).toBe(false);
    expect(
      pairUpProfileUpdateDisposition({
        hasUser: true,
        ownDiscoverDisabled: false,
        surfaceActive: false,
      })
    ).toBe("defer");
    expect(
      pairUpActivationShouldForceProfileRefresh({
        deferred: true,
        surfaceActive: false,
        softStale: true,
      })
    ).toBe(false);
  });

  it("revalidates when the deck is the visible surface", () => {
    const surfaceActive = pairUpSurfaceActive({
      peopleActive: true,
      enabled: true,
      followBrowsing: true,
    });
    expect(surfaceActive).toBe(true);
    expect(
      pairUpProfileUpdateDisposition({
        hasUser: true,
        ownDiscoverDisabled: false,
        surfaceActive,
      })
    ).toBe("revalidate");
  });

  it("forces one refresh on the next activation after a deferred update", () => {
    expect(
      pairUpActivationShouldForceProfileRefresh({
        deferred: true,
        surfaceActive: true,
        softStale: false,
      })
    ).toBe(true);
  });

  it("keeps soft-stale refresh on an active surface and ignores a signed-out event", () => {
    expect(
      pairUpActivationShouldForceProfileRefresh({
        deferred: false,
        surfaceActive: true,
        softStale: true,
      })
    ).toBe(true);
    expect(
      pairUpProfileUpdateDisposition({
        hasUser: false,
        ownDiscoverDisabled: false,
        surfaceActive: true,
      })
    ).toBe("ignore");
  });

  it("treats only the standalone Events and Plans lists as this deck", () => {
    expect(discoverPairUpDeckOwnsPresentation("events")).toBe(true);
    expect(discoverPairUpDeckOwnsPresentation("plans")).toBe(true);
    expect(discoverPairUpDeckOwnsPresentation("combined")).toBe(false);
    expect(discoverPairUpDeckOwnsPresentation("today-events")).toBe(false);
    expect(discoverPairUpDeckOwnsPresentation("today-both")).toBe(false);
    expect(discoverPairUpDeckOwnsPresentation("today-plans")).toBe(false);
  });

  it("resets local state when own discover is disabled, without a fetch", () => {
    expect(
      pairUpProfileUpdateDisposition({
        hasUser: true,
        ownDiscoverDisabled: true,
        surfaceActive: true,
      })
    ).toBe("reset");
  });
});
