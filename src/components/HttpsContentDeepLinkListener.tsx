/**
 * Native-only: cold `getLaunchUrl` + warm `appUrlOpen` → Post Detail for
 * https://www.echotoo.com/hangout|experience/:uuid.
 * OAuth custom schemes and push taps remain on their existing bridges.
 */
import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  claimHttpsContentDeepLinkNavigation,
  navigateHttpsContentDeepLink,
  parseHttpsContentDeepLink,
} from "../lib/httpsContentDeepLink";
import { isNativeApp } from "../lib/storage/utils/capacitorDetection";

export default function HttpsContentDeepLinkListener() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    if (!isNativeApp()) return;

    let cancelled = false;
    let listener: { remove: () => Promise<void> } | null = null;

    const handleRawUrl = (rawUrl: string) => {
      const link = parseHttpsContentDeepLink(rawUrl);
      if (!link) return;
      if (!claimHttpsContentDeepLinkNavigation(link.path)) return;
      try {
        navigateHttpsContentDeepLink(navigate, locationRef.current, link);
      } catch (e) {
        console.warn(
          "[HttpsContentDeepLink] navigate failed:",
          e instanceof Error ? e.message : String(e)
        );
      }
    };

    const setup = async () => {
      try {
        const { App } = await import("@capacitor/app");
        if (cancelled) return;

        try {
          const launch = await App.getLaunchUrl();
          if (!cancelled && launch?.url) {
            handleRawUrl(launch.url);
          }
        } catch {
          /* getLaunchUrl unavailable / none — ignore */
        }

        if (cancelled) return;

        const handle = await App.addListener("appUrlOpen", (event) => {
          if (cancelled) return;
          handleRawUrl(event.url);
        });

        if (cancelled) {
          void handle.remove();
          return;
        }
        listener = handle;
      } catch (e) {
        console.warn(
          "[HttpsContentDeepLink] Failed to register listeners:",
          e instanceof Error ? e.message : String(e)
        );
      }
    };

    void setup();

    return () => {
      cancelled = true;
      if (listener) {
        void listener.remove();
        listener = null;
      }
    };
  }, [navigate]);

  return null;
}
