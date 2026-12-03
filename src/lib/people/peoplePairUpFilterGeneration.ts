/**
 * Pair-up / Discover fetch UI flags when filter identity invalidates a generation.
 * Keeps hook finally blocks from clearing a newer generation's loading state,
 * and ensures obsolete validating does not survive a filter change.
 */

export type PairUpFetchUiFlags = {
  loading: boolean;
  isValidating: boolean;
};

/** True when this request still owns listGeneration and may apply / clear flags. */
export function pairUpRequestOwnsGeneration(
  requestGen: number,
  activeGen: number
): boolean {
  return requestGen === activeGen;
}

/**
 * Filter key changed: bump ownership belongs to the caller. Drop obsolete
 * validating; keep a cold load for the new filter identity.
 */
export function pairUpFlagsAfterFilterIdentityChange(): PairUpFetchUiFlags {
  return {
    loading: true,
    isValidating: false,
  };
}

/**
 * Owned fetch settled: only the active generation may clear loading/validating.
 * An obsolete finally returns `current` unchanged so a newer request's flags survive.
 */
export function pairUpFlagsAfterOwnedFetchSettle(options: {
  requestGen: number;
  activeGen: number;
  current: PairUpFetchUiFlags;
}): PairUpFetchUiFlags {
  if (!pairUpRequestOwnsGeneration(options.requestGen, options.activeGen)) {
    return options.current;
  }
  return {
    loading: false,
    isValidating: false,
  };
}
