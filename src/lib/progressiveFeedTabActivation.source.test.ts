/**
 * N3a: ProgressiveFeed hidden→visible activation deferral + staged append guard.
 * Source contracts — no browser automation.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("ProgressiveFeed N3a tab activation (source)", () => {
  const feed = read("src/components/ProgressiveFeed.tsx");
  const staged = read("src/lib/progressiveFeedStagedPresentation.ts");

  it("1. helpers export activation gate + staged append guard", () => {
    expect(staged).toContain("HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES");
    expect(staged).toContain("export function shouldApplyStagedItemsAppend");
    expect(staged).toContain("export function isTabActivationWorkReady");
  });

  it("2. ProgressiveFeed imports and uses activation helpers", () => {
    expect(feed).toContain("HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES");
    expect(feed).toContain("isTabActivationWorkReady");
    expect(feed).toContain("shouldApplyStagedItemsAppend");
    expect(feed).toContain("activationReadyRef");
    expect(feed).toContain("activationResumeEpoch");
  });

  it("3. initial visible mount starts activation ready (no deferral)", () => {
    expect(feed).toContain(
      "const activationReadyRef = useRef(isVisible ?? true)"
    );
  });

  it("4. hidden→visible schedules double-rAF gate; hide cancels it", () => {
    expect(feed).toContain("cancelActivationGate");
    expect(feed).toContain("HOME_FEED_TAB_ACTIVATION_FRAME_BOUNDARIES");
    expect(feed).toContain("activationReadyRef.current = false");
    expect(feed).toContain("activationReadyRef.current = true");
    expect(feed).toContain("setActivationResumeEpoch");
  });

  it("5. loadMore and IO respect activation gate", () => {
    expect(feed).toContain('noteBlocked("activation_deferred"');
    const ioAt = feed.indexOf("const activationReady = isTabActivationWorkReady");
    expect(ioAt).toBeGreaterThan(-1);
    const canLoadAt = feed.indexOf("const canLoad =", ioAt);
    expect(canLoadAt).toBeGreaterThan(ioAt);
    expect(feed.slice(canLoadAt, canLoadAt + 80)).toContain(
      "activationReady &&"
    );
  });

  it("6. staged append re-checks token/visibility at setState boundary", () => {
    const appendAt = feed.indexOf("const appendChunk = (");
    expect(appendAt).toBeGreaterThan(-1);
    const block = feed.slice(appendAt, appendAt + 1200);
    expect(block).toContain("shouldApplyStagedItemsAppend");
    expect(block).toContain("setItems((prev) =>");
    expect(block).toContain("return prev");
    expect(block).toContain("sessionToken");
  });

  it("7. soft refresh waits for activationResumeEpoch after reveal", () => {
    expect(feed).toContain("activationResumeEpoch");
    const softAt = feed.indexOf(
      "Hidden→visible gate still closed — soft refresh retries via"
    );
    expect(softAt).toBeGreaterThan(-1);
  });

  it("8. does not alter BottomTab / PersistentTabContainer / People", () => {
    expect(feed).not.toContain("PersistentTabContainer");
    expect(feed).not.toContain("BottomTab");
    expect(feed).not.toContain("MatchDeckOverlay");
  });

  it("9. scroll restoration remains outside ProgressiveFeed (HomePage)", () => {
    const home = read("src/pages/HomePage.tsx");
    expect(home).toContain("isHomeShellVisible");
    expect(home).toContain("applyHomeBrowseScrollRestore");
    expect(feed).not.toContain("applyHomeBrowseScrollRestore");
  });

  it("10. staged presentation default enablement unchanged", () => {
    expect(staged).not.toContain("VITE_HOME_STAGED_PRESENT");
    expect(staged).toContain("return true;");
    expect(feed).toContain("isHomeFeedStagedPresentationEnabled()");
    expect(feed).toContain("shouldUseHomeFeedStagedPresentation");
  });
});
