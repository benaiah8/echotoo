/**
 * People pull-to-refresh ring. Owns the shared pull hook so finger tracking
 * does not rerender MatchDeckOverlay. Does not start its own refresh.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useHomePullToRefresh } from "../../hooks/useHomePullToRefresh";
import { PEOPLE_GROUPS_BROWSE_TOGGLE_H_PX } from "./PeopleGroupsBrowseToggle";
import {
  PEOPLE_DISCOVER_SEGMENT_CLEARANCE_PX,
  PEOPLE_DISCOVER_SEGMENT_TOGGLE_H_PX,
} from "./PeopleDiscoverSegmentToggle";
import {
  PEOPLE_FEED_TOP_NAV_H_PX,
  PEOPLE_FEED_TOP_NAV_SAFE_GAP_PX,
  PEOPLE_FEED_TOP_NAV_TO_LIST_GAP_PX,
} from "../../lib/people/peopleFeedLayout";

const RADIUS = 11;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
export const PEOPLE_PULL_RING_PX = 28;
export const PEOPLE_PULL_CARD_GAP_PX = 6;
export const PEOPLE_PULL_TRAVEL_CAP_PX = 16;
/** The segment shell paints a 1px border the height constant does not include. */
const SEGMENT_SHELL_BORDER_PX = 2;

/**
 * Discover, 0px safe area (Phase 3D): pill ends ~90px; first card starts at
 * nav-inset + segment clearance (94px). The 28px ring cannot live in that gap,
 * so an active pull translates only the visible People feed down far enough
 * to open a pocket, then adds a short extra travel. Scroll offsets stay put.
 */
const SEGMENT_PILL_BOTTOM_PX =
  PEOPLE_FEED_TOP_NAV_SAFE_GAP_PX +
  PEOPLE_FEED_TOP_NAV_H_PX +
  4 +
  PEOPLE_DISCOVER_SEGMENT_TOGGLE_H_PX +
  SEGMENT_SHELL_BORDER_PX;
/** Matches MatchDeckOverlay discoverSegmentTopPad fixed portion (no safe-area). */
const SEGMENT_CARD_TOP_PX =
  PEOPLE_FEED_TOP_NAV_SAFE_GAP_PX +
  PEOPLE_FEED_TOP_NAV_H_PX +
  PEOPLE_DISCOVER_SEGMENT_CLEARANCE_PX;
const HEADER_NAV_BOTTOM_PX =
  PEOPLE_FEED_TOP_NAV_SAFE_GAP_PX + PEOPLE_FEED_TOP_NAV_H_PX;
const HEADER_CARD_TOP_PX =
  PEOPLE_FEED_TOP_NAV_SAFE_GAP_PX +
  PEOPLE_FEED_TOP_NAV_H_PX +
  PEOPLE_FEED_TOP_NAV_TO_LIST_GAP_PX;

export function peoplePullIndicatorSlot(anchor: "segment" | "header"): {
  sizePx: number;
  cardTopPx: number;
  gapPx: number;
  revealPx: number;
  travelCapPx: number;
  ringRestTopPx: number;
} {
  const barBottomPx = anchor === "segment" ? SEGMENT_PILL_BOTTOM_PX : HEADER_NAV_BOTTOM_PX;
  const cardTopPx = anchor === "segment" ? SEGMENT_CARD_TOP_PX : HEADER_CARD_TOP_PX;
  const ringRestTopPx = barBottomPx + 4;
  const revealPx =
    ringRestTopPx + PEOPLE_PULL_RING_PX + PEOPLE_PULL_CARD_GAP_PX - cardTopPx;
  return {
    sizePx: PEOPLE_PULL_RING_PX,
    cardTopPx,
    gapPx: PEOPLE_PULL_CARD_GAP_PX,
    revealPx,
    travelCapPx: PEOPLE_PULL_TRAVEL_CAP_PX,
    ringRestTopPx,
  };
}

export function peoplePullIndicatorMotion(input: {
  anchor: "segment" | "header";
  pullPx: number;
  reduced: boolean;
  active: boolean;
}): {
  sizePx: number;
  cardTopPx: number;
  gapPx: number;
  revealPx: number;
  travelCapPx: number;
  travelPx: number;
  shiftPx: number;
  ringTopPx: number;
} {
  const slot = peoplePullIndicatorSlot(input.anchor);
  if (!input.active) {
    return {
      ...slot,
      travelPx: 0,
      shiftPx: 0,
      ringTopPx: slot.cardTopPx - slot.gapPx - slot.sizePx,
    };
  }
  const pulled = Math.max(0, input.pullPx);
  const shiftPx = input.reduced
    ? slot.revealPx
    : Math.min(slot.revealPx + slot.travelCapPx, pulled);
  const travelPx = Math.max(0, shiftPx - slot.revealPx);
  return {
    ...slot,
    travelPx,
    shiftPx,
    ringTopPx: slot.cardTopPx + shiftPx - slot.gapPx - slot.sizePx,
  };
}

function peoplePullShiftTargets(surface: HTMLElement): HTMLElement[] {
  const lists = [...surface.querySelectorAll<HTMLElement>("[data-people-feed-list]")].filter(
    (node) => node.clientHeight > 0
  );
  if (lists.length > 0) return lists;
  return [...surface.querySelectorAll<HTMLElement>("[data-people-deck-carousel-host]")];
}

export type PeoplePullRefreshIndicatorProps = {
  enabled: boolean;
  onCommit: () => void | Promise<void>;
  refreshEpoch: number;
  getScrollTop: () => number;
  touchTarget: HTMLElement | null;
  anchor: "segment" | "header";
  /** Tab re-tap uses the same ring without a pull. */
  headerRefreshing?: boolean;
  onRefreshingChange?: (refreshing: boolean) => void;
};

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  });

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(media.matches);
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, []);

  return reduced;
}

export default function PeoplePullRefreshIndicator({
  enabled,
  onCommit,
  refreshEpoch,
  getScrollTop,
  touchTarget,
  anchor,
  headerRefreshing = false,
  onRefreshingChange,
}: PeoplePullRefreshIndicatorProps) {
  const reduced = usePrefersReducedMotion();
  const { pullPx, pullProgress, isRefreshing } = useHomePullToRefresh({
    enabled,
    onCommit,
    refreshEpoch,
    getScrollTop,
    touchTarget,
  });
  const spinning = isRefreshing || headerRefreshing;
  const [visualHold, setVisualHold] = useState<number | null>(null);
  const lastPullRef = useRef(0);
  const wasRefreshingRef = useRef(false);

  useEffect(() => {
    onRefreshingChange?.(isRefreshing);
  }, [isRefreshing, onRefreshingChange]);

  useLayoutEffect(() => {
    const prevPull = lastPullRef.current;
    const wasRefreshing = wasRefreshingRef.current;
    lastPullRef.current = pullPx;
    wasRefreshingRef.current = spinning;
    if (!reduced && wasRefreshing && !spinning && pullPx < 2 && prevPull > 8) {
      setVisualHold(prevPull);
      return;
    }
    if (visualHold != null && (reduced || pullPx > 2 || spinning)) {
      setVisualHold(null);
    }
  }, [pullPx, reduced, spinning, visualHold]);

  useEffect(() => {
    if (visualHold == null || visualHold === 0) return;
    const frame = requestAnimationFrame(() => setVisualHold(0));
    return () => cancelAnimationFrame(frame);
  }, [visualHold]);

  useEffect(() => {
    if (visualHold !== 0) return;
    const timer = window.setTimeout(() => setVisualHold(null), 240);
    return () => window.clearTimeout(timer);
  }, [visualHold]);

  const displayedPull = visualHold != null ? visualHold : pullPx;
  const visible = spinning || displayedPull > 2 || visualHold != null;
  const motion = peoplePullIndicatorMotion({
    anchor,
    pullPx: displayedPull,
    reduced,
    active: visible,
  });
  const shiftedNodes = useRef<HTMLElement[]>([]);

  useLayoutEffect(() => {
    shiftedNodes.current.forEach((node) => {
      node.style.transform = "";
    });
    shiftedNodes.current = [];
    if (!touchTarget || motion.shiftPx <= 0) return;
    const targets = peoplePullShiftTargets(touchTarget);
    targets.forEach((node) => {
      node.style.transform = `translate3d(0, ${motion.shiftPx}px, 0)`;
    });
    shiftedNodes.current = targets;
    return () => {
      targets.forEach((node) => {
        node.style.transform = "";
      });
    };
  }, [motion.shiftPx, touchTarget]);

  if (!enabled && !headerRefreshing && visualHold == null) return null;

  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={spinning ? 100 : Math.round(pullProgress * 100)}
      aria-label={spinning ? "Refreshing People" : "Pull to refresh"}
      aria-hidden={visible ? undefined : true}
      data-people-refresh-indicator="true"
      data-people-refresh-indicator-anchor={anchor}
      data-people-refresh-phase={spinning ? "refresh" : visible ? "pull" : "idle"}
      data-people-refresh-pull={pullPx}
      data-people-refresh-progress={pullProgress}
      data-people-refresh-travel={motion.travelPx}
      data-people-refresh-shift={motion.shiftPx}
      data-people-refresh-size={motion.sizePx}
      data-people-refresh-motion={reduced ? "reduced" : "full"}
      className="pointer-events-none absolute left-0 right-0 z-[28] flex justify-center"
      style={{
        top: `calc(var(--safe-area-top-layout, 0px) + ${motion.ringTopPx}px)`,
        opacity: visible ? 1 : 0,
        transition: reduced ? "none" : undefined,
      }}
    >
      {spinning ? (
        <span
          className="inline-block rounded-full border-2 border-[#F7D047]/30 border-t-[#F7D047] animate-spin motion-reduce:animate-none"
          style={{ width: motion.sizePx, height: motion.sizePx }}
          data-people-refresh-spinner="true"
          aria-hidden
        />
      ) : (
        <svg
          width={motion.sizePx}
          height={motion.sizePx}
          viewBox="0 0 28 28"
          className="block"
          data-people-refresh-progress-ring="true"
          aria-hidden
        >
          <circle
            cx="14"
            cy="14"
            r={RADIUS}
            fill="none"
            stroke="#F7D047"
            strokeOpacity="0.3"
            strokeWidth="2"
          />
          <circle
            cx="14"
            cy="14"
            r={RADIUS}
            fill="none"
            stroke="#F7D047"
            strokeWidth="2"
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={CIRCUMFERENCE * (1 - pullProgress)}
            transform="rotate(-90 14 14)"
          />
        </svg>
      )}
    </div>
  );
}
