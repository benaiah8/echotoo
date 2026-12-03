/**
 * Reload-to-top vs tab-return scroll contracts (N3b fix).
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("homeBrowseReloadScrollInit contracts (source)", () => {
  const home = read("src/pages/HomePage.tsx");
  const helpers = read("src/lib/homeBrowseScrollPosition.ts");
  const profile = read("src/pages/OwnProfilePage.tsx");
  const bottom = read("src/components/BottomTab.tsx");

  it("1. helpers define init active / complete / pin without timers", () => {
    expect(helpers).toContain("isHomeBrowseReloadScrollInitActive");
    expect(helpers).toContain("shouldCompleteHomeBrowseReloadScrollInit");
    expect(helpers).toContain("planHomeBrowseReloadInitFeedKeyScroll");
    expect(helpers).toContain("interestPrefsReady");
    expect(helpers).not.toMatch(
      /shouldCompleteHomeBrowseReloadScrollInit[\s\S]{0,400}setTimeout/
    );
  });

  it("2. HomePage releases init only after prefs ready + top applied", () => {
    expect(home).toContain("shouldCompleteHomeBrowseReloadScrollInit");
    expect(home).toContain("homeReloadTopAppliedRef.current");
    expect(home).toContain("interestPrefsReady");
    const completeAt = home.indexOf(
      "End reload scroll init once interest prefs are ready"
    );
    const mountAt = home.indexOf(
      "Document reload init: storage restore stays suppressed"
    );
    expect(completeAt).toBeGreaterThan(mountAt);
  });

  it("3. warm shell restore path still present for tab return", () => {
    expect(home).toContain("source: \"shell_restore\"");
    expect(home).toContain("resolveHomeBrowseScrollYForRestore");
    expect(home).toContain("!wasVisible && nowVisible");
  });

  it("4. Profile scroll ownership stays on OwnProfilePage", () => {
    expect(profile).toMatch(/scroll/i);
    expect(home).not.toContain("OwnProfilePage");
  });

  it("5. Create return / BottomTab not modified by this scroll fix", () => {
    expect(bottom).not.toContain("homeBrowseReloadScrollInit");
    expect(bottom).not.toContain("isHomeBrowseReloadScrollInitActive");
    expect(home).not.toContain("Paths.create");
  });

  it("6. ProgressiveFeed N3a activation gate untouched by this change", () => {
    const feed = read("src/components/ProgressiveFeed.tsx");
    expect(feed).toContain("activationReadyRef");
    expect(feed).toContain("shouldApplyStagedItemsAppend");
    expect(home).not.toContain("cancelActivationGate");
  });
});
