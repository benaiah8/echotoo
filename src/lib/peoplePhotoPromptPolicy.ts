import {
  PHOTO_REJECTION_RECOVERY_PROMPT_DESCRIPTION,
  PHOTO_REJECTION_RECOVERY_PROMPT_TITLE,
  REQUIRED_PHOTO_PROMPT_DESCRIPTION,
  REQUIRED_PHOTO_PROMPT_TITLE,
} from "./pairUpPhotoPromptCopy";
import { openPairUpPhotoPrompt } from "./pairUpPhotoPromptStore";
import { clampPhotoCount } from "./profilePhotoQuickSetupPresentation";
import {
  PHOTO_PROMPT_INTERVAL_BY_COUNT,
  markPhotoPromptShown,
  shouldShowContextualPhotoPrompt,
} from "./peoplePhotoPromptCadence";
import {
  hasManagedOwnUploadedProfilePhoto,
  listManagedOwnUploadedProfilePhotos,
} from "./profilePhotoParticipationEligibility";
import {
  getCachedViewerProfileForPhotoPrompt,
  type ResolvedViewerProfileForPhotoPrompt,
} from "./resolveViewerProfileForPhotoPrompt";

export type PeoplePhotoPromptIntent =
  | "pair_up_join"
  | "people_connect"
  | "group_up_request"
  | "group_up_create"
  | "open_plan_request"
  | "open_plan_create";

/** Central on/off for each production participation intent. */
export const PEOPLE_PHOTO_PROMPT_ENABLED: Record<
  PeoplePhotoPromptIntent,
  boolean
> = {
  pair_up_join: true,
  people_connect: true,
  group_up_request: true,
  group_up_create: true,
  open_plan_request: true,
  open_plan_create: true,
};

/**
 * One own canonical managed avatar key in `profile_photos` satisfies soft
 * participation eligibility (aligned with C6A path rules; object existence
 * remains backend-authoritative).
 * Echo, Google, and arbitrary HTTPS never count. Cache-miss is `unknown`.
 */
export type ViewerPhotoEligibility = "unknown" | "no-photo" | "eligible";

export type PeoplePhotoPromptDecisionInput = {
  userId: string;
  intent: PeoplePhotoPromptIntent;
  photoCount: number;
  peopleSessionBypassed: boolean;
};

export { PHOTO_PROMPT_INTERVAL_BY_COUNT, markPhotoPromptShown };

/**
 * Cache-only soft participation eligibility (managed-own path provenance).
 * Never performs a Profile or Storage SELECT.
 * Echo / Google / HTTPS-only → `no-photo`.
 */
export function resolveViewerPhotoEligibility(
  userId: string,
): ViewerPhotoEligibility {
  if (!userId) return "unknown";
  const profile = getCachedViewerProfileForPhotoPrompt(userId);
  if (!profile) return "unknown";
  return hasManagedOwnUploadedProfilePhoto(profile.photos, userId)
    ? "eligible"
    : "no-photo";
}

/** True only when cache confirms ≥1 managed-own uploaded photo. */
export function viewerHasRequiredProfilePhoto(userId: string): boolean {
  return resolveViewerPhotoEligibility(userId) === "eligible";
}

/**
 * Soft contextual reminders stop once the member has any managed-own upload.
 * Callers must pass a participation photo count (not raw `profile_photos.length`).
 * Required-mode gates use eligibility separately.
 */
export function shouldStopContextualPhotoReminders(photoCount: number): boolean {
  return clampPhotoCount(photoCount) >= 1;
}

/** Managed-own uploaded count for cadence / reminder / participation decisions. */
export function qualifyingUploadedPhotoCount(
  photos: string[] | null | undefined,
  userId: string | null | undefined,
): number {
  return listManagedOwnUploadedProfilePhotos(photos, userId).length;
}

/** People tab participation intents that honor the in-session bypass. */
export function isPeopleParticipationPhotoPromptIntent(
  intent: PeoplePhotoPromptIntent,
): boolean {
  return intent !== "pair_up_join";
}

/**
 * Whether this production intent should offer the contextual photo prompt.
 * Does not fetch profile data — callers supply photoCount from cache.
 *
 * Phase A: reminders only for confirmed zero-photo members.
 */
export function shouldOfferContextualPhotoPrompt(
  input: PeoplePhotoPromptDecisionInput,
): boolean {
  const { userId, intent, photoCount, peopleSessionBypassed } = input;
  if (!userId) return false;
  if (!PEOPLE_PHOTO_PROMPT_ENABLED[intent]) return false;
  if (shouldStopContextualPhotoReminders(photoCount)) return false;
  if (
    peopleSessionBypassed &&
    isPeopleParticipationPhotoPromptIntent(intent)
  ) {
    return false;
  }
  return shouldShowContextualPhotoPrompt(userId, photoCount);
}

/**
 * Cache-first offer resolution for call sites.
 * Returns cached profile when prompt should show; null to proceed without prompt.
 * Never performs a Profile SELECT.
 *
 * Cache miss → null (unknown). Callers must not treat that as confirmed zero
 * for future required mutations; soft reminder path simply skips.
 *
 * Eligible viewers (≥1 managed-own upload) never receive soft reminders.
 */
export function resolvePhotoPromptOffer(
  userId: string,
  intent: PeoplePhotoPromptIntent,
  peopleSessionBypassed: boolean,
): ResolvedViewerProfileForPhotoPrompt | null {
  const profile = getCachedViewerProfileForPhotoPrompt(userId);
  if (!profile) return null;
  if (
    !shouldOfferContextualPhotoPrompt({
      userId,
      intent,
      photoCount: qualifyingUploadedPhotoCount(profile.photos, userId),
      peopleSessionBypassed,
    })
  ) {
    return null;
  }
  return profile;
}

/**
 * Cache-only soft gate for new restricted participation.
 * - `allow` — ≥1 managed-own uploaded photo key (path only; not object existence)
 * - `require_photo` — confirmed zero managed-own uploads (open required prompt)
 * - `unknown` — cache miss; do not authorize a mutation
 *
 * Never performs a Profile SELECT. Session soft-reminder bypass does not apply.
 */
export type RequiredPhotoParticipationDecision =
  | { status: "allow" }
  | { status: "unknown" }
  | {
      status: "require_photo";
      profile: ResolvedViewerProfileForPhotoPrompt;
    };

export function resolveRequiredPhotoParticipation(
  userId: string,
): RequiredPhotoParticipationDecision {
  if (!userId) return { status: "unknown" };
  const eligibility = resolveViewerPhotoEligibility(userId);
  if (eligibility === "eligible") return { status: "allow" };
  if (eligibility === "unknown") return { status: "unknown" };
  const profile = getCachedViewerProfileForPhotoPrompt(userId);
  if (!profile) return { status: "unknown" };
  return { status: "require_photo", profile };
}

export type OpenRequiredPhotoParticipationPromptArgs = {
  intentKey: string;
  profile: ResolvedViewerProfileForPhotoPrompt;
  title?: string;
  description?: string;
  /**
   * Backend `profile_photo_required` recovery. Continue stays locked until a
   * same-user photo write commits a new managed-own path.
   */
  recovery?: boolean;
  /** Fired on dismiss/cancel — release busy locks; never mutate. */
  onDismiss?: () => void;
};

/**
 * Opens the singleton required-photo prompt. Continue closes only — callers
 * must require a deliberate second tap to run the original action.
 * onDismiss also runs after a successful continue so busy locks clear without
 * auto-executing the original mutation.
 *
 * Pass `recovery: true` only from authoritative backend rejection handlers.
 */
export function openRequiredPhotoParticipationPrompt(
  args: OpenRequiredPhotoParticipationPromptArgs,
): boolean {
  const releaseLocks = () => {
    args.onDismiss?.();
  };
  const recovery = args.recovery === true;
  return openPairUpPhotoPrompt({
    intentKey: args.intentKey,
    profileId: args.profile.profileId,
    userId: args.profile.userId,
    photos: args.profile.photos,
    mode: "required",
    recovery,
    title:
      args.title ??
      (recovery
        ? PHOTO_REJECTION_RECOVERY_PROMPT_TITLE
        : REQUIRED_PHOTO_PROMPT_TITLE),
    description:
      args.description ??
      (recovery
        ? PHOTO_REJECTION_RECOVERY_PROMPT_DESCRIPTION
        : REQUIRED_PHOTO_PROMPT_DESCRIPTION),
    onContinue: () => {
      /* Deliberate re-tap of Connect / Heart / Join required. */
      releaseLocks();
    },
    onDismiss: releaseLocks,
  });
}
