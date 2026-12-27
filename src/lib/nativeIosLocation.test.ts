import { beforeEach, describe, expect, it, vi } from "vitest";

const checkPermission = vi.fn();
const requestPermission = vi.fn();
const getCurrentPosition = vi.fn();
const cancel = vi.fn();

vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => true,
    getPlatform: () => "ios",
  },
}));

vi.mock("../plugins/echoLocation", () => ({
  EchoLocation: {
    checkPermission: (...args: unknown[]) => checkPermission(...args),
    requestPermission: (...args: unknown[]) => requestPermission(...args),
    getCurrentPosition: (...args: unknown[]) => getCurrentPosition(...args),
    cancel: (...args: unknown[]) => cancel(...args),
  },
}));

import { readNativeIosFixReport, usesNativeIosLocation } from "./nativeIosLocation";

describe("native iOS location reader", () => {
  beforeEach(() => {
    checkPermission.mockReset();
    requestPermission.mockReset();
    getCurrentPosition.mockReset();
    cancel.mockReset();
  });

  it("uses the native path on iOS", () => {
    expect(usesNativeIosLocation()).toBe(true);
  });

  it("does not acquire while permission is denied", async () => {
    checkPermission.mockResolvedValue({ status: "denied", servicesEnabled: true });
    await expect(readNativeIosFixReport()).resolves.toEqual({ ok: false, stage: "denied" });
    expect(requestPermission).not.toHaveBeenCalled();
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });

  it("asks once when permission is still undecided, then reads a fix", async () => {
    checkPermission.mockResolvedValue({ status: "prompt", servicesEnabled: true });
    requestPermission.mockResolvedValue({ status: "granted", servicesEnabled: true });
    getCurrentPosition.mockResolvedValue({
      latitude: 9.03,
      longitude: 38.74,
      accuracyMeters: 40,
    });
    const report = await readNativeIosFixReport();
    expect(requestPermission).toHaveBeenCalledTimes(1);
    expect(report.ok).toBe(true);
    if (report.ok) {
      expect(report.fix.latitude).toBe(9.03);
      expect(report.fix.longitude).toBe(38.74);
    }
  });

  it("reports unavailable when location services are off", async () => {
    checkPermission.mockResolvedValue({ status: "granted", servicesEnabled: false });
    await expect(readNativeIosFixReport()).resolves.toEqual({ ok: false, stage: "unavailable" });
    expect(getCurrentPosition).not.toHaveBeenCalled();
  });
});
