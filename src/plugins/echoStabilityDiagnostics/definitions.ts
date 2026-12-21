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
  selectedControl?: string;
  appliedControl?: string;
  modeActivatedAt?: number;
  currentTestStartedAt?: number;
  reducedInstrumentation?: boolean;
  controlOutcomes?: Record<
    string,
    { activations?: number; terminations?: number; lastAt?: number; lastLaunchId?: string }
  >;
  droppedEvents?: number;
  nativeAppPhysFootprintBytes?: number;
  nativeAvailableMemoryBytes?: number;
  osVersion?: string;
  deviceModel?: string;
  events: StabilityEvent[];
};

export interface EchoStabilityDiagnosticsPlugin {
  recordEvents(options: { events: StabilityEvent[] }): Promise<void>;
  getSnapshot(): Promise<StabilitySnapshot>;
  setIsolationMode(options: { mode: string }): Promise<void>;
  confirmIsolationMode(options: { mode: string }): Promise<void>;
  setReducedInstrumentation(options: { enabled: boolean }): Promise<void>;
  clear(): Promise<void>;
}
