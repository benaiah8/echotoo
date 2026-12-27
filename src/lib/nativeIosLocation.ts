import { Capacitor } from "@capacitor/core";
import { EchoLocation } from "../plugins/echoLocation";
import type { DeviceFixReport, LocationPermission } from "./discoveryLocation";

export function usesNativeIosLocation(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === "ios";
  } catch {
    return false;
  }
}

function permissionFromNative(status: string): LocationPermission {
  if (status === "granted") return "granted";
  if (status === "denied" || status === "restricted") return "denied";
  if (status === "prompt") return "prompt";
  return "unknown";
}

function stageFromNativeError(error: unknown): DeviceFixReport {
  const code =
    error && typeof error === "object" && "code" in error
      ? String((error as { code?: unknown }).code ?? "")
      : "";
  const message = error instanceof Error ? error.message.toLowerCase() : String(error ?? "").toLowerCase();
  if (code === "denied" || message.includes("permission")) return { ok: false, stage: "denied" };
  if (code === "timeout" || message.includes("too long")) return { ok: false, stage: "timeout" };
  if (code === "cancelled") return { ok: false, stage: "timeout" };
  return { ok: false, stage: "unavailable" };
}

export async function readNativeIosPermission(): Promise<LocationPermission> {
  try {
    const permission = await EchoLocation.checkPermission();
    return permissionFromNative(permission.status);
  } catch {
    return "unknown";
  }
}

export async function cancelNativeIosLocation(): Promise<void> {
  if (!usesNativeIosLocation()) return;
  try {
    await EchoLocation.cancel();
  } catch {
    // A missing plugin must not fall back to WKWebView geolocation.
  }
}

export async function readNativeIosFixReport(options?: {
  highAccuracy?: boolean;
  maximumAgeMs?: number;
}): Promise<DeviceFixReport> {
  try {
    let permission = await EchoLocation.checkPermission();
    if (!permission.servicesEnabled) return { ok: false, stage: "unavailable" };
    if (permission.status === "denied" || permission.status === "restricted") {
      return { ok: false, stage: "denied" };
    }
    if (permission.status === "prompt") {
      permission = await EchoLocation.requestPermission();
      if (!permission.servicesEnabled) return { ok: false, stage: "unavailable" };
      if (permission.status === "denied" || permission.status === "restricted") {
        return { ok: false, stage: "denied" };
      }
      if (permission.status !== "granted") return { ok: false, stage: "denied" };
    }
    const position = await EchoLocation.getCurrentPosition({
      timeoutMs: 10_000,
      maximumAgeMs: options?.maximumAgeMs ?? 60_000,
      highAccuracy: options?.highAccuracy === true,
    });
    if (
      !Number.isFinite(position.latitude) ||
      !Number.isFinite(position.longitude) ||
      !Number.isFinite(position.accuracyMeters)
    ) {
      return { ok: false, stage: "unavailable" };
    }
    return {
      ok: true,
      fix: {
        latitude: position.latitude,
        longitude: position.longitude,
        accuracyMeters: position.accuracyMeters > 0 ? position.accuracyMeters : 1,
        capturedAt: Date.now(),
      },
    };
  } catch (error) {
    return stageFromNativeError(error);
  }
}
