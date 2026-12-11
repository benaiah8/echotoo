/**
 * Shell gate for the React splash. The session module remains the only
 * account owner. A hung getSession becomes "unresolved", which is not a guest.
 */

import type { SessionPhase } from "./sessionOwnership";

/** Safety cap. Not a minimum delay. A resolved session hides the splash immediately. */
export const SESSION_RESOLVE_CAP_MS = 8_000;

export type StartupShell =
  | { kind: "pending" }
  | { kind: "ready"; phase: "guest" | "authenticated" }
  | { kind: "unresolved" };

export function startupShellFromSession(
  phase: SessionPhase,
  timedOut: boolean,
): StartupShell {
  if (phase === "guest" || phase === "authenticated") {
    return { kind: "ready", phase };
  }
  if (timedOut) return { kind: "unresolved" };
  return { kind: "pending" };
}

export function sameStartupShell(a: StartupShell, b: StartupShell): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "ready" && b.kind === "ready") return a.phase === b.phase;
  return true;
}

/** Account trees mount only after guest or authenticated is confirmed. */
export function shellAllowsAccountSurfaces(shell: StartupShell): boolean {
  return shell.kind === "ready";
}
