/**
 * Phase 2O-D3 — opt-in DEV console noise for published media / video playback.
 *
 * OFF by default (even in DEV). Does not gate console.warn/error
 * or video crash diagnostics.
 *
 * Enable:
 *   localStorage.setItem('DBG_PUBLISHED_MEDIA_VERBOSE','1'); location.reload();
 * Disable:
 *   localStorage.removeItem('DBG_PUBLISHED_MEDIA_VERBOSE'); location.reload();
 */

export const PUBLISHED_MEDIA_VERBOSE_LOG_FLAG = "DBG_PUBLISHED_MEDIA_VERBOSE";

let enabledOverride: boolean | null = null;

/** @internal Vitest */
export function __setPublishedMediaVerboseLogEnabledForTests(
  value: boolean | null
): void {
  enabledOverride = value;
}

export function isPublishedMediaVerboseLogEnabled(): boolean {
  if (!import.meta.env.DEV) return false;
  if (enabledOverride != null) return enabledOverride;
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem(PUBLISHED_MEDIA_VERBOSE_LOG_FLAG) === "1"
    );
  } catch {
    return false;
  }
}
