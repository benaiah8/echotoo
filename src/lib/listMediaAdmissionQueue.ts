/**
 * Bounded speculative preparation for list media.
 * Visible media grants immediately and does not wait behind distant work.
 * Speculative preparation is deduplicated and limited. A JavaScript slot
 * does not cap every WebKit decode allocation.
 *
 * A granted speculative request occupies an active slot until every consumer
 * settles or cancels it. Cleanup after grant releases that ownership.
 * Settlement is idempotent and generation-safe.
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

export type ListMediaSettleOutcome =
  | "loaded"
  | "failed"
  | "released"
  | "canceled";

type AdmissionStats = {
  queued: number;
  granted: number;
  deduped: number;
  dropped: number;
  settled: number;
  failed: number;
  canceled: number;
  loaded: number;
  maxActive: number;
};

type ActiveGrant = {
  generation: number;
  consumers: number;
};

const stats: AdmissionStats = {
  queued: 0,
  granted: 0,
  deduped: 0,
  dropped: 0,
  settled: 0,
  failed: 0,
  canceled: 0,
  loaded: 0,
  maxActive: 0,
};

const pending = new Map<string, ListMediaAdmissionRequest>();
const active = new Map<string, ActiveGrant>();

function noteActivePeak(): void {
  if (active.size > stats.maxActive) stats.maxActive = active.size;
}

function pump(): void {
  for (const request of [...pending.values()]) {
    if (!request.stillEligible()) {
      pending.delete(request.key);
      stats.dropped += 1;
    }
  }
  const eligible = [...pending.values()]
    .filter((request) => request.stillEligible())
    .sort((a, b) => a.distancePx - b.distancePx);
  while (
    active.size < LIST_MEDIA_SPECULATIVE_CONCURRENCY &&
    eligible.length > 0
  ) {
    const next = eligible.shift();
    if (!next || !pending.has(next.key) || !next.stillEligible()) continue;
    pending.delete(next.key);
    active.set(next.key, { generation: next.generation, consumers: 1 });
    noteActivePeak();
    stats.granted += 1;
    next.onGrant();
  }
}

function releaseActive(
  key: string,
  outcome: ListMediaSettleOutcome,
  generation?: number,
): boolean {
  const grant = active.get(key);
  if (!grant) return false;
  if (generation != null && grant.generation !== generation) return false;
  grant.consumers -= 1;
  if (grant.consumers > 0) return true;
  active.delete(key);
  if (outcome === "failed") stats.failed += 1;
  else if (outcome === "canceled" || outcome === "released") stats.canceled += 1;
  else {
    stats.settled += 1;
    stats.loaded += 1;
  }
  pump();
  return true;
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
    return () => {};
  }
  const existingPending = pending.get(request.key);
  if (existingPending) {
    existingPending.distancePx = Math.min(
      existingPending.distancePx,
      request.distancePx,
    );
    existingPending.generation = request.generation;
    existingPending.stillEligible = request.stillEligible;
    existingPending.onGrant = request.onGrant;
    stats.deduped += 1;
    return () => {
      const current = pending.get(request.key);
      if (current?.generation === request.generation) {
        pending.delete(request.key);
        stats.canceled += 1;
      }
    };
  }
  const existingActive = active.get(request.key);
  if (existingActive) {
    existingActive.consumers += 1;
    stats.deduped += 1;
    const generation = existingActive.generation;
    return () => {
      releaseActive(request.key, "canceled", generation);
    };
  }
  pending.set(request.key, request);
  stats.queued += 1;
  pump();
  return () => {
    const current = pending.get(request.key);
    if (current?.generation === request.generation) {
      pending.delete(request.key);
      stats.canceled += 1;
      return;
    }
    releaseActive(request.key, "canceled", request.generation);
  };
}

export function settleListMediaPreparation(
  key: string,
  outcome: ListMediaSettleOutcome = "loaded",
  generation?: number,
): void {
  if (releaseActive(key, outcome, generation)) return;
  const pendingRequest = pending.get(key);
  if (!pendingRequest) return;
  if (generation != null && pendingRequest.generation !== generation) return;
  pending.delete(key);
  if (outcome === "failed") stats.failed += 1;
  else if (outcome === "canceled" || outcome === "released") stats.canceled += 1;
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
  stats.canceled = 0;
  stats.loaded = 0;
  stats.maxActive = 0;
}
