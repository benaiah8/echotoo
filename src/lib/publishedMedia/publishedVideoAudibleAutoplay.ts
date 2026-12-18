/**
 * Audible autoplay permission vs saved sound preference.
 *
 * Preference (session) may prefer sound ON while the browser still denies
 * unmuted autoplay. Keep those states separate so muted fallback can play
 * without rewriting preference or retrying prohibited unmute in a loop.
 */

export type PublishedVideoPlayIntent = "none" | "autoplay" | "manual";

export type AudibleAutoplayLatchResetReason =
  | "media-key"
  | "manual-play"
  | "explicit-unmute"
  | "visibility-hide"
  | "idle-cleanup"
  | "app-background"
  | "handoff-latch"
  | "muted-fallback-success";

/** Effective element mute for non-gesture / autoplay reconciliation. */
export function resolvePublishedVideoEffectiveMuted(options: {
  preferredMuted: boolean;
  audibleAutoplayBlocked: boolean;
}): boolean {
  return Boolean(options.preferredMuted) || Boolean(options.audibleAutoplayBlocked);
}

/**
 * Policy denial for unmuted play / unmute — NotAllowed and thin WebView errors.
 * AbortError and already-muted failures are not audible-autoplay denials.
 */
export function isPublishedVideoAudiblePolicyDenial(
  err: unknown,
  attemptedUnmuted: boolean,
): boolean {
  if (!attemptedUnmuted) return false;
  if (!err || typeof err !== "object") return true;
  const name = String((err as { name?: unknown }).name ?? "");
  if (name === "AbortError") return false;
  if (name === "NotAllowedError") return true;
  // Some WebViews omit name; treat generic play() rejection as retryable once.
  return name === "" || name === "Error" || name === "DOMException";
}

/** Latch audible-autoplay block after a prohibited unmuted attempt. */
export function shouldLatchAudibleAutoplayBlocked(options: {
  playIntent: PublishedVideoPlayIntent;
  attemptedUnmuted: boolean;
  error: unknown;
}): boolean {
  if (!options.attemptedUnmuted) return false;
  if (
    options.playIntent !== "autoplay" &&
    options.playIntent !== "manual"
  ) {
    return false;
  }
  return isPublishedVideoAudiblePolicyDenial(options.error, true);
}

/**
 * Clear the audible-block latch only on gesture or new media identity.
 * Visibility / idle / muted-success must not re-open audible autoplay.
 */
export function shouldResetAudibleAutoplayBlocked(
  reason: AudibleAutoplayLatchResetReason,
): boolean {
  return (
    reason === "media-key" ||
    reason === "manual-play" ||
    reason === "explicit-unmute"
  );
}

/**
 * Mute plan for play attempts. `allowAudibleAttempt` is true only after an
 * explicit user gesture cleared (or never set) the audible-block latch.
 */
export function resolvePublishedVideoAutoplayMutePlan(options: {
  preferredMuted: boolean;
  audibleAutoplayBlocked: boolean;
  allowAudibleAttempt: boolean;
  fromHandoff?: boolean;
  snapshotMuted?: boolean;
}): { initialMuted: boolean; allowMutedRetry: boolean } {
  const audibleBlocked =
    options.audibleAutoplayBlocked && !options.allowAudibleAttempt;

  if (options.fromHandoff) {
    const initialMuted = Boolean(options.snapshotMuted) || audibleBlocked;
    return {
      initialMuted,
      allowMutedRetry: !initialMuted,
    };
  }

  const initialMuted = resolvePublishedVideoEffectiveMuted({
    preferredMuted: options.preferredMuted,
    audibleAutoplayBlocked: audibleBlocked,
  });
  return {
    initialMuted,
    allowMutedRetry: !initialMuted,
  };
}

/**
 * Idempotent reconciliation: already playing at the permitted mute → no play().
 */
export function shouldSkipPublishedPlayReconciliation(options: {
  userWantsPlay: boolean;
  videoPaused: boolean;
  videoEnded: boolean;
  elementMuted: boolean;
  effectiveMuted: boolean;
}): boolean {
  if (!options.userWantsPlay) return false;
  if (options.videoPaused || options.videoEnded) return false;
  return options.elementMuted === options.effectiveMuted;
}

/**
 * After an explicit unmute under user activation: if the element is still
 * paused (browser denied audible), restore muted without a retry storm.
 */
export function resolveExplicitUnmuteDenialRecovery(options: {
  preferUnmuted: boolean;
  elementMuted: boolean;
  elementPaused: boolean;
  wasPlayingBeforeUnmute: boolean;
}): { restoreMuted: boolean; latchAudibleBlocked: boolean } {
  if (!options.preferUnmuted) {
    return { restoreMuted: false, latchAudibleBlocked: false };
  }
  if (options.elementMuted) {
    return { restoreMuted: false, latchAudibleBlocked: false };
  }
  if (options.wasPlayingBeforeUnmute && options.elementPaused) {
    return { restoreMuted: true, latchAudibleBlocked: true };
  }
  return { restoreMuted: false, latchAudibleBlocked: false };
}
