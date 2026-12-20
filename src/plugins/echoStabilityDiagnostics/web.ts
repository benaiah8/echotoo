import { WebPlugin } from "@capacitor/core";
import type {
  EchoStabilityDiagnosticsPlugin,
  StabilityEvent,
  StabilitySnapshot,
} from "./definitions";

const STORAGE_KEY = "echo.stability.diag.v1";
const MAX_EVENTS = 120;

type Stored = StabilitySnapshot & { seq: number };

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
      if (event.kind === "webcontent_terminated") store.terminationCount += 1;
      if (event.kind === "memory_warning") store.memoryWarningCount += 1;
      if (typeof event.detail?.tab === "string") store.lastTab = event.detail.tab;
      if (typeof event.detail?.feed === "string") store.lastFeed = event.detail.feed;
      store.events.push({
        seq: store.seq,
        t: event.t || Date.now(),
        kind: String(event.kind).slice(0, 48),
        detail: event.detail,
      });
    }
    store.events = store.events.slice(-MAX_EVENTS);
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
      events: store.events,
    };
  }

  async clear(): Promise<void> {
    const launchCount = readStore().launchCount;
    writeStore({ ...emptyStore(), launchCount });
  }
}

export function __resetStabilityWebStoreForTests(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore unavailable storage in tests.
  }
}
