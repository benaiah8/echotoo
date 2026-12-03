/**
 * New-post Create leave destination: return to the tab that opened Create.
 * Router `location.state.createReturnLocation` only — no global nav store.
 * Cold /create and invalid paths fall back to app Home at leave time.
 */

import { isCreateFlowPath, isMessagesConversationPath } from "../router/Paths";
import {
  appHomePath,
  isInteractiveAppTabPath,
} from "./webAppRouting";

export type CreateReturnLocation = {
  pathname: string;
  search?: string;
  hash?: string;
};

export const CREATE_RETURN_LOCATION_STATE_KEY = "createReturnLocation" as const;

/** Eligible retained-tab (or conversation) paths for Create X / dirty-leave return. */
export function isEligibleCreateReturnPath(pathname: string): boolean {
  if (!pathname || typeof pathname !== "string") return false;
  const p = pathname.trim() || "/";
  if (isCreateFlowPath(p)) return false;
  if (isInteractiveAppTabPath(p)) return true;
  // Messages conversation stays on the Messages tab panel.
  if (isMessagesConversationPath(p)) return true;
  return false;
}

/**
 * Snapshot origin when entering new-post Create.
 * Returns null for cold `/create`, in-flow hops, or unsupported paths → leave uses Home.
 */
export function captureCreateReturnLocation(loc: {
  pathname: string;
  search?: string;
  hash?: string;
}): CreateReturnLocation | null {
  const pathname = (loc.pathname ?? "").trim() || "/";
  if (!isEligibleCreateReturnPath(pathname)) return null;
  return {
    pathname,
    search: typeof loc.search === "string" ? loc.search : "",
    hash: typeof loc.hash === "string" ? loc.hash : "",
  };
}

/** Read + validate createReturnLocation from Router state (untrusted). */
export function parseCreateReturnLocationFromState(
  state: unknown
): CreateReturnLocation | null {
  if (state == null || typeof state !== "object") return null;
  const raw = (state as Record<string, unknown>)[
    CREATE_RETURN_LOCATION_STATE_KEY
  ];
  if (raw == null || typeof raw !== "object") return null;
  const loc = raw as Record<string, unknown>;
  if (typeof loc.pathname !== "string") return null;
  const pathname = loc.pathname.trim() || "/";
  if (!isEligibleCreateReturnPath(pathname)) return null;
  return {
    pathname,
    search: typeof loc.search === "string" ? loc.search : "",
    hash: typeof loc.hash === "string" ? loc.hash : "",
  };
}

/** Destination for new-post leave (X / Save draft / Discard). */
export function resolveCreateLeaveDestination(state: unknown): {
  pathname: string;
  search: string;
  hash: string;
} {
  const captured = parseCreateReturnLocationFromState(state);
  if (captured) {
    return {
      pathname: captured.pathname,
      search: captured.search ?? "",
      hash: captured.hash ?? "",
    };
  }
  return { pathname: appHomePath(), search: "", hash: "" };
}

/** Build navigate state that preserves createReturnLocation across in-flow replaces. */
export function withCreateReturnLocationState(
  prevState: unknown,
  nextExtras?: Record<string, unknown>
): Record<string, unknown> | undefined {
  const captured = parseCreateReturnLocationFromState(prevState);
  const base =
    prevState != null && typeof prevState === "object"
      ? { ...(prevState as Record<string, unknown>) }
      : {};
  if (captured) {
    base[CREATE_RETURN_LOCATION_STATE_KEY] = captured;
  } else {
    delete base[CREATE_RETURN_LOCATION_STATE_KEY];
  }
  if (nextExtras) Object.assign(base, nextExtras);
  return Object.keys(base).length > 0 ? base : undefined;
}
