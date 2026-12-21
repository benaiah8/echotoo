// src/router/AppRouter.tsx
import {
  lazy,
  Suspense,
  useEffect,
  useState,
  type ComponentType,
  type LazyExoticComponent,
} from "react";
import {
  Routes,
  Route,
  Navigate,
  useLocation,
  useNavigate,
  type Location,
} from "react-router-dom";
import { Paths, isMessagesConversationPath, isCreateFlowPath } from "./Paths";
import { RequireAuthRoute } from "./RequireAuthRoute";
import { RequireReviewerRoute } from "./RequireReviewerRoute";
import {
  getAppliedIsolationMode,
  isStructuralIsolationMode,
  isolationModeReady,
  onIsolationModeReady,
} from "../lib/iosStabilityDiagnostics";
import { ADMIN_MANAGEMENT_ENABLED } from "../lib/featureFlags";
// [PHASE 2 TESTING] Temporarily using new version for testing
// OLD: import { PersistentTabContainer } from "./PersistentTabContainer";
import { PersistentTabContainer } from "./PersistentTabContainer.new";
import LandingPage from "../pages/LandingPage";
import {
  appHomePath,
  isAppHomePath,
  isInteractiveAppTabPath,
  isNativeAppShell,
  isWebLandingPath,
  WEB_APP_HOME_PATH,
} from "../lib/webAppRouting";

// Non-tab pages (overlays, flows, utilities)
import CreatePage from "../pages/CreatePage";
import CreateTitlePage from "../pages/CreateTitlePage";
import CreateActivitiesPage from "../pages/CreateActivitiesPage";
import CreateCategoryPage from "../pages/CreateCategoryPage";
import CreateFinalizePage from "../pages/CreateFinalizePage";
import CreateMapPage from "../pages/CreateMapPage";
import ExperiencePage from "../pages/ExperiencePage";
import FeedTestPage from "../pages/FeedTestPage";
import DirectMessagePage from "../pages/messages/DirectMessagePage";
import OpenDmPage from "../pages/dev/OpenDmPage";
import MinePortraitStackPreview from "../pages/dev/MinePortraitStackPreview";
import OpenPlanRequestersListPreview from "../pages/dev/OpenPlanRequestersListPreview";
import AuthCallback from "../pages/AuthCallback";
import PostDetailModal from "../components/PostDetailModal";
import CreateFlowLayout from "../components/create/CreateFlowLayout";
import { isPostDetailRoutePath } from "../lib/inviteOverlayHistory";

/**
 * Web builds keep internal tools. Android and iOS release builds set
 * ECHOTOO_BUILD_TARGET and compile this to false, dropping the page modules.
 */
const InternalLandingPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/internal/InternalLandingPage"))
  : null;
const ReportsReviewPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/reviews/ReportsReviewPage"))
  : null;
const AppUpdatesPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/internal/AppUpdatesPage"))
  : null;
const CompanyAnnouncementsPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/internal/CompanyAnnouncementsPage"))
  : null;
const CrashReportsPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/internal/CrashReportsPage"))
  : null;
const UsageAnalyticsPage = __ECHOTOO_INTERNAL_TOOLS__
  ? lazy(() => import("../pages/internal/UsageAnalyticsPage"))
  : null;
const AdministratorsPage =
  __ECHOTOO_INTERNAL_TOOLS__ && ADMIN_MANAGEMENT_ENABLED
    ? lazy(() => import("../pages/internal/AdministratorsPage"))
    : null;
const IosStabilityDiagnosticsPage = __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__
  ? lazy(() => import("../pages/internal/IosStabilityDiagnosticsPage"))
  : null;
const IosStructuralScrollHarness = __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__
  ? lazy(() => import("../pages/internal/IosStructuralScrollHarness"))
  : null;

function useDiagnosticIsolationState(): {
  ready: boolean;
  structural: boolean;
} {
  const [ready, setReady] = useState(isolationModeReady);
  const [mode, setMode] = useState(getAppliedIsolationMode);
  useEffect(
    () =>
      onIsolationModeReady(() => {
        setMode(getAppliedIsolationMode());
        setReady(true);
      }),
    [],
  );
  return {
    ready,
    structural: ready && isStructuralIsolationMode(mode),
  };
}

function StructuralControlRestore({ structural }: { structural: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!structural) return;
    if (location.pathname === Paths.iosStabilityDiagnostics) return;
    if (location.pathname === Paths.iosStabilityStructure) return;
    navigate(Paths.iosStabilityStructure, { replace: true });
  }, [location.pathname, navigate, structural]);
  return null;
}

function AdminManagementDisabledRoute() {
  return (
    <RequireAuthRoute>
      <RequireReviewerRoute>
        <p
          className="px-4 py-8 text-center text-sm text-[var(--text)]/70"
          role="status"
        >
          Admin management is turned off.
        </p>
      </RequireReviewerRoute>
    </RequireAuthRoute>
  );
}

/** Element only. <Routes> accepts <Route> children, not a component that returns one. */
function InternalToolPage({
  page: Page,
}: {
  page: LazyExoticComponent<ComponentType>;
}) {
  return (
    <RequireAuthRoute>
      <RequireReviewerRoute>
        <Suspense
          fallback={
            <p
              className="px-4 py-8 text-center text-sm text-[var(--text)]/70"
              role="status"
            >
              Checking access…
            </p>
          }
        >
          <Page />
        </Suspense>
      </RequireReviewerRoute>
    </RequireAuthRoute>
  );
}

/**
 * Legacy `/create/preview` → Finalize (replace) so Preview never mounts or publishes.
 * Preserves search/hash/state; draft/edit bootstrap stays in localStorage.
 */
function RedirectCreatePreviewToFinalize() {
  const location = useLocation();
  return (
    <Navigate
      to={{
        pathname: Paths.createFinalize,
        search: location.search,
        hash: location.hash,
      }}
      replace
      state={location.state}
    />
  );
}

/** Cold/direct post detail opens: home tab stays mounted behind PostDetailModal. */
function defaultPostDetailBackground(): Location {
  return {
    pathname: appHomePath(),
    search: "",
    hash: "",
    key: "default",
    state: null,
  };
}

/** Cold/direct conversation opens: Messages inbox tab stays mounted underneath. */
const DEFAULT_MESSAGES_BACKGROUND: Location = {
  pathname: "/messages",
  search: "",
  hash: "",
  key: "default",
  state: null,
};

// Policy & legal pages
import PrivacyPage from "../pages/policy/PrivacyPage";
import TermsPage from "../pages/policy/TermsPage";
import CommunityGuidelinesPage from "../pages/policy/CommunityGuidelinesPage";
import ChildSafetyPage from "../pages/policy/ChildSafetyPage";
import DeleteAccountPage from "../pages/policy/DeleteAccountPage";
import ReportingPage from "../pages/policy/ReportingPage";
import SupportPage from "../pages/policy/SupportPage";
import SafetyPage from "../pages/policy/SafetyPage";
import LinksPage from "../pages/LinksPage";
import SupportEchoTooPage from "../pages/SupportEchoTooPage";

/**
 * App Router - Tab Architecture
 *
 * Phase 2A: web `/` is LandingPage (no tabs); web Home is `/app`.
 * Native keeps `/` as Home. Shared helpers: webAppRouting.ts.
 */
function isTabPath(pathname: string): boolean {
  return isInteractiveAppTabPath(pathname);
}

type AppRouterProps = {
  /** When false, tab pages (incl. home feed) are not mounted — used during startup splash. */
  contentReady?: boolean;
  /** False while auth is uninitialized or the resolve cap left it unresolved. */
  accountSurfacesReady?: boolean;
};

export default function AppRouter({
  contentReady = true,
  accountSurfacesReady = true,
}: AppRouterProps) {
  const location = useLocation();
  const state = location.state as { backgroundLocation?: Location } | null;
  const requestedBackground = state?.backgroundLocation;
  /**
   * A conversation path must never be the Messages modal underlay / overlay match
   * source — that leaves a stale thread mounted when opening another conversation.
   */
  const backgroundIsConversation =
    !!requestedBackground &&
    isMessagesConversationPath(requestedBackground.pathname ?? "");
  const backgroundLocation = backgroundIsConversation
    ? undefined
    : requestedBackground;
  const isDetailRoute = isPostDetailRoutePath(location.pathname);
  const isConversationRoute = isMessagesConversationPath(location.pathname);
  const effectiveBackground =
    backgroundLocation ??
    (isDetailRoute
      ? defaultPostDetailBackground()
      : isConversationRoute
        ? DEFAULT_MESSAGES_BACKGROUND
        : undefined);

  const mainRoutesLocation = effectiveBackground ?? location;
  const isTabRoute = isTabPath(location.pathname);
  const showLanding = isWebLandingPath(location.pathname);
  const isCreateRoute = isCreateFlowPath(location.pathname);
  const isMainTabPath = isTabPath(mainRoutesLocation.pathname);
  const diagnosticIsolation = useDiagnosticIsolationState();
  const holdTabsForStructuralControl =
    __ECHOTOO_IOS_STABILITY_DIAGNOSTICS__ &&
    (!diagnosticIsolation.ready || diagnosticIsolation.structural);

  const showConversationOverlay =
    isConversationRoute || (isDetailRoute && backgroundIsConversation);

  /**
   * Overlay must follow the REAL current conversation URL.
   * Only when viewing post-detail over a conversation underlay do we use the
   * requested conversation background for the underlaid thread route.
   */
  const conversationRoutesLocation = isConversationRoute
    ? location
    : isDetailRoute && backgroundIsConversation && requestedBackground
      ? requestedBackground
      : location

  return (
    <>
      {/*
        Tab container: tab routes, modal underlays, or Create (Home stays mounted
        behind the Create shell — do not remount on Create exit).
        Create must NOT use effectiveBackground: that would rewrite mainRoutesLocation
        and unmount the /create/* Routes tree.
      */}
      {IosStructuralScrollHarness ? (
        <StructuralControlRestore structural={diagnosticIsolation.structural} />
      ) : null}

      {contentReady &&
        !showLanding &&
        !holdTabsForStructuralControl &&
        (isTabRoute || !!effectiveBackground || isCreateRoute) && (
        <PersistentTabContainer
          backgroundPath={effectiveBackground?.pathname}
          tabsCovered={isCreateRoute}
          mountHomeTab={contentReady && accountSurfacesReady}
          accountSurfacesReady={accountSurfacesReady}
        />
      )}

      {/* Main routes: use background location when modal is open so background stays rendered */}
      <Routes location={mainRoutesLocation}>
        {/* Web: `/` landing. Native: Home tab (null when PersistentTabContainer owns it). */}
        <Route
          path={Paths.home}
          element={
            isNativeAppShell()
              ? isMainTabPath
                ? null
                : <Navigate to={appHomePath()} replace />
              : <LandingPage />
          }
        />
        {/* Web Home Feed entry; native redirects to `/`. */}
        <Route
          path={Paths.webApp}
          element={
            isNativeAppShell() ? (
              <Navigate to={Paths.home} replace />
            ) : isMainTabPath || isAppHomePath(mainRoutesLocation.pathname) ? (
              null
            ) : (
              <Navigate to={WEB_APP_HOME_PATH} replace />
            )
          }
        />
        <Route
          path={Paths.games}
          element={<Navigate to={appHomePath()} replace />}
        />
        <Route
          path={Paths.notification}
          element={
            isMainTabPath ? null : <Navigate to="/notifications" replace />
          }
        />
        <Route
          path={Paths.profile}
          element={isMainTabPath ? null : <Navigate to="/u/me" replace />}
        />
        <Route
          path={Paths.profileMe}
          element={isMainTabPath ? null : <Navigate to="/u/me" replace />}
        />
        <Route
          path={Paths.user}
          element={
            isMainTabPath ? null : (
              <Navigate to={mainRoutesLocation.pathname} replace />
            )
          }
        />
        <Route path={Paths.me} element={<Navigate to="/u/me" replace />} />
        <Route
          path={Paths.people}
          element={isMainTabPath ? null : <Navigate to="/people" replace />}
        />
        <Route
          path={Paths.messages}
          element={
            isMainTabPath ? null : <Navigate to="/messages" replace />
          }
        />
        <Route
          path={Paths.messagesConversation}
          element={null}
        />

        {/* Bare /experience unchanged; :id detail is PostDetailModal overlay only */}
        <Route path={Paths.experience} element={<ExperiencePage />} />
        <Route path={Paths.experienceDetail} element={null} />
        <Route path={Paths.hangoutDetail} element={null} />

        {/* Create flow: single parent keeps CreateFlowLayout + CreatePostMediaProvider mounted */}
        <Route
          path={Paths.create}
          element={
            <RequireAuthRoute>
              <CreateFlowLayout />
            </RequireAuthRoute>
          }
        >
          <Route index element={<CreatePage />} />
          <Route path="title" element={<CreateTitlePage />} />
          <Route path="activities" element={<CreateActivitiesPage />} />
          <Route path="finalize" element={<CreateFinalizePage />} />
          <Route path="categories" element={<CreateCategoryPage />} />
          <Route path="map" element={<CreateMapPage />} />
          <Route path="preview" element={<RedirectCreatePreviewToFinalize />} />
        </Route>

        {/* Utility routes */}
        <Route path="/auth/callback" element={<AuthCallback />} />
        {import.meta.env.DEV ? (
          <>
            <Route path={Paths.feedTest} element={<FeedTestPage />} />
            <Route
              path={Paths.devOpenDm}
              element={
                <RequireAuthRoute>
                  <OpenDmPage />
                </RequireAuthRoute>
              }
            />
            <Route
              path={Paths.devMinePortraitStack}
              element={<MinePortraitStackPreview />}
            />
            <Route
              path={Paths.devOpenPlanRequestersList}
              element={<OpenPlanRequestersListPreview />}
            />
          </>
        ) : null}
        {InternalLandingPage ? (
          <Route
            path={Paths.internal}
            element={<InternalToolPage page={InternalLandingPage} />}
          />
        ) : null}
        {ReportsReviewPage ? (
          <Route
            path={Paths.internalReports}
            element={<InternalToolPage page={ReportsReviewPage} />}
          />
        ) : null}
        {AppUpdatesPage ? (
          <Route
            path={Paths.internalAppUpdates}
            element={<InternalToolPage page={AppUpdatesPage} />}
          />
        ) : null}
        {CompanyAnnouncementsPage ? (
          <Route
            path={Paths.internalCompanyAnnouncements}
            element={<InternalToolPage page={CompanyAnnouncementsPage} />}
          />
        ) : null}
        {CrashReportsPage ? (
          <Route
            path={Paths.internalCrashReports}
            element={<InternalToolPage page={CrashReportsPage} />}
          />
        ) : null}
        {UsageAnalyticsPage ? (
          <Route
            path={Paths.internalUsage}
            element={<InternalToolPage page={UsageAnalyticsPage} />}
          />
        ) : null}
        {__ECHOTOO_INTERNAL_TOOLS__ ? (
          AdministratorsPage ? (
            <Route
              path={Paths.internalAdministrators}
              element={<InternalToolPage page={AdministratorsPage} />}
            />
          ) : (
            <Route
              path={Paths.internalAdministrators}
              element={<AdminManagementDisabledRoute />}
            />
          )
        ) : null}

        {IosStabilityDiagnosticsPage ? (
          <Route
            path={Paths.iosStabilityDiagnostics}
            element={
              <Suspense fallback={null}>
                <IosStabilityDiagnosticsPage />
              </Suspense>
            }
          />
        ) : null}
        {IosStructuralScrollHarness ? (
          <Route
            path={Paths.iosStabilityStructure}
            element={
              <Suspense fallback={null}>
                <IosStructuralScrollHarness />
              </Suspense>
            }
          />
        ) : null}

        {/* Policy & legal pages */}
        <Route path={Paths.privacy} element={<PrivacyPage />} />
        <Route path={Paths.terms} element={<TermsPage />} />
        <Route
          path={Paths.communityGuidelines}
          element={<CommunityGuidelinesPage />}
        />
        <Route path={Paths.childSafety} element={<ChildSafetyPage />} />
        <Route
          path={Paths.accountDeletion}
          element={<Navigate to={Paths.deleteAccount} replace />}
        />
        <Route path={Paths.deleteAccount} element={<DeleteAccountPage />} />
        <Route path={Paths.reporting} element={<ReportingPage />} />
        <Route path={Paths.support} element={<SupportPage />} />
        <Route path={Paths.safety} element={<SafetyPage />} />
        <Route path={Paths.links} element={<LinksPage />} />
        <Route path={Paths.supportEchoToo} element={<SupportEchoTooPage />} />

        {/* Fallback */}
        <Route path="*" element={<Navigate to={Paths.home} replace />} />
      </Routes>

      {/* Post detail overlay: always modal for /experience/:id and /hangout/:id */}
      {isDetailRoute && (
        <Routes>
          <Route path={Paths.experienceDetail} element={<PostDetailModal />} />
          <Route path={Paths.hangoutDetail} element={<PostDetailModal />} />
        </Routes>
      )}
      {showConversationOverlay && (
        <Routes location={conversationRoutesLocation}>
          <Route
            path={Paths.messagesConversation}
            element={
              <RequireAuthRoute>
                <DirectMessagePage />
              </RequireAuthRoute>
            }
          />
        </Routes>
      )}
    </>
  );
}
