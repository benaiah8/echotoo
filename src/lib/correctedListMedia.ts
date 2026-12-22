/**
 * Authoritative selector for scrolling-list Post media.
 * Ordinary iOS, Android, and web use the shared native pager.
 * Diagnostic Original Swiper Feed is the only rollback during acceptance.
 */

let testOverride: boolean | null = null;
let isolationModeReader: (() => string) | null = null;
let diagnosticsEnabledReader: (() => boolean) | null = null;

/** Wired once from iosStabilityDiagnostics to avoid a circular import. */
export function registerCorrectedListMediaIsolationReader(
  reader: () => string,
  diagnosticsEnabled?: () => boolean,
): void {
  isolationModeReader = reader;
  if (diagnosticsEnabled) diagnosticsEnabledReader = diagnosticsEnabled;
}

export function shouldUseCorrectedListMedia(): boolean {
  if (testOverride !== null) return testOverride;
  if (
    diagnosticsEnabledReader?.() === true &&
    isolationModeReader?.() === "original-swiper-feed"
  ) {
    return false;
  }
  return true;
}

export function appliedListMediaImplementation():
  | "pager"
  | "swiper"
  | "diagnostic-static" {
  if (shouldUseCorrectedListMedia()) return "pager";
  return "swiper";
}

export function __setCorrectedListMediaForTests(value: boolean | null): void {
  testOverride = value;
}
