/**
 * Local three-slot transform track for scrolling Post media.
 * No Swiper instance, document listeners, or idle animation frames.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  LIST_MEDIA_TRACK_SETTLE_MS,
  clampListMediaTrackDragPx,
  commitListMediaTrackIndex,
  listMediaTrackNeighborIndices,
  listMediaTrackTranslatePx,
  resolveListMediaTrackAxis,
  resolveListMediaTrackSnap,
  type ListMediaTrackAxis,
  type ListMediaTrackWrap,
} from "../lib/listMediaTrackGesture";

type SlotRole = "prev" | "current" | "next";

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
  onGestureMoved?: () => void;
  renderSlot: (logicalIndex: number, role: SlotRole) => ReactNode;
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
  renderSlot,
}: Props) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const widthRef = useRef(0);
  const dragPxRef = useRef(0);
  const axisRef = useRef<ListMediaTrackAxis>("undecided");
  const originRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const settlingRef = useRef(false);
  const releasingRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const indexRef = useRef(index);
  const countRef = useRef(count);
  const wrapRef = useRef(wrap);
  const onIndexChangeRef = useRef(onIndexChange);
  const onGestureMovedRef = useRef(onGestureMoved);
  const hostVisibleRef = useRef(hostVisible);

  indexRef.current = index;
  countRef.current = count;
  wrapRef.current = wrap;
  onIndexChangeRef.current = onIndexChange;
  onGestureMovedRef.current = onGestureMoved;
  hostVisibleRef.current = hostVisible;

  const neighbors = listMediaTrackNeighborIndices(index, count, wrap);

  const applyTrackTransform = useCallback(
    (dragPx: number, withTransition: boolean) => {
      const track = trackRef.current;
      if (!track) return;
      const width = widthRef.current;
      track.style.transition = withTransition
        ? `transform ${LIST_MEDIA_TRACK_SETTLE_MS}ms cubic-bezier(0.22, 1, 0.36, 1)`
        : "none";
      if (width <= 0) {
        track.style.transform =
          dragPx !== 0
            ? track.style.transform
            : "translate3d(-33.3333%, 0, 0)";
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
    if (!settlingRef.current) {
      applyTrackTransform(dragPxRef.current, false);
    }
  }, [applyTrackTransform]);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    settlingRef.current = false;
  }, []);

  const releasePointer = useCallback((pointerId: number) => {
    const el = viewportRef.current;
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

  const clearGesture = useCallback(() => {
    const origin = originRef.current;
    if (origin) releasePointer(origin.id);
    originRef.current = null;
    axisRef.current = "undecided";
  }, [releasePointer]);

  const recenter = useCallback(() => {
    dragPxRef.current = 0;
    applyTrackTransform(0, false);
  }, [applyTrackTransform]);

  const finishSettle = useCallback(
    (snap: "prev" | "next" | "stay") => {
      settlingRef.current = false;
      settleTimerRef.current = null;
      clearGesture();
      if (snap === "stay") {
        recenter();
        return;
      }
      const next = commitListMediaTrackIndex({
        currentIndex: indexRef.current,
        count: countRef.current,
        snap,
        wrap: wrapRef.current,
      });
      dragPxRef.current = 0;
      if (next !== indexRef.current) {
        onIndexChangeRef.current(next);
      } else {
        recenter();
      }
    },
    [clearGesture, recenter],
  );

  const settleTo = useCallback(
    (snap: "prev" | "next" | "stay") => {
      const width = widthRef.current;
      clearSettleTimer();
      if (width <= 0) {
        finishSettle("stay");
        return;
      }
      const targetDrag = snap === "next" ? -width : snap === "prev" ? width : 0;
      settlingRef.current = true;
      dragPxRef.current = targetDrag;
      applyTrackTransform(targetDrag, true);
      settleTimerRef.current = window.setTimeout(() => {
        finishSettle(snap);
      }, LIST_MEDIA_TRACK_SETTLE_MS);
    },
    [applyTrackTransform, clearSettleTimer, finishSettle],
  );

  useLayoutEffect(() => {
    measureWidth();
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => measureWidth());
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureWidth]);

  useLayoutEffect(() => {
    if (settlingRef.current) return;
    recenter();
  }, [index, count, wrap, recenter]);

  useEffect(() => {
    if (hostVisible) return;
    clearSettleTimer();
    clearGesture();
    recenter();
  }, [hostVisible, clearGesture, clearSettleTimer, recenter]);

  useEffect(() => {
    return () => {
      clearSettleTimer();
      clearGesture();
    };
  }, [clearGesture, clearSettleTimer]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!hostVisibleRef.current || countRef.current <= 1) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (settlingRef.current) {
      clearSettleTimer();
      recenter();
    }
    axisRef.current = "undecided";
    dragPxRef.current = 0;
    applyTrackTransform(0, false);
    originRef.current = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const origin = originRef.current;
    if (!origin || origin.id !== event.pointerId || settlingRef.current) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    if (axisRef.current === "undecided") {
      axisRef.current = resolveListMediaTrackAxis(dx, dy);
    }
    if (axisRef.current !== "horizontal") return;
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
      onGestureMovedRef.current?.();
    }
  };

  const endGesture = (
    event: ReactPointerEvent<HTMLDivElement>,
    cancelled: boolean,
  ) => {
    const origin = originRef.current;
    if (!origin || origin.id !== event.pointerId) {
      clearGesture();
      return;
    }
    releasePointer(origin.id);
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const axis =
      axisRef.current === "undecided"
        ? resolveListMediaTrackAxis(dx, dy)
        : axisRef.current;
    originRef.current = null;
    axisRef.current = "undecided";
    if (cancelled || axis !== "horizontal") {
      recenter();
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
    if (snap !== "stay") onGestureMovedRef.current?.();
    settleTo(snap);
  };

  const slotClass = intrinsicHeight
    ? "relative h-auto w-1/3 shrink-0"
    : "relative h-full w-1/3 shrink-0";

  return (
    <div
      ref={viewportRef}
      className={`relative overflow-hidden ${intrinsicHeight ? "w-full" : "h-full w-full"} ${className}`}
      style={{ touchAction: "pan-y", ...style }}
      data-list-media-track="true"
      data-horizontal-gesture="true"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={(event) => endGesture(event, false)}
      onPointerCancel={(event) => endGesture(event, true)}
      onLostPointerCapture={(event) => {
        if (releasingRef.current) return;
        if (!originRef.current || originRef.current.id !== event.pointerId) {
          return;
        }
        endGesture(event, true);
      }}
    >
      <div
        ref={trackRef}
        className={`flex ${intrinsicHeight ? "w-[300%]" : "h-full w-[300%]"}`}
        style={{ transform: "translate3d(-33.3333%, 0, 0)" }}
      >
        <div className={slotClass} data-list-media-slot="prev">
          {neighbors.prev != null ? renderSlot(neighbors.prev, "prev") : null}
        </div>
        <div className={slotClass} data-list-media-slot="current">
          {renderSlot(neighbors.current, "current")}
        </div>
        <div className={slotClass} data-list-media-slot="next">
          {neighbors.next != null ? renderSlot(neighbors.next, "next") : null}
        </div>
      </div>
    </div>
  );
}
