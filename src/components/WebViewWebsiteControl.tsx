/**
 * Phase 2A.2 / 2B.1b — web-only "View Website" control.
 * Desktop: top-right of browser chrome (outside phone-frame tab bar).
 * Mobile web: hidden — website entry lives in WelcomeModal (logo).
 * Native: always hidden.
 */
import { Link, useLocation } from "react-router-dom";
import { Paths } from "../router/Paths";
import { DESKTOP_BREAKPOINT } from "../lib/desktopLayoutDetection";
import {
  isNativeAppShell,
  isWebLandingPath,
  markWebWebsiteIntent,
} from "../lib/webAppRouting";
import { useEffect, useState } from "react";

export default function WebViewWebsiteControl() {
  const { pathname } = useLocation();
  const [isDesktop, setIsDesktop] = useState(() => {
    if (typeof window === "undefined") return false;
    if (isNativeAppShell()) return false;
    return window.innerWidth >= DESKTOP_BREAKPOINT;
  });

  useEffect(() => {
    if (isNativeAppShell()) {
      setIsDesktop(false);
      return;
    }
    const update = () => setIsDesktop(window.innerWidth >= DESKTOP_BREAKPOINT);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  if (isNativeAppShell()) return null;
  if (!isDesktop) return null;
  if (isWebLandingPath(pathname)) return null;
  // Public marketing/policy islands already are "website"
  if (
    pathname === Paths.links ||
    pathname === Paths.supportEchoToo ||
    pathname === Paths.privacy ||
    pathname === Paths.terms ||
    pathname === Paths.support
  ) {
    return null;
  }

  return (
    <div
      className="pointer-events-none fixed right-3 z-[45] top-[max(10px,env(safe-area-inset-top,0px))]"
      data-echotoo-view-website="true"
      data-echotoo-view-website-placement="desktop-top"
    >
      <Link
        to={Paths.home}
        onClick={() => markWebWebsiteIntent()}
        className="pointer-events-auto inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)]/90 px-3 py-1.5 text-[11px] font-semibold text-[var(--text)]/80 shadow-sm backdrop-blur-md transition hover:border-[var(--brand)]/40 hover:text-[var(--text)]"
      >
        View Website
      </Link>
    </div>
  );
}
