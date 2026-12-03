/**
 * BottomTab TRANSITIONING feedback: genuine navigate highlight until paint ack.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("BottomTab nav transition feedback (source)", () => {
  const tab = read("components/BottomTab.tsx");
  const css = read("index.css");
  const helper = read("lib/bottomTabNavTransition.ts");

  it("keeps PRESSED lifecycle intact and separate from TRANSITIONING", () => {
    expect(tab).toContain("const [pressedIndex, setPressedIndex]");
    expect(tab).toContain("onPointerDown={(e) => {");
    expect(tab).toContain("onPointerUp={(e) => {");
    expect(tab).toContain("clearPressed()");
    expect(tab).toContain("onPointerCancel={clearPressTracking}");
    expect(tab).toContain("onPointerLeave={clearPressTracking}");
    expect(tab).toContain("onBlur={clearPressed}");
    expect(tab).toContain('data-bottom-tab-pressed={isPressed ? "true" : undefined}');
    expect(tab).toContain("const [transitionIndex, setTransitionIndex]");
    expect(tab).toContain("data-bottom-tab-transitioning=");
    expect(tab).toContain('isTransitioning ? "true" : undefined');
  });

  it("starts transition only on genuine navigate destinations", () => {
    expect(tab).toContain("beginTabTransition(0)");
    expect(tab).toContain("navigate(homePath)");
    expect(tab).toContain("beginTabTransition(1)");
    expect(tab).toContain("navigate(Paths.people)");
    expect(tab).toContain("beginTabTransition(3)");
    expect(tab).toContain("navigate(Paths.messages)");
    expect(tab).toContain("beginTabTransition(4)");
    expect(tab).toContain("navigate(Paths.profileMe)");
    // Create chooser / re-tap refresh must not begin transition.
    const createClick = tab.slice(
      tab.indexOf("enterCreateAsDefaultPost"),
      tab.indexOf("enterCreateAsDefaultPost") + 80
    );
    expect(tab).toContain("enterCreateAsDefaultPost();");
    expect(createClick).not.toContain("beginTabTransition");
    expect(tab).toContain("HOME_TAB_REFRESH_EVENT");
    expect(tab).toMatch(
      /onHome\)[\s\S]*?HOME_TAB_REFRESH_EVENT[\s\S]*?return;\s*\}/
    );
  });

  it("clears on paint opportunity, failsafe, popstate, leave dismiss, unmount", () => {
    expect(tab).toContain("scheduleBottomTabNavPaintAck");
    expect(tab).toContain("activeIconIndex !== transitionIndex");
    expect(tab).toContain("BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS");
    expect(tab).toContain('window.addEventListener("popstate"');
    expect(tab).toContain("clearTabTransition()");
    expect(tab).toContain("CREATE_FLOW_LEAVE_DIALOG_DISMISS_EVENT");
    expect(helper).toContain("scheduleBottomTabNavPaintAck");
  });

  it("uses CSS pulse accent distinct from ACTIVE and respects reduced motion", () => {
    expect(tab).toContain('className="bottom-tab-nav-transition"');
    expect(tab).toContain("transitioningInactiveClass");
    expect(css).toContain(".bottom-tab-nav-transition");
    expect(css).toContain("pointer-events: none");
    expect(css).toContain("@keyframes bottom-tab-nav-transition-pulse");
    expect(css).toMatch(
      /\.bottom-tab-nav-transition[\s\S]*?@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation:\s*none/
    );
  });

  it("does not claim verified screen readiness or change router/PTC", () => {
    expect(tab).not.toContain("PersistentTabContainer");
    expect(tab).not.toContain("useTabActive");
    expect(helper).toContain("not verified screen data readiness");
    expect(tab).not.toContain("optimisticActive");
    expect(tab).not.toContain("hold-slide");
  });

  it("preserves auth and create leave contracts without false success", () => {
    expect(tab).toContain("requireAuth");
    expect(tab).toContain("handleProtectedClick");
    expect(tab).toContain("tryNavigateAwayFromCreate");
    expect(tab).toContain("onProtectedTabClickLoggedOut");
    // beginTabTransition must sit inside callbacks that only run when nav proceeds.
    expect(tab).toMatch(
      /requireAuth\(\(\)\s*=>\s*\{[\s\S]*?beginTabTransition\(1\)[\s\S]*?navigate\(Paths\.people\)/
    );
  });
});
