/**
 * Create return-to-origin wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("createFlowReturnLocationWiring", () => {
  const gate = read("hooks/useCreateDraftEntryGate.ts");
  const finalize = read("pages/CreateFinalizePage.tsx");
  const router = read("router/AppRouter.tsx");
  const helper = read("lib/createFlowReturnLocation.ts");

  it("entry gate captures createReturnLocation on navigateToCreatePost", () => {
    expect(gate).toContain("captureCreateReturnLocation");
    expect(gate).toContain("CREATE_RETURN_LOCATION_STATE_KEY");
    expect(gate).toContain("useLocation");
    expect(gate).toMatch(
      /navigate\(buildCreateFinalizeUrl[\s\S]{0,200}state:/
    );
  });

  it("new-post leave uses resolveCreateLeaveDestination with replace", () => {
    expect(finalize).toContain("resolveCreateLeaveDestination");
    expect(finalize).toContain("withCreateReturnLocationState");
    expect(finalize).toContain(
      "resolveCreateLeaveDestination(location.state)"
    );
    const leaveStart = finalize.indexOf("const handleLeaveCreateFlow");
    const leaveFn = finalize.slice(leaveStart, leaveStart + 1200);
    expect(leaveFn).toContain("resolveCreateLeaveDestination(location.state)");
    expect(leaveFn).toContain("replace: true");
    expect(leaveFn).toContain("if (isEditMode)");
    expect(leaveFn).toContain("nav(appHomePath())");
  });

  it("does not fold Create into effectiveBackground or change underlay", () => {
    expect(router).toContain("Create must NOT use effectiveBackground");
    expect(router).toContain("tabsCovered={isCreateRoute}");
    expect(router).toContain("backgroundPath={effectiveBackground?.pathname}");
    expect(router).not.toContain("isCreateRoute ? effectiveBackground");
    expect(helper).not.toContain("effectiveBackground");
  });

  it("validates with interactive tab helpers; rejects create paths", () => {
    expect(helper).toContain("isInteractiveAppTabPath");
    expect(helper).toContain("isCreateFlowPath");
    expect(helper).toContain("isEligibleCreateReturnPath");
  });
});
