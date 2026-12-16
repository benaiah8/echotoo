/**
 * DEV Discover staged presentation — reveals accepted rows in bounded chunks.
 * When disabled, returns accepted rows unchanged (batch-equivalent).
 *
 * Lifecycle:
 * - Every pump/callback is bound to a monotonic `generation`.
 * - Hide / filter / refresh / unmount invalidate the generation so late
 *   callbacks cannot update presented rows or emit chunk diagnostics.
 * - Equivalent accepted signatures do not restart an in-flight or completed
 *   session (avoids reset→keep_prefix duplicate work / Strict Mode churn).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  DISCOVER_STAGED_FRAME_BOUNDARIES,
  EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS,
  areDiscoverAcceptedRowIdsEqual,
  areDiscoverAcceptedRowRefsEqual,
  classifyDiscoverStagedCancel,
  discoverAcceptedRowsSignature,
  isDiscoverStagedPresentationEnabled,
  planDiscoverPresentationChunks,
  planDiscoverStagedSession,
  refreshDiscoverPresentedRowsFromAccepted,
  shouldRunDiscoverStagedBatchTeardown,
  shouldSkipEquivalentDiscoverStaging,
  shouldUseDiscoverStagedPresentation,
  sliceDiscoverPresentationChunks,
  type DiscoverStagedCancelReason,
} from "../lib/people/discoverStagedPresentation";
import {
  noteDiscoverStagedCancelled,
  noteDiscoverStagedChunkEnqueued,
  noteDiscoverStagedComplete,
  noteDiscoverStagedFirstUseful,
  noteDiscoverStagedSessionStart,
  type DiscoverLoadPresentSurface,
} from "../lib/people/discoverLoadPresentationDebug";
import { scheduleAfterAnimationFrames } from "../lib/progressiveFeedStagedPresentation";

export type UseDiscoverStagedPresentationResult<T> = {
  /** Rows safe to mount in the Discover list. */
  presentedRows: T[];
  /** True while more accepted rows are withheld pending frames. */
  stagingActive: boolean;
  acceptedCount: number;
  presentedCount: number;
};

type RowWithId = { opportunity_id: string };

function presentedIdsMatch(
  presented: readonly RowWithId[],
  immediate: readonly RowWithId[]
): boolean {
  if (presented.length !== immediate.length) return false;
  for (let i = 0; i < presented.length; i += 1) {
    if (presented[i]!.opportunity_id !== immediate[i]!.opportunity_id) return false;
  }
  return true;
}

/**
 * @param cancelKey Stable key: `${accountId}|${filter}|${scrollReset}` —
 *   changes cancel pending presentation (account / filter / refresh).
 * @param stagedFlagEnabled When set, replaces the Discover DBG localStorage
 *   gate (Combined passes `isCombinedDiscoverStagedPresentationEnabled()`).
 */
export function useDiscoverStagedPresentation<T extends RowWithId>(opts: {
  isDiscoverScope: boolean;
  acceptedRows: T[];
  peopleTabVisible: boolean;
  cancelKey: string;
  stagedFlagEnabled?: boolean;
  /** Surface lane for load-present staged notes (Combined vs Discover). */
  loadPresentSurface?: DiscoverLoadPresentSurface;
}): UseDiscoverStagedPresentationResult<T> {
  const flagOn =
    opts.stagedFlagEnabled !== undefined
      ? opts.stagedFlagEnabled
      : isDiscoverStagedPresentationEnabled();
  const enabled = shouldUseDiscoverStagedPresentation({
    enabled: flagOn,
    isDiscoverScope: opts.isDiscoverScope,
    acceptedCount: opts.acceptedRows.length,
  });
  /** Id-order fingerprint — drive deps use this so same-id field updates do not tear down pumps. */
  const acceptedSignature = discoverAcceptedRowsSignature(opts.acceptedRows);

  const [presentedRows, setPresentedRows] = useState<T[]>(() =>
    enabled ? [] : opts.acceptedRows
  );
  const [stagingActive, setStagingActive] = useState(false);

  const generationRef = useRef(0);
  const cancelRafRef = useRef<(() => void) | null>(null);
  const presentedRef = useRef(presentedRows);
  presentedRef.current = presentedRows;
  const acceptedRef = useRef(opts.acceptedRows);
  acceptedRef.current = opts.acceptedRows;
  const cancelKeyRef = useRef(opts.cancelKey);
  const visibleRef = useRef(opts.peopleTabVisible);
  visibleRef.current = opts.peopleTabVisible;
  const loadPresentSurfaceRef = useRef(opts.loadPresentSurface);
  loadPresentSurfaceRef.current = opts.loadPresentSurface;
  const mountedRef = useRef(true);
  const firstUsefulNotedRef = useRef(false);
  const stagingActiveRef = useRef(false);
  const activeSignatureRef = useRef<string | null>(null);
  const flagOnRef = useRef(flagOn);
  flagOnRef.current = flagOn;
  /** Last visibility seen by the hide effect — detect true→false edges. */
  const wasVisibleRef = useRef(opts.peopleTabVisible);

  const clearPending = () => {
    cancelRafRef.current?.();
    cancelRafRef.current = null;
  };

  const setStagingActiveBoth = (on: boolean) => {
    if (stagingActiveRef.current === on) return;
    stagingActiveRef.current = on;
    setStagingActive(on);
  };

  /**
   * Invalidate all in-flight pumps. Late callbacks must no-op against the
   * new generation and must not mutate presented rows.
   */
  const invalidateGeneration = (
    reason: DiscoverStagedCancelReason | null,
    optsInvalidate?: { note?: boolean }
  ) => {
    generationRef.current += 1;
    clearPending();
    setStagingActiveBoth(false);
    activeSignatureRef.current = null;
    if (reason && flagOnRef.current && optsInvalidate?.note !== false) {
      noteDiscoverStagedCancelled({
        reason,
        surface: loadPresentSurfaceRef.current,
      });
    }
  };

  /**
   * Batch / non-staging: presented output is derived from `acceptedRows`
   * (see return below). Only tear down in-flight pumps; never mirror
   * acceptedRows into presented state (avoids unstable-[] update loops).
   */
  const enterBatchPresentation = (accepted: T[]) => {
    const needsTeardown = shouldRunDiscoverStagedBatchTeardown({
      stagingActive: stagingActiveRef.current,
      hasPendingPump: cancelRafRef.current != null,
    });
    if (needsTeardown) {
      invalidateGeneration(null, { note: false });
    }
    presentedRef.current = accepted;
    firstUsefulNotedRef.current = false;
    activeSignatureRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      invalidateGeneration(flagOnRef.current ? "unmount" : null, {
        note: flagOnRef.current,
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- unmount only
  }, []);

  // Flag / non-discover / below-threshold: derive from accepted; idempotent.
  useLayoutEffect(() => {
    if (!opts.isDiscoverScope || !flagOn || !enabled) {
      enterBatchPresentation(opts.acceptedRows);
      return;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- batch gate only
  }, [opts.isDiscoverScope, flagOn, enabled, opts.acceptedRows]);

  // Tab hidden: always invalidate pending work; keep presented content.
  useEffect(() => {
    if (!opts.isDiscoverScope || !flagOn) {
      wasVisibleRef.current = opts.peopleTabVisible;
      return;
    }
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = opts.peopleTabVisible;
    if (wasVisible && !opts.peopleTabVisible) {
      invalidateGeneration("tab_hidden");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- visibility edge only
  }, [opts.peopleTabVisible, opts.isDiscoverScope, flagOn]);

  // Explicit cancel key (account / filter / refresh).
  useEffect(() => {
    if (!opts.isDiscoverScope || !flagOn) {
      cancelKeyRef.current = opts.cancelKey;
      return;
    }
    const prev = cancelKeyRef.current;
    if (prev !== opts.cancelKey) {
      const reason = classifyDiscoverStagedCancel(prev, opts.cancelKey);
      cancelKeyRef.current = opts.cancelKey;
      invalidateGeneration(reason);
      const empty = EMPTY_DISCOVER_STAGED_ACCEPTED_ROWS as T[];
      presentedRef.current = empty;
      setPresentedRows(empty);
      firstUsefulNotedRef.current = false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opts.cancelKey, opts.isDiscoverScope, flagOn]);

  const applyPresentedContentRefresh = (rows: T[], accepted: T[]) => {
    const refreshed = refreshDiscoverPresentedRowsFromAccepted(rows, accepted);
    if (!refreshed.changed) return false;
    presentedRef.current = refreshed.rows;
    setPresentedRows(refreshed.rows);
    return true;
  };

  // Phase 2S — same id-order field updates: refresh presented prefix without
  // tearing down the drive effect / pumps (drive deps key on signature only).
  useLayoutEffect(() => {
    if (!opts.isDiscoverScope || !flagOn || !enabled) return;
    const accepted = opts.acceptedRows;
    if (activeSignatureRef.current !== acceptedSignature) return;
    if (presentedRef.current.length === 0) return;
    applyPresentedContentRefresh(presentedRef.current, accepted);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sync on accepted identity; gate on signature
  }, [
    opts.acceptedRows,
    acceptedSignature,
    opts.isDiscoverScope,
    flagOn,
    enabled,
  ]);

  // Drive staging from accepted rows (structural / id-order changes only).
  useEffect(() => {
    if (!opts.isDiscoverScope || !flagOn) return;
    if (!enabled) return;
    if (!opts.peopleTabVisible) return;

    const accepted = acceptedRef.current;
    const signature = acceptedSignature;
    const presented = presentedRef.current;

    if (
      shouldSkipEquivalentDiscoverStaging({
        acceptedSignature: signature,
        activeSignature: activeSignatureRef.current,
        presentedCount: presented.length,
        acceptedCount: accepted.length,
        stagingActive: stagingActiveRef.current,
      })
    ) {
      applyPresentedContentRefresh(presented, accepted);
      return;
    }

    // Fully presented this exact accepted set — mark complete, do not restart.
    if (
      accepted.length > 0 &&
      presented.length >= accepted.length &&
      areDiscoverAcceptedRowIdsEqual(
        presented.slice(0, accepted.length),
        accepted
      )
    ) {
      applyPresentedContentRefresh(presented, accepted);
      activeSignatureRef.current = signature;
      setStagingActiveBoth(false);
      clearPending();
      return;
    }

    const plan = planDiscoverStagedSession(accepted, presented);

    if (plan.mode === "batch") {
      clearPending();
      setStagingActiveBoth(false);
      if (!areDiscoverAcceptedRowRefsEqual(presentedRef.current, accepted)) {
        presentedRef.current = accepted;
        setPresentedRows(accepted);
      } else {
        presentedRef.current = accepted;
      }
      activeSignatureRef.current = signature;
      if (accepted.length > 0 && !firstUsefulNotedRef.current) {
        firstUsefulNotedRef.current = true;
        noteDiscoverStagedFirstUseful({
          presentedCount: accepted.length,
          acceptedCount: accepted.length,
          surface: loadPresentSurfaceRef.current,
        });
      }
      return;
    }

    if (plan.remaining.length === 0) {
      clearPending();
      setStagingActiveBoth(false);
      if (plan.mode === "reset") {
        presentedRef.current = plan.immediate;
        setPresentedRows(plan.immediate);
      } else if (plan.mode === "keep_prefix") {
        if (presentedIdsMatch(presented, plan.immediate)) {
          applyPresentedContentRefresh(presented, accepted);
        } else {
          presentedRef.current = plan.immediate;
          setPresentedRows(plan.immediate);
        }
      }
      activeSignatureRef.current = signature;
      return;
    }

    // keep_prefix structural continue (e.g. pagination): refresh presented
    // prefix from latest accepted objects before pumping the tail.
    if (plan.mode === "keep_prefix") {
      if (presentedIdsMatch(presented, plan.immediate)) {
        applyPresentedContentRefresh(presented, accepted);
      } else {
        presentedRef.current = plan.immediate;
        setPresentedRows(plan.immediate);
      }
    }

    // New generation for this pump chain. Effect cleanup invalidates it
    // (Strict Mode remount / dep change) so late callbacks cannot commit.
    const generation = ++generationRef.current;
    clearPending();
    activeSignatureRef.current = signature;

    const presentedForPlan = presentedRef.current;
    const tail =
      plan.mode === "reset"
        ? accepted.slice(plan.immediate.length)
        : accepted.slice(presentedForPlan.length);
    const sizes = planDiscoverPresentationChunks(tail.length);
    const chunks = sliceDiscoverPresentationChunks(tail, sizes);

    noteDiscoverStagedSessionStart({
      acceptedCount: accepted.length,
      presentedCount:
        plan.mode === "reset"
          ? plan.immediate.length
          : presentedForPlan.length,
      totalChunks:
        plan.mode === "reset"
          ? sizes.length + (plan.immediate.length > 0 ? 1 : 0)
          : sizes.length,
      mode: plan.mode,
      generation,
      surface: loadPresentSurfaceRef.current,
    });

    const commitChunk = (
      nextRows: T[],
      chunkIndex: number,
      chunkSize: number
    ): boolean => {
      if (generation !== generationRef.current) return false;
      if (!mountedRef.current) return false;
      if (!visibleRef.current) {
        // Visibility effect owns the tab_hidden diagnostic. Quietly drop this
        // generation so a raced callback cannot commit rows.
        if (generation === generationRef.current) {
          generationRef.current += 1;
          clearPending();
          setStagingActiveBoth(false);
          activeSignatureRef.current = null;
        }
        return false;
      }
      presentedRef.current = nextRows;
      setPresentedRows(nextRows);
      // Re-check after scheduling state: a hide/filter may have invalidated.
      if (generation !== generationRef.current) return false;
      noteDiscoverStagedChunkEnqueued({
        chunkIndex,
        chunkSize,
        presentedCount: nextRows.length,
        acceptedCount: acceptedRef.current.length,
        generation,
        surface: loadPresentSurfaceRef.current,
      });
      if (nextRows.length > 0 && !firstUsefulNotedRef.current) {
        firstUsefulNotedRef.current = true;
        noteDiscoverStagedFirstUseful({
          presentedCount: nextRows.length,
          acceptedCount: acceptedRef.current.length,
          surface: loadPresentSurfaceRef.current,
        });
      }
      return true;
    };

    if (plan.mode === "reset") {
      if (
        !commitChunk(plan.immediate, 0, plan.immediate.length) ||
        generation !== generationRef.current
      ) {
        return;
      }
    }

    if (chunks.length === 0) {
      setStagingActiveBoth(false);
      if (generation === generationRef.current) {
        noteDiscoverStagedComplete({
          acceptedCount: accepted.length,
          presentedCount: presentedRef.current.length,
          surface: loadPresentSurfaceRef.current,
        });
      }
      return;
    }

    setStagingActiveBoth(true);
    let nextIndex = 0;

    const pump = () => {
      if (generation !== generationRef.current) return;
      cancelRafRef.current = scheduleAfterAnimationFrames(
        DISCOVER_STAGED_FRAME_BOUNDARIES,
        () => {
          if (generation !== generationRef.current) return;
          if (!mountedRef.current) return;
          if (!visibleRef.current) {
            if (generation === generationRef.current) {
              generationRef.current += 1;
              clearPending();
              setStagingActiveBoth(false);
              activeSignatureRef.current = null;
            }
            return;
          }

          const chunk = chunks[nextIndex] ?? [];
          const chunkIndex =
            plan.mode === "reset" ? nextIndex + 1 : nextIndex;
          nextIndex += 1;

          const prev = presentedRef.current;
          const latest = acceptedRef.current;
          if (
            prev.length > 0 &&
            !latest
              .slice(0, prev.length)
              .every((r, i) => r.opportunity_id === prev[i]?.opportunity_id)
          ) {
            // Accepted set changed under us — let the drive effect reconcile.
            invalidateGeneration("superseded", { note: true });
            return;
          }

          // Prefer live accepted rows at these indices (same-id field updates
          // that landed after this session's chunk snapshot).
          const liveChunk = chunk.map((row, i) => {
            const live = latest[prev.length + i];
            return live && live.opportunity_id === row.opportunity_id ? live : row;
          });
          const next = prev.concat(liveChunk);
          if (!commitChunk(next, chunkIndex, liveChunk.length)) return;

          if (nextIndex >= chunks.length) {
            if (generation !== generationRef.current) return;
            setStagingActiveBoth(false);
            activeSignatureRef.current = discoverAcceptedRowsSignature(
              acceptedRef.current
            );
            noteDiscoverStagedComplete({
              acceptedCount: acceptedRef.current.length,
              presentedCount: presentedRef.current.length,
              surface: loadPresentSurfaceRef.current,
            });
            return;
          }
          pump();
        }
      );
    };

    pump();

    return () => {
      // Strict Mode / dep change: drop this generation's callbacks only.
      if (generation === generationRef.current) {
        generationRef.current += 1;
        clearPending();
        setStagingActiveBoth(false);
        // Keep activeSignature so the remount can skip equivalent restarts
        // when presentation already reached the accepted set; otherwise clear
        // so a remount may continue from the current presented prefix.
        if (
          presentedRef.current.length < acceptedRef.current.length ||
          !areDiscoverAcceptedRowIdsEqual(
            presentedRef.current.slice(0, acceptedRef.current.length),
            acceptedRef.current
          )
        ) {
          activeSignatureRef.current = null;
        }
      }
    };
  }, [
    opts.isDiscoverScope,
    flagOn,
    enabled,
    opts.peopleTabVisible,
    acceptedSignature,
    opts.cancelKey,
  ]);

  if (!opts.isDiscoverScope || !flagOn) {
    return {
      presentedRows: opts.acceptedRows,
      stagingActive: false,
      acceptedCount: opts.acceptedRows.length,
      presentedCount: opts.acceptedRows.length,
    };
  }

  if (!enabled) {
    return {
      presentedRows: opts.acceptedRows,
      stagingActive: false,
      acceptedCount: opts.acceptedRows.length,
      presentedCount: opts.acceptedRows.length,
    };
  }

  return {
    presentedRows,
    stagingActive,
    acceptedCount: opts.acceptedRows.length,
    presentedCount: presentedRows.length,
  };
}
