/**
 * The deployed discovery RPCs accept geographic arguments and default to legacy.
 * Geographic arguments are sent only in the private development opt-in.
 * Any other build keeps a non-legacy identity empty instead of calling the
 * unscoped Ethiopian RPC.
 */
import {
  discoveryBootstrapPhase,
  waitForDiscoveryBootstrap,
} from "./discoveryBootstrap";
import { GEOGRAPHIC_PRIVATE_CLIENT_ENABLED } from "./featureFlags";
import {
  classifyDiscoveryRequestOutcome,
  INTERNATIONAL_DISCOVERY_CLOSED_MESSAGE,
} from "./requestOutcome";
import { getSessionSnapshot } from "./sessionOwnership";
import {
  discoveryCacheKey,
  discoveryRpcArguments,
  legacyDiscoveryIdentity,
  normalizeDiscoveryIdentity,
  type DiscoveryIdentity,
} from "./discoveryIdentity";

export const GEOGRAPHIC_DISCOVERY_RPC_ENABLED = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED;

const DISCOVERY_RPCS = new Set([
  "get_feed_with_related_data",
  "get_home_hangout_occurrence_day_counts",
  "get_people_opportunity_day_counts",
  "list_combined_discover_candidates",
  "list_discover_pair_up_candidates",
  "list_open_plan_candidates",
  "list_group_up_candidates",
  "get_bounded_tag_catalog",
]);

let activeIdentity: DiscoveryIdentity = legacyDiscoveryIdentity;
let generation = 0;
const listeners = new Set<() => void>();

export function getActiveDiscoveryIdentity(): DiscoveryIdentity {
  return activeIdentity;
}

export function getDiscoveryGeneration(): number {
  return generation;
}

export function subscribeDiscoveryIdentity(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function publishDiscoveryIdentity(next: DiscoveryIdentity): DiscoveryIdentity {
  const normalized = normalizeDiscoveryIdentity(next);
  if (discoveryCacheKey(normalized) === discoveryCacheKey(activeIdentity)) {
    return activeIdentity;
  }
  activeIdentity = normalized;
  generation += 1;
  for (const listener of listeners) listener();
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("echotoo:discovery-identity"));
  }
  return activeIdentity;
}

export function resetDiscoveryIdentityForTests(): void {
  activeIdentity = legacyDiscoveryIdentity;
  generation = 0;
  releaseClosedUntil = 0;
  releaseClosedUserId = null;
  releaseEpoch = 0;
  if (releaseTimer) clearTimeout(releaseTimer);
  releaseTimer = null;
  cursorGeneration.clear();
  for (const listener of closedListeners) listener();
}

export type DiscoveryRpcPlan =
  | { action: "call"; args: Record<string, unknown> }
  | { action: "empty" }
  | { action: "closed" }
  | { action: "hold" };

/**
 * Occurrence feeds and day counts accept `p_occurs_tz`.
 * The tag catalog accepts geographic eligibility and does not accept a timezone.
 */
export type DiscoveryArgumentContract = {
  occursTimezone?: boolean;
};

function geographicCallArgs(
  args: Record<string, unknown>,
  identity: DiscoveryIdentity,
  contract: DiscoveryArgumentContract
): Record<string, unknown> {
  const geographic = discoveryRpcArguments(identity);
  if (contract.occursTimezone === false) {
    const rest = { ...args };
    delete rest.p_occurs_tz;
    return { ...rest, ...geographic };
  }
  const occursTz = Object.prototype.hasOwnProperty.call(args, "p_occurs_tz")
    ? args.p_occurs_tz
    : identity.timeZone || "Africa/Addis_Ababa";
  return { ...args, ...geographic, p_occurs_tz: occursTz };
}

export function planDiscoveryRpc(
  args: Record<string, unknown>,
  identity: DiscoveryIdentity = getActiveDiscoveryIdentity(),
  contract: DiscoveryArgumentContract = {}
): DiscoveryRpcPlan {
  const normalized = normalizeDiscoveryIdentity(identity);
  if (
    GEOGRAPHIC_DISCOVERY_RPC_ENABLED &&
    discoveryBootstrapPhase() === "pending"
  ) {
    return { action: "hold" };
  }
  if (normalized.mode === "unset") return { action: "empty" };
  if (normalized.mode === "legacy") return { action: "call", args };
  if (!GEOGRAPHIC_DISCOVERY_RPC_ENABLED) return { action: "empty" };
  if (
    normalized.mode === "international" &&
    internationalDiscoveryClosed()
  ) {
    return { action: "closed" };
  }
  return {
    action: "call",
    args: geographicCallArgs(args, normalized, contract),
  };
}

/** Wait out account classification, then plan once against the settled identity. */
export async function settleDiscoveryPlan(
  args: Record<string, unknown>,
  signal?: AbortSignal,
  contract: DiscoveryArgumentContract = {}
): Promise<Exclude<DiscoveryRpcPlan, { action: "hold" }>> {
  let plan = planDiscoveryRpc(args, getActiveDiscoveryIdentity(), contract);
  if (plan.action === "hold") {
    await waitForDiscoveryBootstrap(signal);
    if (signal?.aborted) throw new Error("Aborted");
    plan = planDiscoveryRpc(args, getActiveDiscoveryIdentity(), contract);
  }
  if (plan.action === "hold") return { action: "empty" };
  return plan;
}

export function isDiscoveryRpc(name: string): boolean {
  return DISCOVERY_RPCS.has(name);
}

/**
 * Geographic cache keys only. Legacy keys stay unchanged.
 * Bumps rows written before scope ownership was fenced out of the read path.
 */
export const GEOGRAPHIC_CACHE_OWNERSHIP = "g2";

/** One shared probe after this interval. Surfaces do not poll on their own. */
export const INTERNATIONAL_RELEASE_REVALIDATE_MS = 15 * 60 * 1000;

/** Empty for the legacy production contract so existing cache keys stay stable. */
export function discoveryRequestScope(
  identity: DiscoveryIdentity = getActiveDiscoveryIdentity()
): string {
  const normalized = normalizeDiscoveryIdentity(identity);
  if (normalized.mode === "legacy") return "";
  return `:${discoveryCacheKey(normalized)}:${GEOGRAPHIC_CACHE_OWNERSHIP}`;
}

const closedListeners = new Set<() => void>();
let releaseClosedUntil = 0;
let releaseClosedUserId: string | null = null;
let releaseEpoch = 0;
let releaseTimer: ReturnType<typeof setTimeout> | null = null;

export function getInternationalReleaseEpoch(): number {
  return releaseEpoch;
}

export function subscribeInternationalDiscoveryClosed(listener: () => void): () => void {
  closedListeners.add(listener);
  return () => closedListeners.delete(listener);
}

/**
 * True while this session already observed the closed international release
 * for the signed-in user. A new international city or radius does not ask again
 * until the bounded revalidation interval. Ethiopia and legacy never match.
 */
export function internationalDiscoveryClosed(
  now = Date.now()
): boolean {
  if (activeIdentity.mode !== "international") return false;
  if (now >= releaseClosedUntil) return false;
  return releaseClosedUserId === getSessionSnapshot().userId;
}

function notifyReleaseListeners(): void {
  for (const listener of closedListeners) listener();
}

function scheduleReleaseRevalidation(): void {
  if (releaseTimer) clearTimeout(releaseTimer);
  const delay = Math.max(0, releaseClosedUntil - Date.now());
  const closedUserId = releaseClosedUserId;
  releaseTimer = setTimeout(() => {
    releaseTimer = null;
    releaseClosedUntil = 0;
    if (closedUserId !== getSessionSnapshot().userId) return;
    releaseEpoch += 1;
    notifyReleaseListeners();
  }, delay);
}

function noteInternationalDiscoveryClosed(): void {
  if (activeIdentity.mode !== "international") return;
  const userId = getSessionSnapshot().userId;
  if (releaseClosedUserId === userId && Date.now() < releaseClosedUntil) return;
  releaseClosedUserId = userId;
  releaseClosedUntil = Date.now() + INTERNATIONAL_RELEASE_REVALIDATE_MS;
  scheduleReleaseRevalidation();
  notifyReleaseListeners();
}

export function isInternationalDiscoveryGated(
  error: { message?: string } | null,
  startedGeneration = getDiscoveryGeneration()
): boolean {
  const gated = (error?.message ?? "").includes(
    INTERNATIONAL_DISCOVERY_CLOSED_MESSAGE
  );
  if (!gated || !discoveryResponseIsCurrent(startedGeneration)) return false;
  noteInternationalDiscoveryClosed();
  return true;
}

/**
 * Fence a geographic RPC before any cache or count mutation.
 * A closed gate is recorded only when the response still belongs to this identity.
 */
export function geographicRpcDisposition(
  error: { message?: string } | null,
  startedGeneration: number
): "ok" | "closed" | "stale" {
  const outcome = classifyDiscoveryRequestOutcome({
    error,
    rowCount: error ? 0 : 1,
    startedGeneration,
    currentGeneration: getDiscoveryGeneration(),
  });
  if (outcome === "superseded") return "stale";
  if (outcome === "closed-scope") {
    isInternationalDiscoveryGated(error, startedGeneration);
    return "closed";
  }
  return "ok";
}

export function discoveryResponseIsCurrent(startedGeneration: number): boolean {
  return startedGeneration === generation;
}

const cursorGeneration = new Map<string, number>();

/** A page cursor belongs to the identity that minted it. */
export function cursorForActiveDiscovery(
  channel: string,
  cursor: string | null
): string | null {
  const current = generation;
  if (!cursor) {
    cursorGeneration.set(channel, current);
    return null;
  }
  const minted = cursorGeneration.get(channel);
  if (minted == null) {
    cursorGeneration.set(channel, current);
    return cursor;
  }
  if (minted !== current) {
    cursorGeneration.set(channel, current);
    return null;
  }
  return cursor;
}

export function rememberDiscoveryCursor(channel: string): void {
  cursorGeneration.set(channel, generation);
}

export function resetDiscoveryCursorsForTests(): void {
  cursorGeneration.clear();
}
