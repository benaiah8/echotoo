/**
 * Home Posts (Places) selection: chip click, reducer, RPC identity, cache identity,
 * and rejection of a superseded Events response.
 *
 * @vitest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HomeTopBar from "../components/HomeTopBar";
import { buildPublicFeedOptimizedDedupeKey } from "../api/queries/getPublicFeed";
import { dataCache } from "./dataCache";
import { loadGenerationStillOwns } from "./homeFeedRecovery";
import {
  applyHomeFilterTransition,
  buildHomeVerticalFilterContext,
  buildHomeVerticalFirstPageFeedKeyOptions,
  buildVerticalLoadFeedOptions,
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

const ADDIS_TUESDAY = new Date("2026-09-08T09:00:00.000Z");

function homePageTypeAction(target: "hangouts" | "experiences") {
  return target === "hangouts"
    ? ({ type: "toggleEvents" } as const)
    : ({ type: "togglePlaces" } as const);
}

function mount(node: ReactNode): { root: Root; host: HTMLDivElement } {
  const host = document.createElement("div");
  document.body.appendChild(host);
  const root = createRoot(host);
  act(() => {
    root.render(node);
  });
  return { root, host };
}

function clickButton(root: ParentNode, label: string, overlay = false): void {
  const scope = overlay
    ? root.querySelector("[data-home-filters-overlay]")
    : root;
  const button = Array.from(scope?.querySelectorAll("button") ?? []).find(
    (node) => node.textContent?.trim() === label,
  );
  expect(button).toBeTruthy();
  act(() => {
    button!.click();
  });
}

function barProps(
  state: HomeFilterState,
  onToggleTypeFilter: (target: "hangouts" | "experiences") => void,
  filtersOpen: boolean,
) {
  return {
    isHidden: false,
    atTop: true,
    onToggleFilters: vi.fn(),
    onCloseFilters: vi.fn(),
    onLogoClick: vi.fn(),
    onSearch: vi.fn(),
    search: "",
    searchMode: "posts" as const,
    onSearchModeChange: vi.fn(),
    showSearchKindToggle: false,
    homePostSearchActive: false,
    searchFieldPlaceholder: "Search",
    hasActiveFilters: state.viewMode !== "all" || state.dateFilter !== "none",
    filtersOpen,
    viewMode: state.viewMode,
    dateFilter: state.dateFilter,
    customOccursOn: state.customOccursOn,
    onToggleDateFilter: vi.fn(),
    onSelectCustomDate: vi.fn(),
    onToggleCustomDate: vi.fn(),
    onToggleTypeFilter,
    friendsFilter: state.friendsFilter,
    onToggleFriends: vi.fn(),
    onClearAllFilters: vi.fn(),
  };
}

describe("Home Posts filter selection", () => {
  const mounted: Array<{ root: Root; host: HTMLDivElement }> = [];

  beforeEach(() => {
    (
      globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
    ).IS_REACT_ACT_ENVIRONMENT = true;
  });

  afterEach(() => {
    for (const entry of mounted.splice(0)) {
      act(() => {
        entry.root.unmount();
      });
      entry.host.remove();
    }
  });

  it("Posts click from an Events date selects experiences and a distinct feed request", () => {
    const targets: Array<"hangouts" | "experiences"> = [];
    const eventsState: HomeFilterState = {
      dateFilter: "today",
      customOccursOn: null,
      viewMode: "hangouts",
      friendsFilter: false,
    };
    const view = mount(
      createElement(
        HomeTopBar,
        barProps(eventsState, (target) => targets.push(target), true),
      ),
    );
    mounted.push(view);

    clickButton(document.body, "Posts");
    clickButton(document.body, "Posts", true);
    expect(targets).toEqual(["experiences", "experiences"]);
    const homePage = readFileSync(
      join(process.cwd(), "src/pages/HomePage.tsx"),
      "utf8",
    );
    expect(homePage).toContain(
      'target === "hangouts" ? { type: "toggleEvents" } : { type: "togglePlaces" }',
    );

    const postsState = applyHomeFilterTransition(
      eventsState,
      homePageTypeAction(targets[0]),
    );
    expect(postsState).toEqual({
      dateFilter: "none",
      customOccursOn: null,
      viewMode: "experiences",
      friendsFilter: false,
    });

    const eventsCtx = buildHomeVerticalFilterContext({
      ...eventsState,
      selectedTags: [],
      viewerProfileId: "viewer-1",
    });
    const postsCtx = buildHomeVerticalFilterContext({
      ...postsState,
      selectedTags: [],
      viewerProfileId: "viewer-1",
    });
    const eventsOptions = buildVerticalLoadFeedOptions(
      eventsCtx,
      { offset: 0, limit: 15 },
      ADDIS_TUESDAY,
    );
    const postsOptions = buildVerticalLoadFeedOptions(
      postsCtx,
      { offset: 0, limit: 15 },
      ADDIS_TUESDAY,
    );
    expect(eventsOptions.type).toBe("hangout");
    expect(postsOptions.type).toBe("experience");
    expect(postsOptions.occursOn).toBeNull();
    expect(postsOptions.occursFrom).toBeNull();
    expect(postsOptions.occursTo).toBeNull();

    const eventsRequest = buildPublicFeedOptimizedDedupeKey(eventsOptions);
    const postsRequest = buildPublicFeedOptimizedDedupeKey(postsOptions);
    expect(postsRequest).not.toBe(eventsRequest);
    expect(postsRequest).toContain("experience");
    expect(eventsRequest).toContain("hangout");

    const eventsCache = dataCache.generateFeedKey(
      buildHomeVerticalFirstPageFeedKeyOptions(eventsCtx, ADDIS_TUESDAY),
    );
    const postsCache = dataCache.generateFeedKey(
      buildHomeVerticalFirstPageFeedKeyOptions(postsCtx, ADDIS_TUESDAY),
    );
    expect(postsCache).not.toBe(eventsCache);
    expect(postsCache).toContain("experience");

    const eventsPage = [
      { id: "event-1", type: "hangout" as const },
      { id: "event-2", type: "hangout" as const },
    ];
    const postsPage = [
      { id: "post-1", type: "experience" as const },
      { id: "post-2", type: "experience" as const },
    ];
    const eventsGeneration = 1;
    const postsGeneration = 2;
    const accepted = loadGenerationStillOwns(
      eventsGeneration,
      postsGeneration,
      true,
    )
      ? eventsPage
      : loadGenerationStillOwns(postsGeneration, postsGeneration, true)
        ? postsPage
        : [];
    expect(accepted.map((item) => item.type)).toEqual([
      "experience",
      "experience",
    ]);
    expect(accepted.some((item) => item.type === "hangout")).toBe(false);
  });

  it("Events click stays on hangouts and does not reuse the Posts request", () => {
    const targets: Array<"hangouts" | "experiences"> = [];
    const allState: HomeFilterState = {
      dateFilter: "none",
      customOccursOn: null,
      viewMode: "all",
      friendsFilter: false,
    };
    const view = mount(
      createElement(
        HomeTopBar,
        barProps(allState, (target) => targets.push(target), false),
      ),
    );
    mounted.push(view);
    clickButton(view.host, "Events");
    expect(targets).toEqual(["hangouts"]);

    const next = applyHomeFilterTransition(
      allState,
      homePageTypeAction("hangouts"),
    );
    expect(next.viewMode).toBe("hangouts");
    const options = buildVerticalLoadFeedOptions(
      buildHomeVerticalFilterContext({
        ...next,
        selectedTags: [],
        viewerProfileId: null,
      }),
      { offset: 0, limit: 15 },
      ADDIS_TUESDAY,
    );
    expect(options.type).toBe("hangout");
  });
});
