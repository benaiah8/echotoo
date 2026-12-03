/**
 * @vitest-environment jsdom
 * DEV Home reload-scroll ownership diagnostics — observation only.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  HOME_RELOAD_SCROLL_DEBUG_FLAG,
  __resetHomeReloadScrollDebugForTests,
  __setHomeReloadScrollDebugFlagForTests,
  getHomeReloadScrollDebugSummary,
  getHomeReloadScrollDebugTimeline,
  isHomeReloadScrollDebugEnabled,
  labelHomeBrowseFeedKeyForDebug,
  noteHomeBrowseFeedKeyChange,
  noteHomeBrowseScrollTo,
  noteHomeReloadScrollGate,
  noteHomeStoredScrollRestoreAttempt,
  startHomeReloadScrollDebug,
  stopHomeReloadScrollDebug,
} from "./homeBrowseScrollReloadDebug";
import {
  __resetEchoFeedDebugForTests,
  __setEchoFeedDebugDevForTests,
  installEchoFeedDebug,
} from "./echoFeedDebug";

describe("homeBrowseScrollReloadDebug", () => {
  beforeEach(() => {
    __resetHomeReloadScrollDebugForTests();
    __resetEchoFeedDebugForTests();
    __setEchoFeedDebugDevForTests(true);
    __setHomeReloadScrollDebugFlagForTests(true);
    installEchoFeedDebug();
    vi.stubGlobal("scrollY", 0);
  });

  afterEach(() => {
    stopHomeReloadScrollDebug();
    __resetHomeReloadScrollDebugForTests();
    __resetEchoFeedDebugForTests();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("1. flag defaults off without override", () => {
    __setHomeReloadScrollDebugFlagForTests(null);
    expect(HOME_RELOAD_SCROLL_DEBUG_FLAG).toBe("DBG_HOME_RELOAD_SCROLL");
    // Without localStorage flag, disabled.
    expect(isHomeReloadScrollDebugEnabled()).toBe(false);
  });

  it("2. session records nav + gate + key change + restore attempt", () => {
    startHomeReloadScrollDebug({
      pathname: "/",
      isReload: true,
      feedKey: "guest:all:tags",
    });
    noteHomeReloadScrollGate({
      applied: true,
      reason: "reload_to_top",
      feedKey: "guest:all:tags",
    });
    noteHomeBrowseFeedKeyChange("user-uuid:all:interest");
    noteHomeStoredScrollRestoreAttempt({
      source: "mount",
      targetY: 2000,
      feedKey: "user-uuid:all:interest",
      applied: true,
    });
    noteHomeBrowseScrollTo({
      source: "mount_stored_restore",
      targetY: 2000,
      feedKey: "user-uuid:all:interest",
    });

    const tl = getHomeReloadScrollDebugTimeline();
    expect(tl.map((e) => e.type)).toEqual(
      expect.arrayContaining([
        "home_reload_nav",
        "home_reload_gate",
        "home_feed_key_change",
        "home_scroll_restore_attempt",
        "home_app_scroll_to",
      ])
    );
    const keyChange = tl.find((e) => e.type === "home_feed_key_change");
    expect(String(keyChange?.detail?.from)).toContain("feed:");
    expect(String(keyChange?.detail?.to)).toContain("feed:");
    // Raw uuid must not appear in labels.
    expect(JSON.stringify(tl)).not.toContain("user-uuid");

    const summary = getHomeReloadScrollDebugSummary();
    expect(summary.interpretation.some((s) => s.startsWith("APP:"))).toBe(true);
  });

  it("3. feed key labels are stable and non-empty", () => {
    const a = labelHomeBrowseFeedKeyForDebug("abc");
    const b = labelHomeBrowseFeedKeyForDebug("abc");
    const c = labelHomeBrowseFeedKeyForDebug("abcd");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a.startsWith("feed:")).toBe(true);
  });

  it("4. disabled flag records nothing", () => {
    __setHomeReloadScrollDebugFlagForTests(false);
    startHomeReloadScrollDebug({ isReload: true, feedKey: "x" });
    noteHomeReloadScrollGate({ applied: true });
    expect(getHomeReloadScrollDebugTimeline()).toEqual([]);
  });

  it("5. __echoDebug.reloadScroll is wired", () => {
    expect(typeof window.__echoDebug?.reloadScroll).toBe("function");
    startHomeReloadScrollDebug({ isReload: true, feedKey: "k" });
    const snap = window.__echoDebug!.reloadScroll();
    expect(snap).toHaveProperty("timeline");
    expect(snap).toHaveProperty("interpretation");
  });

  it("6. HomePage wires observation-only notes (source)", () => {
    const home = readFileSync(
      join(process.cwd(), "src/pages/HomePage.tsx"),
      "utf8"
    );
    expect(home).toContain("startHomeReloadScrollDebug");
    expect(home).toContain("noteHomeReloadScrollGate");
    expect(home).toContain("noteHomeBrowseFeedKeyChange");
    expect(home).toContain("noteHomeStoredScrollRestoreAttempt");
    expect(home).toContain("noteHomeBrowseScrollTo");
    // Must not change scrollRestoration in this diagnostic.
    expect(home).not.toContain("scrollRestoration");
  });
});
