/**
 * Phase 7B — post-engagement channel recovery.
 * Decides only. Callers own the socket, the snapshot fetch, and the channel.
 */

export type EngagementRecoveryState = {
  subscribed: boolean;
  gap: boolean;
  /** A terminal status already tried the existing token refresh. */
  recoveryAttempted: boolean;
  replaceInFlight: boolean;
  /** Replacements since the last SUBSCRIBED. Capped at one. */
  replacements: number;
  reconcileQueued: boolean;
};

export type EngagementRecoveryEvent =
  | { type: "status"; status: string }
  | { type: "foreground" }
  | { type: "reconcile-finished" };

export type EngagementRecoveryDecision = {
  state: EngagementRecoveryState;
  /** Re-apply the current access token. Does not open a channel. */
  setAuth: boolean;
  /** Previous token recovery did not subscribe. Replace the channel once. */
  replace: boolean;
  /** One snapshot pass for posts already known to this session. */
  reconcile: boolean;
};

const TERMINAL = new Set(["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]);

export function createEngagementRecoveryState(): EngagementRecoveryState {
  return {
    subscribed: false,
    gap: false,
    recoveryAttempted: false,
    replaceInFlight: false,
    replacements: 0,
    reconcileQueued: false,
  };
}

function hold(state: EngagementRecoveryState): EngagementRecoveryDecision {
  return { state, setAuth: false, replace: false, reconcile: false };
}

function queueReconcile(
  state: EngagementRecoveryState
): EngagementRecoveryDecision {
  if (!state.gap || state.reconcileQueued) return hold(state);
  return {
    state: { ...state, gap: false, reconcileQueued: true },
    setAuth: false,
    replace: false,
    reconcile: true,
  };
}

export function reduceEngagementRecovery(
  state: EngagementRecoveryState,
  event: EngagementRecoveryEvent
): EngagementRecoveryDecision {
  if (event.type === "reconcile-finished") {
    return hold({ ...state, reconcileQueued: false });
  }

  if (event.type === "foreground") {
    return queueReconcile(state);
  }

  const current = state.replaceInFlight
    ? { ...state, replaceInFlight: false }
    : state;

  if (event.status === "SUBSCRIBED") {
    return queueReconcile({
      ...current,
      subscribed: true,
      recoveryAttempted: false,
      replaceInFlight: false,
      replacements: 0,
    });
  }

  if (!TERMINAL.has(event.status)) return hold(current);

  const failed: EngagementRecoveryState = {
    ...current,
    subscribed: false,
    gap: true,
  };

  if (!failed.recoveryAttempted) {
    return {
      state: { ...failed, recoveryAttempted: true },
      setAuth: true,
      replace: false,
      reconcile: false,
    };
  }

  if (failed.replacements < 1) {
    return {
      state: {
        ...failed,
        replaceInFlight: true,
        replacements: failed.replacements + 1,
      },
      setAuth: false,
      replace: true,
      reconcile: false,
    };
  }

  return hold(failed);
}
