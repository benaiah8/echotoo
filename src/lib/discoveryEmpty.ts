/**
 * Empty-state choice from the identity already on screen.
 * A closed release gate, a failed request, and a filtered feed are not an empty city.
 */
import { discoveryCacheKey, type DiscoveryIdentity } from "./discoveryIdentity";
import {
  getConfirmedDeviceLocation,
  getDiscoveryLocationState,
  retryDiscoveryPreference,
  type LocationBasis,
} from "./discoveryLocation";
import {
  currentLocationFailureMessage,
  discoveryLocationUiVisible,
  discoverySourceDescription,
  getForegroundDiscoverySnapshot,
  requestForegroundDiscovery,
} from "./discoveryLocationSelector";
import { openDiscoveryLocationSheet } from "./discoveryLocationSheet";
import { discoveryBootstrapPhase } from "./discoveryBootstrap";
import {
  getActiveDiscoveryIdentity,
  internationalDiscoveryClosed,
} from "./discoveryRequest";

export type DiscoveryEmptyKind =
  | "device"
  | "browsing"
  | "filtered"
  | "gated"
  | "unresolved"
  | "restoring"
  | "restore-failed"
  | "failure"
  | "ordinary";

export function classifyDiscoveryEmpty(input: {
  geographicUi: boolean;
  filtersActive: boolean;
  requestFailed: boolean;
  mode: DiscoveryIdentity["mode"];
  basis: LocationBasis;
  internationalClosed: boolean;
  activeKey: string;
  confirmedDeviceKey: string | null;
  displayedOrigin: "device" | "manual" | "inherited" | null;
}): DiscoveryEmptyKind {
  if (input.requestFailed) return "failure";
  if (input.filtersActive) return "filtered";
  if (!input.geographicUi) return "ordinary";
  if (input.mode === "international" && input.internationalClosed) return "gated";
  if (input.mode === "unset" || input.basis === "unresolved") return "unresolved";
  if (input.mode === "legacy") return "ordinary";
  if (
    input.displayedOrigin === "device" &&
    input.confirmedDeviceKey != null &&
    input.confirmedDeviceKey === input.activeKey
  ) {
    return "device";
  }
  if (input.displayedOrigin === "device" && input.confirmedDeviceKey == null) return "device";
  return "browsing";
}

export function currentDiscoveryEmptyKind(filtersActive = false, requestFailed = false): DiscoveryEmptyKind {
  const phase = discoveryBootstrapPhase();
  if (phase === "pending") return "restoring";
  if (phase === "failed") return "restore-failed";
  const state = getDiscoveryLocationState();
  const identity = getActiveDiscoveryIdentity();
  const device = getConfirmedDeviceLocation();
  const displayedOrigin = state.source === "automatic" && state.basis === "chosen"
    ? "device"
    : state.source === "manual"
      ? "manual"
      : "inherited";
  return classifyDiscoveryEmpty({
    geographicUi: discoveryLocationUiVisible(),
    filtersActive,
    requestFailed,
    mode: identity.mode,
    basis: state.basis,
    internationalClosed: internationalDiscoveryClosed(),
    activeKey: discoveryCacheKey(identity),
    confirmedDeviceKey: device ? discoveryCacheKey(device.identity) : null,
    displayedOrigin,
  });
}

export function discoveryDisplayCity(): string {
  return discoverySourceDescription(getDiscoveryLocationState()).title;
}

export type PeopleEmptyPresentation = {
  title: string;
  body: string;
  ctaLabel?: string;
  onCta?: () => void;
  ctaDisabled?: boolean;
  secondaryLabel?: string;
  onSecondary?: () => void;
  textActionLabel?: string;
  onTextAction?: () => void;
  inviteInline?: boolean;
};

export type DiscoveryLocationInvitation = {
  title: string;
  body: string;
  primary?: { label: string; run: () => void; disabled?: boolean };
  secondary?: { label: string; run: () => void };
};

const LOCATION_INVITATION_TITLE = "Discover what's around you";
const LOCATION_INVITATION_BODY =
  "Allow location access to discover nearby posts, events and experiences.";
const LOCATION_DENIED_BODY =
  "Location access is off. Choose a city to discover posts, events and experiences.";

function exploreAnotherLocation(): { label: string; run: () => void } {
  return { label: "Explore another location", run: () => openDiscoveryLocationSheet() };
}

/**
 * One invitation for an unresolved scope. Denied and restricted permission
 * offer a city and do not ask again. A timeout or unavailable reading can
 * be retried. The allow action starts the shared foreground read.
 */
export function unresolvedDiscoveryInvitation(): DiscoveryLocationInvitation {
  const permission = getDiscoveryLocationState().permission;
  const foreground = getForegroundDiscoverySnapshot();
  const denied = permission === "denied" || foreground.failure === "denied";
  if (denied) {
    return {
      title: LOCATION_INVITATION_TITLE,
      body: LOCATION_DENIED_BODY,
      primary: exploreAnotherLocation(),
    };
  }
  const temporary = foreground.failure;
  if (!temporary) {
    return {
      title: "Finding your location",
      body: "Checking nearby posts, events and experiences.",
    };
  }
  return {
    title: LOCATION_INVITATION_TITLE,
    body: temporary ? currentLocationFailureMessage(temporary) : LOCATION_INVITATION_BODY,
    primary: {
      label: foreground.pending ? "Finding location" : "Try again",
      disabled: foreground.pending,
      run: () => {
        if (getForegroundDiscoverySnapshot().pending) return;
        void requestForegroundDiscovery();
      },
    },
    secondary: exploreAnotherLocation(),
  };
}

function locationActions(base: PeopleEmptyPresentation, cityTitle: string, cityBody: string): PeopleEmptyPresentation {
  return {
    title: cityTitle,
    body: cityBody,
    textActionLabel: base.ctaLabel,
    onTextAction: base.onCta,
    inviteInline: true,
    secondaryLabel: "Change location",
    onSecondary: () => openDiscoveryLocationSheet(),
  };
}

/**
 * Geographic People surfaces share Home's availability rules.
 * Duo and joined groups pass geographic false and keep their own empty state.
 */
export function presentPeopleDiscoveryEmpty(
  base: PeopleEmptyPresentation,
  options?: { geographic?: boolean }
): PeopleEmptyPresentation {
  if (!options?.geographic) return base;
  const kind = currentDiscoveryEmptyKind();
  const city = discoveryDisplayCity();
  if (kind === "gated") {
    return {
      title: `Coming to ${city}`,
      body: "Help us bring EchoToo to your city. Invite your friends and grow your local community.",
      inviteInline: true,
      secondaryLabel: "Change location",
      onSecondary: () => openDiscoveryLocationSheet(),
    };
  }
  if (kind === "restoring") {
    return {
      title: "Finding your location",
      body: "Checking the city saved to this account.",
    };
  }
  if (kind === "restore-failed") {
    return {
      title: "Location couldn't be restored",
      body: "We couldn't check the city saved to this account.",
      ctaLabel: "Try again",
      onCta: () => retryDiscoveryPreference(),
    };
  }
  if (kind === "unresolved") {
    const invitation = unresolvedDiscoveryInvitation();
    return {
      title: invitation.title,
      body: invitation.body,
      ctaLabel: invitation.primary?.label,
      onCta: invitation.primary?.run,
      ctaDisabled: invitation.primary?.disabled,
      secondaryLabel: invitation.secondary?.label,
      onSecondary: invitation.secondary?.run,
    };
  }
  if (kind === "browsing") {
    return locationActions(
      base,
      `It's quiet in ${city}`,
      base.ctaLabel
        ? "Share something relevant happening in this city."
        : "There isn't anything to discover here yet."
    );
  }
  if (kind === "device") {
    return locationActions(
      base,
      `Be the first in ${city}`,
      base.ctaLabel
        ? base.body
        : "Share something interesting around you and help your local community grow."
    );
  }
  if (kind === "ordinary") {
    return locationActions(base, base.title, base.body);
  }
  return base;
}
