/**
 * @vitest-environment jsdom
 *
 * Group New rebuilds its date window every parent render. That used to change
 * the join callback, re-fire the shell-action effect, and set parent state
 * until React hit its update limit.
 */
import { act, useCallback, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import GroupUpDeckBody from "../../pages/people/GroupUpDeckBody";
import { emptyGroupUpDeckScopeSnapshot } from "../matchDeckSession";
import type { UseGroupUpCandidatesResult } from "../../hooks/useGroupUpCandidates";
import type { GroupUpCandidate } from "../people/types";

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = NoopObserver as unknown as typeof ResizeObserver;
globalThis.IntersectionObserver = NoopObserver as unknown as typeof IntersectionObserver;

const store = configureStore({
  reducer: {
    auth: () => ({ user: { id: "user-1" }, loading: false }),
  },
});

const patchScope = vi.fn();
const noop = () => {};

function deckWith(candidates: GroupUpCandidate[]): UseGroupUpCandidatesResult {
  return {
    candidates,
    publishedMediaByPostId: {},
    hasMore: false,
    loading: false,
    isValidating: false,
    error: null,
    hasLoaded: true,
    refresh: vi.fn(async () => {}),
    hardRefresh: vi.fn(async () => {}),
    loadMore: vi.fn(async () => {}),
    patchViewerState: vi.fn(),
    removeCandidate: vi.fn(),
  };
}

const row: GroupUpCandidate = {
  opportunity_id: "opp-1",
  conversation_id: "conv-1",
  source_post_id: "post-1",
  group_title: "Saturday",
  group_description: "Walk",
  occurs_at: "2026-11-21T12:00:00.000Z",
  occurs_time_explicit: true,
  discoverable_until: null,
  created_at: "2026-11-01T00:00:00.000Z",
  source_type: "hangout",
  source_caption: "Park",
  source_selected_dates: ["2026-11-21"],
  source_recurrence_days: null,
  source_is_recurring: false,
  organizer_user_id: "host-1",
  organizer_display_name: "Ada",
  organizer_username: "ada",
  organizer_avatar_url: null,
  organizer_echo_preset: null,
  member_count: 1,
  viewer_state: "none",
  request_id: null,
  source_unavailable: false,
};

function Harness({
  deck,
  browseTab = "new",
  onClear,
}: {
  deck: UseGroupUpCandidatesResult;
  browseTab?: "new" | "yours";
  onClear?: () => void;
}) {
  const [, setTick] = useState(0);
  const onPrimaryActionChange = useCallback(() => {
    actionUpdates += 1;
    setTick((n) => {
      if (n > 20) throw new Error("Group shell action updated in a loop");
      return n + 1;
    });
  }, []);
  const scope = emptyGroupUpDeckScopeSnapshot();
  scope.browseTab = browseTab;
  return (
    <GroupUpDeckBody
      deck={deck}
      scopeSnap={scope}
      patchScope={patchScope}
      onRemoveCandidate={noop}
      onSuspendSession={noop}
      onPrimaryActionChange={onPrimaryActionChange}
      occurrenceWindow={{ occursFrom: "2026-11-21", occursTo: "2026-11-21" }}
      dateFilterActive={browseTab === "new"}
      onClearDateFilter={onClear}
    />
  );
}

let actionUpdates = 0;
let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => {
    root?.unmount();
  });
  host?.remove();
  root = null;
  host = null;
  actionUpdates = 0;
  patchScope.mockClear();
});

async function mount(ui: ReactNode) {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <Provider store={store}>
        <MemoryRouter>{ui}</MemoryRouter>
      </Provider>
    );
  });
}

describe("Group date filter does not loop shell updates", () => {
  it("settles an empty filtered Group New list", async () => {
    const onClear = vi.fn();
    const deck = deckWith([]);
    await mount(<Harness deck={deck} onClear={onClear} />);
    expect(actionUpdates).toBeLessThan(5);
    expect(deck.loadMore).not.toHaveBeenCalled();
    expect(deck.refresh).not.toHaveBeenCalled();
    expect(deck.hardRefresh).not.toHaveBeenCalled();
    expect(host?.querySelector("[data-people-filtered-empty]")).not.toBeNull();
    const clear = host?.querySelector(
      "[data-people-filtered-empty-clear]"
    ) as HTMLButtonElement | null;
    await act(async () => {
      clear?.click();
    });
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(actionUpdates).toBeLessThan(8);
  });

  it("settles a populated filtered Group New list and Group Yours", async () => {
    const populated = deckWith([row]);
    await mount(<Harness deck={populated} />);
    expect(populated.loadMore).not.toHaveBeenCalled();
    expect(populated.refresh).not.toHaveBeenCalled();
    const afterNew = actionUpdates;
    expect(afterNew).toBeGreaterThan(0);
    expect(afterNew).toBeLessThan(5);

    await act(async () => {
      root?.render(
        <Provider store={store}>
          <MemoryRouter>
            <Harness deck={populated} browseTab="yours" />
          </MemoryRouter>
        </Provider>
      );
    });
    expect(actionUpdates).toBeLessThan(10);
    expect(host?.querySelector("[data-people-filtered-empty]")).toBeNull();
  });
});
