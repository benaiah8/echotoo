/**
 * @vitest-environment jsdom
 * Automatic stall incident recording for DEV feed monitor.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  ECHO_FEED_INCIDENT_LIMIT,
  __evaluateEchoFeedIncidentsForTests,
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  __setEchoFeedIncidentConfirmMsForTests,
  __pushEchoFeedIncidentForTests,
  echoDebugNote,
  getEchoFeedDebugBundle,
  getEchoFeedDebugIncidents,
  installEchoFeedDebug,
  registerEchoFeedDebug,
  setEchoRequestDebugProvider,
  type EchoFeedDebugSnapshot,
} from "./echoFeedDebug";

function snap(
  over: Partial<EchoFeedDebugSnapshot> = {}
): Omit<EchoFeedDebugSnapshot, "active" | "filter"> {
  return {
    feedId: "pf-1",
    tabId: "home",
    surface: "home",
    visible: true,
    hasMore: true,
    offset: 15,
    loadGeneration: 3,
    softRefreshInFlight: false,
    inFlightOffsets: [],
    inFlightOffsetCount: 0,
    noGrowthBlocked: false,
    emptyDisplayStreak: 0,
    expectingPage: false,
    isLoadingMore: false,
    loadingLeaseOwnerGeneration: null,
    sentinelPresent: true,
    sentinelNearEnd: true,
    observerAttached: true,
    lastObserverEventAt: 10,
    lastRearmAt: 10,
    footer: "none",
    bottomDistancePx: 40,
    lastPageConsumedOffset: 15,
    lastPageDeliveredCount: 15,
    lastBackendCount: 100,
    lastBackendCountAuthoritative: true,
    itemsLength: 15,
    ...over,
  };
}

function idleRequests() {
  return {
    executingCount: 0,
    maxConcurrent: 5,
    pendingCount: 0,
    queued: { high: 0, medium: 0, low: 0 },
    executingKeys: [],
    pendingKeys: [],
    queuedKeys: [],
    active: [],
    recent: [],
  };
}

async function wait(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

describe("echoFeedDebug automatic incidents", () => {
  beforeEach(() => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    __setEchoFeedIncidentConfirmMsForTests(40);
    setEchoRequestDebugProvider(() => idleRequests());
    installEchoFeedDebug();
  });

  afterEach(() => {
    __resetEchoFeedDebugForTests();
  });

  it("1. brief normal transition does not create a false incident", async () => {
    let phase: "ok" | "flicker" = "flicker";
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        phase === "flicker"
          ? snap({
              expectingPage: true,
              observerAttached: false,
              footer: "expecting",
            })
          : snap({ expectingPage: false, observerAttached: true }),
    });
    __evaluateEchoFeedIncidentsForTests();
    // Recover before confirm window elapses.
    phase = "ok";
    await wait(20);
    __evaluateEchoFeedIncidentsForTests();
    await wait(50);
    __evaluateEchoFeedIncidentsForTests();
    expect(getEchoFeedDebugIncidents()).toHaveLength(0);
  });

  it("2. sustained expecting-with-no-request creates an incident", async () => {
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        snap({
          expectingPage: true,
          observerAttached: true,
          sentinelNearEnd: false,
          footer: "expecting",
        }),
    });
    echoDebugNote("load_more_blocked", { reason: "test" }, "pf-1");
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    expect(getEchoFeedDebugIncidents().length).toBe(1);
    const inc = getEchoFeedDebugIncidents()[0];
    expect(inc.recovered).toBe(false);
    expect(inc.status).toBe("POTENTIALLY_STALLED");
    expect(inc.summary.expectingPage).toBe(true);
    expect(inc.precedingEvents.length).toBeGreaterThan(0);
  });

  it("3. missing observer while hasMore and near-end creates an incident", async () => {
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        snap({
          sentinelNearEnd: true,
          observerAttached: false,
          expectingPage: false,
        }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    const list = getEchoFeedDebugIncidents();
    expect(list.length).toBe(1);
    expect(list[0].evidence.join(" ")).toMatch(/observerAttached=false/);
  });

  it("4. queued request is not mislabeled as an idle stall", async () => {
    setEchoRequestDebugProvider(() => ({
      ...idleRequests(),
      queued: { high: 0, medium: 1, low: 0 },
    }));
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        snap({
          expectingPage: true,
          observerAttached: false,
          footer: "expecting",
        }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    __evaluateEchoFeedIncidentsForTests();
    expect(getEchoFeedDebugIncidents()).toHaveLength(0);
  });

  it("5. recovered incident retains duration and snapshot", async () => {
    let stalled = true;
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        stalled
          ? snap({
              expectingPage: true,
              observerAttached: false,
              footer: "expecting",
            })
          : snap({ expectingPage: false, observerAttached: true }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    expect(getEchoFeedDebugIncidents()[0]?.recovered).toBe(false);
    stalled = false;
    __evaluateEchoFeedIncidentsForTests();
    const inc = getEchoFeedDebugIncidents()[0];
    expect(inc.recovered).toBe(true);
    expect(inc.endedAt).toBeTruthy();
    expect(typeof inc.durationMs).toBe("number");
    expect((inc.durationMs as number) >= 0).toBe(true);
    expect(inc.summary.offset).toBe(15);
  });

  it("6. multiple identical updates do not create duplicate incidents", async () => {
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        snap({
          expectingPage: true,
          observerAttached: false,
          footer: "expecting",
        }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    __evaluateEchoFeedIncidentsForTests();
    __evaluateEchoFeedIncidentsForTests();
    __evaluateEchoFeedIncidentsForTests();
    expect(getEchoFeedDebugIncidents()).toHaveLength(1);
  });

  it("7. incident memory remains bounded", () => {
    for (let i = 0; i < ECHO_FEED_INCIDENT_LIMIT + 5; i++) {
      __pushEchoFeedIncidentForTests({
        fingerprint: `pf-1|seed-${i}`,
        reason: `seeded-stall-${i}`,
        recovered: true,
        durationMs: 10 + i,
      });
    }
    expect(getEchoFeedDebugIncidents().length).toBe(ECHO_FEED_INCIDENT_LIMIT);
    expect(getEchoFeedDebugIncidents()[0].reason).toBe(
      `seeded-stall-${ECHO_FEED_INCIDENT_LIMIT + 4}`
    );
  });

  it("8. hidden/inactive feed does not create false incidents", async () => {
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => false,
      getSnapshot: () =>
        snap({
          visible: false,
          expectingPage: true,
          observerAttached: false,
          footer: "expecting",
        }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    expect(getEchoFeedDebugIncidents()).toHaveLength(0);
  });

  it("9. Copy Snapshot / bundle includes the recorded incident", async () => {
    registerEchoFeedDebug({
      id: "pf-1",
      tabId: "home",
      surface: "home",
      getIsVisible: () => true,
      getSnapshot: () =>
        snap({
          expectingPage: true,
          observerAttached: false,
          footer: "expecting",
        }),
    });
    __evaluateEchoFeedIncidentsForTests();
    await wait(60);
    const bundle = getEchoFeedDebugBundle();
    expect(bundle.incidents.length).toBe(1);
    expect(window.__echoDebug?.incidents?.().length).toBe(1);
    expect(JSON.stringify(bundle)).toContain("POTENTIALLY_STALLED");
  });

  it("10. production gate keeps incident API off when disabled", () => {
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(false);
    installEchoFeedDebug();
    expect(window.__echoDebug).toBeUndefined();
    expect(getEchoFeedDebugIncidents()).toHaveLength(0);
  });
});
