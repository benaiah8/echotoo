import { useSyncExternalStore } from "react";
import { useCreateChooser } from "../../context/CreateChooserContext";
import {
  currentDiscoveryEmptyKind,
  discoveryDisplayCity,
  unresolvedDiscoveryInvitation,
  type DiscoveryEmptyKind,
} from "../../lib/discoveryEmpty";
import {
  getConfirmedDeviceLocation,
  getDiscoveryLocationState,
  restoreConfirmedDeviceLocation,
  retryDiscoveryPreference,
  subscribeDiscoveryLocation,
} from "../../lib/discoveryLocation";
import { discoveryBootstrapPhase, subscribeDiscoveryBootstrap } from "../../lib/discoveryBootstrap";
import { openDiscoveryLocationSheet } from "../../lib/discoveryLocationSheet";
import {
  getForegroundDiscoverySnapshot,
  subscribeForegroundDiscovery,
} from "../../lib/discoveryLocationSelector";
import { InviteFriendsInline } from "./InviteFriendsInline";
import {
  internationalDiscoveryClosed,
  subscribeInternationalDiscoveryClosed,
} from "../../lib/discoveryRequest";
const actionClass = [
  "inline-flex h-8 items-center justify-center rounded-full px-3",
  "text-[12px] font-semibold",
  "border border-[color-mix(in_oklab,var(--text)_18%,transparent)]",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
].join(" ");

export function DiscoveryBrowseEmpty() {
  useSyncExternalStore(subscribeDiscoveryLocation, getDiscoveryLocationState, getDiscoveryLocationState);
  useSyncExternalStore(
    subscribeForegroundDiscovery,
    getForegroundDiscoverySnapshot,
    getForegroundDiscoverySnapshot
  );
  useSyncExternalStore(subscribeDiscoveryBootstrap, discoveryBootstrapPhase, discoveryBootstrapPhase);
  useSyncExternalStore(subscribeInternationalDiscoveryClosed, internationalDiscoveryClosed, () => false);
  const { enterCreateAsDefaultPost } = useCreateChooser();
  const kind = currentDiscoveryEmptyKind();
  const city = discoveryDisplayCity();
  const device = getConfirmedDeviceLocation();
  const copy = copyFor(kind, city, Boolean(device));

  return (
    <div className="w-full px-3 py-8 text-center" data-discovery-empty={kind}>
      <p className="text-[15px] font-semibold text-[var(--text)]">{copy.title}</p>
      <p className="mx-auto mt-1 max-w-[18rem] text-[13px] leading-snug text-[var(--text)]/70">{copy.body}</p>
      {copy.actions.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {copy.actions.map((action, index) => (
            <button
              key={action.label}
              type="button"
              disabled={action.disabled}
              className={index === 0 ? `${actionClass} border-0 bg-[var(--text)] text-[var(--bg)] disabled:opacity-60` : `${actionClass} text-[var(--text)]`}
              onClick={action.run}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
      {copy.invite ? <div className="flex justify-center"><InviteFriendsInline /></div> : null}
    </div>
  );

  function copyFor(
    emptyKind: DiscoveryEmptyKind,
    place: string,
    hasDevice: boolean
  ): {
    title: string;
    body: string;
    actions: { label: string; run: () => void; disabled?: boolean }[];
    invite?: boolean;
  } {
    const changeLocation = { label: "Change location", run: () => openDiscoveryLocationSheet() };
    const backToDevice = { label: "Back to your location", run: () => restoreConfirmedDeviceLocation() };
    if (emptyKind === "device") {
      return {
        title: `Be the first in ${place}`,
        body: "Share something interesting around you and help your local community grow.",
        actions: [
          { label: "Create a post", run: () => enterCreateAsDefaultPost() },
          changeLocation,
        ],
        invite: true,
      };
    }
    if (emptyKind === "browsing") {
      return {
        title: `It's quiet in ${place}`,
        body: "Share an experience or an event worth discovering in this city.",
        actions: [
          { label: "Create a post", run: () => enterCreateAsDefaultPost() },
          ...(hasDevice ? [backToDevice] : []),
          changeLocation,
        ],
        invite: true,
      };
    }
    if (emptyKind === "gated") {
      return {
        title: `Coming to ${place}`,
        body: "Help us bring EchoToo to your city. Invite your friends and grow your local community.",
        actions: [changeLocation],
        invite: true,
      };
    }
    if (emptyKind === "restoring") {
      return {
        title: "Finding your location",
        body: "Checking the city saved to this account.",
        actions: [],
      };
    }
    if (emptyKind === "restore-failed") {
      return {
        title: "Location couldn't be restored",
        body: "We couldn't check the city saved to this account.",
        actions: [{ label: "Try again", run: () => retryDiscoveryPreference() }],
      };
    }
    if (emptyKind === "unresolved") {
      const invitation = unresolvedDiscoveryInvitation();
      return {
        title: invitation.title,
        body: invitation.body,
        actions: [invitation.primary, invitation.secondary].flatMap((action) =>
          action ? [action] : []
        ),
      };
    }
    return {
      title: "No posts to show right now.",
      body: "",
      actions: [],
    };
  }
}
