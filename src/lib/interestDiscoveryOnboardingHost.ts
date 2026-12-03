/**
 * Phase 4F.4 / 4F.6 — OnboardingWrapper orchestration for first-time Interest Discovery.
 * Pure decision/persist planning helpers (no React, no Supabase imports).
 */

import {
  EMPTY_INTEREST_ONBOARDING_SELECTION,
  buildInterestOnboardingCompleteOnlyPatch,
  buildInterestOnboardingContinuePatch,
  buildInterestOnboardingSkipPatch,
  isInterestDiscoveryOnboardingEligible,
  type InterestOnboardingPatchResult,
  type InterestOnboardingSelection,
} from "./interestDiscoveryOnboarding";
import type { InterestPreferences, InterestPreferencesPatch } from "./interestPreferences";

export type InterestOnboardingLoadResult =
  | { ok: true; preferences: InterestPreferences }
  | { ok: false; error?: string };

export type InterestOnboardingGateDecision =
  | { action: "show"; preferences: InterestPreferences }
  | {
      action: "enter_app";
      reason:
        | "gate_off"
        | "not_authenticated"
        | "missing_first_time_signal"
        | "load_failed"
        | "already_completed"
        | "ineligible";
    };

/**
 * After first-time profile completion + one prefs load attempt.
 * Load failure → enter_app (non-blocking). Never fabricates defaults here.
 */
export function decideInterestOnboardingGate(input: {
  isAuthenticated: boolean;
  firstTimeProfileCreationCompleted: boolean;
  backendEnabled: boolean;
  load: InterestOnboardingLoadResult;
}): InterestOnboardingGateDecision {
  if (!input.backendEnabled) {
    return { action: "enter_app", reason: "gate_off" };
  }
  if (!input.isAuthenticated) {
    return { action: "enter_app", reason: "not_authenticated" };
  }
  if (!input.firstTimeProfileCreationCompleted) {
    return { action: "enter_app", reason: "missing_first_time_signal" };
  }
  if (!input.load.ok) {
    return { action: "enter_app", reason: "load_failed" };
  }

  const preferences = input.load.preferences;
  const eligible = isInterestDiscoveryOnboardingEligible({
    isAuthenticated: true,
    firstTimeProfileCreationCompleted: true,
    backendEnabled: true,
    preferences,
    preferencesLoadSucceeded: true,
  });

  if (!eligible) {
    if (preferences.interest_onboarding_completed === true) {
      return { action: "enter_app", reason: "already_completed" };
    }
    return { action: "enter_app", reason: "ineligible" };
  }

  return { action: "show", preferences };
}

export type InterestOnboardingPersistMode = "continue" | "skip";

/**
 * Build the single RPC patch for Continue or Skip.
 * Continue merges Interested + Not Interested + marks complete in one patch.
 * Skip / empty Continue → completion flag only (never empty array wipe).
 */
export function planInterestOnboardingPersist(
  existing: InterestPreferences,
  selection: InterestOnboardingSelection | null | undefined,
  mode: InterestOnboardingPersistMode
): InterestOnboardingPatchResult {
  if (mode === "skip") {
    return { ok: true, patch: buildInterestOnboardingSkipPatch() };
  }
  return buildInterestOnboardingContinuePatch(
    existing,
    selection ?? EMPTY_INTEREST_ONBOARDING_SELECTION
  );
}

/** Empty Continue uses the complete-only patch (same as Skip). */
export function planInterestOnboardingEmptyContinue(): InterestPreferencesPatch {
  return buildInterestOnboardingCompleteOnlyPatch();
}

/**
 * Stale-response guard for load/save across sign-out and account switch.
 */
export function isInterestOnboardingSessionCurrent(input: {
  sessionUserId: string | null;
  activeUserId: string | null | undefined;
  requestId: number;
  latestRequestId: number;
}): boolean {
  const { sessionUserId, activeUserId, requestId, latestRequestId } = input;
  if (!sessionUserId || !activeUserId) return false;
  if (sessionUserId !== activeUserId) return false;
  if (requestId !== latestRequestId) return false;
  return true;
}

/**
 * After a persist failure, a second Skip may escape without claiming success.
 */
export function shouldAllowInterestOnboardingEscape(
  persistFailureCount: number
): boolean {
  return persistFailureCount >= 1;
}
