/**
 * @vitest-environment jsdom
 *
 * Exercises the flag-on branches through the real hooks.
 * The source constant stays false; this file replaces the module binding.
 */
import { act, createElement, StrictMode, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePairUpCandidates } from "../../hooks/usePairUpCandidates";
import { invalidatePairUpDeck } from "../pairUpCache";
import { usePeopleDiscoverToday } from "../../hooks/usePeopleDiscoverToday";
import {
  advanceDiscoverSessionWindow,
  discoverSessionListenerCount,
  discoverWindowFromUserId,
  ensureDiscoverSessionWindow,
  getDiscoverSessionWindowRevision,
  peekDiscoverSessionWindow,
  resetDiscoverSessionWindowForTests,
  setDiscoverSessionWindowForTests,
  subscribeDiscoverSessionWindow,
} from "./discoverWindowContract";

const USER = "00000000-0000-4000-8000-0000000000ab";
const USER_B = "11111111-1111-4111-8111-111111111111";

const authTest = vi.hoisted(() => ({
  userId: "00000000-0000-4000-8000-0000000000ab",
  listener: null as
    | ((event: string, session: { user: { id: string } } | null) => void)
    | null,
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
  return { ...actual, PEOPLE_DISCOVER_V3_ENABLED: true };
});

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: authTest.userId } } },
        error: null,
      })),
      onAuthStateChange: vi.fn(
        (cb: (event: string, session: { user: { id: string } } | null) => void) => {
          authTest.listener = cb;
          return { data: { subscription: { unsubscribe: () => {} } } };
        }
      ),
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

function candidate(id: string) {
  return {
    opportunity_id: id,
    source_post_id: `post-${id}`,
    creator_id: `creator-${id}`,
    description: null,
    discoverable_until: "2026-12-01T00:00:00.000Z",
    created_at: "2026-11-01T00:00:00.000Z",
  };
}

function page(id: string | null, cursor: string | null, hasMore: boolean) {
  return {
    data: {
      candidates: id ? [candidate(id)] : [],
      has_more: hasMore,
      next_cursor: cursor,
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

async function releaseMatching(
  match: (call: { name: string; args: Record<string, unknown> }) => boolean,
  id: string | null,
  cursor: string | null = null,
  hasMore = false
) {
  const index = pending.findIndex((job) => match(job));
  if (index < 0) throw new Error(`no pending rpc for ${id ?? "empty"}`);
  const [job] = pending.splice(index, 1);
  await act(async () => {
    job.resolve(page(id, cursor, hasMore));
    await Promise.resolve();
  });
}

function last<T>(rows: T[]): T | undefined {
  return rows[rows.length - 1];
}

function deckCalls() {
  return calls.filter(
    (call) =>
      call.name === "list_discover_pair_up_candidates" &&
      !Object.prototype.hasOwnProperty.call(call.args, "p_occurs_from")
  );
}

function eventCalls() {
  return calls.filter(
    (call) =>
      call.name === "list_discover_pair_up_candidates" &&
      Object.prototype.hasOwnProperty.call(call.args, "p_occurs_from")
  );
}

describe("Discover v3 lifecycle while the flag binding is on", () => {
  let root: Root;
  let host: HTMLDivElement;
  let deck: ReturnType<typeof usePairUpCandidates> | null = null;
  let today: ReturnType<typeof usePeopleDiscoverToday> | null = null;

  function Both(props: { filter?: { query: string } | null }) {
    const [filter, setFilter] = useState(props.filter ?? null);
    deck = usePairUpCandidates({ kind: "discover", filter });
    today = usePeopleDiscoverToday({
      opened: true,
      visible: peopleActive,
      sections: "both",
    });
    return createElement(
      "button",
      { type: "button", onClick: () => setFilter({ query: "jazz" }) },
      "filter"
    );
  }

  beforeEach(() => {
    peopleActive = true;
    authTest.userId = USER;
    authTest.listener = null;
    calls.length = 0;
    pending.length = 0;
    resetDiscoverSessionWindowForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    for (let turn = 0; turn < 8 && pending.length > 0; turn += 1) {
      const leftover = pending.splice(0, pending.length);
      await act(async () => {
        for (const job of leftover) job.resolve(page(null, null, false));
        await Promise.resolve();
      });
    }
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("creates the initial window during render without publishing", async () => {
    let notified = 0;
    const unsubscribe = subscribeDiscoverSessionWindow(() => {
      notified += 1;
    });
    function Ensure() {
      ensureDiscoverSessionWindow(USER);
      return null;
    }
    await act(async () => {
      root.render(createElement(Ensure));
    });
    expect(peekDiscoverSessionWindow(USER)).toBe(discoverWindowFromUserId(USER));
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(notified).toBe(0);
    unsubscribe();
    expect(discoverSessionListenerCount()).toBe(0);
  });

  it("advances once on Discover refresh and Today follows without a second advance", async () => {
    await act(async () => {
      root.render(createElement(Both, {}));
    });
    await settle();
    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        !("p_occurs_from" in call.args),
      "deck-0"
    );
    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        "p_occurs_from" in call.args,
      "event-0",
      "cursor-0",
      true
    );
    await releaseMatching((call) => call.name === "list_open_plan_candidates", null);
    await settle();
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    const window = discoverWindowFromUserId(USER);
    expect(last(deckCalls())?.args.p_window).toBe(window);
    expect(last(eventCalls())?.args.p_window).toBe(window);
    expect(today?.events.rows.map((row) => row.opportunity_id)).toEqual(["event-0"]);
    expect(today?.events.cursor).toBe("cursor-0");

    const deckCount = deckCalls().length;
    const eventCount = eventCalls().length;
    const planCount = calls.filter((call) => call.name === "list_open_plan_candidates").length;
    let refreshDone: Promise<void> = Promise.resolve();
    act(() => {
      refreshDone = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    expect(getDiscoverSessionWindowRevision()).toBe(1);
    expect(deckCalls().length).toBe(deckCount + 1);
    expect(eventCalls().length).toBe(eventCount + 1);
    expect(calls.filter((call) => call.name === "list_open_plan_candidates").length).toBe(
      planCount
    );
    const next = (window + 1) % 8;
    expect(last(deckCalls())?.args.p_cursor).toBeNull();
    expect(last(deckCalls())?.args.p_window).toBe(next);
    expect(last(eventCalls())?.args.p_cursor).toBeNull();
    expect(last(eventCalls())?.args.p_window).toBe(next);
    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        !("p_occurs_from" in call.args) &&
        call.args.p_window === next,
      "deck-1"
    );
    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        "p_occurs_from" in call.args &&
        call.args.p_window === next,
      "event-1",
      "cursor-1",
      true
    );
    await act(async () => {
      await refreshDone;
    });
    await settle();
    expect(deckCalls().length).toBe(deckCount + 1);
    expect(today?.events.rows.map((row) => row.opportunity_id)).toEqual(["event-1"]);
    expect(today?.events.cursor).toBe("cursor-1");
    expect(today?.plans.rows).toEqual([]);
    expect(getDiscoverSessionWindowRevision()).toBe(1);
  });

  it("drops a window 0 page after window 1 is active and clears a discarded Today load", async () => {
    await act(async () => {
      root.render(
        createElement(() => {
          today = usePeopleDiscoverToday({
            opened: true,
            visible: true,
            sections: "events",
          });
          return null;
        })
      );
    });
    await settle();
    await releaseMatching(() => true, "event-0", "cursor-0", true);
    await settle();
    expect(today?.events.loading).toBe(false);
    expect(today?.events.loadingMore).toBe(false);

    await act(async () => {
      today?.loadMoreEvents();
    });
    await settle();
    expect(today?.events.loadingMore).toBe(true);
    const initial = discoverWindowFromUserId(USER);
    setDiscoverSessionWindowForTests(USER, (initial + 1) % 8);
    await releaseMatching((call) => call.args.p_cursor === "cursor-0", "event-old", "cursor-old", true);
    await settle();
    expect(today?.events.loading).toBe(false);
    expect(today?.events.loadingMore).toBe(false);
    expect(today?.events.rows.map((row) => row.opportunity_id)).toEqual(["event-0"]);
    expect(today?.events.cursor).toBe("cursor-0");

    const before = eventCalls().length;
    await act(async () => {
      advanceDiscoverSessionWindow(USER, true);
    });
    await settle();
    expect(eventCalls().length).toBe(before + 1);
    expect(last(eventCalls())?.args.p_cursor).toBeNull();
    expect(last(eventCalls())?.args.p_window).toBe((initial + 2) % 8);
    await releaseMatching((call) => call.args.p_cursor == null, "event-new", null, false);
    await settle();
    expect(today?.events.rows.map((row) => row.opportunity_id)).toEqual(["event-new"]);
    expect(today?.events.cursor).toBeNull();
    expect(today?.events.loading).toBe(false);
    expect(today?.events.loadingMore).toBe(false);
    expect(getDiscoverSessionWindowRevision()).toBe(1);
  });

  it("keeps the window across tab return and filter changes, and leaves Duo and Plans alone", async () => {
    await act(async () => {
      root.render(createElement(Both, {}));
    });
    await settle();
    while (pending.length > 0) {
      const job = pending[0];
      await releaseMatching((call) => call === job, job.name.includes("plan") ? null : "row", null, false);
    }
    await settle();
    const revision = getDiscoverSessionWindowRevision();
    const window = peekDiscoverSessionWindow(USER);
    const deckCount = deckCalls().length;

    peopleActive = false;
    await act(async () => {
      root.render(createElement(Both, {}));
    });
    await settle();
    peopleActive = true;
    await act(async () => {
      root.render(createElement(Both, {}));
    });
    await settle();
    expect(getDiscoverSessionWindowRevision()).toBe(revision);
    expect(peekDiscoverSessionWindow(USER)).toBe(window);
    expect(deckCalls().length).toBe(deckCount);

    await act(async () => {
      host.querySelector("button")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();
    expect(getDiscoverSessionWindowRevision()).toBe(revision);
    expect(peekDiscoverSessionWindow(USER)).toBe(window);
    const filtered = pending.find((job) => job.args.p_query != null || JSON.stringify(job.args).includes("jazz"));
    expect(pending.length).toBeGreaterThan(0);
    while (pending.length > 0) {
      await releaseMatching(() => true, "filtered", null, false);
    }
    expect(filtered || calls.some((call) => JSON.stringify(call.args).includes("jazz"))).toBeTruthy();
    expect(getDiscoverSessionWindowRevision()).toBe(revision);

    const plansBefore = calls.filter((call) => call.name === "list_open_plan_candidates").length;
    const eventsBefore = eventCalls().length;
    let plansRefresh: Promise<void> = Promise.resolve();
    act(() => {
      plansRefresh = today?.refresh("plans") ?? Promise.resolve();
    });
    await settle();
    expect(getDiscoverSessionWindowRevision()).toBe(revision);
    expect(eventCalls().length).toBe(eventsBefore);
    expect(calls.filter((call) => call.name === "list_open_plan_candidates").length).toBe(
      plansBefore + 1
    );
    while (pending.length > 0) await releaseMatching(() => true, null);
    await act(async () => {
      await plansRefresh;
    });
    for (const call of calls.filter((call) => call.name === "list_open_plan_candidates")) {
      expect(Object.prototype.hasOwnProperty.call(call.args, "p_window")).toBe(false);
    }

    function Duo() {
      deck = usePairUpCandidates({ kind: "my_plans" });
      return null;
    }
    calls.length = 0;
    pending.length = 0;
    await act(async () => {
      root.render(createElement(Duo));
    });
    await settle();
    while (pending.length > 0) await releaseMatching(() => true, "duo");
    let duoRefresh: Promise<void> = Promise.resolve();
    act(() => {
      duoRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    while (pending.length > 0) await releaseMatching(() => true, "duo-2");
    await act(async () => {
      await duoRefresh;
    });
    expect(calls.every((call) => call.name === "list_pair_up_candidates")).toBe(true);
    for (const call of calls) {
      expect(Object.prototype.hasOwnProperty.call(call.args, "p_window")).toBe(false);
    }
    expect(getDiscoverSessionWindowRevision()).toBe(revision);
  });

  it("keeps the newer refresh hold when an older refresh settles", async () => {
    invalidatePairUpDeck(USER);
    function DiscoverOnly() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(DiscoverOnly));
    });
    await settle();
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-0"
    );
    await settle();
    const initialWindow = discoverWindowFromUserId(USER);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);

    let firstRefresh: Promise<void> = Promise.resolve();
    act(() => {
      firstRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    let secondRefresh: Promise<void> = Promise.resolve();
    act(() => {
      secondRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();

    const firstWindow = (initialWindow + 1) % 8;
    const secondWindow = (initialWindow + 2) % 8;
    expect(getDiscoverSessionWindowRevision()).toBe(2);
    const pageZero = deckCalls().filter((call) => call.args.p_cursor == null);
    expect(pageZero.map((call) => call.args.p_window)).toEqual([
      initialWindow,
      firstWindow,
      secondWindow,
    ]);
    expect(deck?.isValidating).toBe(true);

    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        call.args.p_window === firstWindow,
      "deck-old"
    );
    await act(async () => {
      await firstRefresh;
    });
    await settle();
    expect(deckCalls().filter((call) => call.args.p_cursor == null)).toHaveLength(3);
    expect(deck?.isValidating).toBe(true);
    expect(peekDiscoverSessionWindow(USER)).toBe(secondWindow);

    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        call.args.p_window === secondWindow,
      "deck-new"
    );
    await act(async () => {
      await secondRefresh;
    });
    await settle();
    expect(deckCalls().filter((call) => call.args.p_cursor == null)).toHaveLength(3);
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["deck-new"]);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
    expect(deck?.error).toBeNull();
    expect(getDiscoverSessionWindowRevision()).toBe(2);
    expect(peekDiscoverSessionWindow(USER)).toBe(secondWindow);
  });

  it("replaces an in-flight hard refresh when the filter or account changes", async () => {
    invalidatePairUpDeck();
    function FilterDeck() {
      const [filter, setFilter] = useState<{ query: string } | null>(null);
      deck = usePairUpCandidates({ kind: "discover", filter });
      return createElement(
        "button",
        { type: "button", onClick: () => setFilter({ query: "jazz" }) },
        "filter"
      );
    }
    await act(async () => {
      root.render(createElement(FilterDeck));
    });
    await settle();
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-0"
    );
    await settle();
    const initialWindow = discoverWindowFromUserId(USER);
    let staleRefresh: Promise<void> = Promise.resolve();
    act(() => {
      staleRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const refreshedWindow = (initialWindow + 1) % 8;
    await act(async () => {
      host.querySelector("button")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true })
      );
    });
    await settle();
    const jazzCalls = () =>
      deckCalls().filter(
        (call) => call.args.p_cursor == null && call.args.p_query === "jazz"
      );
    expect(jazzCalls()).toHaveLength(1);
    expect(jazzCalls()[0]?.args.p_window).toBe(refreshedWindow);
    expect(deck?.loading).toBe(true);

    await releaseMatching(
      (call) =>
        call.name === "list_discover_pair_up_candidates" &&
        call.args.p_window === refreshedWindow &&
        call.args.p_query == null,
      "deck-stale"
    );
    await act(async () => {
      await staleRefresh;
    });
    await settle();
    expect(jazzCalls()).toHaveLength(1);
    expect(deck?.loading).toBe(true);
    await releaseMatching(
      (call) => call.args.p_query === "jazz",
      "deck-jazz"
    );
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["deck-jazz"]);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
    expect(getDiscoverSessionWindowRevision()).toBe(1);

    invalidatePairUpDeck();
    calls.length = 0;
    pending.length = 0;
    resetDiscoverSessionWindowForTests();
    function PlainDeck() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-a"
    );
    await settle();
    let accountRefresh: Promise<void> = Promise.resolve();
    act(() => {
      accountRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const nextUserWindow = discoverWindowFromUserId(USER_B);
    authTest.userId = USER_B;
    await act(async () => {
      authTest.listener?.("SIGNED_IN", { user: { id: USER_B } });
    });
    await settle();
    const nextUserCalls = () =>
      deckCalls().filter(
        (call) => call.args.p_cursor == null && call.args.p_window === nextUserWindow
      );
    expect(nextUserCalls()).toHaveLength(1);
    expect(deck?.loading).toBe(true);
    await releaseMatching(
      (call) =>
        call.args.p_window === (discoverWindowFromUserId(USER) + 1) % 8,
      "deck-old-user"
    );
    await act(async () => {
      await accountRefresh;
    });
    await settle();
    expect(nextUserCalls()).toHaveLength(1);
    await releaseMatching(
      (call) => call.args.p_window === nextUserWindow,
      "deck-user-b"
    );
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["deck-user-b"]);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
  });

  it("fetches the new window once when Today advances during a hard refresh", async () => {
    invalidatePairUpDeck();
    function PlainDeck() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-0"
    );
    await settle();
    const initialWindow = discoverWindowFromUserId(USER);
    let todayRace: Promise<void> = Promise.resolve();
    act(() => {
      todayRace = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const afterHard = (initialWindow + 1) % 8;
    const afterToday = (initialWindow + 2) % 8;
    await act(async () => {
      advanceDiscoverSessionWindow(USER, true);
    });
    await settle();
    const todayWindowCalls = () =>
      deckCalls().filter(
        (call) => call.args.p_cursor == null && call.args.p_window === afterToday
      );
    expect(todayWindowCalls()).toHaveLength(1);
    expect(getDiscoverSessionWindowRevision()).toBe(2);
    await releaseMatching(
      (call) => call.args.p_window === afterHard && call.args.p_cursor == null,
      "deck-before-today"
    );
    await act(async () => {
      await todayRace;
    });
    await settle();
    expect(todayWindowCalls()).toHaveLength(1);
    expect(deck?.loading).toBe(true);
    await releaseMatching(
      (call) => call.args.p_window === afterToday,
      "deck-after-today"
    );
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual([
      "deck-after-today",
    ]);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
  });

  it("does not fetch when a filter changes while People is hidden", async () => {
    invalidatePairUpDeck();
    function FilterDeck() {
      const [filter, setFilter] = useState<{ query: string } | null>(null);
      deck = usePairUpCandidates({ kind: "discover", filter });
      return createElement(
        "button",
        { type: "button", onClick: () => setFilter({ query: "jazz" }) },
        "filter"
      );
    }
    await act(async () => {
      root.render(createElement(FilterDeck));
    });
    await settle();
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-0"
    );
    await settle();
    const before = deckCalls().length;
    peopleActive = false;
    await act(async () => {
      root.render(createElement(FilterDeck));
    });
    await act(async () => {
      host.querySelector("button")?.dispatchEvent(
        new MouseEvent("click", { bubbles: true })
      );
    });
    await settle();
    expect(deckCalls().length).toBe(before);
    expect(calls.some((call) => call.args.p_query === "jazz")).toBe(false);
  });

  it("does not paginate or rotate while People is hidden", async () => {
    peopleActive = false;
    await act(async () => {
      root.render(createElement(Both, {}));
    });
    await settle();
    expect(calls.length).toBe(0);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    await act(async () => {
      today?.loadMoreEvents();
      today?.loadMorePlans();
    });
    await settle();
    expect(calls.length).toBe(0);
    expect(peekDiscoverSessionWindow(USER)).toBeNull();
  });

  it("dedupes the initial Discover page under StrictMode without advancing", async () => {
    invalidatePairUpDeck();
    let notified = 0;
    const unsubscribe = subscribeDiscoverSessionWindow(() => {
      notified += 1;
    });
    function PlainDeck() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(StrictMode, null, createElement(PlainDeck)));
    });
    await settle();
    const initialWindow = discoverWindowFromUserId(USER);
    const pageZero = () =>
      deckCalls().filter((call) => call.args.p_cursor == null);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(notified).toBe(0);
    expect(peekDiscoverSessionWindow(USER)).toBe(initialWindow);
    expect(pageZero()).toHaveLength(1);
    expect(pageZero()[0]?.args.p_window).toBe(initialWindow);
    await releaseMatching(
      (call) => call.name === "list_discover_pair_up_candidates",
      "deck-strict"
    );
    await settle();
    expect(pageZero()).toHaveLength(1);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual([
      "deck-strict",
    ]);
    expect(peekDiscoverSessionWindow(USER)).toBe(initialWindow);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(notified).toBe(0);
    unsubscribe();
  });

  it("keeps a visible Discover page when it settles after People is hidden", async () => {
    invalidatePairUpDeck();
    function PlainDeck() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    const initialWindow = discoverWindowFromUserId(USER);
    expect(deckCalls().filter((call) => call.args.p_cursor == null)).toHaveLength(1);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    const callsBeforeHide = deckCalls().length;
    peopleActive = false;
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    expect(deckCalls().length).toBe(callsBeforeHide);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(peekDiscoverSessionWindow(USER)).toBe(initialWindow);
    await releaseMatching(
      (call) =>
        call.args.p_cursor == null && call.args.p_window === initialWindow,
      "kept-row",
      "kept-cursor",
      true
    );
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["kept-row"]);
    expect(deck?.hasMore).toBe(true);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
    const callsBeforeReturn = deckCalls().length;
    peopleActive = true;
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    expect(deckCalls().length).toBe(callsBeforeReturn);
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["kept-row"]);
    expect(peekDiscoverSessionWindow(USER)).toBe(initialWindow);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    let more: Promise<void> = Promise.resolve();
    act(() => {
      more = deck?.loadMore() ?? Promise.resolve();
    });
    await settle();
    const continued = deckCalls().filter(
      (call) => call.args.p_cursor === "kept-cursor"
    );
    expect(continued).toHaveLength(1);
    expect(continued[0]?.args.p_window).toBe(initialWindow);
    await releaseMatching(
      (call) => call.args.p_cursor === "kept-cursor",
      "kept-next",
      null,
      false
    );
    await act(async () => {
      await more;
    });
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual([
      "kept-row",
      "kept-next",
    ]);
    expect(deck?.loading).toBe(false);
  });

  it("drops a window 0 loadMore that settles after the window becomes 1", async () => {
    invalidatePairUpDeck();
    setDiscoverSessionWindowForTests(USER, 0);
    function PlainDeck() {
      deck = usePairUpCandidates({ kind: "discover" });
      return null;
    }
    await act(async () => {
      root.render(createElement(PlainDeck));
    });
    await settle();
    await releaseMatching(
      (call) => call.args.p_cursor == null && call.args.p_window === 0,
      "win-0",
      "cur-0",
      true
    );
    await settle();
    expect(deck?.hasMore).toBe(true);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    let staleMore: Promise<void> = Promise.resolve();
    act(() => {
      staleMore = deck?.loadMore() ?? Promise.resolve();
    });
    await settle();
    expect(
      deckCalls().some(
        (call) => call.args.p_cursor === "cur-0" && call.args.p_window === 0
      )
    ).toBe(true);
    await act(async () => {
      advanceDiscoverSessionWindow(USER, true);
    });
    await settle();
    const windowOnePageZero = () =>
      deckCalls().filter(
        (call) => call.args.p_cursor == null && call.args.p_window === 1
      );
    expect(windowOnePageZero()).toHaveLength(1);
    expect(peekDiscoverSessionWindow(USER)).toBe(1);
    expect(getDiscoverSessionWindowRevision()).toBe(1);
    await releaseMatching(
      (call) => call.args.p_cursor == null && call.args.p_window === 1,
      "win-1",
      "cur-1",
      true
    );
    await settle();
    await releaseMatching(
      (call) => call.args.p_cursor === "cur-0" && call.args.p_window === 0,
      "stale-row",
      "stale-cursor",
      false
    );
    await act(async () => {
      await staleMore;
    });
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual(["win-1"]);
    expect(deck?.hasMore).toBe(true);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
    expect(deck?.error).toBeNull();
    expect(windowOnePageZero()).toHaveLength(1);
    let nextMore: Promise<void> = Promise.resolve();
    act(() => {
      nextMore = deck?.loadMore() ?? Promise.resolve();
    });
    await settle();
    const windowOneMore = deckCalls().filter(
      (call) => call.args.p_cursor === "cur-1" && call.args.p_window === 1
    );
    expect(windowOneMore).toHaveLength(1);
    expect(
      deckCalls().some(
        (call) =>
          call.args.p_cursor === "cur-0" &&
          call.args.p_window === 1
      )
    ).toBe(false);
    expect(
      deckCalls().some((call) => call.args.p_cursor === "stale-cursor")
    ).toBe(false);
    await releaseMatching(
      (call) => call.args.p_cursor === "cur-1",
      "win-1-next",
      null,
      false
    );
    await act(async () => {
      await nextMore;
    });
    await settle();
    expect(deck?.candidates.map((row) => row.opportunity_id)).toEqual([
      "win-1",
      "win-1-next",
    ]);
    expect(deck?.loading).toBe(false);
    expect(deck?.isValidating).toBe(false);
  });
});
