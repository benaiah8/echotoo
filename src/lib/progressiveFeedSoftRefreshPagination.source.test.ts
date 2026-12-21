/**
 * R1A: soft refresh must not block loadMore; logical abandon only (no offset-0 cancel).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("ProgressiveFeed R1A soft-refresh vs pagination priority", () => {
  const feed = read("src/components/ProgressiveFeed.tsx").replace(/\r\n/g, "\n");
  const home = read("src/pages/HomePage.tsx");
  const ownProfile = read("src/sections/profile/OwnProfilePostsSection.tsx");
  const otherProfile = read(
    "src/sections/profile/OtherProfilePostsSection.tsx"
  );

  const abandonAt = feed.indexOf("abandonSoftRefreshForPagination");
  const abandonFnAt = feed.indexOf(
    "const abandonSoftRefreshForPagination = useCallback"
  );
  const abandonFn = feed.slice(abandonFnAt, abandonFnAt + 700);
  const loadMoreSoftAt = feed.indexOf(
    "R1A: optional soft refresh must not block next-page loading"
  );
  const loadMoreSoftBlock = feed.slice(loadMoreSoftAt, loadMoreSoftAt + 350);
  const softEffectNearEndAt = feed.indexOf(
    "R1A best-effort: skip optional mount soft refresh when already near end"
  );
  const softEffectNearEndBlock = feed.slice(
    softEffectNearEndAt,
    softEffectNearEndAt + 450
  );
  const softTimeoutAt = feed.indexOf("softRefresh: TIMEOUT");
  const softTimeoutBlock = feed.slice(
    softTimeoutAt - 400,
    softTimeoutAt + 500
  );
  const softOwnsFinallyMarker =
    "loadGenerationStillOwns(\n            loadGeneration,\n            loadGenerationRef.current,\n            true,\n          )\n        ) {\n          softRefreshInFlightRef.current = false;";

  it("1. warm soft + loadMore uses abandon helper instead of blocking return", () => {
    expect(abandonAt).toBeGreaterThan(-1);
    expect(loadMoreSoftAt).toBeGreaterThan(-1);
    expect(loadMoreSoftBlock).toContain("abandonSoftRefreshForPagination()");
    expect(loadMoreSoftBlock).not.toMatch(
      /softRefreshInFlightRef\.current\)\s*\{\s*clearExpectingIfIdle\(\);\s*return;/
    );
  });

  it("1b. R1A.1: IO and rearm reach loadMore while soft is active", () => {
    const ioAt = feed.indexOf("Use loadingRef only — isLoadingMore state");
    const ioBlock = feed.slice(ioAt, ioAt + 900);
    expect(ioBlock).toContain("canProgressiveFeedObserverLoadMore");
    expect(ioBlock).not.toContain("!softRefreshInFlightRef.current");
    const rearmAt = feed.indexOf("const rearmNearEndObserver = useCallback");
    const rearmFn = feed.slice(rearmAt, rearmAt + 1200);
    expect(rearmFn).not.toMatch(
      /if \(softRefreshInFlightRef\.current\) return;/
    );
  });

  it("2. loadMore does not wait on soft timeout — abandons immediately", () => {
    expect(abandonFn).toContain("loadGenerationRef.current += 1");
    expect(abandonFn).toContain("softRefreshInFlightRef.current = false");
    expect(abandonFn).toContain("softTimeoutIdRef");
    expect(abandonFn).toContain("clearTimeout");
    // No sleep / await soft in abandon path
    expect(abandonFn).not.toContain("await");
    expect(abandonFn).not.toContain("softTimeoutMs");
  });

  it("3. late soft response cannot commit — generation ownership gates soft success", () => {
    expect(feed).toContain("loadGenerationStillOwns");
    // Soft success path returns when generation no longer owns
    const softSuccessGate = feed.indexOf(
      "const loadResult = await loadItems(0, runLimit)"
    );
    expect(softSuccessGate).toBeGreaterThan(-1);
    const afterSoftLoad = feed.slice(softSuccessGate, softSuccessGate + 500);
    expect(afterSoftLoad).toContain("loadGenerationStillOwns");
    expect(afterSoftLoad).toContain("return;");
  });

  it("4. abandoned soft cannot overwrite items/hasMore — owns check before mutate", () => {
    const softMutate = feed.indexOf("ProgressiveFeed.softRefresh");
    expect(softMutate).toBeGreaterThan(-1);
    const softLoadAt = feed.lastIndexOf(
      "const loadResult = await loadItems(0, runLimit)",
      softMutate
    );
    expect(softLoadAt).toBeGreaterThan(-1);
    const beforeMutate = feed.slice(softLoadAt, softMutate);
    expect(beforeMutate).toContain("loadGenerationStillOwns");
    expect(beforeMutate).toContain("return;");
  });

  it("5. soft finally clears softRefreshInFlight only when generation still owns", () => {
    expect(feed).toContain(softOwnsFinallyMarker);
  });

  it("6. near-end defer captures baseline and skips optional soft", () => {
    expect(softEffectNearEndAt).toBeGreaterThan(-1);
    expect(softEffectNearEndBlock).toContain("isSentinelNearBottom()");
    expect(softEffectNearEndBlock).toContain("captureSoftBaselineEpoch()");
    expect(softEffectNearEndBlock).toContain("return;");
    // Must run before softRefreshInFlight is set true
    const setInFlightAt = feed.indexOf(
      "softRefreshInFlightRef.current = true",
      softEffectNearEndAt
    );
    expect(setInFlightAt).toBeGreaterThan(softEffectNearEndAt);
  });

  it("7. missing sentinel remains safe (isSentinelNearBottom returns false)", () => {
    const nearFnAt = feed.indexOf(
      "const isSentinelNearBottom = useCallback"
    );
    const nearFn = feed.slice(nearFnAt, nearFnAt + 350);
    expect(nearFn).toContain("if (!sentinel) return false");
  });

  it("8. duplicate loadMore retains single-flight via inFlightOffsetsRef", () => {
    expect(feed).toContain("inFlightOffsetsRef.current.has(dedupeKey)");
    expect(feed).toContain("claimInFlightOffset");
    expect(feed).toContain("releaseInFlightOffsetIfOwner");
  });

  it("9. filter remount / hide cleanup still clears soft with generation bump", () => {
    expect(feed).toContain(
      "do NOT clear noGrowthBlocked or emptyDisplayStreak on hide"
    );
    // Hide still may physically cancel in-flight offsets (distinct from R1A abandon)
    expect(feed).toContain("inFlightOffsetsRef.current.clear()");
    expect(feed).toMatch(
      /softRefreshInFlightRef\.current\s*=\s*false[\s\S]{0,120}loadGenerationRef\.current\s*\+=\s*1/
    );
  });

  it("10. Profile Created keeps soft-refresh contract via ProgressiveFeed", () => {
    expect(ownProfile).toContain("backgroundRevalidateOnMount");
    expect(otherProfile).toContain("backgroundRevalidateOnMount");
    expect(feed).toContain("backgroundRevalidateOnMount");
    expect(feed).toContain("abandonSoftRefreshForPagination");
  });

  it("11. Default All skipOffsetZeroHeadReplace path still captures baseline without soft RPC", () => {
    const skipAt = feed.indexOf("if (skipOffsetZeroHeadReplace)");
    expect(skipAt).toBeGreaterThan(-1);
    const skipBlock = feed.slice(skipAt, skipAt + 450);
    expect(skipBlock).toContain("captureSoftBaselineEpoch()");
    expect(skipBlock).toContain("soft_refresh_skipped");
    expect(skipBlock).toContain("return;");
    expect(home).toContain("skipOffsetZeroHeadReplace");
  });

  it("12. abandon path does NOT physically cancel offset-0", () => {
    expect(abandonFn).not.toContain("cancelInFlightLoadItems");
    expect(abandonFn).not.toContain("cancelInFlightLoadItems?.(0");
    // Soft timeout may still cancel when it owns generation (hung soft, not abandon)
    expect(softTimeoutBlock).toContain("cancelInFlightLoadItems?.(0, runLimit)");
  });

  it("13. PTR / explicit soft epoch path still starts soft when not near-end and not skipped", () => {
    expect(feed).toContain("mergedSoftRefreshEpoch");
    expect(feed).toContain("onSoftRefreshStart");
    expect(feed).toContain("softRefreshInFlightRef.current = true");
    // Explicit epoch bump still drives the soft effect
    expect(feed).toContain("softRefreshEpoch ?? 0");
  });

  it("14. cached content stays visible — soft does not clear items before merge", () => {
    // Soft starts without wiping items; head replace happens only after owns check
    const softStart = feed.indexOf("softRefreshInFlightRef.current = true");
    const softStartBlock = feed.slice(softStart, softStart + 600);
    expect(softStartBlock).not.toContain("setItems([])");
    expect(softStartBlock).not.toContain("itemsRef.current = []");
  });

  it("15. soft timeout id is tracked so abandon can clear lease without cancel", () => {
    expect(feed).toContain("softTimeoutIdRef");
    expect(feed).toContain("softTimeoutIdRef.current = softTimeoutId");
    expect(abandonFn).toContain("softTimeoutIdRef.current = null");
  });
});
