import { useEffect, useRef, type RefObject } from "react";
import {
  SOCIAL_ATTENTION_DWELL_MS,
  SOCIAL_ATTENTION_GAP_MS,
  SOCIAL_ATTENTION_PRESS_MS,
  SOCIAL_ATTENTION_VISIBLE_RATIO,
  applySocialPillVisualCue,
  canAutoCueSocialSource,
  clearAllSocialAttentionClasses,
  clearSocialPillVisualCue,
  hasSocialSourceNoticedThisSession,
  isBlockingOverlayOpen,
  isTypingTarget,
  markSocialSourceNoticedThisSession,
  noteSocialAttentionSubscription,
  prefersReducedMotion,
  recordSocialAutoCuePlayed,
} from "../lib/social/socialActionAttention";

/**
 * Visual-only Duo→Group press+ripple after ~10s continuous visible dwell.
 * Once per source / session + global cooldown. Never calls onPress.
 * A completed cue or acknowledged press releases listeners, the observer, and timers.
 */
export function useSocialActionAttention(opts: {
  enabled: boolean;
  sourceId: string;
  clusterRef: RefObject<HTMLElement | null>;
}) {
  const { enabled, sourceId, clusterRef } = opts;
  const scrollingRef = useRef(false);
  const pointerDownRef = useRef(false);
  const visibleRef = useRef(false);
  const dwellStartRef = useRef<number | null>(null);
  const dwellTimerRef = useRef<number | null>(null);
  const seqTimersRef = useRef<number[]>([]);

  useEffect(() => {
    if (!enabled || !sourceId) return;
    if (prefersReducedMotion()) return;
    if (hasSocialSourceNoticedThisSession(sourceId)) return;

    const root = clusterRef.current;
    if (!root) return;

    let released = false;
    let scrollStopTimer: number | null = null;
    let releaseTimer: number | null = null;
    let io: IntersectionObserver | null = null;

    const clearDwell = () => {
      dwellStartRef.current = null;
      if (dwellTimerRef.current != null) {
        window.clearTimeout(dwellTimerRef.current);
        dwellTimerRef.current = null;
      }
    };

    const clearSeq = () => {
      for (const timer of seqTimersRef.current) window.clearTimeout(timer);
      seqTimersRef.current = [];
      clearAllSocialAttentionClasses(root);
    };

    const release = () => {
      if (released) return;
      released = true;
      clearDwell();
      clearSeq();
      if (scrollStopTimer != null) {
        window.clearTimeout(scrollStopTimer);
        scrollStopTimer = null;
      }
      if (releaseTimer != null) {
        window.clearTimeout(releaseTimer);
        releaseTimer = null;
      }
      io?.disconnect();
      io = null;
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerUp, true);
      window.removeEventListener("pointercancel", onPointerUp, true);
      document.removeEventListener("visibilitychange", onVisibility);
      noteSocialAttentionSubscription(false);
    };

    const finishAfterCue = () => {
      const hold =
        SOCIAL_ATTENTION_PRESS_MS +
        SOCIAL_ATTENTION_GAP_MS +
        SOCIAL_ATTENTION_PRESS_MS;
      releaseTimer = window.setTimeout(() => {
        releaseTimer = null;
        clearSeq();
        release();
      }, hold);
    };

    const guardsOk = () => {
      if (released || hasSocialSourceNoticedThisSession(sourceId)) return false;
      if (!canAutoCueSocialSource(sourceId)) return false;
      if (prefersReducedMotion()) return false;
      if (document.visibilityState === "hidden") return false;
      if (scrollingRef.current) return false;
      if (pointerDownRef.current) return false;
      if (isBlockingOverlayOpen()) return false;
      if (isTypingTarget(document.activeElement)) return false;
      if (root.querySelector("[data-social-skeleton]")) return false;
      if (root.querySelector("[aria-busy='true']")) return false;
      const duo = root.querySelector<HTMLElement>('[data-social-pill="duo"]');
      const group = root.querySelector<HTMLElement>(
        '[data-social-pill="group"]',
      );
      return Boolean(duo && group);
    };

    const play = () => {
      if (!guardsOk()) return;
      recordSocialAutoCuePlayed(sourceId);
      const duo = root.querySelector<HTMLElement>('[data-social-pill="duo"]');
      const group = root.querySelector<HTMLElement>(
        '[data-social-pill="group"]',
      );
      if (!duo || !group) {
        release();
        return;
      }

      applySocialPillVisualCue(duo);
      const t1 = window.setTimeout(() => {
        clearSocialPillVisualCue(duo);
      }, SOCIAL_ATTENTION_PRESS_MS);

      const t2 = window.setTimeout(() => {
        applySocialPillVisualCue(group);
        const t3 = window.setTimeout(() => {
          clearSocialPillVisualCue(group);
        }, SOCIAL_ATTENTION_PRESS_MS);
        seqTimersRef.current.push(t3);
      }, SOCIAL_ATTENTION_PRESS_MS + SOCIAL_ATTENTION_GAP_MS);

      seqTimersRef.current.push(t1, t2);
      finishAfterCue();
    };

    const scheduleDwell = () => {
      if (released || hasSocialSourceNoticedThisSession(sourceId)) {
        release();
        return;
      }
      clearDwell();
      if (!visibleRef.current) return;
      if (!guardsOk()) return;
      dwellStartRef.current = Date.now();
      dwellTimerRef.current = window.setTimeout(() => {
        dwellTimerRef.current = null;
        if (released || !visibleRef.current) return;
        if (!guardsOk()) return;
        play();
      }, SOCIAL_ATTENTION_DWELL_MS);
    };

    const onScroll = () => {
      if (released) return;
      if (hasSocialSourceNoticedThisSession(sourceId)) {
        release();
        return;
      }
      if (!visibleRef.current) return;
      scrollingRef.current = true;
      clearDwell();
      clearSeq();
      if (scrollStopTimer != null) window.clearTimeout(scrollStopTimer);
      scrollStopTimer = window.setTimeout(() => {
        scrollingRef.current = false;
        if (!released && visibleRef.current) scheduleDwell();
      }, 180);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (released) return;
      if (hasSocialSourceNoticedThisSession(sourceId)) {
        release();
        return;
      }
      if (root.contains(e.target as Node)) {
        pointerDownRef.current = true;
        const pill = (e.target as Element | null)?.closest?.(
          "[data-social-pill]",
        );
        if (pill) {
          markSocialSourceNoticedThisSession(sourceId);
          clearDwell();
          clearSeq();
          release();
          return;
        }
      }
      clearDwell();
    };

    const onPointerUp = () => {
      if (released) return;
      pointerDownRef.current = false;
      if (hasSocialSourceNoticedThisSession(sourceId)) {
        release();
        return;
      }
      if (visibleRef.current) scheduleDwell();
    };

    const onVisibility = () => {
      if (released) return;
      if (document.visibilityState === "hidden") {
        clearDwell();
        clearSeq();
        return;
      }
      if (visibleRef.current) scheduleDwell();
    };

    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerUp, true);
    document.addEventListener("visibilitychange", onVisibility);
    noteSocialAttentionSubscription(true);

    io = new IntersectionObserver(
      (entries) => {
        if (released) return;
        const entry = entries[0];
        if (!entry) return;
        const ok =
          entry.isIntersecting &&
          entry.intersectionRatio >= SOCIAL_ATTENTION_VISIBLE_RATIO;
        visibleRef.current = ok;
        if (ok) scheduleDwell();
        else {
          clearDwell();
          clearSeq();
        }
      },
      { threshold: [0, SOCIAL_ATTENTION_VISIBLE_RATIO, 1] },
    );
    io.observe(root);

    return () => {
      clearSeq();
      release();
    };
  }, [enabled, sourceId, clusterRef]);
}
