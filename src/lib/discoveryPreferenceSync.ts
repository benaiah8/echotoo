/**
 * One in-flight preference write. A newer local choice replaces the body that
 * has not been sent. A response acknowledges only the choice revision that
 * sent it. The existing RPC has no conditional update, so this module does
 * not send an older body after a newer one.
 */
import { discoveryChoiceEpoch } from "./discoveryBootstrap";
import {
  acknowledgeDiscoveryPreferenceWrite,
  applyServerDiscoveryPreference,
  discoveryAccountId,
  getDiscoveryLocationState,
  readDiscoveryPreferenceStamp,
  readMyDiscoveryPreference,
  registerPendingPreferenceRecovery,
  registerPreferenceSyncReset,
  releaseRejectedDiscoveryPreference,
  writeMyDiscoveryPreference,
  type DiscoveryPreferenceWrite,
} from "./discoveryLocation";
import { developmentGeographicWriteBlocked } from "./featureFlags";
import { getSessionGeneration, sessionStillOwns } from "./sessionOwnership";
import {
  classifyPreferenceWriteError,
  decidePreferenceRecovery,
  preferenceWriteStillOwns,
  type PreferenceIntent,
  type PreferenceWriteTicket,
} from "./discoveryPreferenceWrite";
import { assertDisposableLabReady, geographicLabOptIn } from "./geographicLabGuard";

let writesEnabledForTests: boolean | null = null;
let chain: Promise<void> = Promise.resolve();
let scheduled = false;

export function setDiscoveryPreferenceWritesForTests(enabled: boolean | null): void {
  writesEnabledForTests = enabled;
}

export function preferenceWritesEnabled(): boolean {
  if (writesEnabledForTests != null) return writesEnabledForTests;
  return !developmentGeographicWriteBlocked();
}

export function pendingDiscoveryPreferenceWrite(): Promise<void> {
  return chain;
}

function currentIntent(): PreferenceIntent | null {
  const state = getDiscoveryLocationState();
  if (state.source !== "manual" && state.source !== "automatic") return null;
  const center = state.identity.center;
  const country = state.identity.countryCode;
  const radius = state.identity.radiusMeters;
  const timeZone = state.identity.timeZone;
  if (!center || !country || radius == null || !timeZone) return null;
  return {
    mode: state.source === "automatic" ? "auto" : "manual",
    countryCode: country,
    placeId: state.identity.placeId,
    latitude: center.latitude,
    longitude: center.longitude,
    radiusMeters: radius,
    timeZone,
  };
}

function captureTicket(): PreferenceWriteTicket | null {
  const accountId = discoveryAccountId();
  const intent = currentIntent();
  if (!accountId || !intent || !readDiscoveryPreferenceStamp().choicePending) return null;
  return {
    accountId,
    sessionGeneration: getSessionGeneration(),
    choiceEpoch: discoveryChoiceEpoch(),
    knownServerUpdatedAt: readDiscoveryPreferenceStamp().serverUpdatedAt,
    intent,
  };
}

function owns(ticket: PreferenceWriteTicket): boolean {
  return (
    sessionStillOwns(ticket.sessionGeneration) &&
    preferenceWriteStillOwns(ticket, {
      accountId: discoveryAccountId(),
      sessionGeneration: getSessionGeneration(),
      choiceEpoch: discoveryChoiceEpoch(),
    })
  );
}

async function sendIntent(intent: PreferenceIntent) {
  const write = Promise.resolve(writeMyDiscoveryPreference(intent as DiscoveryPreferenceWrite));
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  try {
    return await Promise.race([
      write,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new Error("discovery preference write timeout"));
        }, 15_000);
      }),
    ]);
  } catch (error) {
    if (timedOut) {
      // A JavaScript timeout does not cancel the RPC. Wait for that write to
      // settle before a newer choice is sent, so the older body cannot land last.
      await write.then(
        () => undefined,
        () => undefined
      );
    }
    throw error;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function settleTicket(ticket: PreferenceWriteTicket, alreadyRetried: boolean): Promise<void> {
  let outcome: "success" | "ambiguous" | "rejected" = "success";
  let stored: Awaited<ReturnType<typeof sendIntent>> = null;
  try {
    stored = await sendIntent(ticket.intent);
  } catch (error) {
    outcome = classifyPreferenceWriteError(error);
  }
  if (!owns(ticket)) return;
  if (outcome === "rejected") {
    releaseRejectedDiscoveryPreference(ticket.choiceEpoch);
    return;
  }
  if (outcome === "success") {
    acknowledgeDiscoveryPreferenceWrite({
      choiceEpoch: ticket.choiceEpoch,
      serverUpdatedAt: stored?.updatedAt ?? null,
    });
    return;
  }
  let server: Awaited<ReturnType<typeof readMyDiscoveryPreference>> = null;
  let serverReadFailed = false;
  if (outcome === "ambiguous") {
    try {
      server = await readMyDiscoveryPreference();
    } catch {
      serverReadFailed = true;
    }
  }
  if (!owns(ticket)) return;
  const action = decidePreferenceRecovery({
    owns: true,
    outcome,
    server,
    serverReadFailed,
    alreadyRetried,
    ticket,
  });
  if (action === "acknowledge") {
    acknowledgeDiscoveryPreferenceWrite({
      choiceEpoch: ticket.choiceEpoch,
      serverUpdatedAt: server?.updatedAt ?? stored?.updatedAt ?? null,
    });
    return;
  }
  if (action === "adopt-server" && server) {
    applyServerDiscoveryPreference(server);
    return;
  }
  if (action === "retry-once") {
    await settleTicket(ticket, true);
  }
}

async function sendLatest(): Promise<void> {
  if (!preferenceWritesEnabled()) return;
  if (geographicLabOptIn()) await assertDisposableLabReady();
  const ticket = captureTicket();
  if (!ticket) return;
  await settleTicket(ticket, false);
}

function schedule(): void {
  if (!preferenceWritesEnabled() || scheduled) return;
  scheduled = true;
  const run = chain.then(async () => {
    try {
      let spins = 0;
      while (preferenceWritesEnabled() && readDiscoveryPreferenceStamp().choicePending && spins < 8) {
        spins += 1;
        const before = discoveryChoiceEpoch();
        await sendLatest();
        const stillPending = readDiscoveryPreferenceStamp().choicePending;
        if (!stillPending || discoveryChoiceEpoch() === before) break;
      }
      // The cap stops a failed write from looping. A choice that arrived
      // during the last in-flight write is still pending and is sent once.
      if (
        preferenceWritesEnabled() &&
        readDiscoveryPreferenceStamp().choicePending &&
        spins >= 8
      ) {
        await sendLatest();
      }
    } finally {
      scheduled = false;
    }
  });
  chain = run.catch(() => undefined);
}

/** Store the current manual city or automatic mode and radius. GPS fixes do not call this. */
export function persistCurrentDiscoveryPreference(): Promise<void> {
  schedule();
  return chain;
}

/** One foreground recovery. A matching server row is not written again. */
export async function recoverPendingDiscoveryPreference(): Promise<void> {
  if (!preferenceWritesEnabled()) return;
  if (!readDiscoveryPreferenceStamp().choicePending) return;
  if (scheduled) {
    await chain;
    return;
  }
  const ticket = captureTicket();
  if (!ticket) return;
  let server: Awaited<ReturnType<typeof readMyDiscoveryPreference>> = null;
  let serverReadFailed = false;
  try {
    server = await readMyDiscoveryPreference();
  } catch {
    serverReadFailed = true;
  }
  if (!owns(ticket)) return;
  const action = decidePreferenceRecovery({
    owns: true,
    outcome: "ambiguous",
    server,
    serverReadFailed,
    alreadyRetried: false,
    ticket,
  });
  if (action === "acknowledge") {
    acknowledgeDiscoveryPreferenceWrite({
      choiceEpoch: ticket.choiceEpoch,
      serverUpdatedAt: server?.updatedAt ?? null,
    });
    return;
  }
  if (action === "adopt-server" && server) {
    applyServerDiscoveryPreference(server);
    return;
  }
  if (action === "retry-once") {
    schedule();
    await chain;
  }
}

registerPendingPreferenceRecovery(recoverPendingDiscoveryPreference);
registerPreferenceSyncReset(() => {
  writesEnabledForTests = null;
  scheduled = false;
  chain = Promise.resolve();
});
