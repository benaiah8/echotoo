/**
 * Combined Discover progressive presentation (Phase 4C).
 *
 * Reuses Discover/Home staging planners and Phase 2 safeguards.
 * Stages CombinedDiscoverItem rows by opportunity_id; grouping runs on the
 * presented prefix via presentCombinedDiscoverItems (server order preserved).
 *
 * Default ON for local dev, production web, Android, and iOS.
 * Rollback (rebuild required): VITE_COMBINED_STAGED_PRESENT=false
 * Exact batch path when that env is false.
 */

import { peopleFeatureEnabledUnlessExplicitFalse } from "../featureFlags";
import {
  DISCOVER_STAGED_FIRST_CHUNK,
  isDiscoverStagedPresentationEnabled,
  shouldUseDiscoverStagedPresentation,
} from "./discoverStagedPresentation";
import type { CombinedDiscoverItem } from "./types";

export const COMBINED_STAGED_PRESENT_ENV = "VITE_COMBINED_STAGED_PRESENT";

/** Staged row wrapper — opportunity_id at top level for Discover staging reuse. */
export type CombinedStagedRow = {
  opportunity_id: string;
  item: CombinedDiscoverItem;
};

let stagedPresentOverride: boolean | null = null;

/** Test override — null restores the env / default-on gate. */
export function __setCombinedStagedPresentForTests(on: boolean | null): void {
  stagedPresentOverride = on;
}

/**
 * Default ON. Set VITE_COMBINED_STAGED_PRESENT=false to restore batch paint.
 * Independent of the Discover staging env. Does not change the RPC when false.
 */
export function isCombinedDiscoverStagedPresentationEnabled(): boolean {
  if (stagedPresentOverride != null) return stagedPresentOverride;
  return peopleFeatureEnabledUnlessExplicitFalse(
    import.meta.env.VITE_COMBINED_STAGED_PRESENT
  );
}

/**
 * Combined RPC surface only. Reuses Discover first-chunk threshold so tiny
 * pages stay on the batch path (no scheduling overhead).
 */
export function shouldUseCombinedDiscoverStagedPresentation(opts: {
  enabled: boolean;
  rpcMode: boolean;
  acceptedCount: number;
}): boolean {
  return shouldUseDiscoverStagedPresentation({
    enabled: opts.enabled,
    isDiscoverScope: opts.rpcMode,
    acceptedCount: opts.acceptedCount,
  });
}

export function toCombinedStagedRows(
  items: readonly CombinedDiscoverItem[]
): CombinedStagedRow[] {
  return items.map((item) => ({
    opportunity_id: item.row.opportunity_id,
    item,
  }));
}

export function fromCombinedStagedRows(
  rows: readonly CombinedStagedRow[]
): CombinedDiscoverItem[] {
  return rows.map((row) => row.item);
}

/**
 * While staging withholds accepted rows (or presented lags accepted), do not
 * settle-rearm / fire Combined loadMore — pagination stays on accepted data
 * once presentation has caught up (Home-like).
 */
export function shouldGateCombinedRpcPaginationForStaging(opts: {
  stagingActive: boolean;
  presentedCount: number;
  acceptedCount: number;
}): boolean {
  if (opts.stagingActive) return true;
  return opts.presentedCount < opts.acceptedCount;
}

/** Re-export threshold for source tests / diagnostics. */
export const COMBINED_STAGED_FIRST_CHUNK = DISCOVER_STAGED_FIRST_CHUNK;

/**
 * @deprecated Prefer isCombinedDiscoverStagedPresentationEnabled — kept so
 * mistaken Discover-flag checks are easy to grep during review.
 */
export function combinedStagedUsesDiscoverFlagByMistake(): boolean {
  return isDiscoverStagedPresentationEnabled();
}
