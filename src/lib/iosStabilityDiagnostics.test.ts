/** @vitest-environment jsdom */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  __resetStabilityWebStoreForTests,
  EchoStabilityDiagnosticsWeb,
} from "../plugins/echoStabilityDiagnostics/web";
import {
  formatStabilityReport,
  getAppliedIsolationMode,
  IOS_STABILITY_DIAGNOSTICS_ENABLED,
  noteStability,
  startIosStabilityDiagnostics,
  __resetIosStabilityDiagnosticsForTests,
} from "./iosStabilityDiagnostics";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

afterEach(() => {
  __resetStabilityWebStoreForTests();
  __resetIosStabilityDiagnosticsForTests();
});

describe("iOS stability diagnostics", () => {
  it("stays compiled out of ordinary test and web builds", () => {
    expect(IOS_STABILITY_DIAGNOSTICS_ENABLED).toBe(false);
    startIosStabilityDiagnostics();
    startIosStabilityDiagnostics();
    noteStability("document_boot", { boot: 1 }, true);
    expect(localStorage.getItem("echo.stability.diag.v1")).toBeNull();
    expect(getAppliedIsolationMode()).toBe("normal");
    localStorage.setItem(
      "echo.stability.diag.v1",
      JSON.stringify({ selectedMode: "build-78-reference" }),
    );
    expect(getAppliedIsolationMode()).toBe("normal");
  });

  it("keeps a bounded ordered history across a simulated document restart", async () => {
    const store = new EchoStabilityDiagnosticsWeb();
    const events = Array.from({ length: 130 }, (_, index) => ({
      t: index + 1,
      kind: "feed_state",
      detail: { feed: "home", mounted: index },
    }));
    await store.recordEvents({ events: events.slice(0, 24) });
    await store.recordEvents({ events: events.slice(24, 48) });
    await store.recordEvents({ events: events.slice(48, 72) });
    await store.recordEvents({ events: events.slice(72, 96) });
    await store.recordEvents({ events: events.slice(96, 120) });
    await store.recordEvents({ events: events.slice(120) });
    const restarted = new EchoStabilityDiagnosticsWeb();
    const snapshot = await restarted.getSnapshot();
    expect(snapshot.events).toHaveLength(120);
    expect(snapshot.events[0]?.seq).toBe(11);
    expect(snapshot.events[snapshot.events.length - 1]?.seq).toBe(130);
    expect(snapshot.events[0]?.t).toBeLessThan(
      snapshot.events[snapshot.events.length - 1]?.t ?? 0,
    );
  });

  it("exports a report without sensitive fields and survives a failed store read", async () => {
    const store = new EchoStabilityDiagnosticsWeb();
    await store.recordEvents({
      events: [
        {
          t: 1,
          kind: "document_boot",
          detail: { boot: 2, navigationType: "reload" },
        },
      ],
    });
    const snapshot = await store.getSnapshot();
    const report = formatStabilityReport({
      snapshot,
      version: "2.5",
      build: "64",
      checkpoint: "diag",
      device: "iPhone ios",
    });
    expect(report).toContain("EchoToo iOS Stability Diagnostic Report");
    expect(report).toContain("document_boot");
    expect(report).toContain("native memory figures are the app process");
    expect(report).toContain("event t is the occurrence time");
    expect(report).toContain("does not report a public termination reason");
    expect(report).toContain("selectedMode: normal");
    expect(report).toContain("railsSuppressed: false");
    expect(report).toContain("postObserversSuppressed: false");
    expect(report).toContain("topBarSuppressed: false");
    expect(report).toContain("attentionSuppressed: false");
    expect(report).toContain("minimalMediaPolicy: false");
    expect(report).toContain("appliedMode: normal");
    expect(report).toContain("selectedControl: normal");
    expect(report).toContain("appliedControl: normal");
    expect(report).toContain("controlOutcomes:");
    expect(report).toContain("currentTest:");
    expect(report).toContain("historicalEvents:");
    expect(report).toContain("Negative means the finger moved left");
    expect(report).toContain("sampled scroll velocity is an estimate");
    expect(report).toContain("not WebContent process memory");
    expect(report).not.toMatch(/token|password|caption|latitude/i);
    localStorage.setItem("echo.stability.diag.v1", "{not-json");
    const recovered = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(recovered.events).toEqual([]);
  });

  it("persists Minimal mode and returns retired modes to Normal", async () => {
    const store = new EchoStabilityDiagnosticsWeb();
    await store.setIsolationMode({ mode: "minimal" });
    await store.confirmIsolationMode({ mode: "minimal" });
    const restarted = new EchoStabilityDiagnosticsWeb();
    const snapshot = await restarted.getSnapshot();
    expect(snapshot.selectedMode).toBe("minimal");
    expect(snapshot.appliedMode).toBe("minimal");
    await restarted.setIsolationMode({ mode: "video" });
    const migrated = await restarted.getSnapshot();
    expect(migrated.selectedMode).toBe("normal");
    await restarted.setIsolationMode({ mode: "minimal-rails-off" });
    await restarted.confirmIsolationMode({ mode: "minimal-rails-off" });
    const railsOff = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(railsOff.selectedMode).toBe("minimal-rails-off");
    expect(railsOff.appliedMode).toBe("minimal-rails-off");
    await restarted.setIsolationMode({ mode: "minimal-post-observers-off" });
    await restarted.confirmIsolationMode({ mode: "minimal-post-observers-off" });
    const observersOff = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(observersOff.selectedMode).toBe("minimal-post-observers-off");
    expect(observersOff.appliedMode).toBe("minimal-post-observers-off");
    await restarted.setIsolationMode({ mode: "minimal-top-bar-off" });
    await restarted.confirmIsolationMode({ mode: "minimal-top-bar-off" });
    const topBarOff = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(topBarOff.selectedMode).toBe("minimal-top-bar-off");
    expect(topBarOff.appliedMode).toBe("minimal-top-bar-off");
    await restarted.setIsolationMode({ mode: "minimal-all-off" });
    await restarted.confirmIsolationMode({ mode: "minimal-all-off" });
    const allOff = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(allOff.selectedMode).toBe("minimal-all-off");
    expect(allOff.appliedMode).toBe("minimal-all-off");
    await restarted.setIsolationMode({ mode: "host-inert" });
    await restarted.confirmIsolationMode({ mode: "host-inert" });
    const hostInert = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(hostInert.selectedMode).toBe("host-inert");
    expect(hostInert.appliedMode).toBe("host-inert");
    await restarted.setIsolationMode({ mode: "home-route-inert" });
    await restarted.confirmIsolationMode({ mode: "home-route-inert" });
    const routeInert = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(routeInert.appliedMode).toBe("home-route-inert");
    await restarted.setIsolationMode({ mode: "progressive-inert" });
    await restarted.confirmIsolationMode({ mode: "progressive-inert" });
    const progressiveInert = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(progressiveInert.appliedMode).toBe("progressive-inert");
    await restarted.setIsolationMode({ mode: "all-off-inner-scroll" });
    await restarted.confirmIsolationMode({ mode: "all-off-inner-scroll" });
    const innerScroll = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(innerScroll.appliedMode).toBe("all-off-inner-scroll");
    await restarted.setIsolationMode({ mode: "inert-cards" });
    await restarted.confirmIsolationMode({ mode: "inert-cards" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "inert-cards",
    );
    await restarted.setIsolationMode({ mode: "flat-posts" });
    await restarted.confirmIsolationMode({ mode: "flat-posts" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "flat-posts",
    );
    await restarted.setIsolationMode({ mode: "no-swiper" });
    await restarted.confirmIsolationMode({ mode: "no-swiper" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "no-swiper",
    );
    await restarted.setIsolationMode({ mode: "no-key-details-scroller" });
    await restarted.confirmIsolationMode({ mode: "no-key-details-scroller" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "no-key-details-scroller",
    );
    await restarted.setIsolationMode({ mode: "corrected-feed-media" });
    await restarted.confirmIsolationMode({ mode: "corrected-feed-media" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "corrected-feed-media",
    );
    await restarted.setIsolationMode({
      mode: "corrected-feed-media-key-details-simplified",
    });
    await restarted.confirmIsolationMode({
      mode: "corrected-feed-media-key-details-simplified",
    });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "corrected-feed-media-key-details-simplified",
    );
    await restarted.setIsolationMode({
      mode: "corrected-feed-media-staged-append",
    });
    await restarted.confirmIsolationMode({
      mode: "corrected-feed-media-staged-append",
    });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "corrected-feed-media-staged-append",
    );
    await restarted.setIsolationMode({
      mode: "corrected-feed-media-bounded-residency",
    });
    await restarted.confirmIsolationMode({
      mode: "corrected-feed-media-bounded-residency",
    });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "corrected-feed-media-bounded-residency",
    );
    await restarted.setIsolationMode({ mode: "build-78-reference" });
    await restarted.confirmIsolationMode({ mode: "build-78-reference" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "build-78-reference",
    );
    await restarted.setIsolationMode({ mode: "static-media-load-states" });
    await restarted.confirmIsolationMode({ mode: "static-media-load-states" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "static-media-load-states",
    );
    await restarted.setIsolationMode({ mode: "full-media-residency" });
    await restarted.confirmIsolationMode({ mode: "full-media-residency" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "full-media-residency",
    );
    await restarted.setIsolationMode({ mode: "document-scroll-home" });
    await restarted.confirmIsolationMode({ mode: "document-scroll-home" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "document-scroll-home",
    );
    await restarted.setIsolationMode({ mode: "original-swiper-feed" });
    await restarted.confirmIsolationMode({ mode: "original-swiper-feed" });
    expect((await new EchoStabilityDiagnosticsWeb().getSnapshot()).appliedMode).toBe(
      "original-swiper-feed",
    );
    await restarted.setIsolationMode({ mode: "bare" });
    await restarted.confirmIsolationMode({ mode: "bare" });
    const structural = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(structural.selectedMode).toBe("bare");
    expect(structural.appliedMode).toBe("bare");
    expect(structural.appliedControl).toBe("bare");
    await restarted.setIsolationMode({ mode: "shell" });
    await restarted.confirmIsolationMode({ mode: "chrome" });
    const chrome = await restarted.getSnapshot();
    expect(chrome.selectedMode).toBe("shell");
    expect(chrome.appliedMode).toBe("chrome");
    await restarted.setReducedInstrumentation({ enabled: true });
    expect((await restarted.getSnapshot()).reducedInstrumentation).toBe(true);
    await restarted.setIsolationMode({ mode: "normal" });
    await restarted.confirmIsolationMode({ mode: "normal" });
    const started = (await restarted.getSnapshot()).currentTestStartedAt;
    expect(started).toBeGreaterThan(0);
    await restarted.confirmIsolationMode({ mode: "normal" });
    expect((await restarted.getSnapshot()).currentTestStartedAt).toBe(started);
    await restarted.setIsolationMode({ mode: "minimal" });
    await restarted.confirmIsolationMode({ mode: "minimal" });
    const nextTest = await restarted.getSnapshot();
    expect(nextTest.appliedMode).toBe("minimal");
    expect(nextTest.currentTestStartedAt).toBe(nextTest.modeActivatedAt);
    expect(nextTest.currentTestStartedAt ?? 0).toBeGreaterThanOrEqual(started ?? 0);
    await restarted.setIsolationMode({ mode: "normal" });
    await restarted.confirmIsolationMode({ mode: "normal" });
    await restarted.clear();
    const afterClear = await restarted.getSnapshot();
    expect(afterClear.selectedMode).toBe("normal");
    expect(afterClear.events).toEqual([]);
  });

  it("registers the native plugin and enables the diagnostic TestFlight flag", () => {
    expect(read("ios/App/App/MyViewController.swift")).toContain(
      "EchoStabilityDiagnosticsPlugin()",
    );
    expect(read("ios/App/App/MyViewController.swift")).toContain(
      "EchoStabilityNavigationProxy",
    );
    expect(
      read(
        "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityNavigationProxy.swift",
      ),
    ).toContain("noteWebContentTerminated");
    expect(
      read(
        "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityNavigationProxy.swift",
      ),
    ).toContain("webViewWebContentProcessDidTerminate");
    expect(
      read(
        "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift",
      ),
    ).toContain("maxEvents = 120");
    expect(
      read(
        "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift",
      ),
    ).toContain("nativeAppPhysFootprintBytes");
    expect(read(".github/workflows/ios-testflight.yml")).not.toContain(
      'ECHOTOO_IOS_STABILITY_DIAGNOSTICS: "1"',
    );
    expect(read("vite.config.ts")).toContain(
      'process.env.ECHOTOO_IOS_STABILITY_DIAGNOSTICS === "1"',
    );
    expect(read("src/router/AppRouter.tsx")).toContain(
      "__ECHOTOO_IOS_STABILITY_DIAGNOSTICS__",
    );
    expect(read("src/lib/tabHostPointers.ts")).toContain('noteStability("tab_swipe"');
    expect(read("src/lib/tabHostPointers.ts")).toContain("captureAcquired");
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("occurredAt(item[\"t\"])");
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("persistedAt");
    expect(read("src/components/ProgressiveFeed.tsx")).toContain("settled: true");
    expect(read("src/components/ProgressiveFeed.tsx")).toContain("media.eager");
    expect(read("src/components/ProgressiveFeed.tsx")).toContain('source: "initial_commit"');
    expect(read("src/components/ProgressiveFeed.tsx")).toContain('source: "decoded_ready"');
    expect(read("src/components/Post.tsx")).toContain("homeMinimal.suppress");
    expect(read("src/api/queries/getPublicFeed.ts")).toContain(
      "isMinimalMediaIsolationMode(getAppliedIsolationMode())",
    );
    expect(read("src/pages/HomePage.tsx")).toContain("noteHomeScrollSample");
    expect(read("src/pages/HomePage.tsx")).toContain("noteHomeReturnResources");
    expect(read("src/components/ui/ProgressiveImage.tsx")).toContain(
      'data-home-minimal-media="true"',
    );
    expect(read("src/components/RailCardImageBackdrop.tsx")).toContain(
      'data-home-minimal-rail="true"',
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "D Minimal Home",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Minimal Rails Off",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Minimal Post Observers Off",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Minimal — Top Bar Off",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Minimal — All Off",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Real Host — Inert Home",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Previous Experiments",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Flat Posts",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "No Swiper",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "No Key Details Scroller",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "safe-area-bottom-layout",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "A Bare overflow",
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).toContain(
      'data-structural-control="bare"',
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).toContain(
      "RetainedShellControl",
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).toContain(
      'withChrome={false}',
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).toContain(
      "data-ios-frost",
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).not.toContain(
      "HomePage",
    );
    expect(read("src/pages/internal/IosStructuralScrollHarness.tsx")).not.toContain(
      "PersistentTabContainer",
    );
    expect(read("src/router/AppRouter.tsx")).toContain(
      "holdTabsForStructuralControl",
    );
    expect(read("src/router/AppRouter.tsx")).toContain(
      "iosStabilityStructure",
    );
    expect(read("src/router/AppRouter.tsx")).toContain(
      "path={Paths.iosStabilityStructure}",
    );
    expect(read("src/router/AppRouter.tsx")).toContain(
      "<IosStructuralScrollHarness />",
    );
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).not.toContain(
      '"video"',
    );
    expect(read("src/index.css")).toContain('[data-people-feed-list="true"]');
    expect(read("src/index.css")).toContain("touch-action: pan-y");
    expect(read("src/pages/CreateFinalizePage.tsx")).toContain('data-vertical-scroll="true"');
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Corrected Baseline",
    );
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("selectedMode");
    expect(read("src/components/PublishedMediaSurface.tsx")).toContain(
      "data-home-minimal-video",
    );
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("CFBooleanGetTypeID");
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain(
      'case "minimal", "minimal-rails-off", "minimal-post-observers-off", "minimal-top-bar-off", "minimal-all-off", "host-inert", "home-route-inert", "progressive-inert", "all-off-inner-scroll", "inert-cards", "flat-posts", "no-swiper", "no-key-details-scroller", "corrected-feed-media", "corrected-feed-media-key-details-simplified", "corrected-feed-media-staged-append", "corrected-feed-media-bounded-residency", "original-swiper-feed", "build-78-reference", "static-media-load-states", "full-media-residency", "document-scroll-home", "bare", "shell", "chrome"',
    );
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("appliedControl");
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("controlOutcomes");
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("recoveringSameTest");
    expect(read("src/lib/structuralScrollControl.ts")).not.toContain(
      "querySelectorAll(\"*\")",
    );
    expect(read("src/lib/structuralScrollControl.ts")).toContain(
      "countBoundedOverflowSurfaces",
    );
    expect(read("src/router/AppRouter.tsx")).not.toMatch(
      /iosStabilityDiagnostics[\s\S]{0,180}RequireAuthRoute/,
    );
    expect(read("ios/App/App.xcodeproj/project.pbxproj")).toContain(
      "EchoStabilityDiagnosticsPlugin.swift in Sources",
    );
    expect(read("ios/App/App/Info.plist")).not.toContain(
      "ITSAppUsesNonExemptEncryption",
    );
  });
});
