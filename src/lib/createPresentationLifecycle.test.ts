import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Create presentation does not run the operational lifecycle", () => {
  const layout = read("src/components/create/CreateFlowLayout.tsx");
  const provider = read("src/components/create/CreatePostMediaProvider.tsx");
  const page = read("src/pages/CreateFinalizePage.tsx");
  const activities = read("src/hooks/useCreateDraftActivitiesState.ts");
  const shell = read("src/components/create/CreateFinalizeComposerShell.tsx");
  const container = read("src/router/PersistentTabContainer.new.tsx");

  it("keeps history, hydration, and draft writes behind the operational gate", () => {
    expect(layout).toContain('activation = "operational"');
    expect(layout).toContain("operational ? <CreateFlowHistoryBoundary /> : null");
    expect(provider).toContain("if (!operationalRef.current) return");
    expect(provider).toContain("operational ? ensureDraftMediaOrderPersisted() : []");
    expect(page).toContain("if (presenting) return");
    expect(page).toContain('{ persist: !presenting }');
    expect(activities).toContain("if (!persist) return");
    expect(shell).toContain("if (exiting || contained) return");
    expect(shell).toContain("usePageBackgroundScrollLock(!contained)");
  });

  it("shows the real composer during a swipe and commits through the existing gate", () => {
    expect(container).toContain('activation="presentation"');
    expect(container).toContain("<CreateFinalizePage />");
    expect(container).toContain('plan.kind === "enter-create"');
    expect(container).toContain('plan.kind === "request-leave"');
    expect(container).toContain("pointerEvents: \"none\"");
  });
});
