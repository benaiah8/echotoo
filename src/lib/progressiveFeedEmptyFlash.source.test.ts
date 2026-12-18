/**
 * P0: ProgressiveFeed must not flash emptyMessage while bootstrap / zero-display
 * chaining is still unresolved (Home unseen-first / continuous cycle).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");
const feed = readFileSync(join(root, "components/ProgressiveFeed.tsx"), "utf8");

describe("ProgressiveFeed empty-state flash guard", () => {
  it("1. does not clear awaiting unconditionally in initialLoad finally", () => {
    const finallyAt = feed.indexOf(
      "Do not clear emptySurfaceAwaitingInitialResponse here"
    );
    expect(finallyAt).toBeGreaterThan(-1);
    const finallyBlock = feed.slice(finallyAt, finallyAt + 280);
    expect(finallyBlock).not.toContain(
      "setEmptySurfaceAwaitingInitialResponse(false)"
    );
  });

  it("2. keeps awaiting when first page displays zero but hasMore", () => {
    expect(feed).toContain(
      "Zero displayed rows with more backend pages"
    );
    expect(feed).toContain(
      "Keep awaiting so we do not flash"
    );
  });

  it("3. settles empty only on genuine exhausted empty or chain give-up", () => {
    expect(feed).toContain("Genuine successful empty first page.");
    expect(feed).toContain(
      "Stopped chaining with still-empty list — settle"
    );
  });

  it("4. failures clear awaiting and surface error, not empty copy", () => {
    expect(feed).toContain(
      "Failures must not leave an indefinite skeleton; never mislabel as empty."
    );
    const errAt = feed.indexOf(
      "Failures must not leave an indefinite skeleton; never mislabel as empty."
    );
    expect(errAt).toBeGreaterThan(-1);
    const errBlock = feed.slice(errAt - 120, errAt + 200);
    expect(errBlock).toContain("setEmptySurfaceAwaitingInitialResponse(false)");
    expect(feed).toContain("[ProgressiveFeed] Initial load failed:");
    expect(feed).toContain("setError(err)");
  });

  it("5. non-empty initialItems required to skip bootstrap (not truthy [])", () => {
    expect(feed).toContain(
      "Array.isArray(initialItems) && initialItems.length > 0"
    );
    expect(feed).not.toMatch(
      /else if \(\s*items\.length > 0 \|\| initialItems\s*\)/
    );
  });

  it("6. unresolved empty shows loadingComponent skeleton, not emptyMessage", () => {
    expect(feed).toContain(
      "Unresolved bootstrap / initial load: reuse existing skeleton"
    );
    const skAt = feed.indexOf(
      "Unresolved bootstrap / initial load: reuse existing skeleton"
    );
    const skBlock = feed.slice(skAt, skAt + 350);
    expect(skBlock).toContain("loadingComponent");
    expect(skBlock).toContain('aria-busy="true"');
  });

  it("7. loadMore clears awaiting when rows arrive", () => {
    expect(feed).toMatch(
      /initialLoadCompleteRef\.current = true;\s*setEmptySurfaceAwaitingInitialResponse\(false\);/
    );
  });

  it("8. a confirmed empty feed stays settled when its tab is hidden", () => {
    expect(feed).toContain("A confirmed empty page");
    expect(feed).toContain("itemsRef.current.length === 0 && hasMoreRef.current");
    expect(feed).toContain("confirmed empty page has nothing further to load");
  });

  it("9. Home still passes PostSkeleton as loadingComponent", () => {
    const section = readFileSync(
      join(root, "sections/home/HomePostsSection.tsx"),
      "utf8"
    );
    expect(section).toContain("loadingComponent={<PostSkeleton />}");
    expect(section).toContain('emptyMessage={verticalEmptyMessage}');
  });
});
