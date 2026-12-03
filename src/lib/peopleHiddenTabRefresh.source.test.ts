/**
 * People Fix 1: Group Up / Open Plans pause automatic soft refresh while People is hidden.
 * Mirrors Duo `useTabActive("people")` gating without disabling hook `enabled`.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("People hidden-tab refresh pause (Group Up + Open Plans)", () => {
  const group = read("hooks/useGroupUpCandidates.ts");
  const openPlan = read("hooks/useOpenPlanCandidates.ts");
  const pairUp = read("hooks/usePairUpCandidates.ts");

  it("Group Up gates hydrate soft-stale on peopleActive", () => {
    expect(group).toContain('useTabActive("people")');
    expect(group).toContain("const peopleActive = useTabActive(\"people\")");
    expect(group).toContain("if (!peopleActive) return;");
    expect(group).toContain("peopleActive, revalidate");
    expect(group).toContain("isGroupUpDeckSoftStale");
    // Do not disable the hook when the tab is hidden.
    expect(group).not.toMatch(/enabled:\s*peopleActive/);
    expect(group).not.toMatch(/enabled\s*=\s*.*peopleActive/);
  });

  it("Open Plans gates hydrate soft-stale and cache-subscriber revalidation", () => {
    expect(openPlan).toContain('useTabActive("people")');
    expect(openPlan).toContain("if (!peopleActive) return;");
    expect(openPlan).toContain("peopleActive, revalidate");
    expect(openPlan).toContain("if (!peopleActiveRef.current) return;");
    expect(openPlan).toContain("subscribeOpenPlanCache");
    expect(openPlan).toContain("isOpenPlanDeckSoftStale");
    expect(openPlan).not.toMatch(/enabled:\s*peopleActive/);
    expect(openPlan).not.toMatch(/enabled\s*=\s*.*peopleActive/);
  });

  it("Duo/Discover peopleActive gating remains intact", () => {
    expect(pairUp).toContain('useTabActive("people")');
    expect(pairUp).toContain("if (!peopleActive) return;");
    expect(pairUp).toContain("if (!peopleActiveRef.current) return;");
    expect(pairUp).toContain("subscribePairUpDeckCache");
    expect(pairUp).toContain("maybeRevalidateIfStale");
  });

  it("N1b: soft-stale is deferred after first paint; cold revalidate stays immediate", () => {
    for (const src of [pairUp, group, openPlan]) {
      expect(src).toContain("scheduleAfterPeopleFirstPaint");
      expect(src).toContain(
        "N1b: soft-stale refresh is noncritical — paint retained deck first."
      );
      expect(src).toContain("void revalidate(false)");
      expect(src).toContain("cancelDeferred?.()");
      // Soft-stale must not fire inline on the same turn as activation.
      expect(src).not.toMatch(
        /is(?:PairUp|GroupUp|OpenPlan)DeckSoftStale\([\s\S]{0,120}void revalidate\(true\);\n\s*\}/
      );
    }
  });

  it("manual refresh / hardRefresh / loadMore remain available", () => {
    for (const src of [group, openPlan]) {
      expect(src).toContain("hardRefresh");
      expect(src).toContain("loadMore");
      expect(src).toMatch(/refresh:\s*\(\)\s*=>/);
    }
    expect(pairUp).toContain("hardRefresh");
    expect(pairUp).toContain("loadMore");
  });
});
