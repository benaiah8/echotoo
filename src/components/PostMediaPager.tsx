/**
 * Shared native scroll-snap pager for scrolling Post media.
 * The browser owns horizontal movement. No Swiper, pointer capture, or autoplay.
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  POST_MEDIA_PAGER_SETTLE_MS,
  clampPostMediaPagerIndex,
  postMediaPagerIndexFromScroll,
  postMediaPagerIsSnapped,
  postMediaPagerScrollLeft,
  postMediaPagerShouldPrepare,
  postMediaPagerVisibleIndexFromOverlap,
} from "../lib/postMediaPager";
import { notePostMediaPager } from "../lib/iosStabilityDiagnostics";

type Props = {
  count: number;
  index: number;
  hostVisible: boolean;
  intrinsicHeight?: boolean;
  onIndexChange: (index: number) => void;
  onUserScrollMoved?: () => void;
  renderSlide: (
    logicalIndex: number,
    options: { active: boolean; prepare: boolean },
  ) => ReactNode;
};

function readVisibleIndex(el: HTMLDivElement, count: number): number {
  const pagerBox = el.getBoundingClientRect();
  const slides = Array.from(
    el.querySelectorAll<HTMLElement>("[data-post-media-pager-slide]"),
  ).map((slide) => {
    const box = slide.getBoundingClientRect();
    return { left: box.left, right: box.right };
  });
  return postMediaPagerVisibleIndexFromOverlap({
    pagerLeft: pagerBox.left,
    pagerRight: pagerBox.right,
    slides,
    count,
  });
}

export default function PostMediaPager({
  count,
  index,
  hostVisible,
  intrinsicHeight = false,
  onIndexChange,
  onUserScrollMoved,
  renderSlide,
}: Props) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const widthRef = useRef(0);
  const indexRef = useRef(index);
  const countRef = useRef(count);
  const onIndexChangeRef = useRef(onIndexChange);
  const onUserScrollMovedRef = useRef(onUserScrollMoved);
  const programmaticRef = useRef(false);
  const userScrollingRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const startScrollLeftRef = useRef(0);
  const settleAttemptsRef = useRef(0);
  const [nearViewport, setNearViewport] = useState(false);

  indexRef.current = index;
  countRef.current = count;
  onIndexChangeRef.current = onIndexChange;
  onUserScrollMovedRef.current = onUserScrollMoved;

  const measureWidth = useCallback(() => {
    const width = scrollerRef.current?.clientWidth ?? 0;
    if (width > 0) widthRef.current = width;
    return widthRef.current;
  }, []);

  const readIndex = useCallback(() => {
    const el = scrollerRef.current;
    const width = measureWidth();
    if (!el) return indexRef.current;
    return postMediaPagerIndexFromScroll({
      scrollLeft: el.scrollLeft,
      pageWidth: width,
      count: countRef.current,
    });
  }, [measureWidth]);

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current != null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
  }, []);

  const commitSettledIndex = useCallback(
    (source: "manual" | "programmatic") => {
      const el = scrollerRef.current;
      const width = measureWidth();
      if (
        el &&
        width > 0 &&
        settleAttemptsRef.current < 16 &&
        !postMediaPagerIsSnapped({
          scrollLeft: el.scrollLeft,
          pageWidth: width,
          count: countRef.current,
        })
      ) {
        settleAttemptsRef.current += 1;
        settleTimerRef.current = window.setTimeout(() => {
          settleTimerRef.current = null;
          commitSettledIndex(source);
        }, POST_MEDIA_PAGER_SETTLE_MS);
        return;
      }
      settleAttemptsRef.current = 0;
      const next = readIndex();
      const previous = indexRef.current;
      const visibleIndex = el
        ? readVisibleIndex(el, countRef.current)
        : next;
      userScrollingRef.current = false;
      programmaticRef.current = false;
      if (next !== previous) {
        onIndexChangeRef.current(next);
      }
      notePostMediaPager({
        source,
        requestedIndex: previous,
        settledIndex: next,
        visibleAgrees: next === visibleIndex,
        pagerCount: countRef.current,
      });
    },
    [measureWidth, readIndex],
  );

  const scheduleSettle = useCallback(
    (source: "manual" | "programmatic") => {
      clearSettleTimer();
      settleAttemptsRef.current = 0;
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null;
        commitSettledIndex(source);
      }, POST_MEDIA_PAGER_SETTLE_MS);
    },
    [clearSettleTimer, commitSettledIndex],
  );

  useLayoutEffect(() => {
    measureWidth();
    const el = scrollerRef.current;
    if (!el) return;
    const width = widthRef.current;
    if (width <= 0 || userScrollingRef.current) return;
    const target = postMediaPagerScrollLeft(index, width);
    if (Math.abs(el.scrollLeft - target) <= 3) return;
    programmaticRef.current = true;
    el.scrollLeft = target;
    scheduleSettle("programmatic");
  }, [count, index, measureWidth, scheduleSettle]);

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const nextWidth = measureWidth();
      if (nextWidth <= 0 || userScrollingRef.current) return;
      el.scrollLeft = postMediaPagerScrollLeft(indexRef.current, nextWidth);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [measureWidth]);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        setNearViewport(Boolean(entries[0]?.isIntersecting));
      },
      { root: null, rootMargin: "120px", threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;

    const onScroll = () => {
      const width = widthRef.current;
      if (!programmaticRef.current) {
        userScrollingRef.current = true;
      }
      if (
        userScrollingRef.current &&
        width > 0 &&
        Math.abs(el.scrollLeft - startScrollLeftRef.current) > 6
      ) {
        onUserScrollMovedRef.current?.();
      }
      scheduleSettle(programmaticRef.current ? "programmatic" : "manual");
    };

    const onScrollEnd = () => {
      clearSettleTimer();
      commitSettledIndex(programmaticRef.current ? "programmatic" : "manual");
    };

    el.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scrollend", onScrollEnd);
    return () => {
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("scrollend", onScrollEnd);
      clearSettleTimer();
    };
  }, [clearSettleTimer, commitSettledIndex, scheduleSettle]);

  useEffect(() => {
    if (hostVisible) return;
    clearSettleTimer();
    userScrollingRef.current = false;
    programmaticRef.current = false;
    setNearViewport(false);
  }, [hostVisible, clearSettleTimer]);

  const slides = Array.from({ length: count }, (_, logicalIndex) => {
    const active = logicalIndex === index;
    const prepare = postMediaPagerShouldPrepare({
      logicalIndex,
      activeIndex: index,
      hostVisible,
      nearViewport,
    });
    return (
      <div
        key={logicalIndex}
        className={
          intrinsicHeight
            ? "relative w-full shrink-0 grow-0 basis-full snap-start snap-always"
            : "relative h-full w-full shrink-0 grow-0 basis-full snap-start snap-always"
        }
        data-post-media-pager-slide={logicalIndex}
        data-post-media-pager-active={active ? "true" : undefined}
      >
        {renderSlide(logicalIndex, { active, prepare })}
      </div>
    );
  });

  return (
    <div
      ref={scrollerRef}
      className={`flex w-full snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden ${
        intrinsicHeight ? "" : "h-full"
      }`}
      style={{
        WebkitOverflowScrolling: "touch",
        // Match Key Details: overflow-x owns horizontal pan inside the pan-y pane.
        touchAction: "auto",
      }}
      data-post-media-pager="true"
      data-horizontal-gesture="true"
      data-post-media-pager-index={clampPostMediaPagerIndex(index, count)}
      onPointerDown={() => {
        userScrollingRef.current = true;
        programmaticRef.current = false;
        startScrollLeftRef.current = scrollerRef.current?.scrollLeft ?? 0;
      }}
      onPointerUp={() => {
        const el = scrollerRef.current;
        const moved =
          el != null &&
          Math.abs(el.scrollLeft - startScrollLeftRef.current) > 6;
        if (!moved) {
          userScrollingRef.current = false;
          return;
        }
        scheduleSettle("manual");
      }}
      onPointerCancel={() => {
        scheduleSettle("manual");
      }}
    >
      {slides}
    </div>
  );
}
