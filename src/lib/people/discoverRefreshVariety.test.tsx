/**
 * @vitest-environment jsdom
 */
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appendDiscoverPage, usePairUpCandidates } from "../../hooks/usePairUpCandidates";
import type { PairUpCandidate } from "./types";
import { invalidatePairUpDeck } from "../pairUpCache";
import { peopleDiscoverV3EnabledFor } from "../featureFlags";
import { orderDiscoverServerIds } from "./discoverWindowContract";
import {
  discoverWindowFromUserId,
  resetDiscoverSessionWindowForTests,
} from "./discoverWindowContract";
import {
  clearDiscoverRefreshPresentation,
  completeDiscoverRefreshPresentationCycle,
  DISCOVER_REFRESH_HISTORY_KEYS,
  discoverPageHasReliableSeen,
  discoverRefreshRecentPersonKeys,
  noteDiscoverCardPresented,
  resetDiscoverRefreshPresentationForTests,
  rotateDiscoverRefreshPage,
} from "./discoverRefreshVariety";

const USER = "00000000-0000-4000-8000-0000000000ab";
const USER_B = "11111111-1111-4111-8111-111111111111";

vi.mock("../featureFlags", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../featureFlags")>();
  return { ...actual, PEOPLE_DISCOVER_V3_ENABLED: true };
});

const authTest = vi.hoisted(() => ({
  userId: "00000000-0000-4000-8000-0000000000ab",
  listener: null as
    | ((event: string, session: { user: { id: string } } | null) => void)
    | null,
}));

const calls: { name: string; args: Record<string, unknown> }[] = [];
const pending: Array<{
  name: string;
  args: Record<string, unknown>;
  resolve: (value: { data: unknown; error: null }) => void;
}> = [];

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
  useTabActive: () => true,
}));

type Row = {
  opportunity_id: string;
  profile_id: string;
  creator_id: string;
  is_seen: boolean;
};

function row(id: string, profile: string, seen: boolean): Row {
  return {
    opportunity_id: id,
    profile_id: profile,
    creator_id: `user-${profile}`,
    is_seen: seen,
  };
}

function payload(rows: Row[], cursor: string | null, hasMore: boolean) {
  return {
    data: {
      candidates: rows.map((item) => ({
        ...item,
        source_post_id: `post-${item.opportunity_id}`,
        description: null,
        discoverable_until: "2026-12-01T00:00:00.000Z",
        created_at: "2026-11-01T00:00:00.000Z",
      })),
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

async function release(
  match: (call: { args: Record<string, unknown> }) => boolean,
  rows: Row[],
  cursor: string | null,
  hasMore: boolean
) {
  const index = pending.findIndex(
    (job) => job.name === "list_discover_pair_up_candidates" && match(job)
  );
  if (index < 0) throw new Error("no pending discover page");
  const [job] = pending.splice(index, 1);
  await act(async () => {
    job.resolve(payload(rows, cursor, hasMore));
    await Promise.resolve();
  });
}

describe("discover refresh variety", () => {
  beforeEach(() => {
    resetDiscoverRefreshPresentationForTests();
  });

  it("keeps server order until a presented creator has an alternative", () => {
    const server = [row("a", "pa", false), row("b", "pb", false), row("c", "pc", true)];
    expect(rotateDiscoverRefreshPage(server, [])).toEqual(server);
    noteDiscoverCardPresented(USER, "pa");
    expect(rotateDiscoverRefreshPage(server, discoverRefreshRecentPersonKeys(USER))).toEqual(
      server
    );
    const recent = completeDiscoverRefreshPresentationCycle(USER);
    expect(rotateDiscoverRefreshPage(server, recent).map((item) => item.opportunity_id)).toEqual([
      "b",
      "a",
      "c",
    ]);
  });

  it("moves a creator only within the server seen group", () => {
    const server = [
      row("a", "pa", false),
      row("b", "pb", false),
      row("c", "pc", true),
      row("d", "pa", true),
    ];
    noteDiscoverCardPresented(USER, "pa");
    const recent = completeDiscoverRefreshPresentationCycle(USER);
    expect(rotateDiscoverRefreshPage(server, recent).map((item) => item.opportunity_id)).toEqual([
      "b",
      "a",
      "c",
      "d",
    ]);
  });

  it("shares one history key across that creator's cards", () => {
    noteDiscoverCardPresented(USER, "pa");
    noteDiscoverCardPresented(USER, "pa");
    const recent = completeDiscoverRefreshPresentationCycle(USER);
    expect(recent).toEqual(["pa"]);
  });

  it("leaves the order unchanged when every creator was presented", () => {
    const server = [row("a", "pa", false), row("b", "pb", false)];
    expect(rotateDiscoverRefreshPage(server, ["pa", "pb"])).toEqual(server);
  });

  it("does not treat an unknown seen flag as unseen", () => {
    const server = [
      { ...row("a", "pa", true), is_seen: null as boolean | null },
      row("b", "pb", false),
    ];
    expect(discoverPageHasReliableSeen(server)).toBe(false);
    expect(rotateDiscoverRefreshPage(server, ["pb"])).toEqual(server);
  });

  it("expires history after three newer cycles and caps distinct keys", () => {
    noteDiscoverCardPresented(USER, "old");
    completeDiscoverRefreshPresentationCycle(USER);
    for (const key of ["b", "c", "d"]) {
      noteDiscoverCardPresented(USER, key);
      completeDiscoverRefreshPresentationCycle(USER);
    }
    expect(discoverRefreshRecentPersonKeys(USER)).toEqual(["b", "c", "d"]);

    resetDiscoverRefreshPresentationForTests();
    for (let i = 0; i < DISCOVER_REFRESH_HISTORY_KEYS + 4; i += 1) {
      noteDiscoverCardPresented(USER, `p${i}`);
    }
    completeDiscoverRefreshPresentationCycle(USER);
    const kept = discoverRefreshRecentPersonKeys(USER);
    expect(kept).toHaveLength(DISCOVER_REFRESH_HISTORY_KEYS);
    expect(kept[0]).toBe("p4");
    expect(kept[kept.length - 1]).toBe(`p${DISCOVER_REFRESH_HISTORY_KEYS + 3}`);
  });

  it("clears history when the account changes", () => {
    noteDiscoverCardPresented(USER, "pa");
    completeDiscoverRefreshPresentationCycle(USER);
    clearDiscoverRefreshPresentation(USER);
    expect(discoverRefreshRecentPersonKeys(USER)).toEqual([]);
    noteDiscoverCardPresented(USER_B, "pb");
    expect(discoverRefreshRecentPersonKeys(USER)).toEqual([]);
  });

  it("appends the next server page without dropping or repeating the rotated page", () => {
    const pageZero = rotateDiscoverRefreshPage(
      [row("a", "pa", false), row("b", "pb", false), row("c", "pc", true)],
      ["pa"]
    );
    const cursor = "server-cursor";
    const next = appendDiscoverPage(pageZero as PairUpCandidate[], [
      row("b", "pb", false),
      row("d", "pd", false),
    ] as PairUpCandidate[]);
    const ordered = orderDiscoverServerIds({
      eligibleOrdered: next.map((item) => item.opportunity_id),
      previousActive: pageZero.map((item) => item.opportunity_id),
      currentId: pageZero[0]?.opportunity_id ?? null,
    });
    expect(pageZero.map((item) => item.opportunity_id)).toEqual(["b", "a", "c"]);
    expect(ordered).toEqual(["b", "a", "c", "d"]);
    expect(new Set(ordered).size).toBe(ordered.length);
    expect(cursor).toBe("server-cursor");
  });
});

describe("explicit Discover refresh in the deck hook", () => {
  let root: Root;
  let host: HTMLDivElement;
  let deck: ReturnType<typeof usePairUpCandidates> | null = null;

  function Deck(props: { filter?: { query: string } | null }) {
    const [filter, setFilter] = useState(props.filter ?? null);
    deck = usePairUpCandidates({ kind: "discover", filter });
    return createElement("button", {
      type: "button",
      onClick: () => setFilter({ query: "ada" }),
    });
  }

  beforeEach(() => {
    authTest.userId = USER;
    calls.length = 0;
    pending.length = 0;
    resetDiscoverRefreshPresentationForTests();
    resetDiscoverSessionWindowForTests();
    invalidatePairUpDeck();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
    deck = null;
  });

  const server = [row("a", "pa", false), row("b", "pb", false), row("c", "pc", true)];

  async function loadInitial() {
    await act(async () => {
      root.render(createElement(Deck, {}));
    });
    await settle();
    const window = discoverWindowFromUserId(USER);
    await release(
      (call) => call.args.p_window === window && call.args.p_cursor == null,
      server,
      "cursor-0",
      true
    );
    await settle();
  }

  it("uses server order on the initial load and rotates only an explicit refresh", async () => {
    await loadInitial();
    expect(deck?.candidates.map((item) => item.opportunity_id)).toEqual(["a", "b", "c"]);

    noteDiscoverCardPresented(USER, "pa");
    let refresh: Promise<void> = Promise.resolve();
    act(() => {
      refresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const next = (discoverWindowFromUserId(USER) + 1) % 8;
    await release(
      (call) => call.args.p_window === next && call.args.p_cursor == null,
      server,
      "cursor-1",
      true
    );
    await act(async () => {
      await refresh;
    });
    await settle();
    expect(deck?.candidates.map((item) => item.opportunity_id)).toEqual(["b", "a", "c"]);
  });

  it("does not rotate a filter change or a stale refresh", async () => {
    await loadInitial();
    noteDiscoverCardPresented(USER, "pa");
    const button = host.querySelector("button");
    await act(async () => {
      button?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    await settle();
    await release(
      (call) => call.args.p_query === "ada",
      server,
      "cursor-filter",
      false
    );
    await settle();
    expect(deck?.candidates.map((item) => item.opportunity_id)).toEqual(["a", "b", "c"]);

    let first: Promise<void> = Promise.resolve();
    let second: Promise<void> = Promise.resolve();
    act(() => {
      first = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    act(() => {
      second = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const stale = pending.find((job) => job.args.p_cursor == null);
    const staleWindow = stale?.args.p_window;
    await release(
      (call) => call.args.p_window === staleWindow && call.args.p_cursor == null,
      [row("a", "pa", false), row("z", "pz", false)],
      "cursor-stale",
      false
    );
    await act(async () => {
      await first;
    });
    await settle();
    expect(deck?.candidates.map((item) => item.opportunity_id)).not.toContain("z");
    const live = pending.find((job) => job.args.p_cursor == null);
    await release(
      (call) => call.args.p_window === live?.args.p_window && call.args.p_cursor == null,
      server,
      "cursor-live",
      true
    );
    await act(async () => {
      await second;
    });
    await settle();
    expect(deck?.candidates.map((item) => item.opportunity_id)).toEqual(["b", "a", "c"]);
    expect(calls.some((call) => call.args.p_cursor === "cursor-stale")).toBe(false);
  });

  it("appends the following page in server order and clears history on account change", async () => {
    await loadInitial();
    noteDiscoverCardPresented(USER, "pa");
    let refresh: Promise<void> = Promise.resolve();
    act(() => {
      refresh = deck?.hardRefresh() ?? Promise.resolve();
    });
    await settle();
    const next = (discoverWindowFromUserId(USER) + 1) % 8;
    await release(
      (call) => call.args.p_window === next && call.args.p_cursor == null,
      server,
      "cursor-1",
      true
    );
    await act(async () => {
      await refresh;
    });
    await settle();
    let more: Promise<void> = Promise.resolve();
    act(() => {
      more = deck?.loadMore() ?? Promise.resolve();
    });
    await settle();
    await release(
      (call) => call.args.p_cursor === "cursor-1",
      [row("b", "pb", false), row("d", "pd", false)],
      "cursor-2",
      false
    );
    await act(async () => {
      await more;
    });
    await settle();
    expect(deck?.candidates.map((item) => item.opportunity_id)).toEqual(["b", "a", "c", "d"]);
    expect(calls.some((call) => call.args.p_cursor === "cursor-1")).toBe(true);

    authTest.userId = USER_B;
    await act(async () => {
      authTest.listener?.("SIGNED_IN", { user: { id: USER_B } });
    });
    await settle();
    expect(discoverRefreshRecentPersonKeys(USER)).toEqual([]);
  });
});

describe("refresh variety stays inside Discover v3", () => {
  const read = (path: string) =>
    readFileSync(resolve(process.cwd(), "src", path), "utf8");

  it("leaves v2, Today, Duo, Plans, Group Up, and production off", () => {
    const hook = read("hooks/usePairUpCandidates.ts");
    const refreshStart = hook.indexOf("const hardRefresh = useCallback");
    const refresh = hook.slice(refreshStart, hook.indexOf("useEffect", refreshStart));
    expect(refresh).toContain("rotateDiscoverExplicitRefreshPage");
    expect(refresh).toContain("PEOPLE_DISCOVER_V3_ENABLED");
    expect(refresh).toContain('kindRef.current === PAIR_UP_DECK_KIND_DISCOVER');
    const overlay = read("pages/people/MatchDeckOverlay.tsx");
    const visible = overlay.slice(
      overlay.indexOf("const handleFeedRowVisible"),
      overlay.indexOf("const discoverAppearancesFreezeRef")
    );
    expect(visible).toContain('contentScope === "discover"');
    expect(visible).toContain("noteDiscoverCardPresented");
    expect(visible).toContain("pairUpPersonKey(row)");
    expect(read("components/people/PeopleFeedList.tsx")).toContain(
      "entry.intersectionRatio < 0.55"
    );
    expect(read("lib/people/peopleDiscoverToday.ts")).not.toContain(
      "discoverRefreshVariety"
    );
    expect(read("pages/people/OpenPlanDeckBody.tsx")).not.toContain(
      "discoverRefreshVariety"
    );
    expect(read("pages/people/GroupUpDeckBody.tsx")).not.toContain(
      "discoverRefreshVariety"
    );
    expect(
      peopleDiscoverV3EnabledFor({
        dev: false,
        mode: "production",
        localOptIn: "1",
      })
    ).toBe(false);
    expect(
      peopleDiscoverV3EnabledFor({
        dev: true,
        mode: "test",
        localOptIn: "1",
      })
    ).toBe(false);
  });
});
