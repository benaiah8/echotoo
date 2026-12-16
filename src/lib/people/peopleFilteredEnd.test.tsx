/**
 * @vitest-environment jsdom
 */
import { act, createElement, type ComponentProps, type ReactNode } from "react";

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import PeopleFeedList from "../../components/people/PeopleFeedList";
import { PeopleFilteredEndFooter } from "../../components/people/PeopleFilteredEmptyPanel";
import {
  shouldShowPeopleDiscoverExhausted,
  shouldShowPeopleFilteredEnd,
  shouldShowTodayFilteredEnd,
  type PeopleFilteredEndSection,
} from "./peopleFilteredEnd";

const ready = {
  dateFilterActive: true,
  loaded: true,
  visibleCount: 2,
  hasMore: false,
  pending: false,
  refreshing: false,
  error: false,
  presentationComplete: true,
};

const todaySection = (
  patch: Partial<PeopleFilteredEndSection> = {}
): PeopleFilteredEndSection => ({
  included: true,
  loaded: true,
  visibleCount: 1,
  hasMore: false,
  pending: false,
  error: false,
  ...patch,
});

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  root = null;
  host?.remove();
  host = null;
});

function mount(node: ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root?.render(node);
  });
  return host;
}

describe("shouldShowPeopleDiscoverExhausted", () => {
  it("shows after a successful nonempty exhausted presentation", () => {
    expect(
      shouldShowPeopleDiscoverExhausted({
        ...ready,
      })
    ).toBe(true);
  });

  it("stays hidden for failure, closed scope, empty, and incomplete staging", () => {
    expect(shouldShowPeopleDiscoverExhausted({ ...ready, error: true })).toBe(false);
    expect(shouldShowPeopleDiscoverExhausted({ ...ready, closedScope: true })).toBe(false);
    expect(shouldShowPeopleDiscoverExhausted({ ...ready, visibleCount: 0 })).toBe(false);
    expect(
      shouldShowPeopleDiscoverExhausted({ ...ready, presentationComplete: false })
    ).toBe(false);
    expect(shouldShowPeopleDiscoverExhausted({ ...ready, hasMore: true })).toBe(false);
    expect(shouldShowPeopleDiscoverExhausted({ ...ready, pending: true })).toBe(false);
  });
});

describe("shouldShowPeopleFilteredEnd", () => {
  it("shows after a loaded, non-empty, exhausted date filter", () => {
    expect(shouldShowPeopleFilteredEnd(ready)).toBe(true);
  });

  it("stays hidden for unfiltered, empty, loading, refresh, error, and staging", () => {
    expect(shouldShowPeopleFilteredEnd({ ...ready, dateFilterActive: false })).toBe(
      false
    );
    expect(shouldShowPeopleFilteredEnd({ ...ready, loaded: false })).toBe(false);
    expect(shouldShowPeopleFilteredEnd({ ...ready, visibleCount: 0 })).toBe(false);
    expect(shouldShowPeopleFilteredEnd({ ...ready, hasMore: true })).toBe(false);
    expect(shouldShowPeopleFilteredEnd({ ...ready, pending: true })).toBe(false);
    expect(shouldShowPeopleFilteredEnd({ ...ready, refreshing: true })).toBe(false);
    expect(shouldShowPeopleFilteredEnd({ ...ready, error: true })).toBe(false);
    expect(
      shouldShowPeopleFilteredEnd({ ...ready, presentationComplete: false })
    ).toBe(false);
  });
});

describe("shouldShowTodayFilteredEnd", () => {
  it("waits until every included section is exhausted and one has rows", () => {
    expect(
      shouldShowTodayFilteredEnd([
        todaySection(),
        todaySection({ visibleCount: 0 }),
      ])
    ).toBe(true);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection(),
        todaySection({ hasMore: true }),
      ])
    ).toBe(false);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection({ pending: true }),
        todaySection(),
      ])
    ).toBe(false);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection({ error: true }),
        todaySection(),
      ])
    ).toBe(false);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection({ loaded: false }),
        todaySection(),
      ])
    ).toBe(false);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection({ included: false, hasMore: true, loaded: false }),
        todaySection(),
      ])
    ).toBe(true);
    expect(
      shouldShowTodayFilteredEnd([
        todaySection({ visibleCount: 0 }),
        todaySection({ visibleCount: 0 }),
      ])
    ).toBe(false);
  });
});

describe("PeopleFilteredEndFooter", () => {
  it("uses the end copy and clears through the given handler", () => {
    const onClear = vi.fn();
    const view = mount(createElement(PeopleFilteredEndFooter, { onClear }));
    expect(view.textContent).toContain("You're all caught up");
    expect(view.textContent).toContain("No more results for your selected date.");
    const button = view.querySelector(
      "[data-people-filtered-empty-clear]"
    ) as HTMLButtonElement;
    expect(button.textContent).toBe("Clear filter");
    act(() => {
      button.click();
    });
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("PeopleFeedList filtered end", () => {
  const footer = createElement("div", { "data-testid": "filtered-end" }, "end");

  function renderList(patch: Partial<ComponentProps<typeof PeopleFeedList>> = {}) {
    return mount(
      <PeopleFeedList
        orderedIds={["a"]}
        hasMore={false}
        onLoadMore={vi.fn()}
        focusedId={null}
        exhaustedFooter={footer}
        {...patch}
      >
        <div>row</div>
      </PeopleFeedList>
    );
  }

  it("mounts the footer only after confirmed exhaustion", () => {
    const view = renderList();
    expect(view.querySelector("[data-testid='filtered-end']")).toBeTruthy();
  });

  it("hides the footer while another page is expected or staging is open", () => {
    expect(
      renderList({ hasMore: true }).querySelector("[data-testid='filtered-end']")
    ).toBeNull();
    act(() => {
      root?.unmount();
    });
    host?.remove();
    expect(
      renderList({ loadMoreInFlight: true }).querySelector(
        "[data-testid='filtered-end']"
      )
    ).toBeNull();
    act(() => {
      root?.unmount();
    });
    host?.remove();
    expect(
      renderList({
        presentationPending: true,
        loadMorePlaceholder: "discover",
      }).querySelector("[data-testid='filtered-end']")
    ).toBeNull();
    act(() => {
      root?.unmount();
    });
    host?.remove();
    expect(
      renderList({ orderedIds: [] }).querySelector("[data-testid='filtered-end']")
    ).toBeNull();
  });
});
