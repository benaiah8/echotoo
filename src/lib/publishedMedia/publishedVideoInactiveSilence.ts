/**
 * Inactive / warm published-video silence helpers.
 * Soft demotion must kill audio without rewriting the shared mute preference.
 */

/** Element muted flag while inactive (warm or idle). UI preference stays separate. */
export function resolvePublishedVideoElementMuted(options: {
  isActive: boolean;
  /** When true, inactive players are always silent on the element. */
  silenceWhenInactive: boolean;
  /** React / preference muted for active playback. */
  uiMuted: boolean;
  /**
   * Browser denied audible autoplay for this player lifecycle.
   * Forces element mute even if UI briefly prefers sound.
   */
  audibleAutoplayBlocked?: boolean;
}): boolean {
  if (options.silenceWhenInactive && !options.isActive) return true;
  if (options.audibleAutoplayBlocked) return true;
  return options.uiMuted;
}

/**
 * Immediate soft silence: mute then pause.
 * Does not touch shared mute preference or React mute state.
 */
export function applyPublishedVideoInactiveSilence(video: {
  muted: boolean;
  pause: () => void;
}): void {
  video.muted = true;
  try {
    video.pause();
  } catch {
    /* ignore */
  }
}

/** After async play resolves, inactive owners must not stay audible. */
export function shouldSilencePublishedPlayBecauseInactive(options: {
  isActive: boolean;
}): boolean {
  return !options.isActive;
}
