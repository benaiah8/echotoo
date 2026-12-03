/**
 * P10a hook contracts — suspend, reset, no competing scroll listener.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), "src", rel), "utf8");
}

describe("P10a usePeopleDiscoverAppearanceFocus (source)", () => {
  const hook = read("hooks/usePeopleDiscoverAppearanceFocus.ts");
  const combined = read("pages/people/PeopleDiscoverCombinedBody.tsx");
  const today = read("pages/people/PeopleDiscoverTodayBody.tsx");

  it("1. piggybacks noteScroll on existing onScroll (no addEventListener)", () => {
    expect(hook).toContain("noteScroll");
    expect(hook).not.toContain("addEventListener");
    expect(combined).toContain("noteAppearanceFocusScroll()");
    expect(today).toContain("noteAppearanceFocusScroll()");
  });

  it("2. clears focus when hidden and on resetKey", () => {
    expect(hook).toContain("if (opts.visible) return;");
    expect(hook).toContain("setFocusedAppearanceKey(null)");
    expect(hook).toContain("opts.resetKey");
  });

  it("3. rAF-coalesces rapid scroll updates", () => {
    expect(hook).toContain("requestAnimationFrame");
    expect(hook).toContain("if (rafRef.current !== 0) return");
  });

  it("4. does not call seen APIs", () => {
    expect(hook).not.toContain("markPeople");
    expect(hook).not.toContain("pairUpSeen");
    expect(hook).not.toContain("recordSeen");
    expect(hook).not.toContain("onRowVisible");
  });

  it("5. can suspend contentCount reconcile during progressive staging", () => {
    expect(hook).toContain("suspendContentCountReconcile");
    expect(combined).toContain("suspendContentCountReconcile");
  });
});
