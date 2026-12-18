/**
 * Single app-level Pair Up photo encouragement prompt.
 * First intent wins until continue or close.
 *
 * Modes:
 * - reminder: soft contextual nudge (zero-photo pathway)
 * - required: soft participation / Discover gate
 *
 * Required + recovery: authoritative backend `profile_photo_required`.
 * Continue stays locked until a same-user photo write commits a new
 * managed-own path (not merely a cached/forged reference).
 */

import {
  PAIR_UP_PHOTO_PROMPT_DESCRIPTION,
  PAIR_UP_PHOTO_PROMPT_TITLE,
  PHOTO_REJECTION_RECOVERY_PROMPT_DESCRIPTION,
  PHOTO_REJECTION_RECOVERY_PROMPT_TITLE,
  REQUIRED_PHOTO_PROMPT_DESCRIPTION,
  REQUIRED_PHOTO_PROMPT_TITLE,
} from "./pairUpPhotoPromptCopy";
import { markPhotoPromptShown } from "./peoplePhotoPromptCadence";
import { setPeoplePhotoPromptBypass } from "./peoplePhotoPromptSession";
import {
  hasManagedOwnUploadedProfilePhoto,
  listManagedOwnUploadedProfilePhotos,
} from "./profilePhotoParticipationEligibility";
import { normalizeProfilePhotos, PROFILE_PHOTOS_MAX } from "./profilePhotos";
import type { PhotoPromptMode } from "./profilePhotoPromptOverlayPresentation";

function isPeopleParticipationBypassIntent(intentKey: string | null): boolean {
  if (!intentKey) return false;
  return (
    intentKey.startsWith("connect:") ||
    intentKey.startsWith("group-up-request:") ||
    intentKey.startsWith("group-up-create:")
  );
}

export type PairUpPhotoPromptState = {
  open: boolean;
  mode: PhotoPromptMode;
  /** Backend rejection recovery — Continue locked until corrective write. */
  recovery: boolean;
  /**
   * Set only after same-user photo persistence commits a new managed-own path
   * while this recovery prompt is open. Never inferred from cache alone.
   */
  recoveryResolved: boolean;
  /** Managed-own paths present when recovery opened (rejected set). */
  rejectedManagedPhotos: string[];
  profileId: string | null;
  userId: string | null;
  photos: string[];
  intentKey: string | null;
  title: string;
  description: string;
};

const EMPTY: PairUpPhotoPromptState = {
  open: false,
  mode: "reminder",
  recovery: false,
  recoveryResolved: false,
  rejectedManagedPhotos: [],
  profileId: null,
  userId: null,
  photos: [],
  intentKey: null,
  title: PAIR_UP_PHOTO_PROMPT_TITLE,
  description: PAIR_UP_PHOTO_PROMPT_DESCRIPTION,
};

let state: PairUpPhotoPromptState = { ...EMPTY };
const listeners = new Set<() => void>();

let continueCallback: (() => void) | null = null;
let dismissCallback: (() => void) | null = null;

/** Brief window after prompt consumes hardware back so underlying modals do not also close. */
let suppressUnderlyingBackUntil = 0;
const SUPPRESS_UNDERLYING_BACK_MS = 200;

export function markPairUpPhotoPromptBackHandled(): void {
  suppressUnderlyingBackUntil = Date.now() + SUPPRESS_UNDERLYING_BACK_MS;
}

/** True while prompt is open or just handled Android back (same event tick). */
export function shouldSuppressUnderlyingBackForPhotoPrompt(): boolean {
  return state.open || Date.now() < suppressUnderlyingBackUntil;
}

/** @deprecated Use `shouldSuppressUnderlyingBackForPhotoPrompt`. */
export function shouldSuppressUnderlyingBackForPairUpPhotoPrompt(): boolean {
  return shouldSuppressUnderlyingBackForPhotoPrompt();
}

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

function setState(next: PairUpPhotoPromptState): void {
  state = next;
  emit();
}

export function getPairUpPhotoPromptState(): PairUpPhotoPromptState {
  return state;
}

export function subscribePairUpPhotoPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function isPairUpPhotoPromptOpen(): boolean {
  return state.open;
}

export function getPairUpPhotoPromptMode(): PhotoPromptMode {
  return state.mode;
}

export function isPairUpPhotoPromptRecovery(): boolean {
  return state.open && state.recovery;
}

export function isPairUpPhotoPromptRecoveryResolved(): boolean {
  return state.open && state.recovery && state.recoveryResolved;
}

export function getPairUpPhotoPromptIntentKey(): string | null {
  return state.intentKey;
}

/** PASS A helper — pending post join intent (`join:${postId}`). */
export function getPairUpPhotoPromptPendingPostId(): string | null {
  const key = state.intentKey;
  if (!key?.startsWith("join:")) return null;
  return key.slice("join:".length) || null;
}

/** Event/Post Pair Up post-join enrichment (join already succeeded). */
export function isPostJoinPhotoPromptIntent(intentKey: string | null): boolean {
  return Boolean(intentKey?.startsWith("join-done:"));
}

export type OpenPairUpPhotoPromptArgs = {
  intentKey: string;
  profileId: string;
  userId: string;
  photos: string[];
  onContinue: () => void;
  /** Fired when the prompt closes without Continue (X / dismiss). */
  onDismiss?: () => void;
  title?: string;
  description?: string;
  /** Defaults to reminder. */
  mode?: PhotoPromptMode;
  /**
   * Backend `profile_photo_required` recovery. Continue locked until a
   * same-user photo write commits a new managed-own path.
   */
  recovery?: boolean;
};

/**
 * Open the singleton photo prompt. Returns false if already open (first intent wins).
 */
export function openPairUpPhotoPrompt(args: OpenPairUpPhotoPromptArgs): boolean {
  if (state.open) return false;
  if (!args.intentKey || !args.profileId || !args.userId) return false;

  const mode: PhotoPromptMode = args.mode ?? "reminder";
  const recovery = mode === "required" && args.recovery === true;
  continueCallback = args.onContinue;
  dismissCallback = args.onDismiss ?? null;
  const normalizedPhotos = normalizeProfilePhotos(args.photos);
  const qualifyingCount = listManagedOwnUploadedProfilePhotos(
    normalizedPhotos,
    args.userId,
  ).length;
  const rejectedManagedPhotos = recovery
    ? listManagedOwnUploadedProfilePhotos(normalizedPhotos, args.userId)
    : [];

  let defaultTitle = PAIR_UP_PHOTO_PROMPT_TITLE;
  let defaultDescription = PAIR_UP_PHOTO_PROMPT_DESCRIPTION;
  if (recovery) {
    defaultTitle = PHOTO_REJECTION_RECOVERY_PROMPT_TITLE;
    defaultDescription = PHOTO_REJECTION_RECOVERY_PROMPT_DESCRIPTION;
  } else if (mode === "required") {
    defaultTitle = REQUIRED_PHOTO_PROMPT_TITLE;
    defaultDescription = REQUIRED_PHOTO_PROMPT_DESCRIPTION;
  }

  setState({
    open: true,
    mode,
    recovery,
    recoveryResolved: false,
    rejectedManagedPhotos,
    profileId: args.profileId,
    userId: args.userId,
    photos: normalizedPhotos,
    intentKey: args.intentKey,
    title: args.title ?? defaultTitle,
    description: args.description ?? defaultDescription,
  });
  // Soft-reminder cadence only — required gates must not advance reminder intervals.
  if (mode === "reminder") {
    markPhotoPromptShown(args.userId, qualifyingCount);
  }
  return true;
}

export function updatePairUpPhotoPromptPhotos(photos: string[]): void {
  if (!state.open) return;
  setState({
    ...state,
    photos: normalizeProfilePhotos(photos),
  });
}

/**
 * After a successful same-user `profile_photos` write, unlock recovery Continue
 * when a new managed-own path appears that was not in the rejected snapshot.
 * Ignores other sessions/users and non-recovery prompts. Does not verify Storage.
 */
export function tryResolvePhotoPromptRecoveryAfterPhotoWrite(args: {
  userId: string;
  photos: string[] | null | undefined;
}): boolean {
  if (!state.open || !state.recovery || state.recoveryResolved) return false;
  if (!state.userId || state.userId !== args.userId) return false;

  const managed = listManagedOwnUploadedProfilePhotos(args.photos, args.userId);
  if (managed.length === 0) return false;

  const rejected = new Set(state.rejectedManagedPhotos);
  const hasNewManaged = managed.some((path) => !rejected.has(path));
  if (!hasNewManaged) return false;

  setState({
    ...state,
    recoveryResolved: true,
    photos: normalizeProfilePhotos(args.photos),
  });
  return true;
}

export function closePairUpPhotoPrompt(): void {
  if (!state.open) return;
  const dismiss = dismissCallback;
  continueCallback = null;
  dismissCallback = null;
  setState({ ...EMPTY });
  dismiss?.();
}

/**
 * User chose Continue / Continue anyway — runs resume action then closes.
 * Required (normal): refuses until ≥1 managed-own photo.
 * Required (recovery): refuses until corrective upload committed.
 * Required mode never writes the reminder-only People session bypass.
 *
 * @returns `true` when continuation was authorized and the prompt closed;
 * `false` when refused or already closed (caller must not dismiss/unlock).
 */
export function continuePairUpPhotoPrompt(): boolean {
  if (!state.open) return false;
  const mode = state.mode;
  const qualifyingCount = listManagedOwnUploadedProfilePhotos(
    state.photos,
    state.userId,
  ).length;
  if (mode === "required") {
    if (state.recovery) {
      if (!state.recoveryResolved) return false;
      if (
        !hasManagedOwnUploadedProfilePhoto(state.photos, state.userId)
      ) {
        return false;
      }
    } else if (qualifyingCount < 1) {
      return false;
    }
  }
  const intentKey = state.intentKey;
  const resume = continueCallback;
  continueCallback = null;
  dismissCallback = null;
  setState({ ...EMPTY });
  if (
    mode === "reminder" &&
    isPeopleParticipationBypassIntent(intentKey) &&
    qualifyingCount < PROFILE_PHOTOS_MAX
  ) {
    setPeoplePhotoPromptBypass();
  }
  resume?.();
  return true;
}
