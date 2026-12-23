/**
 * Diagnostic Static Media Load States.
 * Ordinary product behavior keeps pulse placeholders and readiness fades.
 * This policy is independent of media residency and document scrolling.
 */

export function isStaticMediaLoadStatesIsolationMode(
  mode: string | undefined,
): boolean {
  return mode === "static-media-load-states";
}

export function mediaPlaceholderPulseClass(
  mode: string | undefined,
): string {
  return isStaticMediaLoadStatesIsolationMode(mode) ? "" : "animate-pulse";
}

export function mediaReadinessOpacityClass(
  ready: boolean,
  mode: string | undefined,
): string {
  if (isStaticMediaLoadStatesIsolationMode(mode)) {
    return ready ? "opacity-100" : "opacity-0";
  }
  return `transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`;
}
