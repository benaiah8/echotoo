import type { ServerDiscoveryPreference } from "./discoveryBootstrap";

/** The account preference a write intends to store. Center is required by the existing RPC. */
export type PreferenceIntent = {
  mode: "manual" | "auto";
  countryCode: string;
  placeId: number | null;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  timeZone: string;
};

/**
 * Captured when the write is submitted. Acknowledgment is valid only while
 * the account, session generation, and choice revision are unchanged.
 */
export type PreferenceWriteTicket = {
  accountId: string;
  sessionGeneration: number;
  choiceEpoch: number;
  knownServerUpdatedAt: string | null;
  intent: PreferenceIntent;
};

export type PreferenceWriteOutcome = "success" | "ambiguous" | "rejected";

export type PreferenceRecoveryAction = "acknowledge" | "adopt-server" | "retry-once" | "stop";

/** Postgres timestamptz text. Missing known time means any server time is newer. */
export function serverUpdatedAtIsNewer(
  serverUpdatedAt: string | null,
  knownServerUpdatedAt: string | null
): boolean {
  if (!serverUpdatedAt) return false;
  if (!knownServerUpdatedAt) return true;
  return serverUpdatedAt > knownServerUpdatedAt;
}

/**
 * Manual choices match city and radius. Automatic choices match mode and radius.
 * Another device's stored center is not part of the automatic match.
 */
export function storedPreferenceMatchesIntent(
  intent: PreferenceIntent,
  server: ServerDiscoveryPreference
): boolean {
  if (server.origin !== "chosen") return false;
  if (intent.mode === "auto") {
    return server.mode === "auto" && server.radiusMeters === intent.radiusMeters;
  }
  return (
    server.mode === "manual" &&
    (server.countryCode ?? "").toUpperCase() === intent.countryCode.toUpperCase() &&
    server.placeId === intent.placeId &&
    server.radiusMeters === intent.radiusMeters
  );
}

export function preferenceWriteStillOwns(
  ticket: PreferenceWriteTicket,
  now: { accountId: string | null; sessionGeneration: number; choiceEpoch: number }
): boolean {
  return (
    now.accountId === ticket.accountId &&
    now.sessionGeneration === ticket.sessionGeneration &&
    now.choiceEpoch === ticket.choiceEpoch
  );
}

/**
 * One recovery step. A newer non-matching server row wins. A matching row is
 * acknowledged. Anything else may be written once. There is no loop here.
 */
export function decidePreferenceRecovery(input: {
  owns: boolean;
  outcome: PreferenceWriteOutcome;
  server: ServerDiscoveryPreference | null;
  serverReadFailed: boolean;
  alreadyRetried: boolean;
  ticket: PreferenceWriteTicket;
}): PreferenceRecoveryAction {
  if (!input.owns) return "stop";
  if (input.outcome === "success") return "acknowledge";
  if (input.outcome === "rejected") return "stop";
  if (input.server && storedPreferenceMatchesIntent(input.ticket.intent, input.server)) {
    return "acknowledge";
  }
  if (
    input.server &&
    input.ticket.knownServerUpdatedAt &&
    serverUpdatedAtIsNewer(input.server.updatedAt, input.ticket.knownServerUpdatedAt)
  ) {
    return "adopt-server";
  }
  if (input.serverReadFailed) return input.alreadyRetried ? "stop" : "retry-once";
  return input.alreadyRetried ? "stop" : "retry-once";
}

export function classifyPreferenceWriteError(error: unknown): Exclude<PreferenceWriteOutcome, "success"> {
  const extra = error as { message?: unknown; code?: unknown; details?: unknown; status?: unknown };
  const text = [
    error instanceof Error ? error.message : "",
    typeof extra?.message === "string" ? extra.message : "",
    extra?.code,
    extra?.details,
    extra?.status,
  ]
    .filter((part) => part != null && part !== "")
    .join(" ")
    .toLowerCase();
  if (
    text.includes("authentication required") ||
    text.includes("not authenticated") ||
    text.includes("permission denied") ||
    text.includes("42501") ||
    text.includes("jwt") ||
    text.includes("invalid") ||
    text.includes("could not find") ||
    text.includes("schema cache") ||
    text.includes(" 401") ||
    text.includes(" 403") ||
    extra?.status === 401 ||
    extra?.status === 403
  ) {
    return "rejected";
  }
  return "ambiguous";
}
