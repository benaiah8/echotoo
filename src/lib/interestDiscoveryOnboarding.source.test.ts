/**
 * Phase 4F.7 — InterestDiscoveryOnboarding UI source contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("InterestDiscoveryOnboarding (Phase 4F.7)", () => {
  const ui = () =>
    read("src/components/onboarding/InterestDiscoveryOnboarding.tsx");
  const helpers = () => read("src/lib/interestDiscoveryOnboarding.ts");
  const wrapper = () =>
    read("src/components/onboarding/OnboardingWrapper.tsx");

  it("footer is side-by-side Skip | Continue with safe-area-bottom-layout", () => {
    const src = ui();
    expect(src).toContain('data-interest-onboarding-footer-row="true"');
    expect(src).toContain("data-interest-onboarding-skip");
    expect(src).toContain("data-interest-onboarding-continue");
    expect(src).toContain("Skip for now");
    expect(src).toContain("Continue");
    // Skip appears before Continue in footer row.
    const footerIdx = src.indexOf('data-interest-onboarding-footer-row="true"');
    const skipIdx = src.indexOf(
      'data-interest-onboarding-skip="true"',
      footerIdx
    );
    const continueIdx = src.indexOf(
      'data-interest-onboarding-continue="true"',
      footerIdx
    );
    expect(footerIdx).toBeGreaterThan(-1);
    expect(skipIdx).toBeGreaterThan(footerIdx);
    expect(continueIdx).toBeGreaterThan(skipIdx);
    expect(src).toContain("--safe-area-bottom-layout");
    expect(src).toContain('data-interest-discovery-onboarding-ui="4f7"');
  });

  it("centers content vertically; search has amber emphasis; labeled mode buttons", () => {
    const src = ui();
    expect(src).toContain("justify-center");
    expect(src).toContain("border-amber-400/55");
    expect(src).toContain("style={{ fontSize: 16 }}");
    expect(src).toContain("placeholder:text-[var(--text)]/55");
    expect(src).toContain('data-interest-onboarding-mode-selector="true"');
    expect(src).toMatch(/>\s*Interested\s*</);
    expect(src).toMatch(/>\s*Not Interested\s*</);
    expect(src).not.toContain("PiCheck");
    expect(src).not.toContain("PiX");
    // Search below suggestions.
    const suggestionsIdx = src.indexOf(
      'data-interest-onboarding-suggestions="true"'
    );
    const searchIdx = src.indexOf('data-interest-onboarding-search="true"');
    expect(searchIdx).toBeGreaterThan(suggestionsIdx);
  });

  it("top panels activate browse mode without mutating draft alone", () => {
    const src = ui();
    expect(src).toContain('aria-label="Switch to Interested mode"');
    expect(src).toContain('aria-label="Switch to Not Interested mode"');
    expect(src).toContain("data-interest-onboarding-panel-active");
    expect(src).toContain("activateMode(\"interested\")");
    expect(src).toContain("activateMode(\"excluded\")");
    // Mode switch helper only setBrowseMode — not addInterestedTag.
    expect(src).toMatch(
      /const activateMode = \(mode: PreferenceBrowseMode\) => \{\s*if \(busy\) return;\s*setBrowseMode\(mode\);\s*\};/
    );
  });

  it("keeps dual-list helpers, exclusion helpers, no create-tag / no writes", () => {
    const src = ui();
    const h = helpers();
    expect(src).toContain("addInterestedTag");
    expect(src).toContain("addExcludedTag");
    expect(src).toContain("homeInterestFilterDraft");
    expect(src).toContain("useBoundedTagCatalogBrowser");
    expect(src).not.toContain("create-from-search");
    expect(src).not.toContain("Create #");
    expect(src).not.toContain("formatBoundedTagUseCount");
    expect(src).not.toContain("saveMyInterestPreferences");
    expect(src).not.toContain("useNavigate");
    expect(h).toContain("buildInterestOnboardingContinuePatch");
    expect(h).toContain("firstTimeProfileCreationCompleted");
  });

  it("page shell provides 100dvh; DEV preview remnants removed", () => {
    expect(wrapper()).toContain("h-[100dvh] max-h-[100dvh]");
    expect(wrapper()).toContain("InterestDiscoveryOnboarding");
    expect(ui()).toContain("h-full min-h-0");
    expect(ui()).not.toContain("__echoInterestOnboardingPreview");
    expect(ui()).not.toContain("Interest OB preview");
    const main = read("src/main.tsx");
    expect(main).not.toContain("registerInterestDiscoveryOnboardingDevPreview");
    expect(main).not.toContain("interestDiscoveryOnboardingDevPreview");
  });
});
