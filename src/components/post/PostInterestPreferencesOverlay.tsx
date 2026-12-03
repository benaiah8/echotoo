/**
 * Phase 4E.3 — Compact post-tag interest preference overlay.
 * Local draft only; parent persists via onSave (Phase 4E.5).
 * Does not mutate post.tags or call preference RPCs.
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { PiX } from "react-icons/pi";
import BottomDrawer from "../ui/BottomDrawer";
import { glassPeoplePanelClass } from "../../lib/glassActionSheetStyles";
import { formatHashtagForDisplay } from "../../lib/createFlowLimits";
import type { InterestPreferences } from "../../lib/interestPreferences";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";
import {
  POST_INTEREST_OVERLAY_SUBTITLE,
  POST_INTEREST_OVERLAY_TITLE,
  applyPostInterestActionToDraft,
  cloneInterestPreferencesDraft,
  getPostTagPreferenceState,
  normalizePostInterestTags,
  postInterestDraftDiffersFromBaseline,
  resolveSharedPreferenceButtonPresentation,
  togglePostTagSelection,
  type PostInterestAction,
  type PostInterestTagState,
} from "../../lib/postInterestPreferences";

type Props = {
  open: boolean;
  /** Tags attached to the post (strings, not IDs). */
  postTags: readonly string[] | null | undefined;
  /** Saved preferences at open — cloned into a working draft. */
  savedPreferences: InterestPreferences;
  onClose: () => void;
  /** Full validated working draft. Parent owns RPC persistence. */
  onSave: (prefs: InterestPreferences) => void;
};

const closeBtnClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text)]/60 transition hover:bg-[var(--text)]/8 hover:text-[var(--text)]/90";

const footerBtnClass =
  "flex h-9 min-h-9 flex-1 items-center justify-center rounded-full border border-[var(--border)]/75 bg-[var(--surface)] px-3 text-[12px] font-semibold text-[var(--text)]/80 transition active:scale-[0.99] hover:bg-[var(--text)]/5 disabled:cursor-not-allowed disabled:opacity-45";

const saveBtnClass =
  "flex h-9 min-h-9 flex-1 items-center justify-center rounded-full bg-amber-400/90 px-3 text-[12px] font-semibold text-neutral-900 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45";

/** Recessed Cancel/Save tray — visually separate from preference actions. */
const footerTrayClass =
  "mt-2.5 flex gap-2 rounded-2xl border border-[var(--border)]/55 bg-[color-mix(in_oklab,var(--text)_5%,var(--surface))] p-2 shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--text)_6%,transparent)] app-dark:border-white/12 app-dark:bg-[color-mix(in_oklab,white_6%,transparent)] app-dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]";

function chipClass(
  state: PostInterestTagState,
  selected: boolean
): string {
  const base =
    "inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-full border px-2.5 py-1.5 text-[12px] font-medium leading-none transition active:scale-[0.98]";
  const selectedRing = selected
    ? " ring-2 ring-[var(--text)]/35 ring-offset-1 ring-offset-[var(--surface)] app-dark:ring-white/40"
    : "";

  if (state === "interested") {
    return `${base}${selectedRing} border-emerald-500/55 bg-[color-mix(in_oklab,rgb(16_185_129)_14%,var(--surface))] text-[var(--text)] app-dark:border-emerald-400/50 app-dark:bg-[color-mix(in_oklab,rgb(16_185_129)_22%,transparent)] app-dark:text-white`;
  }
  if (state === "not_interested") {
    return `${base}${selectedRing} border-rose-500/55 bg-[color-mix(in_oklab,rgb(244_63_94)_12%,var(--surface))] text-[var(--text)] app-dark:border-rose-400/50 app-dark:bg-[color-mix(in_oklab,rgb(244_63_94)_20%,transparent)] app-dark:text-white`;
  }
  return `${base}${selectedRing} border-[var(--border)]/70 bg-[var(--surface)] text-[var(--text)]/85 hover:bg-[var(--text)]/6 app-dark:border-white/20`;
}

function stateDotClass(state: PostInterestTagState): string {
  if (state === "interested") {
    return "h-2 w-2 shrink-0 rounded-full bg-emerald-500 app-dark:bg-emerald-400";
  }
  if (state === "not_interested") {
    return "h-2 w-2 shrink-0 rounded-full bg-rose-500 app-dark:bg-rose-400";
  }
  return "h-2 w-2 shrink-0 rounded-full bg-[var(--text)]/25 app-dark:bg-white/30";
}

function actionBtnClass(
  action: PostInterestAction,
  presentation: ReturnType<typeof resolveSharedPreferenceButtonPresentation>
): string {
  const base =
    "flex h-10 min-h-10 flex-1 items-center justify-center rounded-full border px-3 text-[13px] font-semibold transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40";
  const inactive = presentation === "inactive";
  if (inactive) {
    return `${base} border-[var(--border)]/60 bg-[var(--surface)] text-[var(--text)]/45`;
  }
  if (action === "interested") {
    const active = presentation === "interested";
    return active
      ? `${base} border-emerald-500/70 bg-[color-mix(in_oklab,rgb(16_185_129)_22%,var(--surface))] text-emerald-900 app-dark:border-emerald-400/65 app-dark:bg-[color-mix(in_oklab,rgb(16_185_129)_28%,transparent)] app-dark:text-emerald-100`
      : `${base} border-emerald-500/35 bg-[var(--surface)] text-[var(--text)]/80 hover:bg-emerald-500/10 app-dark:border-emerald-400/30`;
  }
  const active = presentation === "not_interested";
  return active
    ? `${base} border-rose-500/70 bg-[color-mix(in_oklab,rgb(244_63_94)_18%,var(--surface))] text-rose-900 app-dark:border-rose-400/65 app-dark:bg-[color-mix(in_oklab,rgb(244_63_94)_26%,transparent)] app-dark:text-rose-100`
    : `${base} border-rose-500/35 bg-[var(--surface)] text-[var(--text)]/80 hover:bg-rose-500/10 app-dark:border-rose-400/30`;
}

export default function PostInterestPreferencesOverlay({
  open,
  postTags,
  savedPreferences,
  onClose,
  onSave,
}: Props) {
  const titleId = useId();
  const [draft, setDraft] = useState<InterestPreferences>(() =>
    cloneInterestPreferencesDraft(savedPreferences)
  );
  const [baseline, setBaseline] = useState<InterestPreferences>(() =>
    cloneInterestPreferencesDraft(savedPreferences)
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);
  /** Sync refs so rapid action taps never apply against a stale draft. */
  const draftRef = useRef(draft);
  const selectedTagsRef = useRef(selectedTags);
  draftRef.current = draft;
  selectedTagsRef.current = selectedTags;

  usePublishedVideoObscuringOverlay(open, "post-interest-preferences");

  useEffect(() => {
    if (!open) {
      setSelectedTags([]);
      setActionError(null);
      return;
    }
    const cloned = cloneInterestPreferencesDraft(savedPreferences);
    setDraft(cloned);
    draftRef.current = cloned;
    setBaseline(cloneInterestPreferencesDraft(savedPreferences));
    setSelectedTags([]);
    selectedTagsRef.current = [];
    setActionError(null);
  }, [open, savedPreferences]);

  const displayTags = useMemo(
    () => normalizePostInterestTags(postTags),
    [postTags]
  );

  const buttonPresentation = useMemo(
    () => resolveSharedPreferenceButtonPresentation(selectedTags, draft),
    [selectedTags, draft]
  );

  const dirty = postInterestDraftDiffersFromBaseline(draft, baseline);
  const actionsDisabled = selectedTags.length === 0;

  const discard = () => {
    setSelectedTags([]);
    selectedTagsRef.current = [];
    setActionError(null);
    const restored = cloneInterestPreferencesDraft(baseline);
    setDraft(restored);
    draftRef.current = restored;
    onClose();
  };

  const toggleTag = (tag: string) => {
    setActionError(null);
    setSelectedTags((prev) => {
      const next = togglePostTagSelection(prev, tag);
      selectedTagsRef.current = next;
      return next;
    });
  };

  const applyAction = (action: PostInterestAction) => {
    const selected = selectedTagsRef.current;
    if (selected.length === 0) return;
    const result = applyPostInterestActionToDraft(
      draftRef.current,
      selected,
      action
    );
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setActionError(null);
    draftRef.current = result.prefs;
    setDraft(result.prefs);
  };

  const handleSave = () => {
    if (!dirty) {
      onClose();
      return;
    }
    // Hand validated draft to parent — no local RPC / no success toast here.
    onSave(cloneInterestPreferencesDraft(draftRef.current));
  };

  if (!open) return null;

  return (
    <BottomDrawer
      open={open}
      onClose={discard}
      transparentSheet
      backdropVariant="strong"
      portalClassName="z-[130]"
      maxHeight="88vh"
      shrinkSheetToContent
      bodyScrollable={false}
      showCloseButton={false}
      contentClassName="px-3 pt-0 pb-0 overflow-hidden overscroll-none"
    >
      <div
        className={[
          glassPeoplePanelClass,
          "mx-auto flex w-full max-w-lg flex-col overflow-x-hidden overscroll-none",
          "max-h-[min(78vh,34rem)]",
        ].join(" ")}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-post-interest-preferences-overlay="true"
        data-post-interest-preferences-ui="4e6"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-start gap-2 px-3 pb-1 pt-3">
          <div className="min-w-0 flex-1">
            <h2
              id={titleId}
              className="text-[15px] font-semibold leading-snug text-[var(--text)]"
            >
              {POST_INTEREST_OVERLAY_TITLE}
            </h2>
            <p className="mt-0.5 text-[12px] leading-snug text-[var(--text)]/55">
              {POST_INTEREST_OVERLAY_SUBTITLE}
            </p>
          </div>
          <button
            type="button"
            className={closeBtnClass}
            aria-label="Close"
            data-post-interest-preferences-close="true"
            onClick={discard}
          >
            <PiX className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div
          className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y px-3 py-2"
          data-post-interest-preferences-tags="true"
        >
          {displayTags.length === 0 ? (
            <p
              className="py-3 text-[13px] text-[var(--text)]/50"
              data-post-interest-preferences-empty="true"
            >
              This post has no discovery tags.
            </p>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {displayTags.map((tag) => {
                const state = getPostTagPreferenceState(tag, draft);
                const selected = selectedTags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    className={chipClass(state, selected)}
                    aria-pressed={selected}
                    data-post-interest-tag={tag}
                    data-post-interest-tag-state={state}
                    data-post-interest-tag-selected={selected ? "true" : "false"}
                    onClick={() => toggleTag(tag)}
                  >
                    <span
                      className={stateDotClass(state)}
                      aria-hidden
                      data-post-interest-tag-indicator={state}
                    />
                    <span className="min-w-0 truncate">
                      {formatHashtagForDisplay(tag)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="shrink-0 px-3 pb-3 pt-1">
          <div
            className="flex gap-2"
            data-post-interest-preferences-actions="true"
          >
            <button
              type="button"
              className={actionBtnClass("interested", buttonPresentation)}
              disabled={actionsDisabled}
              aria-pressed={buttonPresentation === "interested"}
              data-post-interest-action="interested"
              data-post-interest-action-presentation={buttonPresentation}
              onClick={() => applyAction("interested")}
            >
              Interested
            </button>
            <button
              type="button"
              className={actionBtnClass("not_interested", buttonPresentation)}
              disabled={actionsDisabled}
              aria-pressed={buttonPresentation === "not_interested"}
              data-post-interest-action="not_interested"
              data-post-interest-action-presentation={buttonPresentation}
              onClick={() => applyAction("not_interested")}
            >
              Not Interested
            </button>
          </div>

          {actionError ? (
            <p
              className="mt-2 text-[11px] leading-snug text-amber-700/90 app-dark:text-amber-300/90"
              role="alert"
              data-post-interest-preferences-error="true"
            >
              {actionError}
            </p>
          ) : null}

          <div
            className={footerTrayClass}
            data-post-interest-preferences-footer="true"
            data-post-interest-preferences-footer-tray="true"
          >
            <button
              type="button"
              className={footerBtnClass}
              data-post-interest-preferences-cancel="true"
              onClick={discard}
            >
              Cancel
            </button>
            <button
              type="button"
              className={saveBtnClass}
              disabled={!dirty}
              data-post-interest-preferences-save="true"
              onClick={handleSave}
            >
              Save preferences
            </button>
          </div>
        </div>
      </div>
    </BottomDrawer>
  );
}
