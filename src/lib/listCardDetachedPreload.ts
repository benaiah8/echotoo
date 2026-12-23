/**
 * List-card detached image preparation.
 * Ordinary product behavior no longer starts unbounded Promise.all Image()
 * work for scrolling Post cards. Mounted media owns source admission.
 * Build 78 Reference is the diagnostic switch that restores the legacy path.
 */

let listCardDetachedPreloadStarts = 0;

export function listCardDetachedPreloadEnabled(
  mode: string | undefined,
): boolean {
  return mode === "build-78-reference";
}

export function noteListCardDetachedPreloadStart(imageCount: number): void {
  const count = Math.max(0, Math.floor(imageCount));
  if (count <= 0) return;
  listCardDetachedPreloadStarts += count;
}

export function readListCardDetachedPreloadStarts(): number {
  return listCardDetachedPreloadStarts;
}

export function __resetListCardDetachedPreloadStartsForTests(): void {
  listCardDetachedPreloadStarts = 0;
}
