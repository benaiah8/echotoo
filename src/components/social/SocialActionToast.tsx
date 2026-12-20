/**
 * Reusable bottom social-action toast chrome (Duo / Group).
 * Presentation only — callers own persistence / dismiss / undo.
 *
 * Dismiss: auto timeout · centered top X · vertical swipe up/down.
 * No free drag / horizontal dismiss.
 *
 * variant "duo" is a compact rounded rectangle (Event join only).
 * default / compact stay pill-shaped for Groups and other call sites.
 */

import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { PiArrowUpRight, PiInfo, PiX } from "react-icons/pi";
import {
  SOCIAL_ACTION_TOAST_EXIT_EASE,
  SOCIAL_ACTION_TOAST_EXIT_MS,
  isSocialActionToastControlTarget,
  resolveSocialActionToastVerticalDismiss,
  socialActionToastExitDurationMs,
  type SocialActionToastVerticalDismiss,
} from "../../lib/social/socialActionToastSwipe";

export type SocialActionToastPrimaryAction = {
  label: string;
  onClick: () => void;
  icon?: ReactNode;
};

export type SocialActionToastDismissAction = {
  ariaLabel: string;
  onClick: () => void;
  icon: ReactNode;
};

export type SocialActionToastDisclosure = {
  label: string;
  body: string;
  closeAriaLabel?: string;
};

export type SocialActionToastProps = {
  title: ReactNode;
  titleCompact?: ReactNode;
  visible?: boolean;
  primaryAction?: SocialActionToastPrimaryAction;
  /** Duo panel only — Add note, placed between trash and info. */
  secondaryAction?: SocialActionToastPrimaryAction;
  dismissAction?: SocialActionToastDismissAction;
  /** Duo-only compact how-it-works disclosure (hidden by default). */
  disclosure?: SocialActionToastDisclosure;
  /** Pause auto-dismiss while disclosure is expanded. */
  onDisclosureOpenChange?: (open: boolean) => void;
  variant?: "default" | "compact" | "duo";
  /** Manual dismiss (X / vertical swipe) — must NOT run Undo / Add note. */
  onDismiss?: () => void;
  /** Fired when vertical exit starts — clear auto-dismiss timer only. */
  onSwipeExitStart?: () => void;
  /**
   * Optional: retained for host wiring compatibility.
   * Vertical swipe no longer pauses on pointerdown.
   */
  onGestureActiveChange?: (active: boolean) => void;
};

const ACTION_H = "h-9";
/**
 * Duo action faces 32px; box-content padding + negative margin ≈40px hit
 * (max without overlapping neighbors at gap-2) without growing visual bulk.
 * Icon/label scale stays caller-owned — do not shrink with the face.
 */
const DUO_FACE = "box-content h-8 w-8 p-1 -m-1";
const DUO_ACTION_H = "box-content h-8 py-1 -my-1";
const DUO_FOCUS =
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)]/35";
/** Continuous Duo header sentence — shared size/weight/leading. */
const DUO_SENTENCE =
  "text-[14px] font-semibold leading-snug tracking-[-0.01em]";

type GestureState = {
  pointerId: number;
  startX: number;
  startY: number;
};

function readReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

function duoNavAriaLabel(
  title: ReactNode,
  exploreLabel: string | undefined
): string {
  const titleText = typeof title === "string" ? title.trim() : "";
  const explore = exploreLabel?.trim() ?? "";
  if (titleText && explore) return `${titleText}, ${explore}`;
  return titleText || explore || "see who's interested";
}

export default function SocialActionToast({
  title,
  titleCompact,
  visible = true,
  primaryAction,
  secondaryAction,
  dismissAction,
  disclosure,
  onDisclosureOpenChange,
  variant = "default",
  onDismiss,
  onSwipeExitStart,
}: SocialActionToastProps) {
  const compactTitle = titleCompact ?? title;
  const isCompact = variant === "compact";
  const isDuo = variant === "duo";
  const rootRef = useRef<HTMLDivElement | null>(null);
  const gestureRef = useRef<GestureState | null>(null);
  const dismissedRef = useRef(false);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onDismissRef = useRef(onDismiss);
  const onSwipeExitStartRef = useRef(onSwipeExitStart);
  const onDisclosureOpenChangeRef = useRef(onDisclosureOpenChange);
  const [exitDir, setExitDir] = useState<"up" | "down" | null>(null);
  const [exitArmed, setExitArmed] = useState(false);
  const [disclosureOpen, setDisclosureOpen] = useState(false);
  const disclosureId = useId();

  onDismissRef.current = onDismiss;
  onSwipeExitStartRef.current = onSwipeExitStart;
  onDisclosureOpenChangeRef.current = onDisclosureOpenChange;

  useEffect(() => {
    return () => {
      if (exitTimerRef.current !== null) {
        clearTimeout(exitTimerRef.current);
        exitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!exitDir || exitArmed) return;
    const reduced = readReducedMotion();
    const duration = socialActionToastExitDurationMs(reduced);
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        setExitArmed(true);
      });
    });

    exitTimerRef.current = setTimeout(() => {
      exitTimerRef.current = null;
      if (dismissedRef.current) return;
      dismissedRef.current = true;
      onDismissRef.current?.();
    }, duration);

    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [exitDir, exitArmed]);

  const setDisclosure = useCallback((open: boolean) => {
    setDisclosureOpen((prev) => (prev === open ? prev : open));
  }, []);

  /** Pause/resume auto-dismiss from open state — never from setState updaters. */
  useEffect(() => {
    onDisclosureOpenChangeRef.current?.(disclosureOpen);
  }, [disclosureOpen]);

  useEffect(() => {
    if (!disclosureOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setDisclosure(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [disclosureOpen, setDisclosure]);

  const beginVerticalExit = useCallback(
    (dir: Exclude<SocialActionToastVerticalDismiss, null>) => {
      if (dismissedRef.current || exitDir) return;
      onSwipeExitStartRef.current?.();
      setExitDir(dir);
      setExitArmed(false);
    },
    [exitDir]
  );

  const handleCloseClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!onDismiss || dismissedRef.current || exitDir) return;
    beginVerticalExit("up");
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!onDismiss || e.button !== 0) return;
    if (dismissedRef.current || exitDir) return;
    if (isSocialActionToastControlTarget(e.target)) return;
    if (gestureRef.current) return;

    gestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
    };
  };

  const handlePointerUp = (
    e: ReactPointerEvent<HTMLDivElement>,
    cancel: boolean
  ) => {
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) return;
    gestureRef.current = null;

    if (cancel || dismissedRef.current || exitDir || !onDismiss) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    const dir = resolveSocialActionToastVerticalDismiss(dx, dy);
    if (!dir) return;
    beginVerticalExit(dir);
  };

  const exitingClass =
    exitDir === "up"
      ? "social-action-toast--exiting-up"
      : exitDir === "down"
        ? "social-action-toast--exiting-down"
        : "";
  const armedClass = exitArmed ? "social-action-toast--exit-armed" : "";

  const shellRadius = isDuo ? "rounded-2xl" : "rounded-full";
  const shellWidth = isCompact
    ? "w-fit max-w-[min(100vw-24px,18rem)]"
    : isDuo
      ? "w-[min(100vw-24px,24rem)]"
      : "w-[min(100vw-20px,26rem)]";

  const closeButton = onDismiss ? (
    <button
      type="button"
      className={[
        "social-action-toast-close",
        "absolute left-1/2 top-0 z-20",
        "-translate-x-1/2 -translate-y-1/2",
        "inline-flex h-7 w-7 items-center justify-center rounded-full",
        "border border-[var(--border)]/50",
        "bg-[color-mix(in_oklab,var(--surface)_92%,var(--bg))]",
        "text-[var(--text)]/70",
        "shadow-[0_1px_4px_rgba(0,0,0,0.10)]",
        "app-dark:border-white/20",
        "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_80%,transparent)]",
        "app-dark:text-white/75",
        "app-dark:shadow-[0_1px_4px_rgba(0,0,0,0.35)]",
      ].join(" ")}
      aria-label="Dismiss"
      onClick={handleCloseClick}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <PiX size={11} aria-hidden />
    </button>
  ) : null;

  /** Groups / default / compact trash — unchanged sizing. */
  const trashButton = dismissAction ? (
    <button
      type="button"
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full",
        ACTION_H,
        "min-h-9 min-w-9 w-9",
        "border border-[var(--border)]/40",
        "bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))]",
        "text-[color-mix(in_oklab,var(--danger)_42%,var(--text))]",
        "app-dark:border-white/14",
        "app-dark:bg-[color-mix(in_oklab,white_16%,var(--surface-2))]",
        "app-dark:text-[color-mix(in_oklab,var(--danger)_38%,white)]",
      ].join(" ")}
      aria-label={dismissAction.ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        dismissAction.onClick();
      }}
    >
      <span aria-hidden>{dismissAction.icon}</span>
    </button>
  ) : null;

  const secondaryButton = secondaryAction ? (
    <button
      type="button"
      className={[
        "inline-flex shrink-0 items-center justify-center gap-1 rounded-full px-3",
        ACTION_H,
        "min-h-9",
        "text-xs font-semibold",
        "border border-[var(--border)]/40",
        "bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))]",
        "text-[var(--text)]",
        "app-dark:border-white/14",
        "app-dark:bg-[color-mix(in_oklab,white_16%,var(--surface-2))]",
        "app-dark:text-white/90",
      ].join(" ")}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        secondaryAction.onClick();
      }}
    >
      {secondaryAction.icon ? (
        <span className="shrink-0" aria-hidden>
          {secondaryAction.icon}
        </span>
      ) : null}
      {secondaryAction.label}
    </button>
  ) : null;

  const primaryButton = primaryAction ? (
    <button
      type="button"
      className={[
        "inline-flex items-center justify-center gap-1 rounded-full px-3",
        ACTION_H,
        "min-h-9",
        "text-xs font-semibold",
        "bg-[var(--bottom-tab-create-active-bg)] text-[var(--bottom-tab-create-active-fg)]",
        "shadow-[0_1px_0_rgba(0,0,0,0.08)]",
        "app-dark:shadow-[0_1px_0_rgba(255,255,255,0.12)]",
        "min-w-0 shrink",
      ].join(" ")}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        primaryAction.onClick();
      }}
    >
      {primaryAction.icon ? (
        <span className="shrink-0" aria-hidden>
          {primaryAction.icon}
        </span>
      ) : null}
      <span className="min-w-0 text-center leading-tight [overflow-wrap:anywhere]">
        {primaryAction.label}
      </span>
    </button>
  ) : null;

  const duoTrashButton = dismissAction ? (
    <button
      type="button"
      data-social-action-toast-duo-trash
      className={[
        "inline-flex shrink-0 items-center justify-center rounded-full",
        DUO_FACE,
        "border border-red-500/25",
        "bg-red-500/[0.10]",
        "text-red-700/90",
        "active:bg-red-500/[0.16]",
        "app-dark:border-red-400/30",
        "app-dark:bg-red-400/[0.14]",
        "app-dark:text-red-300/90",
        "app-dark:active:bg-red-400/[0.22]",
        DUO_FOCUS,
      ].join(" ")}
      aria-label={dismissAction.ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        dismissAction.onClick();
      }}
    >
      <span aria-hidden className="inline-flex items-center justify-center">
        {dismissAction.icon}
      </span>
    </button>
  ) : null;

  const duoAddNoteButton = secondaryAction ? (
    <button
      type="button"
      data-social-action-toast-duo-add-note
      className={[
        "inline-flex min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full px-3",
        DUO_ACTION_H,
        "text-[13px] font-semibold",
        "border border-transparent",
        "bg-neutral-950 text-white",
        "active:bg-neutral-800",
        "app-dark:bg-white app-dark:text-neutral-950",
        "app-dark:active:bg-neutral-200",
        "shadow-[0_1px_0_rgba(0,0,0,0.08)]",
        "app-dark:shadow-[0_1px_0_rgba(255,255,255,0.18)]",
        DUO_FOCUS,
      ].join(" ")}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        secondaryAction.onClick();
      }}
    >
      {secondaryAction.icon ? (
        <span className="shrink-0" aria-hidden>
          {secondaryAction.icon}
        </span>
      ) : null}
      <span className="min-w-0 truncate">{secondaryAction.label}</span>
    </button>
  ) : null;

  const duoInfoControl = disclosure ? (
    <div className="relative shrink-0">
      <button
        type="button"
        data-social-action-toast-duo-info
        className={[
          "inline-flex shrink-0 items-center justify-center rounded-full",
          DUO_FACE,
          "border border-[var(--border)]/40",
          "bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))]",
          "text-[var(--text)]/70",
          "active:bg-[color-mix(in_oklab,var(--surface)_78%,var(--bg))]",
          "app-dark:border-white/16",
          "app-dark:bg-[color-mix(in_oklab,white_14%,var(--surface-2))]",
          "app-dark:text-white/75",
          "app-dark:active:bg-[color-mix(in_oklab,white_20%,var(--surface-2))]",
          DUO_FOCUS,
        ].join(" ")}
        aria-label={disclosure.label}
        aria-expanded={disclosureOpen}
        aria-controls={disclosureId}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          setDisclosure(!disclosureOpen);
        }}
      >
        <PiInfo size={20} aria-hidden />
      </button>

      {disclosureOpen ? (
        <div
          id={disclosureId}
          role="region"
          aria-label={disclosure.label}
          data-social-action-toast-duo-disclosure
          className={[
            "absolute bottom-[calc(100%+8px)] right-0 z-30",
            "w-[min(calc(100vw-48px),18.5rem)]",
            "rounded-xl border border-[var(--border)]/35",
            "bg-[color-mix(in_oklab,var(--surface)_94%,var(--bg))]",
            "px-2.5 py-2 pr-8 text-left text-[11px] leading-snug",
            "text-[var(--text)]/75 shadow-[0_8px_20px_rgba(0,0,0,0.12)]",
            "app-dark:border-white/14",
            "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_88%,transparent)]",
            "app-dark:text-white/70",
            "app-dark:shadow-[0_10px_24px_rgba(0,0,0,0.45)]",
          ].join(" ")}
        >
          <p>{disclosure.body}</p>
          <button
            type="button"
            className="absolute right-1 top-1 inline-flex h-7 w-7 items-center justify-center rounded-full text-[var(--text)]/55 hover:text-[var(--text)]/85 app-dark:text-white/50 app-dark:hover:text-white/80"
            aria-label={disclosure.closeAriaLabel ?? "Close explanation"}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setDisclosure(false);
            }}
          >
            <PiX size={11} aria-hidden />
          </button>
        </div>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      ref={rootRef}
      role="status"
      data-social-action-toast-variant={variant}
      data-social-action-toast-exit={exitDir ?? undefined}
      data-social-action-toast-exit-armed={exitArmed ? "true" : undefined}
      data-social-action-toast-disclosure={
        isDuo && disclosure ? (disclosureOpen ? "open" : "closed") : undefined
      }
      className={[
        "social-action-toast",
        visible
          ? "social-action-toast--visible"
          : "social-action-toast--hidden",
        exitingClass,
        armedClass,
        "relative overflow-visible pointer-events-auto",
        isDuo
          ? "flex flex-col gap-5 px-3.5 pb-3.5 pt-5"
          : "flex items-center gap-1.5 p-1.5",
        shellWidth,
        shellRadius,
        "border border-[var(--bottom-tab-border)]",
        "bg-[color-mix(in_oklab,var(--surface-2)_78%,var(--surface))] backdrop-blur-xl",
        "shadow-[0_4px_18px_rgba(0,0,0,0.16)]",
        "app-dark:border-white/24 app-dark:bg-[color-mix(in_oklab,var(--surface-2)_62%,transparent)]",
        "app-dark:shadow-[0_6px_22px_rgba(0,0,0,0.42)]",
      ]
        .filter(Boolean)
        .join(" ")}
      style={
        exitDir
          ? {
              transition: exitArmed
                ? `transform ${SOCIAL_ACTION_TOAST_EXIT_MS}ms ${SOCIAL_ACTION_TOAST_EXIT_EASE}, opacity ${SOCIAL_ACTION_TOAST_EXIT_MS}ms ${SOCIAL_ACTION_TOAST_EXIT_EASE}`
                : "none",
            }
          : undefined
      }
      onPointerDown={handlePointerDown}
      onPointerUp={(e) => handlePointerUp(e, false)}
      onPointerCancel={(e) => handlePointerUp(e, true)}
    >
      {closeButton}

      {isDuo ? (
        <>
          <div data-social-action-toast-duo-header className="min-w-0">
            {primaryAction ? (
              <button
                type="button"
                data-social-action-toast-duo-link
                className={[
                  "w-full rounded-xl text-left",
                  "px-0.5 py-0.5",
                  "active:opacity-85",
                  DUO_FOCUS,
                ].join(" ")}
                aria-label={duoNavAriaLabel(title, primaryAction.label)}
                onClick={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  primaryAction.onClick();
                }}
              >
                <span
                  className={[
                    DUO_SENTENCE,
                    "text-[var(--text)] [overflow-wrap:anywhere]",
                  ].join(" ")}
                >
                  {title}
                  {", "}
                  <span className="text-[var(--brand-readable)]">
                    {primaryAction.label}
                  </span>
                  <PiArrowUpRight
                    className="ml-0.5 inline-block align-[-0.125em] text-[var(--brand)]"
                    size={14}
                    aria-hidden
                  />
                </span>
              </button>
            ) : (
              <p
                className={[
                  "px-0.5 text-left text-[var(--text)] [overflow-wrap:anywhere]",
                  DUO_SENTENCE,
                ].join(" ")}
              >
                {title}
              </p>
            )}
          </div>

          <div
            className="flex w-full items-center gap-2"
            data-social-action-toast-duo-actions
          >
            {duoTrashButton}
            {duoAddNoteButton}
            {duoInfoControl}
          </div>
        </>
      ) : (
        <>
          {trashButton ? (
            trashButton
          ) : isCompact ? null : (
            <span className={`w-9 shrink-0 ${ACTION_H}`} aria-hidden />
          )}

          <p
            className={[
              "min-w-0 text-[13px] leading-[1.25] py-0.5 text-[var(--text)]",
              isCompact
                ? "shrink-0 whitespace-nowrap px-2 text-left font-medium"
                : "flex-1 overflow-x-hidden text-ellipsis whitespace-nowrap text-center",
            ].join(" ")}
          >
            {isCompact ? (
              title
            ) : (
              <>
                <span className="min-[360px]:hidden">{compactTitle}</span>
                <span className="hidden min-[360px]:inline">{title}</span>
              </>
            )}
          </p>

          {primaryButton ? (
            primaryButton
          ) : isCompact ? null : (
            <span className={`w-9 shrink-0 ${ACTION_H}`} aria-hidden />
          )}
        </>
      )}
    </div>
  );
}
