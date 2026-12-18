import { listQualifyingUploadedProfilePhotos } from "./avatarDisplayUrl";
import {
  PHOTO_REJECTION_RECOVERY_PROMPT_PRIMARY_LABEL,
  PHOTO_REJECTION_RECOVERY_PROMPT_TITLE,
  REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL,
  REQUIRED_PHOTO_PROMPT_TITLE,
} from "./pairUpPhotoPromptCopy";
import { listManagedOwnUploadedProfilePhotos } from "./profilePhotoParticipationEligibility";
import { PROFILE_PHOTOS_MAX, normalizeProfilePhotos } from "./profilePhotos";

export type PhotoPromptMode = "reminder" | "required";

export type ProfilePhotoPromptCtaPresentation = {
  photoCount: number;
  isComplete: boolean;
  showContinueAnyway: boolean;
  primaryLabel: string;
  primaryIsProminent: boolean;
  continueStyle: "subtle" | "medium" | "primary";
  /**
   * continue — close/resume
   * add_photo — open QuickSetup acquisition (slot available)
   * edit_profile — open replacement-capable Edit Profile (slots full)
   */
  primaryAction: "continue" | "add_photo" | "edit_profile";
};

export type ProfilePhotoPromptCtaOptions = {
  continueLabel?: string;
  continueAnywayLabel?: string;
  mode?: PhotoPromptMode;
  /** Viewer id — required for required-mode managed-own counts. */
  userId?: string | null;
  /** Backend rejection recovery — Continue locked until corrective write. */
  recovery?: boolean;
  /** Same-user photo write committed a new managed-own path. */
  recoveryResolved?: boolean;
};

export type ProfilePhotoPromptSentenceParts = {
  accent: string;
  rest: string;
  full: string;
};

export function clampPromptPhotoCount(count: number): number {
  return Math.max(0, Math.min(PROFILE_PHOTOS_MAX, count));
}

/** Display slots occupied (loadable faces) — used for full-slot routing. */
export function resolveDisplayPhotoSlotCount(
  photos: string[] | null | undefined,
): number {
  return clampPromptPhotoCount(
    listQualifyingUploadedProfilePhotos(photos).length,
  );
}

/**
 * Photo count used for CTA derivation.
 * Required mode counts managed-own uploaded keys only (not Google/Echo/HTTPS).
 * Reminder mode keeps raw normalized length for soft-nudge compatibility.
 * Recovery unresolved ignores managed count for Continue unlock.
 */
export function resolveProfilePhotoPromptCtaCount(
  photos: string[] | null | undefined,
  mode: PhotoPromptMode = "reminder",
  userId?: string | null,
  options?: { recovery?: boolean; recoveryResolved?: boolean },
): number {
  if (mode === "required" && options?.recovery && !options.recoveryResolved) {
    return 0;
  }
  if (mode === "required") {
    return clampPromptPhotoCount(
      listManagedOwnUploadedProfilePhotos(photos, userId).length,
    );
  }
  return clampPromptPhotoCount(normalizeProfilePhotos(photos).length);
}

/**
 * Derive CTA from raw profile_photos using managed-own participation for
 * required mode (same rule as eligibility / store continue).
 */
export function deriveProfilePhotoPromptCtaFromPhotos(
  photos: string[] | null | undefined,
  options: ProfilePhotoPromptCtaOptions = {},
): ProfilePhotoPromptCtaPresentation {
  const mode = options.mode ?? "reminder";
  const count = resolveProfilePhotoPromptCtaCount(photos, mode, options.userId, {
    recovery: options.recovery,
    recoveryResolved: options.recoveryResolved,
  });
  return deriveProfilePhotoPromptCta(count, {
    ...options,
    displaySlotCount: resolveDisplayPhotoSlotCount(photos),
  });
}

export function deriveProfilePhotoPromptCta(
  photoCount: number,
  options: ProfilePhotoPromptCtaOptions & {
    displaySlotCount?: number;
  } = {},
): ProfilePhotoPromptCtaPresentation {
  const mode = options.mode ?? "reminder";
  const count = clampPromptPhotoCount(photoCount);
  const continueLabel = options.continueLabel?.trim() || "Continue";
  const continueAnywayLabel =
    options.continueAnywayLabel?.trim() || "Continue anyway";
  const displaySlots = clampPromptPhotoCount(
    options.displaySlotCount ?? count,
  );

  if (mode === "required" && options.recovery) {
    if (options.recoveryResolved && count >= 1) {
      return {
        photoCount: count,
        isComplete: true,
        showContinueAnyway: false,
        primaryLabel: continueLabel,
        primaryIsProminent: true,
        continueStyle: "primary",
        primaryAction: "continue",
      };
    }
    const slotsFull = displaySlots >= PROFILE_PHOTOS_MAX;
    return {
      photoCount: count,
      isComplete: false,
      showContinueAnyway: false,
      primaryLabel: PHOTO_REJECTION_RECOVERY_PROMPT_PRIMARY_LABEL,
      primaryIsProminent: true,
      continueStyle: "primary",
      primaryAction: slotsFull ? "edit_profile" : "add_photo",
    };
  }

  if (mode === "required") {
    const eligible = count >= 1;
    if (eligible) {
      return {
        photoCount: count,
        isComplete: true,
        showContinueAnyway: false,
        primaryLabel: continueLabel,
        primaryIsProminent: true,
        continueStyle: "primary",
        primaryAction: "continue",
      };
    }
    const slotsFull = displaySlots >= PROFILE_PHOTOS_MAX;
    return {
      photoCount: count,
      isComplete: false,
      showContinueAnyway: false,
      primaryLabel: REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL,
      primaryIsProminent: true,
      continueStyle: "primary",
      primaryAction: slotsFull ? "edit_profile" : "add_photo",
    };
  }

  if (count >= PROFILE_PHOTOS_MAX) {
    return {
      photoCount: count,
      isComplete: true,
      showContinueAnyway: false,
      primaryLabel: continueLabel,
      primaryIsProminent: true,
      continueStyle: "primary",
      primaryAction: "continue",
    };
  }

  if (count >= 1) {
    return {
      photoCount: count,
      isComplete: true,
      showContinueAnyway: false,
      primaryLabel: continueLabel,
      primaryIsProminent: true,
      continueStyle: "primary",
      primaryAction: "continue",
    };
  }

  return {
    photoCount: count,
    isComplete: false,
    showContinueAnyway: true,
    primaryLabel: continueAnywayLabel,
    primaryIsProminent: false,
    continueStyle: "subtle",
    primaryAction: "continue",
  };
}

export function canCloseProfilePhotoPrompt(busy: boolean): boolean {
  return !busy;
}

export function canFireProfilePhotoPromptContinue(busy: boolean): boolean {
  return !busy;
}

/**
 * Accent + rest for yellow phrase highlighting.
 * Reminder pathway only encourages a first photo (Phase A).
 */
export function deriveProfilePhotoPromptSentenceParts(
  photoCount: number,
  mode: PhotoPromptMode = "reminder",
  options?: { recovery?: boolean; title?: string },
): ProfilePhotoPromptSentenceParts {
  if (mode === "required" && options?.recovery) {
    const accent =
      options.title?.trim() || PHOTO_REJECTION_RECOVERY_PROMPT_TITLE;
    return { accent, rest: "", full: accent };
  }
  if (mode === "required") {
    return {
      accent: REQUIRED_PHOTO_PROMPT_TITLE,
      rest: "",
      full: REQUIRED_PHOTO_PROMPT_TITLE,
    };
  }

  const count = clampPromptPhotoCount(photoCount);
  if (count === 0) {
    return {
      accent: "Add a photo",
      rest: " so people know who they're making plans with.",
      full: "Add a photo so people know who they're making plans with.",
    };
  }
  return { accent: "", rest: "", full: "" };
}

/** Single sentence keyed to real photo count — no title + description pair. */
export function deriveProfilePhotoPromptSentenceByCount(
  photoCount: number,
  mode: PhotoPromptMode = "reminder",
): string {
  return deriveProfilePhotoPromptSentenceParts(photoCount, mode).full;
}

/** Single sentence for minimal floating prompt — title only, no description. */
export function deriveProfilePhotoPromptSentence(
  title?: string,
  description?: string,
): string {
  const trimmedTitle = title?.trim();
  if (trimmedTitle) return trimmedTitle;
  const trimmedDescription = description?.trim();
  if (trimmedDescription) return trimmedDescription;
  return "Add a photo so people know who they're making plans with.";
}
