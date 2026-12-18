/**
 * Phase C3 — shared Open Plan create/request photo gate.
 * Reuses Phase C1 eligibility + required prompt; continue never auto-mutates.
 */
import toast from "react-hot-toast";
import { getProfileByUserId } from "../api/services/follows";
import { isPeopleConnectProfilePhotoRequiredError } from "./people/peopleConnectHardening";
import {
  openRequiredPhotoParticipationPrompt,
  resolveRequiredPhotoParticipation,
} from "./peoplePhotoPromptPolicy";
import { REQUIRED_PHOTO_ELIGIBILITY_UNKNOWN_TOAST } from "./pairUpPhotoPromptCopy";
import { getCachedViewerProfileForPhotoPrompt } from "./resolveViewerProfileForPhotoPrompt";

/** True when cache confirms ≥1 qualifying uploaded photo. */
export function authorizeOpenPlanPhotoParticipation(userId: string): boolean {
  return resolveRequiredPhotoParticipation(userId).status === "allow";
}

/**
 * Pre-action gate for new Open Plan create/request.
 * @returns true when the caller may proceed with the mutation / composer open.
 */
export function ensureOpenPlanPhotoParticipation(args: {
  userId: string;
  intentKey: string;
  onDismiss?: () => void;
}): boolean {
  const decision = resolveRequiredPhotoParticipation(args.userId);
  if (decision.status === "allow") return true;
  if (decision.status === "unknown") {
    void getProfileByUserId(args.userId).catch(() => {});
    toast.error(REQUIRED_PHOTO_ELIGIBILITY_UNKNOWN_TOAST);
    return false;
  }
  openRequiredPhotoParticipationPrompt({
    intentKey: args.intentKey,
    profile: decision.profile,
    onDismiss: args.onDismiss,
  });
  return false;
}

/**
 * Backend `profile_photo_required` recovery — not stale-card removal.
 * @returns true when the error was handled as a photo policy skip.
 */
export function recoverOpenPlanPhotoRequiredError(
  err: unknown,
  args: { userId: string; intentKey: string },
): boolean {
  if (!isPeopleConnectProfilePhotoRequiredError(err)) return false;
  const profile = getCachedViewerProfileForPhotoPrompt(args.userId);
  if (profile) {
    openRequiredPhotoParticipationPrompt({
      intentKey: args.intentKey,
      profile,
      recovery: true,
    });
  } else {
    void getProfileByUserId(args.userId).catch(() => {});
  }
  return true;
}
