/**
 * @vitest-environment jsdom
 *
 * Combined Discover paginates one section per scroll and does not fetch on mount.
 * A1: scrollResetKey only resets scroll chrome — overlay owns hardRefresh.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PeopleDiscoverCombinedBody from "../../pages/people/PeopleDiscoverCombinedBody";
import type { OpenPlanCandidate } from "./types";

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver = NoopObserver as unknown as typeof IntersectionObserver;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

const plan: OpenPlanCandidate = {
  opportunity_id: "plan-1",
  source_post_id: "post-1",
  description: "Bring water",
  occurs_at: "2026-11-22T12:00:00.000Z",
  occurs_time_explicit: true,
  discoverable_until: "2026-12-01T00:00:00.000Z",
  created_at: "2026-11-01T00:00:00.000Z",
  avatar_url: null,
  profile_photos: [],
  echo_preset: null,
  bio: null,
  display_name: null,
  source_caption: "Saturday plan",
  source_type: null,
  my_request_status: null,
};

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
});

describe("combined Discover feed", () => {
  it("keeps both sections without headings and does not page until a scroll", async () => {
    const loadEvents = vi.fn(async () => {});
    const loadPlans = vi.fn(async () => {});
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(
        <PeopleDiscoverCombinedBody
          visible
          scrollResetKey={0}
          scrollMemoryKey="discover-combined"
          topPad="0px"
          appearances={[]}
          events={{
            loading: false,
            error: false,
            hasMore: true,
            loadMoreInFlight: false,
            onLoadMore: loadEvents,
            onRetry: () => {},
          }}
          plans={{
            rows: [plan],
            loading: false,
            error: false,
            hasMore: true,
            loadMoreInFlight: false,
            onLoadMore: loadPlans,
            onRetry: () => {},
          }}
          seenIds={new Set()}
          onEventHeart={() => {}}
          onEventMessage={() => {}}
          onSeePost={() => {}}
          onOpenProfile={() => {}}
          canSeePost={() => false}
          onPatchPlanStatus={() => {}}
          onRemovePlan={() => {}}
        />
      );
    });
    expect(host.querySelector('[data-people-combined-heading="events"]')).toBeNull();
    expect(host.querySelector('[data-people-combined-section="events"]')).not.toBeNull();
    expect(host.querySelector('[data-people-combined-section-end="events"]')).not.toBeNull();
    expect(host.querySelector('[data-people-combined-heading="plans"]')).toBeNull();
    expect(host.querySelector("h2")).toBeNull();
    expect(host.textContent).toContain("Saturday plan");
    expect(host.querySelector("[data-people-combined-rpc]")).toBeNull();
    expect(loadEvents).not.toHaveBeenCalled();
    expect(loadPlans).not.toHaveBeenCalled();

    const scroller = host.querySelector(
      "[data-people-discover-combined]"
    ) as HTMLElement | null;
    expect(scroller).not.toBeNull();
    // jsdom lists have no layout — P9a uses scroll-container clientHeight.
    Object.defineProperty(scroller, "clientHeight", {
      configurable: true,
      value: 800,
    });
    scroller!.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 800,
        left: 0,
        right: 0,
        width: 400,
        height: 800,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    const eventsEnd = host.querySelector(
      '[data-people-combined-section-end="events"]'
    ) as HTMLElement;
    const plansEnd = host.querySelector(
      '[data-people-combined-section-end="plans"]'
    ) as HTMLElement;
    // Only Events is near-end so dual-deck still pages one section first.
    eventsEnd.getBoundingClientRect = () =>
      ({
        top: 900,
        bottom: 900,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    plansEnd.getBoundingClientRect = () =>
      ({
        top: 4000,
        bottom: 4000,
        left: 0,
        right: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
    await act(async () => {
      scroller!.scrollTop = 400;
      scroller!.dispatchEvent(new Event("scroll"));
    });
    expect(loadEvents).toHaveBeenCalledTimes(1);
    expect(loadPlans).not.toHaveBeenCalled();

    await act(async () => {
      root!.render(
        <PeopleDiscoverCombinedBody
          visible
          scrollResetKey={1}
          scrollMemoryKey="discover-combined"
          topPad="0px"
          appearances={[]}
          events={{
            loading: false,
            error: false,
            hasMore: true,
            loadMoreInFlight: false,
            onLoadMore: loadEvents,
            onRetry: () => {},
          }}
          plans={{
            rows: [plan],
            loading: false,
            error: false,
            hasMore: true,
            loadMoreInFlight: false,
            onLoadMore: loadPlans,
            onRetry: () => {},
          }}
          seenIds={new Set()}
          onEventHeart={() => {}}
          onEventMessage={() => {}}
          onSeePost={() => {}}
          onOpenProfile={() => {}}
          canSeePost={() => false}
          onPatchPlanStatus={() => {}}
          onRemovePlan={() => {}}
        />
      );
    });
    // A1: scrollResetKey resets chrome only — does not trigger a data refresh.
    expect(scroller!.scrollTop).toBe(0);
    expect(loadEvents).toHaveBeenCalledTimes(1);
    expect(loadPlans).not.toHaveBeenCalled();
  });
});
