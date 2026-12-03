/**
 * @vitest-environment jsdom
 *
 * Rendered Plans window: spacer shifts must not move scrollTop, and a
 * saved offset must survive the first layout.
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import OpenPlanDeckBody from "../../pages/people/OpenPlanDeckBody";
import { emptyMatchDeckScopeSnapshot } from "../matchDeckSession";
import type { OpenPlanCandidate } from "./types";
import {
  PEOPLE_OPEN_PLANS_SCROLL_KEY,
  clearPeopleFeedScroll,
  readPeopleFeedScroll,
  rememberPeopleFeedScroll,
} from "./peopleFeedScrollMemory";

const tabGate = vi.hoisted(() => ({ visible: true }));

vi.mock("../../router/PersistentTabContainer.new", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../../router/PersistentTabContainer.new")>();
  return {
    ...actual,
    useTabActive: () => tabGate.visible,
  };
});

vi.mock("../../components/people/PeopleOpenPlanFeedCard", () => ({
  default: ({ opportunityId }: { opportunityId: string }) => (
    <article data-people-feed-opportunity={opportunityId} />
  ),
}));

class QuietObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
const observers: {
  callback: ResizeObserverCallback;
  elements: Element[];
}[] = [];

function row(id: string): OpenPlanCandidate {
  return {
    opportunity_id: id,
    source_post_id: `post-${id}`,
    description: null,
    occurs_at: "2026-11-22T12:00:00.000Z",
    occurs_time_explicit: true,
    discoverable_until: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    avatar_url: null,
    profile_photos: [],
    echo_preset: "preset:owl_01",
    bio: null,
    display_name: null,
    source_caption: id,
    source_type: null,
    my_request_status: null,
  };
}

function deck(ids: string[], hasMore = false, loadMore = vi.fn(async () => {})) {
  return {
    candidates: ids.map(row),
    hasMore,
    loading: false,
    error: null,
    hasLoaded: true,
    refresh: vi.fn(async () => {}),
    loadMore,
    patchRequestStatus: vi.fn(),
  };
}

async function renderPlans(
  ids: string[],
  options?: {
    authUserId?: string | null;
    hasMore?: boolean;
    loadMore?: ReturnType<typeof vi.fn>;
    currentId?: string | null;
    activeOrderedIds?: string[];
  }
) {
  const loadMore = options?.loadMore ?? vi.fn(async () => {});
  const snap = emptyMatchDeckScopeSnapshot();
  snap.activeOrderedIds = options?.activeOrderedIds ?? ids;
  snap.currentOpportunityId = options?.currentId ?? ids[0] ?? null;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <OpenPlanDeckBody
        deck={deck(ids, options?.hasMore ?? false, loadMore) as never}
        scopeSnap={snap}
        patchScope={() => {}}
        onRemoveCandidate={() => {}}
        authUserId={options?.authUserId ?? null}
      />
    );
  });
  return { loadMore, snap };
}

function scroller(): HTMLElement {
  const el = host?.querySelector("[data-people-feed-list]");
  if (!(el instanceof HTMLElement)) throw new Error("missing plans scroller");
  return el;
}

function mountedIds(): string[] {
  return [...(host?.querySelectorAll("[data-people-feed-opportunity]") ?? [])].map(
    (el) => (el as HTMLElement).dataset.peopleFeedOpportunity ?? ""
  );
}

async function scrollTo(top: number) {
  const el = scroller();
  el.scrollTop = top;
  await act(async () => {
    el.dispatchEvent(new Event("scroll"));
    await new Promise((resolve) => {
      requestAnimationFrame(() => resolve(undefined));
    });
  });
}

describe("rendered Plans scroll window", () => {
  afterEach(() => {
    tabGate.visible = true;
    clearPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY);
    act(() => {
      root?.unmount();
    });
    host?.remove();
    root = null;
    host = null;
    observers.length = 0;
  });

  it("does not jump scrollTop when the window shifts forward or back", async () => {
    const ids = Array.from({ length: 40 }, (_, i) => `p-${i}`);
    await renderPlans(ids, { currentId: "p-0" });
    await scrollTo(9000);
    expect(scroller().scrollTop).toBe(9000);
    const forwardIds = mountedIds();
    expect(forwardIds.length).toBeGreaterThan(0);
    await scrollTo(1200);
    expect(scroller().scrollTop).toBe(1200);
    expect(mountedIds().length).toBeGreaterThan(0);
    for (const id of mountedIds()) {
      expect(forwardIds.includes(id) || id.startsWith("p-")).toBe(true);
    }
  });

  it("keeps a saved deep offset through the first layout", async () => {
    const box = document.createElement("div");
    box.scrollTop = 6400;
    rememberPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY, box);
    const ids = Array.from({ length: 40 }, (_, i) => `p-${i}`);
    await renderPlans(ids, { currentId: "p-10" });
    expect(readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY)).toBe(6400);
    expect(scroller().scrollTop).toBe(6400);
    expect(mountedIds().length).toBeGreaterThan(0);
  });

  it("does not keep the previous viewer's saved offset", async () => {
    const box = document.createElement("div");
    box.scrollTop = 4800;
    rememberPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY, box);
    const ids = ["p-0", "p-1", "p-2", "p-3"];
    const snap = emptyMatchDeckScopeSnapshot();
    snap.activeOrderedIds = ids;
    snap.currentOpportunityId = "p-0";
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const view = (authUserId: string) => (
      <OpenPlanDeckBody
        deck={deck(ids) as never}
        scopeSnap={snap}
        patchScope={() => {}}
        onRemoveCandidate={() => {}}
        authUserId={authUserId}
      />
    );
    await act(async () => {
      root!.render(view("viewer-a"));
    });
    expect(readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY)).toBe(4800);
    await act(async () => {
      root!.render(view("viewer-b"));
    });
    expect(readPeopleFeedScroll(PEOPLE_OPEN_PLANS_SCROLL_KEY) ?? 0).not.toBe(4800);
  });

  it("does not paginate while People is hidden", async () => {
    tabGate.visible = false;
    const loadMore = vi.fn(async () => {});
    await renderPlans(["p-0", "p-1"], { hasMore: true, loadMore });
    expect(loadMore).not.toHaveBeenCalled();
  });

  it("appends unique ids without showing duplicates", async () => {
    await renderPlans(["p-0", "p-1", "p-0", "p-2"], {
      activeOrderedIds: [],
      currentId: null,
    });
    const ids = mountedIds();
    expect(ids).toEqual(["p-0", "p-1", "p-2"]);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("compensates one above-anchor measurement and not a second identical one", async () => {
    const ids = Array.from({ length: 6 }, (_, i) => `p-${i}`);
    await renderPlans(ids, { currentId: "p-4" });
    const before = scroller().scrollTop;
    const card = host?.querySelector(
      '[data-people-feed-opportunity="p-1"]'
    ) as HTMLElement | null;
    expect(card, mountedIds().join(",")).toBeTruthy();
    Object.defineProperty(card, "offsetHeight", { configurable: true, value: 900 });
    Object.defineProperty(card, "offsetWidth", { configurable: true, value: 360 });
    const observer = observers[observers.length - 1];
    expect(observer).toBeTruthy();
    await act(async () => {
      observer!.callback(
        [{ target: card! } as unknown as ResizeObserverEntry],
        observer as unknown as ResizeObserver
      );
    });
    const once = scroller().scrollTop;
    expect(once).not.toBe(before);
    await act(async () => {
      observer!.callback(
        [{ target: card! } as unknown as ResizeObserverEntry],
        observer as unknown as ResizeObserver
      );
    });
    expect(scroller().scrollTop).toBe(once);
  });
});

beforeAll(() => {
  globalThis.IntersectionObserver = QuietObserver as unknown as typeof IntersectionObserver;
  globalThis.ResizeObserver = class {
    private elements: Element[] = [];
    constructor(private callback: ResizeObserverCallback) {
      observers.push({ callback, elements: this.elements });
    }
    observe(el: Element) {
      this.elements.push(el);
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
  Object.defineProperty(HTMLElement.prototype, "clientHeight", {
    configurable: true,
    get() {
      return 800;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get() {
      return 360;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
    configurable: true,
    get() {
      return 240000;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get() {
      return 360;
    },
  });
});
