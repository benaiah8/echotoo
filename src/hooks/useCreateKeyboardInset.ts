import { Capacitor } from "@capacitor/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export const KEYBOARD_OPEN_THRESHOLD_PX = 48;
/** If layout viewport shrank by at least this vs peak (px), assume WebView already resized for IME. */
export const KEYBOARD_LAYOUT_SHRUNK_PX = 80;

const OPEN_THRESHOLD_PX = KEYBOARD_OPEN_THRESHOLD_PX;
const LAYOUT_SHRUNK_PX = KEYBOARD_LAYOUT_SHRUNK_PX;

export type ResolveKeyboardInsetInput = {
  platform: string;
  vvInset: number;
  capInset: number;
  layoutShrinkPx: number;
  /** visualViewport.offsetTop — Android overlay pan signal (defaults to 0). */
  vvOffsetTop?: number;
};

export type UseCreateKeyboardInsetOptions = {
  /**
   * When false, tear down Cap + viewport listeners and reset inset state.
   * Defaults to true so existing no-arg callers are unchanged.
   */
  enabled?: boolean;
};

/**
 * Pure inset resolution — prefers visualViewport gap, falls back to Capacitor
 * keyboard height, and subtracts Android layout shrink so adjustResize + lift
 * do not stack a full second keyboard offset.
 *
 * Android overlay (no layout shrink): prefer the visualViewport residual when it
 * is positive, or when offsetTop shows the viewport has already panned for the
 * IME (device: vvInset 0 + offsetTop 358 + cap 358 must stay 0, not 358). Cap
 * remains the fallback only when residual is 0 and offsetTop is not meaningfully
 * panned (vv cold / unavailable / transitional).
 */
export function resolveKeyboardInsetPx(
  input: ResolveKeyboardInsetInput
): number {
  const vvInset = Math.max(0, input.vvInset);
  const capInset = Math.max(0, input.capInset);
  const layoutShrinkPx = Math.max(0, input.layoutShrinkPx);
  const vvOffsetTop = Math.max(0, input.vvOffsetTop ?? 0);
  const platform = input.platform;
  const shrunk = layoutShrinkPx > LAYOUT_SHRUNK_PX;

  if (vvInset > OPEN_THRESHOLD_PX) {
    // Android adjustResize already lifted the layout viewport. Only keep any
    // residual gap not covered by that shrink — never the raw full vvInset.
    if (platform === "android" && shrunk) {
      return Math.max(0, vvInset - layoutShrinkPx);
    }
    return vvInset;
  }

  if (capInset > OPEN_THRESHOLD_PX) {
    if (platform === "android" && shrunk) return Math.max(0, vvInset);

    // Overlay: positive residual, or meaningful pan that already accounts for IME.
    if (
      platform === "android" &&
      !shrunk &&
      (vvInset > 0 || vvOffsetTop > OPEN_THRESHOLD_PX)
    ) {
      return vvInset;
    }

    if (platform === "ios" && shrunk) {
      return Math.max(0, vvInset, capInset - layoutShrinkPx);
    }
  }

  if (platform === "android" || platform === "ios") {
    return Math.max(vvInset, capInset);
  }
  return vvInset;
}

type CapKeyboardHandle = { remove: () => Promise<void> };

/**
 * Keyboard inset for create / drawers (px).
 * Single authority: visualViewport gap + Capacitor keyboard height, with Android
 * double-lift guard when the WebView already resized.
 *
 * Pass `{ enabled: false }` to skip Cap/viewport subscriptions (e.g. closed
 * BottomDrawer). Default `enabled` is true for all existing callers.
 */
export function useCreateKeyboardInset(
  options?: UseCreateKeyboardInsetOptions
): {
  keyboardInsetPx: number;
  keyboardOpen: boolean;
} {
  const enabled = options?.enabled ?? true;

  const [vvInset, setVvInset] = useState(0);
  const [vvOffsetTop, setVvOffsetTop] = useState(0);
  const [capInset, setCapInset] = useState(0);
  const [layoutShrinkPx, setLayoutShrinkPx] = useState(0);
  /** Max innerHeight seen while keyboard was closed — used to detect Android WebView resize vs gap under-reporting. */
  const peakInnerHeightRef = useRef(
    typeof window !== "undefined" ? window.innerHeight : 0
  );
  const pendingCapRef = useRef<number | null>(null);
  const capRafRef = useRef(0);
  const lastVvInsetRef = useRef(0);
  const lastVvOffsetTopRef = useRef(0);
  const lastLayoutShrinkRef = useRef(0);

  const resetInsetState = useCallback(() => {
    pendingCapRef.current = null;
    if (capRafRef.current) {
      window.cancelAnimationFrame(capRafRef.current);
      capRafRef.current = 0;
    }
    lastVvInsetRef.current = 0;
    lastVvOffsetTopRef.current = 0;
    lastLayoutShrinkRef.current = 0;
    setVvInset(0);
    setVvOffsetTop(0);
    setCapInset(0);
    setLayoutShrinkPx(0);
  }, []);

  const updateViewportMetrics = useCallback(() => {
    const ih = window.innerHeight;
    const vv = window.visualViewport;
    const gap = vv ? Math.max(0, ih - vv.height - vv.offsetTop) : 0;
    const offsetTop = vv ? Math.max(0, vv.offsetTop) : 0;
    const shrink = Math.max(0, peakInnerHeightRef.current - ih);

    if (gap !== lastVvInsetRef.current) {
      lastVvInsetRef.current = gap;
      setVvInset(gap);
    }
    if (offsetTop !== lastVvOffsetTopRef.current) {
      lastVvOffsetTopRef.current = offsetTop;
      setVvOffsetTop(offsetTop);
    }
    if (shrink !== lastLayoutShrinkRef.current) {
      lastLayoutShrinkRef.current = shrink;
      setLayoutShrinkPx(shrink);
    }
  }, []);

  const scheduleCapInset = useCallback(
    (next: number) => {
      pendingCapRef.current = Math.max(0, next);
      if (capRafRef.current) return;
      capRafRef.current = window.requestAnimationFrame(() => {
        capRafRef.current = 0;
        const pending = pendingCapRef.current;
        pendingCapRef.current = null;
        if (pending == null) return;
        setCapInset(pending);
        // Re-read vv in the same frame so layout-shrink vs cap don't fight.
        updateViewportMetrics();
      });
    },
    [updateViewportMetrics]
  );

  // Viewport listeners + immediate remasure while active (layout so open drawers
  // see current IME geometry before paint when possible).
  useLayoutEffect(() => {
    if (!enabled) {
      resetInsetState();
      return;
    }

    const vv = window.visualViewport;
    let rafId = 0;

    const scheduleUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        updateViewportMetrics();
      });
    };

    updateViewportMetrics();
    vv?.addEventListener("resize", scheduleUpdate);
    vv?.addEventListener("scroll", scheduleUpdate);
    window.addEventListener("resize", scheduleUpdate);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener("resize", scheduleUpdate);
      vv?.removeEventListener("scroll", scheduleUpdate);
      window.removeEventListener("resize", scheduleUpdate);
    };
  }, [enabled, resetInsetState, updateViewportMetrics]);

  // Capacitor Keyboard — cancelled + remove-on-assign so late async handles
  // still tear down after disable/unmount (StrictMode / rapid open-close).
  useEffect(() => {
    if (!enabled) return;
    if (!Capacitor.isNativePlatform()) return;

    let cancelled = false;
    const handles: CapKeyboardHandle[] = [];

    const track = (handle: CapKeyboardHandle | undefined) => {
      if (!handle) return;
      if (cancelled) {
        void handle.remove();
        return;
      }
      handles.push(handle);
    };

    (async () => {
      try {
        const { Keyboard } = await import("@capacitor/keyboard");
        if (cancelled) return;

        const onShow = (info: { keyboardHeight?: number }) => {
          const h =
            typeof info.keyboardHeight === "number" ? info.keyboardHeight : 0;
          scheduleCapInset(h);
        };
        const onHide = () => scheduleCapInset(0);

        track(await Keyboard.addListener("keyboardWillShow", onShow));
        if (cancelled) return;
        track(await Keyboard.addListener("keyboardDidShow", onShow));
        if (cancelled) return;
        track(await Keyboard.addListener("keyboardWillHide", onHide));
        if (cancelled) return;
        track(await Keyboard.addListener("keyboardDidHide", onHide));
      } catch {
        if (!cancelled) scheduleCapInset(0);
      }
    })();

    return () => {
      cancelled = true;
      if (capRafRef.current) {
        window.cancelAnimationFrame(capRafRef.current);
        capRafRef.current = 0;
      }
      pendingCapRef.current = null;
      for (const handle of handles) {
        void handle.remove();
      }
      handles.length = 0;
    };
  }, [enabled, scheduleCapInset]);

  // Track peak layout height while IME is closed so we can tell "viewport already shrunk"
  // from "vv gap is 0 but Capacitor still reports keyboard height" (double-lift on Android).
  useEffect(() => {
    if (!enabled) return;
    if (typeof window === "undefined") return;
    const keyboardIdle =
      vvInset < OPEN_THRESHOLD_PX && capInset < OPEN_THRESHOLD_PX;
    if (keyboardIdle) {
      peakInnerHeightRef.current = Math.max(
        peakInnerHeightRef.current,
        window.innerHeight
      );
      const shrink = Math.max(
        0,
        peakInnerHeightRef.current - window.innerHeight
      );
      if (shrink !== lastLayoutShrinkRef.current) {
        lastLayoutShrinkRef.current = shrink;
        setLayoutShrinkPx(shrink);
      }
    }
  }, [enabled, vvInset, capInset]);

  const platform = Capacitor.getPlatform();
  const keyboardInsetPx = enabled
    ? resolveKeyboardInsetPx({
        platform,
        vvInset,
        capInset,
        layoutShrinkPx,
        vvOffsetTop,
      })
    : 0;

  const keyboardOpen = keyboardInsetPx > OPEN_THRESHOLD_PX;

  return { keyboardInsetPx, keyboardOpen };
}
