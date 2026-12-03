/**
 * Phase 4F.4 — OnboardingWrapper ↔ InterestDiscoveryOnboarding wiring contracts.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("Interest Discovery onboarding integration (Phase 4F.4)", () => {
  const wrapper = () => read("src/components/onboarding/OnboardingWrapper.tsx");
  const profile = () =>
    read("src/components/profile/FullScreenProfileCreation.tsx");
  const host = () => read("src/lib/interestDiscoveryOnboardingHost.ts");
  const flags = () => read("src/lib/featureFlags.ts");
  const home = () => read("src/pages/HomePage.tsx");
  const feed = () => read("src/api/queries/getPublicFeed.ts");
  const appRouter = () => read("src/router/AppRouter.tsx");

  it("wires InterestDiscoveryOnboarding after first-time onComplete only", () => {
    const src = wrapper();
    expect(src).toContain("InterestDiscoveryOnboarding");
    expect(src).toContain("onComplete={handleFirstTimeProfileComplete}");
    expect(src).toContain("isFirstTime={true}");
    expect(src).toContain("decideInterestOnboardingGate");
    expect(src).toContain("getMyInterestPreferences");
    expect(src).toContain("saveMyInterestPreferences");
    expect(src).toContain("firstTimeProfileCreationCompleted");
  });

  it("FullScreenProfileCreation onComplete fires only for first-time success", () => {
    const src = profile();
    expect(src).toContain("if (isFirstTime && onComplete)");
    expect(src).toContain("onComplete()");
  });

  it("does not change SKIP_WELCOME_ONBOARDING or AppRouter / Home Feed", () => {
    expect(flags()).toContain("SKIP_WELCOME_ONBOARDING = true");
    const w = wrapper();
    expect(w).toContain("SKIP_WELCOME_ONBOARDING");
    expect(home()).not.toContain("InterestDiscoveryOnboarding");
    expect(feed()).not.toContain("InterestDiscoveryOnboarding");
    expect(appRouter()).not.toContain("InterestDiscoveryOnboarding");
  });

  it("uses session guards and duplicate-save prevention", () => {
    const src = wrapper();
    expect(src).toContain("isInterestOnboardingSessionCurrent");
    expect(src).toContain("interestSavingRef");
    expect(src).toContain("shouldAllowInterestOnboardingEscape");
    expect(host()).toContain("planInterestOnboardingPersist");
  });

  it("emits committed prefs after successful persist; no fabricated load defaults", () => {
    const src = wrapper();
    expect(src).toContain("emitInterestPreferencesCommitted");
    expect(src).toContain('"load_failed"');
    expect(src).not.toContain("DEFAULT_INTEREST_PREFERENCES");
  });

  it("preserves OAuth / deep-link listeners and profile-defaults sync", () => {
    const src = wrapper();
    expect(src).toContain("NATIVE_APPLE_SIGNIN_COMPLETE_EVENT");
    expect(src).toContain("PROFILE_DEFAULTS_STARTED_EVENT");
    expect(src).toContain("PROFILE_DEFAULTS_FINISHED_EVENT");
  });
});
