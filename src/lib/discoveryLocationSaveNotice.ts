import { discoveryAccountId, readDiscoveryPreferenceStamp } from "./discoveryLocation";
import { pendingDiscoveryPreferenceWrite } from "./discoveryPreferenceSync";

export const DISCOVERY_LOCATION_SAVE_PENDING_NOTICE =
  "Location applied on this device. Saving is still in progress.";

export const DISCOVERY_LOCATION_SAVE_FAILED_NOTICE =
  "Location is on this device, but it could not be saved to your account. Try again.";

export const DISCOVERY_LOCATION_SAVE_NOTICE_GRACE_MS = 1500;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * Presentation-only settlement for discovery location persistence.
 * Does not start, reorder, or cancel preference writes.
 */
export async function presentDiscoveryLocationSaveNotice(options: {
  isCurrent: () => boolean;
  setNotice: (notice: string | null) => void;
  graceMs?: number;
  accountId?: string | null;
  readPending?: () => boolean;
  waitForWrite?: () => Promise<void>;
}): Promise<void> {
  const accountId =
    options.accountId !== undefined ? options.accountId : discoveryAccountId();
  if (!accountId) {
    if (options.isCurrent()) options.setNotice(null);
    return;
  }

  const readPending =
    options.readPending ??
    (() => readDiscoveryPreferenceStamp().choicePending === true);
  const waitForWrite =
    options.waitForWrite ?? (() => pendingDiscoveryPreferenceWrite());
  const graceMs = options.graceMs ?? DISCOVERY_LOCATION_SAVE_NOTICE_GRACE_MS;

  const write = waitForWrite();
  await Promise.race([write.then(() => undefined, () => undefined), delay(graceMs)]);
  if (!options.isCurrent()) return;

  if (!readPending()) {
    options.setNotice(null);
    return;
  }

  options.setNotice(DISCOVERY_LOCATION_SAVE_PENDING_NOTICE);
  await write.then(
    () => undefined,
    () => undefined,
  );
  if (!options.isCurrent()) return;

  if (!readPending()) {
    options.setNotice(null);
    return;
  }

  options.setNotice(DISCOVERY_LOCATION_SAVE_FAILED_NOTICE);
}
