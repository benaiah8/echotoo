/**
 * Combined/Today Events portrait focus for PeopleCandidateMedia isCurrent.
 * Piggybacks on the caller's scroll handler (noteScroll) — no second listener.
 * Never records seen-history.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import {
  resolvePeopleFeedFocusId,
  shouldUpdatePeopleFeedFocusId,
} from "../lib/people/peopleDiscoverAppearanceFocus";

export function usePeopleDiscoverAppearanceFocus(opts: {
  rootRef: RefObject<HTMLElement | null>;
  visible: boolean;
  /** Filter / day / scroll-reset identity — clears stale focus. */
  resetKey: string | number;
  /** Reconcile after committed Events row count changes. */
  contentCount: number;
  /**
   * When true, contentCount changes do not reconcile focus (Phase 4E).
   * Initial focus, scroll-driven updates, visibility, and resetKey still apply.
   * Clear when progressive staging finishes for a final reconcile.
   */
  suspendContentCountReconcile?: boolean;
}): {
  focusedAppearanceKey: string | null;
  /** Call from the existing scroller onScroll (rAF-coalesced). */
  noteScroll: () => void;
} {
  const [focusedAppearanceKey, setFocusedAppearanceKey] = useState<
    string | null
  >(null);
  const focusedRef = useRef<string | null>(null);
  const rafRef = useRef(0);
  const visibleRef = useRef(opts.visible);
  visibleRef.current = opts.visible;
  const rootRef = opts.rootRef;

  const applyFocus = useCallback(() => {
    if (!visibleRef.current) return;
    const root = rootRef.current;
    if (!root || root.clientHeight <= 0) return;
    const next = resolvePeopleFeedFocusId({
      root,
      previousFocus: focusedRef.current,
    });
    if (!shouldUpdatePeopleFeedFocusId(focusedRef.current, next)) return;
    focusedRef.current = next;
    setFocusedAppearanceKey(next);
  }, [rootRef]);

  const noteScroll = useCallback(() => {
    if (!visibleRef.current) return;
    if (rafRef.current !== 0) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = 0;
      applyFocus();
    });
  }, [applyFocus]);

  // Hide: drop focus and cancel pending frames.
  useEffect(() => {
    if (opts.visible) return;
    if (rafRef.current !== 0) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    }
    if (focusedRef.current != null) {
      focusedRef.current = null;
      setFocusedAppearanceKey(null);
    }
  }, [opts.visible]);

  // Filter / reset: invalidate stale focus.
  useEffect(() => {
    focusedRef.current = null;
    setFocusedAppearanceKey(null);
  }, [opts.resetKey]);

  // Tab return + reset: reconcile once layout can measure (not contentCount).
  useEffect(() => {
    if (!opts.visible) return;
    const id = window.requestAnimationFrame(() => {
      applyFocus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [opts.visible, opts.resetKey, applyFocus]);

  // Content commit: skip while progressive staging withholds rows (4E).
  useEffect(() => {
    if (!opts.visible) return;
    if (opts.suspendContentCountReconcile) return;
    const id = window.requestAnimationFrame(() => {
      applyFocus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [
    opts.visible,
    opts.contentCount,
    opts.suspendContentCountReconcile,
    applyFocus,
  ]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== 0) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  return { focusedAppearanceKey, noteScroll };
}
