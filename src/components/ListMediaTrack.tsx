/**
 * Local three-slot transform track for scrolling Post media.
 * No Swiper instance, document listeners, or idle animation frames.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type TransitionEvent as ReactTransitionEvent,
} from "react";
import {
  LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS,
  LIST_MEDIA_TRACK_SETTLE_MS,
  clampListMediaTrackDragPx,
  commitListMediaTrackIndex,
  listMediaTrackNeighborIndices,
  listMediaTrackTranslatePx,
  resolveListMediaTrackAxis,
  resolveListMediaTrackSnap,
  type ListMediaTrackAxis,
  type ListMediaTrackPhase,
  type ListMediaTrackSnap,
  type ListMediaTrackWrap,
} from "../lib/listMediaTrackGesture";
import { noteListMediaGesture } from "../lib/iosStabilityDiagnostics";

type SlotRole = "prev" | "current" | "next";

export type ListMediaTrackRenderOptions = {
  /** Near-viewport card: admit adjacent images without clipped IO. */
  prepare: boolean;
};

type Props = {
  count: number;
  index: number;
  wrap: ListMediaTrackWrap;
  thresholdPx: number;
  hostVisible: boolean;
  intrinsicHeight?: boolean;
  className?: string;
  style?: CSSProperties;
  onIndexChange: (index: number) => void;
  /** Permanent horizontal interaction (existing disableOnInteraction). */
  onGestureMoved?: () => void;
  /** Temporary autoplay lock for the whole pointer/settle session. */
  onInteractionLockChange?: (locked: boolean) => void;
  /** Reset tap-suppression at the start of an independent pointer session. */
  onPointerSessionStart?: () => void;
  renderSlot: (
    logicalIndex: number,
    role: SlotRole,
    options: ListMediaTrackRenderOptions,
  ) => ReactNode;
};

export default function ListMediaTrack({
  count,
  index,
  wrap,
  thresholdPx,
  hostVisible,
  intrinsicHeight = false,
  className = "",
  style,
  onIndexChange,
  onGestureMoved,
  onInteractionLockChange,
  onPointerSessionStart,
  renderSlot,
}: Props) {
  const gestureRef = useRef<HTMLDivElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const widthRef = useRef(0);
  const dragPxRef = useRef(0);
  const axisRef = useRef<ListMediaTrackAxis>("undecided");
  const phaseRef = useRef<ListMediaTrackPhase>("idle");
  const originRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const releasingRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const settleGenerationRef = useRef(0);
  const pendingSnapRef = useRef<ListMediaTrackSnap>("stay");
  const pendingDestinationRef = useRef(index);
  const settleStartIndexRef = useRef(index);
  const horizontalMovedRef = useRef(false);
  const unexpectedCaptureLossRef = useRef(false);
  const settleFallbackUsedRef = useRef(false);
  const indexRef = useRef(index);
  const countRef = useRef(count);
  const wrapRef = useRef(wrap);
  const onIndexChangeRef = useRef(onIndexChange);
  const onGestureMovedRef = useRef(onGestureMoved);
  const onInteractionLockChangeRef = useRef(onInteractionLockChange);
  const onPointerSessionStartRef = useRef(onPointerSessionStart);
  const hostVisibleRef = useRef(hostVisible);
  const [nearViewport, setNearViewport] = useState(false);
  const [promoting, setPromoting] = useState(false);

  indexRef.current = index;
  countRef.current = count;
  wrapRef.current = wrap;
  onIndexChangeRef.current = onIndexChange;
  onGestureMovedRef.current = onGestureMoved;
  onInteractionLockChangeRef.current = onInteractionLockChange;
  onPointerSessionStartRef.current = onPointerSessionStart;
  hostVisibleRef.current = hostVisible;

  const neighbors = listMediaTrackNeighborIndices(index, count, wrap);
  const prepareAdjacent = hostVisible && nearViewport;

  const setPhase = useCallback((phase: ListMediaTrackPhase) => {
    phaseRef.current = phase;
  }, []);

  const setInteractionLock = useCallback((locked: boolean) => {
    onInteractionLockChangeRef.current?.(locked);
  }, []);

  const setTrackPromotion = useCallback((active: boolean) => {
    setPromoting(active);
    const track = trackRef.current;
    if (!track) return;
    if (active) track.style.willChange = "transform";
    else track.style.willChange = "auto";
  }, []);

  const applyTrackTransform = useCallback(
    (dragPx: number, withTransition: boolean) => {
      const track = trackRef.current;
      if (!track) return;
      const width = widthRef.current;
      track.style.transition = withTransition
        ? `transform ${LIST_MEDIA_TRACK_SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
        : "none";
      if (width <= 0) {
        if (dragPx === 0) {
          track.style.transform = "translate3d(-33.3333%, 0, 0)";
        }
        return;
      }
      const x = listMediaTrackTranslatePx({ slotWidthPx: width, dragPx });
      track.style.transform = `translate3d(${x}px, 0, 0)`;
    },
    [],
  );

  const measureWidth = useCallback(() => {
    const width = viewportRef.current?.clientWidth ?? 0;
    if (width === widthRef.current) return;
    widthRef.current = width;
    if (phaseRef.current !== "settling" && phaseRef.current !== "dragging") {
      applyTrackTransform(dragPxRef.current, false);
    }
  }, [applyTrackTransform]);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const releasePointer = useCallback((pointerId: number) => {
    const el = gestureRef.current;
    if (!el) return;
    releasingRef.current = true;
    try {
      if (el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      /* ignore */
    } finally {
      releasingRef.current = false;
    }
  }, []);

  const clearGestureOrigin = useCallback(() => {
    const origin = originRef.current;
    if (origin) releasePointer(origin.id);
    originRef.current = null;
    axisRef.current = "undecided";
  }, [releasePointer]);

  const recenter = useCallback(() => {
    dragPxRef.current = 0;
    applyTrackTransform(0, false);
  }, [applyTrackTransform]);

  const reportGesture = useCallback(
    (params: {
      outcome: string;
      snap: ListMediaTrackSnap;
      committedIndex: number;
      settleFallback?: boolean;
      axis?: ListMediaTrackAxis;
    }) => {
      noteListMediaGesture({
        outcome: params.outcome,
        axis: params.axis ?? axisRef.current,
        phase: phaseRef.current,
        startIndex: settleStartIndexRef.current,
        intendedDestination: pendingDestinationRef.current,
        committedIndex: params.committedIndex,
        snap: params.snap,
        cancelReason:
          params.outcome === "stay" || params.outcome === "cancel"
            ? params.outcome
            : undefined,
        unexpectedCaptureLoss: unexpectedCaptureLossRef.current,
        settleFallback: params.settleFallback === true,
        settleMs: LIST_MEDIA_TRACK_SETTLE_MS,
        captureHeld: Boolean(
          originRef.current &&
            gestureRef.current?.hasPointerCapture?.(originRef.current.id),
        ),
        prepareAdjacent,
        nearViewport,
      });
    },
    [nearViewport, prepareAdjacent],
  );

  const finishSettle = useCallback(
    (generation: number, fromFallback: boolean) => {
      if (generation !== settleGenerationRef.current) return;
      if (phaseRef.current !== "settling") return;
      clearSettleTimer();
      settleFallbackUsedRef.current = fromFallback;
      const snap = pendingSnapRef.current;
      const destination = pendingDestinationRef.current;
      const startIndex = settleStartIndexRef.current;
      const axis = axisRef.current;
      clearGestureOrigin();
      setPhase("idle");
      setTrackPromotion(false);
      setInteractionLock(false);

      if (snap === "stay" || destination === startIndex) {
        recenter();
        reportGesture({
          outcome: "stay",
          snap: "stay",
          committedIndex: startIndex,
          settleFallback: fromFallback,
          axis,
        });
        return;
      }

      dragPxRef.current = 0;
      // Commit first; index layout effect recenters with transition disabled.
      onIndexChangeRef.current(destination);
      reportGesture({
        outcome: "commit",
        snap,
        committedIndex: destination,
        settleFallback: fromFallback,
        axis,
      });
    },
    [
      clearGestureOrigin,
      clearSettleTimer,
      recenter,
      reportGesture,
      setInteractionLock,
      setPhase,
      setTrackPromotion,
    ],
  );

  const settleTo = useCallback(
    (snap: ListMediaTrackSnap) => {
      const width = widthRef.current;
      clearSettleTimer();
      if (width <= 0) {
        pendingSnapRef.current = "stay";
        pendingDestinationRef.current = indexRef.current;
        settleStartIndexRef.current = indexRef.current;
        const generation = ++settleGenerationRef.current;
        setPhase("settling");
        finishSettle(generation, false);
        return;
      }

      const startIndex = indexRef.current;
      const destination = commitListMediaTrackIndex({
        currentIndex: startIndex,
        count: countRef.current,
        snap,
        wrap: wrapRef.current,
      });
      settleStartIndexRef.current = startIndex;
      pendingSnapRef.current = snap;
      pendingDestinationRef.current = destination;

      if (snap !== "stay" && destination !== startIndex) {
        onGestureMovedRef.current?.();
        horizontalMovedRef.current = true;
      }

      const targetDrag =
        snap === "next" ? -width : snap === "prev" ? width : 0;
      const generation = ++settleGenerationRef.current;
      setPhase("settling");
      setTrackPromotion(true);
      dragPxRef.current = targetDrag;
      applyTrackTransform(targetDrag, true);
      settleTimerRef.current = window.setTimeout(() => {
        finishSettle(generation, true);
      }, LIST_MEDIA_TRACK_SETTLE_FALLBACK_MS);
    },
    [
      applyTrackTransform,
      clearSettleTimer,
      finishSettle,
      setPhase,
      setTrackPromotion,
    ],
  );

  const onTrackTransitionEnd = useCallback(
    (event: ReactTransitionEvent<HTMLDivElement>) => {
      if (event.target !== trackRef.current) return;
      if (event.propertyName !== "transform") return;
      if (phaseRef.current !== "settling") return;
      finishSettle(settleGenerationRef.current, false);
    },
    [finishSettle],
  );

  useLayoutEffect(() => {
    measureWidth();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureWidth());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureWidth]);

  useEffect(() => {
    const el = gestureRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        setNearViewport(Boolean(entry?.isIntersecting));
      },
      { root: null, rootMargin: "120px", threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (phaseRef.current === "settling" || phaseRef.current === "dragging") {
      return;
    }
    recenter();
  }, [index, count, wrap, recenter]);

  useEffect(() => {
    if (hostVisible) return;
    settleGenerationRef.current += 1;
    clearSettleTimer();
    clearGestureOrigin();
    setPhase("idle");
    setTrackPromotion(false);
    setInteractionLock(false);
    recenter();
    setNearViewport(false);
  }, [
    hostVisible,
    clearGestureOrigin,
    clearSettleTimer,
    recenter,
    setInteractionLock,
    setPhase,
    setTrackPromotion,
  ]);

  useEffect(() => {
    return () => {
      settleGenerationRef.current += 1;
      clearSettleTimer();
      clearGestureOrigin();
      setInteractionLock(false);
    };
  }, [clearGestureOrigin, clearSettleTimer, setInteractionLock]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!hostVisibleRef.current || countRef.current <= 1) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    // People-style: ignore new touches while a commit is animating.
    if (phaseRef.current === "settling") return;

    if (widthRef.current <= 0) {
      measureWidth();
    }
    if (widthRef.current <= 0) return;

    unexpectedCaptureLossRef.current = false;
    horizontalMovedRef.current = false;
    settleFallbackUsedRef.current = false;
    axisRef.current = "undecided";
    dragPxRef.current = 0;
    applyTrackTransform(0, false);
    setPhase("pending");
    setInteractionLock(true);
    onPointerSessionStartRef.current?.();
    originRef.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = originRef.current;
    if (!origin || origin.id !== event.pointerId) return;
    if (phaseRef.current === "settling" || phaseRef.current === "idle") return;

    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (axisRef.current === "undecided") {
      axisRef.current = resolveListMediaTrackAxis(dx, dy);
    }
    if (axisRef.current === "vertical") {
      // Yield vertical to native scrolling; end session without capture.
      return;
    }
    if (axisRef.current !== "horizontal") return;

    if (phaseRef.current !== "dragging") {
      setPhase("dragging");
      setTrackPromotion(true);
    }

    if (!event.currentTarget.hasPointerCapture?.(event.pointerId)) {
      try {
        event.currentTarget.setPointerCapture?.(event.pointerId);
      } catch {
        /* ignore */
      }
    }

    const currentNeighbors = listMediaTrackNeighborIndices(
      indexRef.current,
      countRef.current,
      wrapRef.current,
    );
    const nextDrag = clampListMediaTrackDragPx({
      dragPx: dx,
      slotWidthPx: widthRef.current,
      hasPrev: currentNeighbors.prev != null,
      hasNext: currentNeighbors.next != null,
    });
    dragPxRef.current = nextDrag;
    applyTrackTransform(nextDrag, false);
    if (Math.abs(nextDrag) >= thresholdPx) {
      horizontalMovedRef.current = true;
      onGestureMovedRef.current?.();
    }
  };

  const endGesture = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
    fromUnexpectedCaptureLoss = false,
  ) => {
    const origin = originRef.current;
    if (!origin || origin.id !== event.pointerId) {
      return;
    }
    if (phaseRef.current === "settling") {
      // Settlement owns the commit; release any leftover capture only.
      releasePointer(origin.id);
      originRef.current = null;
      return;
    }

    if (fromUnexpectedCaptureLoss) {
      unexpectedCaptureLossRef.current = true;
    }

    releasePointer(origin.id);
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const axis =
      axisRef.current === "undecided"
        ? resolveListMediaTrackAxis(dx, dy)
        : axisRef.current;
    const startIndex = indexRef.current;
    originRef.current = null;

    if (cancelled || axis !== "horizontal") {
      settleStartIndexRef.current = startIndex;
      pendingDestinationRef.current = startIndex;
      setPhase("idle");
      setTrackPromotion(false);
      setInteractionLock(false);
      recenter();
      reportGesture({
        outcome: cancelled ? "cancel" : "yield",
        snap: "stay",
        committedIndex: startIndex,
        axis,
      });
      axisRef.current = "undecided";
      return;
    }

    const currentNeighbors = listMediaTrackNeighborIndices(
      indexRef.current,
      countRef.current,
      wrapRef.current,
    );
    const snap = resolveListMediaTrackSnap({
      dragPx: dragPxRef.current,
      dy,
      axis,
      thresholdPx,
      hasPrev: currentNeighbors.prev != null,
      hasNext: currentNeighbors.next != null,
    });
    settleTo(snap);
  };

  const slotClass = intrinsicHeight
    ? "relative h-auto w-1/3 shrink-0 overflow-hidden"
    : "relative h-full w-1/3 shrink-0 overflow-hidden";

  return (
    <div
      ref={gestureRef}
      className={`relative ${intrinsicHeight ? "w-full" : "h-full w-full"} ${className}`}
      style={{ touchAction: "pan-y", ...style }}
      data-list-media-track="true"
      data-horizontal-gesture="true"
      data-list-media-prepare={prepareAdjacent ? "true" : undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endGesture(event, false)}
      onPointerCancel={(event) => endGesture(event, true)}
      onLostPointerCapture={(event) => {
        // Deliberate releasePointer sets releasingRef — do not treat as cancel.
        if (releasingRef.current) return;
        if (!originRef.current || originRef.current.id !== event.pointerId) {
          return;
        }
        // Ignore bubbled child capture transfer; cancel only if this owner lost capture.
        if (event.target !== event.currentTarget) return;
        if (event.currentTarget.hasPointerCapture?.(event.pointerId)) return;
        endGesture(event, true, true);
      }}
    >
      <div
        ref={viewportRef}
        className={`relative overflow-hidden ${intrinsicHeight ? "w-full" : "h-full w-full"}`}
        data-list-media-viewport="true"
        aria-hidden={false}
      >
        <div
          ref={trackRef}
          className={`flex ${intrinsicHeight ? "w-[300%]" : "h-full w-[300%]"}`}
          style={{
            transform: "translate3d(-33.3333%, 0, 0)",
            willChange: promoting ? "transform" : "auto",
          }}
          data-list-media-strip="true"
          onTransitionEnd={onTrackTransitionEnd}
        >
          <div className={slotClass} data-list-media-slot="prev">
            {neighbors.prev != null
              ? renderSlot(neighbors.prev, "prev", {
                  prepare: prepareAdjacent,
                })
              : null}
          </div>
          <div className={slotClass} data-list-media-slot="current">
            {renderSlot(neighbors.current, "current", { prepare: false })}
          </div>
          <div className={slotClass} data-list-media-slot="next">
            {neighbors.next != null
              ? renderSlot(neighbors.next, "next", {
                  prepare: prepareAdjacent,
                })
              : null}
          </div>
        </div>
      </div>
    </div>
  );
}
