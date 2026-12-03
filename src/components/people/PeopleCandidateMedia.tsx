import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { PiArrowsOut } from "react-icons/pi";
import MediaGalleryLightbox from "../MediaGalleryLightbox";
import type { DuoPortraitScrim } from "./MinePortraitIdentityOverlay";
import { avatarDisplayUrl } from "../../lib/avatarDisplayUrl";
import {
  notifyMediaGalleryLightboxClosed,
  notifyMediaGalleryLightboxOpened,
} from "../../lib/mediaGalleryLightboxBackGuard";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import {
  resolveProfileIdentityMedia,
  type ProfileIdentityMediaSource,
} from "../../lib/profileIdentityMedia";
import {
  PEOPLE_FEED_ECHO_SHELL_CLASS,
  PEOPLE_FEED_MEDIA_RADIUS,
  resolvePeopleFeedEchoPreset,
} from "../../lib/people/peopleFeedLayout";
import {
  PEOPLE_DUO_FRONT_RADIUS,
  PEOPLE_DUO_FRONT_ROTATE_DEG,
  PEOPLE_DUO_PHOTO_BORDER_FRONT_CSS,
  PEOPLE_DUO_PHOTO_BORDER_REAR_CSS,
  PEOPLE_DUO_MODERN_FRAME_RADIUS,
  PEOPLE_DUO_MODERN_REAR_RADIUS,
  PEOPLE_DUO_REAR_OPACITY,
  PEOPLE_DUO_REAR_RADIUS,
  PEOPLE_MINE_CARD_TRANSFORM_ORIGIN,
  PEOPLE_MINE_CARD_RADIUS,
  PEOPLE_MINE_FRONT_SHADOW,
  PEOPLE_MINE_UNSEEN_FRONT_SHADOW,
  PEOPLE_PHOTO_CROSSFADE_EASE,
  PEOPLE_PHOTO_CROSSFADE_MS,
  PEOPLE_PHOTO_TAP_MOVE_THRESHOLD_PX,
  applyMineStackImgNode,
  ensureMountedPhotoDecoded,
  isMountedPhotoPaintReady,
  isMountedPhotoShowingSrc,
  nextMineFrontPaintReady,
  peopleDuoPeekTransformOrigin,
  peopleDuoPhotoPeekTransform,
  peopleDuoModernCardTransform,
  peopleDuoModernCardOpacity,
  peopleMineCardTransform,
  peopleMineCardZIndex,
  peopleMineStackAssignments,
  peopleMineUnseenEdgeRingStyle,
  peoplePhotoStackPeeks,
  reduceMineSlotPaintReady,
  prefersPeopleMotionReduce,
  shouldAcceptMountedFrontDecode,
  type PeopleDuoPeekDirection,
  type PeopleDuoPresentationVariant,
  type PeopleMineStackRole,
} from "../../lib/people/peopleCandidateMediaPresentation";
import { peopleDebugRecord } from "../../lib/people/peopleDeckDebug";
import { mineStackImageLoadingAttrs } from "../../lib/people/mineCandidateImageWarm";
import {
  resolveDiscoverPhotoSwipeAxis,
  resolveDiscoverPhotoSwipeNextIndex,
  type DiscoverPhotoSwipeAxis,
} from "../../lib/people/discoverPhotoSwipeGesture";
import DiscoverFeedPhotoTrack from "./DiscoverFeedPhotoTrack";

const MINE_GALLERY_HISTORY_MARKER = "minePortraitGallery";

/** Shell atmosphere: displayed front path + paint readiness (Mine only). */
export type PeopleMineAtmosphereReport = {
  /** Same key as Mine tap identity (`opportunity_id:personKey`). */
  identityKey: string;
  /** Storage / preset path for the displayed front image, or null. */
  path: string | null;
  /** True when that front image is paint-ready (or resolved non-photo identity). */
  ready: boolean;
};

export type PeopleCandidateMediaProps = {
  source: ProfileIdentityMediaSource;
  activeIndex: number;
  onActiveIndexChange?: (index: number) => void;
  withPhoto?: boolean;
  isCurrent?: boolean;
  className?: string;
  enableTapCycle?: boolean;
  /**
   * Discover feed only — horizontal swipe changes photos; disables tap-cycle
   * when used with `feedLayout`. Never enable on Duo Embla slides.
   */
  enableHorizontalPhotoSwipe?: boolean;
  /** Explicit Mine vs Discover presentation (preferred over peekDirection alone). */
  presentation?: PeopleDuoPresentationVariant;
  /**
   * @deprecated Prefer `presentation`. Still used by Discover legacy peeks.
   */
  peekDirection?: PeopleDuoPeekDirection;
  /**
   * Identity (name/bio + gradient). Mine: fixed over front rect, outside moving cards.
   * Discover: inside front frame (legacy).
   */
  identityOverlay?: ReactNode;
  /**
   * Stable per-opportunity gesture identity for Mine tap hardening
   * (`opportunity_id` + person key). Photo index cache stays person-keyed.
   */
  tapIdentityKey?: string;
  /**
   * Mine shell atmosphere — report displayed ready front only while `isCurrent`.
   * Parent ignores stale identity keys after candidate change.
   */
  onMineAtmosphereChange?: (report: PeopleMineAtmosphereReport) => void;
  /**
   * Duo/Discover: unseen opportunity uses brand-accent photo edge.
   * Seen / default keeps the neutral edge. Geometry unchanged.
   */
  isUnseen?: boolean;
  /**
   * People vertical feed — prefer compact Echo when no photos (no giant initials).
   * Deck presentation unchanged when false.
   */
  feedLayout?: boolean;
  /**
   * Neutral Echo seed when no person id is permitted (e.g. Open Plan opportunity_id).
   * Never a restricted creator username/id.
   */
  feedNeutralEchoSeed?: string | null;
  /** Discover Echo-only frame — short slot; no fullscreen expand. */
  feedDiscoverCompact?: boolean;
  /** Discover feed: report a failed photo/legacy path (parent decides person-level fallback). */
  onFeedCharacterFallback?: (failedPath: string | null) => void;
  /** Mine/Duo carousel: hide top photo indicator bars (tap-cycle unchanged). */
  hideMinePhotoIndicators?: boolean;
  /** Duo modern: side-peek pose; default Mine upward stack. */
  mineStackPose?: "mine" | "duoModern";
  /**
   * Open Plan feed: run mounted front decode even when isCurrent is false.
   * Does not change ownership / gestures; Events keep focus-driven isCurrent.
   * Never enable for every offscreen Discover Event row.
   */
  decodeFrontWhenMounted?: boolean;
};

const PRESET_SHELL =
  "flex h-[46%] max-h-[11rem] w-[46%] max-w-[11rem] items-center justify-center overflow-hidden rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--border)]/50";

const FACE_IN_FROM = "translateX(6px) scale(0.99)";
const FACE_OUT_TO = "translateX(-5px) scale(0.99)";
const FACE_SETTLED = "translateX(0) scale(1)";

function DuoFrontPaintLoader({
  show,
}: {
  show: boolean;
  reduceMotion?: boolean;
}) {
  if (!show) return null;
  return (
    <div
      className="people-duo-portrait-shimmer pointer-events-none absolute inset-0 z-[3]"
      data-people-duo-front-paint-loading="true"
      data-people-duo-front-paint-pulse="true"
      data-people-duo-front-paint-shimmer="true"
      aria-hidden
    />
  );
}

/**
 * People Duo portrait media — Profile-style fan for Discover;
 * Mine uses photo-keyed card-slot advance. Never imports ProfilePhotoHero.
 */
export default function PeopleCandidateMedia({
  source,
  activeIndex,
  onActiveIndexChange,
  withPhoto = true,
  isCurrent = false,
  className = "",
  enableTapCycle = true,
  enableHorizontalPhotoSwipe = false,
  presentation = "discover",
  peekDirection = "down",
  identityOverlay,
  tapIdentityKey,
  onMineAtmosphereChange,
  isUnseen = false,
  feedLayout = false,
  feedNeutralEchoSeed = null,
  feedDiscoverCompact = false,
  onFeedCharacterFallback,
  hideMinePhotoIndicators = false,
  mineStackPose = "mine",
  decodeFrontWhenMounted = false,
}: PeopleCandidateMediaProps) {
  const isMine = presentation === "mine";
  const frontShadow = isUnseen
    ? PEOPLE_MINE_UNSEEN_FRONT_SHADOW
    : PEOPLE_MINE_FRONT_SHADOW;
  const resolvedRaw = resolveProfileIdentityMedia(source);
  const echoPresetSource = {
    profile_photos: source.profile_photos,
    echo_preset: source.echo_preset,
    avatar_url: source.avatar_url,
    user_id: source.user_id,
    profile_id: source.profile_id,
  };
  const feedEchoPreset = feedLayout
    ? resolvePeopleFeedEchoPreset(echoPresetSource, feedNeutralEchoSeed)
    : null;
  /** Duo Mine: Echo fallback for filtered-out or failed portrait URLs. */
  const mineEchoPreset =
    isMine && !feedLayout
      ? resolvePeopleFeedEchoPreset(echoPresetSource, null)
      : null;
  /**
   * Feed: never intentionally show giant initials.
   * - empty → compact Echo (assigned / deterministic / neutral).
   * - legacy-photo kept when URL loads (may be a real photo); onError → Echo.
   * Do not blanket-replace all legacy URLs (cannot distinguish letter images).
   */
  const resolved =
    feedLayout && resolvedRaw.kind === "empty" && feedEchoPreset
      ? {
          ...resolvedRaw,
          kind: "echo" as const,
          echoPreset: feedEchoPreset,
          fallbackAvatar: feedEchoPreset,
        }
      : resolvedRaw;
  const photos = resolved.photos.slice(0, 3);
  const photoCount = photos.length;
  const safeIndex =
    photoCount > 0
      ? ((activeIndex % photoCount) + photoCount) % photoCount
      : 0;

  const photosKey = photos.join("|");
  const identityKey = tapIdentityKey ?? photosKey;
  const usesMinePhotoStack =
    isMine && withPhoto && resolved.kind === "photos" && photoCount > 0;
  const feedMediaRadius = feedLayout
    ? PEOPLE_FEED_MEDIA_RADIUS
    : PEOPLE_MINE_CARD_RADIUS;
  const mineStackMediaRadius = hideMinePhotoIndicators
    ? PEOPLE_DUO_MODERN_FRAME_RADIUS
    : PEOPLE_MINE_CARD_RADIUS;
  const mineStackRearRadius = hideMinePhotoIndicators
    ? PEOPLE_DUO_MODERN_REAR_RADIUS
    : PEOPLE_DUO_REAR_RADIUS;

  // Mine echo / legacy / empty: DiscoverLegacyMedia reports paint-true atmosphere.

  /**
   * Discover-only horizontal photo swipe (feedLayout + opt-in).
   * Duo keeps tap-cycle; never enable swipe on Embla slides.
   */
  const feedSwipeNav = Boolean(
    feedLayout && enableHorizontalPhotoSwipe && photoCount > 1 && withPhoto
  );
  /**
   * Feed Discover legacy tap-cycle unlock (kept for non-Discover feed callers).
   * Discover person rows pass enableTapCycle={false} with swipe instead.
   */
  const feedTapCycleUnlocked = Boolean(feedLayout && enableTapCycle);
  /** Discover swipe or Duo/Mine tap: track presses; Duo still gates cycle on isCurrent. */
  const trackPhotoPointers =
    photoCount > 1 &&
    withPhoto &&
    (isMine ||
      (enableTapCycle && isCurrent) ||
      feedTapCycleUnlocked ||
      feedSwipeNav);
  const canCyclePhotos =
    enableTapCycle &&
    !feedSwipeNav &&
    photoCount > 1 &&
    withPhoto &&
    (isCurrent || feedTapCycleUnlocked);

  const isCurrentRef = useRef(isCurrent);
  isCurrentRef.current = isCurrent;
  const canCycleRef = useRef(canCyclePhotos);
  canCycleRef.current = canCyclePhotos;
  const feedSwipeNavRef = useRef(feedSwipeNav);
  feedSwipeNavRef.current = feedSwipeNav;
  const safeIndexRef = useRef(safeIndex);
  safeIndexRef.current = safeIndex;
  const photoCountRef = useRef(photoCount);
  photoCountRef.current = photoCount;
  const onActiveIndexChangeRef = useRef(onActiveIndexChange);
  onActiveIndexChangeRef.current = onActiveIndexChange;
  const identityKeyRef = useRef(identityKey);
  identityKeyRef.current = identityKey;

  const tapOriginRef = useRef<{
    x: number;
    y: number;
    id: number;
    identityKey: string;
  } | null>(null);
  const swipeAxisRef = useRef<DiscoverPhotoSwipeAxis>("undecided");

  const clearTapOrigin = useCallback(() => {
    tapOriginRef.current = null;
    swipeAxisRef.current = "undecided";
  }, []);

  const cycle = useCallback(() => {
    if (!enableTapCycle || feedSwipeNav || photoCount <= 1 || !onActiveIndexChange)
      return;
    onActiveIndexChange((safeIndex + 1) % photoCount);
  }, [
    enableTapCycle,
    feedSwipeNav,
    onActiveIndexChange,
    photoCount,
    safeIndex,
  ]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!trackPhotoPointers) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const t = e.target;
      if (
        t instanceof Element &&
        (t.closest("[data-people-mine-identity-hit]") ||
          t.closest("[data-people-mine-fullscreen-hit]"))
      ) {
        clearTapOrigin();
        return;
      }
      swipeAxisRef.current = "undecided";
      tapOriginRef.current = {
        x: e.clientX,
        y: e.clientY,
        id: e.pointerId,
        identityKey: identityKeyRef.current,
      };
    },
    [clearTapOrigin, trackPhotoPointers]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!feedSwipeNavRef.current) return;
      const origin = tapOriginRef.current;
      if (!origin || origin.id !== e.pointerId) return;
      if (swipeAxisRef.current !== "undecided") return;
      const dx = e.clientX - origin.x;
      const dy = e.clientY - origin.y;
      swipeAxisRef.current = resolveDiscoverPhotoSwipeAxis(dx, dy);
    },
    []
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const origin = tapOriginRef.current;
      const axis = swipeAxisRef.current;
      tapOriginRef.current = null;
      swipeAxisRef.current = "undecided";
      if (!origin || origin.id !== e.pointerId) {
        if (import.meta.env.DEV && trackPhotoPointers) {
          peopleDebugRecord("mine:photoTap", {
            outcome: "reject",
            reason: !origin ? "no-origin" : "pointer-id-mismatch",
            isCurrent: isCurrentRef.current,
            identityKey: identityKeyRef.current,
          });
        }
        return;
      }
      // Never transfer a press that started on a different candidate.
      if (origin.identityKey !== identityKeyRef.current) {
        if (import.meta.env.DEV) {
          peopleDebugRecord("mine:photoTap", {
            outcome: "reject",
            reason: "identity-mismatch",
            isCurrent: isCurrentRef.current,
            identityKey: identityKeyRef.current,
            originIdentityKey: origin.identityKey,
          });
        }
        return;
      }

      const dx = e.clientX - origin.x;
      const dy = e.clientY - origin.y;

      // Discover swipe-only: never advance on tap; commit horizontal only.
      if (feedSwipeNavRef.current) {
        const resolvedAxis =
          axis === "undecided" ? resolveDiscoverPhotoSwipeAxis(dx, dy) : axis;
        const next = resolveDiscoverPhotoSwipeNextIndex({
          dx,
          dy,
          axis: resolvedAxis,
          photoCount: photoCountRef.current,
          currentIndex: safeIndexRef.current,
        });
        if (next == null || next === safeIndexRef.current) {
          if (import.meta.env.DEV) {
            peopleDebugRecord("discover:photoSwipe", {
              outcome: "reject",
              reason: resolvedAxis === "vertical" ? "vertical" : "no-commit",
              dx,
              dy,
              axis: resolvedAxis,
              identityKey: identityKeyRef.current,
            });
          }
          return;
        }
        onActiveIndexChangeRef.current?.(next);
        if (import.meta.env.DEV) {
          peopleDebugRecord("discover:photoSwipe", {
            outcome: "commit",
            next,
            dx,
            dy,
            identityKey: identityKeyRef.current,
          });
        }
        return;
      }

      const adx = Math.abs(dx);
      const ady = Math.abs(dy);
      if (
        adx > PEOPLE_PHOTO_TAP_MOVE_THRESHOLD_PX ||
        ady > PEOPLE_PHOTO_TAP_MOVE_THRESHOLD_PX
      ) {
        if (import.meta.env.DEV) {
          peopleDebugRecord("mine:photoTap", {
            outcome: "reject",
            reason: "moved",
            dx: adx,
            dy: ady,
            isCurrent: isCurrentRef.current,
            identityKey: identityKeyRef.current,
          });
        }
        return;
      }
      if (!canCycleRef.current) {
        if (import.meta.env.DEV) {
          peopleDebugRecord("mine:photoTap", {
            outcome: "reject",
            reason: "not-interactive",
            isCurrent: isCurrentRef.current,
            identityKey: identityKeyRef.current,
          });
        }
        return;
      }
      e.stopPropagation();
      if (import.meta.env.DEV) {
        peopleDebugRecord("mine:photoTap", {
          outcome: "cycle",
          isCurrent: isCurrentRef.current,
          identityKey: identityKeyRef.current,
        });
      }
      cycle();
    },
    [cycle, trackPhotoPointers]
  );

  const onPointerCancel = useCallback(() => {
    if (import.meta.env.DEV && tapOriginRef.current) {
      peopleDebugRecord(
        feedSwipeNavRef.current ? "discover:photoSwipe" : "mine:photoTap",
        {
          outcome: "reject",
          reason: "cancelled",
          isCurrent: isCurrentRef.current,
          identityKey: identityKeyRef.current,
        }
      );
    }
    clearTapOrigin();
  }, [clearTapOrigin]);

  const shellProps = {
    className: `relative h-full w-full ${
      feedLayout ? "overflow-hidden" : "overflow-visible"
    } ${className}`.trim(),
    style: feedSwipeNav ? ({ touchAction: "pan-y" } as const) : undefined,
    "data-people-discover-photo-swipe": feedSwipeNav ? "true" : undefined,
    onPointerDown: trackPhotoPointers ? onPointerDown : undefined,
    onPointerMove: feedSwipeNav ? onPointerMove : undefined,
    onPointerUp: trackPhotoPointers ? onPointerUp : undefined,
    onPointerCancel: trackPhotoPointers ? onPointerCancel : undefined,
    onKeyDown: canCyclePhotos
      ? (e: React.KeyboardEvent<HTMLDivElement>) => {
          if (e.key === "Enter" || e.key === " ") {
            // Nested Mine bio / fullscreen controls own Space/Enter when focused.
            const t = e.target;
            if (
              t instanceof Element &&
              (t.closest("[data-people-mine-identity-hit]") ||
                t.closest("[data-people-mine-fullscreen-hit]"))
            ) {
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            cycle();
          }
        }
      : feedSwipeNav
        ? (e: React.KeyboardEvent<HTMLDivElement>) => {
            const t = e.target;
            if (
              t instanceof Element &&
              (t.closest("[data-people-mine-identity-hit]") ||
                t.closest("[data-people-mine-fullscreen-hit]"))
            ) {
              return;
            }
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            if (photoCount <= 1 || !onActiveIndexChange) return;
            e.preventDefault();
            e.stopPropagation();
            const delta = e.key === "ArrowLeft" ? 1 : -1;
            onActiveIndexChange(
              ((safeIndex + delta) % photoCount + photoCount) % photoCount
            );
          }
        : undefined,
    // Mine hosts an expandable bio <button>; avoid nested button semantics.
    role: canCyclePhotos
      ? isMine
        ? ("group" as const)
        : ("button" as const)
      : feedSwipeNav
        ? ("group" as const)
        : undefined,
    tabIndex: canCyclePhotos || feedSwipeNav ? 0 : undefined,
    "aria-label": canCyclePhotos
      ? "Show next photo"
      : feedSwipeNav
        ? "Photo gallery, swipe for more"
        : undefined,
  };

  /**
   * Discover multi-photo: dedicated finger-following track (isolated from Duo
   * MinePhotoStack). Single-photo Discover and all Duo paths keep Mine stack.
   */
  if (usesMinePhotoStack && feedSwipeNav && onActiveIndexChange) {
    return (
      <DiscoverFeedPhotoTrack
        photos={photos}
        activeIndex={safeIndex}
        onActiveIndexChange={onActiveIndexChange}
        identityOverlay={identityOverlay}
        className={className}
        mediaRadius={feedMediaRadius}
        tapIdentityKey={identityKey}
        echoPreset={feedEchoPreset}
        discoverCompact={feedDiscoverCompact}
        onPhotoFailure={onFeedCharacterFallback ?? undefined}
      />
    );
  }

  if (usesMinePhotoStack) {
    return (
      <MinePhotoStack
        {...shellProps}
        photos={photos}
        safeIndex={safeIndex}
        isCurrent={isCurrent}
        frontShadow={frontShadow}
        isUnseen={isUnseen}
        identityOverlay={identityOverlay}
        atmosphereIdentityKey={identityKey}
        onMineAtmosphereChange={
          feedLayout ? undefined : onMineAtmosphereChange
        }
        onActiveIndexChange={onActiveIndexChange}
        onRevertActiveIndex={onActiveIndexChange}
        feedLayout={feedLayout}
        feedDiscoverCompact={feedDiscoverCompact}
        feedEchoPreset={feedEchoPreset}
        mineEchoPreset={mineEchoPreset}
        mediaRadius={mineStackMediaRadius}
        rearMediaRadius={mineStackRearRadius}
        onFeedCharacterFallback={onFeedCharacterFallback}
        hideMinePhotoIndicators={hideMinePhotoIndicators}
        mineStackPose={mineStackPose}
        decodeFrontWhenMounted={decodeFrontWhenMounted}
      />
    );
  }

  return (
    <DiscoverLegacyMedia
      {...shellProps}
      source={source}
      resolved={resolved}
      photos={photos}
      photoCount={photoCount}
      safeIndex={safeIndex}
      withPhoto={withPhoto}
      isCurrent={isCurrent}
      peekDirection={peekDirection}
      identityOverlay={identityOverlay}
      feedLayout={feedLayout}
      feedDiscoverCompact={feedDiscoverCompact}
        feedEchoPreset={feedEchoPreset}
        mineEchoPreset={mineEchoPreset}
        mediaRadius={feedMediaRadius}
        onFeedCharacterFallback={onFeedCharacterFallback}
        duoModernPaintGate={mineStackPose === "duoModern"}
        atmosphereIdentityKey={identityKey}
        onMineAtmosphereChange={
          isMine && !feedLayout ? onMineAtmosphereChange : undefined
        }
      />
  );
}

/** Modern Duo only. Discover and legacy Mine pass the overlay through unchanged. */
function paintDuoIdentityOverlay(
  node: ReactNode | undefined,
  scrim: DuoPortraitScrim | null
): ReactNode {
  if (!scrim || !isValidElement(node)) return node ?? null;
  return cloneElement(
    node as ReactElement<{ duoPortraitScrim?: DuoPortraitScrim }>,
    { duoPortraitScrim: scrim }
  );
}

/* -------------------------------------------------------------------------- */
/* Mine: photo-keyed cards + readiness-gated promote                          */
/* -------------------------------------------------------------------------- */

function MinePhotoStack({
  photos,
  safeIndex,
  isCurrent,
  frontShadow,
  isUnseen = false,
  identityOverlay,
  atmosphereIdentityKey,
  onMineAtmosphereChange,
  onActiveIndexChange,
  onRevertActiveIndex,
  feedLayout = false,
  feedDiscoverCompact = false,
  feedEchoPreset = null,
  mineEchoPreset = null,
  onFeedCharacterFallback,
  hideMinePhotoIndicators = false,
  mineStackPose = "mine",
  mediaRadius = PEOPLE_MINE_CARD_RADIUS,
  rearMediaRadius = PEOPLE_DUO_REAR_RADIUS,
  decodeFrontWhenMounted = false,
  ...shellProps
}: {
  photos: string[];
  safeIndex: number;
  isCurrent: boolean;
  frontShadow: string;
  isUnseen?: boolean;
  identityOverlay?: ReactNode;
  atmosphereIdentityKey: string;
  onMineAtmosphereChange?: (report: PeopleMineAtmosphereReport) => void;
  onActiveIndexChange?: (index: number) => void;
  onRevertActiveIndex?: (index: number) => void;
  feedLayout?: boolean;
  feedDiscoverCompact?: boolean;
  feedEchoPreset?: string | null;
  mineEchoPreset?: string | null;
  onFeedCharacterFallback?: (failedPath: string | null) => void;
  hideMinePhotoIndicators?: boolean;
  mineStackPose?: "mine" | "duoModern";
  mediaRadius?: string;
  rearMediaRadius?: string;
  decodeFrontWhenMounted?: boolean;
} & Record<string, unknown>) {
  const photoCount = photos.length;
  const reduceMotion = prefersPeopleMotionReduce();
  const photosKey = photos.join("|");

  /** Last successfully shown front index (may lag controlled safeIndex). */
  const [displayedIndex, setDisplayedIndex] = useState(safeIndex);
  const [phase, setPhase] = useState<"idle" | "pending" | "animating">("idle");
  const [promotingIndex, setPromotingIndex] = useState<number | null>(null);
  const [demotingIndex, setDemotingIndex] = useState<number | null>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  /** Front photo paint-ready for gallery open; never gates icon visibility. */
  const [frontPaintReady, setFrontPaintReady] = useState(false);
  /** Per-slot mounted paint readiness (not warm-cache). */
  const [slotPaintReady, setSlotPaintReady] = useState<Set<number>>(
    () => new Set()
  );

  const imgRefs = useRef<Map<number, HTMLImageElement>>(new Map());
  const genRef = useRef(0);
  /** Generation for current-front decode rechecks (separate from photo-cycle gen). */
  const frontDecodeGenRef = useRef(0);
  const isCurrentRef = useRef(isCurrent);
  isCurrentRef.current = isCurrent;
  const decodeFrontWhenMountedRef = useRef(decodeFrontWhenMounted);
  decodeFrontWhenMountedRef.current = decodeFrontWhenMounted;
  const displayedRef = useRef(displayedIndex);
  displayedRef.current = displayedIndex;
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const settleTimerRef = useRef(0);
  const fullscreenBtnRef = useRef<HTMLButtonElement | null>(null);
  const focusRestoreRef = useRef<HTMLElement | null>(null);
  const galleryHistoryPushedRef = useRef(false);
  const gallerySkipPopstateRef = useRef(false);
  const galleryOpenRef = useRef(false);
  const galleryClosingRef = useRef(false);
  /** Suppress portrait tap-cycle after gallery close (portal click-through). */
  const galleryClickThroughGuardUntilRef = useRef(0);
  galleryOpenRef.current = galleryOpen;

  const invalidate = useCallback(() => {
    genRef.current += 1;
    frontDecodeGenRef.current += 1;
    if (settleTimerRef.current) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = 0;
    }
  }, []);

  const [mineFailedPhotos, setMineFailedPhotos] = useState<Set<number>>(
    () => new Set()
  );

  // Person / photo-list change: reset to controlled index, then keep any
  // mounted image that is already showing this photo. A cached <img> will not
  // fire onLoad again after this reset.
  useLayoutEffect(() => {
    invalidate();
    setDisplayedIndex(safeIndex);
    setPhase("idle");
    setPromotingIndex(null);
    setDemotingIndex(null);
    setGalleryOpen(false);
    setMineFailedPhotos(new Set());
    const ready = new Set<number>();
    imgRefs.current.forEach((img, index) => {
      const expected = avatarDisplayUrl(photos[index] ?? null);
      if (isMountedPhotoShowingSrc(img, expected)) ready.add(index);
    });
    setSlotPaintReady(ready);
    setFrontPaintReady(ready.has(safeIndex));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only on list identity
  }, [photosKey, invalidate]);

  useEffect(() => {
    return () => {
      invalidate();
    };
  }, [invalidate]);

  const closeGallery = useCallback(() => {
    // Ignore Swiper slideChange during teardown so close does not snap index to 0.
    galleryClosingRef.current = true;
    galleryOpenRef.current = false;
    // Same-gesture click-through can hit the portrait and cycle (e.g. 2→0).
    // Register swallow immediately — a useEffect would miss the residual click.
    galleryClickThroughGuardUntilRef.current = Date.now() + 400;
    const swallow = (e: Event) => {
      if (Date.now() >= galleryClickThroughGuardUntilRef.current) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    document.addEventListener("click", swallow, true);
    document.addEventListener("pointerup", swallow, true);
    window.setTimeout(() => {
      document.removeEventListener("click", swallow, true);
      document.removeEventListener("pointerup", swallow, true);
    }, 450);
    setGalleryOpen(false);
  }, []);

  // Swallow residual clicks is armed synchronously in closeGallery.

  const openGallery = useCallback(() => {
    if (photoCount <= 0) return;
    /* Discover feed: visible rows may open fullscreen without Embla isCurrent. */
    if (!isCurrent && !feedLayout) return;
    const startIndex = displayedRef.current;
    const img = imgRefs.current.get(startIndex) ?? null;
    if (!isMountedPhotoPaintReady(img)) return;
    const active = document.activeElement;
    focusRestoreRef.current =
      active instanceof HTMLElement ? active : fullscreenBtnRef.current;
    galleryClosingRef.current = false;
    // Open on the painted front; reconcile controlled index if a promote was pending.
    if (onActiveIndexChange && safeIndex !== startIndex) {
      onActiveIndexChange(startIndex);
    }
    galleryOpenRef.current = true;
    setGalleryOpen(true);
  }, [feedLayout, isCurrent, onActiveIndexChange, photoCount, safeIndex]);

  // Android hardware Back closes gallery before People/deck.
  // Browser Back: synthetic history while open; pop deferred after close so
  // portrait index commits before any React Router remount.
  useEffect(() => {
    if (!galleryOpen) return;

    notifyMediaGalleryLightboxOpened();

    if (typeof window !== "undefined" && !galleryHistoryPushedRef.current) {
      window.history.pushState(
        { [MINE_GALLERY_HISTORY_MARKER]: true },
        "",
        window.location.href
      );
      galleryHistoryPushedRef.current = true;
    }

    const onPopState = () => {
      if (gallerySkipPopstateRef.current) {
        gallerySkipPopstateRef.current = false;
        return;
      }
      closeGallery();
    };

    window.addEventListener("popstate", onPopState);
    const unsubAndroid = subscribeAndroidHardwareBack(() => {
      closeGallery();
    });

    return () => {
      window.removeEventListener("popstate", onPopState);
      unsubAndroid();
      notifyMediaGalleryLightboxClosed();
    };
  }, [closeGallery, galleryOpen]);

  useEffect(() => {
    if (galleryOpen) return;
    if (!galleryHistoryPushedRef.current) return;
    if (typeof window === "undefined") return;
    const st = window.history.state as Record<string, boolean> | null;
    if (!(st && st[MINE_GALLERY_HISTORY_MARKER] === true)) {
      galleryHistoryPushedRef.current = false;
      return;
    }
    gallerySkipPopstateRef.current = true;
    const t = window.setTimeout(() => {
      const cur = window.history.state as Record<string, boolean> | null;
      if (cur && cur[MINE_GALLERY_HISTORY_MARKER] === true) {
        window.history.back();
      }
      galleryHistoryPushedRef.current = false;
    }, 100);
    return () => window.clearTimeout(t);
  }, [galleryOpen]);

  // Restore focus only after an open→close transition (not on mount).
  const galleryWasOpenRef = useRef(false);
  useEffect(() => {
    if (galleryOpen) {
      galleryWasOpenRef.current = true;
      return;
    }
    if (!galleryWasOpenRef.current) return;
    galleryWasOpenRef.current = false;
    const el = focusRestoreRef.current ?? fullscreenBtnRef.current;
    focusRestoreRef.current = null;
    if (!el) return;
    window.requestAnimationFrame(() => {
      try {
        el.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    });
  }, [galleryOpen]);

  const beginPromote = useCallback(
    (fromIndex: number, toIndex: number, gen: number) => {
      if (gen !== genRef.current) return;
      if (reduceMotion) {
        setDisplayedIndex(toIndex);
        setPhase("idle");
        setPromotingIndex(null);
        setDemotingIndex(null);
        return;
      }
      setPromotingIndex(toIndex);
      setDemotingIndex(fromIndex);
      setPhase("animating");
      setDisplayedIndex(toIndex);
      // Clear motion flags when the demoting card finishes its transform —
      // matches animated endpoint (avoids timer/chrome desync).
      settleTimerRef.current = window.setTimeout(() => {
        if (gen !== genRef.current) return;
        setPromotingIndex(null);
        setDemotingIndex(null);
        setPhase("idle");
        settleTimerRef.current = 0;
      }, PEOPLE_PHOTO_CROSSFADE_MS);
    },
    [reduceMotion]
  );

  const failPromote = useCallback(
    (gen: number, keepIndex: number) => {
      if (gen !== genRef.current) return;
      setPhase("idle");
      setPromotingIndex(null);
      setDemotingIndex(null);
      // Reconcile controlled index so later taps are not stuck ahead of display.
      if (onRevertActiveIndex && keepIndex !== safeIndex) {
        onRevertActiveIndex(keepIndex);
      }
    },
    [onRevertActiveIndex, safeIndex]
  );

  const tryPromoteTo = useCallback(
    async (requested: number) => {
      const from = displayedRef.current;
      if (requested === from) {
        setPhase("idle");
        setPromotingIndex(null);
        setDemotingIndex(null);
        return;
      }

      const gen = ++genRef.current;
      if (settleTimerRef.current) {
        window.clearTimeout(settleTimerRef.current);
        settleTimerRef.current = 0;
      }

      /*
       * Discover feedLayout mounts only role=front. The next photo's <img> is
       * never in the DOM until displayedIndex advances, so readiness-gated
       * promote would wait forever. Sync display index immediately (no hidden
       * stack mounts, no new Image() warm). Duo (!feedLayout) keeps the
       * original readiness-gated promotion path below.
       */
      if (feedLayout) {
        setPromotingIndex(null);
        setDemotingIndex(null);
        setPhase("idle");
        const nextImg = imgRefs.current.get(requested) ?? null;
        const expected = avatarDisplayUrl(
          photosRef.current[requested] ?? null
        );
        const alreadyReady =
          isMountedPhotoPaintReady(nextImg) &&
          isMountedPhotoShowingSrc(nextImg, expected);
        setDisplayedIndex(requested);
        // Avoid forced unready flash when the incoming front is already painted
        // (rare for single-front feed mounts; preserves stale-decode guards).
        if (!alreadyReady) setFrontPaintReady(false);
        else setFrontPaintReady(true);
        return;
      }

      setPhase("pending");
      const img = imgRefs.current.get(requested) ?? null;

      if (!isMountedPhotoPaintReady(img)) {
        // Wait for load/error on the mounted element — no new Image() warming.
        return;
      }

      const decoded = await ensureMountedPhotoDecoded(img);
      if (gen !== genRef.current) return;
      if (!decoded) {
        failPromote(gen, from);
        return;
      }
      beginPromote(from, requested, gen);
    },
    [beginPromote, failPromote, feedLayout]
  );

  // Controlled index → request promote (rapid taps retarget latest).
  // Do not depend on phase — waiting for mounted onLoad must not bump gen in a loop.
  useLayoutEffect(() => {
    void tryPromoteTo(safeIndex);
  }, [safeIndex, photosKey, tryPromoteTo]);

  const markSlotPaintReady = useCallback((photoIndex: number, ready: boolean) => {
    setSlotPaintReady((prev) => {
      const next = reduceMineSlotPaintReady(prev, photoIndex, ready);
      return next === prev ? prev : (next as Set<number>);
    });
    setFrontPaintReady((prev) =>
      nextMineFrontPaintReady(prev, photoIndex, displayedRef.current, ready)
    );
  }, []);
  const markSlotPaintReadyRef = useRef(markSlotPaintReady);
  markSlotPaintReadyRef.current = markSlotPaintReady;
  const imgBinderByIndexRef = useRef(
    new Map<number, (node: HTMLImageElement | null) => void>()
  );
  const bindImgNode = useCallback((photoIndex: number) => {
    let fn = imgBinderByIndexRef.current.get(photoIndex);
    if (!fn) {
      fn = (node) => {
        applyMineStackImgNode({
          photoIndex,
          node,
          imgRefs: imgRefs.current,
          onReady: (index, ready) => markSlotPaintReadyRef.current(index, ready),
        });
      };
      imgBinderByIndexRef.current.set(photoIndex, fn);
    }
    return fn;
  }, []);

  const onImgLoad = useCallback(
    (photoIndex: number) => {
      markSlotPaintReady(photoIndex, true);
      if (photoIndex !== safeIndex) return;
      if (safeIndex === displayedRef.current) return;
      void tryPromoteTo(safeIndex);
    },
    [markSlotPaintReady, safeIndex, tryPromoteTo]
  );

  const [feedFailedPhotos, setFeedFailedPhotos] = useState<Set<number>>(
    () => new Set()
  );
  useEffect(() => {
    setFeedFailedPhotos(new Set());
  }, [photosKey]);

  const onImgError = useCallback(
    (photoIndex: number) => {
      if (feedLayout) {
        setFeedFailedPhotos((prev) => {
          if (prev.has(photoIndex)) return prev;
          const next = new Set(prev);
          next.add(photoIndex);
          return next;
        });
        const failedPath = photos[photoIndex] ?? null;
        if (failedPath) onFeedCharacterFallback?.(failedPath);
      } else {
        setMineFailedPhotos((prev) => {
          if (prev.has(photoIndex)) return prev;
          const next = new Set(prev);
          next.add(photoIndex);
          const targetsDisplayed =
            photoIndex === displayedRef.current || photoIndex === safeIndex;
          if (targetsDisplayed && onActiveIndexChange) {
            const remaining = photos
              .map((_, i) => i)
              .filter((i) => !next.has(i));
            if (remaining.length > 0) {
              const pick =
                remaining.find((i) => i !== photoIndex) ?? remaining[0];
              queueMicrotask(() => onActiveIndexChange(pick));
            }
          }
          return next;
        });
      }
      markSlotPaintReady(photoIndex, false);
      if (photoIndex !== safeIndex) return;
      if (safeIndex === displayedRef.current) return;
      failPromote(genRef.current, displayedRef.current);
    },
    [
      failPromote,
      feedLayout,
      markSlotPaintReady,
      onActiveIndexChange,
      onFeedCharacterFallback,
      photos,
      safeIndex,
    ]
  );

  const roleByPhoto = new Map<number, PeopleMineStackRole>();
  for (const a of peopleMineStackAssignments(photoCount, displayedIndex)) {
    roleByPhoto.set(a.photoIndex, a.role);
  }

  // Sync front readiness from the mounted <img> — including when a neighbor
  // becomes current (cached images may skip a second onLoad).
  // Do not treat warm-cache alone as ready; only the real element counts.
  // Open Plan: decodeFrontWhenMounted runs decode without isCurrent ownership.
  useLayoutEffect(() => {
    const img = imgRefs.current.get(displayedIndex) ?? null;
    const expected = avatarDisplayUrl(photosRef.current[displayedIndex] ?? null);
    const ready =
      isMountedPhotoPaintReady(img) &&
      isMountedPhotoShowingSrc(img, expected);
    markSlotPaintReady(displayedIndex, ready);

    const mayDecodeFront = isCurrent || decodeFrontWhenMounted;
    if (!mayDecodeFront || !ready || !img) return;

    const checkGen = ++frontDecodeGenRef.current;
    const photoIndex = displayedIndex;
    void ensureMountedPhotoDecoded(img).then((decoded) => {
      if (
        !shouldAcceptMountedFrontDecode({
          checkGeneration: checkGen,
          currentGeneration: frontDecodeGenRef.current,
          decodedPhotoIndex: photoIndex,
          displayedPhotoIndex: displayedRef.current,
          stillCurrent:
            isCurrentRef.current || decodeFrontWhenMountedRef.current,
        })
      ) {
        return;
      }
      if (decoded) {
        markSlotPaintReady(photoIndex, true);
      }
    });

    return () => {
      frontDecodeGenRef.current += 1;
    };
  }, [
    displayedIndex,
    photosKey,
    isCurrent,
    decodeFrontWhenMounted,
    markSlotPaintReady,
  ]);

  // Shell atmosphere: only current slide; ready follows displayed front (not speculative index).
  useEffect(() => {
    if (!onMineAtmosphereChange || !isCurrent) return;
    const failed = !feedLayout && mineFailedPhotos.has(displayedIndex);
    let path = photos[displayedIndex] ?? null;
    if (failed && mineEchoPreset) {
      path = mineEchoPreset;
    }
    const ready = failed
      ? mineEchoPreset
        ? frontPaintReady
        : true
      : Boolean(path && frontPaintReady);
    onMineAtmosphereChange({
      identityKey: atmosphereIdentityKey,
      path: ready ? path : null,
      ready,
    });
  }, [
    atmosphereIdentityKey,
    displayedIndex,
    feedLayout,
    frontPaintReady,
    isCurrent,
    mineEchoPreset,
    mineFailedPhotos,
    onMineAtmosphereChange,
    photos,
  ]);

  const fullscreenCanActivate =
    (isCurrent || feedLayout) && frontPaintReady;

  const onGalleryIndexChange = useCallback(
    (index: number) => {
      if (galleryClosingRef.current || !galleryOpenRef.current) return;
      onActiveIndexChange?.(index);
    },
    [onActiveIndexChange]
  );

  const isolateFullscreenPointer = useCallback(
    (e: ReactPointerEvent) => {
      e.stopPropagation();
    },
    []
  );

  const shellOnPointerDown = shellProps.onPointerDown as
    | ((e: ReactPointerEvent<HTMLDivElement>) => void)
    | undefined;
  const shellOnPointerMove = shellProps.onPointerMove as
    | ((e: ReactPointerEvent<HTMLDivElement>) => void)
    | undefined;
  const shellOnPointerUp = shellProps.onPointerUp as
    | ((e: ReactPointerEvent<HTMLDivElement>) => void)
    | undefined;
  const shellOnPointerCancel = shellProps.onPointerCancel as
    | ((e: ReactPointerEvent<HTMLDivElement>) => void)
    | undefined;
  const shellOnKeyDown = shellProps.onKeyDown as
    | ((e: React.KeyboardEvent<HTMLDivElement>) => void)
    | undefined;

  const guardedShellProps = {
    ...shellProps,
    onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (Date.now() < galleryClickThroughGuardUntilRef.current) {
        e.stopPropagation();
        return;
      }
      shellOnPointerDown?.(e);
    },
    onPointerMove: shellOnPointerMove
      ? (e: ReactPointerEvent<HTMLDivElement>) => {
          if (Date.now() < galleryClickThroughGuardUntilRef.current) {
            e.stopPropagation();
            return;
          }
          shellOnPointerMove(e);
        }
      : undefined,
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (Date.now() < galleryClickThroughGuardUntilRef.current) {
        e.stopPropagation();
        return;
      }
      shellOnPointerUp?.(e);
    },
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => {
      if (Date.now() < galleryClickThroughGuardUntilRef.current) {
        e.stopPropagation();
        return;
      }
      shellOnPointerCancel?.(e);
    },
    onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (Date.now() < galleryClickThroughGuardUntilRef.current) {
        e.stopPropagation();
        return;
      }
      shellOnKeyDown?.(e);
    },
  };

  return (
    <div
      {...guardedShellProps}
      data-people-mine-stack="true"
      data-people-mine-phase={phase}
      data-people-mine-gallery={galleryOpen ? "open" : "closed"}
      aria-label={
        interactiveAriaLabel(
          shellProps["aria-label"],
          displayedIndex,
          photoCount
        )
      }
    >
      {photos.map((path, photoIndex) => {
        const role = roleByPhoto.get(photoIndex);
        if (!role) return null;
        /* Feed: single visible frame — rear stack layers stay hidden. */
        if (feedLayout && role !== "front") return null;
        const src = avatarDisplayUrl(path);
        const motion =
          photoIndex === promotingIndex
            ? "promoting"
            : photoIndex === demotingIndex
              ? "demoting"
              : "settled";
        // Chrome is identical for all roles; only transform + z change.
        // 3+ photos: destination settled z for the whole flight (no late A/C snap).
        // 2 photos: promoting/demoting elevation avoids under-pop.
        const z = peopleMineCardZIndex(role, motion, photoCount);
        const loadAttrs = mineStackImageLoadingAttrs({
          isCurrent,
          photoIndex,
          displayedIndex,
        });
        const mineSlotFailed =
          !feedLayout && mineFailedPhotos.has(photoIndex);
        const slotReady = slotPaintReady.has(photoIndex);
        const showMinePending =
          !feedLayout &&
          phase === "pending" &&
          photoIndex === displayedIndex &&
          role === "front" &&
          !mineSlotFailed;
        /**
         * Duo modern: front paint shimmer while decoding.
         * Discover feedLayout: same shimmer so opacity-0 photos do not read as a
         * black hole on --app-canvas (surface-2 alone is often too dark).
         */
        const showDuoFrontPaintLoader =
          Boolean(src) &&
          !slotReady &&
          role === "front" &&
          phase !== "pending" &&
          ((mineStackPose === "duoModern" &&
            isCurrent &&
            !mineSlotFailed) ||
            (feedLayout &&
              !feedFailedPhotos.has(photoIndex) &&
              !mineSlotFailed));

        const cardRadius =
          role === "front" ? mediaRadius : rearMediaRadius;

        return (
          <div
            key={path}
            className="pointer-events-none absolute left-1/2 top-1/2 h-full w-full overflow-hidden bg-[var(--surface-2)]"
            style={{
              borderRadius: cardRadius,
              border: "none",
              zIndex: z,
              opacity:
                !feedLayout && mineStackPose === "duoModern"
                  ? peopleDuoModernCardOpacity(role)
                  : 1,
              transformOrigin: PEOPLE_MINE_CARD_TRANSFORM_ORIGIN,
              transform: feedLayout
                ? "translate(-50%, -50%)"
                : mineStackPose === "duoModern"
                  ? peopleDuoModernCardTransform(role)
                  : peopleMineCardTransform(role),
              boxShadow: feedLayout ? undefined : frontShadow,
              transition: reduceMotion
                ? undefined
                : `transform ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}`,
            }}
            data-people-mine-card={role}
            data-people-mine-photo-index={photoIndex}
            data-people-mine-motion={motion}
            data-people-mine-unseen={isUnseen ? "true" : "false"}
            data-people-feed-single-frame={feedLayout ? "true" : undefined}
            aria-hidden
          >
            {isUnseen && !feedLayout ? (
              <div
                aria-hidden
                data-people-mine-unseen-edge="true"
                className="absolute inset-0 z-[2]"
                style={peopleMineUnseenEdgeRingStyle(mediaRadius)}
              />
            ) : null}
            {src &&
            !mineSlotFailed &&
            !(feedLayout && feedFailedPhotos.has(photoIndex)) ? (
              <img
                ref={bindImgNode(photoIndex)}
                src={src}
                alt=""
                className={[
                  "pointer-events-none h-full w-full object-cover object-center",
                  slotReady ? "" : "opacity-0",
                ].join(" ")}
                draggable={false}
                loading={loadAttrs.loading}
                decoding="async"
                fetchPriority={loadAttrs.fetchPriority}
                data-people-duo-photo-paint-ready={slotReady ? "true" : "false"}
                onLoad={() => onImgLoad(photoIndex)}
                onError={() => onImgError(photoIndex)}
              />
            ) : feedLayout ? (
              <FeedEchoCompact
                preset={feedEchoPreset ?? "preset:echo-owl-1"}
                discoverCompact={feedDiscoverCompact}
              />
            ) : mineSlotFailed && mineEchoPreset ? (
              <FeedEchoCompact
                preset={mineEchoPreset}
                discoverCompact={false}
                paintGate={mineStackPose === "duoModern"}
                showLoader={
                  mineStackPose === "duoModern" &&
                  isCurrent &&
                  role === "front" &&
                  phase !== "pending"
                }
                reduceMotion={reduceMotion}
                onPaintReady={
                  role === "front"
                    ? (ready) => {
                        setFrontPaintReady(ready);
                      }
                    : undefined
                }
              />
            ) : (
              <EmptyFallback />
            )}
            {showDuoFrontPaintLoader ? (
              <DuoFrontPaintLoader show reduceMotion={reduceMotion} />
            ) : null}
            {showMinePending ? (
              <div
                className="absolute inset-0 z-[3] flex items-center justify-center bg-[var(--surface-2)]/45"
                data-people-mine-photo-pending="true"
                aria-hidden
              >
                <span className="h-6 w-6 animate-spin rounded-full border-2 border-[var(--border)] border-t-[var(--text)]/70" />
              </div>
            ) : null}
          </div>
        );
      })}

      {/* Fixed identity over front rectangle — outside moving cards */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 z-[10] h-full w-full overflow-hidden"
        style={{
          borderRadius: mediaRadius,
          transform: `translate(-50%, -50%) rotate(${PEOPLE_DUO_FRONT_ROTATE_DEG}deg)`,
        }}
        data-people-duo-photo-frame="true"
        data-people-mine-identity-plate="true"
      >
        {paintDuoIdentityOverlay(
          identityOverlay,
          mineStackPose === "duoModern"
            ? !avatarDisplayUrl(photos[displayedIndex] ?? "") ||
              mineFailedPhotos.has(displayedIndex)
              ? "flat"
              : "photo"
            : null
        )}
        {/* Feed: interactive while mounted; Duo carousel still gates on isCurrent. */}
        {!feedDiscoverCompact ? (
          <button
            ref={isCurrent || feedLayout ? fullscreenBtnRef : undefined}
            type="button"
            data-people-mine-fullscreen-hit={
              isCurrent || feedLayout ? "true" : undefined
            }
            data-people-mine-identity-hit={
              isCurrent || feedLayout ? "true" : undefined
            }
            aria-label="View full screen"
            aria-hidden={isCurrent || feedLayout ? undefined : true}
            tabIndex={isCurrent || feedLayout ? 0 : -1}
            disabled={!fullscreenCanActivate}
            className={[
              "absolute top-1 right-1 z-[12] flex h-11 w-11 items-center justify-center touch-manipulation",
              "disabled:opacity-100",
              isCurrent || feedLayout
                ? "pointer-events-auto"
                : "pointer-events-none",
            ].join(" ")}
            onPointerDown={
              isCurrent || feedLayout ? isolateFullscreenPointer : undefined
            }
            onPointerUp={
              isCurrent || feedLayout ? isolateFullscreenPointer : undefined
            }
            onPointerCancel={
              isCurrent || feedLayout ? isolateFullscreenPointer : undefined
            }
            onClick={
              isCurrent || feedLayout
                ? (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openGallery();
                  }
                : undefined
            }
          >
            <span
              className={
                feedLayout
                  ? "flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/28 text-white/85 opacity-70"
                  : "flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-black/45 text-white shadow-sm backdrop-blur-md"
              }
              aria-hidden
            >
              <PiArrowsOut className={feedLayout ? "h-3.5 w-3.5" : "h-4 w-4"} />
            </span>
          </button>
        ) : null}
      </div>

      {/*
        Feed Discover: bottom-center dots above the identity plate (z-10).
        Duo/Mine carousel: keep subtle top bars while current.
      */}
      {feedLayout && photoCount > 1 ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-2.5 z-[12] flex justify-center"
          aria-hidden
          data-people-photo-indicators="true"
          data-people-photo-indicators-placement="bottom"
        >
          <div className="flex items-center gap-1.5 rounded-full bg-black/35 px-2 py-1 backdrop-blur-[2px] app-light:bg-black/28">
            {photos.map((photo, i) => (
              <span
                key={`${photo}-${i}`}
                className={[
                  "h-1.5 w-1.5 rounded-full ring-1 ring-black/25",
                  i === displayedIndex
                    ? "bg-white shadow-sm"
                    : "bg-white/45",
                ].join(" ")}
                data-people-photo-indicator-active={
                  i === displayedIndex ? "true" : "false"
                }
              />
            ))}
          </div>
        </div>
      ) : isCurrent && photoCount > 1 && !hideMinePhotoIndicators ? (
        <div
          className="pointer-events-none absolute inset-x-3 top-2.5 z-[12] flex gap-1"
          aria-hidden
          data-people-photo-indicators="true"
          data-people-photo-indicators-placement="top"
        >
          {photos.map((photo, i) => (
            <span
              key={`${photo}-${i}`}
              className={`h-[3px] flex-1 rounded-full ${
                i === safeIndex ? "bg-white/95" : "bg-white/35"
              }`}
            />
          ))}
        </div>
      ) : null}

      <MediaGalleryLightbox
        images={photos}
        open={galleryOpen}
        activeIndex={safeIndex}
        onActiveIndexChange={onGalleryIndexChange}
        onClose={closeGallery}
      />
    </div>
  );
}

function interactiveAriaLabel(
  base: unknown,
  displayedIndex: number,
  photoCount: number
): string | undefined {
  if (photoCount <= 1) {
    return typeof base === "string" ? base : undefined;
  }
  return `Show next photo, ${displayedIndex + 1} of ${photoCount}`;
}

/* -------------------------------------------------------------------------- */
/* Discover / non-Mine legacy face crossfade                                  */
/* -------------------------------------------------------------------------- */

function DiscoverLegacyMedia({
  resolved,
  photos,
  photoCount,
  safeIndex,
  withPhoto,
  isCurrent,
  peekDirection,
  identityOverlay,
  feedLayout = false,
  feedDiscoverCompact = false,
  feedEchoPreset = null,
  mineEchoPreset = null,
  onFeedCharacterFallback,
  mediaRadius = PEOPLE_DUO_FRONT_RADIUS,
  duoModernPaintGate = false,
  atmosphereIdentityKey = "",
  onMineAtmosphereChange,
  ...shellProps
}: {
  source: ProfileIdentityMediaSource;
  resolved: ReturnType<typeof resolveProfileIdentityMedia>;
  photos: string[];
  photoCount: number;
  safeIndex: number;
  withPhoto: boolean;
  isCurrent: boolean;
  peekDirection: PeopleDuoPeekDirection;
  identityOverlay?: ReactNode;
  feedLayout?: boolean;
  feedDiscoverCompact?: boolean;
  feedEchoPreset?: string | null;
  mineEchoPreset?: string | null;
  onFeedCharacterFallback?: (failedPath: string | null) => void;
  mediaRadius?: string;
  duoModernPaintGate?: boolean;
  atmosphereIdentityKey?: string;
  onMineAtmosphereChange?: (report: PeopleMineAtmosphereReport) => void;
} & Record<string, unknown>) {
  const reduceMotion = prefersPeopleMotionReduce();
  const [displayIndex, setDisplayIndex] = useState(safeIndex);
  const [frontMotion, setFrontMotion] = useState<"idle" | "out" | "in">("idle");
  /** Feed: image URL failed → compact Echo (do not show giant initials). */
  const [feedLegacyFailed, setFeedLegacyFailed] = useState(false);
  const [legacyFacePaintReady, setLegacyFacePaintReady] = useState(false);
  const [mineLegacyFailed, setMineLegacyFailed] = useState(false);
  useEffect(() => {
    setFeedLegacyFailed(false);
    setMineLegacyFailed(false);
    setLegacyFacePaintReady(false);
    // Keep original reset inputs only — do not reset on identity/gate churn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved.primaryPhoto, resolved.kind, resolved.echoPreset, safeIndex]);

  const feedEchoOrEmpty = (preset: string | null | undefined) =>
    feedLayout ? (
      <FeedEchoCompact
        preset={preset ?? "preset:echo-owl-1"}
        discoverCompact={feedDiscoverCompact}
      />
    ) : duoModernPaintGate && (preset || mineEchoPreset) ? (
      <FeedEchoCompact
        preset={preset ?? mineEchoPreset ?? "preset:echo-owl-1"}
        discoverCompact={false}
        paintGate
        showLoader={isCurrent}
        reduceMotion={reduceMotion}
        onPaintReady={setLegacyFacePaintReady}
      />
    ) : (
      <EmptyFallback />
    );

  useEffect(() => {
    if (!onMineAtmosphereChange || !isCurrent) return;
    const report = (path: string | null, ready: boolean) => {
      onMineAtmosphereChange({
        identityKey: atmosphereIdentityKey,
        path,
        ready,
      });
    };
    if (resolved.kind === "echo" && resolved.echoPreset) {
      const src = avatarDisplayUrl(resolved.echoPreset);
      if (!src) {
        report(null, true);
        return;
      }
      report(
        legacyFacePaintReady ? resolved.echoPreset : null,
        legacyFacePaintReady
      );
      return;
    }
    if (resolved.kind === "legacy-photo" && resolved.primaryPhoto) {
      if (mineLegacyFailed) {
        report(
          mineEchoPreset,
          mineEchoPreset ? legacyFacePaintReady : true
        );
        return;
      }
      report(
        legacyFacePaintReady ? resolved.primaryPhoto : null,
        legacyFacePaintReady
      );
      return;
    }
    report(null, true);
  }, [
    atmosphereIdentityKey,
    duoModernPaintGate,
    isCurrent,
    legacyFacePaintReady,
    mineEchoPreset,
    mineLegacyFailed,
    onMineAtmosphereChange,
    resolved.echoPreset,
    resolved.kind,
    resolved.primaryPhoto,
  ]);

  useEffect(() => {
    if (photoCount <= 1 || reduceMotion) {
      setDisplayIndex(safeIndex);
      setFrontMotion("idle");
      return;
    }
    if (safeIndex === displayIndex) return;
    setFrontMotion("out");
    let settleTimer = 0;
    const outTimer = window.setTimeout(() => {
      setDisplayIndex(safeIndex);
      setFrontMotion("in");
      settleTimer = window.setTimeout(
        () => setFrontMotion("idle"),
        PEOPLE_PHOTO_CROSSFADE_MS
      );
    }, PEOPLE_PHOTO_CROSSFADE_MS / 2);
    return () => {
      window.clearTimeout(outTimer);
      if (settleTimer) window.clearTimeout(settleTimer);
    };
  }, [safeIndex, photoCount, reduceMotion, displayIndex]);

  const peeks = peoplePhotoStackPeeks(photoCount, isCurrent && withPhoto);

  const frontRadiusStyle = {
    borderRadius: mediaRadius,
    border: feedLayout
      ? "none"
      : `1px solid ${PEOPLE_DUO_PHOTO_BORDER_FRONT_CSS}`,
  } as const;
  const rearRadiusStyle = {
    borderRadius: PEOPLE_DUO_REAR_RADIUS,
    border: `1px solid ${PEOPLE_DUO_PHOTO_BORDER_REAR_CSS}`,
  } as const;

  const faceTransition = reduceMotion
    ? undefined
    : `opacity ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}, transform ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}`;

  const legacyShowsPhoto =
    resolved.kind === "legacy-photo" &&
    Boolean(resolved.primaryPhoto && avatarDisplayUrl(resolved.primaryPhoto)) &&
    !(feedLayout && feedLegacyFailed) &&
    !mineLegacyFailed;
  const duoScrim: DuoPortraitScrim | null = !duoModernPaintGate
    ? null
    : resolved.kind === "photos" || legacyShowsPhoto
      ? "photo"
      : "flat";
  const paintedIdentity = paintDuoIdentityOverlay(identityOverlay, duoScrim);

  let stack: ReactNode;

  if (!withPhoto) {
    stack = (
      <div
        className="absolute left-1/2 top-1/2 z-[2] h-full w-full -translate-x-1/2 -translate-y-1/2 overflow-hidden bg-[var(--surface-2)] shadow-[0_10px_28px_rgba(0,0,0,0.22)]"
        style={frontRadiusStyle}
        aria-hidden
      />
    );
  } else if (resolved.kind === "photos" && photoCount > 0) {
    const frontPath = photos[displayIndex] ?? photos[safeIndex];
    const frontSrc = frontPath ? avatarDisplayUrl(frontPath) : undefined;

    const rearPaths: string[] = [];
    for (let i = 1; i < photoCount && rearPaths.length < peeks.length; i += 1) {
      const p = photos[(displayIndex + i) % photoCount];
      if (p) rearPaths.push(p);
    }

    const faceOpacity =
      reduceMotion || frontMotion === "idle"
        ? 1
        : frontMotion === "out"
          ? 0.55
          : 1;
    const faceTransform =
      reduceMotion || frontMotion === "idle"
        ? FACE_SETTLED
        : frontMotion === "out"
          ? FACE_OUT_TO
          : FACE_IN_FROM;

    stack = (
      <>
        {!feedLayout
          ? peeks.map((peek, i) => {
              const path = rearPaths[i];
              if (!path) return null;
              const src = avatarDisplayUrl(path);
              if (!src) return null;
              return (
                <div
                  key={`peek-${path}-${peek.side}-${peek.depth}`}
                  className="pointer-events-none absolute left-1/2 top-1/2 z-[1] h-full w-full overflow-hidden bg-[var(--surface-2)] shadow-[0_6px_18px_rgba(0,0,0,0.16)]"
                  style={{
                    ...rearRadiusStyle,
                    zIndex: peek.zIndex,
                    opacity: PEOPLE_DUO_REAR_OPACITY,
                    transformOrigin: peopleDuoPeekTransformOrigin(peekDirection),
                    transform: peopleDuoPhotoPeekTransform(
                      peek.side,
                      peek.depth,
                      peekDirection
                    ),
                    transition: reduceMotion
                      ? undefined
                      : `transform ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}, opacity ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}`,
                  }}
                  aria-hidden
                >
                  <img
                    src={src}
                    alt=""
                    className="pointer-events-none h-full w-full object-cover object-center"
                    draggable={false}
                    loading="lazy"
                    decoding="async"
                  />
                </div>
              );
            })
          : null}
        <div
          className={[
            "absolute left-1/2 top-1/2 z-[2] h-full w-full overflow-hidden bg-[var(--surface-2)]",
            feedLayout ? "" : "shadow-[0_10px_28px_rgba(0,0,0,0.24)]",
          ].join(" ")}
          style={{
            ...frontRadiusStyle,
            transform: `translate(-50%, -50%) rotate(${PEOPLE_DUO_FRONT_ROTATE_DEG}deg)`,
          }}
          data-people-duo-photo-frame="true"
          data-people-feed-single-frame={feedLayout ? "true" : undefined}
        >
          <div
            className="absolute inset-0"
            style={{
              opacity: faceOpacity,
              transform: faceTransform,
              transition: faceTransition,
            }}
          >
            {frontSrc && !(feedLayout && feedLegacyFailed) ? (
              <img
                src={frontSrc}
                alt=""
                className="pointer-events-none h-full w-full object-cover object-center"
                draggable={false}
                loading={isCurrent ? "eager" : "lazy"}
                decoding="async"
                fetchPriority={isCurrent ? "high" : "auto"}
                onError={() => {
                  if (feedLayout) {
                    setFeedLegacyFailed(true);
                    if (resolved.primaryPhoto) {
                      onFeedCharacterFallback?.(resolved.primaryPhoto);
                    }
                  }
                }}
              />
            ) : (
              feedEchoOrEmpty(feedEchoPreset)
            )}
          </div>
          {paintedIdentity}
        </div>
      </>
    );
  } else if (resolved.kind === "echo" && resolved.echoPreset) {
    const src = avatarDisplayUrl(resolved.echoPreset);
    const echoShell = feedLayout ? PEOPLE_FEED_ECHO_SHELL_CLASS : PRESET_SHELL;
    stack = (
      <div
        className={[
          "absolute left-1/2 top-1/2 z-[2] flex h-full w-full -translate-x-1/2 -translate-y-1/2 items-center justify-center overflow-hidden bg-[var(--surface)]",
          feedLayout ? "" : "shadow-[0_10px_28px_rgba(0,0,0,0.24)]",
        ].join(" ")}
        style={frontRadiusStyle}
        data-people-duo-photo-frame="true"
        data-people-feed-echo={feedLayout ? "true" : undefined}
      >
        {src ? (
          <div className={echoShell}>
            <img
              src={src}
              alt=""
              className={[
                "pointer-events-none h-[86%] w-[86%] object-contain",
                duoModernPaintGate && !legacyFacePaintReady ? "opacity-0" : "",
              ].join(" ")}
              draggable={false}
              loading={isCurrent ? "eager" : "lazy"}
              decoding="async"
              data-people-duo-echo-paint-ready={
                duoModernPaintGate
                  ? legacyFacePaintReady
                    ? "true"
                    : "false"
                  : undefined
              }
              ref={(node) => {
                if (!duoModernPaintGate || !node) return;
                const ready = isMountedPhotoPaintReady(node);
                setLegacyFacePaintReady((prev) =>
                  prev !== ready ? ready : prev
                );
              }}
              onLoad={() => {
                if (duoModernPaintGate) {
                  setLegacyFacePaintReady((prev) =>
                    prev !== true ? true : prev
                  );
                }
              }}
              onError={() => {
                if (duoModernPaintGate) {
                  setLegacyFacePaintReady((prev) =>
                    prev !== true ? true : prev
                  );
                }
              }}
            />
          </div>
        ) : (
          feedEchoOrEmpty(feedEchoPreset ?? resolved.echoPreset)
        )}
        <DuoFrontPaintLoader
          show={Boolean(
            duoModernPaintGate && isCurrent && src && !legacyFacePaintReady
          )}
          reduceMotion={reduceMotion}
        />
        {paintedIdentity}
      </div>
    );
  } else if (resolved.kind === "legacy-photo" && resolved.primaryPhoto) {
    const src = avatarDisplayUrl(resolved.primaryPhoto);
    const showLegacyImg =
      Boolean(src) &&
      !(feedLayout && feedLegacyFailed) &&
      !mineLegacyFailed;
    stack = (
      <div
        className={[
          "absolute left-1/2 top-1/2 z-[2] h-full w-full -translate-x-1/2 -translate-y-1/2 overflow-hidden bg-[var(--surface-2)]",
          feedLayout ? "" : "shadow-[0_10px_28px_rgba(0,0,0,0.24)]",
        ].join(" ")}
        style={frontRadiusStyle}
        data-people-duo-photo-frame="true"
        data-people-feed-legacy={feedLayout ? "true" : undefined}
      >
        {showLegacyImg ? (
          <img
            src={src}
            alt=""
            className={[
              "pointer-events-none h-full w-full object-cover object-center",
              duoModernPaintGate && !legacyFacePaintReady ? "opacity-0" : "",
            ].join(" ")}
            draggable={false}
            loading={isCurrent ? "eager" : "lazy"}
            decoding="async"
            fetchPriority={isCurrent ? "high" : "auto"}
            data-people-duo-legacy-paint-ready={
              duoModernPaintGate
                ? legacyFacePaintReady
                  ? "true"
                  : "false"
                : undefined
            }
            ref={(node) => {
              if (!duoModernPaintGate || !node) return;
              const ready = isMountedPhotoPaintReady(node);
              setLegacyFacePaintReady((prev) =>
                prev !== ready ? ready : prev
              );
            }}
            onLoad={() => {
              if (duoModernPaintGate) {
                setLegacyFacePaintReady((prev) =>
                  prev !== true ? true : prev
                );
              }
            }}
            onError={() => {
              if (feedLayout) {
                setFeedLegacyFailed(true);
                if (resolved.primaryPhoto) {
                  onFeedCharacterFallback?.(resolved.primaryPhoto);
                }
                return;
              }
              setMineLegacyFailed(true);
              setLegacyFacePaintReady((prev) =>
                prev !== false ? false : prev
              );
            }}
          />
        ) : (
          feedEchoOrEmpty(feedEchoPreset ?? mineEchoPreset)
        )}
        <DuoFrontPaintLoader
          show={Boolean(
            duoModernPaintGate &&
              isCurrent &&
              showLegacyImg &&
              !legacyFacePaintReady
          )}
          reduceMotion={reduceMotion}
        />
        {paintedIdentity}
      </div>
    );
  } else {
    stack = (
      <div
        className={[
          "absolute left-1/2 top-1/2 z-[2] h-full w-full -translate-x-1/2 -translate-y-1/2 overflow-hidden bg-[var(--surface)]",
          feedLayout ? "" : "shadow-[0_10px_28px_rgba(0,0,0,0.24)]",
        ].join(" ")}
        style={frontRadiusStyle}
        data-people-duo-photo-frame="true"
        data-people-feed-echo={feedLayout ? "true" : undefined}
      >
        {feedEchoOrEmpty(feedEchoPreset)}
        {paintedIdentity}
      </div>
    );
  }

  return (
    <div {...shellProps}>
      {stack}
      {feedLayout && withPhoto && photoCount > 1 ? (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-2.5 z-[12] flex justify-center"
          aria-hidden
          data-people-photo-indicators="true"
          data-people-photo-indicators-placement="bottom"
        >
          <div className="flex items-center gap-1.5 rounded-full bg-black/35 px-2 py-1 backdrop-blur-[2px]">
            {photos.map((photo, i) => (
              <span
                key={`${photo}-${i}`}
                className={[
                  "h-1.5 w-1.5 rounded-full ring-1 ring-black/25",
                  i === safeIndex ? "bg-white shadow-sm" : "bg-white/45",
                ].join(" ")}
              />
            ))}
          </div>
        </div>
      ) : isCurrent && withPhoto && photoCount > 1 ? (
        <div
          className="pointer-events-none absolute inset-x-3 top-2.5 z-[12] flex gap-1"
          aria-hidden
          data-people-photo-indicators="true"
          data-people-photo-indicators-placement="top"
        >
          {photos.map((photo, i) => (
            <span
              key={`${photo}-${i}`}
              className={`h-[3px] flex-1 rounded-full ${
                i === safeIndex ? "bg-white/95" : "bg-white/35"
              }`}
              style={{
                transition: reduceMotion
                  ? undefined
                  : `opacity ${PEOPLE_PHOTO_CROSSFADE_MS}ms ${PEOPLE_PHOTO_CROSSFADE_EASE}`,
              }}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

function EmptyFallback() {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--surface-2)]">
      <div
        className="h-[38%] max-h-[9rem] w-[38%] max-w-[9rem] rounded-full bg-[var(--surface)] ring-1 ring-[var(--border)]/40"
        data-people-candidate-media-empty="true"
        aria-hidden
      />
    </div>
  );
}

/** Feed-only compact Echo — never enlarges initials into a portrait. */
function FeedEchoCompact({
  preset,
  discoverCompact = false,
  paintGate = false,
  showLoader = false,
  reduceMotion = false,
  onPaintReady,
}: {
  preset: string;
  discoverCompact?: boolean;
  paintGate?: boolean;
  showLoader?: boolean;
  reduceMotion?: boolean;
  onPaintReady?: (ready: boolean) => void;
}) {
  const src = avatarDisplayUrl(preset);
  const shellClass = PEOPLE_FEED_ECHO_SHELL_CLASS;
  const [paintReady, setPaintReady] = useState(!paintGate);
  const paintReadyRef = useRef(paintReady);
  paintReadyRef.current = paintReady;
  const onPaintReadyRef = useRef(onPaintReady);
  onPaintReadyRef.current = onPaintReady;
  useEffect(() => {
    if (!paintGate) {
      setPaintReady(true);
      onPaintReadyRef.current?.(true);
      return;
    }
    if (!src) {
      setPaintReady(true);
      onPaintReadyRef.current?.(true);
      return;
    }
    setPaintReady(false);
    onPaintReadyRef.current?.(false);
  }, [paintGate, preset, src]);

  const commitReady = (ready: boolean) => {
    const prev = paintReadyRef.current;
    const applied = prev !== ready;
    if (!applied) return;
    paintReadyRef.current = ready;
    setPaintReady(ready);
    onPaintReadyRef.current?.(ready);
  };

  return (
    <div
      className={
        discoverCompact
          ? "flex h-full w-full items-center justify-center bg-transparent"
          : "absolute inset-0 flex items-center justify-center bg-[var(--surface)]"
      }
      data-people-feed-echo-fallback="true"
      data-people-discover-echo-compact={discoverCompact ? "true" : undefined}
    >
      {src ? (
        <div className={shellClass}>
          <img
            src={src}
            alt=""
            className={[
              "pointer-events-none h-[86%] w-[86%] object-contain",
              paintGate && !paintReady ? "opacity-0" : "",
            ].join(" ")}
            draggable={false}
            decoding="async"
            data-people-duo-echo-paint-ready={
              paintGate ? (paintReady ? "true" : "false") : undefined
            }
            ref={(node) => {
              if (!paintGate || !node) return;
              commitReady(isMountedPhotoPaintReady(node));
            }}
            onLoad={() => {
              if (paintGate) commitReady(true);
            }}
            onError={() => {
              if (paintGate) commitReady(true);
            }}
          />
        </div>
      ) : (
        <div className={shellClass} aria-hidden />
      )}
      <DuoFrontPaintLoader
        show={Boolean(paintGate && showLoader && src && !paintReady)}
        reduceMotion={reduceMotion}
      />
    </div>
  );
}
