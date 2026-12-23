import { WebPlugin } from "@capacitor/core";
import type {
  EchoStabilityDiagnosticsPlugin,
  StabilityEvent,
  StabilitySnapshot,
} from "./definitions";

const STORAGE_KEY = "echo.stability.diag.v1";
const MAX_EVENTS = 120;

type Stored = StabilitySnapshot & { seq: number };

function safeMode(mode: string | undefined): string {
  if (
    mode === "minimal" ||
    mode === "minimal-rails-off" ||
    mode === "minimal-post-observers-off" ||
    mode === "minimal-top-bar-off" ||
    mode === "minimal-all-off" ||
    mode === "host-inert" ||
    mode === "home-route-inert" ||
    mode === "progressive-inert" ||
    mode === "all-off-inner-scroll" ||
    mode === "inert-cards" ||
    mode === "flat-posts" ||
    mode === "no-swiper" ||
    mode === "no-key-details-scroller" ||
    mode === "corrected-feed-media" ||
    mode === "corrected-feed-media-key-details-simplified" ||
    mode === "corrected-feed-media-staged-append" ||
    mode === "corrected-feed-media-bounded-residency" ||
    mode === "original-swiper-feed" ||
    mode === "build-78-reference" ||
    mode === "static-media-load-states" ||
    mode === "full-media-residency" ||
    mode === "document-scroll-home" ||
    mode === "bare" ||
    mode === "shell" ||
    mode === "chrome"
  ) {
    return mode;
  }
  return "normal";
}

function emptyStore(): Stored {
  return {
    seq: 0,
    launchCount: 0,
    launchId: "",
    documentBootCount: 0,
    terminationCount: 0,
    memoryWarningCount: 0,
    lastTab: "",
    lastFeed: "",
    selectedMode: "normal",
    appliedMode: "normal",
    selectedControl: "normal",
    appliedControl: "normal",
    modeActivatedAt: 0,
    currentTestStartedAt: 0,
    reducedInstrumentation: false,
    controlOutcomes: {},
    droppedEvents: 0,
    events: [],
  };
}

function readStore(): Stored {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyStore();
    const parsed = JSON.parse(raw) as Stored;
    if (!parsed || !Array.isArray(parsed.events)) return emptyStore();
    return { ...emptyStore(), ...parsed, events: parsed.events.slice(-MAX_EVENTS) };
  } catch {
    return emptyStore();
  }
}

function writeStore(store: Stored): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch {
    // Storage can refuse writes. The in-memory caller still continues.
  }
}

export class EchoStabilityDiagnosticsWeb
  extends WebPlugin
  implements EchoStabilityDiagnosticsPlugin
{
  async recordEvents(options: { events: StabilityEvent[] }): Promise<void> {
    const store = readStore();
    for (const event of options.events.slice(0, 24)) {
      store.seq += 1;
      if (event.kind === "document_boot") store.documentBootCount += 1;
      if (event.kind === "webcontent_terminated") {
        store.terminationCount += 1;
        const mode = safeMode(store.appliedMode);
        const outcomes = { ...(store.controlOutcomes ?? {}) };
        const previous = outcomes[mode] ?? {};
        outcomes[mode] = {
          activations: previous.activations ?? 0,
          terminations: (previous.terminations ?? 0) + 1,
          lastAt: event.t || Date.now(),
          lastLaunchId: store.launchId,
        };
        store.controlOutcomes = outcomes;
      }
      if (event.kind === "memory_warning") store.memoryWarningCount += 1;
      if (typeof event.detail?.tab === "string") store.lastTab = event.detail.tab;
      if (typeof event.detail?.feed === "string") store.lastFeed = event.detail.feed;
      store.events.push({
        seq: store.seq,
        t: event.t || Date.now(),
        persistedAt: Date.now(),
        kind: String(event.kind).slice(0, 48),
        detail: event.detail,
      });
    }
    if (store.events.length > MAX_EVENTS) {
      store.droppedEvents = (store.droppedEvents ?? 0) + (store.events.length - MAX_EVENTS);
      store.events = store.events.slice(-MAX_EVENTS);
    }
    writeStore(store);
  }

  async getSnapshot(): Promise<StabilitySnapshot> {
    const store = readStore();
    return {
      launchCount: store.launchCount,
      launchId: store.launchId,
      documentBootCount: store.documentBootCount,
      terminationCount: store.terminationCount,
      memoryWarningCount: store.memoryWarningCount,
      lastTab: store.lastTab,
      lastFeed: store.lastFeed,
      selectedMode: safeMode(store.selectedMode),
      appliedMode: safeMode(store.appliedMode),
      selectedControl: safeMode(store.selectedMode),
      appliedControl: safeMode(store.appliedMode),
      modeActivatedAt: store.modeActivatedAt ?? 0,
      currentTestStartedAt: store.currentTestStartedAt ?? store.modeActivatedAt ?? 0,
      reducedInstrumentation: store.reducedInstrumentation === true,
      controlOutcomes: store.controlOutcomes ?? {},
      droppedEvents: store.droppedEvents ?? 0,
      events: store.events,
    };
  }

  async setIsolationMode(options: { mode: string }): Promise<void> {
    const store = readStore();
    store.selectedMode = safeMode(options.mode);
    store.selectedControl = store.selectedMode;
    writeStore(store);
  }

  async confirmIsolationMode(options: { mode: string }): Promise<void> {
    const store = readStore();
    const mode = safeMode(options.mode);
    const recoveringSameTest =
      store.appliedMode === mode && (store.currentTestStartedAt ?? 0) > 0;
    store.appliedMode = mode;
    store.appliedControl = mode;
    store.modeActivatedAt = Date.now();
    if (!recoveringSameTest) {
      store.currentTestStartedAt = store.modeActivatedAt;
    }
    const outcomes = { ...(store.controlOutcomes ?? {}) };
    const previous = outcomes[mode] ?? {};
    outcomes[mode] = {
      activations: (previous.activations ?? 0) + 1,
      terminations: previous.terminations ?? 0,
      lastAt: store.modeActivatedAt,
      lastLaunchId: store.launchId,
    };
    store.controlOutcomes = outcomes;
    writeStore(store);
  }

  async setReducedInstrumentation(options: { enabled: boolean }): Promise<void> {
    const store = readStore();
    store.reducedInstrumentation = options.enabled === true;
    writeStore(store);
  }

  async clear(): Promise<void> {
    const previous = readStore();
    writeStore({
      ...emptyStore(),
      launchCount: previous.launchCount,
      selectedMode: safeMode(previous.selectedMode),
      appliedMode: safeMode(previous.appliedMode),
      selectedControl: safeMode(previous.selectedMode),
      appliedControl: safeMode(previous.appliedMode),
      modeActivatedAt: previous.modeActivatedAt,
      currentTestStartedAt: previous.currentTestStartedAt,
      reducedInstrumentation: previous.reducedInstrumentation === true,
      controlOutcomes: {},
    });
  }
}

export function __resetStabilityWebStoreForTests(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore unavailable storage in tests.
  }
}
