/**
 * Bounded speculative preparation for list media.
 * Visible media grants immediately and does not wait behind distant work.
 * Speculative preparation is deduplicated and limited. A JavaScript slot
 * does not cap every WebKit decode allocation.
 */

export const LIST_MEDIA_SPECULATIVE_CONCURRENCY = 3;

export type ListMediaAdmissionRequest = {
  key: string;
  distancePx: number;
  visible: boolean;
  generation: number;
  stillEligible: () => boolean;
  onGrant: () => void;
};

type AdmissionStats = {
  queued: number;
  granted: number;
  deduped: number;
  dropped: number;
  settled: number;
  failed: number;
};

const stats: AdmissionStats = {
  queued: 0,
  granted: 0,
  deduped: 0,
  dropped: 0,
  settled: 0,
  failed: 0,
};

const pending = new Map<string, ListMediaAdmissionRequest>();
const active = new Set<string>();

function pump(): void {
  const eligible = [...pending.values()]
    .filter((request) => request.stillEligible())
    .sort((a, b) => a.distancePx - b.distancePx);
  for (const request of [...pending.values()]) {
    if (!request.stillEligible()) {
      pending.delete(request.key);
      stats.dropped += 1;
    }
  }
  while (active.size < LIST_MEDIA_SPECULATIVE_CONCURRENCY && eligible.length > 0) {
    const next = eligible.shift();
    if (!next || !pending.has(next.key) || !next.stillEligible()) continue;
    pending.delete(next.key);
    active.add(next.key);
    stats.granted += 1;
    next.onGrant();
  }
}

export function requestListMediaPreparation(
  request: ListMediaAdmissionRequest,
): () => void {
  if (!request.key) {
    request.onGrant();
    return () => {};
  }
  if (request.visible) {
    pending.delete(request.key);
    stats.granted += 1;
    request.onGrant();
    return () => {
      active.delete(request.key);
    };
  }
  const existing = pending.get(request.key);
  if (existing) {
    existing.distancePx = Math.min(existing.distancePx, request.distancePx);
    existing.generation = request.generation;
    existing.stillEligible = request.stillEligible;
    existing.onGrant = request.onGrant;
    stats.deduped += 1;
    return () => {
      const current = pending.get(request.key);
      if (current?.generation === request.generation) pending.delete(request.key);
    };
  }
  if (active.has(request.key)) {
    stats.deduped += 1;
    return () => {};
  }
  pending.set(request.key, request);
  stats.queued += 1;
  pump();
  return () => {
    if (pending.delete(request.key)) stats.dropped += 1;
  };
}

export function settleListMediaPreparation(
  key: string,
  outcome: "loaded" | "failed" | "released" = "loaded",
): void {
  const wasActive = active.delete(key);
  const wasPending = pending.delete(key);
  if (!wasActive && !wasPending) return;
  if (outcome === "failed") stats.failed += 1;
  else stats.settled += 1;
  pump();
}

export function readListMediaAdmissionStats(): AdmissionStats & {
  queueDepth: number;
  activePreparations: number;
} {
  return {
    ...stats,
    queueDepth: pending.size,
    activePreparations: active.size,
  };
}

export function __resetListMediaAdmissionQueueForTests(): void {
  pending.clear();
  active.clear();
  stats.queued = 0;
  stats.granted = 0;
  stats.deduped = 0;
  stats.dropped = 0;
  stats.settled = 0;
  stats.failed = 0;
}
