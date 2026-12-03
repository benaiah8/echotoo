/**
 * Physical chip-bar taps: pointerup reorders chips before the browser hit-tests click.
 *
 * @vitest-environment jsdom
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomeTopBar from "../components/HomeTopBar";
import {
  applyHomeFilterTransition,
  type HomeFilterAction,
  type HomeFilterState,
} from "./homeVerticalFilters";

vi.mock("../components/home/HomeFilterCalendarPanel", () => ({
  default: () => null,
}));

vi.mock("../components/home/HomeShowOnlyFilterSection", () => ({
  default: () => null,
}));

vi.mock("../lib/supabaseClient", () => ({
  supabase: {
    rpc: () => Promise.resolve({ data: [], error: null }),
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  },
}));

const CHIP_W = 72;
const CHIP_GAP = 8;
const CHIP_H = 32;

function chipLeft(index: number): number {
  return index * (CHIP_W + CHIP_GAP);
}

function layoutChipButtons(buttons: HTMLButtonElement[]): void {
  buttons.forEach((button, index) => {
    const left = chipLeft(index);
    button.getBoundingClientRect = () =>
      ({
        x: left,
        y: 0,
        left,
        top: 0,
        right: left + CHIP_W,
        bottom: CHIP_H,
        width: CHIP_W,
        height: CHIP_H,
        toJSON() {
          return {};
        },
      }) as DOMRect;
  });
  document.elementFromPoint = ((x: number, y: number) => {
    return (
      buttons.find((button) => {
        const rect = button.getBoundingClientRect();
        return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
      }) ?? null
    );
  }) as typeof document.elementFromPoint;
}

function trackButtons(root: ParentNode): HTMLButtonElement[] {
  return Array.from(
    root.querySelectorAll("[data-home-filter-chip-track] button"),
  );
}

function buttonByLabel(root: ParentNode, label: string): HTMLButtonElement {
  const button = trackButtons(root).find(
    (node) => node.textContent?.trim() === label,
  );
  expect(button).toBeTruthy();
  return button!;
}

function pointer(
  type: "pointerdown" | "pointerup" | "pointerleave" | "pointercancel",
  target: EventTarget,
  x: number,
  y = 16,
): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        pointerId: 1,
        button: 0,
        pointerType: "touch",
      }),
    );
  });
}

function hitClick(x: number, y = 16): HTMLElement | null {
  const target = document.elementFromPoint(x, y) as HTMLElement | null;
  expect(target).toBeTruthy();
  act(() => {
    target!.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        clientX: x,
        clientY: y,
        detail: 1,
        button: 0,
      }),
    );
  });
  return target;
}

function keyboardActivate(button: HTMLButtonElement): void {
  act(() => {
    button.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    button.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        detail: 0,
        button: 0,
      }),
    );
  });
}

function Harness({
  onAction,
  initial,
}: {
  onAction: (action: HomeFilterAction) => void;
  initial: HomeFilterState;
}) {
  const [state, setState] = useState(initial);
  const apply = (action: HomeFilterAction) => {
    onAction(action);
    setState((current) => applyHomeFilterTransition(current, action));
  };
  const active =
    state.viewMode !== "all" ||
    state.dateFilter !== "none" ||
    Boolean(state.customOccursOn) ||
    state.friendsFilter;
  return createElement(HomeTopBar, {
    isHidden: false,
    atTop: true,
    onToggleFilters: () => {},
    onCloseFilters: () => {},
    onLogoClick: () => {},
    onSearch: () => {},
    search: "",
    searchMode: "posts",
    onSearchModeChange: () => {},
    showSearchKindToggle: false,
    homePostSearchActive: false,
    searchFieldPlaceholder: "Search",
    hasActiveFilters: active,
    filtersOpen: false,
    viewMode: state.viewMode,
    dateFilter: state.dateFilter,
    customOccursOn: state.customOccursOn,
    onToggleDateFilter: (target) => apply({ type: "toggleDate", target }),
    onSelectCustomDate: () => {},
    onToggleCustomDate: () => {},
    onToggleTypeFilter: (target) =>
      apply(
        target === "hangouts"
          ? { type: "toggleEvents" }
          : { type: "togglePlaces" },
      ),
    friendsFilter: state.friendsFilter,
    onToggleFriends: () => apply({ type: "toggleFriends" }),
    onClearAllFilters: () => apply({ type: "clearAll" }),
  });
}

const idle: HomeFilterState = {
  dateFilter: "none",
  customOccursOn: null,
  viewMode: "all",
  friendsFilter: false,
};

describe("Home filter chip physical pointer sequence", () => {
  const mounted: Array<{ root: Root; host: HTMLDivElement }> = [];
  let elementFromPoint: typeof document.elementFromPoint;

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
    elementFromPoint = document.elementFromPoint;
  });

  afterEach(() => {
    for (const entry of mounted.splice(0)) {
      act(() => {
        entry.root.unmount();
      });
      entry.host.remove();
    }
    document.elementFromPoint = elementFromPoint;
  });

  function render(initial = idle) {
    const actions: HomeFilterAction[] = [];
    const host = document.createElement("div");
    document.body.appendChild(host);
    const root = createRoot(host);
    const paint = () => {
      act(() => {
        root.render(
          createElement(Harness, {
            initial,
            onAction: (action) => actions.push(action),
          }),
        );
      });
    };
    paint();
    mounted.push({ root, host });
    return { host, actions, relayout: () => layoutChipButtons(trackButtons(host)) };
  }

  it("keeps Posts selected when the compatibility click lands on Events", () => {
    const view = render();
    view.relayout();
    const posts = buttonByLabel(view.host, "Posts");
    const postsRect = posts.getBoundingClientRect();
    const x = postsRect.left + postsRect.width / 2;
    expect(trackButtons(view.host).map((button) => button.textContent?.trim())).toEqual([
      "Today",
      "Events",
      "Posts",
    ]);

    pointer("pointerdown", posts, x);
    pointer("pointerup", posts, x);
    view.relayout();
    expect(trackButtons(view.host).map((button) => button.textContent?.trim())).toEqual([
      "Posts",
      "Today",
      "Events",
    ]);
    const hit = hitClick(x);
    expect(hit?.textContent?.trim()).toBe("Events");
    expect(view.actions).toEqual([{ type: "togglePlaces" }]);
    expect(buttonByLabel(view.host, "Posts").getAttribute("aria-pressed")).toBe(
      "true",
    );
    expect(buttonByLabel(view.host, "Events").hasAttribute("aria-pressed")).toBe(
      false,
    );
  });

  it("does not select a chip when Clear unmounts before the compatibility click", () => {
    const view = render({ ...idle, viewMode: "hangouts" });
    view.relayout();
    const clear = view.host.querySelector(
      'button[aria-label="Clear filters"]',
    ) as HTMLButtonElement;
    expect(clear).toBeTruthy();
    const clearRect = { left: 280, top: 0, right: 312, bottom: CHIP_H };
    clear.getBoundingClientRect = () =>
      ({
        x: clearRect.left,
        y: 0,
        ...clearRect,
        width: 32,
        height: CHIP_H,
        toJSON() {
          return {};
        },
      }) as DOMRect;
    const x = clearRect.left + 16;
    pointer("pointerdown", clear, x);
    pointer("pointerup", clear, x);
    expect(view.host.querySelector('button[aria-label="Clear filters"]')).toBeNull();
    const chips = trackButtons(view.host);
    const landed = chips[chips.length - 1];
    landed.getBoundingClientRect = () =>
      ({
        x: clearRect.left,
        y: 0,
        left: clearRect.left,
        top: 0,
        right: clearRect.right,
        bottom: CHIP_H,
        width: 32,
        height: CHIP_H,
        toJSON() {
          return {};
        },
      }) as DOMRect;
    document.elementFromPoint = ((px: number, py: number) => {
      const rect = landed.getBoundingClientRect();
      if (px >= rect.left && px < rect.right && py >= rect.top && py < rect.bottom) {
        return landed;
      }
      return null;
    }) as typeof document.elementFromPoint;
    const hit = hitClick(x);
    expect(hit).toBe(landed);
    expect(view.actions).toEqual([{ type: "clearAll" }]);
  });

  it("commits a second intentional tap even inside the compatibility-click window", () => {
    const view = render();
    view.relayout();
    const posts = buttonByLabel(view.host, "Posts");
    const postsX = posts.getBoundingClientRect().left + 20;
    pointer("pointerdown", posts, postsX);
    pointer("pointerup", posts, postsX);
    view.relayout();
    hitClick(postsX);

    const events = buttonByLabel(view.host, "Events");
    const eventsRect = events.getBoundingClientRect();
    const eventsX = eventsRect.left + eventsRect.width / 2;
    pointer("pointerdown", events, eventsX);
    pointer("pointerup", events, eventsX);
    view.relayout();
    hitClick(eventsX);

    expect(view.actions).toEqual([
      { type: "togglePlaces" },
      { type: "toggleEvents" },
    ]);
  });

  it("activates a chip from a keyboard click without a pointer gesture", () => {
    const view = render();
    view.relayout();
    keyboardActivate(buttonByLabel(view.host, "Posts"));
    expect(view.actions).toEqual([{ type: "togglePlaces" }]);
  });

  it("does not select while the pointer pans across the chip track", () => {
    const view = render();
    view.relayout();
    const posts = buttonByLabel(view.host, "Posts");
    const start = posts.getBoundingClientRect().left + 8;
    pointer("pointerdown", posts, start);
    pointer("pointerup", posts, start + 40);
    view.relayout();
    hitClick(start + 40);
    expect(view.actions).toEqual([]);
    expect(buttonByLabel(view.host, "Posts").hasAttribute("aria-pressed")).toBe(
      false,
    );
  });

  it("does not select when a horizontal leave leaves another chip under the click", () => {
    const view = render();
    view.relayout();
    const posts = buttonByLabel(view.host, "Posts");
    const events = buttonByLabel(view.host, "Events");
    const start = posts.getBoundingClientRect().left + 8;
    pointer("pointerdown", posts, start);
    act(() => {
      posts.dispatchEvent(
        new PointerEvent("pointerout", {
          bubbles: true,
          cancelable: true,
          clientX: start + 48,
          clientY: 16,
          pointerId: 1,
          button: 0,
          pointerType: "touch",
          relatedTarget: document.body,
        }),
      );
    });
    view.relayout();
    const eventsX = events.getBoundingClientRect().left + 10;
    hitClick(eventsX);
    expect(view.actions).toEqual([]);
  });
});
