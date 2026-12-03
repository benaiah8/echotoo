/**
 * Per-post snapshot fetch generations for engagement Realtime.
 *
 * Emit rule: a successful snapshot may apply when its fetch gen is strictly
 * greater than the last successfully emitted gen. A failed/null newer fetch
 * must not block an older in-flight success from emitting.
 */

export type SnapshotGenState = {
  /** Highest fetch generation started per post. */
  latestStarted: Map<string, number>;
  /** Highest generation that successfully emitted per post. */
  lastEmitted: Map<string, number>;
};

export function createSnapshotGenState(): SnapshotGenState {
  return {
    latestStarted: new Map(),
    lastEmitted: new Map(),
  };
}

export function clearSnapshotGenState(state: SnapshotGenState): void {
  state.latestStarted.clear();
  state.lastEmitted.clear();
}

/** Begin a fetch; returns the new generation for this attempt. */
export function beginSnapshotFetch(
  state: SnapshotGenState,
  postId: string
): number {
  const gen = (state.latestStarted.get(postId) ?? 0) + 1;
  state.latestStarted.set(postId, gen);
  return gen;
}

/**
 * Whether a completed fetch may emit. Does not mutate state.
 * Null/invalid snaps never emit. Older-than-emitted gens never overwrite.
 */
export function canEmitSnapshot(
  state: SnapshotGenState,
  postId: string,
  fetchGen: number,
  hasValidSnap: boolean
): boolean {
  if (!hasValidSnap) return false;
  if (!Number.isFinite(fetchGen) || fetchGen <= 0) return false;
  const last = state.lastEmitted.get(postId) ?? 0;
  return fetchGen > last;
}

/** Record that this generation was successfully emitted. */
export function markSnapshotEmitted(
  state: SnapshotGenState,
  postId: string,
  fetchGen: number
): void {
  const last = state.lastEmitted.get(postId) ?? 0;
  if (fetchGen > last) {
    state.lastEmitted.set(postId, fetchGen);
  }
}
