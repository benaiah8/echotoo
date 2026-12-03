/**
 * Session-only Feed/Profile published list video coordinator (PV3 / PV3.1 / PV3.7).
 * At most one ACTIVE stream + one WARM candidate. Not persisted; not in dataCache.
 *
 * Phase A.1: visible list hosts register by stable hostId; ACTIVE/WARM claims
 * must present a currently registered hostId (blocks stale cross-host reclaim).
 */

import {
  pausePublishedProcessingListPolling,
  resumePublishedProcessingListPollingIfNeeded,
} from "./publishedProcessingListRevalidator";
import { logPublishedVideoState } from "./publishedVideoStateLog";

export type PublishedListVideoOwnerId = string;
export type PublishedListVideoHostId = string;

/** Stable list-host ids (visibility is separate — these never flip with tab hide). */
export const PUBLISHED_LIST_VIDEO_HOST = {
  home: "home",
  profileOwnCreated: "profile-own-created",
  profileOwnSaved: "profile-own-saved",
  profileOther: "profile-other",
} as const;

type OwnerEntry = {
  ownerId: PublishedListVideoOwnerId;
  hostId: PublishedListVideoHostId;
  onRevoke: () => void;
};

let active: OwnerEntry | null = null;
let warm: OwnerEntry | null = null;
const listeners = new Set<() => void>();

/**
 * Refcount per hostId (StrictMode / duplicate section instances).
 * A host is "registered" when count > 0.
 */
const visibleHostRefCounts = new Map<PublishedListVideoHostId, number>();

/** Bumped on document/app foreground so surfaces re-evaluate IO eligibility. */
let visibilityEpoch = 0;
const visibilityEpochListeners = new Set<() => void>();

/**
 * Phase A.2: notified only when a host crosses registered ↔ unregistered
 * (not on StrictMode mid-refcount bumps). For MediaCarousel useSyncExternalStore.
 */
const hostRegistrationListeners = new Set<() => void>();

function countRegisteredHosts(): number {
  let n = 0;
  for (const c of visibleHostRefCounts.values()) {
    if (c > 0) n += 1;
  }
  return n;
}

function emitHostRegistration(): void {
  for (const fn of Array.from(hostRegistrationListeners)) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

export function isPublishedListVideoHostRegistered(
  hostId: string | null | undefined,
): boolean {
  if (typeof hostId !== "string") return false;
  const id = hostId.trim();
  if (!id) return false;
  return (visibleHostRefCounts.get(id) ?? 0) > 0;
}

/**
 * Media eligibility snapshot for useSyncExternalStore.
 * Missing/blank hostId → eligible (Detail/Create omit the prop).
 * Non-blank hostId → eligible only while that host is registered.
 */
export function isPublishedListVideoHostEligibleForMedia(
  hostId: string | null | undefined,
): boolean {
  if (typeof hostId !== "string") return true;
  const id = hostId.trim();
  if (!id) return true;
  return (visibleHostRefCounts.get(id) ?? 0) > 0;
}

/** Subscribe to host registered↔unregistered transitions (Phase A.2). */
export function subscribePublishedListVideoHostRegistration(
  listener: () => void,
): () => void {
  hostRegistrationListeners.add(listener);
  return () => {
    hostRegistrationListeners.delete(listener);
  };
}

export function getRegisteredPublishedListVideoHostIds(): PublishedListVideoHostId[] {
  const out: PublishedListVideoHostId[] = [];
  for (const [id, c] of visibleHostRefCounts) {
    if (c > 0) out.push(id);
  }
  return out;
}

/**
 * Register a visible list host. Returns unregister (refcount-safe / idempotent
 * after first call). When the host's last registration drops, releases ACTIVE/WARM.
 * When the first host becomes registered after none, bumps visibility epoch.
 */
export function registerPublishedListVideoHost(
  hostId: string,
): () => void {
  const id = typeof hostId === "string" ? hostId.trim() : "";
  if (!id) return () => {};

  const prevRegistered = countRegisteredHosts();
  const prev = visibleHostRefCounts.get(id) ?? 0;
  visibleHostRefCounts.set(id, prev + 1);
  const nextRegistered = countRegisteredHosts();

  if (prevRegistered === 0 && nextRegistered > 0) {
    visibilityEpoch += 1;
    emitVisibilityEpoch();
    logPublishedVideoState("host-register", {
      reason: "first-host",
      ownerId: id,
    });
  } else if (prev === 0) {
    logPublishedVideoState("host-register", {
      reason: "add-host",
      ownerId: id,
    });
  }
  // Notify media subscribers only when this host becomes registered (0 → 1+).
  if (prev === 0) {
    emitHostRegistration();
  }

  let done = false;
  return () => {
    if (done) return;
    done = true;
    const cur = visibleHostRefCounts.get(id) ?? 0;
    if (cur <= 1) {
      visibleHostRefCounts.delete(id);
      logPublishedVideoState("host-unregister", {
        reason: "last-ref",
        ownerId: id,
      });
      emitHostRegistration();
      // Revoke only this host's claims so a still-visible peer host keeps playback.
      // When no hosts remain, releaseAll (same-commit peer register happens after).
      if (countRegisteredHosts() === 0) {
        releaseAllPublishedListVideoOwnership();
      } else {
        releasePublishedListVideoOwnershipForHost(id);
      }
    } else {
      visibleHostRefCounts.set(id, cur - 1);
    }
  };
}

function normalizeClaimHostId(
  hostId: string | null | undefined,
): PublishedListVideoHostId | null {
  if (typeof hostId !== "string") return null;
  const id = hostId.trim();
  return id ? id : null;
}

function rejectClaim(
  kind: "active" | "warm",
  ownerId: PublishedListVideoOwnerId,
  hostId: string | null,
  reason: string,
): null {
  logPublishedVideoState("owner-claim-rejected", {
    reason,
    ownerId,
    hostId: hostId ?? undefined,
    kind,
  });
  return null;
}
function emit(): void {
  for (const fn of Array.from(listeners)) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function emitVisibilityEpoch(): void {
  for (const fn of Array.from(visibilityEpochListeners)) {
    try {
      fn();
    } catch {
      /* ignore */
    }
  }
}

function revokeEntry(entry: OwnerEntry | null): void {
  if (!entry) return;
  logPublishedVideoState("owner-revoke", {
    reason: "revoked",
    ownerId: entry.ownerId,
  });
  try {
    entry.onRevoke();
  } catch {
    /* ignore */
  }
}

export function getPublishedListVideoOwnerId(): PublishedListVideoOwnerId | null {
  return active?.ownerId ?? null;
}

export function getPublishedListVideoWarmOwnerId(): PublishedListVideoOwnerId | null {
  return warm?.ownerId ?? null;
}

export function getPublishedListVisibilityEpoch(): number {
  return visibilityEpoch;
}

export function subscribePublishedListVideoOwner(
  listener: () => void,
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribePublishedListVisibilityEpoch(
  listener: () => void,
): () => void {
  visibilityEpochListeners.add(listener);
  return () => {
    visibilityEpochListeners.delete(listener);
  };
}

/**
 * Claim exclusive ACTIVE playback. Revokes any previous active synchronously.
 * If the same id was warm, clears warm without calling warm onRevoke (promotion).
 * Requires a registered list hostId (Phase A.1). Returns null when rejected.
 */
export function requestPublishedListVideoOwnership(options: {
  ownerId: PublishedListVideoOwnerId;
  onRevoke: () => void;
  /** Stable list host that is requesting ownership (must be registered). */
  hostId?: string | null;
}): { release: () => void; promotedFromWarm: boolean } | null {
  const { ownerId, onRevoke } = options;
  const hostId = normalizeClaimHostId(options.hostId);
  if (!hostId || !isPublishedListVideoHostRegistered(hostId)) {
    return rejectClaim(
      "active",
      ownerId,
      hostId,
      !hostId ? "missing-host-id" : "host-not-registered",
    );
  }

  let promotedFromWarm = false;

  if (warm?.ownerId === ownerId) {
    // Promote: drop warm slot silently (player keeps HLS).
    warm = null;
    promotedFromWarm = true;
  }

  if (active?.ownerId === ownerId) {
    active.onRevoke = onRevoke;
    active.hostId = hostId;
    emit();
    logPublishedVideoState("owner-claim", {
      reason: "reaffirm",
      ownerId,
      promotedFromWarm,
      hostId,
    });
    return {
      release: () => {
        if (active?.ownerId === ownerId) {
          active = null;
          logPublishedVideoState("owner-release", {
            reason: "release",
            ownerId,
          });
          emit();
        }
      },
      promotedFromWarm,
    };
  }

  const prevActive = active;
  active = { ownerId, hostId, onRevoke };
  revokeEntry(prevActive);
  emit();
  logPublishedVideoState("owner-claim", {
    reason: promotedFromWarm ? "promote-warm" : "claim",
    ownerId,
    promotedFromWarm,
    hostId,
  });

  return {
    release: () => {
      if (active?.ownerId === ownerId) {
        active = null;
        logPublishedVideoState("owner-release", {
          reason: "release",
          ownerId,
        });
        emit();
      }
    },
    promotedFromWarm,
  };
}

/**
 * Claim exclusive WARM prebuffer. Revokes prior warm. No-op claim if already active.
 * Requires a registered list hostId (Phase A.1).
 */
export function requestPublishedListVideoWarmOwnership(options: {
  ownerId: PublishedListVideoOwnerId;
  onRevoke: () => void;
  hostId?: string | null;
}): { release: () => void } | null {
  const { ownerId, onRevoke } = options;
  const hostId = normalizeClaimHostId(options.hostId);
  if (!hostId || !isPublishedListVideoHostRegistered(hostId)) {
    return rejectClaim(
      "warm",
      ownerId,
      hostId,
      !hostId ? "missing-host-id" : "host-not-registered",
    );
  }

  // Active already owns playback — no separate warm.
  if (active?.ownerId === ownerId) {
    return null;
  }

  if (warm?.ownerId === ownerId) {
    warm.onRevoke = onRevoke;
    warm.hostId = hostId;
    return {
      release: () => {
        if (warm?.ownerId === ownerId) {
          warm = null;
          emit();
        }
      },
    };
  }

  const prevWarm = warm;
  warm = { ownerId, hostId, onRevoke };
  revokeEntry(prevWarm);
  emit();

  return {
    release: () => {
      if (warm?.ownerId === ownerId) {
        warm = null;
        emit();
      }
    },
  };
}
export function releasePublishedListVideoOwnership(
  ownerId: PublishedListVideoOwnerId,
): void {
  if (active?.ownerId !== ownerId) return;
  const prev = active;
  active = null;
  logPublishedVideoState("owner-release", {
    reason: "release-id",
    ownerId,
  });
  revokeEntry(prev);
  emit();
}

export function releasePublishedListVideoWarmOwnership(
  ownerId: PublishedListVideoOwnerId,
): void {
  if (warm?.ownerId !== ownerId) return;
  const prev = warm;
  warm = null;
  revokeEntry(prev);
  emit();
}

/**
 * Revoke ACTIVE/WARM only when claimed under `hostId`.
 * Used when a host unregisters while another host remains visible.
 */
export function releasePublishedListVideoOwnershipForHost(
  hostId: PublishedListVideoHostId,
): void {
  const id = typeof hostId === "string" ? hostId.trim() : "";
  if (!id) return;
  let changed = false;
  if (active?.hostId === id) {
    const prev = active;
    active = null;
    logPublishedVideoState("owner-release", {
      reason: "host-unregister",
      ownerId: prev.ownerId,
      hostId: id,
    });
    revokeEntry(prev);
    changed = true;
  }
  if (warm?.hostId === id) {
    const prev = warm;
    warm = null;
    logPublishedVideoState("owner-release", {
      reason: "host-unregister-warm",
      ownerId: prev.ownerId,
      hostId: id,
    });
    revokeEntry(prev);
    changed = true;
  }
  if (changed) emit();
}

/** Drop active + warm (Detail open, route change, document hidden). */
export function releaseAllPublishedListVideoOwnership(): void {
  const prevActive = active;
  const prevWarm = warm;
  active = null;
  warm = null;
  if (prevActive || prevWarm) {
    logPublishedVideoState("owner-release-all", {
      reason: "release-all",
      ownerId: prevActive?.ownerId,
      warmOwnerId: prevWarm?.ownerId,
    });
  }
  revokeEntry(prevActive);
  revokeEntry(prevWarm);
  if (prevActive || prevWarm) emit();
}

function onPublishedListBackground(): void {
  releaseAllPublishedListVideoOwnership();
  pausePublishedProcessingListPolling();
}

function onPublishedListForeground(): void {
  visibilityEpoch += 1;
  resumePublishedProcessingListPollingIfNeeded();
  emitVisibilityEpoch();
}

let documentVisibilityHooked = false;
let capacitorAppHooked = false;

/** Install once: document.hidden tears down active + warm; visible bumps epoch. */
export function ensurePublishedListVideoDocumentVisibilityCleanup(): void {
  if (typeof document !== "undefined" && !documentVisibilityHooked) {
    documentVisibilityHooked = true;
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        onPublishedListBackground();
      } else {
        onPublishedListForeground();
      }
    });
  }

  if (capacitorAppHooked) return;
  capacitorAppHooked = true;
  void (async () => {
    try {
      const { App } = await import("@capacitor/app");
      await App.addListener("appStateChange", ({ isActive }) => {
        if (!isActive) {
          onPublishedListBackground();
        } else {
          onPublishedListForeground();
        }
      });
    } catch {
      /* web / unavailable — document.visibility remains */
    }
  })();
}

export function publishedListVideoOwnerId(
  postId: string,
  mediaKey: string,
): PublishedListVideoOwnerId {
  return `${postId.trim()}:${mediaKey}`;
}

export function __resetPublishedListVideoCoordinatorForTests(): void {
  active = null;
  warm = null;
  listeners.clear();
  visibleHostRefCounts.clear();
  visibilityEpoch = 0;
  visibilityEpochListeners.clear();
  hostRegistrationListeners.clear();
  documentVisibilityHooked = false;
  capacitorAppHooked = false;
}

/** Test helper — simulate foreground epoch bump without DOM. */
export function __bumpPublishedListVisibilityEpochForTests(): void {
  visibilityEpoch += 1;
  emitVisibilityEpoch();
}
