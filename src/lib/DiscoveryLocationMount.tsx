import { useEffect, useSyncExternalStore } from "react";
import { DiscoveryLocationSheet } from "../components/discovery/DiscoveryLocationSheet";
import { InviteFriendsSheet } from "../components/discovery/InviteFriendsSheet";
import {
  inviteFriendsSheetIsOpen,
  subscribeInviteFriendsSheet,
} from "./inviteFriendsSheet";
import {
  discoveryLocationSheetIsOpen,
  subscribeDiscoveryLocationSheet,
} from "./discoveryLocationSheet";
import { App as CapacitorApp } from "@capacitor/app";
import { supabase } from "./supabaseClient";
import { isNativeApp } from "./storage/utils/capacitorDetection";
import { attachInitialDiscoveryLocation } from "./discoveryInitialLocation";
import {
  attachDiscoveryLifecycle,
  readDeviceFix,
  reconcileDiscoveryPreferenceOnResume,
  setDiscoveryAccount,
} from "./discoveryLocation";
import { refreshForegroundDiscovery } from "./discoveryLocationSelector";

/** One listener for the app. GPS starts when automatic mode is applied, not on tab changes. */
export function DiscoveryLocationMount() {
  useEffect(() => {
    const stopPrompt = attachInitialDiscoveryLocation();
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setDiscoveryAccount(session?.user?.id ?? null);
    });
    const stop = attachDiscoveryLifecycle({
      readFix: readDeviceFix,
      onForeground: () => {
        void (async () => {
          await reconcileDiscoveryPreferenceOnResume();
          await refreshForegroundDiscovery();
        })();
      },
      subscribeResume: (onResume) => {
        let entry = 0;
        let consumed = -1;
        const run = () => {
          if (consumed === entry) return;
          consumed = entry;
          onResume();
        };
        const leave = () => {
          entry += 1;
        };
        const onVisible = () => {
          if (document.visibilityState === "visible") run();
          else leave();
        };
        document.addEventListener("visibilitychange", onVisible);
        let removeNative = () => undefined;
        if (isNativeApp()) {
          void CapacitorApp.addListener("appStateChange", ({ isActive }) => {
            if (isActive) run();
            else leave();
          }).then((handle) => {
            removeNative = () => {
              void handle.remove();
            };
          });
          void CapacitorApp.addListener("resume", run).then((handle) => {
            const previous = removeNative;
            removeNative = () => {
              previous();
              void handle.remove();
            };
          });
        }
        return () => {
          document.removeEventListener("visibilitychange", onVisible);
          removeNative();
        };
      },
    });
    return () => {
      data.subscription.unsubscribe();
      stopPrompt();
      stop();
    };
  }, []);
  const locationSheetOpen = useSyncExternalStore(
    subscribeDiscoveryLocationSheet,
    discoveryLocationSheetIsOpen,
    () => false
  );
  const inviteSheetOpen = useSyncExternalStore(
    subscribeInviteFriendsSheet,
    inviteFriendsSheetIsOpen,
    () => false
  );
  return (
    <>
      {locationSheetOpen ? <DiscoveryLocationSheet /> : null}
      {inviteSheetOpen ? <InviteFriendsSheet /> : null}
    </>
  );
}
