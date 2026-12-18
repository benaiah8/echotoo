import { hasManagedOwnUploadedProfilePhoto } from "./profilePhotoParticipationEligibility";
import {
  canFireProfilePhotoPromptContinue,
  type PhotoPromptMode,
} from "./profilePhotoPromptOverlayPresentation";

export type FireProfilePhotoPromptContinueArgs = {
  busy: boolean;
  alreadyFired: boolean;
  mode: PhotoPromptMode;
  photos: string[];
  /** Required for required-mode managed-own unlock checks. */
  userId?: string | null;
  /** Backend rejection recovery — Continue locked until corrective write. */
  recovery?: boolean;
  recoveryResolved?: boolean;
  /** Return `false` to refuse; `true` means already authorized/closed; `void` lets overlay close. */
  onContinue: () => boolean | void;
  onClose: () => void;
};

export type FireProfilePhotoPromptContinueResult = {
  fired: boolean;
  closed: boolean;
};

/**
 * Overlay continue contract:
 * - Required mode without a qualifying uploaded photo never continues or closes.
 * - Recovery mode additionally requires a corrective upload commit signal.
 * - `onContinue() === false` is a refused continuation — prompt stays open.
 * - `onContinue() === true` is authorized (store already closed) — do not dismiss again.
 * - `onContinue()` void means the overlay should close via `onClose`.
 */
export function fireProfilePhotoPromptContinue(
  args: FireProfilePhotoPromptContinueArgs,
): FireProfilePhotoPromptContinueResult {
  if (!canFireProfilePhotoPromptContinue(args.busy) || args.alreadyFired) {
    return { fired: false, closed: false };
  }
  if (args.mode === "required") {
    if (args.recovery && !args.recoveryResolved) {
      return { fired: false, closed: false };
    }
    if (!hasManagedOwnUploadedProfilePhoto(args.photos, args.userId)) {
      return { fired: false, closed: false };
    }
  }

  const result = args.onContinue();
  if (result === false) {
    return { fired: true, closed: false };
  }
  if (result === true) {
    return { fired: true, closed: true };
  }
  args.onClose();
  return { fired: true, closed: true };
}
