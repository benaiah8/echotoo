import { Toaster } from "react-hot-toast";
import BottomTab from "./BottomTab";
import InstallAppButton from "./InstallAppButton";
import MobileWebInstallBanner from "./MobileWebInstallBanner";
import InAppNotificationBannerHost from "./notifications/InAppNotificationBannerHost";
import PairUpActiveOverlay from "./ui/PairUpActiveOverlay";
import OpenPlanActiveOverlay from "./ui/OpenPlanActiveOverlay";
import GroupUpActiveOverlay from "./ui/GroupUpActiveOverlay";
import GroupUpRequestersOverlay from "./messages/GroupUpRequestersOverlay";
import OpenPlanRequestersOverlay from "./messages/OpenPlanRequestersOverlay";
import SourceGroupsOverlay from "./social/SourceGroupsOverlay";
import PairUpPhotoPromptMount from "./profile/PairUpPhotoPromptMount";
import PeopleCommentComposerOverlay from "./people/PeopleCommentComposerOverlay";
import OrdinaryErrorToastBar, {
  ORDINARY_ERROR_TOAST_DURATION_MS,
} from "./OrdinaryErrorToastBar";
import { useLocation, useNavigate } from "react-router-dom";
import { useIsDesktopLayout } from "../lib/desktopLayoutDetection";
import { Paths } from "../router/Paths";
import { isWebLandingPath } from "../lib/webAppRouting";
import WebViewWebsiteControl from "./WebViewWebsiteControl";
import { SOCIAL_ACTION_TOASTER_ID } from "../lib/showSocialActionToast";
import {
  DISCOVER_PREF_TOAST_TOP,
  DISCOVER_PREF_TOASTER_ID,
} from "../lib/showDiscoverPrefToast";
import {
  DUO_ALREADY_MATCHED_TOAST_TOP,
  DUO_ALREADY_MATCHED_TOASTER_ID,
} from "../lib/showDuoAlreadyMatchedToast";

/**
 * Floating UI outside the desktop phone shell.
 * BottomTab: mobile / native only — on desktop web it renders inside
 * `DesktopShellWrapper` so it stays attached to the phone frame.
 */
export default function AppFloatingChrome() {
  const isDesktop = useIsDesktopLayout();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const linksPage =
    pathname === Paths.links || pathname === Paths.supportEchoToo;
  const landingPage = isWebLandingPath(pathname);
  const structuralHarness =
    __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ &&
    pathname === Paths.iosStabilityStructure;
  const hideAppChrome = linksPage || landingPage || structuralHarness;

  return (
    <>
      {!isDesktop && !hideAppChrome ? <BottomTab /> : null}
      <WebViewWebsiteControl />

      <InAppNotificationBannerHost />

      <PairUpActiveOverlay />
      <OpenPlanActiveOverlay />
      <GroupUpActiveOverlay />
      <PeopleCommentComposerOverlay />
      <SourceGroupsOverlay />
      <GroupUpRequestersOverlay />
      <OpenPlanRequestersOverlay />
      {/* Photo gate AFTER social sheets so equal-z ties still paint on top; z-150 > browse 140. */}
      <PairUpPhotoPromptMount />

      <Toaster
        position="top-center"
        containerStyle={{
          top: "calc(12px + env(safe-area-inset-top, 0px))",
          zIndex: 10050,
        }}
        toastOptions={{
          style: { background: "#111", color: "#fff" },
          success: {
            iconTheme: { primary: "#F7D047", secondary: "#111" },
          },
          error: {
            duration: ORDINARY_ERROR_TOAST_DURATION_MS,
          },
        }}
      >
        {(t) => <OrdinaryErrorToastBar toast={t} />}
      </Toaster>

      {/* Discover preference status only — top, below notch/status bar */}
      <Toaster
        toasterId={DISCOVER_PREF_TOASTER_ID}
        position="top-center"
        gutter={8}
        containerStyle={{
          top: DISCOVER_PREF_TOAST_TOP,
          zIndex: 10050,
        }}
        toastOptions={{
          duration: 6500,
          style: {
            background: "transparent",
            boxShadow: "none",
            padding: 0,
          },
        }}
      />

      {/* Duo already-matched — compact informational, below People top nav */}
      <Toaster
        toasterId={DUO_ALREADY_MATCHED_TOASTER_ID}
        position="top-center"
        gutter={8}
        containerStyle={{
          top: DUO_ALREADY_MATCHED_TOAST_TOP,
          zIndex: 10050,
        }}
        toastOptions={{
          duration: 6500,
          style: {
            background: "transparent",
            boxShadow: "none",
            padding: 0,
          },
        }}
      />

      {/* Duo/Group social feedback — default above bottom nav; Source Groups overrides bottom via CSS var */}
      <Toaster
        toasterId={SOCIAL_ACTION_TOASTER_ID}
        position="bottom-center"
        gutter={8}
        containerStyle={{
          bottom: `var(--social-action-toast-bottom, calc(72px + var(--safe-area-bottom-layout, 0px)))`,
          zIndex: 10040,
        }}
        toastOptions={{
          duration: 6500,
          style: {
            background: "transparent",
            boxShadow: "none",
            padding: 0,
          },
        }}
      />

      {!hideAppChrome ? <MobileWebInstallBanner /> : null}
      {!hideAppChrome ? <InstallAppButton /> : null}
      {__ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ &&
      pathname !== Paths.iosStabilityDiagnostics &&
      pathname !== Paths.iosStabilityStructure ? (
        <button
          type="button"
          className="fixed bottom-[calc(84px+env(safe-area-inset-bottom,0px))] left-3 z-[10060] rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-[11px] font-medium text-[var(--text)]"
          onClick={() => navigate(Paths.iosStabilityDiagnostics)}
        >
          Stability report
        </button>
      ) : null}
    </>
  );
}
