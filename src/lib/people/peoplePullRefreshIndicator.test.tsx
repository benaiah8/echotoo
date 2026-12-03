/**
 * @vitest-environment jsdom
 *
 * People pull indicator follows the shared hook and does not refresh on its own.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import PeoplePullRefreshIndicator, {
  peoplePullIndicatorMotion,
  peoplePullIndicatorSlot,
} from "../../components/people/PeoplePullRefreshIndicator";

function fireTouch(
  target: EventTarget,
  type: "touchstart" | "touchmove" | "touchend" | "touchcancel",
  x: number,
  y: number
) {
  const event = new Event(type, { bubbles: true, cancelable: true });
  const point = { clientX: x, clientY: y };
  Object.defineProperty(event, "touches", {
    get: () => (type === "touchend" || type === "touchcancel" ? [] : [point]),
  });
  target.dispatchEvent(event);
}

function indicator(): HTMLElement | null {
  return document.querySelector("[data-people-refresh-indicator]");
}

describe("People pull refresh indicator", () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  let surface: HTMLDivElement | null = null;

  afterEach(() => {
    act(() => {
      root?.unmount();
    });
    host?.remove();
    surface?.remove();
    root = null;
    host = null;
    surface = null;
    vi.useRealTimers();
  });

  function renderIndicator(options?: {
    scrollTop?: number;
    reduced?: boolean;
    onCommit?: () => void | Promise<void>;
  }) {
    act(() => {
      root?.unmount();
    });
    host?.remove();
    surface?.remove();
    window.matchMedia = ((query: string) => ({
      matches: options?.reduced === true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    surface = document.createElement("div");
    const list = document.createElement("div");
    list.setAttribute("data-people-feed-list", "true");
    Object.defineProperty(list, "clientHeight", { value: 640 });
    surface.appendChild(list);
    host = document.createElement("div");
    document.body.appendChild(surface);
    document.body.appendChild(host);
    root = createRoot(host);
    const onCommit = options?.onCommit ?? vi.fn();
    const scrollTop = options?.scrollTop ?? 0;
    act(() => {
      root!.render(
        <PeoplePullRefreshIndicator
          enabled
          onCommit={onCommit}
          refreshEpoch={0}
          getScrollTop={() => scrollTop}
          touchTarget={surface}
          anchor="segment"
        />
      );
    });
    return { onCommit, surface: surface! };
  }

  it("moves with the pull and does not refresh below the threshold", () => {
    const { onCommit, surface: target } = renderIndicator();
    act(() => {
      fireTouch(target, "touchstart", 0, 0);
      fireTouch(target, "touchmove", 0, 40);
    });
    const node = indicator();
    const motion = peoplePullIndicatorMotion({
      anchor: "segment",
      pullPx: 16.8,
      reduced: false,
      active: true,
    });
    const list = target.querySelector("[data-people-feed-list]") as HTMLElement;
    expect(node).not.toBeNull();
    expect(motion.sizePx).toBe(28);
    expect(Number(node!.getAttribute("data-people-refresh-size"))).toBe(28);
    expect(Number(node!.getAttribute("data-people-refresh-pull"))).toBeCloseTo(16.8, 2);
    expect(Number(node!.getAttribute("data-people-refresh-travel"))).toBe(0);
    expect(Number(node!.getAttribute("data-people-refresh-shift"))).toBeLessThanOrEqual(
      motion.revealPx + motion.travelCapPx
    );
    expect(Number(node!.getAttribute("data-people-refresh-shift"))).toBeCloseTo(motion.shiftPx, 2);
    expect(motion.ringTopPx + motion.sizePx + motion.gapPx).toBeCloseTo(
      motion.cardTopPx + motion.shiftPx,
      2
    );
    expect(list.style.transform).toContain(`${motion.shiftPx}px`);
    expect(Number(node!.getAttribute("data-people-refresh-progress"))).toBeCloseTo(
      16.8 / 52,
      2
    );
    expect(node!.getAttribute("data-people-refresh-phase")).toBe("pull");
    expect(node!.querySelector("[data-people-refresh-spinner]")).toBeNull();
    act(() => {
      fireTouch(target, "touchend", 0, 40);
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("shows the spinner only after a committed refresh and keeps it until the promise settles", async () => {
    let release: () => void = () => {};
    const onCommit = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        })
    );
    const { surface: target } = renderIndicator({ onCommit });
    act(() => {
      fireTouch(target, "touchstart", 0, 0);
      fireTouch(target, "touchmove", 0, 160);
      fireTouch(target, "touchend", 0, 160);
    });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(indicator()?.getAttribute("data-people-refresh-phase")).toBe("refresh");
    expect(indicator()?.getAttribute("aria-valuenow")).toBe("100");
    // Commit hold is min(pull, 44) in useHomePullToRefresh — travel is
    // reveal-relative (Phase 3D card top 94 → reveal 34 → travel 10).
    expect(Number(indicator()?.getAttribute("data-people-refresh-travel"))).toBe(
      peoplePullIndicatorMotion({
        anchor: "segment",
        pullPx: 44,
        reduced: false,
        active: true,
      }).travelPx
    );
    expect(Number(indicator()?.getAttribute("data-people-refresh-size"))).toBe(28);
    expect(indicator()?.querySelector("[data-people-refresh-spinner]")).not.toBeNull();
    expect(indicator()?.className).toContain("absolute");
    expect(indicator()?.className).toContain("pointer-events-none");

    vi.useFakeTimers();
    await act(async () => {
      release();
    });
    expect(indicator()?.querySelector("[data-people-refresh-spinner]")).not.toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(719);
    });
    expect(indicator()?.querySelector("[data-people-refresh-spinner]")).not.toBeNull();
    await act(async () => {
      vi.advanceTimersByTime(2);
    });
    expect(indicator()?.getAttribute("data-people-refresh-phase")).not.toBe("refresh");
  });

  it("resets on touchcancel, ignores horizontal swipes, and ignores pulls away from the top", () => {
    const { onCommit, surface: target } = renderIndicator();
    act(() => {
      fireTouch(target, "touchstart", 0, 0);
      fireTouch(target, "touchmove", 0, 40);
      fireTouch(target, "touchcancel", 0, 40);
    });
    expect(onCommit).not.toHaveBeenCalled();
    expect(indicator()?.getAttribute("data-people-refresh-phase")).toBe("idle");
    expect(
      (target.querySelector("[data-people-feed-list]") as HTMLElement).style.transform
    ).toBe("");

    act(() => {
      fireTouch(target, "touchstart", 0, 0);
      fireTouch(target, "touchmove", 40, 4);
      fireTouch(target, "touchend", 40, 4);
    });
    expect(onCommit).not.toHaveBeenCalled();

    act(() => {
      root!.render(
        <PeoplePullRefreshIndicator
          enabled
          onCommit={onCommit}
          refreshEpoch={0}
          getScrollTop={() => 40}
          touchTarget={target}
          anchor="header"
        />
      );
    });
    act(() => {
      fireTouch(target, "touchstart", 0, 0);
      fireTouch(target, "touchmove", 0, 160);
      fireTouch(target, "touchend", 0, 160);
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it("clears when People disables the gesture and does not translate when motion is reduced", () => {
    const reduced = renderIndicator({ reduced: true });
    act(() => {
      fireTouch(reduced.surface, "touchstart", 0, 0);
      fireTouch(reduced.surface, "touchmove", 0, 80);
    });
    expect(indicator()?.getAttribute("data-people-refresh-motion")).toBe("reduced");
    expect(Number(indicator()?.getAttribute("data-people-refresh-travel"))).toBe(0);
    expect(Number(indicator()?.getAttribute("data-people-refresh-size"))).toBe(28);
    expect(Number(indicator()?.getAttribute("data-people-refresh-shift"))).toBe(
      peoplePullIndicatorSlot("segment").revealPx
    );
    expect(Number(indicator()?.getAttribute("data-people-refresh-progress"))).toBeGreaterThan(
      0
    );

    const enabled = renderIndicator();
    act(() => {
      fireTouch(enabled.surface, "touchstart", 0, 0);
      fireTouch(enabled.surface, "touchmove", 0, 40);
    });
    expect(indicator()).not.toBeNull();
    act(() => {
      root!.render(
        <PeoplePullRefreshIndicator
          enabled={false}
          onCommit={() => {}}
          refreshEpoch={0}
          getScrollTop={() => 0}
          touchTarget={enabled.surface}
          anchor="segment"
        />
      );
    });
    expect(indicator()).toBeNull();
  });

  it("attaches one gesture listener and leaves the shared hook unchanged", () => {
    const added: string[] = [];
    const target = document.createElement("div");
    const original = target.addEventListener.bind(target);
    target.addEventListener = ((type: string, listener: EventListener) => {
      added.push(type);
      original(type, listener);
    }) as typeof target.addEventListener;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => {
      root!.render(
        <PeoplePullRefreshIndicator
          enabled
          onCommit={() => {}}
          refreshEpoch={0}
          getScrollTop={() => 0}
          touchTarget={target}
          anchor="segment"
        />
      );
    });
    expect(added.filter((type) => type === "touchmove")).toHaveLength(1);
    expect(added.filter((type) => type === "touchstart")).toHaveLength(1);

    const hook = readFileSync(
      resolve(process.cwd(), "src/hooks/useHomePullToRefresh.ts"),
      "utf8"
    );
    const overlay = readFileSync(
      resolve(process.cwd(), "src/pages/people/MatchDeckOverlay.tsx"),
      "utf8"
    );
    expect(hook).toContain("COMMIT_DAMPED_PX = 52");
    expect(hook).toContain("RUBBER = 0.42");
    expect(hook).not.toContain("PeoplePullRefreshIndicator");
    expect(overlay).toContain("return commitTodayDiscoverPtr()");
    expect(overlay).toContain("return commitCombinedDiscoverPtr()");
    expect(overlay).toContain("return hardRefreshPeopleDeckScopeRef.current(scope)");
    expect(overlay).not.toContain("useHomePullToRefresh");
    expect(overlay.match(/addEventListener\(\s*"touchmove"/g)).toBeNull();
    const header = peoplePullIndicatorMotion({
      anchor: "header",
      pullPx: 96,
      reduced: false,
      active: true,
    });
    expect(header.sizePx).toBe(28);
    expect(header.travelPx).toBe(header.travelCapPx);
    expect(header.ringTopPx + header.sizePx + header.gapPx).toBeCloseTo(
      header.cardTopPx + header.shiftPx,
      2
    );
  });
});
