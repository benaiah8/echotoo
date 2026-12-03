/**
 * Canonical People candidate presentation — extracted from the approved Mine UI.
 *
 * Mine / Discover / Plans will share this component. Visual geometry, layout,
 * note, identity chrome, and media stack live here exactly as Mine rendered them.
 * Modes supply data/behavior adapters; they must not fork this JSX.
 *
 * Golden master: pixel-equivalent to former PeopleDuoCandidateSlide Mine branch.
 */
import { useLayoutEffect, useRef } from "react";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";
import { shouldResetPeopleDuoSlideScroll } from "../../lib/people/peopleDuoSlideScroll";
import {
  PEOPLE_DUO_STACK_PAD_X,
  PEOPLE_DUO_STACK_PAD_Y,
  PEOPLE_MINE_SOURCE_CHROME_H_PX,
  PEOPLE_MINE_SOURCE_DATE_CAPTION_GAP_PX,
  PEOPLE_MINE_STACK_PAD_Y_TOP,
  PEOPLE_MINE_TOP_GAP_PX,
} from "../../lib/people/peopleCandidateMediaPresentation";
import {
  PEOPLE_BACK_EDGE_INSET_PX,
  PEOPLE_BACK_SIZE_PX,
  peopleDuoModernSlideScrollBottomPad,
} from "../../pages/people/peopleShellLayout";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";
import { peopleSchedulePillClass } from "../../lib/postScheduleLabelStyles";
import PeopleCandidateMedia, {
  type PeopleMineAtmosphereReport,
} from "./PeopleCandidateMedia";
import MinePortraitIdentityOverlay from "./MinePortraitIdentityOverlay";
import MineOpportunityNote from "./MineOpportunityNote";
import PeopleSeePostControl from "./PeopleSeePostControl";
import PeopleDuoOpportunityInfoCard from "./PeopleDuoOpportunityInfoCard";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";
import { peopleDuoModernScrollTopInset } from "../../lib/people/peopleFeedLayout";

/** 16px from right edge; clear Back width + 32px separation. */
const SOURCE_EDGE_INSET_PX = PEOPLE_BACK_EDGE_INSET_PX;
const SOURCE_BACK_CLEARANCE_PX = 32;
const SOURCE_PAD_LEFT_PX =
  PEOPLE_BACK_EDGE_INSET_PX + PEOPLE_BACK_SIZE_PX + SOURCE_BACK_CLEARANCE_PX;
/** Small internal pad so glyph tops sit in Back's upper band (not flush to edge). */
const SOURCE_CAPTION_OPTICAL_PAD_TOP_PX = 2;

const CAPTION_CLASS =
  // leading-tight (1.25): readable multi-line without growing chrome reserve.
  // Light: full --text over the atmosphere top fade; dark keeps soft /82.
  // min-h-0: flex item must shrink to the 3-line chrome slot (min-height:auto would not).
  `line-clamp-3 min-h-0 overflow-hidden w-full max-w-[min(18rem,calc(100%-${SOURCE_PAD_LEFT_PX}px))] text-right text-[13px] leading-tight text-[var(--text)]/82 app-light:text-[var(--text)]`;

/** Clamp lives on the inner span. `block` is omitted: it overrides line-clamp's display and the clamp does not hold. */
const CAPTION_CLAMP_CLASS = "min-h-0 overflow-hidden line-clamp-3";

const DATE_PILL_BASE =
  "inline-flex h-7 max-w-full items-center truncate rounded-full px-2.5 text-[12px] font-semibold leading-none tracking-tight";

/**
 * Date chips — light: opaque frosted bases + dark semantic ink.
 * Dark: prior rail hues. Shared feed/rail tokens unchanged.
 */
function schedulePillClass(kind: PostScheduleLabelKind | null): string {
  return peopleSchedulePillClass(kind, DATE_PILL_BASE);
}

export type PeopleCanonicalCandidatePresentationProps = {
  identitySource: ProfileIdentityMediaSource;
  photoIndex: number;
  onPhotoIndexChange: (index: number) => void;
  isCurrent: boolean;
  withPhoto: boolean;
  /** Source caption (top-right). */
  caption: string | null;
  /** Date / status label. */
  scheduleLabel: string | null;
  scheduleLabelKind?: PostScheduleLabelKind | null;
  /** When set with caption + isCurrent, caption/date are a See-post control. */
  onSeePost?: () => void;
  /** Opportunity / candidate note (floating expandable). */
  note: string | null;
  noteResetKey: string;
  /** Identity chip + floating-note header. */
  displayName: string;
  bio: string | null;
  avatarUrl?: string | null;
  personKey: string;
  /**
   * When false, omit portrait identity overlay (future Plans anonymity).
   * Mine always passes true — exact current treatment.
   */
  identityVisible?: boolean;
  /** Profile affordance; omit when unavailable or anonymity requires it. */
  onOpenProfile?: () => void;
  /** Atmosphere report from current slide media (Mine shell consumes today). */
  onAtmosphereChange?: (report: PeopleMineAtmosphereReport) => void;
  /** Duo/Discover unseen opportunity — brand-accent photo edge. */
  isUnseen?: boolean;
  /** Duo deck modernization — below-photo info, no top source chrome. */
  layoutVariant?: "legacy" | "duoModern";
  postType?: "hangout" | "experience" | null;
};

/**
 * Top-right caption/date → surplus → portrait stack → floating note.
 * Nav wrappers (`data-people-mine-nav-motion` / `nav-portrait`) stay for carousel.
 */
export default function PeopleCanonicalCandidatePresentation({
  identitySource,
  photoIndex,
  onPhotoIndexChange,
  isCurrent,
  withPhoto,
  caption,
  scheduleLabel,
  scheduleLabelKind = null,
  onSeePost,
  note,
  noteResetKey,
  displayName,
  bio,
  avatarUrl = null,
  personKey,
  identityVisible = true,
  onOpenProfile,
  onAtmosphereChange,
  isUnseen = false,
  layoutVariant = "legacy",
  postType = null,
}: PeopleCanonicalCandidatePresentationProps) {
  const isDuoModern = layoutVariant === "duoModern";
  const duoSlideScrollRef = useRef<HTMLDivElement | null>(null);
  const duoSlideWasCurrentRef = useRef(false);
  const duoSlideIdentityKeyRef = useRef(noteResetKey);

  useLayoutEffect(() => {
    if (!isDuoModern) return;
    const becameCurrentOrReplaced = shouldResetPeopleDuoSlideScroll({
      isCurrent,
      wasCurrent: duoSlideWasCurrentRef.current,
      identityKey: noteResetKey,
      prevIdentityKey: duoSlideIdentityKeyRef.current,
    });
    duoSlideWasCurrentRef.current = isCurrent;
    duoSlideIdentityKeyRef.current = noteResetKey;
    if (!becameCurrentOrReplaced) return;
    const scroller = duoSlideScrollRef.current;
    if (scroller) scroller.scrollTop = 0;
  }, [isDuoModern, isCurrent, noteResetKey]);

  const captionText = caption?.trim() || "";
  const dateText = scheduleLabel?.trim() || "";
  const captionInteractive = Boolean(onSeePost && captionText && isCurrent);
  const showSeePost = Boolean(onSeePost);
  const datePillClass = schedulePillClass(scheduleLabelKind ?? null);
  const showIdentity = identityVisible !== false;

  const identityOverlay = showIdentity ? (
    <MinePortraitIdentityOverlay
      name={displayName}
      bio={bio}
      resetKey={`${personKey}:${photoIndex}`}
      interactive={isCurrent}
      onOpenProfile={isCurrent ? onOpenProfile : undefined}
    />
  ) : null;

  const dateRow = (
    <div
      className="relative z-[1] flex max-w-full items-center justify-end gap-1.5"
      data-people-source-date-row="true"
    >
      {showSeePost ? <PeopleSeePostControl onClick={() => onSeePost?.()} /> : null}
      {dateText ? (
        <span className={`${datePillClass} relative`}>{dateText}</span>
      ) : showSeePost ? null : (
        <span className="h-7" aria-hidden />
      )}
    </div>
  );

  /** Visible caption/date at slide top:0 — independent of surplus padTop. */
  const sourceCaption = (
    <div
      className="absolute top-0 right-0 z-[2] flex w-full flex-col items-end justify-start text-right"
      style={{
        paddingTop: SOURCE_CAPTION_OPTICAL_PAD_TOP_PX,
        paddingRight: SOURCE_EDGE_INSET_PX,
        paddingLeft: SOURCE_PAD_LEFT_PX,
        gap: PEOPLE_MINE_SOURCE_DATE_CAPTION_GAP_PX,
      }}
      data-people-duo-source-caption="true"
      data-people-duo-source-surface="mine-top-right"
    >
      {captionInteractive ? (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSeePost?.();
          }}
          className={`${CAPTION_CLASS} relative z-[1] bg-transparent p-0 text-right transition hover:brightness-[1.03] active:scale-[0.99]`}
          aria-label={`${peopleUiCopy.deckSeePost}: ${captionText}`}
          data-people-duo-source-hit="true"
        >
          <span
            className={CAPTION_CLAMP_CLASS}
            data-people-source-caption-clamp="true"
          >
            {captionText}
          </span>
        </button>
      ) : (
        <span
          className={`${CAPTION_CLASS} relative ${captionText ? "" : "min-h-[2.4em]"}`}
          aria-hidden={!captionText}
        >
          <span
            className={CAPTION_CLAMP_CLASS}
            data-people-source-caption-clamp="true"
          >
            {captionText}
          </span>
        </span>
      )}
      {dateRow}
    </div>
  );

  /** Empty layout reserve — portrait Y; top gap as padding (not a spacer). */
  const sourceReserve = (
    <div
      className="relative w-full shrink-0"
      style={{
        minHeight: PEOPLE_MINE_SOURCE_CHROME_H_PX,
        paddingBottom: PEOPLE_MINE_TOP_GAP_PX,
        boxSizing: "content-box",
      }}
      aria-hidden
      data-people-duo-source="true"
      data-people-duo-source-reserve="true"
      data-people-mine-top-gap="true"
    />
  );

  const portrait = (
    <div
      className="relative mx-auto min-h-0 shrink-0 overflow-visible"
      style={{
        width: "var(--people-mine-portrait-w, 100%)",
        height: "var(--people-mine-portrait-h, auto)",
        paddingTop: isDuoModern
          ? "var(--people-duo-stack-pad-y-top, 16px)"
          : PEOPLE_MINE_STACK_PAD_Y_TOP,
        paddingBottom: PEOPLE_DUO_STACK_PAD_Y,
        paddingLeft: PEOPLE_DUO_STACK_PAD_X,
        paddingRight: PEOPLE_DUO_STACK_PAD_X,
        boxSizing: "border-box",
      }}
      data-people-duo-portrait="true"
    >
      {/* Inner: DEV portrait nav writes translate + scale + tilt (incoming + outgoing). */}
      <div
        className="relative z-[1] h-full w-full"
        data-people-mine-nav-portrait="true"
      >
        <PeopleCandidateMedia
          source={identitySource}
          activeIndex={photoIndex}
          onActiveIndexChange={onPhotoIndexChange}
          withPhoto={withPhoto}
          isCurrent={isCurrent}
          enableTapCycle={isCurrent}
          presentation="mine"
          peekDirection="up"
          identityOverlay={identityOverlay}
          tapIdentityKey={`${noteResetKey}:${personKey}`}
          onMineAtmosphereChange={onAtmosphereChange}
          isUnseen={isUnseen}
          hideMinePhotoIndicators={isDuoModern}
          mineStackPose={isDuoModern ? "duoModern" : "mine"}
        />
      </div>
    </div>
  );

  const opportunityNote = (
    <MineOpportunityNote
      note={note}
      resetKey={noteResetKey}
      interactive={isCurrent}
      personDisplayName={displayName}
      personAvatarUrl={showIdentity ? avatarUrl : null}
      personEchoPreset={showIdentity ? identitySource.echo_preset : null}
      personUserId={showIdentity ? personKey : null}
      anonymousIdentity={!showIdentity}
    />
  );

  if (isDuoModern) {
    const noteText = note?.trim() || null;
    return (
      <div
        className="relative box-border flex h-full min-h-0 w-full flex-col overflow-visible"
        data-people-canonical-candidate="true"
        data-people-duo-layout="modern"
      >
        <div
          ref={duoSlideScrollRef}
          className="scroll-hide relative flex min-h-0 w-full flex-1 flex-col overflow-y-auto overflow-x-hidden overscroll-contain touch-pan-y [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          data-people-duo-slide-scroll="true"
          style={{ paddingBottom: peopleDuoModernSlideScrollBottomPad() }}
        >
          <div
            className="w-full shrink-0"
            style={{ height: peopleDuoModernScrollTopInset() }}
            aria-hidden
            data-people-duo-scroll-top-inset="true"
          />
          <div
            className="relative flex w-full flex-col"
            data-people-mine-nav-motion="true"
            data-people-duo-scene="true"
          >
            <div
              className="w-full shrink-0"
              style={{
                height: "var(--people-mine-surplus-pad-top, 0px)",
              }}
              aria-hidden
              data-people-mine-surplus-pad-top="true"
            />
            {portrait}
            <div
              className="mx-auto w-full shrink-0 pb-4 pt-3"
              style={{
                width: "var(--people-mine-frame-w, 100%)",
                maxWidth: "100%",
              }}
              data-people-duo-info-column="true"
            >
              <PeopleDuoOpportunityInfoCard
                postType={postType}
                caption={caption}
                scheduleLabel={scheduleLabel}
                scheduleLabelKind={scheduleLabelKind}
                note={noteText}
                onSeePost={
                  captionInteractive ? () => onSeePost?.() : undefined
                }
              />
            </div>
            <div
              className="w-full shrink-0"
              style={{
                height: "var(--people-mine-surplus-pad-bottom, 0px)",
              }}
              aria-hidden
              data-people-mine-surplus-pad-bottom="true"
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="relative box-border flex h-full w-full flex-col overflow-visible"
      data-people-canonical-candidate="true"
    >
      {/* Outer: identity only (caption/note stay upright). */}
      <div
        className="relative flex h-full w-full flex-col overflow-visible"
        data-people-mine-nav-motion="true"
      >
        {sourceCaption}
        {sourceReserve}
        {/* Extra top surplus after min TOP_GAP — centers portrait+note.
            Floating note never reclaim/reflow this spacer. */}
        <div
          className="w-full shrink-0"
          style={{
            height: "var(--people-mine-surplus-pad-top, 0px)",
          }}
          aria-hidden
          data-people-mine-surplus-pad-top="true"
        />
        {portrait}
        {opportunityNote}
      </div>
    </div>
  );
}
