/**
 * Geographic list keys follow the shared browsing identity only while the
 * surface that owns the list is the one on screen. A hidden surface keeps the
 * key it last loaded so a location change does not start its request.
 */
import { useRef, useSyncExternalStore } from "react";
import {
  discoveryRequestScope,
  getDiscoveryGeneration,
  getInternationalReleaseEpoch,
  subscribeDiscoveryIdentity,
  subscribeInternationalDiscoveryClosed,
} from "./discoveryRequest";

export function heldBrowsingScope(follow: boolean, live: string, held: string): string {
  return follow ? live : held;
}

/**
 * A hidden geographic list keeps its request key, and its painted rows are
 * obsolete once the live identity moves. Activation performs the next fetch.
 */
export function hiddenDiscoveryPresentation(input: {
  follow: boolean;
  liveScope: string;
  heldScope: string;
  hasPaintedRows: boolean;
}): { requestScope: string; dropPaintedRows: boolean } {
  const requestScope = heldBrowsingScope(
    input.follow,
    input.liveScope,
    input.heldScope
  );
  return {
    requestScope,
    dropPaintedRows:
      !input.follow &&
      input.hasPaintedRows &&
      input.liveScope !== input.heldScope,
  };
}

export function useBrowsingDiscoveryScope(follow: boolean): string {
  useSyncExternalStore(
    subscribeDiscoveryIdentity,
    getDiscoveryGeneration,
    () => 0
  );
  const releaseEpoch = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    getInternationalReleaseEpoch,
    () => 0
  );
  const live = discoveryRequestScope();
  const heldRef = useRef(live);
  if (follow) heldRef.current = live;
  const scope = heldBrowsingScope(follow, live, heldRef.current);
  return follow ? `${scope}|r${releaseEpoch}` : scope;
}

/** Live scope for consumers that must notice a city change while hidden. */
export function useLiveDiscoveryScope(): string {
  useSyncExternalStore(
    subscribeDiscoveryIdentity,
    getDiscoveryGeneration,
    () => 0
  );
  return discoveryRequestScope();
}
