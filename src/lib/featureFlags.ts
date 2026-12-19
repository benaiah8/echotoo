/**
 * Feature flags for reversible behavior changes.
 *
 * SKIP_WELCOME_ONBOARDING: When true, skip the welcome/onboarding screen
 * (Welcome user #, "where did you hear about us", Continue).
 * Users go straight to the app after profile creation.
 * Set to false to restore the onboarding flow.
 */
export const SKIP_WELCOME_ONBOARDING = true;

/**
 * Admin campaign push UI (PostMenu → send-admin-campaign-push Edge).
 * Reviewer-only; Edge still gates JWT + report_reviewers + published post.
 */
export const ENABLE_ADMIN_CAMPAIGN_PUSH_UI = true;

/**
 * Post Likes (heart on Home Feed PostActions + Post Detail sticky actions).
 * When false, hide post Like button/count in the UI only — services, tables,
 * and historical data remain intact. Set to true to restore.
 * Does not affect comment likes or invite/announcement interest controls.
 */
export const ENABLE_POST_LIKES = true;

/**
 * Admin Management page and its RPCs.
 * Local Vite development only (`import.meta.env.DEV` + MODE `development`).
 * Production builds, Capacitor release builds, `vite preview`, and Vitest
 * (`MODE === "test"`) stay OFF. A production build command does not turn
 * this on. Hiding the page is not authorization.
 */
export const ADMIN_MANAGEMENT_ENABLED: boolean =
  import.meta.env.DEV === true && import.meta.env.MODE === "development";

/**
 * People Discover ranking v3 (`p_window` 0..7).
 * Off unless this exact local opt-in is set while Vite is the development server.
 * Production web, `vite preview`, Vitest, and Capacitor release bundles stay off.
 * A production environment variable cannot turn this on. There is no user-facing switch.
 */
export function peopleDiscoverV3EnabledFor(env: {
  dev: boolean;
  mode: string;
  localOptIn: string | undefined;
}): boolean {
  return (
    env.dev === true &&
    env.mode === "development" &&
    env.localOptIn === "1"
  );
}

export const PEOPLE_DISCOVER_V3_ENABLED = peopleDiscoverV3EnabledFor({
  dev: import.meta.env.DEV === true,
  mode: import.meta.env.MODE,
  localOptIn: import.meta.env.VITE_PEOPLE_DISCOVER_V3_LOCAL,
});

/**
 * Unset keeps the feature on. Only the explicit strings "false" / "0"
 * (or boolean/number false/0) disable it. Same rule in dev, test, and production.
 */
export function peopleFeatureEnabledUnlessExplicitFalse(raw: unknown): boolean {
  if (raw === "false" || raw === "0") return false;
  if (raw === false || raw === 0) return false;
  return true;
}

/**
 * Combined Discover — `list_combined_discover_candidates` (Events+Plans, server order).
 * Default ON for local dev, production web, Android, and iOS.
 * Rollback (rebuild required): VITE_PEOPLE_COMBINED_DISCOVER_RPC=false
 * The dual-deck Combined path remains the fallback when this is false.
 * Does not enable standalone Discover ranking v3.
 */
export const PEOPLE_COMBINED_DISCOVER_RPC_ENV =
  "VITE_PEOPLE_COMBINED_DISCOVER_RPC";

export function peopleCombinedDiscoverRpcEnabledFor(raw: unknown): boolean {
  return peopleFeatureEnabledUnlessExplicitFalse(raw);
}

export const PEOPLE_COMBINED_DISCOVER_RPC_ENABLED =
  peopleCombinedDiscoverRpcEnabledFor(
    import.meta.env.VITE_PEOPLE_COMBINED_DISCOVER_RPC
  );

/**
 * Geographic interface for `npm run dev` and `npm run build`.
 * Vitest stays off so its imported constant does not call discovery RPCs.
 * No second build command or environment variable turns this on or off.
 * Production international discovery and publishing are open in the database.
 */
export function geographicPrivateClientEnabledFor(env: { mode: string }): boolean {
  return env.mode === "development" || env.mode === "production";
}

export const GEOGRAPHIC_PRIVATE_CLIENT_ENABLED = geographicPrivateClientEnabledFor({
  mode: import.meta.env.MODE,
});

/**
 * Authoritative client switch for geographic persistence. Development and
 * production builds follow it. International publishing still depends on the
 * database publishing gate. This is not a second build command.
 */
export const GEOGRAPHIC_RELEASE_PERSISTENCE_ENABLED = true;

/**
 * Disposable geographic lab opt-in. It does not enable or disable persistence.
 * `VITE_GEOGRAPHIC_PERSISTENCE_LOCAL=1` only selects the local marker guard.
 */
export function geographicPersistenceLabEnabledFor(env: {
  dev: boolean;
  mode: string;
  localOptIn: string | undefined;
}): boolean {
  return env.dev === true && env.mode === "development" && env.localOptIn === "1";
}

/**
 * Blocks profile-location, discovery-preference, and geographic publish writes
 * while release persistence is off. Development and production use the same
 * switch. Vitest stays unblocked so existing tests keep their call path.
 */
export function developmentGeographicWriteBlocked(env?: {
  mode?: string;
  releasePersistence?: boolean;
}): boolean {
  const mode = env?.mode ?? import.meta.env.MODE;
  const releasePersistence =
    env?.releasePersistence ?? GEOGRAPHIC_RELEASE_PERSISTENCE_ENABLED;
  if (mode === "test") return false;
  return releasePersistence !== true;
}
