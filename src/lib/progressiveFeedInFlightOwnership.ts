/**
 * Phase 2B: Generation-owned ProgressiveFeed in-flight offset pins.
 * A superseded loadMore timeout may release only its own pin — never a newer
 * request's tracking, and never cancel shared/newer RPC consumers.
 */

export type InFlightOffsetOwners = Map<string, number>;

export function createInFlightOffsetOwners(): InFlightOffsetOwners {
  return new Map();
}

export function claimInFlightOffset(
  owners: InFlightOffsetOwners,
  dedupeKey: string,
  requestGeneration: number
): void {
  owners.set(dedupeKey, requestGeneration);
}

/** @returns true when this generation owned the pin and it was removed. */
export function releaseInFlightOffsetIfOwner(
  owners: InFlightOffsetOwners,
  dedupeKey: string,
  requestGeneration: number
): boolean {
  if (owners.get(dedupeKey) !== requestGeneration) return false;
  owners.delete(dedupeKey);
  return true;
}

export type LoadMoreTimeoutCleanupKind =
  | "current"
  | "superseded_pin_only"
  | "stale_noop";

export type LoadMoreTimeoutCleanupPlan = {
  kind: LoadMoreTimeoutCleanupKind;
  reason: string;
  /** Drop this request's pin when it still owns the dedupe key. */
  releasePin: boolean;
  /**
   * Physically cancel the offset RPC. Only when this timeout still owns the
   * loading lease (current generation) — never on superseded timeouts, so a
   * shared offset-0 / joined consumer cannot be cancelled unsafely.
   */
  cancelRpc: boolean;
  /** Expire lease + bump generation + clear loading UI. */
  releaseLease: boolean;
  nextGeneration: number;
};

/**
 * Decide timeout cleanup without mutating state.
 * Callers apply pin release via {@link releaseInFlightOffsetIfOwner}.
 */
export function planLoadMoreTimeoutCleanup(args: {
  requestGeneration: number;
  currentGeneration: number;
  leaseOwnerGeneration: number | null;
  pinOwnerGeneration: number | undefined;
  didMarkInFlight: boolean;
}): LoadMoreTimeoutCleanupPlan {
  const pinOwned =
    args.didMarkInFlight &&
    args.pinOwnerGeneration === args.requestGeneration;

  const leaseOwned =
    args.requestGeneration === args.currentGeneration &&
    args.leaseOwnerGeneration === args.requestGeneration;

  if (leaseOwned) {
    return {
      kind: "current",
      reason: "timeout_owns_lease",
      releasePin: pinOwned,
      cancelRpc: true,
      releaseLease: true,
      nextGeneration: args.currentGeneration + 1,
    };
  }

  if (pinOwned) {
    return {
      kind: "superseded_pin_only",
      reason: "timeout_superseded_release_owned_pin",
      releasePin: true,
      cancelRpc: false,
      releaseLease: false,
      nextGeneration: args.currentGeneration,
    };
  }

  return {
    kind: "stale_noop",
    reason: "timeout_stale_no_owned_pin",
    releasePin: false,
    cancelRpc: false,
    releaseLease: false,
    nextGeneration: args.currentGeneration,
  };
}
