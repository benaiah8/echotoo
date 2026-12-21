import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Home subsystem isolation controls", () => {
  it("keeps ordinary Home rails and Post observers on the production path", () => {
    const home = read("src/pages/HomePage.tsx");
    const posts = read("src/sections/home/HomePostsSection.tsx");
    const post = read("src/components/Post.tsx");
    expect(home).toContain("<HomeHangoutSection");
    expect(posts).toContain("<HomeHangoutSection");
    expect(post).toContain("new ResizeObserver(update)");
    expect(post).toContain("new IntersectionObserver");
    expect(home).toContain("homeDiagnosticIsolation.railsOff");
    expect(posts).toContain("railsOff ?");
  });

  it("excludes the rail subtree before HomeHangoutSection can mount", () => {
    const home = read("src/pages/HomePage.tsx");
    const posts = read("src/sections/home/HomePostsSection.tsx");
    const placeholder = read("src/sections/home/HomeEventRailPlaceholder.tsx");
    expect(home).toContain("<HomeEventRailPlaceholder variant=\"top\" />");
    expect(posts).toContain("<HomeEventRailPlaceholder variant=\"injected\" />");
    expect(placeholder).not.toContain("useEffect");
    expect(placeholder).not.toContain("HomeHangoutSection");
    expect(placeholder).not.toContain("ProgressiveHorizontalRail");
    expect(placeholder).not.toContain("loadItems");
    expect(placeholder).toContain("data-home-rail-placeholder");
    expect(placeholder).not.toContain("overflow-x-auto");
  });

  it("suppresses only the selected Post observers and keeps feed activities batching", () => {
    const post = read("src/components/Post.tsx");
    const feed = read("src/components/ProgressiveFeed.tsx");
    expect(post).toContain("if (!postObserversEnabled)");
    expect(post).toContain("if (!postObserversEnabled) return;");
    expect(post).toContain("subscribeActivitiesCache");
    expect(feed).toContain("batchFetchActivitiesForPosts");
    expect(post).toContain("postObserversEnabled");
  });

  it("inherits Minimal media suppression for both new modes", () => {
    const presentation = read("src/lib/homeMinimalPresentation.tsx");
    const diagnostics = read("src/lib/iosStabilityDiagnostics.ts");
    expect(presentation).toContain("isMinimalMediaIsolationMode(mode)");
    expect(diagnostics).toContain('"minimal-rails-off"');
    expect(diagnostics).toContain('"minimal-post-observers-off"');
    expect(read("src/api/queries/getPublicFeed.ts")).toContain(
      "isMinimalMediaIsolationMode(getAppliedIsolationMode())",
    );
  });
});
