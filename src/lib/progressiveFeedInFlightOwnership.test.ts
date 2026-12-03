/**
 * Phase 2B: ownership-safe in-flight pin + timeout cleanup plans.
 */
import { describe, expect, it } from "vitest";
import {
  claimInFlightOffset,
  createInFlightOffsetOwners,
  planLoadMoreTimeoutCleanup,
  releaseInFlightOffsetIfOwner,
} from "./progressiveFeedInFlightOwnership";
import {
  claimFeedLoadingLease,
  createFeedLoadingLease,
  expireFeedLoadingLease,
  loadGenerationStillOwns,
  releaseFeedLoadingLeaseIfOwner,
} from "./homeFeedRecovery";

describe("progressiveFeedInFlightOwnership (Phase 2B)", () => {
  it("1. superseded gen + hung RPC timeout releases owned pin", () => {
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "15:15", 5);
    // Soft / newer work bumps generation under the hung request.
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 5,
      currentGeneration: 6,
      leaseOwnerGeneration: null,
      pinOwnerGeneration: owners.get("15:15"),
      didMarkInFlight: true,
    });
    expect(plan.kind).toBe("superseded_pin_only");
    expect(plan.releasePin).toBe(true);
    expect(plan.cancelRpc).toBe(false);
    expect(plan.releaseLease).toBe(false);
    expect(
      releaseInFlightOffsetIfOwner(owners, "15:15", 5)
    ).toBe(true);
    expect(owners.has("15:15")).toBe(false);
  });

  it("2. after superseded pin release, new pagination can claim the key", () => {
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "15:15", 5);
    releaseInFlightOffsetIfOwner(owners, "15:15", 5);
    expect(owners.has("15:15")).toBe(false);
    claimInFlightOffset(owners, "15:15", 7);
    expect(owners.get("15:15")).toBe(7);
  });

  it("3. timeout cannot delete newer ownership of the same key", () => {
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "15:15", 5);
    // Newer request replaced the pin.
    claimInFlightOffset(owners, "15:15", 8);
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 5,
      currentGeneration: 8,
      leaseOwnerGeneration: 8,
      pinOwnerGeneration: owners.get("15:15"),
      didMarkInFlight: true,
    });
    expect(plan.releasePin).toBe(false);
    expect(plan.cancelRpc).toBe(false);
    expect(releaseInFlightOffsetIfOwner(owners, "15:15", 5)).toBe(false);
    expect(owners.get("15:15")).toBe(8);
  });

  it("4. superseded timeout never plans RPC cancel (shared consumer safety)", () => {
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 3,
      currentGeneration: 4,
      leaseOwnerGeneration: null,
      pinOwnerGeneration: 3,
      didMarkInFlight: true,
    });
    expect(plan.cancelRpc).toBe(false);
    expect(plan.kind).toBe("superseded_pin_only");
  });

  it("5. same-generation timeout releases lease, pin, and may cancel", () => {
    const lease = createFeedLoadingLease();
    claimFeedLoadingLease(lease, 2);
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "30:15", 2);
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 2,
      currentGeneration: 2,
      leaseOwnerGeneration: lease.ownerGeneration,
      pinOwnerGeneration: owners.get("30:15"),
      didMarkInFlight: true,
    });
    expect(plan.kind).toBe("current");
    expect(plan.releaseLease).toBe(true);
    expect(plan.releasePin).toBe(true);
    expect(plan.cancelRpc).toBe(true);
    const expired = expireFeedLoadingLease({
      lease,
      requestGeneration: 2,
      currentGeneration: 2,
    });
    expect(expired.released).toBe(true);
    expect(releaseInFlightOffsetIfOwner(owners, "30:15", 2)).toBe(true);
  });

  it("6. late obsolete finally cannot clear a newer pin or lease", () => {
    const owners = createInFlightOffsetOwners();
    const lease = createFeedLoadingLease();
    claimInFlightOffset(owners, "15:15", 5);
    claimFeedLoadingLease(lease, 5);
    // Supersede + newer owner.
    claimFeedLoadingLease(lease, 9);
    claimInFlightOffset(owners, "15:15", 9);
    expect(releaseInFlightOffsetIfOwner(owners, "15:15", 5)).toBe(false);
    expect(releaseFeedLoadingLeaseIfOwner(lease, 5)).toBe(false);
    expect(owners.get("15:15")).toBe(9);
    expect(lease.ownerGeneration).toBe(9);
    expect(loadGenerationStillOwns(5, 9, true)).toBe(false);
  });

  it("7. soft/PTR generation bump with orphaned pin is cleaned without cancel", () => {
    // Soft clears lease and bumps gen but historically left the pin.
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "45:15", 10);
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 10,
      currentGeneration: 11,
      leaseOwnerGeneration: null,
      pinOwnerGeneration: 10,
      didMarkInFlight: true,
    });
    expect(plan.kind).toBe("superseded_pin_only");
    expect(plan.cancelRpc).toBe(false);
    expect(releaseInFlightOffsetIfOwner(owners, "45:15", 10)).toBe(true);
  });

  it("8. hide-style clear drops all pins (tab hide/show contract)", () => {
    const owners = createInFlightOffsetOwners();
    claimInFlightOffset(owners, "0:15", 1);
    claimInFlightOffset(owners, "15:15", 2);
    owners.clear();
    expect(owners.size).toBe(0);
  });

  it("9. stale noop when pin already cleared and lease not owned", () => {
    const plan = planLoadMoreTimeoutCleanup({
      requestGeneration: 4,
      currentGeneration: 5,
      leaseOwnerGeneration: null,
      pinOwnerGeneration: undefined,
      didMarkInFlight: true,
    });
    expect(plan.kind).toBe("stale_noop");
    expect(plan.releasePin).toBe(false);
    expect(plan.cancelRpc).toBe(false);
  });
});
