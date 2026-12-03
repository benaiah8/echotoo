import { useCallback, useEffect, useState } from "react";
import { getCurrentUserIsReportReviewer } from "../api/services/reportReview";
import { supabase } from "../lib/supabaseClient";

type AuthSession = {
  user?: { id?: string | null } | null;
} | null;

type ReviewerSnapshot = {
  isReportReviewer: boolean;
  loading: boolean;
  error: boolean;
};

type SnapshotListener = (snap: ReviewerSnapshot) => void;

let cachedReviewer: boolean | null = null;
let cachedForUserId: string | null = null;
/** Confirmed lookup failure for this user. Not a non-reviewer result. */
let lookupFailedForUserId: string | null = null;
let inflight: Promise<boolean> | null = null;
let inflightUserId: string | null = null;
/** Serializes cache/inflight decisions so concurrent mounts cannot double-fetch. */
let resolveGate: Promise<void> = Promise.resolve();

const listeners = new Set<SnapshotListener>();
let authSubscription: { unsubscribe: () => void } | null = null;

function hasLookupError(): boolean {
  return lookupFailedForUserId != null && cachedReviewer === null;
}

function currentSnapshot(loading?: boolean): ReviewerSnapshot {
  const hasCache = cachedReviewer !== null;
  const checking = typeof loading === "boolean" ? loading : !hasCache && !hasLookupError();
  return {
    isReportReviewer: cachedReviewer ?? false,
    loading: checking,
    error: checking ? false : hasLookupError(),
  };
}

function emitSnapshot(loading?: boolean): void {
  const snap = currentSnapshot(loading);
  for (const listener of listeners) {
    listener(snap);
  }
}

/**
 * Reset module cache. Bumps past in-flight writers via promise identity
 * (see resolveIsReportReviewer finally). Prefer identity-aware auth handling
 * over calling this on every auth event.
 */
export function clearReportReviewerCache(): void {
  cachedReviewer = null;
  cachedForUserId = null;
  lookupFailedForUserId = null;
  inflight = null;
  inflightUserId = null;
}

/**
 * Decide cache/inflight under the gate, but return the network promise as a
 * wrapped value so the gate releases before the GET completes (account switch
 * must not deadlock behind a prior in-flight lookup).
 */
async function beginReportReviewerLookup(): Promise<{
  result: Promise<boolean>;
}> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const uid = session?.user?.id ?? null;

  if (!uid) {
    cachedReviewer = false;
    cachedForUserId = null;
    inflight = null;
    inflightUserId = null;
    return { result: Promise.resolve(false) };
  }

  if (cachedForUserId === uid && cachedReviewer !== null) {
    return { result: Promise.resolve(cachedReviewer) };
  }

  if (lookupFailedForUserId === uid) {
    return {
      result: Promise.reject(new Error("report reviewer lookup failed")),
    };
  }

  if (inflight && inflightUserId === uid) {
    return { result: inflight };
  }

  const requestUserId = uid;
  const request = getCurrentUserIsReportReviewer()
    .then(async (ok) => {
      const {
        data: { session: latest },
      } = await supabase.auth.getSession();
      const latestUid = latest?.user?.id ?? null;
      // Late result for another account must never populate current cache.
      if (latestUid !== requestUserId) {
        return ok;
      }
      cachedReviewer = ok;
      cachedForUserId = requestUserId;
      return ok;
    })
    .catch(async (err) => {
      const {
        data: { session: latest },
      } = await supabase.auth.getSession();
      const latestUid = latest?.user?.id ?? null;
      // Remember the failure without recording a confirmed non-reviewer.
      if (latestUid === requestUserId) {
        cachedReviewer = null;
        cachedForUserId = null;
        lookupFailedForUserId = requestUserId;
      }
      throw err;
    })
    .finally(() => {
      if (inflight === request) {
        inflight = null;
        inflightUserId = null;
      }
    });

  inflight = request;
  inflightUserId = requestUserId;
  return { result: request };
}

/**
 * Shared resolve for UI reviewer flag. Dedupes concurrent same-user lookups.
 * Does not authorize privileged writes — server RLS/RPC/Edge remain authoritative.
 */
export function resolveIsReportReviewer(): Promise<boolean> {
  const decision = resolveGate.then(() => beginReportReviewerLookup());
  resolveGate = decision.then(
    () => undefined,
    () => undefined
  );
  return decision.then((joined) => joined.result);
}

/**
 * Auth-event policy for the shared reviewer cache.
 * INITIAL_SESSION / TOKEN_REFRESHED must not bust a valid same-user cache.
 * Role grants/revokes mid-session are not auto-refetched (UI-only flag; see module note).
 */
export function applyReportReviewerAuthEvent(
  event: string,
  session: AuthSession
): void {
  const uid = session?.user?.id ?? null;

  if (event === "SIGNED_OUT" || !uid) {
    clearReportReviewerCache();
    cachedReviewer = false;
    cachedForUserId = null;
    emitSnapshot(false);
    return;
  }

  if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") {
    if (lookupFailedForUserId === uid) {
      emitSnapshot(false);
      return;
    }
    if (cachedForUserId === uid && cachedReviewer !== null) {
      emitSnapshot(false);
      return;
    }
    emitSnapshot(true);
    void resolveIsReportReviewer().then(
      () => {
        emitSnapshot(false);
      },
      () => {
        emitSnapshot(false);
      }
    );
    return;
  }

  if (event === "SIGNED_IN" || event === "USER_UPDATED") {
    if (cachedForUserId != null && cachedForUserId !== uid) {
      clearReportReviewerCache();
    }
    if (lookupFailedForUserId === uid && cachedForUserId == null) {
      emitSnapshot(false);
      return;
    }
    if (cachedForUserId === uid && cachedReviewer !== null) {
      emitSnapshot(false);
      return;
    }
    emitSnapshot(true);
    void resolveIsReportReviewer().then(
      () => {
        emitSnapshot(false);
      },
      () => {
        emitSnapshot(false);
      }
    );
  }
}

/** Explicit retry after a failed lookup. Does not run on remount. */
export function retryReportReviewerLookup(): Promise<boolean> {
  lookupFailedForUserId = null;
  clearReportReviewerCache();
  emitSnapshot(true);
  return resolveIsReportReviewer();
}

function ensureReportReviewerAuthSubscription(): void {
  if (authSubscription) return;
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    applyReportReviewerAuthEvent(event, session);
  });
  authSubscription = data.subscription;
}

/** Test helper: wipe module state between cases. */
export function resetReportReviewerModuleForTests(): void {
  clearReportReviewerCache();
  cachedReviewer = null;
  cachedForUserId = null;
  resolveGate = Promise.resolve();
  listeners.clear();
  if (authSubscription) {
    authSubscription.unsubscribe();
    authSubscription = null;
  }
}

/** Test helper: inspect cache without mounting React. */
export function getReportReviewerCacheForTests(): {
  cachedReviewer: boolean | null;
  cachedForUserId: string | null;
  hasInflight: boolean;
  inflightUserId: string | null;
  lookupFailedForUserId: string | null;
} {
  return {
    cachedReviewer,
    cachedForUserId,
    hasInflight: inflight != null,
    inflightUserId,
    lookupFailedForUserId,
  };
}

/**
 * Shared reviewer flag for admin UI visibility only.
 * One module auth subscription; concurrent mounts share cache + inflight.
 *
 * Mid-session reviewer grant/revoke: cache stays until identity change / logout.
 * Privileged actions still require server checks — recommend a narrow manual
 * refresh (e.g. after admin self-serve tooling) if live UI updates are needed.
 */
export function useIsReportReviewer(): {
  isReportReviewer: boolean;
  loading: boolean;
  error: boolean;
  retry: () => void;
} {
  const [isReportReviewer, setIsReportReviewer] = useState(
    () => cachedReviewer ?? false
  );
  const [loading, setLoading] = useState(
    cachedReviewer === null && lookupFailedForUserId == null
  );
  const [error, setError] = useState(hasLookupError);

  useEffect(() => {
    let cancelled = false;
    ensureReportReviewerAuthSubscription();

    const listener: SnapshotListener = (snap) => {
      if (cancelled) return;
      setIsReportReviewer(snap.isReportReviewer);
      setLoading(snap.loading);
      setError(snap.error);
    };
    listeners.add(listener);

    void resolveIsReportReviewer().then(
      (ok) => {
        if (cancelled) return;
        setIsReportReviewer(ok);
        setLoading(false);
        setError(false);
      },
      () => {
        if (cancelled) return;
        setIsReportReviewer(false);
        setLoading(false);
        setError(true);
      }
    );

    return () => {
      cancelled = true;
      listeners.delete(listener);
    };
  }, []);

  const retry = useCallback(() => {
    setLoading(true);
    setError(false);
    void retryReportReviewerLookup().then(
      (ok) => {
        setIsReportReviewer(ok);
        setLoading(false);
        setError(false);
      },
      () => {
        setIsReportReviewer(false);
        setLoading(false);
        setError(true);
      }
    );
  }, []);

  return { isReportReviewer, loading, error, retry };
}
