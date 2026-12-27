export type EchoLocationPermissionStatus = "granted" | "denied" | "prompt" | "restricted";

export type EchoLocationPermission = {
  status: EchoLocationPermissionStatus;
  servicesEnabled: boolean;
};

export type EchoLocationPosition = {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
};

export type EchoLocationPositionOptions = {
  timeoutMs?: number;
  maximumAgeMs?: number;
  highAccuracy?: boolean;
};

export interface EchoLocationPlugin {
  checkPermission(): Promise<EchoLocationPermission>;
  requestPermission(): Promise<EchoLocationPermission>;
  getCurrentPosition(options?: EchoLocationPositionOptions): Promise<EchoLocationPosition>;
  cancel(): Promise<void>;
}
