/**
 * One startup gate for browsing location.
 * Production builds leave it ready. The geographic development client waits
 * until the signed-in account is classified, and does not treat a failed
 * preference read as "no preference".
 */
import { GEOGRAPHIC_PRIVATE_CLIENT_ENABLED } from "./featureFlags";

export type DiscoveryBootstrapPhase = "pending" | "ready" | "failed";

type Waiter = () => void;

let phase: DiscoveryBootstrapPhase = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED ? "pending" : "ready";
let choiceEpoch = 0;
const waiters = new Set<Waiter>();

export function discoveryBootstrapPhase(): DiscoveryBootstrapPhase {
  return phase;
}

export function discoveryChoiceEpoch(): number {
  return choiceEpoch;
}

export function noteDiscoveryChoice(): number {
  choiceEpoch += 1;
  return choiceEpoch;
}

function emitBootstrap(): void {
  for (const waiter of waiters) waiter();
}

export function beginDiscoveryBootstrap(): void {
  if (!GEOGRAPHIC_PRIVATE_CLIENT_ENABLED) {
    phase = "ready";
    emitBootstrap();
    return;
  }
  phase = "pending";
  emitBootstrap();
}

export function finishDiscoveryBootstrap(next: Exclude<DiscoveryBootstrapPhase, "pending">): void {
  phase = next;
  emitBootstrap();
}

export function subscribeDiscoveryBootstrap(listener: () => void): () => void {
  waiters.add(listener);
  return () => waiters.delete(listener);
}

export function waitForDiscoveryBootstrap(signal?: AbortSignal): Promise<void> {
  if (phase !== "pending") return Promise.resolve();
  return new Promise((resolve, reject) => {
    const done = () => {
      signal?.removeEventListener("abort", onAbort);
      waiters.delete(done);
      resolve();
    };
    const onAbort = () => {
      waiters.delete(done);
      reject(new Error("Aborted"));
    };
    waiters.add(done);
    signal?.addEventListener("abort", onAbort, { once: true });
    if (phase !== "pending") done();
  });
}

export function resetDiscoveryBootstrapForTests(): void {
  phase = GEOGRAPHIC_PRIVATE_CLIENT_ENABLED ? "pending" : "ready";
  choiceEpoch = 0;
  waiters.clear();
}

export type ServerDiscoveryPreference = {
  origin: "legacy_addis" | "chosen";
  mode: "auto" | "manual";
  countryCode: string | null;
  placeId: number | null;
  radiusMeters: number | null;
  timeZone: string | null;
  latitude: number | null;
  longitude: number | null;
  updatedAt: string | null;
  placeName?: string | null;
};

export type LocalPreferenceStamp = {
  classified: "legacy" | "chosen" | "unresolved" | null;
  serverUpdatedAt: string | null;
  localChoiceAt: number | null;
  /**
   * A local choice that has not been acknowledged by a successful preference
   * write. It wins over a server row until that write lands.
   */
  choicePending?: boolean;
};

export type PreferenceRestoreDecision =
  | { action: "keep-local" }
  | { action: "apply-server"; preference: ServerDiscoveryPreference }
  | { action: "unresolved" }
  | { action: "failed" };

function serverIsNewer(
  serverUpdatedAt: string | null,
  localUpdatedAt: string | null
): boolean {
  if (!serverUpdatedAt) return false;
  if (!localUpdatedAt) return true;
  return serverUpdatedAt > localUpdatedAt;
}

/**
 * A newer explicit choice on this device wins over a response that started
 * earlier. A newer server row wins over a stale saved device copy. A failed
 * read keeps a previously classified device copy and otherwise stays failed.
 */
export function decidePreferenceRestore(input: {
  requestFailed: boolean;
  preference: ServerDiscoveryPreference | null;
  local: LocalPreferenceStamp;
  choiceEpochAtStart: number;
  choiceEpochNow: number;
}): PreferenceRestoreDecision {
  if (input.choiceEpochNow !== input.choiceEpochAtStart) {
    return { action: "keep-local" };
  }
  const localChosen = input.local.classified === "chosen";
  const localKnown =
    input.local.classified === "chosen" || input.local.classified === "legacy";
  if (input.requestFailed) {
    return localKnown ? { action: "keep-local" } : { action: "failed" };
  }
  const preference = input.preference;
  if (!preference) {
    return localChosen ? { action: "keep-local" } : { action: "unresolved" };
  }
  if (localChosen && input.local.choicePending === true) {
    return { action: "keep-local" };
  }
  if (
    localChosen &&
    !serverIsNewer(preference.updatedAt, input.local.serverUpdatedAt)
  ) {
    return { action: "keep-local" };
  }
  if (preference.origin === "legacy_addis" && localChosen && !input.local.serverUpdatedAt) {
    return { action: "keep-local" };
  }
  return { action: "apply-server", preference };
}
