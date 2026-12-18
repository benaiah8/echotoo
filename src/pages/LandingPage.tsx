/**
 * Phase 2A.2 / 2B / 3E — marketing landing entry at `/`.
 * Web (mobile + desktop): always shows the marketing homepage.
 * Interactive app entry is `/app` via explicit CTAs (Open Web App).
 * Native Capacitor never mounts this route as marketing (`isWebLandingPath` is false).
 * Does not mount tab trees / Feed.
 */
import MarketingLandingView from "./landing/MarketingLandingView";

export default function LandingPage() {
  return <MarketingLandingView />;
}
