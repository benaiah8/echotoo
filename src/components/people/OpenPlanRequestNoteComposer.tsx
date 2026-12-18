/**
 * Open Plan “Request to join” note composer — presentation aligned with
 * PeopleCommentComposerOverlay glass + BottomDrawer chrome.
 * Submit / draft / toast lifecycle stay owned by OpenPlanDeckBody.
 */
/* eslint-disable react-refresh/only-export-components -- helpers co-located with sheet */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import BottomDrawer, {
  BOTTOM_DRAWER_CLOSE_UNMOUNT_MS,
} from "../ui/BottomDrawer";
import { glassPeoplePanelClass } from "../../lib/glassActionSheetStyles";
import { SOCIAL_OVERLAY_LAYER } from "../../lib/socialOverlayLayers";
import type { PostScheduleLabelKind } from "../../lib/postScheduleLabel";
import type { ProfileIdentityMediaSource } from "../../lib/profileIdentityMedia";
import {
  OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS,
  useOverlayContentSwipeDismiss,
} from "../../hooks/useOverlayContentSwipeDismiss";
import { subscribeAndroidHardwareBack } from "../../lib/androidPostDetailModalBack";
import { blurActiveEditableFirst } from "../../lib/blurActiveEditableFirst";
import {
  notifyOpenPlanRequestNoteComposerClosed,
  notifyOpenPlanRequestNoteComposerOpened,
} from "../../lib/people/openPlanRequestNoteComposerBackGuard";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";
import PeopleComposerContextCard from "./PeopleComposerContextCard";

/** Same exclusions as Group Up / People comment / PairUp drawers. */
const OPEN_PLAN_REQUEST_CONTENT_SWIPE_EXCLUDE_SELECTOR = [
  "button",
  '[role="button"]',
  "a[href]",
  "input",
  "textarea",
  "select",
  '[contenteditable="true"]',
  "[data-no-overlay-swipe]",
].join(", ");

/** Prefer preventScroll focus so drawer keyboard lift is the only move. */
function focusTextareaWithoutScroll(el: HTMLTextAreaElement): void {
  try {
    el.focus({ preventScroll: true });
  } catch {
    el.focus();
  }
}

export const OPEN_PLAN_REQUEST_NOTE_MAX = 200;

export const OPEN_PLAN_NO_REQUEST_SENT_TOAST = "No request sent";
export const OPEN_PLAN_REQUEST_SENT_TOAST = "Request sent";

export type OpenPlanComposerToastEvent =
  | "cancel"
  | "dismiss"
  | "pending"
  | "accepted"
  | "error"
  | "refresh";

/** One toast at most. Dismiss, refresh, and open do not toast. */
export function emitOpenPlanComposerToast(
  event: OpenPlanComposerToastEvent,
  emit: {
    info: (message: string) => void;
    accepted: (message: string) => void;
    error: (message: string) => void;
  },
  copy: { accepted: string; error: string }
): void {
  if (event === "cancel") {
    emit.info(OPEN_PLAN_NO_REQUEST_SENT_TOAST);
    return;
  }
  if (event === "pending") {
    emit.info(OPEN_PLAN_REQUEST_SENT_TOAST);
    return;
  }
  if (event === "accepted") {
    emit.accepted(copy.accepted);
    return;
  }
  if (event === "error") {
    emit.error(copy.error);
  }
}

/** Presentation snapshot for the context card (no host display_name). */
export type OpenPlanRequestComposerContext = {
  identitySource: ProfileIdentityMediaSource;
  caption: string | null;
  scheduleLabel: string | null;
  scheduleLabelKind: PostScheduleLabelKind | null;
  /** Echo seed — opportunity id; never a restricted creator id. */
  feedNeutralEchoSeed: string;
};

export type OpenPlanRequestComposerState = OpenPlanRequestComposerContext & {
  opportunityId: string;
  draft: string;
};

export type OpenPlanRequestRowGate = {
  opportunity_id: string;
  my_request_status: "pending" | null;
};

export function limitOpenPlanRequestNote(value: string): string {
  return value.slice(0, OPEN_PLAN_REQUEST_NOTE_MAX);
}

export function trimOpenPlanRequestNote(value: string): string {
  return value.trim();
}

/**
 * Same opportunity keeps its draft and refreshes presentation context.
 * A different opportunity starts with an empty draft.
 */
export function openOpenPlanRequestComposer(
  current: OpenPlanRequestComposerState | null,
  opportunityId: string,
  context: OpenPlanRequestComposerContext
): OpenPlanRequestComposerState {
  if (current?.opportunityId === opportunityId) {
    return { ...current, ...context };
  }
  return { opportunityId, draft: "", ...context };
}

export function openPlanHeartIntent(
  status: "pending" | null | undefined
): "withdraw" | "compose" {
  return status === "pending" ? "withdraw" : "compose";
}

export function openPlanRequestComposerStillValid(
  state: OpenPlanRequestComposerState | null,
  rows: readonly OpenPlanRequestRowGate[]
): boolean {
  if (!state) return false;
  const row = rows.find((item) => item.opportunity_id === state.opportunityId);
  return Boolean(row) && row?.my_request_status !== "pending";
}

export function classifyOpenPlanRequestStatus(
  status: string
): "pending" | "accepted" | "refresh" {
  if (status === "pending") return "pending";
  if (status === "accepted") return "accepted";
  return "refresh";
}

export async function runOpenPlanRequestSubmit<T>(input: {
  flight: { current: boolean };
  opportunityId: string;
  draft: string;
  request: (
    opportunityId: string,
    options: { identityVisibleToHost: true; note: string }
  ) => Promise<T>;
  onStart?: () => void;
}): Promise<
  | { status: "skipped" }
  | { status: "ok"; result: T; note: string }
  | { status: "error"; note: string; error: unknown }
> {
  if (input.flight.current) return { status: "skipped" };
  input.flight.current = true;
  const note = trimOpenPlanRequestNote(input.draft);
  input.onStart?.();
  try {
    const result = await input.request(input.opportunityId, {
      identityVisibleToHost: true,
      note,
    });
    return { status: "ok", result, note };
  } catch (error) {
    return { status: "error", note: input.draft, error };
  } finally {
    input.flight.current = false;
  }
}

const NOTE_LINE_PX = 26;
const NOTE_MIN_LINES = 3;
const NOTE_MAX_LINES = 5;
const NOTE_MIN_H = NOTE_LINE_PX * NOTE_MIN_LINES;
const NOTE_MAX_H = NOTE_LINE_PX * NOTE_MAX_LINES;
const NOTE_COUNTER_PAD_BOTTOM_PX = 22;
const NOTE_COUNTER_PAD_RIGHT_PX = 52;

const ACTION_H = "min-h-11 h-11";
const actionBase = [
  "inline-flex min-w-0 flex-1 items-center justify-center",
  "box-border rounded-full border",
  ACTION_H,
  "px-2 text-[13px] font-semibold leading-none tracking-tight",
  "whitespace-nowrap truncate",
  "max-[360px]:px-1.5 sm:px-2.5 sm:text-sm",
].join(" ");

const actionTrayClass = [
  "flex w-full items-center gap-1.5 overflow-visible rounded-full p-1.5",
  "max-[360px]:gap-1 max-[360px]:p-1",
  "bg-[color-mix(in_oklab,var(--surface)_55%,var(--bg))]",
  "backdrop-blur-md",
  "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_42%,black)]",
].join(" ");

type SheetProps = {
  draft: string;
  busy: boolean;
  context: OpenPlanRequestComposerContext;
  onDraftChange: (value: string) => void;
  onCancel: () => void;
  /** Backdrop / X close. Does not use the Cancel toast. */
  onDismiss?: () => void;
  onSubmit: (draft: string) => void;
  /** Swipe exit in progress — block X / Cancel / Send. */
  exitHold?: boolean;
};

/** Two-card glass body — presentation only (no portal). */
export function OpenPlanRequestNoteComposerSheet({
  draft,
  busy,
  context,
  onDraftChange,
  onCancel,
  onDismiss,
  onSubmit,
  exitHold = false,
}: SheetProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const closeBlocked = busy || exitHold;

  const handleDismiss = () => {
    if (closeBlocked) return;
    (onDismiss ?? onCancel)();
  };

  const handleTextareaPointerDown = (
    e: ReactPointerEvent<HTMLTextAreaElement>
  ) => {
    if (closeBlocked) return;
    const el = e.currentTarget;
    if (document.activeElement === el) return;
    e.preventDefault();
    focusTextareaWithoutScroll(el);
  };

  /** Label htmlFor would otherwise focus without preventScroll and pan the viewport. */
  const handleLabelPointerDown = (e: ReactPointerEvent<HTMLLabelElement>) => {
    if (closeBlocked) return;
    const el = textareaRef.current;
    if (!el || el.disabled) return;
    e.preventDefault();
    if (document.activeElement === el) return;
    focusTextareaWithoutScroll(el);
  };

  return (
    <div
      className="mx-auto flex w-full max-w-lg flex-col gap-2 pb-1 min-[320px]:w-full"
      data-open-plan-request-composer="true"
      role="dialog"
      aria-modal="true"
      aria-labelledby="open-plan-request-note-title"
    >
      <h2 id="open-plan-request-note-title" className="sr-only">
        {peopleUiCopy.openPlanRequestTitle}
      </h2>

      <PeopleComposerContextCard
        identitySource={context.identitySource}
        displayName={peopleUiCopy.openPlanIncomingLabel}
        caption={context.caption}
        scheduleLabel={context.scheduleLabel}
        scheduleLabelKind={context.scheduleLabelKind}
        feedNeutralEchoSeed={context.feedNeutralEchoSeed}
        onClose={handleDismiss}
        closeDisabled={closeBlocked}
        closeDataAttribute="data-open-plan-request-note-dismiss"
      />

      <div
        className={glassPeoplePanelClass}
        data-open-plan-request-note-sheet="true"
        data-open-plan-request-note-compose="true"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="flex flex-col gap-1.5 px-3 pb-3 pt-3 sm:px-4">
          <label
            className="block text-[12px] font-medium text-[var(--text)]/70"
            htmlFor="open-plan-request-note-input"
            onPointerDown={handleLabelPointerDown}
          >
            {peopleUiCopy.openPlanRequestNoteLabel}
          </label>

          <div
            className="relative w-full"
            data-open-plan-request-note-textarea-wrap="true"
          >
            <textarea
              ref={textareaRef}
              id="open-plan-request-note-input"
              value={draft}
              maxLength={OPEN_PLAN_REQUEST_NOTE_MAX}
              rows={NOTE_MIN_LINES}
              disabled={closeBlocked}
              placeholder={peopleUiCopy.openPlanRequestNotePlaceholder}
              onChange={(event) =>
                onDraftChange(limitOpenPlanRequestNote(event.target.value))
              }
              onPointerDown={handleTextareaPointerDown}
              className={[
                "w-full resize-none rounded-xl border border-[var(--border)]/45",
                "bg-[color-mix(in_oklab,var(--surface)_72%,transparent)]",
                "px-3 py-2.5 text-base leading-relaxed text-[var(--text)]",
                "outline-none ring-0 placeholder:text-[var(--text)]/42",
                "focus:border-[var(--brand)]/45",
                "overscroll-contain touch-pan-y",
              ].join(" ")}
              style={{
                minHeight: NOTE_MIN_H,
                maxHeight: NOTE_MAX_H,
                paddingBottom: NOTE_COUNTER_PAD_BOTTOM_PX,
                paddingRight: NOTE_COUNTER_PAD_RIGHT_PX,
              }}
              data-open-plan-request-note-input="true"
              aria-label={peopleUiCopy.openPlanRequestNoteLabel}
            />
            <span
              className={[
                "pointer-events-none absolute bottom-2.5 right-3",
                "text-[10px] tabular-nums leading-none",
                "text-[var(--text)]/38",
                "app-dark:text-[var(--text)]/42",
              ].join(" ")}
              data-open-plan-request-note-count="true"
              aria-hidden
            >
              {draft.length}/{OPEN_PLAN_REQUEST_NOTE_MAX}
            </span>
          </div>

          <div
            className={actionTrayClass}
            data-open-plan-request-note-action-tray="true"
            data-no-overlay-swipe
          >
            <button
              type="button"
              onClick={() => {
                if (exitHold) return;
                onCancel();
              }}
              disabled={closeBlocked}
              data-open-plan-request-note-cancel="true"
              className={[
                actionBase,
                "border-[var(--border)]/50",
                "bg-[color-mix(in_oklab,var(--surface)_50%,transparent)]",
                "text-[var(--text)]",
                "app-dark:bg-[color-mix(in_oklab,white_8%,transparent)]",
                "disabled:opacity-40",
              ].join(" ")}
            >
              <span className="truncate">{peopleUiCopy.noteSheetCancel}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (exitHold) return;
                onSubmit(draft);
              }}
              disabled={closeBlocked}
              className={[
                actionBase,
                "border-transparent",
                "bg-[var(--brand)] text-[var(--brand-ink)]",
                "shadow-[0_2px_6px_rgba(0,0,0,0.14)]",
                "disabled:opacity-40",
              ].join(" ")}
              data-open-plan-request-note-send="true"
              aria-busy={busy || undefined}
            >
              <span className="truncate">
                {busy
                  ? peopleUiCopy.openPlanRequestSending
                  : peopleUiCopy.openPlanRequestSend}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function OpenPlanRequestNoteComposer({
  open,
  ...sheet
}: SheetProps & { open: boolean }) {
  const [swipeExitHold, setSwipeExitHold] = useState(false);
  const swipeExitGenerationRef = useRef(0);
  const swipeExitCloseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const swipeExitLingerTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const swipeExitResetTokenRef = useRef<string | null>(null);
  const dismissQuietRef = useRef(() => {});
  dismissQuietRef.current = () => {
    (sheet.onDismiss ?? sheet.onCancel)();
  };

  const clearSwipeExitTimers = useCallback(() => {
    if (swipeExitCloseTimerRef.current) {
      clearTimeout(swipeExitCloseTimerRef.current);
      swipeExitCloseTimerRef.current = null;
    }
    if (swipeExitLingerTimerRef.current) {
      clearTimeout(swipeExitLingerTimerRef.current);
      swipeExitLingerTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (open) return;
    swipeExitGenerationRef.current += 1;
    clearSwipeExitTimers();
    swipeExitResetTokenRef.current = null;
    setSwipeExitHold(false);
  }, [open, clearSwipeExitTimers]);

  useEffect(() => {
    return () => {
      swipeExitGenerationRef.current += 1;
      clearSwipeExitTimers();
    };
  }, [clearSwipeExitTimers]);

  /** Own People Back while open or during swipe exit-hold (same-event suppress). */
  const ownsHardwareBack = open || swipeExitHold;

  useEffect(() => {
    if (!ownsHardwareBack) return;
    notifyOpenPlanRequestNoteComposerOpened();
    return () => {
      notifyOpenPlanRequestNoteComposerClosed();
    };
  }, [ownsHardwareBack]);

  useEffect(() => {
    if (!ownsHardwareBack) return;
    return subscribeAndroidHardwareBack(() => {
      if (sheet.busy || swipeExitHold) return;
      if (blurActiveEditableFirst()) return;
      dismissQuietRef.current();
    });
  }, [ownsHardwareBack, sheet.busy, swipeExitHold]);

  const swipeBlocked = sheet.busy || swipeExitHold;

  const handleSwipeCommit = useCallback(() => {
    if (sheet.busy) return;
    if (swipeExitHold) return;
    const generation = swipeExitGenerationRef.current + 1;
    swipeExitGenerationRef.current = generation;
    swipeExitResetTokenRef.current = sheet.context.feedNeutralEchoSeed || "none";
    setSwipeExitHold(true);
    clearSwipeExitTimers();
    swipeExitCloseTimerRef.current = setTimeout(() => {
      swipeExitCloseTimerRef.current = null;
      if (swipeExitGenerationRef.current !== generation) return;
      // Quiet dismiss — uses onDismiss when present (no Cancel toast).
      dismissQuietRef.current();
      swipeExitLingerTimerRef.current = setTimeout(() => {
        swipeExitLingerTimerRef.current = null;
        if (swipeExitGenerationRef.current !== generation) return;
        swipeExitResetTokenRef.current = null;
        setSwipeExitHold(false);
      }, BOTTOM_DRAWER_CLOSE_UNMOUNT_MS);
    }, OVERLAY_CONTENT_SWIPE_COMMIT_EXIT_MS);
  }, [
    clearSwipeExitTimers,
    sheet.busy,
    sheet.context.feedNeutralEchoSeed,
    swipeExitHold,
  ]);

  const swipeHookActive = open || swipeExitHold;
  const swipeResetToken = swipeExitHold
    ? swipeExitResetTokenRef.current
    : sheet.context.feedNeutralEchoSeed || null;

  const {
    panelSwipeProps,
    contentSwipeMotionStyle,
    isContentSwipeVisualActive,
  } = useOverlayContentSwipeDismiss({
    active: swipeHookActive,
    engageSwipe: open && !swipeBlocked,
    gestureDisabled: swipeBlocked,
    startZoneMaxXVw: 1,
    startZoneMaxPx: 10000,
    leftInsetPx: 0,
    excludeSelector: OPEN_PLAN_REQUEST_CONTENT_SWIPE_EXCLUDE_SELECTOR,
    allowButtonTargets: false,
    commitThresholdPx: 48,
    horizontalLockPx: 12,
    onSwipeCommit: handleSwipeCommit,
    resetToken: swipeResetToken,
  });

  const overlaySwipeStyle: CSSProperties = {
    touchAction: "pan-y",
    ...(isContentSwipeVisualActive
      ? { userSelect: "none", WebkitUserSelect: "none" }
      : {}),
    ...(contentSwipeMotionStyle ?? {}),
  };

  const onOverlayPointerDownCapture = (
    e: ReactPointerEvent<HTMLDivElement>
  ) => {
    panelSwipeProps.onPointerDownCapture(e);
  };

  const handleDrawerClose = () => {
    if (swipeExitHold || sheet.busy) return;
    (sheet.onDismiss ?? sheet.onCancel)();
  };

  return (
    <BottomDrawer
      open={open}
      onClose={handleDrawerClose}
      overlayStyle={overlaySwipeStyle}
      onOverlayPointerDownCapture={onOverlayPointerDownCapture}
      shrinkSheetToContent
      bodyScrollable
      liftWithKeyboard
      maxHeight="88vh"
      portalClassName={SOCIAL_OVERLAY_LAYER.browseOrNote}
      transparentSheet
      contentClassName="px-3 pt-1 sm:px-4"
      showCloseButton={false}
    >
      <OpenPlanRequestNoteComposerSheet {...sheet} exitHold={swipeExitHold} />
    </BottomDrawer>
  );
}
