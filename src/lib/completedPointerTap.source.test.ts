/**
 * T1: N1a/F1 continue to own public APIs; shared util is implementation detail.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("completedPointerTap wiring (T1)", () => {
  const shared = read("src/lib/completedPointerTap.ts");
  const n1a = read("src/lib/bottomTabFirstTapNav.ts");
  const f1 = read("src/lib/homeFilterFirstTap.ts");
  const bottomTab = read("src/components/BottomTab.tsx");
  const topBar = read("src/components/HomeTopBar.tsx");

  it("1. shared helper has no document listeners and no pointer-down action", () => {
    expect(shared).not.toContain("addEventListener");
    expect(shared).not.toContain("document.");
    expect(shared).toContain("shouldCommitCompletedPointerTap");
    expect(shared).toContain("shouldIgnoreClickAfterCompletedPointerTap");
    expect(shared).toContain("quietWindowScrollMomentum");
  });

  it("2. N1a wraps shared helper; preserves public API names and constants", () => {
    expect(n1a).toContain("shouldCommitCompletedPointerTap");
    expect(n1a).toContain("shouldIgnoreClickAfterCompletedPointerTap");
    expect(n1a).toContain("export function shouldCommitBottomTabPointerUp");
    expect(n1a).toContain("export function shouldIgnoreClickAfterPointerNav");
    expect(n1a).toContain("export function quietWindowScrollMomentum");
    expect(n1a).toContain("BOTTOM_TAB_TAP_MOVE_THRESHOLD_PX");
    expect(n1a).toContain("BOTTOM_TAB_CLICK_DEDUPE_MS");
  });

  it("3. F1 wraps shared helper; preserves public API names and constants", () => {
    expect(f1).toContain("shouldCommitCompletedPointerTap");
    expect(f1).toContain("shouldIgnoreClickAfterCompletedPointerTap");
    expect(f1).toContain("export function shouldCommitHomeFilterPointerUp");
    expect(f1).toContain("export function shouldIgnoreClickAfterHomeFilterPointer");
    expect(f1).toContain("export function quietHomeFilterScrollMomentum");
    expect(f1).toContain("HOME_FILTER_TAP_MOVE_THRESHOLD_PX");
    expect(f1).toContain("HOME_FILTER_CLICK_DEDUPE_MS");
  });

  it("4. BottomTab and HomeTopBar still import domain helpers (not shared directly)", () => {
    expect(bottomTab).toContain('from "../lib/bottomTabFirstTapNav"');
    expect(bottomTab).not.toContain("completedPointerTap");
    expect(topBar).toContain('from "../lib/homeFilterFirstTap"');
    expect(topBar).not.toContain("completedPointerTap");
  });

  it("5. N1a and F1 keep independent dedupe constant exports", () => {
    expect(n1a).toContain("BOTTOM_TAB_CLICK_DEDUPE_MS");
    expect(f1).toContain("HOME_FILTER_CLICK_DEDUPE_MS");
    expect(n1a).not.toContain("HOME_FILTER_CLICK_DEDUPE_MS");
    expect(f1).not.toContain("BOTTOM_TAB_CLICK_DEDUPE_MS");
  });
});
