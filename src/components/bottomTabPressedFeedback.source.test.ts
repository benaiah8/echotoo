/**
 * BottomTab PRESSED feedback + N1a first-tap navigation contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("BottomTab pressed feedback (source)", () => {
  const tab = read("components/BottomTab.tsx");

  it("tracks pressedIndex on primary pointerdown and clears on up/cancel/leave/blur", () => {
    expect(tab).toContain("const [pressedIndex, setPressedIndex]");
    expect(tab).toContain("onPointerDown={(e) => {");
    expect(tab).toContain("if (e.button !== 0) return;");
    expect(tab).toContain("setPressedIndex(index)");
    expect(tab).toContain("onPointerUp={(e) => {");
    expect(tab).toContain("clearPressed()");
    expect(tab).toContain("onPointerCancel={clearPressTracking}");
    expect(tab).toContain("onPointerLeave={clearPressTracking}");
    expect(tab).toContain("onBlur={clearPressed}");
    expect(tab).toContain('data-bottom-tab-pressed={isPressed ? "true" : undefined}');
  });

  it("keeps PRESSED styling distinct from route ACTIVE chrome", () => {
    expect(tab).toContain("pressedInactiveClass");
    expect(tab).toContain("pressedActiveCueClass");
    expect(tab).toContain("color-mix(in_oklab,var(--text)_12%,transparent)");
    expect(tab).toContain("opacity-90");
    // ACTIVE remains route/chooser derived.
    expect(tab).toContain("const activeIconIndex = createChooserOpen ? 2 : getActiveIconIndex()");
    expect(tab).toContain("const isActive = activeIconIndex === index");
    expect(tab).toContain("bottom-tab-feed-notif-active-bg");
  });

  it("does not introduce optimistic route selection, pressed delays, or hold-slide", () => {
    expect(tab).not.toContain("optimistic");
    expect(tab).not.toContain("pendingTab");
    expect(tab).not.toContain("hold-slide");
    expect(tab).not.toContain("setPointerCapture");
    // Pressed clear is synchronous handlers — no delayed clearPressed timer.
    const pressedStart = tab.indexOf("const [pressedIndex, setPressedIndex]");
    const pressedEnd = tab.indexOf("const [transitionIndex, setTransitionIndex]");
    const pressedBlock = tab.slice(
      pressedStart,
      pressedEnd > pressedStart ? pressedEnd : tab.indexOf("data-bottom-tab-pressed")
    );
    expect(pressedBlock).toContain("clearPressed");
    expect(pressedBlock).not.toContain("setTimeout");
    expect(pressedBlock).not.toContain("setInterval");
  });

  it("preserves auth, create leave, and re-tap refresh navigation contracts", () => {
    expect(tab).toContain("requireAuth");
    expect(tab).toContain("tryNavigateAwayFromCreate");
    expect(tab).toContain("handleProtectedClick");
    expect(tab).toContain("HOME_TAB_REFRESH_EVENT");
    expect(tab).toContain("PEOPLE_TAB_REFRESH_EVENT");
    expect(tab).toContain("MESSAGES_TAB_REFRESH_EVENT");
    expect(tab).toContain("PROFILE_TAB_REFRESH_EVENT");
    expect(tab).toContain("enterCreateAsDefaultPost");
    expect(tab).toContain("item.onClick()");
  });

  it("N1a: navigates on committed pointer-up, keeps click for a11y, dedupes click", () => {
    expect(tab).toContain("shouldCommitBottomTabPointerUp");
    expect(tab).toContain("shouldIgnoreClickAfterPointerNav");
    expect(tab).toContain("quietWindowScrollMomentum");
    expect(tab).toContain("lastPointerNavAtRef");
    expect(tab).toContain("pressOriginRef");
    // Must not navigate on pointer-down alone.
    const downAt = tab.indexOf("onPointerDown={(e) => {");
    const downBlock = tab.slice(downAt, downAt + 700);
    expect(downBlock).toContain("setPressedIndex(index)");
    expect(downBlock).toContain("quietWindowScrollMomentum()");
    expect(downBlock).not.toContain("item.onClick()");
    expect(tab).toContain("onClick={() => {");
  });

  it("does not edit PersistentTabContainer from this surface", () => {
    expect(tab).not.toContain("PersistentTabContainer");
    expect(tab).not.toContain("useTabActive");
  });
});
