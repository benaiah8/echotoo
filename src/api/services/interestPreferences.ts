/**
 * Interest discovery preferences — Phase 1 client API (storage only).
 * Owner-only via get_my_interest_preferences / set_my_interest_preferences.
 * Does not change feed/People queries or public profile selects.
 */

import { supabase } from "../../lib/supabaseClient";
import {
  DEFAULT_INTEREST_PREFERENCES,
  type InterestPreferences,
  type InterestPreferencesPatch,
  normalizeInterestTagArray,
  parseInterestPreferences,
} from "../../lib/interestPreferences";
import { getViewerAuthUserId } from "./follows";

export type {
  InterestPreferences,
  InterestPreferencesPatch,
} from "../../lib/interestPreferences";
export { DEFAULT_INTEREST_PREFERENCES } from "../../lib/interestPreferences";

async function requireSessionUserId(): Promise<string> {
  const userId = await getViewerAuthUserId();
  if (!userId) {
    throw new Error("Not authenticated");
  }
  return userId;
}

function throwRpcError(error: unknown): never {
  if (error && typeof error === "object" && "message" in error) {
    const msg = (error as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) {
      throw new Error(msg);
    }
  }
  if (error instanceof Error) throw error;
  throw new Error("Interest preferences request failed");
}

/**
 * Read the authenticated user's interest preferences.
 * Uses defaults when the RPC payload is somehow empty (should not happen after migration).
 */
export async function getMyInterestPreferences(): Promise<InterestPreferences> {
  await requireSessionUserId();

  const { data, error } = await supabase.rpc("get_my_interest_preferences");
  if (error) throwRpcError(error);

  const parsed = parseInterestPreferences(data);
  if (parsed) return parsed;
  return { ...DEFAULT_INTEREST_PREFERENCES };
}

/**
 * Partial save. Omitted fields are left unchanged server-side (NULL args).
 * Tag arrays are normalized client-side first; empty array clears that list.
 */
export async function saveMyInterestPreferences(
  patch: InterestPreferencesPatch
): Promise<InterestPreferences> {
  await requireSessionUserId();

  const args: Record<string, unknown> = {};

  if (patch.home_interested_tags !== undefined) {
    args.p_interested_tags = normalizeInterestTagArray(
      patch.home_interested_tags
    );
  }
  if (patch.home_excluded_tags !== undefined) {
    args.p_excluded_tags = normalizeInterestTagArray(patch.home_excluded_tags);
  }
  if (patch.home_include_untagged !== undefined) {
    args.p_include_untagged = patch.home_include_untagged;
  }
  if (patch.apply_interests_to_people !== undefined) {
    args.p_apply_interests_to_people = patch.apply_interests_to_people;
  }
  if (patch.interest_onboarding_completed !== undefined) {
    args.p_interest_onboarding_completed = patch.interest_onboarding_completed;
  }

  if (Object.keys(args).length === 0) {
    return getMyInterestPreferences();
  }

  const { data, error } = await supabase.rpc(
    "set_my_interest_preferences",
    args
  );
  if (error) throwRpcError(error);

  const parsed = parseInterestPreferences(data);
  if (!parsed) {
    throw new Error("Invalid interest preferences response");
  }
  return parsed;
}

/** Clear Interested tags only. */
export async function clearMyInterestedTags(): Promise<InterestPreferences> {
  return saveMyInterestPreferences({ home_interested_tags: [] });
}

/** Clear Not Interested / excluded tags only. */
export async function clearMyExcludedTags(): Promise<InterestPreferences> {
  return saveMyInterestPreferences({ home_excluded_tags: [] });
}

export async function setMyIncludeUntagged(
  include: boolean
): Promise<InterestPreferences> {
  return saveMyInterestPreferences({ home_include_untagged: include });
}

export async function setMyApplyInterestsToPeople(
  enabled: boolean
): Promise<InterestPreferences> {
  return saveMyInterestPreferences({ apply_interests_to_people: enabled });
}

export async function markInterestOnboardingComplete(): Promise<InterestPreferences> {
  return saveMyInterestPreferences({ interest_onboarding_completed: true });
}
