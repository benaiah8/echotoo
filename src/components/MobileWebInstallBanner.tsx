/**
 * Compact install CTA for mobile web browsers only.
 * Does not run in native Capacitor apps or desktop layout.
 * Store URLs: {@link storeLinks}. PWA Save-to-Home remains in InstallAppButton.
 */
import { useEffect, useState } from "react";
import { PiX } from "react-icons/pi";
import { useLocation } from "react-router-dom";
import { useIsDesktopLayout } from "../lib/desktopLayoutDetection";
import {
  dismissMobileWebInstallBanner,
  isEditableFocusTarget,
  resolveMobileWebInstallCtaLabel,
  resolveMobileWebInstallPlatform,
  resolveMobileWebInstallStoreUrl,
  shouldShowMobileWebInstallBanner,
} from "../lib/mobileWebInstallBanner";
import { openExternalUrl } from "../lib/openExternalUrl";
import { isNativeApp } from "../lib/storage/utils/capacitorDetection";

/**
 * Above bottom tab / safe area; below drawers (z-100), toasts, and comment
 * composer (z-30) so those surfaces win when they share the bottom stack.
 */
const BANNER_BOTTOM =
  "calc(72px + var(--safe-area-bottom-layout, 0px) + 6px)";

export default function MobileWebInstallBanner() {
  const isDesktop = useIsDesktopLayout();
  const { pathname } = useLocation();
  const [dismissed, setDismissed] = useState(false);
  const [suppressForEditable, setSuppressForEditable] = useState(false);

  const native = isNativeApp();
  const ua =
    typeof navigator !== "undefined" ? navigator.userAgent : "";
  const platform = resolveMobileWebInstallPlatform(ua);
  const storeUrl = platform
    ? resolveMobileWebInstallStoreUrl(platform)
    : null;
  const ctaLabel = platform
    ? resolveMobileWebInstallCtaLabel(platform)
    : "Install";

  const eligible =
    !dismissed &&
    Boolean(storeUrl) &&
    shouldShowMobileWebInstallBanner({
      isNativeApp: native,
      isDesktopLayout: isDesktop,
      userAgent: ua,
      pathname,
    });

  useEffect(() => {
    if (!eligible) return;

    const sync = () => {
      setSuppressForEditable(isEditableFocusTarget(document.activeElement));
    };
    sync();
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", sync);
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", sync);
    };
  }, [eligible]);

  if (!eligible || suppressForEditable || !storeUrl || !platform) return null;

  const onDismiss = () => {
    dismissMobileWebInstallBanner();
    setDismissed(true);
  };

  const onInstall = () => {
    void openExternalUrl(storeUrl);
  };

  return (
    <div
      role="region"
      aria-label="Get the EchoToo app"
      data-mobile-web-install-banner="true"
      className="pointer-events-none fixed inset-x-0 z-[28] flex justify-center px-3"
      style={{ bottom: BANNER_BOTTOM }}
    >
      <div
        className="pointer-events-auto flex w-full max-w-md items-center gap-2 rounded-2xl border px-2.5 py-2 shadow-[0_8px_24px_-12px_rgba(0,0,0,0.55)]"
        style={{
          backgroundColor: "var(--glass-bg)",
          borderColor: "var(--border)",
          backdropFilter: "blur(var(--glass-blur, 12px))",
          WebkitBackdropFilter: "blur(var(--glass-blur, 12px))",
        }}
      >
        <p className="min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[var(--text)]">
          Get the app for a better experience
        </p>
        <button
          type="button"
          onClick={onInstall}
          className="shrink-0 max-w-[11.5rem] rounded-xl bg-[var(--brand)] px-2.5 py-1.5 text-left text-[11px] font-semibold leading-tight text-[var(--brand-ink)] touch-manipulation"
        >
          {ctaLabel}
        </button>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss install banner"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--text)]/65 touch-manipulation hover:text-[var(--text)]"
        >
          <PiX size={16} aria-hidden />
        </button>
      </div>
    </div>
  );
}
