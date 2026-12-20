/**
 * One document-boot record. A React remount does not write it again.
 * This distinguishes a document restart from an in-page remount.
 * It does not prove WKWebView WebContent termination. Capacitor's native
 * "WebView process terminated" log remains the device evidence for that.
 */

import { isAndroid, isIOS, isNativeApp } from "./storage/utils/capacitorDetection";

export const DOCUMENT_BOOT_STORAGE_KEY = "echo.documentBoot";

export type DocumentBootMarker = {
  boot: number;
  navigationType: string;
  platform: "ios" | "android" | "web";
  at: number;
};

let recorded: DocumentBootMarker | null = null;

function platformName(): DocumentBootMarker["platform"] {
  if (isNativeApp() && isIOS()) return "ios";
  if (isNativeApp() && isAndroid()) return "android";
  return "web";
}

function navigationType(): string {
  try {
    const entry = performance.getEntriesByType?.("navigation")?.[0] as
      | PerformanceNavigationTiming
      | undefined;
    if (entry?.type) return entry.type;
  } catch {
    // Navigation timing is optional.
  }
  return "unknown";
}

function readStoredBoot(storage: Storage): number {
  try {
    const raw = storage.getItem(DOCUMENT_BOOT_STORAGE_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { boot?: unknown };
    return typeof parsed.boot === "number" && Number.isFinite(parsed.boot)
      ? parsed.boot
      : 0;
  } catch {
    return 0;
  }
}

export function recordDocumentBoot(
  storage: Storage | null = typeof sessionStorage === "undefined"
    ? null
    : sessionStorage,
): DocumentBootMarker {
  if (recorded) return recorded;
  const boot = (storage ? readStoredBoot(storage) : 0) + 1;
  recorded = {
    boot,
    navigationType: navigationType(),
    platform: platformName(),
    at: Date.now(),
  };
  if (storage) {
    try {
      storage.setItem(DOCUMENT_BOOT_STORAGE_KEY, JSON.stringify(recorded));
    } catch {
      // Private mode can refuse sessionStorage. The in-memory marker still stands.
    }
  }
  return recorded;
}

export function readDocumentBootMarker(): DocumentBootMarker | null {
  return recorded;
}

export function __resetDocumentBootMarkerForTests(): void {
  recorded = null;
}
