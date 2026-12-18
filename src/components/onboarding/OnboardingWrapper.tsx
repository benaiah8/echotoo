import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { RootState } from "../../app/store";
import { supabase } from "../../lib/supabaseClient";
import { setDiscoveryOnboardingCover } from "../../lib/discoveryInitialLocation";
import { SKIP_WELCOME_ONBOARDING } from "../../lib/featureFlags";
import {
  clearAuthCache,
  invalidateProfileByUserIdCache,
} from "../../api/services/follows";
import { clearCachedFollowCounts } from "../../lib/followCountsCache";
import { clearViewerIdentityBinding } from "../../lib/viewerIdentity";
import {
  getMyInterestPreferences,
  saveMyInterestPreferences,
} from "../../api/services/interestPreferences";
import type { InterestPreferences } from "../../lib/interestPreferences";
import { emitInterestPreferencesCommitted } from "../../lib/interestPreferencesEvents";
import { isHomeInterestPrefsBackendEnabled } from "../../lib/homeInterestPrefsGate";
import {
  decideInterestOnboardingGate,
  isInterestOnboardingSessionCurrent,
  planInterestOnboardingPersist,
  shouldAllowInterestOnboardingEscape,
} from "../../lib/interestDiscoveryOnboardingHost";
import type { InterestOnboardingSelection } from "../../lib/interestDiscoveryOnboarding";
import OnboardingFlow from "./OnboardingFlow";
import InterestDiscoveryOnboarding from "./InterestDiscoveryOnboarding";
import FullScreenProfileCreation from "../profile/FullScreenProfileCreation";
import FrostedCenterModal, {
  frostedModalPanelClassName,
  frostedModalPanelStyle,
} from "../ui/FrostedCenterModal";

interface OnboardingCheck {
  needsProfile: boolean;
  needsOnboarding: boolean;
  memberNo: number;
  profileId: string;
}

/** Dispatched from AuthModal after native Apple sign-in + profile/metadata writes. */
const NATIVE_APPLE_SIGNIN_COMPLETE_EVENT = "echotoo:native-apple-signin-complete";

const PROFILE_DEFAULTS_STARTED_EVENT = "echotoo:profile-defaults-started";
const PROFILE_DEFAULTS_FINISHED_EVENT = "echotoo:profile-defaults-finished";
/** Failsafe if persist never signals finished (network/DB hang). */
const PROFILE_DEFAULTS_SYNC_TIMEOUT_MS = 9_000;
/** Avoid painting overlay for very fast no-op or sub-250ms syncs. */
const PROFILE_DEFAULTS_OVERLAY_DEBOUNCE_MS = 250;

export default function OnboardingWrapper({
  children,
}: {
  children: React.ReactNode;
}) {
  const authState = useSelector((state: RootState) => state.auth);
  const user = authState?.user;
  const authLoading = authState?.loading ?? true;
  const [onboardingCheck, setOnboardingCheck] =
    useState<OnboardingCheck | null>(null);
  const [loading, setLoading] = useState(true);
  const [showProfileCreation, setShowProfileCreation] = useState(false);
  const [showOnboarding, setShowOnboarding] = useState(false);
  const [profileDefaultsSyncing, setProfileDefaultsSyncing] = useState(false);
  const [showProfileDefaultsOverlay, setShowProfileDefaultsOverlay] =
    useState(false);
  /** Explicit first-time FullScreenProfileCreation success in this flow (not reload/sign-in). */
  const [firstTimeProfileCreationCompleted, setFirstTimeProfileCreationCompleted] =
    useState(false);
  const [showInterestOnboarding, setShowInterestOnboarding] = useState(false);
  const [interestPrefs, setInterestPrefs] =
    useState<InterestPreferences | null>(null);
  const [interestPrefsLoading, setInterestPrefsLoading] = useState(false);
  const [interestSaving, setInterestSaving] = useState(false);
  const [interestError, setInterestError] = useState<string | null>(null);
  // [OPTIMIZATION] Fetch-once-per-session guard: avoid repeated getProfileByUserId when auth events fire
  const lastCheckedUserIdRef = useRef<string | null>(null);
  const profileDefaultsSyncTimeoutRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  const profileDefaultsOverlayDebounceRef = useRef<ReturnType<
    typeof setTimeout
  > | null>(null);
  /** Claim so onClose microtask does not race successful first-time onComplete. */
  const firstTimeCompleteClaimedRef = useRef(false);
  const interestSessionUserIdRef = useRef<string | null>(null);
  const interestRequestIdRef = useRef(0);
  const interestSavingRef = useRef(false);
  const interestPersistFailureCountRef = useRef(0);
  const interestPrefsRef = useRef<InterestPreferences | null>(null);
  interestPrefsRef.current = interestPrefs;
  const activeUserIdRef = useRef<string | null>(null);
  activeUserIdRef.current = user?.id ?? null;

  const checkOnboardingStatus = useCallback(async () => {
    const uid = user?.id;
    if (!uid) {
      setLoading(false);
      return;
    }

    try {
      // [PHASE 2.3 - OPTIMIZATION] Use getProfileByUserId() for caching and deduplication
      // Why: Centralizes profile fetching, reduces duplicate profiles?select=id requests
      // getProfileByUserId() now includes onboarding fields (member_no, onboarding_completed, onboarding_step)
      const { getProfileByUserId } = await import("../../api/services/follows");
      const profile = await getProfileByUserId(uid);

      if (!profile) {
        // [POST-DELETE FIX] getProfileByUserId excludes soft-deleted profiles.
        // If a soft-deleted row exists, reset it to fresh-user state (not restore).
        // Truly new users (no row) use the insert flow below.
        const tryResetSoftDeleted = async () => {
          const { data: reset } = await supabase
            .from("profiles")
            .update({
              deleted_at: null,
              display_name: null,
              username: null,
              avatar_url: null,
              bio: null,
              instagram_url: null,
              tiktok_url: null,
              telegram_url: null,
              selected_tags: [],
              referral_source: null,
              onboarding_completed: false,
              onboarding_step: 0,
              is_private: false,
              social_media_public: false,
              xp: 0,
            })
            .eq("user_id", uid)
            .not("deleted_at", "is", null)
            .select(
              "id, display_name, username, member_no, onboarding_completed, onboarding_step"
            )
            .maybeSingle();
          return reset;
        };

        const clearResetCaches = (profileId: string, userId: string) => {
          clearAuthCache();
          invalidateProfileByUserIdCache(userId);
          clearCachedFollowCounts(profileId);
          try {
            clearViewerIdentityBinding();
          } catch (_) {}
        };

        // Step 1: Try reset soft-deleted profile first (treat returning user as new)
        let resolvedProfile = await tryResetSoftDeleted();
        if (resolvedProfile) {
          clearResetCaches(resolvedProfile.id, uid);
          // Reset always sets display_name/username null → needsProfile = true
          setOnboardingCheck({
            needsProfile: true,
            needsOnboarding:
              !resolvedProfile.onboarding_completed && !SKIP_WELCOME_ONBOARDING,
            memberNo: resolvedProfile.member_no || 0,
            profileId: resolvedProfile.id,
          });
          setShowProfileCreation(true);
          setShowOnboarding(false);
          lastCheckedUserIdRef.current = uid;
          setLoading(false);
          return;
        }

        // Step 2: No soft-deleted row - create new profile (truly new user)
        try {
          const { data: newProfile, error: createError } = await supabase
            .from("profiles")
            .insert({
              user_id: uid,
              display_name: null,
              username: null,
              onboarding_completed: false,
              onboarding_step: 0,
            })
            .select(
              "id, display_name, username, member_no, onboarding_completed, onboarding_step"
            )
            .single();

          if (createError) {
            // [POST-DELETE FIX] Duplicate key = soft-deleted row exists, reset it
            const isDuplicateKey =
              createError.code === "23505" ||
              String(createError.message || "").includes("duplicate key") ||
              String(createError.message || "").includes(
                "profiles_user_id_key"
              );
            if (isDuplicateKey) {
              resolvedProfile = await tryResetSoftDeleted();
              if (resolvedProfile) {
                clearResetCaches(resolvedProfile.id, uid);
                setOnboardingCheck({
                  needsProfile: true,
                  needsOnboarding:
                    !resolvedProfile.onboarding_completed &&
                    !SKIP_WELCOME_ONBOARDING,
                  memberNo: resolvedProfile.member_no || 0,
                  profileId: resolvedProfile.id,
                });
                setShowProfileCreation(true);
                setShowOnboarding(false);
                lastCheckedUserIdRef.current = uid;
                setLoading(false);
                return;
              }
            }
            console.error("Failed to create profile:", createError);
            setLoading(false);
            return;
          }

          const needsProfile = !newProfile.display_name || !newProfile.username;
          const needsOnboarding =
            !newProfile.onboarding_completed && !SKIP_WELCOME_ONBOARDING;
          setOnboardingCheck({
            needsProfile,
            needsOnboarding,
            memberNo: newProfile.member_no || 0,
            profileId: newProfile.id,
          });
          setShowProfileCreation(false);
          setShowOnboarding(false);
          if (needsProfile) setShowProfileCreation(true);
          else if (needsOnboarding) setShowOnboarding(true);
          lastCheckedUserIdRef.current = uid;
        } catch (createErr) {
          console.error("Error creating profile:", createErr);
          setLoading(false);
        }
        setLoading(false);
        return;
      }

      const needsProfile = !profile.display_name || !profile.username;
      const needsOnboarding =
        !profile.onboarding_completed && !SKIP_WELCOME_ONBOARDING;

      setOnboardingCheck({
        needsProfile,
        needsOnboarding,
        memberNo: profile.member_no || 0,
        profileId: profile.id,
      });

      setShowProfileCreation(false);
      setShowOnboarding(false);

      if (needsProfile) {
        setShowProfileCreation(true);
      } else if (needsOnboarding) {
        setShowOnboarding(true);
      }

      lastCheckedUserIdRef.current = uid;
    } catch (error) {
      console.error("Error checking onboarding status:", error);
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  const resetInterestOnboardingState = useCallback(() => {
    interestRequestIdRef.current += 1;
    interestSavingRef.current = false;
    interestPersistFailureCountRef.current = 0;
    interestSessionUserIdRef.current = null;
    firstTimeCompleteClaimedRef.current = false;
    setFirstTimeProfileCreationCompleted(false);
    setShowInterestOnboarding(false);
    setInterestPrefs(null);
    setInterestPrefsLoading(false);
    setInterestSaving(false);
    setInterestError(null);
  }, []);

  const enterAppAfterInterestGate = useCallback(async () => {
    setShowInterestOnboarding(false);
    setInterestPrefsLoading(false);
    setInterestSaving(false);
    setInterestError(null);
    interestSavingRef.current = false;
    firstTimeCompleteClaimedRef.current = false;
    setFirstTimeProfileCreationCompleted(false);
    await checkOnboardingStatus();
  }, [checkOnboardingStatus]);

  const runInterestDiscoveryGate = useCallback(async () => {
    const uid = user?.id ?? null;
    if (!uid) {
      await enterAppAfterInterestGate();
      return;
    }

    const backendEnabled = isHomeInterestPrefsBackendEnabled();
    if (!backendEnabled) {
      await enterAppAfterInterestGate();
      return;
    }

    const requestId = interestRequestIdRef.current + 1;
    interestRequestIdRef.current = requestId;
    interestSessionUserIdRef.current = uid;
    setInterestPrefsLoading(true);
    setInterestError(null);
    setShowInterestOnboarding(false);
    setInterestPrefs(null);

    let load: { ok: true; preferences: InterestPreferences } | { ok: false };
    try {
      const preferences = await getMyInterestPreferences();
      load = { ok: true, preferences };
    } catch (err) {
      load = {
        ok: false,
        ...(err instanceof Error && err.message.trim()
          ? { error: err.message }
          : {}),
      };
    }

    if (
      !isInterestOnboardingSessionCurrent({
        sessionUserId: uid,
        activeUserId: activeUserIdRef.current,
        requestId,
        latestRequestId: interestRequestIdRef.current,
      })
    ) {
      return;
    }

    const decision = decideInterestOnboardingGate({
      isAuthenticated: true,
      firstTimeProfileCreationCompleted: true,
      backendEnabled: true,
      load,
    });

    if (decision.action === "show") {
      setInterestPrefs(decision.preferences);
      setShowInterestOnboarding(true);
      setInterestPrefsLoading(false);
      interestPersistFailureCountRef.current = 0;
      return;
    }

    // load_failed / already_completed / ineligible → enter app without blocking
    if (decision.reason === "load_failed") {
      // Do not fabricate empty preference defaults after a failed request.
      setInterestPrefs(null);
    }
    setInterestPrefsLoading(false);
    await enterAppAfterInterestGate();
  }, [user?.id, enterAppAfterInterestGate]);

  useEffect(() => {
    if (authLoading) return;

    if (!user?.id) {
      lastCheckedUserIdRef.current = null;
      resetInterestOnboardingState();
      setLoading(false);
      return;
    }

    if (lastCheckedUserIdRef.current === user.id) {
      setLoading(false);
      return;
    }

    // Account switch: drop any in-flight interest onboarding from the prior user.
    resetInterestOnboardingState();

    // Add timeout protection to prevent getting stuck
    const timeoutId = setTimeout(() => {
      console.warn("Onboarding check timed out after 10 seconds");
      setLoading(false);
    }, 10000);

    checkOnboardingStatus().finally(() => {
      clearTimeout(timeoutId);
    });
  }, [user?.id, authLoading, checkOnboardingStatus, resetInterestOnboardingState]);

  /** After native Apple: profile row + localStorage cache may update; re-fetch before gating UX. */
  useEffect(() => {
    const onNativeApple = (ev: Event) => {
      const e = ev as CustomEvent<{ userId: string }>;
      const id = e.detail?.userId;
      if (!id || id !== user?.id) return;
      invalidateProfileByUserIdCache(id);
      lastCheckedUserIdRef.current = null;
      /** Background re-check: avoid global `loading` so FullScreenProfileCreation is not replaced by the spinner. */
      void checkOnboardingStatus();
    };
    window.addEventListener(
      NATIVE_APPLE_SIGNIN_COMPLETE_EVENT,
      onNativeApple as EventListener
    );
    return () =>
      window.removeEventListener(
        NATIVE_APPLE_SIGNIN_COMPLETE_EVENT,
        onNativeApple as EventListener
      );
  }, [user?.id, checkOnboardingStatus]);

  const clearProfileDefaultsSyncTimeout = useCallback(() => {
    if (profileDefaultsSyncTimeoutRef.current) {
      clearTimeout(profileDefaultsSyncTimeoutRef.current);
      profileDefaultsSyncTimeoutRef.current = null;
    }
  }, []);

  const clearProfileDefaultsOverlayDebounce = useCallback(() => {
    if (profileDefaultsOverlayDebounceRef.current) {
      clearTimeout(profileDefaultsOverlayDebounceRef.current);
      profileDefaultsOverlayDebounceRef.current = null;
    }
  }, []);

  const finishProfileDefaultsSync = useCallback(
    (userId: string) => {
      clearProfileDefaultsSyncTimeout();
      clearProfileDefaultsOverlayDebounce();
      setShowProfileDefaultsOverlay(false);
      setProfileDefaultsSyncing(false);
      invalidateProfileByUserIdCache(userId);
      lastCheckedUserIdRef.current = null;
      void checkOnboardingStatus();
    },
    [
      clearProfileDefaultsSyncTimeout,
      clearProfileDefaultsOverlayDebounce,
      checkOnboardingStatus,
    ],
  );

  /** Post-sign-in profile defaults: block Create Profile until persist finishes. */
  useEffect(() => {
    const onStarted = (ev: Event) => {
      const id = (ev as CustomEvent<{ userId?: string }>).detail?.userId;
      if (!id || id !== user?.id) return;
      setShowProfileCreation(false);
      setProfileDefaultsSyncing(true);
      setShowProfileDefaultsOverlay(false);
      clearProfileDefaultsOverlayDebounce();
      clearProfileDefaultsSyncTimeout();
      profileDefaultsOverlayDebounceRef.current = setTimeout(() => {
        setShowProfileDefaultsOverlay(true);
      }, PROFILE_DEFAULTS_OVERLAY_DEBOUNCE_MS);
      profileDefaultsSyncTimeoutRef.current = setTimeout(() => {
        console.warn(
          "[OnboardingWrapper] profile defaults sync timed out; continuing",
        );
        finishProfileDefaultsSync(id);
      }, PROFILE_DEFAULTS_SYNC_TIMEOUT_MS);
    };

    const onFinished = (ev: Event) => {
      const id = (ev as CustomEvent<{ userId?: string }>).detail?.userId;
      if (!id || id !== user?.id) return;
      finishProfileDefaultsSync(id);
    };

    window.addEventListener(
      PROFILE_DEFAULTS_STARTED_EVENT,
      onStarted as EventListener,
    );
    window.addEventListener(
      PROFILE_DEFAULTS_FINISHED_EVENT,
      onFinished as EventListener,
    );
    return () => {
      clearProfileDefaultsSyncTimeout();
      clearProfileDefaultsOverlayDebounce();
      window.removeEventListener(
        PROFILE_DEFAULTS_STARTED_EVENT,
        onStarted as EventListener,
      );
      window.removeEventListener(
        PROFILE_DEFAULTS_FINISHED_EVENT,
        onFinished as EventListener,
      );
    };
  }, [
    user?.id,
    clearProfileDefaultsSyncTimeout,
    clearProfileDefaultsOverlayDebounce,
    finishProfileDefaultsSync,
  ]);

  useEffect(() => {
    if (!user?.id) {
      setProfileDefaultsSyncing(false);
      setShowProfileDefaultsOverlay(false);
      clearProfileDefaultsSyncTimeout();
      clearProfileDefaultsOverlayDebounce();
    }
  }, [
    user?.id,
    clearProfileDefaultsSyncTimeout,
    clearProfileDefaultsOverlayDebounce,
  ]);

  /**
   * onClose may fire on discard / non-dirty dismiss as well as after save.
   * Successful first-time save also calls onComplete in the same turn — claim
   * that path so this microtask does not re-enter the app before interest gate.
   */
  const handleProfileClose = () => {
    setShowProfileCreation(false);
    firstTimeCompleteClaimedRef.current = false;
    void Promise.resolve().then(() => {
      if (firstTimeCompleteClaimedRef.current) return;
      void checkOnboardingStatus();
    });
  };

  /** Reliable first-time signal: FullScreenProfileCreation only after successful save. */
  const handleFirstTimeProfileComplete = () => {
    firstTimeCompleteClaimedRef.current = true;
    setFirstTimeProfileCreationCompleted(true);
    setShowProfileCreation(false);
    void runInterestDiscoveryGate();
  };

  const persistInterestOnboarding = async (
    mode: "continue" | "skip",
    selection?: InterestOnboardingSelection
  ) => {
    if (interestSavingRef.current) return;
    const uid = user?.id ?? null;
    if (!uid) {
      resetInterestOnboardingState();
      return;
    }

    const existing = interestPrefsRef.current;
    if (!existing) {
      // Load path should not reach here; escape non-blocking.
      await enterAppAfterInterestGate();
      return;
    }

    if (
      mode === "skip" &&
      shouldAllowInterestOnboardingEscape(
        interestPersistFailureCountRef.current
      )
    ) {
      // Non-blocking escape after a prior persist failure — do not claim success.
      await enterAppAfterInterestGate();
      return;
    }

    const planned = planInterestOnboardingPersist(existing, selection, mode);
    if (!planned.ok) {
      setInterestError(planned.error);
      return;
    }

    const requestId = interestRequestIdRef.current + 1;
    interestRequestIdRef.current = requestId;
    interestSessionUserIdRef.current = uid;
    interestSavingRef.current = true;
    setInterestSaving(true);
    setInterestError(null);

    try {
      const saved = await saveMyInterestPreferences(planned.patch);
      if (
        !isInterestOnboardingSessionCurrent({
          sessionUserId: uid,
          activeUserId: activeUserIdRef.current,
          requestId,
          latestRequestId: interestRequestIdRef.current,
        })
      ) {
        return;
      }
      emitInterestPreferencesCommitted(saved);
      setInterestPrefs(saved);
      interestPersistFailureCountRef.current = 0;
      await enterAppAfterInterestGate();
    } catch (err) {
      if (
        !isInterestOnboardingSessionCurrent({
          sessionUserId: uid,
          activeUserId: activeUserIdRef.current,
          requestId,
          latestRequestId: interestRequestIdRef.current,
        })
      ) {
        return;
      }
      interestPersistFailureCountRef.current += 1;
      const message =
        err instanceof Error && err.message.trim()
          ? err.message
          : "Could not save. Try again, or skip to continue.";
      setInterestError(message);
    } finally {
      interestSavingRef.current = false;
      setInterestSaving(false);
    }
  };

  const handleInterestContinue = (selection: InterestOnboardingSelection) => {
    void persistInterestOnboarding("continue", selection);
  };

  const handleInterestSkip = () => {
    void persistInterestOnboarding("skip");
  };

  const handleOnboardingComplete = () => {
    setShowOnboarding(false);
    // Refresh the onboarding check
    checkOnboardingStatus();
  };

  useEffect(() => {
    const covered =
      (showProfileCreation && !profileDefaultsSyncing) ||
      showOnboarding ||
      (showInterestOnboarding && firstTimeProfileCreationCompleted) ||
      (interestPrefsLoading && firstTimeProfileCreationCompleted);
    setDiscoveryOnboardingCover(covered);
  }, [
    showProfileCreation,
    profileDefaultsSyncing,
    showOnboarding,
    showInterestOnboarding,
    firstTimeProfileCreationCompleted,
    interestPrefsLoading,
  ]);

  if (showProfileDefaultsOverlay) {
    return (
      <FrostedCenterModal
        open
        zTier="blocking"
        aria-labelledby="profile-defaults-setup-title"
      >
        <div
          className={`${frostedModalPanelClassName} text-center`}
          style={frostedModalPanelStyle}
          role="status"
          aria-live="polite"
        >
          <div className="mx-auto mb-3 h-8 w-8 animate-spin rounded-full border-4 border-[var(--brand)] border-t-transparent" />
          <div
            id="profile-defaults-setup-title"
            className="text-sm font-semibold text-[var(--text)]"
          >
            Setting up your profile…
          </div>
          <p className="mt-1 text-xs text-[var(--text)]/70">
            Choosing your Echo avatar and getting things ready.
          </p>
        </div>
      </FrostedCenterModal>
    );
  }

  if (profileDefaultsSyncing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--brand)] border-t-transparent" />
      </div>
    );
  }

  // Show loading while checking auth or onboarding status
  if (authLoading || loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-[var(--bg)]">
        <div className="text-center">
          <div className="w-8 h-8 border-4 border-[var(--brand)] border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-[var(--text)]/70">Loading...</p>
        </div>
      </div>
    );
  }

  // First-time interest prefs gate (after explicit profile onComplete)
  if (interestPrefsLoading && firstTimeProfileCreationCompleted) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg)]">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[var(--brand)] border-t-transparent" />
      </div>
    );
  }

  if (showInterestOnboarding && firstTimeProfileCreationCompleted) {
    return (
      <div className="h-[100dvh] max-h-[100dvh] w-full overflow-hidden">
        <InterestDiscoveryOnboarding
          preferences={interestPrefs}
          loading={false}
          saving={interestSaving}
          error={interestError}
          onContinue={handleInterestContinue}
          onSkip={handleInterestSkip}
        />
      </div>
    );
  }

  // Show profile creation if needed
  if (showProfileCreation && onboardingCheck && !profileDefaultsSyncing) {
    return (
      <FullScreenProfileCreation
        open={showProfileCreation}
        onClose={handleProfileClose}
        onComplete={handleFirstTimeProfileComplete}
        profileId={onboardingCheck.profileId}
        isFirstTime={true}
      />
    );
  }

  // Show onboarding flow if needed
  if (showOnboarding && onboardingCheck) {
    return (
      <OnboardingFlow
        userId={onboardingCheck.profileId}
        memberNo={onboardingCheck.memberNo}
        onComplete={handleOnboardingComplete}
      />
    );
  }

  // Show normal app content
  return <>{children}</>;
}
