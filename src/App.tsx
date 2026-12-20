import "./App.css";
import GlobalErrorHandler from "./wrappers/GlobalErrorHandler";
import AppErrorBoundary from "./wrappers/AppErrorBoundary";
import AppRouter from "./router/AppRouter";
import { useEffect, useState } from "react";
import { useDispatch } from "react-redux";
import { setAuthUser } from "./reducers/authReducer";
import { supabase } from "./lib/supabaseClient";
import { clearAuthCache } from "./api/services/follows";
import { releaseDraftsOnSessionBoundary } from "./lib/drafts";
import { runPreviousAccountCleanup } from "./lib/sessionIsolation";
import {
  applyBootstrapSession,
  applySessionAuthEvent,
  getSessionSnapshot,
} from "./lib/sessionOwnership";
import {
  clearInvalidRefreshLatch,
  decideAuthPublish,
  invalidRefreshIsLatched,
  userAuthAttemptActive,
} from "./lib/authSessionRecovery";
import { applyTheme, getInitialTheme } from "./lib/theme";
import { noteReactAppUnmount } from "./lib/iosStabilityDiagnostics";
import { initDmMessageTextSize } from "./lib/messages/dmMessageTextSize";
import { BrowserRouter } from "react-router-dom";
import { RetainedRouteSignals } from "./lib/retainedTabRoute";
import { DiscoveryLocationMount } from "./lib/DiscoveryLocationMount";
import { CreateChooserProvider } from "./context/CreateChooserContext";
import { OwlMessageModalProvider } from "./context/OwlMessageModalContext";
import OnboardingWrapper from "./components/onboarding/OnboardingWrapper";
import CapacitorOAuthListener from "./components/CapacitorOAuthListener";
import HttpsContentDeepLinkListener from "./components/HttpsContentDeepLinkListener";
import AuthContentReturnPathCapture from "./components/AuthContentReturnPathCapture";
import DesktopShellWrapper from "./components/DesktopShellWrapper";
import AppFloatingChrome from "./components/AppFloatingChrome";
import PublicDocumentSeo from "./components/PublicDocumentSeo";
import { isNativeApp } from "./lib/storage/utils/capacitorDetection";
import {
  sameStartupShell,
  SESSION_RESOLVE_CAP_MS,
  shellAllowsAccountSurfaces,
  startupShellFromSession,
  type StartupShell,
} from "./lib/startupShell";
import { dbg, dumpAuthEnv } from "./lib/authDebug";
import { store } from "./app/store";
import AnimatedLogo from "./components/ui/AnimatedLogo";
import { setupCacheInvalidationListeners } from "./lib/cacheInvalidation";
import { networkRecovery } from "./lib/networkRecovery";
import { initAppSafeAreaBottom } from "./lib/appSafeAreaBottom";
import AppUpdateRuntimeController from "./components/AppUpdateRuntimeController";
import CompanyAnnouncementRuntimeController from "./components/CompanyAnnouncementRuntimeController";
import UsageAnalyticsMount from "./components/UsageAnalyticsMount";
import PostEngagementRealtimeMount from "./components/PostEngagementRealtimeMount";
import MessagesUnreadRealtimeMount from "./components/MessagesUnreadRealtimeMount";
import MessagesActivitiesAttentionMount from "./components/MessagesActivitiesAttentionMount";
import PushRegistrationMount from "./components/PushRegistrationMount";
import AndroidPushAlertChannelMount from "./components/AndroidPushAlertChannelMount";
import NativePushPermissionPromptGate from "./components/notifications/NativePushPermissionPromptGate";
import NativePushTapNavigationBridge from "./components/NativePushTapNavigationBridge";
import NativePushForegroundBridge from "./components/notifications/NativePushForegroundBridge";
import {
  consumeProfileDefaultsLoginPending,
  persistProviderProfileDefaultsAfterSignIn,
} from "./lib/persistProviderProfileDefaults";
import { registerDevBunnyUploadInitSmokeTestHook } from "./lib/devBunnyUploadInitSmokeTest";
import {
  emitVideoCrashStartupDiagnostic,
  installVideoCrashDiagWindowHook,
  installVideoCrashErrorCorrelation,
} from "./lib/videoCrashDiagnostics";
import EchoFeedDebugPanel from "./components/dev/EchoFeedDebugPanel";

function App() {
  const dispatch = useDispatch();
  const [shell, setShell] = useState<StartupShell>({ kind: "pending" });
  const showSplash = shell.kind === "pending";
  const accountSurfacesReady = shellAllowsAccountSurfaces(shell);

  const noteSessionShell = (timedOut: boolean) => {
    const next = startupShellFromSession(getSessionSnapshot().phase, timedOut);
    setShell((current) => (sameStartupShell(current, next) ? current : next));
  };

  if (process.env.NODE_ENV !== "production") {
    // @ts-ignore
    if (!(store.getState() as any).auth)
      console.warn(
        "[auth] Redux 'auth' reducer not mounted; falling back to Supabase session only"
      );
  }

  useEffect(() => registerDevBunnyUploadInitSmokeTestHook(), []);

  useEffect(() => {
    if (showSplash) return;
    const stopErrorCorrelation = installVideoCrashErrorCorrelation();
    installVideoCrashDiagWindowHook();
    void emitVideoCrashStartupDiagnostic();
    return () => {
      stopErrorCorrelation();
    };
  }, [showSplash]);

  useEffect(() => {
    return () => noteReactAppUnmount();
  }, []);

  useEffect(() => {
    applyTheme(getInitialTheme());
    initDmMessageTextSize();
    const stopSafeArea = initAppSafeAreaBottom();

    // [OPTIMIZATION: Phase 3 - Event] Setup event-based cache invalidation
    // Why: Automatically invalidates related caches when profile or follow status changes
    setupCacheInvalidationListeners();

    // [OPTIMIZATION: Phase 7.1.6] Initialize network recovery
    // Why: Automatically retries failed requests when network comes back online
    // Note: networkRecovery singleton is initialized automatically

    dumpAuthEnv();

    const cap = window.setTimeout(() => noteSessionShell(true), SESSION_RESOLVE_CAP_MS);

    let authDbgOrder = 0;
    supabase.auth.getSession().then(({ data }) => {
      const u = data.session?.user;
      dbg("App:bootstrap_getSession", {
        order: ++authDbgOrder,
        source: "initial_getSession",
        hasSession: !!data.session,
        hasUserId: !!u?.id,
      });
      const boot = applyBootstrapSession(u?.id ?? null);
      noteSessionShell(false);
      if (boot.kind === "noop") return;
      dispatch(setAuthUser(u ? { id: u.id, email: u.email } : (null as any)));
    });

    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      const u = session?.user;
      dbg("App:onAuthStateChange", {
        order: ++authDbgOrder,
        event,
        hasSession: !!session,
        hasUserId: !!u?.id,
      });

      const publish = decideAuthPublish({
        event,
        hasUser: !!u?.id,
        invalidRefreshLatched: invalidRefreshIsLatched(),
        userAttemptActive: userAuthAttemptActive(),
      });
      if (publish === "ignore_stale_recovery") {
        // Defer so this callback is not still inside GoTrue's storage lock.
        queueMicrotask(() => {
          void supabase.auth.signOut({ scope: "local" });
        });
        return;
      }
      if (event === "SIGNED_IN" && u && userAuthAttemptActive()) {
        clearInvalidRefreshLatch();
      }

      const transition = applySessionAuthEvent(event, u?.id ?? null);
      noteSessionShell(false);
      if (transition.kind === "noop") return;

      // Feed and viewer stores clear only when the account boundary changes.
      // TOKEN_REFRESHED for the same user keeps caches. Guest → user does not
      // wipe keyed feed rows (a new generation still drops in-flight writes).
      if (event === "SIGNED_OUT" || transition.isolatePreviousAccount) {
        runPreviousAccountCleanup();
      }

      releaseDraftsOnSessionBoundary({
        nextUserId: transition.userId,
        retainUnowned: transition.retainUnownedDrafts,
      });

      if (!transition.preservesViewerData) {
        clearAuthCache();
      }
      dispatch(setAuthUser(u ? { id: u.id, email: u.email } : (null as any)));

      // Real sign-in only (email/OAuth intent flag). Skip INITIAL_SESSION / restored sessions.
      if (event === "SIGNED_IN" && u && consumeProfileDefaultsLoginPending()) {
        void persistProviderProfileDefaultsAfterSignIn(u);
      }
    });

    return () => {
      window.clearTimeout(cap);
      stopSafeArea();
      sub.subscription.unsubscribe();
      // Cleanup network recovery on unmount
      networkRecovery.destroy();
    };
  }, [dispatch]);

  return (
    <GlobalErrorHandler>
      {/* Animated Logo Splash Screen */}
      {showSplash && (
        <AnimatedLogo hold />
      )}

      {/* Router MUST wrap BottomTab and all route content */}
      <BrowserRouter>
        <RetainedRouteSignals>
        <DiscoveryLocationMount />
        <PublicDocumentSeo />
        {!showSplash && isNativeApp() && <NativePushTapNavigationBridge />}
        {!showSplash && isNativeApp() && <NativePushForegroundBridge />}
        {!showSplash && <UsageAnalyticsMount />}
        <PostEngagementRealtimeMount />
        <MessagesUnreadRealtimeMount />
        <MessagesActivitiesAttentionMount />
        {isNativeApp() && <AndroidPushAlertChannelMount />}
        {isNativeApp() && <PushRegistrationMount />}
        {isNativeApp() && <CapacitorOAuthListener />}
        {!showSplash && isNativeApp() && <HttpsContentDeepLinkListener />}
        <AuthContentReturnPathCapture />
        {!showSplash && <AppUpdateRuntimeController />}
        {!showSplash && <CompanyAnnouncementRuntimeController />}
        <AppErrorBoundary>
          <CreateChooserProvider>
            <OwlMessageModalProvider>
              <NativePushPermissionPromptGate appContentReady={!showSplash} />
              <div className="app-shell">
                <DesktopShellWrapper>
                  <OnboardingWrapper>
                    <AppRouter
                      contentReady={!showSplash}
                      accountSurfacesReady={accountSurfacesReady}
                    />
                  </OnboardingWrapper>
                </DesktopShellWrapper>

                <AppFloatingChrome />
              </div>
              {import.meta.env.DEV ? <EchoFeedDebugPanel /> : null}
            </OwlMessageModalProvider>
          </CreateChooserProvider>
        </AppErrorBoundary>
        </RetainedRouteSignals>
      </BrowserRouter>
    </GlobalErrorHandler>
  );
}

export default App;
