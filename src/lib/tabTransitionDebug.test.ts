/**
 * N1c: tab transition timing diagnostics.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __peekTabTransitionDebugForTests,
  __resetTabTransitionDebugForTests,
  __setTabTransitionDebugEnabledForTests,
  bottomTabIndexToDest,
  tabTransitionNoteActive,
  tabTransitionNoteContentVisible,
  tabTransitionNoteLayout,
  tabTransitionNoteNavigate,
  tabTransitionNoteRetainedRender,
  tabTransitionNotePointerTap,
  tabTransitionNoteWarmCachedContentVisible,
  noteTabSwipeSettlement,
} from "./tabTransitionDebug";

function installRafHarness() {
  const frames: FrameRequestCallback[] = [];
  const raf = vi.fn((cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  const caf = vi.fn();
  return {
    frames,
    raf,
    caf,
    flushPaintOpportunity() {
      expect(frames.length).toBeGreaterThanOrEqual(1);
      frames[0](0);
      expect(frames.length).toBeGreaterThanOrEqual(2);
      frames[1](16);
    },
  };
}

describe("tabTransitionDebug (N1c)", () => {
  beforeEach(() => {
    __resetTabTransitionDebugForTests();
    __setTabTransitionDebugEnabledForTests(true);
  });

  afterEach(() => {
    __resetTabTransitionDebugForTests();
    vi.restoreAllMocks();
  });

  it("1. maps measured bottom-tab indexes; Create is excluded", () => {
    expect(bottomTabIndexToDest(0)).toBe("home");
    expect(bottomTabIndexToDest(1)).toBe("people");
    expect(bottomTabIndexToDest(2)).toBeNull();
    expect(bottomTabIndexToDest(3)).toBe("messages");
    expect(bottomTabIndexToDest(4)).toBe("profile");
  });

  it("2. timing sequence: TAP → NAVIGATE → ACTIVE → PAINT_OPPORTUNITY", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { raf, caf, flushPaintOpportunity } = installRafHarness();

    const id = tabTransitionNotePointerTap(1);
    expect(id).toBeGreaterThan(0);
    expect(tabTransitionNoteNavigate("people", "/people")).toBe(id);
    tabTransitionNoteActive("people", { raf, caf });
    flushPaintOpportunity();

    const state = __peekTabTransitionDebugForTests();
    expect(state?.id).toBe(id);
    expect(state?.dest).toBe("people");
    expect(state?.tTap).not.toBeNull();
    expect(state?.tNavigate).not.toBeNull();
    expect(state?.tActive).not.toBeNull();
    expect(state?.tPaint).not.toBeNull();
    expect(state!.tNavigate!).toBeGreaterThanOrEqual(state!.tTap!);
    expect(state!.tActive!).toBeGreaterThanOrEqual(state!.tNavigate!);
    expect(state!.tPaint!).toBeGreaterThanOrEqual(state!.tActive!);

    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain(`#${id} TAP dest=people`);
    expect(joined).toContain(`#${id} NAVIGATE dest=people`);
    expect(joined).toContain("tap→navigate=");
    expect(joined).toContain(`#${id} ACTIVE dest=people`);
    expect(joined).toContain("navigate→active=");
    expect(joined).toContain(`#${id} PAINT_OPPORTUNITY`);
    expect(joined).toContain("not=full-paint-or-interactive");
    expect(joined).toContain(`#${id} SUMMARY dest=people`);
  });

  it("3. disabled flag: no logs, zero ids, negligible work", () => {
    __setTabTransitionDebugEnabledForTests(false);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});

    expect(tabTransitionNotePointerTap(1)).toBe(0);
    expect(tabTransitionNoteNavigate("people", "/people")).toBe(0);
    tabTransitionNoteActive("people");
    expect(__peekTabTransitionDebugForTests()).toBeNull();
    expect(log).not.toHaveBeenCalled();
  });

  it("4. rapid navigation: newer transition owns paint; stale paint is ignored", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const frames: FrameRequestCallback[] = [];
    const raf = vi.fn((cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    const caf = vi.fn();

    const idPeople = tabTransitionNotePointerTap(1);
    tabTransitionNoteNavigate("people", "/people");
    tabTransitionNoteActive("people", { raf, caf });
    expect(frames).toHaveLength(1);
    const peopleOuter = frames[0];

    // Second switch before people paint opportunity fires.
    const idMessages = tabTransitionNotePointerTap(3);
    expect(idMessages).toBeGreaterThan(idPeople);
    expect(caf).toHaveBeenCalled(); // prior paint chain cancelled
    tabTransitionNoteNavigate("messages", "/messages");
    tabTransitionNoteActive("messages", { raf, caf });
    expect(frames).toHaveLength(2);
    const messagesOuter = frames[1];

    // Cancelled people outer must not emit PAINT_OPPORTUNITY.
    peopleOuter(0);
    expect(frames).toHaveLength(2);

    // Messages double-rAF completes under the newer id.
    messagesOuter(0);
    expect(frames).toHaveLength(3);
    frames[2](16);

    const state = __peekTabTransitionDebugForTests();
    expect(state?.id).toBe(idMessages);
    expect(state?.dest).toBe("messages");
    expect(state?.tPaint).not.toBeNull();

    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain(`#${idMessages} PAINT_OPPORTUNITY`);
    expect(joined).not.toContain(`#${idPeople} PAINT_OPPORTUNITY`);
    expect(joined).not.toContain(`#${idPeople} SUMMARY`);
  });

  it("5. ACTIVE for a different tab does not steal the pending transition", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    tabTransitionNotePointerTap(1);
    tabTransitionNoteNavigate("people", "/people");
    tabTransitionNoteActive("messages");
    expect(__peekTabTransitionDebugForTests()?.tActive).toBeNull();
    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).not.toContain("ACTIVE dest=messages");
    expect(joined).toContain("NAVIGATE dest=people");
  });

  it("6. navigate without pointer tap still measures navigate→active→paint", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { raf, caf, flushPaintOpportunity } = installRafHarness();

    const id = tabTransitionNoteNavigate("home", "/");
    expect(id).toBeGreaterThan(0);
    tabTransitionNoteActive("home", { raf, caf });
    flushPaintOpportunity();

    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain("(no pointer tap)");
    expect(joined).toContain("NAVIGATE dest=home");
    expect(joined).toContain("ACTIVE dest=home");
    expect(joined).toContain("PAINT_OPPORTUNITY");
    expect(joined).not.toContain("tap→navigate=");
  });

  it("7. Phase 3A: cold first entry vs warm return + content_visible", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { raf, caf, flushPaintOpportunity } = installRafHarness();

    // Cold: first people visit.
    tabTransitionNotePointerTap(1);
    tabTransitionNoteNavigate("people", "/people");
    tabTransitionNoteActive("people", { raf, caf });
    expect(__peekTabTransitionDebugForTests()?.warmReturn).toBe(false);
    tabTransitionNoteWarmCachedContentVisible("people");
    expect(__peekTabTransitionDebugForTests()?.tContent).toBeNull();
    flushPaintOpportunity();

    // Warm: return to people — retained content marked without network.
    tabTransitionNotePointerTap(1);
    tabTransitionNoteNavigate("people", "/people");
    tabTransitionNoteActive("people", { raf, caf });
    expect(__peekTabTransitionDebugForTests()?.warmReturn).toBe(true);
    tabTransitionNoteWarmCachedContentVisible("people");
    expect(__peekTabTransitionDebugForTests()?.tContent).not.toBeNull();
    tabTransitionNoteContentVisible("people", { cachedContentAvailable: true });
    // One-shot: second call does not rewrite.
    const tContent = __peekTabTransitionDebugForTests()?.tContent;
    tabTransitionNoteContentVisible("people");
    expect(__peekTabTransitionDebugForTests()?.tContent).toBe(tContent);

    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain("warm=false");
    expect(joined).toContain("warm=true");
    expect(joined).toContain("CONTENT_VISIBLE");
    expect(joined).toContain("cached=true");
  });

  it("8. LAYOUT is before ACTIVE and does not itself become the active stamp", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const { raf, caf } = installRafHarness();
    tabTransitionNotePointerTap(3);
    tabTransitionNoteNavigate("messages", "/messages");
    expect(__peekTabTransitionDebugForTests()?.tLayout).toBeNull();
    tabTransitionNoteLayout("messages");
    const laidOut = __peekTabTransitionDebugForTests();
    expect(laidOut?.tLayout).not.toBeNull();
    expect(laidOut?.tActive).toBeNull();
    tabTransitionNoteLayout("messages");
    expect(__peekTabTransitionDebugForTests()?.tLayout).toBe(laidOut?.tLayout);
    tabTransitionNoteActive("messages", { raf, caf });
    expect(__peekTabTransitionDebugForTests()?.tActive).not.toBeNull();
    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain("LAYOUT dest=messages");
    expect(joined).toContain("navigate→layout=");
    expect(joined).toContain("layout→active=");
  });

  it("9. LAYOUT reports which retained pages rendered", () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    tabTransitionNotePointerTap(2);
    tabTransitionNoteNavigate("people", "/people");
    tabTransitionNoteRetainedRender("people");
    tabTransitionNoteRetainedRender("home");
    tabTransitionNoteLayout("people");
    const joined = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(joined).toContain("renders=h1/p1/m0/pr0");
  });

  it("10. swipe settlement trace stays silent unless the flag is on", () => {
    __setTabTransitionDebugEnabledForTests(false);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    noteTabSwipeSettlement("resting-frame", {
      id: 1,
      from: "home",
      to: "people",
      progress: 1,
    });
    expect(log).not.toHaveBeenCalled();
  });
});
