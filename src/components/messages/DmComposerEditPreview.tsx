/**
 * M4.4 — Compact "Editing message" chip above the shared DM/group composer.
 */

type Props = {
  onCancel: () => void;
};

export default function DmComposerEditPreview({ onCancel }: Props) {
  return (
    <div
      className={[
        "mb-1.5 flex w-full min-w-0 items-center gap-1.5 overflow-hidden",
        "rounded-full border border-neutral-900/18 py-1 pl-3 pr-1",
        "bg-[color-mix(in_oklab,var(--surface)_88%,var(--bg))]",
        "app-dark:border-white/22",
        "app-dark:bg-[color-mix(in_oklab,var(--surface-2)_42%,var(--bg))]",
      ].join(" ")}
      data-dm-edit-preview
      role="status"
      aria-label="Editing message"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-[12px] font-medium leading-snug text-[var(--text)]/80">
          Editing message
        </p>
      </div>
      <button
        type="button"
        onClick={onCancel}
        aria-label="Cancel editing"
        data-dm-edit-cancel
        className="inline-flex h-7 shrink-0 items-center justify-center rounded-full px-2.5 text-[12px] font-semibold text-[var(--text)]/70 transition hover:bg-[var(--text)]/8 hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/40"
      >
        Cancel
      </button>
    </div>
  );
}
