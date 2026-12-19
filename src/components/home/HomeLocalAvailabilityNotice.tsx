import { useSyncExternalStore } from "react";
import {
  getHomeLocalAvailabilityState,
  homeAvailabilityMessage,
  subscribeHomeLocalAvailability,
} from "../../lib/homeLocalAvailability";
import { discoveryDisplayCity } from "../../lib/discoveryEmpty";
import { getDiscoveryLocationState, subscribeDiscoveryLocation } from "../../lib/discoveryLocation";
import { discoveryLocationUiVisible } from "../../lib/discoveryLocationSelector";
import {
  discoveryRequestScope,
  getActiveDiscoveryIdentity,
  internationalDiscoveryClosed,
  subscribeInternationalDiscoveryClosed,
} from "../../lib/discoveryRequest";

/** Compact city availability line. It is not the full empty-city state. */
export function HomeLocalAvailabilityNotice({ filtered }: { filtered: boolean }) {
  const availability = useSyncExternalStore(
    subscribeHomeLocalAvailability,
    getHomeLocalAvailabilityState,
    () => ({ status: "empty" as const })
  );
  useSyncExternalStore(subscribeDiscoveryLocation, getDiscoveryLocationState, getDiscoveryLocationState);
  useSyncExternalStore(subscribeInternationalDiscoveryClosed, internationalDiscoveryClosed, () => false);
  const identity = getActiveDiscoveryIdentity();
  const message = homeAvailabilityMessage({
    geographic: discoveryLocationUiVisible(),
    mode: identity.mode,
    filtered,
    closed: internationalDiscoveryClosed(),
    city: discoveryDisplayCity(),
    availability,
    scope: discoveryRequestScope(),
  });
  if (!message) return null;
  return (
    <div
      className="-mt-2 rounded-2xl border border-[var(--border)] bg-[color-mix(in_oklab,var(--surface)_62%,transparent)] px-3 py-2 text-center"
      data-home-availability={message.kind}
      role="status"
    >
      <p className="text-[15px] font-semibold leading-tight text-[var(--text)]">{message.title}</p>
      {message.body ? (
        <p className="mx-auto mt-1 max-w-[22rem] text-[12px] leading-snug text-[var(--text)]/60">
          {message.body}
        </p>
      ) : null}
    </div>
  );
}
