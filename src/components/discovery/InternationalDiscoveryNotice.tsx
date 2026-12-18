import { useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import {
  internationalDiscoveryClosed,
  subscribeInternationalDiscoveryClosed,
} from "../../lib/discoveryRequest";
import { discoveryLocationUiVisible } from "../../lib/discoveryLocationSelector";

/** One line, shared by Home and People, after the closed international gate rejects a city. */
export function InternationalDiscoveryNotice() {
  const closed = useSyncExternalStore(
    subscribeInternationalDiscoveryClosed,
    internationalDiscoveryClosed,
    () => false
  );
  if (!discoveryLocationUiVisible() || !closed || typeof document === "undefined") return null;
  const host = document.querySelector(".desktop-phone-frame") ?? document.body;
  return createPortal(
    <p
      role="status"
      data-discovery-unavailable="international"
      className="fixed inset-x-3 bottom-[4.75rem] z-[45] rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] leading-snug text-[var(--text)] shadow-[0_8px_24px_rgba(0,0,0,0.16)]"
    >
      Discovery outside Ethiopia is not open yet. Ethiopian posts stay off this city.
    </p>,
    host
  );
}
