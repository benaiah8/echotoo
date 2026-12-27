import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listCardDetachedPreloadEnabled } from "./listCardDetachedPreload";
import { isStaticMediaLoadStatesIsolationMode } from "./staticMediaLoadStates";
import { isDocumentScrollHomeIsolationMode } from "./documentScrollHome";
import { mediaResidencyPolicy } from "./boundedMediaResidency";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Build 79 diagnostic configurations", () => {
  it("keeps ordinary product behavior on the corrected baseline", () => {
    expect(listCardDetachedPreloadEnabled("normal")).toBe(false);
    expect(listCardDetachedPreloadEnabled("build-78-reference")).toBe(true);
    expect(read("src/components/Post.tsx")).toContain(
      "preloadListCardImages(result.images, homeMinimal.suppress)",
    );
    expect(read("src/components/Post.tsx")).toContain("const img = new Image()");
    expect(read("src/api/queries/getPublicFeed.ts")).toContain("preloadAvatar");
  });

  it("keeps experiments independent", () => {
    expect(isStaticMediaLoadStatesIsolationMode("static-media-load-states")).toBe(
      true,
    );
    expect(isStaticMediaLoadStatesIsolationMode("full-media-residency")).toBe(
      false,
    );
    expect(isDocumentScrollHomeIsolationMode("document-scroll-home")).toBe(true);
    expect(isDocumentScrollHomeIsolationMode("static-media-load-states")).toBe(
      false,
    );
    expect(mediaResidencyPolicy("normal")).toBe("production");
    expect(mediaResidencyPolicy("build-78-reference")).toBe("sticky");
    expect(mediaResidencyPolicy("document-scroll-home")).toBe("production");
    expect(mediaResidencyPolicy("static-media-load-states")).toBe("production");
    expect(mediaResidencyPolicy("full-media-residency")).toBe("full");
  });

  it("exposes every Build 79 mode in UI, web store, and native allowlist", () => {
    const page = read("src/pages/internal/IosStabilityDiagnosticsPage.tsx");
    const web = read("src/plugins/echoStabilityDiagnostics/web.ts");
    const native = read(
      "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift",
    );
    for (const mode of [
      "build-78-reference",
      "static-media-load-states",
      "full-media-residency",
      "document-scroll-home",
    ]) {
      expect(page).toContain(mode);
      expect(web).toContain(mode);
      expect(native).toContain(mode);
    }
    expect(page).toContain("Corrected Baseline");
    expect(page).toContain("Previous Experiments");
  });

  it("records truthful foreground and profile sub-tab evidence", () => {
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    const profile = read("src/sections/profile/OwnProfilePostsSection.tsx");
    expect(diagnostics).toContain('noteStability("document_visibility"');
    expect(diagnostics).toContain('source: "native"');
    expect(diagnostics).toContain("profile_subtab_change");
    expect(profile).toContain("noteProfileSubtabChange");
    expect(profile).toContain("noteProfileMediaSettled");
    expect(diagnostics).toContain("slice(0, 56)");
    expect(diagnostics).toContain("listCardDetachedPreloadStarts");
    expect(diagnostics).toContain("hiddenHostSourcedImages");
    expect(diagnostics).toContain("wrapperTransformPolicy");
    expect(diagnostics).toContain("admissionQueueDepth");
    expect(
      read(
        "ios/App/App/plugins/EchoStabilityDiagnostics/EchoStabilityStore.swift",
      ),
    ).toContain("detail.prefix(56)");
  });

  it("keeps ordinary resting wrappers free of identity translate", () => {
    expect(read("src/components/ProgressiveFeed.tsx")).toContain(
      "listItemPresentationClass",
    );
    expect(read("src/components/ProgressiveFeed.tsx")).not.toContain(
      "opacity-100 translate-y-0",
    );
    expect(read("src/lib/listItemPresentationClass.ts")).not.toContain(
      "transition-opacity",
    );
    expect(read("src/components/Hangout.tsx")).toContain('translateZ(0)');
  });

  it("enables WKWebView inspectability only for the diagnostic compile flag", () => {
    const controller = read("ios/App/App/MyViewController.swift");
    const project = read("ios/App/App.xcodeproj/project.pbxproj");
    const workflow = read(".github/workflows/ios-testflight.yml");
    expect(controller).toContain("#if ECHOTOO_WKWEBVIEW_INSPECTABLE");
    expect(controller).toContain("isInspectable = true");
    expect(controller).toContain("iOS 16.4");
    expect(project).toContain('SWIFT_ACTIVE_COMPILATION_CONDITIONS = "";');
    expect(project).not.toContain("ECHOTOO_WKWEBVIEW_INSPECTABLE");
    expect(project).not.toContain("ECHOTOO_IOS_STABILITY_DIAGNOSTICS");
    expect(workflow).not.toContain('ECHOTOO_IOS_STABILITY_DIAGNOSTICS: "1"');
    expect(workflow).toContain("Ordinary TestFlight leaves WKWebView inspectability unset");
    expect(workflow).toContain("ECHOTOO_WKWEBVIEW_INSPECTABLE");
    expect(read("ios/App/App/MyViewController.swift")).toContain(
      "#if ECHOTOO_IOS_STABILITY_DIAGNOSTICS",
    );
    expect(read("ios/App/App/AppDelegate.swift")).toContain(
      "#if ECHOTOO_IOS_STABILITY_DIAGNOSTICS",
    );
  });

  it("lets Document Scroll Home leave the retained pane overflow contract", () => {
    const tabs = read("src/router/PersistentTabContainer.new.tsx");
    const home = read("src/pages/HomePage.tsx");
    expect(tabs).toContain("homeDocumentOwnsScroll");
    expect(tabs).toContain('overflowY: documentHomePane');
    expect(tabs).toContain('data-home-scroll-owner');
    expect(home).toContain("homeVerticalScrollElement()");
    expect(home).not.toContain(
      'homeVerticalScrollElement() ?? retainedPaneElement("home")',
    );
    expect(read("src/lib/tabSwipe.ts")).toContain(
      'data-home-scroll-owner") === "document"',
    );
    expect(tabs).toContain('overflowX: documentHomePane ? "visible" : "hidden"');
    expect(read("src/components/ProgressiveFeed.tsx")).toContain(
      "progressiveFeedScrollRoot",
    );
  });

  it("observes full media residency against the owning scroll root", () => {
    const image = read("src/components/ui/ProgressiveImage.tsx");
    expect(image).toContain("mediaVerticalScrollRoot(containerRef.current)");
    expect(read("src/lib/boundedMediaResidency.ts")).toContain(
      "export function mediaVerticalScrollRoot",
    );
  });
});
