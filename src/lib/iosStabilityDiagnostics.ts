/**
 * Temporary iOS TestFlight stability diagnostics.
 * No-ops unless the diagnostic candidate flag is compiled in.
 * Does not record tokens, user ids, captions, locations, or media URLs.
 */

import { EchoStabilityDiagnostics } from "../plugins/echoStabilityDiagnostics";
import type { StabilityEvent, StabilitySnapshot } from "../plugins/echoStabilityDiagnostics";
import { sanitizeCrashText } from "./clientCrashSanitize";
import { readDocumentBootMarker } from "./documentBootMarker";
import { getTabSlide } from "./tabSlideSession";

export const IOS_STABILITY_DIAGNOSTICS_ENABLED =
  typeof __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ !== "undefined" &&
  __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ === true;

const FLUSH_MS = 2000;
const MAX_QUEUE = 24;
const SENSITIVE_KEY =
  /token|password|secret|authorization|email|phone|caption|latitude|longitude|userid|user_id/i;

let started = false;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let queue: StabilityEvent[] = [];
let lastFeedSummary = "";
let isolationReady = !IOS_STABILITY_DIAGNOSTICS_ENABLED;
let appliedIsolationMode: "normal" | "video" | "image" | "render" = "normal";
const isolationWaiters: Array<() => void> = [];

export type IsolationMode = "normal" | "video" | "image" | "render";

function safeIsolationMode(mode: string | undefined): IsolationMode {
  if (mode === "video" || mode === "image" || mode === "render") return mode;
  return "normal";
}

export function getAppliedIsolationMode(): IsolationMode {
  return IOS_STABILITY_DIAGNOSTICS_ENABLED ? appliedIsolationMode : "normal";
}

export function isolationModeReady(): boolean {
  return isolationReady;
}

export function onIsolationModeReady(listener: () => void): () => void {
  if (isolationReady) {
    listener();
    return () => {};
  }
  isolationWaiters.push(listener);
  return () => {
    const index = isolationWaiters.indexOf(listener);
    if (index >= 0) isolationWaiters.splice(index, 1);
  };
}

function markIsolationReady(mode: IsolationMode): void {
  appliedIsolationMode = mode;
  isolationReady = true;
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("ios-render-isolation", mode === "render");
  }
  const waiters = isolationWaiters.splice(0);
  for (const waiter of waiters) waiter();
}

async function restoreIsolationMode(): Promise<void> {
  if (!enabled()) {
    markIsolationReady("normal");
    return;
  }
  try {
    const snapshot = await EchoStabilityDiagnostics.getSnapshot();
    const mode = safeIsolationMode(snapshot.selectedMode);
    markIsolationReady(mode);
    await EchoStabilityDiagnostics.confirmIsolationMode({ mode });
  } catch {
    markIsolationReady("normal");
  }
}

export async function selectIsolationMode(mode: IsolationMode): Promise<void> {
  if (!enabled()) return;
  const next = safeIsolationMode(mode);
  await flushStabilityEvents();
  await EchoStabilityDiagnostics.setIsolationMode({ mode: next });
  noteStability("diagnostic_reload", { selectedMode: next }, true);
  await flushStabilityEvents();
  if (typeof window !== "undefined") window.location.reload();
}

function enabled(): boolean {
  return IOS_STABILITY_DIAGNOSTICS_ENABLED;
}

function sanitizeDetail(
  detail?: Record<string, unknown>,
): Record<string, string | number | boolean> | undefined {
  if (!detail) return undefined;
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(detail).slice(0, 20)) {
    if (SENSITIVE_KEY.test(key)) continue;
    if (typeof value === "string") out[key] = sanitizeCrashText(value).slice(0, 160);
    else if (typeof value === "number" && Number.isFinite(value)) out[key] = value;
    else if (typeof value === "boolean") out[key] = value;
  }
  return out;
}

function enqueue(kind: string, detail?: Record<string, unknown>, critical = false): void {
  if (!enabled()) return;
  queue.push({
    t: Date.now(),
    kind: kind.slice(0, 48),
    detail: sanitizeDetail(detail),
  });
  if (queue.length > MAX_QUEUE) {
    queue = queue.slice(-MAX_QUEUE);
  }
  if (critical) {
    void flushStabilityEvents();
    return;
  }
  if (flushTimer != null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushStabilityEvents();
  }, FLUSH_MS);
}

export async function flushStabilityEvents(): Promise<void> {
  if (!enabled() || queue.length === 0) return;
  const batch = queue;
  queue = [];
  try {
    await EchoStabilityDiagnostics.recordEvents({ events: batch });
  } catch {
    // Persistence failure must not recurse into error logging.
  }
}

export function noteStability(
  kind: string,
  detail?: Record<string, unknown>,
  critical = false,
): void {
  enqueue(kind, detail, critical);
}

export function sampleMountedMedia(root: Element | null): {
  images: number;
  videos: number;
  players: number;
  eager: number;
  deferred: number;
  nativeIos: boolean;
  maxNaturalWidth: number;
  maxNaturalHeight: number;
} {
  const empty = {
    images: 0,
    videos: 0,
    players: 0,
    eager: 0,
    deferred: 0,
    nativeIos: false,
    maxNaturalWidth: 0,
    maxNaturalHeight: 0,
  };
  if (!enabled() || !root) return empty;
  const images = root.querySelectorAll("img");
  let eager = 0;
  let deferred = 0;
  let maxNaturalWidth = 0;
  let maxNaturalHeight = 0;
  images.forEach((image) => {
    if (image.getAttribute("loading") === "lazy") deferred += 1;
    else eager += 1;
    if (image.naturalWidth > maxNaturalWidth) maxNaturalWidth = image.naturalWidth;
    if (image.naturalHeight > maxNaturalHeight) maxNaturalHeight = image.naturalHeight;
  });
  const videos = root.querySelectorAll("video").length;
  return {
    images: images.length,
    videos,
    players: videos,
    eager,
    deferred,
    nativeIos:
      typeof document !== "undefined" &&
      document.documentElement.classList.contains("native-ios"),
    maxNaturalWidth,
    maxNaturalHeight,
  };
}

export function noteFeedStability(detail: {
  feed: string;
  mounted?: number;
  generation?: number;
  offset?: number;
  prune?: boolean;
  continuation?: "start" | "complete";
  refresh?: string;
  emptyDelivery?: boolean;
  recovery?: string;
  settled?: boolean;
  scrollTopBefore?: number;
  scrollTopAfter?: number;
  paneHeight?: number;
  images?: number;
  videos?: number;
  players?: number;
  eager?: number;
  deferred?: number;
  nativeIos?: boolean;
  source?: string;
  maxNaturalWidth?: number;
  maxNaturalHeight?: number;
}): void {
  lastFeedSummary = `${detail.feed}:${detail.mounted ?? 0}`;
  noteStability(
    "feed_state",
    detail,
    detail.prune === true ||
      detail.recovery != null ||
      detail.settled === true,
  );
}

export function readLastFeedSummary(): string {
  return lastFeedSummary;
}

export function startIosStabilityDiagnostics(): void {
  if (!enabled() || started || typeof window === "undefined") return;
  started = true;
  const boot = readDocumentBootMarker();
  noteStability(
    "document_boot",
    {
      boot: boot?.boot ?? 0,
      bootAt: boot?.at ?? 0,
      navigationType: boot?.navigationType ?? "unknown",
      platform: boot?.platform ?? "web",
    },
    true,
  );
  noteStability("react_app_mount", {}, true);
  void restoreIsolationMode();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") {
      noteStability("app_foreground", { tab: getTabSlide()?.from ?? "" });
    }
  });
  window.addEventListener("error", (event) => {
    noteStability(
      "js_error",
      {
        name: event.error instanceof Error ? event.error.name : "Error",
        message: sanitizeCrashText(String(event.message || "")).slice(0, 160),
      },
      true,
    );
  });
  window.addEventListener("unhandledrejection", (event) => {
    const reason = event.reason;
    noteStability(
      "js_rejection",
      {
        name: reason instanceof Error ? reason.name : "Rejection",
        message:
          reason instanceof Error
            ? sanitizeCrashText(reason.message).slice(0, 160)
            : sanitizeCrashText(String(reason ?? "")).slice(0, 160),
      },
      true,
    );
  });
  window.addEventListener("pagehide", () => {
    noteStability("document_pagehide", {}, true);
  });
}

export function noteReactAppUnmount(): void {
  noteStability("react_app_unmount", {}, true);
}

export async function readStabilitySnapshot(): Promise<StabilitySnapshot> {
  await flushStabilityEvents();
  return EchoStabilityDiagnostics.getSnapshot();
}

export async function clearStabilityHistory(): Promise<void> {
  queue = [];
  await EchoStabilityDiagnostics.clear();
}

function lastEventSummary(
  events: StabilityEvent[],
  kind: string,
  source?: string,
): string {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.kind !== kind) continue;
    if (source && event.detail?.source !== source) continue;
    return JSON.stringify({
      t: event.t,
      persistedAt: event.persistedAt ?? event.t,
      detail: event.detail ?? {},
    });
  }
  return "none";
}

export function formatStabilityReport(input: {
  snapshot: StabilitySnapshot;
  version: string;
  build: string;
  checkpoint: string;
  device: string;
}): string {
  const boot = readDocumentBootMarker();
  const lines = [
    "EchoToo iOS Stability Diagnostic Report",
    `version: ${input.version}`,
    `nativeBuild: ${input.build}`,
    `checkpoint: ${input.checkpoint}`,
    `device: ${input.device}`,
    `nativeLaunchCount: ${input.snapshot.launchCount}`,
    `nativeLaunchId: ${input.snapshot.launchId || "unknown"}`,
    `documentBootCount: ${input.snapshot.documentBootCount}`,
    `documentBootAt: ${boot?.at ?? "unknown"}`,
    `sessionDocumentBoot: ${boot?.boot ?? "unknown"}`,
    `navigationType: ${boot?.navigationType ?? "unknown"}`,
    `webContentTerminationCount: ${input.snapshot.terminationCount}`,
    `memoryWarningCount: ${input.snapshot.memoryWarningCount}`,
    `lastTab: ${input.snapshot.lastTab || "unknown"}`,
    `lastFeed: ${input.snapshot.lastFeed || lastFeedSummary || "unknown"}`,
    `selectedMode: ${input.snapshot.selectedMode || "normal"}`,
    `appliedMode: ${input.snapshot.appliedMode || "normal"}`,
    `modeActivatedAt: ${input.snapshot.modeActivatedAt || "unknown"}`,
    `droppedEvents: ${input.snapshot.droppedEvents ?? 0}`,
    `lastForeground: ${lastEventSummary(input.snapshot.events, "app_foreground")}`,
    `initialMedia: ${lastEventSummary(input.snapshot.events, "feed_state", "initial_commit")}`,
    `activeTabGesture: ${getTabSlide()?.phase ?? "none"}`,
    "note: dx is finger displacement. Negative means the finger moved left.",
    "note: People to Home is a back swipe, so a completing gesture has positive dx.",
    `nativeAppPhysFootprintBytes: ${input.snapshot.nativeAppPhysFootprintBytes ?? "unavailable"}`,
    `nativeAvailableMemoryBytes: ${input.snapshot.nativeAvailableMemoryBytes ?? "unavailable"}`,
    "note: native memory figures are the app process, not WKWebView WebContent memory.",
    "note: a document boot does not by itself prove WebContent termination.",
    "note: event t is the occurrence time. persistedAt is when the native store wrote the event.",
    "note: webViewWebContentProcessDidTerminate does not report a public termination reason.",
    "events:",
  ];
  for (const event of input.snapshot.events) {
    const detail = event.detail
      ? ` ${JSON.stringify(event.detail)}`
      : "";
    const persisted =
      event.persistedAt != null && event.persistedAt !== event.t
        ? ` persistedAt=${event.persistedAt}`
        : "";
    lines.push(`${event.seq ?? "-"} ${event.t} ${event.kind}${persisted}${detail}`);
  }
  return lines.join("\n");
}

export function __resetIosStabilityDiagnosticsForTests(): void {
  started = false;
  queue = [];
  lastFeedSummary = "";
  isolationReady = !IOS_STABILITY_DIAGNOSTICS_ENABLED;
  appliedIsolationMode = "normal";
  isolationWaiters.length = 0;
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
