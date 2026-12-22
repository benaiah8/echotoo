/**
 * Diagnostic-only Key Details presentation.
 * Preserves chip content and approximate geometry without a horizontal scroller,
 * scroll listener, or ResizeObserver.
 */

import { finalizeMetaSurfaceClass } from "../lib/createFlowFinalizeMetaSurface";

const chipPillClass = `inline-flex max-w-[11rem] shrink-0 items-center truncate rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight text-[var(--text)]/82 ${finalizeMetaSurfaceClass}`;

export default function PostV4KeyDetailsFlat({
  values,
  className = "",
}: {
  values: string[];
  className?: string;
}) {
  if (values.length === 0) return null;
  return (
    <div
      data-key-details-flat="true"
      data-key-details-experimental-clip="true"
      className={`relative min-w-0 overflow-hidden ${className}`.trim()}
      aria-label="Key details"
    >
      <div className="flex min-h-0 min-w-0 items-center gap-1.5 overflow-hidden">
        {values.map((value, index) => (
          <span key={`${index}-${value}`} className={chipPillClass} title={value}>
            {value}
          </span>
        ))}
      </div>
    </div>
  );
}
