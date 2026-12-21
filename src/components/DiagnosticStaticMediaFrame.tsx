/**
 * Diagnostic-only static media frame.
 * Replaces Swiper without carousel listeners, autoplay, loop, or rAF scheduling.
 */

export default function DiagnosticStaticMediaFrame({
  maxHeight = "40vh",
  className = "",
}: {
  maxHeight?: string;
  className?: string;
}) {
  return (
    <div
      data-diagnostic-static-media="true"
      className={`relative isolate overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] ${className}`.trim()}
      style={{ minHeight: 200, height: maxHeight === "40vh" ? undefined : maxHeight }}
    />
  );
}
