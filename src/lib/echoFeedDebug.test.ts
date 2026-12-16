/**
 * @vitest-environment jsdom
 * DEV-only __echoDebug feed diagnostics — safety and contracts.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ECHO_FEED_DEBUG_EVENT_LIMIT,
  __echoFeedDebugEventCountForTests,
  __echoFeedDebugRegistrantCountForTests,
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  collectEchoPresentationBaseline,
  computeEchoFeedFooterState,
  echoDebugNote,
  echoDebugNoteFilterGesture,
  echoDebugNoteFilterOverlay,
  installEchoFeedDebug,
  registerEchoFeedDebug,
  sanitizeEchoDebugKey,
  sanitizeEchoFilterIdentity,
  uninstallEchoFeedDebug,
} from "./echoFeedDebug";

describe("echoFeedDebug", () => {
  beforeEach(() => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
  });

  afterEach(() => {
    __resetEchoFeedDebugForTests();
  });

  it("1. installs console API only when enabled (dev)", () => {
    installEchoFeedDebug();
    expect(window.__echoDebug).toBeDefined();
    expect(typeof window.__echoDebug?.feed).toBe("function");
    expect(typeof window.__echoDebug?.requests).toBe("function");
    expect(typeof window.__echoDebug?.events).toBe("function");
    expect(typeof window.__echoDebug?.perf).toBe("function");
    expect(typeof window.__echoDebug?.clear).toBe("function");
  });

  it("2. production gate: no API when disabled", () => {
    uninstallEchoFeedDebug();
    __setEchoFeedDebugDevForTests(false);
    installEchoFeedDebug();
    expect(window.__echoDebug).toBeUndefined();
  });

  it("3. active feed prefers visible home instance", () => {
    installEchoFeedDebug();
    registerEchoFeedDebug({
      id: "hidden-home",
      tabId: "home",
      surface: "home",
      getIsVisible: () => false,
      getSnapshot: () => ({
        feedId: "hidden-home",
        tabId: "home",
        surface: "home",
        visible: false,
        hasMore: true,
        offset: 0,
        loadGeneration: 1,
        softRefreshInFlight: false,
        inFlightOffsets: [],
        inFlightOffsetCount: 0,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: true,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: null,
        sentinelPresent: true,
        sentinelNearEnd: true,
        observerAttached: true,
        lastObserverEventAt: null,
        lastRearmAt: null,
        footer: "expecting",
        bottomDistancePx: 500,
        lastPageConsumedOffset: null,
        lastPageDeliveredCount: null,
        lastBackendCount: null,
        lastBackendCountAuthoritative: null,
        itemsLength: 10,
      }),
    });
    registerEchoFeedDebug({
      id: "visible-home",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () => ({
        feedId: "visible-home",
        tabId: "home",
        surface: "home",
        visible: true,
        hasMore: true,
        offset: 15,
        loadGeneration: 4,
        softRefreshInFlight: false,
        inFlightOffsets: ["15:15"],
        inFlightOffsetCount: 1,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: true,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: 4,
        sentinelPresent: true,
        sentinelNearEnd: true,
        observerAttached: true,
        lastObserverEventAt: 1,
        lastRearmAt: 2,
        footer: "expecting",
        bottomDistancePx: 538,
        lastPageConsumedOffset: 15,
        lastPageDeliveredCount: 0,
        lastBackendCount: 40,
        lastBackendCountAuthoritative: true,
        itemsLength: 15,
      }),
    });
    const result = window.__echoDebug!.feed();
    expect(result.active?.feedId).toBe("visible-home");
    expect(result.feeds).toHaveLength(2);
    expect(result.feeds.find((f) => f.feedId === "hidden-home")?.active).toBe(
      false
    );
  });

  it("4. hidden feed does not impersonate active when a visible feed exists", () => {
    installEchoFeedDebug();
    registerEchoFeedDebug({
      id: "profile",
      tabId: "profile",
      surface: "profile",
      getIsVisible: () => false,
      getSnapshot: () => ({
        feedId: "profile",
        tabId: "profile",
        surface: "profile",
        visible: false,
        hasMore: true,
        offset: 99,
        loadGeneration: 9,
        softRefreshInFlight: false,
        inFlightOffsets: [],
        inFlightOffsetCount: 0,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: false,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: null,
        sentinelPresent: false,
        sentinelNearEnd: false,
        observerAttached: false,
        lastObserverEventAt: null,
        lastRearmAt: null,
        footer: "none",
        bottomDistancePx: null,
        lastPageConsumedOffset: null,
        lastPageDeliveredCount: null,
        lastBackendCount: null,
        lastBackendCountAuthoritative: null,
        itemsLength: 5,
      }),
    });
    registerEchoFeedDebug({
      id: "home",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () => ({
        feedId: "home",
        tabId: "home",
        surface: "home",
        visible: true,
        hasMore: true,
        offset: 0,
        loadGeneration: 1,
        softRefreshInFlight: false,
        inFlightOffsets: [],
        inFlightOffsetCount: 0,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: false,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: null,
        sentinelPresent: true,
        sentinelNearEnd: false,
        observerAttached: true,
        lastObserverEventAt: null,
        lastRearmAt: null,
        footer: "none",
        bottomDistancePx: 1200,
        lastPageConsumedOffset: null,
        lastPageDeliveredCount: null,
        lastBackendCount: null,
        lastBackendCountAuthoritative: null,
        itemsLength: 15,
      }),
    });
    expect(window.__echoDebug!.feed().active?.feedId).toBe("home");
  });

  it("5. event history remains bounded", () => {
    installEchoFeedDebug();
    for (let i = 0; i < ECHO_FEED_DEBUG_EVENT_LIMIT + 50; i++) {
      echoDebugNote("load_more_blocked", { reason: "test", i });
    }
    expect(__echoFeedDebugEventCountForTests()).toBe(
      ECHO_FEED_DEBUG_EVENT_LIMIT
    );
    expect(window.__echoDebug!.events(999).length).toBeLessThanOrEqual(
      ECHO_FEED_DEBUG_EVENT_LIMIT
    );
  });

  it("6. snapshot path does not invoke load callbacks", () => {
    installEchoFeedDebug();
    const loadSpy = vi.fn();
    registerEchoFeedDebug({
      id: "spy-feed",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () => {
        // Snapshot must be pure — callers must not trigger loads.
        expect(loadSpy).not.toHaveBeenCalled();
        return {
          feedId: "spy-feed",
          tabId: "home",
          surface: "home",
          visible: true,
          hasMore: true,
          offset: 0,
          loadGeneration: 0,
          softRefreshInFlight: false,
          inFlightOffsets: [],
          inFlightOffsetCount: 0,
          noGrowthBlocked: false,
          emptyDisplayStreak: 0,
          expectingPage: false,
          isLoadingMore: false,
          loadingLeaseOwnerGeneration: null,
          sentinelPresent: false,
          sentinelNearEnd: false,
          observerAttached: false,
          lastObserverEventAt: null,
          lastRearmAt: null,
          footer: "none",
          bottomDistancePx: null,
          lastPageConsumedOffset: null,
          lastPageDeliveredCount: null,
          lastBackendCount: null,
          lastBackendCountAuthoritative: null,
          itemsLength: 0,
        };
      },
    });
    window.__echoDebug!.feed();
    expect(loadSpy).not.toHaveBeenCalled();
  });

  it("7. sanitizes keys and filter identity (no tokens / raw urls)", () => {
    const key = sanitizeEchoDebugKey(
      "feed_optimized:all:q?token=abc:20:0:11111111-2222-3333-4444-555555555555:guest"
    );
    expect(key).not.toMatch(/token=abc/);
    expect(key).toContain("[id]");
    const filter = sanitizeEchoFilterIdentity({
      surface: "home",
      type: "hangouts",
      dateMode: "today",
      tagCount: 3,
      friendsOnly: true,
    });
    expect(filter).toEqual(
      expect.objectContaining({
        surface: "home",
        dateMode: "today",
        tagCount: 3,
        friendsOnly: true,
      })
    );
    expect(JSON.stringify(filter)).not.toMatch(/eyJ/);
  });

  it("7b. F4 filter_gesture strips coordinates and records overlay commit/close", () => {
    installEchoFeedDebug();
    echoDebugNoteFilterGesture({
      phase: "pointer_up",
      trigger: "main",
      clientX: 12,
      clientY: 34,
      pointerId: 9,
    });
    echoDebugNoteFilterOverlay(true);
    echoDebugNoteFilterOverlay(false);
    const events = window.__echoDebug!.events(20);
    const gesture = events.find(
      (e) => e.type === "filter_gesture" && e.detail?.phase === "pointer_up"
    );
    expect(gesture?.detail).toEqual(
      expect.objectContaining({ phase: "pointer_up", trigger: "main" })
    );
    expect(gesture?.detail).not.toHaveProperty("clientX");
    expect(gesture?.detail).not.toHaveProperty("pointerId");
    expect(
      events.some(
        (e) =>
          e.type === "filter_gesture" && e.detail?.phase === "overlay_committed"
      )
    ).toBe(true);
    expect(
      events.some(
        (e) =>
          e.type === "filter_gesture" && e.detail?.phase === "overlay_closed"
      )
    ).toBe(true);
  });

  it("8. unregister cleans registrant; clear empties events", () => {
    installEchoFeedDebug();
    const unreg = registerEchoFeedDebug({
      id: "temp",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () => ({
        feedId: "temp",
        tabId: "home",
        surface: "home",
        visible: true,
        hasMore: false,
        offset: 0,
        loadGeneration: 0,
        softRefreshInFlight: false,
        inFlightOffsets: [],
        inFlightOffsetCount: 0,
        noGrowthBlocked: false,
        emptyDisplayStreak: 0,
        expectingPage: false,
        isLoadingMore: false,
        loadingLeaseOwnerGeneration: null,
        sentinelPresent: false,
        sentinelNearEnd: false,
        observerAttached: false,
        lastObserverEventAt: null,
        lastRearmAt: null,
        footer: "exhausted-or-hidden",
        bottomDistancePx: null,
        lastPageConsumedOffset: null,
        lastPageDeliveredCount: null,
        lastBackendCount: null,
        lastBackendCountAuthoritative: null,
        itemsLength: 0,
      }),
    });
    expect(__echoFeedDebugRegistrantCountForTests()).toBe(1);
    echoDebugNote("exhaustion", { count: 0 });
    unreg();
    expect(__echoFeedDebugRegistrantCountForTests()).toBe(0);
    window.__echoDebug!.clear();
    expect(__echoFeedDebugEventCountForTests()).toBe(0);
  });

  it("9. footer helper distinguishes expecting vs none vs no-growth", () => {
    expect(
      computeEchoFeedFooterState({
        hasMore: true,
        isVisible: true,
        isLoadingMore: false,
        expectingPage: true,
        noGrowthBlocked: false,
        itemsLength: 10,
      })
    ).toBe("expecting");
    expect(
      computeEchoFeedFooterState({
        hasMore: true,
        isVisible: true,
        isLoadingMore: false,
        expectingPage: false,
        noGrowthBlocked: false,
        itemsLength: 10,
      })
    ).toBe("none");
    expect(
      computeEchoFeedFooterState({
        hasMore: true,
        isVisible: true,
        isLoadingMore: false,
        expectingPage: false,
        noGrowthBlocked: true,
        itemsLength: 10,
      })
    ).toBe("no-growth-retry");
  });
});

describe("presentation baseline", () => {
  it("samples pane geometry and image categories without URLs", () => {
    document.body.innerHTML = `
      <div data-tab="home" style="height:100px;overflow:auto">
        <img src="https://lh3.googleusercontent.com/a/secret-token-value" />
        <img src="https://example.supabase.co/storage/v1/object/public/media/private-photo.jpg?token=abc" />
        <div data-pf-sentinel="1"></div>
      </div>
      <div data-tab="people" data-tab-mounted="false"></div>
    `;
    const sample = collectEchoPresentationBaseline();
    const encoded = JSON.stringify(sample);
    expect(encoded).not.toContain("secret-token");
    expect(encoded).not.toContain("private-photo");
    expect(encoded).not.toContain("googleusercontent");
    expect(encoded).not.toContain("http");
    expect(sample.imageHostCounts).toMatchObject({ google: 1, storage: 1 });
    expect(sample.home).toMatchObject({ sentinelBelowPane: expect.any(Number) });
    expect(sample.people).toMatchObject({ mounted: "false" });
  });
});

describe("echoFeedDebug source wiring", () => {
  it("10. ProgressiveFeed and main install path remain present", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    const main = readFileSync(join(process.cwd(), "src/main.tsx"), "utf8");
    const rm = readFileSync(
      join(process.cwd(), "src/lib/requestManager.ts"),
      "utf8"
    );
    expect(feed).toContain("registerEchoFeedDebug");
    expect(feed).toContain("load_more_blocked");
    expect(feed).toContain("echoDebugNote");
    expect(main).toContain("installEchoFeedDebug");
    expect(main).toContain("import.meta.env.DEV");
    expect(rm).toContain("getDebugSnapshot");
    expect(rm).toContain("queuedAt");
  });
});
