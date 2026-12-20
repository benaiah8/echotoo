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
    expect(report).toContain("appliedMode: normal");
    expect(report).toContain("Negative means the finger moved left");
    expect(report).not.toMatch(/token|password|caption|latitude/i);
    localStorage.setItem("echo.stability.diag.v1", "{not-json");
    const recovered = await new EchoStabilityDiagnosticsWeb().getSnapshot();
    expect(recovered.events).toEqual([]);
  });

  it("persists a selected isolation mode across a simulated document restart", async () => {
    const store = new EchoStabilityDiagnosticsWeb();
    await store.setIsolationMode({ mode: "video" });
    await store.confirmIsolationMode({ mode: "video" });
    const restarted = new EchoStabilityDiagnosticsWeb();
    const snapshot = await restarted.getSnapshot();
    expect(snapshot.selectedMode).toBe("video");
    expect(snapshot.appliedMode).toBe("video");
    await restarted.clear();
    const afterClear = await restarted.getSnapshot();
    expect(afterClear.selectedMode).toBe("video");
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
    expect(read(".github/workflows/ios-testflight.yml")).toContain(
      'ECHOTOO_IOS_STABILITY_DIAGNOSTICS: "1"',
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
    expect(read("src/index.css")).toContain('[data-people-feed-list="true"]');
    expect(read("src/index.css")).toContain("touch-action: pan-y");
    expect(read("src/pages/CreateFinalizePage.tsx")).toContain('data-vertical-scroll="true"');
    expect(read("src/pages/internal/IosStabilityDiagnosticsPage.tsx")).toContain(
      "Reset to Normal",
    );
    expect(
      read("ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift"),
    ).toContain("selectedMode");
    expect(read("src/components/PublishedMediaSurface.tsx")).toContain(
      'getAppliedIsolationMode() === "video"',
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
