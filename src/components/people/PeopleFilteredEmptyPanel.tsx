/**
 * Compact filtered-empty panel. Height follows the copy and the Clear button.
 * The plate does not receive taps; only Clear Filter does.
 */
import { peopleUiCopy } from "../../pages/people/peopleUiCopy";

export type PeopleFilteredEmptyPanelProps = {
  title: string;
  body: string;
  onClear: () => void;
};

/** End of a date-filtered list that already showed rows. Same panel, end copy. */
/** End of an unfiltered Discover list after a successful exhausted response. */
export function PeopleDiscoverExhaustedFooter() {
  return (
    <div
      className="flex w-full justify-center px-4 py-6"
      data-people-discover-exhausted="true"
    >
      <div className="w-full max-w-[22rem] text-center text-[var(--text)]">
        <p className="m-0 text-[16px] font-semibold leading-snug">
          {peopleUiCopy.discoverExhaustedTitle}
        </p>
        <p className="m-0 mt-1.5 text-[14px] leading-snug text-[var(--text)]/75">
          {peopleUiCopy.discoverExhaustedBody}
        </p>
      </div>
    </div>
  );
}

export function PeopleFilteredEndFooter({ onClear }: { onClear: () => void }) {
  return (
    <div data-people-filtered-end="true">
      <PeopleFilteredEmptyPanel
        title={peopleUiCopy.filteredEndTitle}
        body={peopleUiCopy.filteredEndBody}
        onClear={onClear}
      />
    </div>
  );
}

export default function PeopleFilteredEmptyPanel({
  title,
  body,
  onClear,
}: PeopleFilteredEmptyPanelProps) {
  return (
    <div
      className="pointer-events-none flex w-full justify-center px-4"
      data-people-filtered-empty="true"
    >
      <div
        className={[
          "pointer-events-none w-full max-w-[22rem] rounded-2xl border px-4 py-5 text-center",
          "border-[var(--bottom-tab-border)] bg-[var(--surface)] text-[var(--text)]",
        ].join(" ")}
        data-people-filtered-empty-panel="true"
      >
        <p className="m-0 text-[16px] font-semibold leading-snug">{title}</p>
        <p className="m-0 mt-1.5 text-[14px] leading-snug text-[var(--text)]/75">
          {body}
        </p>
        <button
          type="button"
          className={[
            "pointer-events-auto mt-4 inline-flex min-h-11 items-center justify-center",
            "rounded-full bg-[var(--brand)] px-5 text-[14px] font-semibold text-[var(--brand-ink)]",
            "touch-manipulation active:scale-[0.98]",
            "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2",
            "focus-visible:outline-[var(--brand)]",
          ].join(" ")}
          data-people-filtered-empty-clear="true"
          onClick={onClear}
        >
          {peopleUiCopy.filteredClearCta}
        </button>
      </div>
    </div>
  );
}
