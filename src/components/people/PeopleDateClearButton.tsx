/**
 * Compact date-clear control. Visual matches the Home filter-bar clear cap.
 * The hit area is larger than the glyph and does not widen the pill.
 */
import { PiX } from "react-icons/pi";
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

const BUTTON_CLASS = [
  "relative z-[1] inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center",
  "rounded-full border-0 p-0",
  "bg-[color-mix(in_oklab,var(--bg)_88%,#e11d48)] text-rose-800",
  "app-dark:text-rose-200",
  "touch-manipulation active:scale-[0.96]",
  "motion-reduce:transition-none",
  "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
  "focus-visible:outline-[var(--brand)]",
].join(" ");

export default function PeopleDateClearButton({
  onClick,
  size = "pill",
  label = peopleUiCopy.peopleFilterClearDate,
}: {
  onClick: () => void;
  size?: "pill" | "nav";
  label?: string;
}) {
  const nav = size === "nav";
  return (
    <button
      type="button"
      aria-label={label}
      data-people-date-clear="true"
      className={
        nav
          ? [
              "relative inline-flex h-8 w-8 shrink-0 items-center justify-center",
              "rounded-full border-0 p-0",
              "bg-[color-mix(in_oklab,var(--bg)_88%,#e11d48)] text-rose-800",
              "app-dark:text-rose-200",
              "touch-manipulation active:scale-[0.96]",
              "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
              "focus-visible:outline-[var(--brand)]",
            ].join(" ")
          : BUTTON_CLASS
      }
      onClick={onClick}
    >
      {nav ? null : (
        <span
          className="pointer-events-auto absolute left-1/2 top-1/2 h-11 w-11 -translate-x-1/2 -translate-y-1/2"
          aria-hidden
        />
      )}
      <PiX size={nav ? 14 : 12} strokeWidth={2.25} className="relative z-[1] block" aria-hidden />
    </button>
  );
}
