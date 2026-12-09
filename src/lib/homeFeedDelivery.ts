/**
 * Phase 6B Home pagination decisions.
 * Does not fetch. Callers own the request, the cursor, and the list.
 */
import {
  classifyTransportFailure,
  isTransientTransportRetry,
} from "./requestOutcome";

/** Hung-page replacements after the original deadline. Each has its own deadline. */
export const HOME_FEED_TIMEOUT_REPLACEMENTS = 2;

/** Transient failures inside one live generation. A retired generation never retries. */
export const HOME_FEED_ATTEMPTS_PER_GENERATION = 3;

export function shouldRetryOwnedFeedLoad(args: {
  attempt: number;
  maxAttempts?: number;
  requestGeneration: number;
  currentGeneration: number;
  mounted: boolean;
  visible: boolean;
  error?: unknown;
}): boolean {
  const max = args.maxAttempts ?? HOME_FEED_ATTEMPTS_PER_GENERATION;
  if (args.attempt >= max) return false;
  if (!args.mounted || !args.visible) return false;
  if (args.requestGeneration !== args.currentGeneration) return false;
  if (args.error !== undefined && !isTransientTransportRetry(args.error)) {
    return false;
  }
  return true;
}

/**
 * One immediate replacement for a cancelled or superseded load that still
 * owns the visible surface. Not a backoff retry, and not used for auth,
 * network, or an unknown failure.
 */
export function shouldReplaceCancelledOwnedLoad(args: {
  error: unknown;
  replacements: number;
  maxReplacements?: number;
  requestGeneration: number;
  currentGeneration: number;
  mounted: boolean;
  visible: boolean;
}): boolean {
  const max = args.maxReplacements ?? 1;
  if (args.replacements >= max) return false;
  if (!args.mounted || !args.visible) return false;
  if (args.requestGeneration !== args.currentGeneration) return false;
  const kind = classifyTransportFailure(args.error);
  return kind === "cancelled" || kind === "superseded";
}

/**
 * A filtered-empty page consumed raw rows and drew nothing.
 * Keep scanning inside the existing cycle cap. A raw empty page, a full
 * display page, or a spent budget stops the scan.
 */
export function shouldContinueFilteredEmptyScan(args: {
  enabled: boolean;
  pagesScanned: number;
  maxScanPages: number;
  deliveredCount: number;
  consumedOffset: number;
  hasMore: boolean;
}): boolean {
  if (!args.enabled) return false;
  if (args.deliveredCount > 0) return false;
  if (args.consumedOffset <= 0) return false;
  if (!args.hasMore) return false;
  if (args.pagesScanned >= args.maxScanPages) return false;
  return true;
}

export function filteredEmptyScanNeedsUserResume(args: {
  enabled: boolean;
  pagesScanned: number;
  maxScanPages: number;
  deliveredCount: number;
  hasMore: boolean;
}): boolean {
  return (
    args.enabled &&
    args.deliveredCount === 0 &&
    args.hasMore &&
    args.pagesScanned >= args.maxScanPages
  );
}

/**
 * Very slow connections skip the 600px lookahead only.
 * A sentinel already inside the viewport, or an explicit Load more, still runs.
 */
export function shouldPauseFeedLookahead(args: {
  pauseLookahead: boolean;
  sentinelTop: number | null;
  viewportBottom: number;
  userDemanded: boolean;
}): boolean {
  if (!args.pauseLookahead) return false;
  if (args.userDemanded) return false;
  if (args.sentinelTop == null) return true;
  return args.sentinelTop > args.viewportBottom;
}

/** Another timeout-driven replacement is allowed. Success resets the count. */
export function shouldReplaceTimedOutFeedLoad(args: {
  consecutiveTimeouts: number;
  maxReplacements?: number;
}): boolean {
  const max = args.maxReplacements ?? HOME_FEED_TIMEOUT_REPLACEMENTS;
  return args.consecutiveTimeouts <= max;
}
