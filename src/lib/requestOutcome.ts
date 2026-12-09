/**
 * Transport results and feed presentation are separate.
 * A cancelled or failed transport result is never a confirmed empty page.
 */
import { SESSION_SUPERSEDED_ERROR, sessionStillOwns } from "./sessionOwnership";

export type TransportFailureKind =
  | "cancelled"
  | "superseded"
  | "network"
  | "unauthenticated"
  | "forbidden"
  | "server"
  | "failed";

export type FeedPresentation =
  | "uninitialized"
  | "initial-loading"
  | "cached"
  | "revalidating"
  | "offline"
  | "confirmed-empty"
  | "failed";

export type RequestEnvelope<T> = {
  data: T | null;
  error: unknown;
};

function readMessage(error: unknown): string {
  if (error instanceof Error) return error.message ?? "";
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string") return message;
  }
  return "";
}

function readName(error: unknown): string {
  if (error instanceof Error && error.name) return error.name;
  if (error && typeof error === "object" && "name" in error) {
    const name = (error as { name?: unknown }).name;
    if (typeof name === "string") return name;
  }
  return "";
}

function readStatus(error: unknown): number | null {
  if (!error || typeof error !== "object") return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && Number.isFinite(status) ? status : null;
}

export function classifyTransportFailure(error: unknown): TransportFailureKind {
  const message = readMessage(error).trim();
  const name = readName(error);
  if (message === "SessionSuperseded" || name === "SessionSuperseded") {
    return "superseded";
  }
  if (
    name === "AbortError" ||
    message === "Aborted" ||
    message === "Request aborted"
  ) {
    return "cancelled";
  }
  const status = readStatus(error);
  if (status === 401) return "unauthenticated";
  if (status === 403) return "forbidden";
  if (status != null && status >= 500 && status < 600) return "server";
  const combined = `${name} ${message}`.toLowerCase();
  if (
    combined.includes("failed to fetch") ||
    combined.includes("networkerror") ||
    combined.includes("network request failed") ||
    combined.includes("load failed")
  ) {
    return "network";
  }
  return "failed";
}

/**
 * Return a successful payload. Cancellation, supersession, and other
 * failures throw the original error. Null data is not an empty page.
 */
export function unwrapOwnedRequest<T>(result: RequestEnvelope<T>): T {
  if (result.error) {
    throw result.error instanceof Error
      ? result.error
      : new Error(readMessage(result.error) || "Request failed");
  }
  if (result.data == null) {
    throw new Error("Missing request result");
  }
  return result.data;
}

export function feedPresentation(input: {
  initialized: boolean;
  itemCount: number;
  awaitingInitial: boolean;
  revalidating: boolean;
  offline: boolean;
  confirmedEmpty: boolean;
  failed: boolean;
}): FeedPresentation {
  if (!input.initialized) return "uninitialized";
  if (input.failed) return input.offline ? "offline" : "failed";
  if (input.itemCount > 0) {
    return input.revalidating ? "revalidating" : "cached";
  }
  if (input.awaitingInitial || input.revalidating) return "initial-loading";
  if (input.confirmedEmpty) return "confirmed-empty";
  return "initial-loading";
}

/** Backoff retries. Cancellation is replaced once by the caller, not retried here. */
export function isTransientTransportRetry(error: unknown): boolean {
  const kind = classifyTransportFailure(error);
  return kind === "network" || kind === "server" || kind === "failed";
}

/**
 * A successful list, or cached rows when the failure is a network failure.
 * Cancellation, supersession, and authorization failures throw.
 */
export function viewerListFromResult<T>(
  result: RequestEnvelope<T[]>,
  cached?: T[] | null,
): T[] {
  if (!result.error) {
    if (result.data == null) throw new Error("Missing request result");
    return result.data;
  }
  if (
    classifyTransportFailure(result.error) === "network" &&
    cached &&
    cached.length > 0
  ) {
    return cached;
  }
  throw result.error instanceof Error
    ? result.error
    : new Error(readMessage(result.error) || "Request failed");
}

/** Apply a confirmed value only while the captured generation still owns the session. */
export function confirmedValueFromResult<T>(
  result: RequestEnvelope<T>,
  capturedGeneration: number,
): T {
  if (!sessionStillOwns(capturedGeneration)) {
    const error = new Error(SESSION_SUPERSEDED_ERROR);
    error.name = "SessionSuperseded";
    throw error;
  }
  return unwrapOwnedRequest(result);
}

/** Null when this session may still publish a mutation. */
export function viewerMutationWasSuperseded(
  capturedGeneration: number,
): Error | null {
  if (sessionStillOwns(capturedGeneration)) return null;
  const error = new Error(SESSION_SUPERSEDED_ERROR);
  error.name = "SessionSuperseded";
  return error;
}
