/**
 * Authoritative selector for scrolling-list Post media.
 * Native iOS uses the corrected track. Android and ordinary web keep Swiper.
 * Diagnostic Original Swiper Feed is the only iOS rollback during acceptance.
 */

import { Capacitor } from "@capacitor/core";

let testOverride: boolean | null = null;
let isolationModeReader: (() => string) | null = null;

/** Wired once from iosStabilityDiagnostics to avoid a circular import. */
export function registerCorrectedListMediaIsolationReader(
  reader: () => string,
): void {
  isolationModeReader = reader;
}

export function isNativeIosApp(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}

export function shouldUseCorrectedListMedia(): boolean {
  if (testOverride !== null) return testOverride;
  if (!isNativeIosApp()) return false;
  if (isolationModeReader?.() === "original-swiper-feed") {
    return false;
  }
  return true;
}

export function appliedListMediaImplementation():
  | "corrected"
  | "swiper"
  | "diagnostic-static" {
  if (shouldUseCorrectedListMedia()) return "corrected";
  return "swiper";
}

export function __setCorrectedListMediaForTests(value: boolean | null): void {
  testOverride = value;
}
