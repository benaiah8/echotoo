/**
 * @vitest-environment jsdom
 * DEV visual feed monitor — status derivation + subscription + wiring.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  deriveEchoFeedLifecycleStatus,
  getEchoFeedDebugBundle,
  installEchoFeedDebug,
  registerEchoFeedDebug,
  echoDebugNote,
  subscribeEchoFeedDebug,
  type EchoFeedDebugSnapshot,
} from "./echoFeedDebug";

function baseSnap(
  over: Partial<EchoFeedDebugSnapshot> = {}
): EchoFeedDebugSnapshot {
  return {
    feedId: "pf-1",
    tabId: "home",
    surface: "home",
    visible: true,
    active: true,
    filter: { surface: "home", dateMode: "today" },
    hasMore: true,
    offset: 15,
    loadGeneration: 2,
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
    lastObserverEventAt: 1,
    lastRearmAt: 1,
    footer: "none",
    bottomDistancePx: 800,
    lastPageConsumedOffset: 15,
    lastPageDeliveredCount: 15,
    lastBackendCount: 231,
    lastBackendCountAuthoritative: true,
    itemsLength: 15,
    ...over,
  };
}

describe("echoFeedDebug panel status derivation", () => {
  beforeEach(() => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    installEchoFeedDebug();
  });
  afterEach(() => {
    __resetEchoFeedDebugForTests();
  });

  it("1. distinguishes LOADING vs REQUEST_QUEUED vs READY", () => {
    expect(
      deriveEchoFeedLifecycleStatus(baseSnap({ isLoadingMore: true }), {
        requestManager: { executingCount: 1, queued: { high: 0, medium: 0, low: 0 } },
        feedRpcInFlightCount: 0,
      }).status
    ).toBe("LOADING");

    expect(
      deriveEchoFeedLifecycleStatus(baseSnap(), {
        requestManager: {
          executingCount: 0,
          queued: { high: 0, medium: 2, low: 0 },
        },
        feedRpcInFlightCount: 0,
      }).status
    ).toBe("REQUEST_QUEUED");

    expect(
      deriveEchoFeedLifecycleStatus(baseSnap(), {
        requestManager: {
          executingCount: 0,
          queued: { high: 0, medium: 0, low: 0 },
        },
        feedRpcInFlightCount: 0,
      }).status
    ).toBe("READY");
  });

  it("2. POTENTIALLY_STALLED when expecting without request ownership", () => {
    const r = deriveEchoFeedLifecycleStatus(
      baseSnap({
        expectingPage: true,
        observerAttached: false,
        sentinelNearEnd: true,
        footer: "expecting",
      }),
      {
        requestManager: {
          executingCount: 0,
          queued: { high: 0, medium: 0, low: 0 },
        },
        feedRpcInFlightCount: 0,
      }
    );
    expect(r.status).toBe("POTENTIALLY_STALLED");
    expect(r.evidence.some((e) => e.includes("expectingPage"))).toBe(true);
  });

  it("3. EXHAUSTED when hasMore false", () => {
    expect(
      deriveEchoFeedLifecycleStatus(baseSnap({ hasMore: false }), {
        requestManager: { executingCount: 0 },
        feedRpcInFlightCount: 0,
      }).status
    ).toBe("EXHAUSTED");
  });

  it("4. subscription coalesces and unsubscribes", async () => {
    const spy = vi.fn();
    const unsub = subscribeEchoFeedDebug(spy);
    echoDebugNote("page_accepted", { delivered: 1 });
    echoDebugNote("footer_changed", { to: "none" });
    await new Promise((r) => setTimeout(r, 180));
    expect(spy.mock.calls.length).toBeGreaterThanOrEqual(1);
    expect(spy.mock.calls.length).toBeLessThanOrEqual(3);
    unsub();
    const calls = spy.mock.calls.length;
    echoDebugNote("exhaustion", { count: 0 });
    await new Promise((r) => setTimeout(r, 180));
    expect(spy.mock.calls.length).toBe(calls);
  });

  it("5. bundle is sanitized and includes active feed when registered", () => {
    registerEchoFeedDebug({
      id: "pf-home",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () => {
        const { active: _a, filter: _f, ...rest } = baseSnap({
          feedId: "pf-home",
        });
        return rest;
      },
    });
    const bundle = getEchoFeedDebugBundle(10);
    expect(bundle.active?.feedId).toBe("pf-home");
    expect(bundle.status).toBeTruthy();
    expect(JSON.stringify(bundle)).not.toMatch(/eyJ|access_token|password/i);
  });

  it("6. production gate: panel wiring is DEV-only; UI requires DBG_FEED_PANEL", () => {
    const app = readFileSync(join(process.cwd(), "src/App.tsx"), "utf8");
    const panel = readFileSync(
      join(process.cwd(), "src/components/dev/EchoFeedDebugPanel.tsx"),
      "utf8"
    );
    expect(app).toContain("EchoFeedDebugPanel");
    expect(app).toContain("import.meta.env.DEV");
    expect(panel).toContain('PANEL_FLAG = "DBG_FEED_PANEL"');
    expect(panel).toContain("readPanelFlagEnabled");
    expect(panel).toContain("if (!IS_DEV || !panelEnabled) return null");
  });

  it("6b. Phase 3A: collapsed panel uses light status; expanded uses full refresh", () => {
    const panel = readFileSync(
      join(process.cwd(), "src/components/dev/EchoFeedDebugPanel.tsx"),
      "utf8"
    );
    expect(panel).toContain("getEchoFeedDebugStatusLight");
    expect(panel).toContain("refreshLight");
    expect(panel).toContain("expandedRef.current");
    const subAt = panel.indexOf("subscribeEchoFeedDebug(() => {");
    expect(subAt).toBeGreaterThan(-1);
    const subBlock = panel.slice(subAt, subAt + 280);
    expect(subBlock).toContain("if (expandedRef.current)");
    expect(subBlock).toContain("refreshLight()");
  });

  it("7. console API exposes bundle()", () => {
    expect(typeof window.__echoDebug?.bundle).toBe("function");
    const b = window.__echoDebug!.bundle();
    expect(b).toHaveProperty("status");
    expect(b).toHaveProperty("events");
  });

  it("8. P0 sentinel attach event type is wired in ProgressiveFeed", () => {
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    expect(feed).toContain('echoDebugNote("sentinel_attached"');
    expect(feed).toContain("bindSentinelNode");
    expect(feed).toContain("sentinelEpoch");
  });
});
