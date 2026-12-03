/**
 * @vitest-environment jsdom
 *
 * Combined Discover Architecture B — flag-on behavioral contracts.
 * Source constant stays false; this file replaces the module binding.
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useCombinedDiscoverCandidates } from "../../hooks/useCombinedDiscoverCandidates";
import PeopleDiscoverCombinedBody from "../../pages/people/PeopleDiscoverCombinedBody";
import {
  discoverCombinedRpcArgs,
  parseCombinedDiscoverCandidatesPage,
  __parseCombinedDiscoverItemForTests,
} from "../../api/services/discoverCombined";
import { __resetCombinedDiscoverCacheForTests } from "../combinedDiscoverCache";
import {
  discoverWindowFromUserId,
  nextDiscoverWindow,
  resetDiscoverSessionWindowForTests,
} from "./discoverWindowContract";
import type { CombinedDiscoverItem, OpenPlanCandidate } from "./types";

const USER = "00000000-0000-4000-8000-0000000000ab";

const authTest = vi.hoisted(() => ({
  userId: "00000000-0000-4000-8000-0000000000ab",
}));

let peopleActive = true;
const calls: { name: string; args: Record<string, unknown> }[] = [];
const pending: Array<{
  name: string;
  args: Record<string, unknown>;
  resolve: (value: { data: unknown; error: null }) => void;
}> = [];

vi.mock("../featureFlags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../featureFlags")>();
  return { ...actual, PEOPLE_COMBINED_DISCOVER_RPC_ENABLED: true };
});

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: authTest.userId } } },
        error: null,
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: () => {} } },
      })),
    },
    rpc: vi.fn((name: string, args: Record<string, unknown> = {}) => {
      calls.push({ name, args });
      return new Promise((resolve) => {
        pending.push({ name, args, resolve });
      });
    }),
  },
}));

vi.mock("../../router/PersistentTabContainer.new", () => ({
  useTabActive: () => peopleActive,
}));

vi.mock("../peopleActivationPaint", () => ({
  scheduleAfterPeopleFirstPaint: (
    work: () => void,
    opts?: { isStillCurrent?: () => boolean }
  ) => {
    if (opts?.isStillCurrent && !opts.isStillCurrent()) return () => {};
    work();
    return () => {};
  },
}));

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver =
  NoopObserver as unknown as typeof IntersectionObserver;
window.matchMedia = ((query: string) => ({
  matches: false,
  media: query,
  addEventListener: () => {},
  removeEventListener: () => {},
  addListener: () => {},
  removeListener: () => {},
  dispatchEvent: () => false,
})) as unknown as typeof window.matchMedia;

function eventRaw(id: string, creator = `creator-${id}`) {
  return {
    candidate_kind: "event",
    opportunity_id: id,
    source_post_id: `post-${id}`,
    creator_id: creator,
    description: null,
    discoverable_until: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
    display_name: "Ada",
    username: "ada",
    avatar_url: null,
    profile_photos: [],
    echo_preset: null,
    expressed_by_me: false,
    duo_match_state: "none",
  };
}

function planRaw(id: string) {
  return {
    candidate_kind: "plan",
    opportunity_id: id,
    source_post_id: `post-${id}`,
    description: null,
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
}

function page(
  rows: unknown[],
  cursor: string | null,
  hasMore: boolean
) {
  return {
    data: {
      candidates: rows,
      has_more: hasMore,
      next_cursor: cursor,
      error: null,
    },
    error: null as null,
  };
}

async function settle() {
  for (let i = 0; i < 8; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
}

async function releaseNext(rows: unknown[], cursor: string | null, hasMore: boolean) {
  const job = pending.shift();
  if (!job) throw new Error("no pending combined rpc");
  await act(async () => {
    job.resolve(page(rows, cursor, hasMore));
    await Promise.resolve();
  });
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;

beforeEach(() => {
  calls.length = 0;
  pending.length = 0;
  peopleActive = true;
  authTest.userId = USER;
  resetDiscoverSessionWindowForTests();
  __resetCombinedDiscoverCacheForTests();
});

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
  calls.length = 0;
  pending.length = 0;
  peopleActive = true;
  resetDiscoverSessionWindowForTests();
  __resetCombinedDiscoverCacheForTests();
});

describe("Combined Discover RPC parser + args", () => {
  it("parses interleaved event/plan rows and always sends p_window", () => {
    const event = __parseCombinedDiscoverItemForTests(eventRaw("e1"));
    const plan = __parseCombinedDiscoverItemForTests(planRaw("p1"));
    expect(event?.kind).toBe("event");
    expect(plan?.kind).toBe("plan");
    const parsed = parseCombinedDiscoverCandidatesPage({
      candidates: [eventRaw("e1"), planRaw("p1"), { candidate_kind: "nope" }],
      has_more: true,
      next_cursor: "cursor-1",
    });
    expect(parsed.candidates.map((row) => row.row.opportunity_id)).toEqual([
      "e1",
      "p1",
    ]);
    expect(parsed.has_more).toBe(true);
    expect(parsed.next_cursor).toBe("cursor-1");
    expect(discoverCombinedRpcArgs({ p_limit: 20 }, 3)).toEqual({
      p_limit: 20,
      p_window: 3,
    });
    expect(discoverCombinedRpcArgs({ p_limit: 20 }, 99).p_window).toBe(0);
  });
});

describe("useCombinedDiscoverCandidates (flag on)", () => {
  it("loads one ranked page, paginates one cursor, and advances window on hardRefresh", async () => {
    let api: ReturnType<typeof useCombinedDiscoverCandidates> | null = null;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    function Probe() {
      api = useCombinedDiscoverCandidates({ enabled: true, limit: 20 });
      return null;
    }
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    expect(calls.some((call) => call.name === "list_combined_discover_candidates")).toBe(
      true
    );
    await releaseNext([eventRaw("e1"), planRaw("p1")], "cur-1", true);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual(["e1", "p1"]);
    expect(api!.hasMore).toBe(true);

    await act(async () => {
      void api!.loadMore();
    });
    await settle();
    const page2 = calls.filter(
      (call) => call.name === "list_combined_discover_candidates"
    );
    expect(page2[page2.length - 1]?.args.p_cursor).toBe("cur-1");
    await releaseNext([eventRaw("e2")], null, false);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual([
      "e1",
      "p1",
      "e2",
    ]);
    expect(api!.hasMore).toBe(false);

    const before = discoverWindowFromUserId(USER);
    await act(async () => {
      void api!.hardRefresh();
    });
    await settle();
    const hardCalls = calls.filter(
      (call) => call.name === "list_combined_discover_candidates"
    );
    const hard = hardCalls[hardCalls.length - 1];
    expect(hard?.args.p_cursor).toBeNull();
    expect(hard?.args.p_window).toBe(nextDiscoverWindow(before));
    await releaseNext([planRaw("p9")], null, false);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual(["p9"]);
  });

  it("serves forced refresh from network and ignores page-0 cache", async () => {
    let api: ReturnType<typeof useCombinedDiscoverCandidates> | null = null;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    function Probe() {
      api = useCombinedDiscoverCandidates({ enabled: true });
      return null;
    }
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    await releaseNext([eventRaw("e1")], null, false);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual(["e1"]);

    await act(async () => {
      void api!.refresh();
    });
    await settle();
    expect(
      calls.filter((call) => call.name === "list_combined_discover_candidates")
        .length
    ).toBeGreaterThanOrEqual(2);
    await releaseNext([planRaw("p2")], null, false);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual(["p2"]);
  });

  it("skips loadMore while People tab is inactive", async () => {
    peopleActive = false;
    let api: ReturnType<typeof useCombinedDiscoverCandidates> | null = null;
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    function Probe() {
      api = useCombinedDiscoverCandidates({ enabled: true });
      return null;
    }
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    expect(
      calls.filter((call) => call.name === "list_combined_discover_candidates")
    ).toHaveLength(0);
    await act(async () => {
      void api!.loadMore();
    });
    await settle();
    expect(
      calls.filter((call) => call.name === "list_combined_discover_candidates")
    ).toHaveLength(0);

    peopleActive = true;
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    expect(
      calls.filter((call) => call.name === "list_combined_discover_candidates")
    ).toHaveLength(1);
    await releaseNext([eventRaw("e1")], "cur-1", true);
    await settle();
    expect(api!.items.map((row) => row.row.opportunity_id)).toEqual(["e1"]);
    const afterCold = calls.length;
    peopleActive = false;
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    peopleActive = true;
    await act(async () => {
      root!.render(createElement(Probe));
    });
    await settle();
    await act(async () => {
      void api!.loadMore();
    });
    await settle();
    expect(calls.length).toBe(afterCold + 1);
    expect(calls[calls.length - 1]?.args.p_cursor).toBe("cur-1");
  });
});

describe("PeopleDiscoverCombinedBody RPC mode", () => {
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

  const items: CombinedDiscoverItem[] = [
    {
      kind: "event",
      row: {
        opportunity_id: "event-1",
        source_post_id: "post-e1",
        creator_id: "creator-1",
        description: null,
        discoverable_until: "2026-12-01T00:00:00.000Z",
        created_at: "2026-11-01T00:00:00.000Z",
        display_name: "Ada",
        username: "ada",
        avatar_url: null,
        profile_photos: [],
        echo_preset: null,
        expressed_by_me: false,
        duo_match_state: "none",
        duo_commented_by_me: false,
        viewer_has_active_pair_up: false,
        profile_id: null,
        bio: null,
        source_caption: "Coffee",
        source_type: "hangout",
        source_created_at: null,
        source_selected_dates: [],
        source_is_recurring: null,
        source_recurrence_days: [],
        is_seen: false,
      },
    },
    { kind: "plan", row: plan },
  ];

  it("renders one ranked feed, two footer skeletons, and one loadMore owner", async () => {
    let releaseLoad: (() => void) | null = null;
    const loadRpc = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          releaseLoad = resolve;
        })
    );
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
          rpc={{
            items,
            loading: false,
            error: false,
            hasMore: true,
            onLoadMore: loadRpc,
            onRetry: () => {},
          }}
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

    expect(host.querySelector("[data-people-combined-rpc='true']")).not.toBeNull();
    expect(host.querySelector('[data-people-combined-section="events"]')).toBeNull();
    expect(host.querySelector('[data-people-combined-section-end="rpc"]')).not.toBeNull();
    expect(host.textContent).toContain("Saturday plan");
    expect(host.textContent).toContain("Ada");
    expect(loadRpc).not.toHaveBeenCalled();
    expect(loadEvents).not.toHaveBeenCalled();
    expect(loadPlans).not.toHaveBeenCalled();

    const scroller = host.querySelector(
      "[data-people-discover-combined]"
    ) as HTMLElement | null;
    expect(scroller).not.toBeNull();
    Object.defineProperty(scroller, "clientHeight", {
      configurable: true,
      value: 800,
    });
    const sentinel = host.querySelector(
      '[data-people-combined-section-end="rpc"]'
    ) as HTMLElement | null;
    expect(sentinel).not.toBeNull();
    sentinel!.getBoundingClientRect = () =>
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

    await act(async () => {
      scroller!.scrollTop = 400;
      scroller!.dispatchEvent(new Event("scroll"));
    });
    expect(loadRpc).toHaveBeenCalledTimes(1);
    expect(loadEvents).not.toHaveBeenCalled();
    expect(loadPlans).not.toHaveBeenCalled();
    expect(
      host.querySelector('[data-people-combined-pagination-skeleton="events"]')
    ).not.toBeNull();
    expect(
      host.querySelector('[data-people-combined-pagination-skeleton="plans"]')
    ).not.toBeNull();
    expect(host.querySelector('[data-people-combined-pagination-rows="2"]')).not.toBeNull();
    expect(
      host.querySelector(
        '[data-people-combined-pagination-skeleton="events"] [data-people-discover-feed-skeleton-count="1"]'
      )
    ).not.toBeNull();
    expect(
      host.querySelector(
        '[data-people-combined-pagination-skeleton="plans"] [data-people-discover-feed-skeleton-count="1"]'
      )
    ).not.toBeNull();
    await act(async () => {
      releaseLoad?.();
    });
  });

  it("mounts Combined cards on first show and keeps them on the next hide", async () => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    const props = {
      scrollResetKey: 0,
      scrollMemoryKey: "discover-combined",
      topPad: "0px",
      rpc: {
        items,
        loading: false,
        error: false,
        hasMore: false,
        onLoadMore: () => Promise.resolve(),
        onRetry: () => {},
      },
      appearances: [],
      events: {
        loading: false,
        error: false,
        hasMore: false,
        loadMoreInFlight: false,
        onLoadMore: () => Promise.resolve(),
        onRetry: () => {},
      },
      plans: null,
      seenIds: new Set<string>(),
      onEventHeart: () => {},
      onEventMessage: () => {},
      onSeePost: () => {},
      onOpenProfile: () => {},
      canSeePost: () => false,
      onPatchPlanStatus: () => {},
      onRemovePlan: () => {},
    };
    await act(async () => {
      root!.render(<PeopleDiscoverCombinedBody visible={false} {...props} />);
    });
    expect(
      host.querySelector('[data-people-combined-presentation="held"]')
    ).not.toBeNull();
    expect(host.textContent).not.toContain("Saturday plan");
    expect(host.textContent).not.toContain("Ada");
    await act(async () => {
      root!.render(<PeopleDiscoverCombinedBody visible {...props} />);
    });
    expect(
      host.querySelector('[data-people-combined-presentation="live"]')
    ).not.toBeNull();
    expect(host.textContent).toContain("Saturday plan");
    expect(host.textContent).toContain("Ada");
    const card = host.querySelector("article");
    await act(async () => {
      root!.render(<PeopleDiscoverCombinedBody visible={false} {...props} />);
    });
    expect(
      host.querySelector('[data-people-combined-presentation="held"]')
    ).not.toBeNull();
    expect(host.textContent).toContain("Saturday plan");
    expect(host.querySelector("article")).toBe(card);
    await act(async () => {
      root!.render(<PeopleDiscoverCombinedBody visible {...props} />);
    });
    expect(host.querySelector("article")).toBe(card);
  });
});
