/**
 * Session generation for account isolation.
 *
 * The module is the write fence. Redux `auth.user` remains the signed-in user
 * record and is updated in the same App listener. P3.2 should call
 * `sessionStillOwns` before applying a viewer-scoped result. Do not add another
 * auth store.
 *
 * Same-user token refresh does not bump the generation and must not clear caches.
 * Logout, expiry, and a different user id do.
 */

export type SessionPhase = "uninitialized" | "guest" | "authenticated";

export type SessionTransitionKind =
  | "restore"
  | "remain_guest"
  | "sign_in"
  | "token_refresh"
  | "account_change"
  | "logout"
  | "expiry"
  | "reauthenticate"
  | "noop";

export type SessionSnapshot = {
  generation: number;
  phase: SessionPhase;
  userId: string | null;
};

export type SessionTransition = SessionSnapshot & {
  kind: SessionTransitionKind;
  /**
   * Drop the previous account's viewer caches and ignore its in-flight writes.
   * Guest → first sign-in bumps the generation but does not wipe keyed feed
   * caches or unowned create drafts.
   */
  isolatePreviousAccount: boolean;
  /** Token refresh and same-user restore. Do not clear viewer caches. */
  preservesViewerData: boolean;
  /** Keep a create draft that has no ownerUserId (guest drafting, then sign-in). */
  retainUnownedDrafts: boolean;
};

export const SESSION_SUPERSEDED_ERROR = "SessionSuperseded";

let generation = 0;
let phase: SessionPhase = "uninitialized";
let userId: string | null = null;

function snapshot(): SessionSnapshot {
  return { generation, phase, userId };
}

export function getSessionSnapshot(): SessionSnapshot {
  return snapshot();
}

export function getSessionGeneration(): number {
  return generation;
}

/** True when `captured` is still the active generation. Generation 0 before restore matches. */
export function sessionStillOwns(capturedGeneration: number): boolean {
  return capturedGeneration === generation;
}

export function commitIfSessionOwns<T>(
  capturedGeneration: number,
  write: () => T
): T | undefined {
  if (!sessionStillOwns(capturedGeneration)) return undefined;
  return write();
}

export function __resetSessionOwnershipForTests(): void {
  generation = 0;
  phase = "uninitialized";
  userId = null;
}

function bump(nextPhase: SessionPhase, nextUserId: string | null): void {
  generation += 1;
  phase = nextPhase;
  userId = nextUserId;
}

function transition(
  kind: SessionTransitionKind,
  options: {
    isolatePreviousAccount: boolean;
    preservesViewerData: boolean;
    retainUnownedDrafts: boolean;
  }
): SessionTransition {
  return {
    kind,
    ...snapshot(),
    ...options,
  };
}

/**
 * First `getSession()` result. Ignored once any auth event has established a generation,
 * so a late bootstrap cannot overwrite a newer sign-in.
 */
export function applyBootstrapSession(nextUserId: string | null): SessionTransition {
  if (phase !== "uninitialized") {
    return transition("noop", {
      isolatePreviousAccount: false,
      preservesViewerData: true,
      retainUnownedDrafts: true,
    });
  }
  return applySessionAuthEvent("INITIAL_SESSION", nextUserId);
}

/**
 * Classify a Supabase auth event. `nextUserId` is `session.user.id`, or null.
 */
export function applySessionAuthEvent(
  event: string,
  nextUserId: string | null
): SessionTransition {
  const previousUserId = userId;
  const previousPhase = phase;

  if (phase === "uninitialized") {
    if (nextUserId) {
      bump("authenticated", nextUserId);
      return transition("restore", {
        isolatePreviousAccount: false,
        preservesViewerData: true,
        retainUnownedDrafts: true,
      });
    }
    bump("guest", null);
    return transition("remain_guest", {
      isolatePreviousAccount: false,
      preservesViewerData: true,
      retainUnownedDrafts: true,
    });
  }

  if (event === "TOKEN_REFRESHED") {
    if (nextUserId && nextUserId === previousUserId) {
      return transition("token_refresh", {
        isolatePreviousAccount: false,
        preservesViewerData: true,
        retainUnownedDrafts: true,
      });
    }
    if (!nextUserId) {
      bump("guest", null);
      return transition("expiry", {
        isolatePreviousAccount: true,
        preservesViewerData: false,
        retainUnownedDrafts: false,
      });
    }
    bump("authenticated", nextUserId);
    return transition("account_change", {
      isolatePreviousAccount: true,
      preservesViewerData: false,
      retainUnownedDrafts: false,
    });
  }

  if (event === "SIGNED_OUT" || (!nextUserId && event !== "INITIAL_SESSION")) {
    if (previousPhase === "guest" && !previousUserId && !nextUserId) {
      return transition("noop", {
        isolatePreviousAccount: false,
        preservesViewerData: true,
        retainUnownedDrafts: true,
      });
    }
    bump("guest", null);
    return transition(event === "SIGNED_OUT" ? "logout" : "expiry", {
      isolatePreviousAccount: true,
      preservesViewerData: false,
      retainUnownedDrafts: false,
    });
  }

  if (nextUserId && nextUserId === previousUserId) {
    phase = "authenticated";
    return transition(
      event === "SIGNED_IN" || event === "USER_UPDATED"
        ? "reauthenticate"
        : "noop",
      {
        isolatePreviousAccount: false,
        preservesViewerData: true,
        retainUnownedDrafts: true,
      }
    );
  }

  if (nextUserId && previousUserId && nextUserId !== previousUserId) {
    bump("authenticated", nextUserId);
    return transition("account_change", {
      isolatePreviousAccount: true,
      preservesViewerData: false,
      retainUnownedDrafts: false,
    });
  }

  if (nextUserId && !previousUserId) {
    bump("authenticated", nextUserId);
    return transition("sign_in", {
      isolatePreviousAccount: false,
      preservesViewerData: false,
      retainUnownedDrafts: true,
    });
  }

  return transition("noop", {
    isolatePreviousAccount: false,
    preservesViewerData: true,
    retainUnownedDrafts: true,
  });
}
