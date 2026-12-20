export type StabilityEvent = {
  seq?: number;
  t: number;
  persistedAt?: number;
  kind: string;
  detail?: Record<string, string | number | boolean>;
};

export type StabilitySnapshot = {
  launchCount: number;
  launchId?: string;
  documentBootCount: number;
  terminationCount: number;
  memoryWarningCount: number;
  lastTab: string;
  lastFeed: string;
  selectedMode?: string;
  appliedMode?: string;
  modeActivatedAt?: number;
  droppedEvents?: number;
  nativeAppPhysFootprintBytes?: number;
  nativeAvailableMemoryBytes?: number;
  events: StabilityEvent[];
};

export interface EchoStabilityDiagnosticsPlugin {
  recordEvents(options: { events: StabilityEvent[] }): Promise<void>;
  getSnapshot(): Promise<StabilitySnapshot>;
  setIsolationMode(options: { mode: string }): Promise<void>;
  confirmIsolationMode(options: { mode: string }): Promise<void>;
  clear(): Promise<void>;
}
