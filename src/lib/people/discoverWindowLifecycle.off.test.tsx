/**
 * @vitest-environment jsdom
 *
 * Flag-off hook behavior. The feature constant stays false in this file.
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usePairUpCandidates } from "../../hooks/usePairUpCandidates";
import { usePeopleDiscoverToday } from "../../hooks/usePeopleDiscoverToday";
import { PEOPLE_DISCOVER_V3_ENABLED } from "../featureFlags";
import {
  discoverSessionListenerCount,
  getDiscoverSessionWindowRevision,
  resetDiscoverSessionWindowForTests,
  subscribeDiscoverSessionWindowForFlag,
} from "./discoverWindowContract";

const USER = "00000000-0000-4000-8000-0000000000ab";

let peopleActive = true;
const calls: { name: string; args: Record<string, unknown> }[] = [];
const pending: Array<{
  resolve: (value: { data: unknown; error: null }) => void;
}> = [];

vi.mock("../supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: USER } } },
        error: null,
      })),
      onAuthStateChange: vi.fn(() => ({
        data: { subscription: { unsubscribe: () => {} } },
      })),
    },
    rpc: vi.fn((name: string, args: Record<string, unknown>) => {
      calls.push({ name, args: args ?? {} });
      return new Promise((resolve) => {
        pending.push({ resolve });
      });
    }),
  },
}));

vi.mock("../../router/PersistentTabContainer.new", () => ({
  useTabActive: () => peopleActive,
}));

function page(id: string | null) {
  return {
    data: {
      candidates: id
        ? [
            {
              opportunity_id: id,
              source_post_id: `post-${id}`,
              creator_id: `creator-${id}`,
              description: null,
              discoverable_until: "2026-12-01T00:00:00.000Z",
              created_at: "2026-11-01T00:00:00.000Z",
            },
          ]
        : [],
      has_more: false,
      next_cursor: null,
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

async function releaseNext(id: string | null = "opp-a") {
  const job = pending.shift();
  if (!job) throw new Error("no pending rpc");
  await act(async () => {
    job.resolve(page(id));
    await Promise.resolve();
  });
}

describe("Discover v3 lifecycle while the flag is off", () => {
  let root: Root;
  let host: HTMLDivElement;
  let deck: ReturnType<typeof usePairUpCandidates> | null = null;
  let today: ReturnType<typeof usePeopleDiscoverToday> | null = null;

  function Probe() {
    const [filter, setFilter] = useState<{ query: string } | null>(null);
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
    calls.length = 0;
    pending.length = 0;
    resetDiscoverSessionWindowForTests();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  it("does not register a session listener or change v2 requests", async () => {
    expect(PEOPLE_DISCOVER_V3_ENABLED).toBe(false);
    const unsubscribe = subscribeDiscoverSessionWindowForFlag(() => {});
    expect(discoverSessionListenerCount()).toBe(0);
    unsubscribe();

    await act(async () => {
      root.render(createElement(Probe));
    });
    await settle();
    expect(discoverSessionListenerCount()).toBe(0);
    expect(pending.length).toBeGreaterThan(0);
    while (pending.length > 0) {
      await releaseNext("opp-a");
    }
    await settle();

    const discover = calls.filter(
      (call) => call.name === "list_discover_pair_up_candidates"
    );
    expect(discover.length).toBeGreaterThan(0);
    for (const call of discover) {
      expect(Object.prototype.hasOwnProperty.call(call.args, "p_window")).toBe(
        false
      );
    }
    expect(getDiscoverSessionWindowRevision()).toBe(0);

    const before = calls.length;
    let refreshDone: Promise<void> = Promise.resolve();
    act(() => {
      refreshDone = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    while (pending.length > 0) await releaseNext("opp-b");
    await act(async () => {
      await refreshDone;
    });
    const refreshCalls = calls.slice(before);
    expect(
      refreshCalls.some(
        (call) => call.name === "list_discover_pair_up_candidates"
      )
    ).toBe(true);
    for (const call of refreshCalls) {
      expect(Object.prototype.hasOwnProperty.call(call.args, "p_window")).toBe(
        false
      );
    }
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    expect(discoverSessionListenerCount()).toBe(0);
  });

  it("keeps Duo on the existing RPC when refreshed", async () => {
    function Duo() {
      deck = usePairUpCandidates({ kind: "my_plans" });
      return null;
    }
    await act(async () => {
      root.render(createElement(Duo));
    });
    await settle();
    while (pending.length > 0) await releaseNext("duo-a");
    await settle();
    let duoRefresh: Promise<void> = Promise.resolve();
    act(() => {
      duoRefresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    while (pending.length > 0) await releaseNext("duo-b");
    await act(async () => {
      await duoRefresh;
    });
    const duo = calls.filter((call) => call.name === "list_pair_up_candidates");
    expect(duo.length).toBeGreaterThan(0);
    for (const call of duo) {
      expect(Object.prototype.hasOwnProperty.call(call.args, "p_window")).toBe(
        false
      );
    }
    expect(calls.some((call) => call.name === "list_discover_pair_up_candidates")).toBe(
      false
    );
    expect(getDiscoverSessionWindowRevision()).toBe(0);
  });

  it("does not fetch or rotate while People is hidden", async () => {
    peopleActive = false;
    await act(async () => {
      root.render(createElement(Probe));
    });
    await settle();
    expect(pending.length).toBe(0);
    expect(calls.length).toBe(0);
    expect(today?.events.rows).toEqual([]);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
    await act(async () => {
      today?.loadMoreEvents();
    });
    await settle();
    expect(calls.length).toBe(0);
    expect(getDiscoverSessionWindowRevision()).toBe(0);
  });
});
