/**
 * T2: Home filter chip / Clear completed-tap wiring.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Home filter chip first-tap (T2) source", () => {
  const topBar = read("src/components/HomeTopBar.tsx");
  const helper = read("src/lib/homeFilterChipFirstTap.ts");
  const shared = read("src/lib/completedPointerTap.ts");

  it("1. chips use pointer-up commit + per-chip control ids", () => {
    expect(topBar).toContain("homeFilterChipControlId(chip.id)");
    expect(topBar).toContain("onChipBarPointerUp");
    expect(topBar).toContain("onChipBarClick");
    expect(topBar).toContain("handleCompactChipClick");
    expect(helper).toContain("shouldCommitCompletedPointerTap");
  });

  it("2. Clear uses independent clear control id", () => {
    expect(topBar).toContain("HOME_FILTER_CLEAR_CONTROL_ID");
    expect(topBar).toContain("onClearAllFilters");
    expect(helper).toContain('HOME_FILTER_CLEAR_CONTROL_ID = "clear"');
  });

  it("3. horizontal track keeps pan-x; threshold rejects swipe as tap", () => {
    expect(topBar).toContain("[touch-action:pan-x]");
    expect(helper).toContain("HOME_FILTER_CHIP_TAP_MOVE_THRESHOLD_PX");
    expect(shared).toContain("DEFAULT_COMPLETED_TAP_MOVE_THRESHOLD_PX");
  });

  it("4. cancel/leave clear chip-bar origin; F1 filter triggers unchanged", () => {
    expect(topBar).toContain("clearChipBarPressTracking");
    expect(topBar).toContain("onPointerCancel={onChipBarPointerCancel}");
    expect(topBar).toContain("clearChipBarPressTracking");
    expect(topBar).toContain("onPointerLeave={onChipBarPointerLeave}");
    expect(topBar).toContain("lastChipBarGestureAtRef");
    expect(topBar).toContain("onFilterTriggerPointerUp");
    expect(topBar).toContain("lastFilterPointerTapAtRef");
    expect(topBar).toContain("lastChipBarCommitAtRef");
  });

  it("5. chip-bar dedupe Map is independent of F1 overlay-open clock", () => {
    expect(topBar).toContain("lastChipBarCommitAtRef");
    expect(topBar).toContain("Map<HomeFilterChipBarControlId, number>");
    expect(helper).not.toContain("HOME_FILTER_CLICK_DEDUPE_MS");
  });

  it("6. does not add document listeners or change BottomTab", () => {
    expect(helper).not.toContain("addEventListener");
    const bottomTab = read("src/components/BottomTab.tsx");
    expect(bottomTab).not.toContain("homeFilterChipFirstTap");
  });
});
