import { describe, expect, it, vi } from "vitest";
import {
  DISCOVERY_LOCATION_SAVE_FAILED_NOTICE,
  DISCOVERY_LOCATION_SAVE_PENDING_NOTICE,
  presentDiscoveryLocationSaveNotice,
} from "./discoveryLocationSaveNotice";

describe("discovery location save notice", () => {
  it("does not show remote-saving status to guests", async () => {
    const setNotice = vi.fn();
    await presentDiscoveryLocationSaveNotice({
      accountId: null,
      isCurrent: () => true,
      setNotice,
      readPending: () => true,
      waitForWrite: async () => undefined,
    });
    expect(setNotice).toHaveBeenCalledWith(null);
    expect(setNotice).not.toHaveBeenCalledWith(
      DISCOVERY_LOCATION_SAVE_PENDING_NOTICE,
    );
  });

  it("stays quiet when a signed-in write finishes within the grace period", async () => {
    const setNotice = vi.fn();
    await presentDiscoveryLocationSaveNotice({
      accountId: "user-1",
      graceMs: 40,
      isCurrent: () => true,
      setNotice,
      readPending: () => false,
      waitForWrite: async () => undefined,
    });
    expect(setNotice).toHaveBeenCalledWith(null);
    expect(setNotice).not.toHaveBeenCalledWith(
      DISCOVERY_LOCATION_SAVE_PENDING_NOTICE,
    );
  });

  it("shows pending only while the write is still in flight, then clears it", async () => {
    const setNotice = vi.fn();
    let pending = true;
    let release: () => void = () => undefined;
    const write = new Promise<void>((resolve) => {
      release = resolve;
    });
    const done = presentDiscoveryLocationSaveNotice({
      accountId: "user-1",
      graceMs: 20,
      isCurrent: () => true,
      setNotice,
      readPending: () => pending,
      waitForWrite: () => write,
    });
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(setNotice).toHaveBeenCalledWith(DISCOVERY_LOCATION_SAVE_PENDING_NOTICE);
    pending = false;
    release();
    await done;
    expect(setNotice).toHaveBeenLastCalledWith(null);
  });

  it("shows truthful failure when the write settles still pending", async () => {
    const setNotice = vi.fn();
    await presentDiscoveryLocationSaveNotice({
      accountId: "user-1",
      graceMs: 10,
      isCurrent: () => true,
      setNotice,
      readPending: () => true,
      waitForWrite: async () => undefined,
    });
    expect(setNotice).toHaveBeenCalledWith(DISCOVERY_LOCATION_SAVE_PENDING_NOTICE);
    expect(setNotice).toHaveBeenLastCalledWith(
      DISCOVERY_LOCATION_SAVE_FAILED_NOTICE,
    );
  });
});
