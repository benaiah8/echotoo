/**
 * Presentation latch for Combined/Today section pagination skeletons.
 * Call `notePaginationExpected` immediately before invoking loadMore —
 * never fetches or owns cursors.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  planPeopleSectionExpectingAfterFlightSettle,
  shouldClearPeopleSectionPaginationExpecting,
  shouldShowPeopleSectionPaginationSkeleton,
} from "../lib/people/peopleSectionPaginationExpecting";

export function usePeopleSectionPaginationExpecting(opts: {
  hasMore: boolean;
  inFlight: boolean;
  /** Visible committed rows / appearances for this section. */
  contentCount: number;
  /** Filter / day / scroll-reset / section identity. */
  resetKey: string | number;
  visible: boolean;
}): {
  expectingPage: boolean;
  showPaginationSkeleton: boolean;
  notePaginationExpected: () => void;
} {
  const [expectingPage, setExpectingPage] = useState(false);
  const baselineCountRef = useRef(opts.contentCount);
  const genRef = useRef(0);
  const contentCountRef = useRef(opts.contentCount);
  contentCountRef.current = opts.contentCount;
  const hasMoreRef = useRef(opts.hasMore);
  hasMoreRef.current = opts.hasMore;

  const notePaginationExpected = useCallback(() => {
    baselineCountRef.current = contentCountRef.current;
    genRef.current += 1;
    setExpectingPage(true);
  }, []);

  // Content commit / exhaustion / hide — clear without timers.
  useEffect(() => {
    if (!expectingPage) return;
    if (
      shouldClearPeopleSectionPaginationExpecting({
        hasMore: opts.hasMore,
        visible: opts.visible,
        contentCount: opts.contentCount,
        baselineCount: baselineCountRef.current,
      })
    ) {
      genRef.current += 1;
      setExpectingPage(false);
    }
  }, [
    expectingPage,
    opts.contentCount,
    opts.hasMore,
    opts.visible,
  ]);

  // Parent in-flight: keep latch; on settle wait one frame if commit not visible yet.
  useEffect(() => {
    if (opts.inFlight) {
      if (!expectingPage) {
        baselineCountRef.current = contentCountRef.current;
        genRef.current += 1;
        setExpectingPage(true);
      }
      return;
    }
    if (!expectingPage) return;
    const plan = planPeopleSectionExpectingAfterFlightSettle({
      contentCount: contentCountRef.current,
      baselineCount: baselineCountRef.current,
      hasMore: hasMoreRef.current,
    });
    if (plan === "clear_now") {
      genRef.current += 1;
      setExpectingPage(false);
      return;
    }
    const gen = genRef.current;
    const raf = window.requestAnimationFrame(() => {
      if (genRef.current !== gen) return;
      if (
        shouldClearPeopleSectionPaginationExpecting({
          hasMore: hasMoreRef.current,
          visible: true,
          contentCount: contentCountRef.current,
          baselineCount: baselineCountRef.current,
        }) ||
        plan === "clear_next_frame"
      ) {
        setExpectingPage(false);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [opts.inFlight, expectingPage]);

  // Filter / reset identity change clears latch.
  useEffect(() => {
    genRef.current += 1;
    setExpectingPage(false);
    baselineCountRef.current = contentCountRef.current;
  }, [opts.resetKey]);

  const showPaginationSkeleton = shouldShowPeopleSectionPaginationSkeleton({
    hasMore: opts.hasMore,
    loadMoreInFlight: opts.inFlight,
    expectingPage,
  });

  return {
    expectingPage,
    showPaginationSkeleton,
    notePaginationExpected,
  };
}
