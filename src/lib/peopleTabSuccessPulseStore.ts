/**
 * One-shot People-tab icon pulse after confirmed Duo / Group / Open Plan create.
 * Epoch-only signal — no payload, no polling, no retained navigation side effects.
 */

export type PeopleTabSuccessPulseKind = "duo" | "group" | "open_plan";

type PeopleTabSuccessPulse = {
  epoch: number;
  kind: PeopleTabSuccessPulseKind;
  requestedAt: number;
};

let pulse: PeopleTabSuccessPulse | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      /* ignore */
    }
  }
}

export function subscribePeopleTabSuccessPulse(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Snapshot for useSyncExternalStore — changes only when a new success is queued. */
export function getPeopleTabSuccessPulseEpoch(): number {
  return pulse?.epoch ?? 0;
}

/** Queue a brief People-icon acknowledgement after confirmed create/join success. */
export function requestPeopleTabSuccessPulse(
  kind: PeopleTabSuccessPulseKind
): void {
  pulse = {
    epoch: (pulse?.epoch ?? 0) + 1,
    kind,
    requestedAt: Date.now(),
  };
  emit();
}

/** Test helper. */
export function __resetPeopleTabSuccessPulseForTests(): void {
  pulse = null;
  emit();
}

/** Test helper. */
export function __getPeopleTabSuccessPulseForTests(): PeopleTabSuccessPulse | null {
  return pulse;
}
