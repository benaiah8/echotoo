/**
 * Shared People composer context card — presentation only.
 * Used by Duo/Discover comment composer and Open Plan request composer.
 */
/* eslint-disable react-refresh/only-export-components -- schedule pill helper co-located */

import { PiX } from "react-icons/pi";
import { glassPeoplePanelClass } from "../../lib/glassActionSheetStyles";
import { avatarDisplayUrl } from "../../lib/avatarDisplayUrl";
import { isGoogleOAuthProviderPhotoUrl } from "../../lib/people/discoverProfilePhotoSelection";
import {
  resolveProfileIdentityMedia,
  type ProfileIdentityMediaSource,
} from "../../lib/profileIdentityMedia";
import { resolvePeopleFeedEchoPreset } from "../../lib/people/peopleFeedLayout";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";
import { peopleSchedulePillClass } from "../../lib/postScheduleLabelStyles";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";
import PeopleSeePostControl from "./PeopleSeePostControl";

/** Same compact pill chrome as PeopleDuoOpportunityInfoCard date pills. */
const DATE_PILL_BASE =
  "inline-flex h-5 max-w-full items-center truncate rounded-md px-1.5 text-[10px] font-semibold leading-none tracking-tight";

export function peopleComposerSchedulePillClass(
  kind: PostScheduleLabelKind | null | undefined
): string {
  return peopleSchedulePillClass(kind, DATE_PILL_BASE);
}

function ComposerContextAvatar({
  identitySource,
  feedNeutralEchoSeed = null,
}: {
  identitySource: ProfileIdentityMediaSource;
  feedNeutralEchoSeed?: string | null;
}) {
  const resolved = resolveProfileIdentityMedia(identitySource);
  const echoPreset =
    resolvePeopleFeedEchoPreset(
      {
        profile_photos: identitySource.profile_photos,
        echo_preset: identitySource.echo_preset,
        avatar_url: identitySource.avatar_url,
        user_id: identitySource.user_id,
        profile_id: identitySource.profile_id,
      },
      feedNeutralEchoSeed
    ) ?? resolved.echoPreset;

  const realPhotos = resolved.photos.filter(
    (path) => !isGoogleOAuthProviderPhotoUrl(path),
  );
  const legacyPhoto =
    resolved.kind === "legacy-photo" &&
    resolved.primaryPhoto &&
    !isGoogleOAuthProviderPhotoUrl(resolved.primaryPhoto)
      ? resolved.primaryPhoto
      : null;

  let src: string | null = null;
  if (resolved.kind === "photos" && realPhotos[0]) {
    src = avatarDisplayUrl(realPhotos[0]) ?? null;
  } else if (legacyPhoto) {
    src = avatarDisplayUrl(legacyPhoto) ?? null;
  } else if (echoPreset) {
    src = avatarDisplayUrl(echoPreset) ?? null;
  }

  return (
    <div
      className="relative h-10 w-10 shrink-0 overflow-hidden rounded-full bg-[var(--surface-2)] ring-1 ring-[var(--border)]/45"
      aria-hidden
      data-people-composer-context-avatar="true"
      data-people-composer-context-avatar-empty={src ? undefined : "true"}
    >
      {src ? (
        <img
          src={src}
          alt=""
          className="h-full w-full object-cover object-center"
          draggable={false}
          decoding="async"
        />
      ) : (
        <div
          className="h-full w-full rounded-full bg-[var(--surface)]"
          data-people-composer-context-avatar-empty="true"
        />
      )}
    </div>
  );
}

export type PeopleComposerContextCardProps = {
  identitySource: ProfileIdentityMediaSource;
  /** Permitted name, or a privacy-safe anonymous title. */
  displayName: string;
  caption?: string | null;
  scheduleLabel?: string | null;
  scheduleLabelKind?: PostScheduleLabelKind | null;
  /** Open Plan: seed Echo without a person id. */
  feedNeutralEchoSeed?: string | null;
  onClose: () => void;
  closeDisabled?: boolean;
  /**
   * When true, omit the frosted panel chrome (parent already provides it —
   * e.g. Duo sent-mode combined card).
   */
  embedded?: boolean;
  /** Extra data-* attr on the close control (e.g. Open Plan dismiss). */
  closeDataAttribute?: string;
  /**
   * Optional People comment-composer action — opens the original Hangout/
   * Experience post. Omit for Open Plan / Group Up consumers.
   */
  onSeePost?: () => void;
  className?: string;
};

export default function PeopleComposerContextCard({
  identitySource,
  displayName,
  caption = null,
  scheduleLabel = null,
  scheduleLabelKind = null,
  feedNeutralEchoSeed = null,
  onClose,
  closeDisabled = false,
  embedded = false,
  closeDataAttribute,
  onSeePost,
  className,
}: PeopleComposerContextCardProps) {
  const captionText = caption?.trim() || "";
  const dateText = scheduleLabel?.trim() || "";
  const closeExtraAttrs = closeDataAttribute
    ? ({ [closeDataAttribute]: "true" } as Record<string, string>)
    : undefined;

  return (
    <div
      className={[
        embedded ? "w-full" : glassPeoplePanelClass,
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      data-people-composer-context-card="true"
      data-people-comment-composer-context="true"
      data-people-composer-context-embedded={embedded ? "true" : undefined}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="relative"
        data-people-comment-composer-context-header="true"
      >
        <button
          type="button"
          data-people-comment-composer-close-x="true"
          data-people-composer-context-close="true"
          data-no-overlay-swipe
          aria-label={peopleUiCopy.deckCloseLabel}
          disabled={closeDisabled}
          onClick={onClose}
          {...closeExtraAttrs}
          className={[
            "absolute right-0.5 top-0.5 z-[2] inline-flex h-11 w-11 items-center justify-center",
            "rounded-full text-[var(--text)]/55 transition",
            "hover:bg-[color-mix(in_oklab,var(--text)_8%,transparent)]",
            "hover:text-[var(--text)]/80",
            "app-dark:hover:bg-[color-mix(in_oklab,white_10%,transparent)]",
            "disabled:opacity-50",
          ].join(" ")}
        >
          <PiX className="h-5 w-5 shrink-0" strokeWidth={2} aria-hidden />
        </button>

        <div className="flex gap-2.5 px-3 py-3 pr-12 sm:px-4 sm:pr-14">
          <ComposerContextAvatar
            identitySource={identitySource}
            feedNeutralEchoSeed={feedNeutralEchoSeed}
          />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span
                className="truncate text-[14px] font-semibold leading-tight text-[var(--text)]"
                data-people-composer-context-name="true"
              >
                {displayName}
              </span>
              {dateText ? (
                <span
                  className={peopleComposerSchedulePillClass(scheduleLabelKind)}
                  data-people-composer-context-date="true"
                  data-people-composer-context-date-kind={
                    scheduleLabelKind ?? "none"
                  }
                >
                  {dateText}
                </span>
              ) : null}
            </div>
            {captionText ? (
              onSeePost ? (
                <button
                  type="button"
                  className={[
                    "mt-1 w-full text-left line-clamp-2 text-[13px] leading-snug text-[var(--text)]/78",
                    "touch-manipulation transition hover:text-[var(--text)]",
                    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1",
                    "focus-visible:outline-[var(--brand)]",
                  ].join(" ")}
                  data-people-comment-composer-caption="true"
                  data-people-composer-context-caption="true"
                  data-people-composer-context-caption-action="true"
                  data-no-overlay-swipe
                  aria-label={peopleUiCopy.deckSeePost}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSeePost();
                  }}
                >
                  {captionText}
                </button>
              ) : (
                <p
                  className="mt-1 line-clamp-2 text-[13px] leading-snug text-[var(--text)]/78"
                  data-people-comment-composer-caption="true"
                  data-people-composer-context-caption="true"
                >
                  {captionText}
                </p>
              )
            ) : onSeePost ? (
              <div
                className="mt-1"
                data-people-composer-context-see-post="true"
                data-no-overlay-swipe
              >
                <PeopleSeePostControl onClick={onSeePost} />
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
