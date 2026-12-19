import { useSyncExternalStore } from "react";
import {
  getDiscoveryLocationState,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";
import {
  discoveryLocationUiVisible,
  getForegroundDiscoverySnapshot,
  requestForegroundDiscovery,
  subscribeForegroundDiscovery,
} from "../../lib/discoveryLocationSelector";
import { openDiscoveryLocationSheet } from "../../lib/discoveryLocationSheet";

/**
 * Non-blocking Home notice after the OS location prompt.
 * Granted permission never shows this. Denial and a missed reading keep the feed usable.
 */
export function HomeLocationPermissionNotice() {
  useSyncExternalStore(subscribeDiscoveryLocation, getDiscoveryLocationState, getDiscoveryLocationState);
  useSyncExternalStore(
    subscribeForegroundDiscovery,
    getForegroundDiscoverySnapshot,
    getForegroundDiscoverySnapshot
  );
  if (!discoveryLocationUiVisible()) return null;
  const permission = getDiscoveryLocationState().permission;
  const foreground = getForegroundDiscoverySnapshot();
  const denied = permission === "denied" || foreground.failure === "denied";
  const missed = Boolean(foreground.failure) && !denied;
  if (!denied && !missed) return null;

  return (
    <div
      className="rounded-2xl border border-[var(--border)] bg-[color-mix(in_oklab,var(--surface)_62%,transparent)] px-3 py-2 text-center"
      data-home-location-permission={denied ? "denied" : "missed"}
      role="status"
    >
      <p className="text-[13px] font-medium leading-tight text-[var(--text)]">
        {denied ? "Location is off" : "Couldn't read location"}
      </p>
      <p className="mx-auto mt-1 max-w-[22rem] text-[12px] leading-snug text-[var(--text)]/60">
        {denied
          ? "The feed still loads. Choose a city, or turn location back on in Settings."
          : "The feed still loads. You can try again or choose a city."}
      </p>
      <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
        {missed ? (
          <button
            type="button"
            className="inline-flex h-8 items-center justify-center rounded-full bg-[var(--text)] px-3 text-[12px] font-semibold text-[var(--bg)]"
            disabled={foreground.pending}
            onClick={() => {
              if (getForegroundDiscoverySnapshot().pending) return;
              void requestForegroundDiscovery();
            }}
          >
            {foreground.pending ? "Finding location" : "Try again"}
          </button>
        ) : null}
        <button
          type="button"
          className="inline-flex h-8 items-center justify-center rounded-full border border-[var(--border)] px-3 text-[12px] font-semibold text-[var(--text)]"
          onClick={() => openDiscoveryLocationSheet()}
        >
          Choose a city
        </button>
      </div>
    </div>
  );
}
