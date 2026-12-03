import { PiStar, PiStarFill } from "react-icons/pi";
import { useEffect, useMemo, useState } from "react";
import FrostedCenterModal, {
  frostedModalPanelClassName,
  frostedModalPanelStyle,
} from "./FrostedCenterModal";
import toast from "react-hot-toast";
import {
  upsertPostRating,
} from "../../api/services/postRatings";
import useAuthActionGate from "../../hooks/useAuthActionGate";
import { usePublishedVideoObscuringOverlay } from "../../lib/publishedMedia";

type Props = {
  open: boolean;
  onClose: () => void;
  postId: string;
  ratingAverage?: number | null;
  ratingCount?: number | null;
  viewerRating?: number | null;
};

function formatRatedByCount(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  if (value < 1000) return String(Math.floor(value));
  if (value < 1_000_000) {
    const k = value / 1000;
    const digits = k >= 10 ? 0 : 1;
    return `${parseFloat(k.toFixed(digits))}K`;
  }
  const m = value / 1_000_000;
  const digits = m >= 10 ? 0 : 1;
  return `${parseFloat(m.toFixed(digits))}M`;
}

function roundedViewerStars(v: number | null | undefined): number {
  if (typeof v !== "number" || !Number.isFinite(v)) return 0;
  return Math.max(1, Math.min(5, Math.round(v)));
}

const STAR_AMBER_FILL =
  "text-amber-500 app-dark:text-amber-300";
const STAR_AMBER_MUTED =
  "text-amber-500/55 app-dark:text-amber-300/50";
const STAR_AMBER_OUTLINE =
  "text-amber-500/70 app-dark:text-amber-300/65";

/**
 * Five-star picker. Filled = pending selection; muted outline beyond pending
 * but within saved = previous saved level still visible until confirm.
 */
function StarRow({
  selectedRating,
  savedRating,
  onSelectStar,
  disabled,
}: {
  selectedRating: number;
  savedRating: number;
  onSelectStar?: (stars: number) => void;
  disabled?: boolean;
}) {
  const pendingDirty =
    selectedRating > 0 &&
    savedRating > 0 &&
    selectedRating !== savedRating;

  return (
    <div
      className="flex items-center justify-center gap-1"
      role="group"
      aria-label="Your rating"
    >
      {Array.from({ length: 5 }, (_, i) => {
        const n = i + 1;
        const inPending = selectedRating > 0 && n <= selectedRating;
        const inSavedBeyondPending =
          pendingDirty && n > selectedRating && n <= savedRating;
        const isSavedConfirmed =
          !pendingDirty &&
          savedRating > 0 &&
          selectedRating === savedRating &&
          n <= selectedRating;

        let iconClass = STAR_AMBER_OUTLINE;
        let btnOpacity =
          "opacity-[0.78] hover:opacity-100 app-dark:opacity-[0.82]";
        let Icon = PiStar;

        if (inPending) {
          Icon = PiStarFill;
          if (isSavedConfirmed) {
            iconClass = STAR_AMBER_MUTED;
            btnOpacity = "opacity-100";
          } else {
            iconClass = STAR_AMBER_FILL;
            btnOpacity = "opacity-100";
          }
        } else if (inSavedBeyondPending) {
          Icon = PiStar;
          iconClass = STAR_AMBER_MUTED;
          btnOpacity = "opacity-[0.72] hover:opacity-90";
        } else if (selectedRating > 0) {
          btnOpacity = "opacity-[0.34] hover:opacity-80 app-dark:opacity-[0.4]";
        }

        return (
          <button
            key={n}
            type="button"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              if (disabled) return;
              onSelectStar?.(n);
            }}
            className={[
              "rounded-lg p-1.5 transition-[opacity,transform,background-color,color] active:scale-[0.95]",
              "hover:bg-black/[0.05] app-dark:hover:bg-white/[0.1]",
              disabled ? "cursor-not-allowed opacity-60" : btnOpacity,
            ].join(" ")}
            aria-label={`Rate ${n} star${n > 1 ? "s" : ""}`}
            aria-pressed={inPending}
            disabled={disabled}
            data-star-state={
              inPending
                ? isSavedConfirmed
                  ? "saved"
                  : "pending"
                : inSavedBeyondPending
                  ? "saved-beyond"
                  : "empty"
            }
          >
            <Icon className={`h-7 w-7 ${iconClass}`} aria-hidden />
          </button>
        );
      })}
    </div>
  );
}

export default function PostRatingModal({
  open,
  onClose,
  postId,
  ratingAverage,
  ratingCount,
  viewerRating,
}: Props) {
  const { ensureAuthed } = useAuthActionGate();
  usePublishedVideoObscuringOverlay(open, "post-rating-modal");
  const [currentAverage, setCurrentAverage] = useState<number | null>(
    typeof ratingAverage === "number" ? ratingAverage : null
  );
  const [currentCount, setCurrentCount] = useState<number | null>(
    typeof ratingCount === "number" ? ratingCount : null
  );
  const [currentViewerRating, setCurrentViewerRating] = useState<number | null>(
    typeof viewerRating === "number" ? viewerRating : null
  );
  /** Pending selection only — not persisted until Rate is pressed. */
  const [selectedRating, setSelectedRating] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const savedRounded = roundedViewerStars(currentViewerRating);

  useEffect(() => {
    if (!open) return;
    setCurrentAverage(typeof ratingAverage === "number" ? ratingAverage : null);
    setCurrentCount(typeof ratingCount === "number" ? ratingCount : null);
    setCurrentViewerRating(typeof viewerRating === "number" ? viewerRating : null);
    setSelectedRating(roundedViewerStars(viewerRating));
    setSubmitting(false);
  }, [open, ratingAverage, ratingCount, viewerRating]);

  const count = Math.max(0, Math.floor(Number(currentCount ?? 0)));
  const avgNum =
    count > 0 &&
    typeof currentAverage === "number" &&
    Number.isFinite(currentAverage)
      ? currentAverage
      : 0;
  const avgStr = avgNum.toFixed(1);
  const ratedByLabel = formatRatedByCount(count);

  const submitLabel = useMemo(() => {
    if (savedRounded > 0) return "Update rating";
    return "Rate";
  }, [savedRounded]);

  const canSubmit = useMemo(() => {
    if (submitting) return false;
    if (selectedRating < 1) return false;
    if (savedRounded > 0 && selectedRating === savedRounded) return false;
    return true;
  }, [savedRounded, selectedRating, submitting]);

  const selectionHint = useMemo(() => {
    if (submitting) return "Saving…";
    if (selectedRating < 1) return "Choose a rating";
    if (savedRounded > 0 && selectedRating === savedRounded) {
      return "Your rating";
    }
    if (savedRounded > 0) return "Tap Update to save";
    return "Tap Rate to save";
  }, [savedRounded, selectedRating, submitting]);

  const handleSelectStar = (stars: number) => {
    if (submitting) return;
    setSelectedRating(stars);
  };

  const handleSubmit = async () => {
    if (!canSubmit || submitting) return;
    if (!ensureAuthed()) return;

    setSubmitting(true);
    const previous = {
      avg: currentAverage,
      count: currentCount,
      viewer: currentViewerRating,
    };

    try {
      const { data, error } = await upsertPostRating(postId, selectedRating);
      if (error || !data) {
        toast.error("Failed to submit rating");
        return;
      }
      setCurrentAverage(data.ratingAverage ?? previous.avg);
      setCurrentCount(data.ratingCount ?? previous.count);
      setCurrentViewerRating(data.viewerRating ?? selectedRating);
      onClose();
    } catch {
      toast.error("Failed to submit rating");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FrostedCenterModal
      open={open}
      onBackdropClick={() => onClose()}
      zTier="dialog"
      aria-labelledby="post-rating-modal-title"
      containerClassName="px-5"
    >
      <div
        className={`${frostedModalPanelClassName} mx-auto w-full max-w-[min(340px,86vw)]`}
        style={{ ...frostedModalPanelStyle, maxWidth: "min(340px, 86vw)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <p className="mt-1 text-center text-sm tracking-tight text-[var(--text)]/72 app-dark:text-white/70">
          <span className="mr-1.5 font-medium">Rated by</span>
          <span className="font-extrabold text-[var(--text)] app-dark:text-white">
            {ratedByLabel}
          </span>
        </p>
        <p
          id="post-rating-modal-title"
          className="mt-3 mb-2 text-center text-[38px] font-extrabold tabular-nums leading-none tracking-[-0.03em] text-[var(--text)] app-dark:text-white"
        >
          {avgStr}
        </p>

        <StarRow
          selectedRating={selectedRating}
          savedRating={savedRounded}
          onSelectStar={handleSelectStar}
          disabled={submitting}
        />

        <p
          className="mt-2 text-center text-[11px] font-medium tracking-tight text-[var(--text)]/50 app-dark:text-white/45"
          data-rating-selection-hint
          aria-live="polite"
        >
          {selectionHint}
        </p>

        <div className="mt-3.5 flex justify-center">
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
            aria-disabled={!canSubmit}
            className={[
              "min-w-[7.5rem] rounded-full px-5 py-2 text-sm font-semibold",
              "transition-[opacity,background-color,color,border-color,box-shadow]",
              submitting || canSubmit
                ? [
                    "border border-transparent",
                    "bg-[var(--brand)] text-[var(--brand-ink)]",
                    submitting ? "opacity-80" : "hover:opacity-90",
                    "shadow-[0_1px_2px_rgba(0,0,0,0.12)]",
                    submitting ? "cursor-wait" : "",
                  ].join(" ")
                : [
                    "cursor-not-allowed",
                    "border border-[var(--border)]/55",
                    "bg-[color-mix(in_oklab,var(--surface)_42%,transparent)]",
                    "text-[var(--text)]/42",
                    "app-dark:border-white/14 app-dark:bg-white/[0.06] app-dark:text-white/38",
                  ].join(" "),
            ].join(" ")}
          >
            {submitting ? "Saving…" : submitLabel}
          </button>
        </div>

        <div className="mt-3 flex justify-center">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="rounded-lg px-2 py-1 text-xs font-medium text-[var(--text)]/55 transition hover:text-[var(--text)]/80 disabled:opacity-50 app-dark:text-white/50 app-dark:hover:text-white/75"
          >
            Close
          </button>
        </div>
      </div>
    </FrostedCenterModal>
  );
}
