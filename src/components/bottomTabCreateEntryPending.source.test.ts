/**
 * Create (+) pending feedback + single-flight wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("bottomTabCreateEntryPending", () => {
  const tab = read("components/BottomTab.tsx");
  const chooser = read("context/CreateChooserContext.tsx");
  const gate = read("hooks/useCreateDraftEntryGate.ts");

  it("sets Create pending synchronously before enterCreateAsDefaultPost", () => {
    expect(tab).toContain("beginCreateEntryPending");
    expect(tab).toContain("createEntryInFlightRef");
    expect(tab).toContain("createEntryPending");
    const createClick = tab.slice(
      tab.indexOf("enterCreateAsDefaultPost"),
      tab.indexOf("enterCreateAsDefaultPost") + 400
    );
    // Guard + pending must precede the entry call in the Create onClick path.
    expect(tab).toMatch(
      /if \(createEntryInFlightRef\.current\) return;[\s\S]{0,120}beginCreateEntryPending\(\);[\s\S]{0,80}enterCreateAsDefaultPost\(\)/
    );
    void createClick;
  });

  it("pending uses white-pill pulse with + visible; no spinner", () => {
    expect(tab).toContain('data-create-entry-pending');
    expect(tab).toContain("isCreateEntryPending");
    expect(tab).toContain("bottom-tab-create-entry-pending");
    expect(tab).toContain("PiPlusBold");
    expect(tab).toContain("faceActive && createRouteActive");
    expect(tab).not.toContain("isActive && createRouteActive");
    expect(tab).toContain("PiPlusSquareFill");
    expect(tab).not.toContain("animate-spin");
    expect(tab).not.toMatch(
      /isCreateEntryPending[\s\S]{0,120}animate-spin/
    );
    const css = read("index.css");
    expect(css).toContain("bottom-tab-create-entry-pending-pulse");
    expect(css).toMatch(
      /\.bottom-tab-create-entry-pending[\s\S]{0,200}prefers-reduced-motion/
    );
  });

  it("clears pending on Create route, draft dialog, path leave, failsafe, popstate", () => {
    expect(tab).toContain("clearCreateEntryPending");
    expect(tab).toContain("draftEntryGateOpen");
    expect(tab).toContain("BOTTOM_TAB_NAV_TRANSITION_FAILSAFE_MS");
    expect(tab).toContain("createEntryPendingPathRef");
    expect(tab).toMatch(
      /if \(inCreate \|\| draftEntryGateOpen\) \{\s*clearCreateEntryPending\(\)/
    );
    expect(tab).toContain("clearCreateEntryPending();");
  });

  it("does not start pending before auth (login modal path)", () => {
    // Pending is inside requireAuth → tryNavigateAwayFromCreate callback only.
    expect(tab).toMatch(
      /requireAuth\(\(\) =>\s*tryNavigateAwayFromCreate\(\(\) => \{[\s\S]*beginCreateEntryPending\(\)/
    );
  });

  it("exposes draftEntryGateOpen from CreateChooser without rewriting entry gate", () => {
    expect(chooser).toContain("draftEntryGateOpen");
    expect(chooser).toContain(
      "draftEntryGateOpen: draftEntryDialogProps.open"
    );
    expect(gate).toContain("navDelayMs");
    expect(chooser).toContain("navDelayMs: 0");
  });
});
