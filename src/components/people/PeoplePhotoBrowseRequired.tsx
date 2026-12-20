/**
 * People-scoped required photo presentation (Discover/Duo browsing gate).
 * Sits below BottomTab (z-40) so Home/Profile remain navigable.
 *
 * Add Photo → existing ProfilePhotoQuickSetup (fanned three cards).
 * Slot tap → existing camera/gallery → crop/upload (owned by QuickSetup).
 *
 * Gate eligibility and setup ownership are separate: the first qualifying
 * save unlocks Discover, but an already-open setup stays open so the user
 * can optionally add a second or third photo, then Continue to Discover.
 */
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import ProfilePhotoQuickSetup, {
  type ProfilePhotoQuickSetupHandle,
} from "../profile/ProfilePhotoQuickSetup";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import {
  DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT,
  DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE,
  DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX,
  REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL,
} from "../../lib/pairUpPhotoPromptCopy";
import { listQualifyingUploadedProfilePhotos } from "../../lib/avatarDisplayUrl";
import { hasManagedOwnUploadedProfilePhoto } from "../../lib/profilePhotoParticipationEligibility";
import { deriveQuickSetupHeading } from "../../lib/profilePhotoQuickSetupPresentation";
import { getCachedViewerProfileForPhotoPrompt } from "../../lib/resolveViewerProfileForPhotoPrompt";
import { syncPeoplePhotoBrowseGateWithEligibility } from "../../lib/peoplePhotoBrowseGate";
import { SOCIAL_OVERLAY_LAYER } from "../../lib/socialOverlayLayers";

export type PeoplePhotoBrowseRequiredProps = {
  userId: string;
  open: boolean;
};

export const PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL =
  "Continue to Discover";

/** Light-mode frost cannot guarantee photo contrast; local wash keeps the overlay frosted. */
const PHOTO_GATE_HEADING_CLASS =
  "m-0 max-w-[18rem] text-center text-[15px] font-medium leading-snug text-[var(--text)] app-light:rounded-2xl app-light:px-3 app-light:py-1.5 app-light:bg-[color-mix(in_oklab,var(--bg)_96%,transparent)]";

/**
 * Setup / required title. Required chrome uses Discover browse copy.
 * After the first save, "Add Another Image" lives inside the empty QuickSetup
 * card — overlay title stays sr-only then.
 */
function SetupTitle({
  photoCount,
  variant,
}: {
  photoCount: number;
  variant: "required" | "setup";
}) {
  if (variant === "required") {
    return (
      <p
        id="people-photo-browse-required-title"
        className={PHOTO_GATE_HEADING_CLASS}
        data-people-photo-browse-heading="required"
        data-people-photo-browse-message="true"
      >
        {DISCOVER_PHOTO_BROWSE_REQUIRED_PREFIX}
        <span className="font-semibold text-[var(--brand-readable)]">
          {DISCOVER_PHOTO_BROWSE_REQUIRED_ACCENT}
        </span>
        .
      </p>
    );
  }

  const heading = deriveQuickSetupHeading(photoCount);
  if (!heading.showAboveCards) {
    return (
      <p
        id="people-photo-browse-required-title"
        className="sr-only"
        data-people-photo-browse-heading="add-another"
      >
        {heading.accent}
      </p>
    );
  }
  return (
    <p
      id="people-photo-browse-required-title"
      className={PHOTO_GATE_HEADING_CLASS}
      data-people-photo-browse-heading={
        heading.encourageAnother ? "add-another" : "required"
      }
    >
      <span className="text-[var(--brand-readable)]">{heading.accent}</span>
      {heading.rest}
    </p>
  );
}

export default function PeoplePhotoBrowseRequired({
  userId,
  open,
}: PeoplePhotoBrowseRequiredProps) {
  const profile = useMemo(
    () => getCachedViewerProfileForPhotoPrompt(userId),
    [userId],
  );
  const [photos, setPhotos] = useState(() =>
    listQualifyingUploadedProfilePhotos(profile?.photos),
  );
  /** Three-card QuickSetup visible after Add Photo; not acquisition. */
  const [setupOpen, setSetupOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const quickSetupRef = useRef<ProfilePhotoQuickSetupHandle>(null);

  const qualifyingPhotos = useMemo(
    () => listQualifyingUploadedProfilePhotos(photos),
    [photos],
  );
  /** Browse unlock uses managed-own participation, not display loadability. */
  const eligible = hasManagedOwnUploadedProfilePhoto(photos, userId);
  /** Gate may unlock while the user still edits photos in setup. */
  const shellActive = open || setupOpen;

  usePublishedVideoObscuringOverlay(
    shellActive,
    "people-photo-browse-required",
  );

  useEffect(() => {
    if (!shellActive) {
      setBusy(false);
    }
  }, [shellActive]);

  useEffect(() => {
    const sync = () => {
      const next = getCachedViewerProfileForPhotoPrompt(userId);
      if (next) {
        setPhotos(listQualifyingUploadedProfilePhotos(next.photos));
      }
      syncPeoplePhotoBrowseGateWithEligibility(userId);
      // Do not close an in-progress setup when eligibility flips.
    };
    sync();
    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{
        user_id?: string;
        profile?: { profile_photos?: string[] | null };
      }>).detail;
      if (detail?.user_id && detail.user_id !== userId) return;
      // Prefer event payload photos so setup cards update even if cache lags.
      const fromEvent = detail?.profile?.profile_photos;
      if (fromEvent) {
        setPhotos(listQualifyingUploadedProfilePhotos(fromEvent));
      }
      sync();
    };
    window.addEventListener("profile:updated", onUpdated);
    return () => window.removeEventListener("profile:updated", onUpdated);
  }, [userId]);

  const profileId = profile?.profileId ?? "";

  const handlePhotosChanged = useCallback(
    (next: string[]) => {
      setPhotos(listQualifyingUploadedProfilePhotos(next));
      syncPeoplePhotoBrowseGateWithEligibility(userId);
      // Keep setup open after the first qualifying save.
    },
    [userId],
  );

  const openSetup = useCallback(() => {
    if (!profileId || busy) return;
    setSetupOpen(true);
  }, [busy, profileId]);

  const exitSetup = useCallback(() => {
    if (busy) return;
    setSetupOpen(false);
  }, [busy]);

  const handleBackPriority = useCallback(() => {
    if (!setupOpen) return;
    if (quickSetupRef.current?.consumeBack()) return;
    if (busy) return;
    setSetupOpen(false);
  }, [busy, setupOpen]);

  useEffect(() => {
    if (!shellActive || !setupOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      handleBackPriority();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shellActive, setupOpen, handleBackPriority]);

  useEffect(() => {
    if (!shellActive || !setupOpen) return;
    return subscribeAndroidHardwareBack(handleBackPriority);
  }, [shellActive, setupOpen, handleBackPriority]);

  const handleBackdropClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (e.target !== e.currentTarget) return;
      if (!setupOpen) return;
      exitSetup();
    },
    [exitSetup, setupOpen],
  );

  if (!shellActive) return null;

  const showRequiredChrome = open && !setupOpen;
  const setupExitLabel = eligible
    ? PEOPLE_PHOTO_BROWSE_CONTINUE_DISCOVER_LABEL
    : "Close";
  const titleCount = setupOpen
    ? qualifyingPhotos.length
    : showRequiredChrome
      ? 0
      : qualifyingPhotos.length;

  return (
    <div
      className="fixed inset-0 z-[35] flex items-center justify-center px-4 py-6 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="people-photo-browse-required-title"
      data-people-photo-browse-required="true"
      data-people-photo-browse-setup={setupOpen ? "true" : "false"}
      data-people-photo-browse-eligible={eligible ? "true" : "false"}
      data-ios-frost=""
      onClick={handleBackdropClick}
      style={{
        backgroundColor: "color-mix(in oklab, var(--bg) 18%, transparent)",
        backdropFilter: "blur(10px)",
        WebkitBackdropFilter: "blur(10px)",
      }}
    >
      <div className="relative z-10 flex w-full max-w-[min(320px,90vw)] flex-col items-center pointer-events-none">
        {showRequiredChrome || setupOpen ? (
          <div className="pointer-events-auto">
            <SetupTitle
              photoCount={titleCount}
              variant={showRequiredChrome ? "required" : "setup"}
            />
            {setupOpen ? (
              <p className="sr-only">{DISCOVER_PHOTO_BROWSE_REQUIRED_MESSAGE}</p>
            ) : null}
          </div>
        ) : null}

        {setupOpen && profileId ? (
          <>
            <ProfilePhotoQuickSetup
              ref={quickSetupRef}
              profileId={profileId}
              userId={userId}
              photos={qualifyingPhotos}
              onPhotosChanged={handlePhotosChanged}
              onBusyChange={setBusy}
              acquisitionPortalClassName={
                SOCIAL_OVERLAY_LAYER.photoGateAcquisition
              }
              compact
              className="pointer-events-auto mt-5 w-full"
            />
            <button
              type="button"
              className={
                eligible
                  ? [
                      "pointer-events-auto mt-5 flex min-h-[44px] items-center justify-center rounded-full px-7 py-1.5",
                      "text-[13px] font-semibold transition touch-manipulation",
                      "border border-[color-mix(in_oklab,var(--text)_42%,transparent)]",
                      "bg-transparent text-[var(--text)]",
                      "hover:bg-[color-mix(in_oklab,var(--text)_8%,transparent)]",
                      "active:scale-[0.99]",
                      "disabled:pointer-events-none disabled:opacity-45",
                      "app-light:border-[color-mix(in_oklab,var(--text)_28%,var(--border))]",
                    ].join(" ")
                  : [
                      "pointer-events-auto mt-4 inline-flex min-h-[44px] items-center justify-center",
                      "rounded-full px-4 py-1.5 text-[12px] font-medium",
                      "text-[var(--text)]/55 transition hover:text-[var(--text)]/80",
                      "disabled:pointer-events-none disabled:opacity-40 touch-manipulation",
                    ].join(" ")
              }
              data-people-photo-browse-setup-close="true"
              data-people-photo-browse-go-discover={
                eligible ? "true" : undefined
              }
              data-people-photo-browse-continue-discover={
                eligible ? "true" : undefined
              }
              disabled={busy}
              onClick={exitSetup}
            >
              {setupExitLabel}
            </button>
          </>
        ) : showRequiredChrome ? (
          <button
            type="button"
            className={[
              "pointer-events-auto mt-6 flex min-h-[44px] items-center justify-center rounded-full px-7 py-1.5",
              "text-[13px] font-semibold transition",
              "bg-white text-[#141414]",
              "app-light:bg-[var(--brand-ink)] app-light:text-[var(--brand)]",
              "hover:opacity-90 active:scale-[0.99]",
              "disabled:pointer-events-none disabled:opacity-45 touch-manipulation",
            ].join(" ")}
            data-people-photo-browse-required-add="true"
            disabled={!profileId || busy}
            onClick={openSetup}
          >
            {REQUIRED_PHOTO_PROMPT_PRIMARY_LABEL}
          </button>
        ) : null}
      </div>
    </div>
  );
}
