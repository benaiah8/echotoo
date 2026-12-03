/**
 * Phase 4D.8 — Publish-time tag discovery overlay (slot polish + isolation).
 * Working copy until adaptive primary CTA; dismiss discards.
 * Does not call publish — parent opens the existing Publish ConfirmDialog next.
 */
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { PiInfo, PiMagnifyingGlass, PiPlus, PiX } from "react-icons/pi";
import BottomDrawer from "../ui/BottomDrawer";
import ConfirmDialog from "../ui/ConfirmDialog";
import { glassPeoplePanelClass } from "../../lib/glassActionSheetStyles";
import {
  CREATE_FLOW_HASHTAG_TOKEN_MAX,
  CREATE_POST_TAG_MAX,
  assertCreatePostTagsForPublish,
  canAcceptAnotherCreatePostTag,
  createPostTagsOverLimitMessage,
  formatHashtagForDisplay,
  normalizeHashtagToken,
} from "../../lib/createFlowLimits";
import { HOME_PREFS_BROWSER_LIST_MAX_H } from "../../lib/homeInterestTagCatalog";
import {
  boundedCatalogSourceToHomeAttr,
  formatBoundedTagUseCount,
} from "../../lib/boundedTagCatalog";
import { useBoundedTagCatalogBrowser } from "../../hooks/useBoundedTagCatalogBrowser";
import { decideFiltersHandleDrag } from "../../lib/homeFiltersHandleDrag";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";

type Props = {
  open: boolean;
  isEditMode?: boolean;
  /** Page tags at open — may be >4 on legacy edit. */
  tags: string[];
  /** Edit grandfathering baseline for Phase 4B assert. */
  editBaselineTags?: string[] | null;
  onDismiss: () => void;
  /** Commit working tags, then parent opens Publish ConfirmDialog. */
  onContinueWithTags: (tags: string[]) => void;
  /** Commit empty tags after in-overlay confirm; parent opens Publish ConfirmDialog. */
  onConfirmPublishWithoutTags: () => void;
};

const DISMISS_EXIT_MS = 240;

const INFO_TITLE = "Discovery tags";
const INFO_MESSAGE =
  "Tags help people discover your post. Choose up to four topics that describe it.";

const headerIconBtnClass =
  "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--text)]/60 transition hover:bg-[var(--text)]/8 hover:text-[var(--text)]/90";

/** Yellow primary — used when tags are selected. */
const primaryBtnClass =
  "flex h-10 min-h-10 w-full items-center justify-center rounded-full bg-amber-400/90 px-3 text-[13px] font-semibold text-neutral-900 transition active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45";

/** Muted secondary — Publish/Update without tags (still clickable). */
const mutedPublishBtnClass =
  "flex h-10 min-h-10 w-full items-center justify-center rounded-full border border-[var(--border)] bg-[color-mix(in_oklab,var(--text)_10%,var(--surface))] px-3 text-[13px] font-semibold text-[var(--text)]/72 transition active:scale-[0.99] hover:bg-[color-mix(in_oklab,var(--text)_14%,var(--surface))] app-dark:border-white/18 app-dark:bg-[color-mix(in_oklab,white_11%,transparent)] app-dark:text-white/72 app-dark:hover:bg-[color-mix(in_oklab,white_15%,transparent)]";

const secondaryBtnClass =
  "flex h-10 min-h-10 w-full items-center justify-center rounded-full border border-[var(--border)]/80 bg-[var(--surface)] px-3 text-[13px] font-semibold text-[var(--text)]/85 transition active:scale-[0.99] hover:bg-[var(--text)]/5";

const chipFilledClass =
  "inline-flex h-7 min-h-7 max-w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-full border border-[color-mix(in_oklab,var(--brand)_32%,var(--border))] bg-[color-mix(in_oklab,var(--brand)_9%,var(--surface))] py-0 pl-1 pr-2.5 text-[11px] font-medium leading-none text-[var(--text)] app-dark:border-[color-mix(in_oklab,var(--brand)_38%,white)] app-dark:bg-[color-mix(in_oklab,var(--brand)_26%,rgba(15,15,18,0.92))] app-dark:text-white";

const chipAvailableClass =
  "inline-flex h-7 items-center rounded-full border border-[var(--border)]/65 bg-[var(--surface)] px-2.5 text-[11px] font-medium text-[var(--text)]/85 transition active:scale-[0.98] hover:bg-[var(--text)]/6 disabled:cursor-not-allowed disabled:opacity-40";

const emptySlotClass =
  "flex h-7 min-h-7 items-center justify-start gap-1.5 overflow-hidden rounded-full border border-dashed border-[var(--border)]/60 bg-[color-mix(in_oklab,var(--text)_5%,var(--surface))] pl-1 pr-2.5 shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--text)_8%,transparent)] app-dark:border-white/22 app-dark:bg-[color-mix(in_oklab,white_5%,transparent)] app-dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.28)]";

/** Left-edge slot index — larger, clearer contrast in light/dark. */
const emptySlotNumberClass =
  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-[var(--border)]/70 bg-[color-mix(in_oklab,var(--text)_8%,var(--surface))] text-[11px] font-semibold tabular-nums leading-none text-[var(--text)]/70 app-dark:border-white/28 app-dark:bg-[color-mix(in_oklab,white_12%,transparent)] app-dark:text-white/78";

const slotRemoveBtnClass =
  "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold leading-none text-[var(--text)]/55 transition hover:bg-[var(--text)]/10 hover:text-[var(--text)]/90 app-dark:text-white/60 app-dark:hover:bg-white/12 app-dark:hover:text-white/90";

/**
 * Search shell — subtle amber accent; stronger on focus-within.
 * `w-full min-w-0 max-w-full` + grid `minmax(0,1fr)` let the field shrink inside the
 * drawer; bare `min-w-0` alone was not enough vs input intrinsic min-width on Android.
 */
const searchShellClass =
  "box-border flex h-10 min-h-10 w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded-full border border-amber-400/45 bg-[var(--surface)] px-3 shadow-[0_0_0_1px_color-mix(in_oklab,rgb(251_191_36)_12%,transparent)] transition-[border-color,box-shadow] focus-within:border-amber-400/70 focus-within:shadow-[0_0_0_2px_color-mix(in_oklab,rgb(251_191_36)_22%,transparent)] app-dark:border-amber-300/35 app-dark:bg-[color-mix(in_oklab,var(--surface)_92%,black)] app-dark:focus-within:border-amber-300/55";

/** Search/Add row — grid so Add stays in-flow; stacks under ~340px without clipping. */
const searchActionRowClass =
  "grid w-full min-w-0 max-w-full grid-cols-1 gap-2 min-[340px]:grid-cols-[minmax(0,1fr)_auto]";

const addTagBtnClass =
  "box-border inline-flex h-10 w-full min-w-0 shrink-0 items-center justify-center gap-1 rounded-full border border-[var(--border)]/75 bg-[var(--surface)] px-3 text-[12px] font-semibold text-[var(--text)]/85 transition active:scale-[0.98] disabled:opacity-45 min-[340px]:w-auto";

/** Return-to-search control in Create mode — amber accent. */
const iconSearchBtnClass =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-amber-400/50 bg-[color-mix(in_oklab,rgb(251_191_36)_10%,var(--surface))] text-[var(--text)]/75 transition active:scale-[0.98] hover:bg-[color-mix(in_oklab,rgb(251_191_36)_16%,var(--surface))] app-dark:border-amber-300/40 app-dark:bg-[color-mix(in_oklab,rgb(251_191_36)_14%,transparent)] app-dark:text-white/75";

const createFromSearchBtnClass =
  "inline-flex h-8 min-w-0 max-w-full items-center gap-1 overflow-hidden rounded-full border border-dashed border-[var(--border)]/70 bg-[color-mix(in_oklab,var(--text)_4%,var(--surface))] px-2.5 text-[12px] font-medium text-[var(--text)]/80 transition active:scale-[0.98] hover:bg-[var(--text)]/6 disabled:cursor-not-allowed disabled:opacity-40";

export default function CreateFinalizePublishTagsOverlay({
  open,
  isEditMode = false,
  tags,
  editBaselineTags = null,
  onDismiss,
  onContinueWithTags,
  onConfirmPublishWithoutTags,
}: Props) {
  const titleId = useId();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const createRef = useRef<HTMLInputElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    id: number;
    x: number;
    y: number;
    t: number;
  } | null>(null);

  const [workingTags, setWorkingTags] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [createDraft, setCreateDraft] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [withoutTagsConfirmOpen, setWithoutTagsConfirmOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [listOverflows, setListOverflows] = useState(false);
  const [justAddedTag, setJustAddedTag] = useState<string | null>(null);
  const [translateY, setTranslateY] = useState(0);
  const [dragTransition, setDragTransition] = useState(false);

  /** Pause underlying published video while this overlay is visible. */
  usePublishedVideoObscuringOverlay(open, "create-finalize-publish-tags");

  /**
   * Freeze Create Finalize's internal canvas scroller while open.
   * Document/body lock (BottomDrawer) does not cover overflow-y-auto page shells.
   */
  useEffect(() => {
    if (!open) return;
    const canvas = document.querySelector<HTMLElement>(
      "[data-create-finalize-editing-canvas]"
    );
    if (!canvas) return;
    const prevOverflow = canvas.style.overflow;
    const prevOverflowX = canvas.style.overflowX;
    const prevOverflowY = canvas.style.overflowY;
    const prevOverscroll = canvas.style.overscrollBehavior;
    const prevTouchAction = canvas.style.touchAction;
    canvas.style.overflow = "hidden";
    canvas.style.overflowX = "hidden";
    canvas.style.overflowY = "hidden";
    canvas.style.overscrollBehavior = "none";
    canvas.style.touchAction = "none";
    return () => {
      canvas.style.overflow = prevOverflow;
      canvas.style.overflowX = prevOverflowX;
      canvas.style.overflowY = prevOverflowY;
      canvas.style.overscrollBehavior = prevOverscroll;
      canvas.style.touchAction = prevTouchAction;
    };
  }, [open]);

  const isLegacyOverLimit = workingTags.length > CREATE_POST_TAG_MAX;

  const reducedMotion = () =>
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const playAnimatedDismiss = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    dragRef.current = null;
    if (reducedMotion()) {
      onDismiss();
      return;
    }
    setDragTransition(true);
    setTranslateY(
      typeof window === "undefined" ? 480 : Math.max(window.innerHeight, 480)
    );
    if (closeTimerRef.current != null) {
      window.clearTimeout(closeTimerRef.current);
    }
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      onDismiss();
    }, DISMISS_EXIT_MS);
  };

  useEffect(() => {
    return () => {
      if (closeTimerRef.current != null) {
        window.clearTimeout(closeTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!open) {
      setSearch("");
      setCreateOpen(false);
      setCreateDraft("");
      setCreateError(null);
      setWithoutTagsConfirmOpen(false);
      setInfoOpen(false);
      setJustAddedTag(null);
      setTranslateY(0);
      setDragTransition(false);
      closingRef.current = false;
      dragRef.current = null;
      return;
    }
    setWorkingTags([...tags]);
    setSearch("");
    setCreateOpen(false);
    setCreateDraft("");
    setCreateError(null);
    setWithoutTagsConfirmOpen(false);
    setInfoOpen(false);
    setJustAddedTag(null);
    setTranslateY(0);
    setDragTransition(false);
    closingRef.current = false;
    // Do not autofocus search — avoids forcing the Android keyboard on open.
  }, [open, tags]);

  const selectedSet = useMemo(() => new Set(workingTags), [workingTags]);

  const catalogBrowser = useBoundedTagCatalogBrowser({
    enabled: open,
    search,
    excludeTags: selectedSet,
  });

  const availableEntries = catalogBrowser.entries;

  const normalizedSearch = useMemo(
    () => normalizeHashtagToken(search),
    [search]
  );

  /**
   * Offer Create #token when search is valid, not selected, under limit,
   * and no exact catalog match is already shown.
   */
  const createFromSearchToken = useMemo(() => {
    if (createOpen) return null;
    if (!normalizedSearch) return null;
    if (selectedSet.has(normalizedSearch)) return null;
    if (!canAcceptAnotherCreatePostTag(workingTags.length)) return null;
    if (availableEntries.some((e) => e.tag === normalizedSearch)) return null;
    return normalizedSearch;
  }, [
    createOpen,
    normalizedSearch,
    selectedSet,
    workingTags.length,
    availableEntries,
  ]);

  useLayoutEffect(() => {
    if (!open) return;
    const el = listScrollRef.current;
    if (!el) {
      setListOverflows(false);
      return;
    }
    setListOverflows(el.scrollHeight > el.clientHeight + 1);
  }, [open, availableEntries, search, workingTags.length, createOpen]);

  const atAddLimit = !canAcceptAnotherCreatePostTag(workingTags.length);
  const overLimitMessage = createPostTagsOverLimitMessage({
    count: workingTags.length,
    isEditMode,
  });

  const tagsValidForContinue = useMemo(() => {
    if (workingTags.length < 1) return false;
    try {
      assertCreatePostTagsForPublish({
        tags: workingTags,
        isEditMode,
        baselineTags: editBaselineTags,
      });
      return true;
    } catch {
      return false;
    }
  }, [workingTags, isEditMode, editBaselineTags]);

  const hasTags = workingTags.length > 0;

  const primaryLabel = useMemo(() => {
    if (!hasTags) {
      return isEditMode ? "Update without tags" : "Publish without tags";
    }
    return isEditMode ? "Update Post" : "Publish Post";
  }, [hasTags, isEditMode]);

  const primaryDisabled = hasTags ? !tagsValidForContinue : false;

  const markJustAdded = (tag: string) => {
    setJustAddedTag(tag);
  };

  const removeTag = (tag: string) => {
    setWorkingTags((prev) => prev.filter((t) => t !== tag));
    if (justAddedTag === tag) setJustAddedTag(null);
  };

  const tryAddTag = (raw: string): boolean => {
    const v = normalizeHashtagToken(raw);
    if (!v) {
      setCreateError("Enter a tag");
      return false;
    }
    if (workingTags.includes(v)) {
      setCreateError("Already selected");
      return false;
    }
    if (!canAcceptAnotherCreatePostTag(workingTags.length)) {
      setCreateError(`Maximum ${CREATE_POST_TAG_MAX} tags`);
      return false;
    }
    setWorkingTags((prev) => [...prev, v]);
    markJustAdded(v);
    setCreateError(null);
    setSearch("");
    return true;
  };

  const pickAvailable = (tag: string) => {
    if (!canAcceptAnotherCreatePostTag(workingTags.length)) return;
    if (workingTags.includes(tag)) return;
    setWorkingTags((prev) => [...prev, tag]);
    markJustAdded(tag);
  };

  const submitCreate = () => {
    if (tryAddTag(createDraft)) {
      setCreateDraft("");
      setCreateOpen(false);
    }
  };

  const submitCreateFromSearch = () => {
    if (!createFromSearchToken) return;
    tryAddTag(createFromSearchToken);
  };

  const handleContinueWithTags = () => {
    if (!tagsValidForContinue) return;
    try {
      const validated = assertCreatePostTagsForPublish({
        tags: workingTags,
        isEditMode,
        baselineTags: editBaselineTags,
      });
      onContinueWithTags(validated);
    } catch {
      /* disabled when invalid */
    }
  };

  const handlePrimary = () => {
    if (!hasTags) {
      setWithoutTagsConfirmOpen(true);
      return;
    }
    handleContinueWithTags();
  };

  const openCreateMode = () => {
    if (atAddLimit) return;
    setCreateOpen(true);
    setCreateError(null);
    window.setTimeout(() => {
      createRef.current?.focus({ preventScroll: true });
    }, 30);
  };

  const closeCreateMode = () => {
    setCreateOpen(false);
    setCreateDraft("");
    setCreateError(null);
  };

  const onHandlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (closingRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    dragRef.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      t: performance.now(),
    };
    setDragTransition(false);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onHandlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || e.pointerId !== start.id || closingRef.current) return;
    e.preventDefault();
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (dy <= 0 || Math.abs(dx) > dy) {
      if (!reducedMotion()) setTranslateY(0);
      return;
    }
    if (reducedMotion()) return;
    setTranslateY(dy);
  };

  const endHandleDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = dragRef.current;
    if (!start || e.pointerId !== start.id) return;
    dragRef.current = null;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    const decision = decideFiltersHandleDrag({
      dx,
      dy,
      elapsedMs: performance.now() - start.t,
    });
    if (decision === "dismiss") {
      playAnimatedDismiss();
      return;
    }
    setDragTransition(!reducedMotion());
    setTranslateY(0);
  };

  /** First four slots for the 2×2 grid. */
  const slotTags = useMemo(() => {
    const slots: (string | null)[] = [null, null, null, null];
    const fill = workingTags.slice(0, CREATE_POST_TAG_MAX);
    for (let i = 0; i < fill.length; i++) slots[i] = fill[i]!;
    return slots;
  }, [workingTags]);

  const legacyOverflowTags = isLegacyOverLimit
    ? workingTags.slice(CREATE_POST_TAG_MAX)
    : [];

  if (!open) return null;

  return (
    <BottomDrawer
      open={open}
      onClose={onDismiss}
      transparentSheet
      backdropVariant="strong"
      portalClassName="z-[130]"
      maxHeight="88vh"
      shrinkSheetToContent
      bodyScrollable={false}
      liftWithKeyboard
      showCloseButton={false}
      contentClassName="px-3 pt-0 pb-0 overflow-hidden overscroll-none"
    >
      <div
        className={[
          glassPeoplePanelClass,
          "mx-auto box-border flex w-full min-w-0 max-w-lg flex-col overflow-x-hidden overscroll-none",
          "max-h-[min(78vh,36rem)]",
        ].join(" ")}
        style={{
          transform:
            translateY > 0 ? `translate3d(0, ${translateY}px, 0)` : undefined,
          transition: dragTransition
            ? "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)"
            : "none",
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        data-create-finalize-publish-tags-overlay="true"
        data-create-publish-tags-ui="4d8"
        data-create-publish-tags-isolation="canvas+bodyScrollable"
        onPointerDown={(e) => e.stopPropagation()}
      >
        {/* Swipe-down handle — component-local (BottomDrawer has no built-in swipe). */}
        <div
          className="flex shrink-0 cursor-grab touch-none justify-center pb-1.5 pt-2.5 active:cursor-grabbing"
          style={{ touchAction: "none" }}
          data-create-publish-tags-drag-handle="true"
          aria-label="Drag down to dismiss"
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={endHandleDrag}
          onPointerCancel={endHandleDrag}
        >
          <span
            className="h-1 w-10 rounded-full bg-[var(--text)]/25 app-light:bg-[var(--text)]/35"
            aria-hidden
          />
        </div>

        {/* 1. Header: info LEFT · title CENTER · X RIGHT */}
        <div className="grid shrink-0 grid-cols-[2.25rem_minmax(0,1fr)_2.25rem] items-center gap-1 px-3 pb-1 pt-1">
          <button
            type="button"
            className={headerIconBtnClass}
            aria-label="About discovery tags"
            data-create-publish-tags-info="true"
            onClick={() => setInfoOpen(true)}
          >
            <PiInfo className="h-4 w-4" aria-hidden />
          </button>
          <h2
            id={titleId}
            className="truncate text-center text-[15px] font-semibold leading-snug text-[var(--text)]"
          >
            Add discovery tags
          </h2>
          <button
            type="button"
            className={`${headerIconBtnClass} justify-self-end`}
            aria-label="Close"
            data-create-publish-tags-close="true"
            onClick={onDismiss}
          >
            <PiX className="h-4 w-4" aria-hidden />
          </button>
        </div>

        <div className="mb-1.5 flex shrink-0 items-center justify-center px-3">
          <p
            className="text-[11px] font-medium tabular-nums text-[var(--text)]/55"
            data-create-publish-tags-count="true"
          >
            {Math.min(workingTags.length, CREATE_POST_TAG_MAX)}/
            {CREATE_POST_TAG_MAX}
            {isLegacyOverLimit ? (
              <span className="ml-1 text-[var(--text)]/45">
                (+{workingTags.length - CREATE_POST_TAG_MAX})
              </span>
            ) : null}
          </p>
        </div>

        {/* 2. Four selected-tag slots — empty: left 1–4; filled: left remove X + tag */}
        <div
          className="mb-2 grid shrink-0 grid-cols-2 gap-1.5 overflow-x-hidden px-3"
          data-create-publish-tags-slots="true"
        >
          {slotTags.map((tag, idx) =>
            tag ? (
              <div
                key={`slot-${tag}-${idx}`}
                className={[
                  chipFilledClass,
                  justAddedTag === tag ? "publish-tag-slot-in" : "",
                ].join(" ")}
                data-create-publish-tags-slot="filled"
                data-create-publish-tags-slot-index={String(idx + 1)}
                onAnimationEnd={() => {
                  if (justAddedTag === tag) setJustAddedTag(null);
                }}
              >
                <button
                  type="button"
                  className={slotRemoveBtnClass}
                  aria-label={`Remove ${formatHashtagForDisplay(tag)}`}
                  data-create-publish-tags-slot-remove="true"
                  onClick={() => removeTag(tag)}
                >
                  ×
                </button>
                <span className="min-w-0 flex-1 truncate text-left">
                  {formatHashtagForDisplay(tag)}
                </span>
              </div>
            ) : (
              <div
                key={`empty-${idx}`}
                className={emptySlotClass}
                data-create-publish-tags-slot="empty"
                data-create-publish-tags-slot-index={String(idx + 1)}
                aria-hidden
              >
                <span className={emptySlotNumberClass}>{idx + 1}</span>
              </div>
            )
          )}
        </div>

        {legacyOverflowTags.length > 0 ? (
          <div
            className="mb-2 flex max-h-16 shrink-0 flex-wrap gap-1.5 overflow-y-auto overscroll-contain px-3"
            data-create-publish-tags-legacy-overflow="true"
          >
            {legacyOverflowTags.map((tag) => (
              <span key={`legacy-${tag}`} className={chipFilledClass}>
                <span className="max-w-[9rem] truncate">
                  {formatHashtagForDisplay(tag)}
                </span>
                <button
                  type="button"
                  className="ml-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] text-[var(--text)]/50 hover:bg-[var(--text)]/8"
                  aria-label={`Remove ${formatHashtagForDisplay(tag)}`}
                  onClick={() => removeTag(tag)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        ) : null}

        {overLimitMessage ? (
          <p
            className="mb-2 shrink-0 px-3 text-[11px] leading-snug text-amber-700/90 app-dark:text-amber-300/90"
            role="status"
            data-create-publish-tags-over-limit="true"
          >
            {overLimitMessage}
          </p>
        ) : null}

        {/* 3. Scrollable suggestions (above Search) — only intentional scroll region */}
        <div className="min-h-0 flex-1 overflow-hidden overscroll-none px-3">
          <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--text)]/50">
            Suggestions
          </p>
          <div
            ref={listScrollRef}
            className={[
              "h-full min-h-[4.5rem] overflow-x-hidden overflow-y-auto overscroll-contain touch-pan-y rounded-2xl border border-[var(--border)]/55 bg-[color-mix(in_oklab,var(--surface)_88%,transparent)] p-1.5",
              listOverflows
                ? "shadow-[inset_0_-10px_12px_-12px_rgba(0,0,0,0.35)]"
                : "",
            ].join(" ")}
            style={{ maxHeight: HOME_PREFS_BROWSER_LIST_MAX_H }}
            data-create-publish-tags-available="true"
            data-create-publish-tags-overflow={listOverflows ? "true" : "false"}
            data-create-publish-tags-catalog-source={boundedCatalogSourceToHomeAttr(
              catalogBrowser.source
            )}
          >
            <div className="flex flex-wrap gap-1.5">
              {availableEntries.map((entry) => {
                const countLabel = formatBoundedTagUseCount(entry.useCount);
                return (
                  <button
                    key={entry.tag}
                    type="button"
                    className={chipAvailableClass}
                    disabled={atAddLimit}
                    data-create-publish-tags-available-tag={entry.tag}
                    data-create-publish-tags-count={
                      countLabel != null ? countLabel : undefined
                    }
                    onClick={() => pickAvailable(entry.tag)}
                  >
                    <span className="max-w-[9.5rem] truncate">
                      {formatHashtagForDisplay(entry.tag)}
                    </span>
                    {countLabel != null ? (
                      <span
                        className="ml-1 shrink-0 tabular-nums text-[10px] text-[var(--text)]/45 app-dark:text-white/45"
                        aria-hidden
                      >
                        {countLabel}
                      </span>
                    ) : null}
                  </button>
                );
              })}
              {availableEntries.length === 0 ? (
                <p className="px-1 py-2 text-[12px] text-[var(--text)]/45">
                  {catalogBrowser.searching
                    ? "Searching…"
                    : search.trim()
                      ? "No matching tags"
                      : "No suggestions"}
                </p>
              ) : null}
            </div>
          </div>
        </div>

        {/* 4–5. Search/Add + adaptive Publish (pinned above keyboard via sheet lift) */}
        <div className="box-border w-full min-w-0 max-w-full shrink-0 space-y-2 px-3 pb-2.5 pt-2">
          {createFromSearchToken ? (
            <div className="flex min-w-0 max-w-full justify-start overflow-hidden">
              <button
                type="button"
                className={createFromSearchBtnClass}
                disabled={atAddLimit}
                data-create-publish-tags-create-from-search="true"
                aria-label={`Create ${formatHashtagForDisplay(createFromSearchToken)}`}
                onClick={submitCreateFromSearch}
              >
                <PiPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="min-w-0 truncate">
                  Create {formatHashtagForDisplay(createFromSearchToken)}
                </span>
              </button>
            </div>
          ) : null}

          {!createOpen ? (
            <div
              className={searchActionRowClass}
              data-create-publish-tags-mode="search"
              data-create-publish-tags-search-layout="responsive-grid"
            >
              <div className={searchShellClass}>
                <PiMagnifyingGlass
                  className="h-4 w-4 shrink-0 text-[var(--text)]/45"
                  aria-hidden
                />
                <input
                  ref={searchRef}
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="Search tags"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  className="box-border w-full min-w-0 max-w-full flex-1 border-0 bg-transparent py-1.5 text-[16px] leading-snug text-[var(--text)] outline-none placeholder:text-[var(--text)]/40"
                  style={{ fontSize: 16 }}
                  aria-label="Search tags"
                  data-create-publish-tags-search="true"
                />
              </div>
              <button
                type="button"
                className={addTagBtnClass}
                disabled={atAddLimit}
                aria-label="Add new tag"
                data-create-publish-tags-add="true"
                onClick={openCreateMode}
              >
                <PiPlus className="h-3.5 w-3.5 shrink-0" aria-hidden />
                Add
              </button>
            </div>
          ) : (
            <form
              className="grid w-full min-w-0 max-w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-2"
              data-create-publish-tags-mode="create"
              data-create-publish-tags-create="true"
              onSubmit={(e) => {
                e.preventDefault();
                submitCreate();
              }}
            >
              <button
                type="button"
                className={iconSearchBtnClass}
                aria-label="Back to search"
                data-create-publish-tags-search-icon="true"
                onClick={closeCreateMode}
              >
                <PiMagnifyingGlass className="h-4 w-4" aria-hidden />
              </button>
              <div className={`${searchShellClass} gap-1.5 pr-1.5`}>
                <input
                  ref={createRef}
                  value={createDraft}
                  maxLength={CREATE_FLOW_HASHTAG_TOKEN_MAX}
                  onChange={(e) => {
                    setCreateDraft(e.target.value);
                    setCreateError(null);
                  }}
                  placeholder="New tag"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  enterKeyHint="done"
                  className="box-border w-full min-w-0 max-w-full flex-1 border-0 bg-transparent py-1.5 text-[16px] leading-snug text-[var(--text)] outline-none placeholder:text-[var(--text)]/40"
                  style={{ fontSize: 16 }}
                  aria-label="Create new tag"
                />
                <span
                  className="shrink-0 whitespace-nowrap px-0.5 text-[10px] tabular-nums text-[var(--text)]/45"
                  data-create-publish-tags-char-count="true"
                >
                  {createDraft.length}/{CREATE_FLOW_HASHTAG_TOKEN_MAX}
                </span>
                <button
                  type="submit"
                  className="inline-flex h-7 shrink-0 items-center rounded-full bg-amber-400/90 px-2.5 text-[11px] font-semibold text-neutral-900"
                  disabled={atAddLimit}
                  data-create-publish-tags-create-submit="true"
                >
                  Add
                </button>
              </div>
            </form>
          )}
          {createError ? (
            <p className="text-[11px] text-amber-700/90 app-dark:text-amber-300/90">
              {createError}
            </p>
          ) : null}

          {withoutTagsConfirmOpen ? (
            <div
              className="rounded-2xl border border-[var(--border)]/70 bg-[var(--surface)] p-3"
              data-create-publish-tags-without-confirm="true"
              role="group"
              aria-label="Confirm publish without tags"
            >
              <p className="text-[12px] leading-snug text-[var(--text)]/80">
                Posts without tags may be harder to discover.{" "}
                {isEditMode ? "Update" : "Publish"} without tags?
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  className={secondaryBtnClass}
                  onClick={() => setWithoutTagsConfirmOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className={primaryBtnClass}
                  data-create-publish-tags-without-confirm-yes="true"
                  onClick={() => {
                    setWithoutTagsConfirmOpen(false);
                    onConfirmPublishWithoutTags();
                  }}
                >
                  {isEditMode ? "Update without tags" : "Publish without tags"}
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className={hasTags ? primaryBtnClass : mutedPublishBtnClass}
              disabled={primaryDisabled}
              data-create-publish-tags-primary="true"
              data-create-publish-tags-primary-mode={
                hasTags ? "with" : "without"
              }
              data-create-publish-tags-primary-tone={
                hasTags ? "yellow" : "muted"
              }
              onClick={handlePrimary}
            >
              {primaryLabel}
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        onConfirm={() => setInfoOpen(false)}
        title={INFO_TITLE}
        message={INFO_MESSAGE}
        confirmLabel="Got it"
        hideCancel
        confirmVariant="primary"
        pillButtons
        higherZIndex
      />

      <style>{`
        @keyframes publishTagSlotIn {
          from { transform: scale(0.94); opacity: 0.65; }
          to { transform: scale(1); opacity: 1; }
        }
        .publish-tag-slot-in {
          animation: publishTagSlotIn 180ms ease-out;
        }
        @media (prefers-reduced-motion: reduce) {
          .publish-tag-slot-in {
            animation: none !important;
          }
        }
      `}</style>
    </BottomDrawer>
  );
}
