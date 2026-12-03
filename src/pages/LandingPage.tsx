/**
 * Phase 2A.2 / 2B — marketing landing entry.
 * Desktop: always shown at `/`.
 * Mobile web: auto-enters `/app` unless website intent is set (View Website).
 * Does not mount tab trees / Feed.
 */
import { useLayoutEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  WEB_APP_HOME_PATH,
  shouldMobileWebAutoEnterAppFromLanding,
} from "../lib/webAppRouting";
import MarketingLandingView from "./landing/MarketingLandingView";

export default function LandingPage() {
  const navigate = useNavigate();
  const [showLanding] = useState(
    () => !shouldMobileWebAutoEnterAppFromLanding()
  );

  useLayoutEffect(() => {
    if (showLanding) return;
    navigate(WEB_APP_HOME_PATH, { replace: true });
  }, [navigate, showLanding]);

  if (!showLanding) {
    return null;
  }

  return <MarketingLandingView />;
}
