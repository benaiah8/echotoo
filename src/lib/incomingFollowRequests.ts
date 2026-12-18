/**
 * Viewer-scoped incoming follow requests.
 * The follows row is the list. Notifications are history.
 * A resolved id stays out of this snapshot until a current read no longer returns it.
 */

import { getProfileCached } from "./profileCache";
import { supabase } from "./supabaseClient";
import {
  getSessionGeneration,
  sessionStillOwns,
} from "./sessionOwnership";

export type IncomingFollowRow = {
  followerId: string;
  followingId: string;
  createdAt: string;
  userId: string | null;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  /** Compact Echo from profiles (Arch-5B). Absent when unknown. */
  echoPreset?: string | null;
};

/** Arch-5B: pure hydrate of one incoming row from profile/cache/previous. */
export function mapIncomingFollowIdentity(args: {
  followerId: string;
  followingId: string;
  createdAt: string;
  profile?: {
    user_id?: string | null;
    username?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
    echo_preset?: string | null;
  } | null;
  cached?: {
    user_id?: string | null;
    username?: string | null;
    display_name?: string | null;
    avatar_url?: string | null;
    echo_preset?: string | null;
  } | null;
  previous?: IncomingFollowRow | null;
}): IncomingFollowRow {
  const { profile, cached, previous } = args;
  const next: IncomingFollowRow = {
    followerId: args.followerId,
    followingId: args.followingId,
    createdAt: args.createdAt,
    userId: profile?.user_id ?? cached?.user_id ?? previous?.userId ?? null,
    username: profile?.username ?? cached?.username ?? previous?.username ?? null,
    displayName:
      profile?.display_name ??
      cached?.display_name ??
      previous?.displayName ??
      null,
    avatarUrl:
      profile?.avatar_url ?? cached?.avatar_url ?? previous?.avatarUrl ?? null,
  };
  if (profile && Object.prototype.hasOwnProperty.call(profile, "echo_preset")) {
    next.echoPreset = profile.echo_preset ?? null;
  } else if (
    cached &&
    Object.prototype.hasOwnProperty.call(cached, "echo_preset")
  ) {
    next.echoPreset = cached.echo_preset ?? null;
  } else if (
    previous &&
    Object.prototype.hasOwnProperty.call(previous, "echoPreset")
  ) {
    next.echoPreset = previous.echoPreset ?? null;
  }
  return next;
}

export type IncomingFollowPhase = "cold" | "ready" | "error";

export type IncomingFollowSnapshot = {
  profileId: string | null;
  generation: number;
  revision: number;
  phase: IncomingFollowPhase;
  confirmedEmpty: boolean;
  hydrated: boolean;
  rows: IncomingFollowRow[];
  updatedAt: number;
};

const FRESH_MS = 15_000;

type ServerRow = {
  followerId: string;
  followingId: string;
  createdAt: string;
};

const listeners = new Set<() => void>();
let revision = 0;
let suppressed = new Set<string>();
let snapshot: IncomingFollowSnapshot = emptySnapshot(0);
let inflight: Promise<IncomingFollowSnapshot> | null = null;
let inflightHydrate = false;

function emptySnapshot(generation: number): IncomingFollowSnapshot {
  return {
    profileId: null,
    generation,
    revision,
    phase: "cold",
    confirmedEmpty: false,
    hydrated: false,
    rows: [],
    updatedAt: 0,
  };
}

function emit(): void {
  listeners.forEach((listener) => listener());
}

export function subscribeIncomingFollowRequests(
  listener: () => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function readIncomingFollowRequests(): IncomingFollowSnapshot {
  return snapshot;
}

export function incomingFollowPendingCount(): number | null {
  if (snapshot.phase === "cold") return null;
  return snapshot.rows.length;
}

export function newestCachedIncomingFollowMs(): number | null {
  if (snapshot.phase !== "ready" && snapshot.rows.length === 0) return null;
  let newest: number | null = null;
  for (const row of snapshot.rows) {
    const ms = Date.parse(row.createdAt);
    if (!Number.isFinite(ms)) continue;
    newest = newest == null ? ms : Math.max(newest, ms);
  }
  return newest;
}

export function reconcileIncomingFollowRows(
  serverRows: readonly ServerRow[],
  hidden: ReadonlySet<string>,
  readRevision: number,
  currentRevision: number
): { rows: ServerRow[]; hidden: Set<string> } {
  const serverIds = new Set(serverRows.map((row) => row.followerId));
  if (readRevision === currentRevision) {
    return { rows: [...serverRows], hidden: new Set() };
  }
  const nextHidden = new Set(hidden);
  for (const id of hidden) {
    if (!serverIds.has(id)) nextHidden.delete(id);
  }
  return {
    rows: serverRows.filter((row) => !nextHidden.has(row.followerId)),
    hidden: nextHidden,
  };
}

export function noteIncomingFollowResolved(followerId: string): void {
  if (!followerId) return;
  const generation = getSessionGeneration();
  if (snapshot.phase !== "cold" && snapshot.generation !== generation) return;
  revision += 1;
  suppressed = new Set(suppressed);
  suppressed.add(followerId);
  snapshot = {
    ...snapshot,
    revision,
    rows: snapshot.rows.filter((row) => row.followerId !== followerId),
    confirmedEmpty: snapshot.phase === "ready" && snapshot.rows.length <= 1,
    updatedAt: Date.now(),
  };
  emit();
}

function publish(next: IncomingFollowSnapshot): void {
  snapshot = next;
  emit();
}

async function fetchIncoming(
  hydrate: boolean
): Promise<IncomingFollowSnapshot> {
  const generation = getSessionGeneration();
  const readRevision = revision;
  if (snapshot.generation !== generation) {
    suppressed = new Set();
    publish(emptySnapshot(generation));
  }
  const { getViewerId } = await import("../api/services/follows");
  const profileId = await getViewerId();
  if (!profileId || !sessionStillOwns(generation)) {
    return snapshot;
  }
  const { data, error } = await supabase
    .from("follows")
    .select("follower_id, following_id, created_at")
    .eq("following_id", profileId)
    .eq("status", "pending");
  if (!sessionStillOwns(generation)) return snapshot;
  if (error) {
    publish({
      ...snapshot,
      profileId,
      generation,
      revision,
      phase: "error",
      confirmedEmpty: false,
      updatedAt: Date.now(),
    });
    return snapshot;
  }
  const serverRows: ServerRow[] = (data ?? []).map((row) => ({
    followerId: row.follower_id,
    followingId: row.following_id,
    createdAt: row.created_at,
  }));
  const reconciled = reconcileIncomingFollowRows(
    serverRows,
    suppressed,
    readRevision,
    revision
  );
  suppressed = reconciled.hidden;
  let profiles = new Map<
    string,
    {
      user_id: string | null;
      username: string | null;
      display_name: string | null;
      avatar_url: string | null;
      echo_preset?: string | null;
    }
  >();
  let hydrated = false;
  if (hydrate && reconciled.rows.length > 0) {
    const { data: profileRows, error: profileError } = await supabase
      .from("profiles")
      .select("id, user_id, username, display_name, avatar_url, echo_preset")
      .in(
        "id",
        reconciled.rows.map((row) => row.followerId)
      );
    if (!sessionStillOwns(generation)) return snapshot;
    if (profileError) {
      publish({
        ...snapshot,
        profileId,
        generation,
        revision,
        phase: "error",
        confirmedEmpty: false,
        rows: reconciled.rows.map((row) => ({
          ...row,
          userId: null,
          username: null,
          displayName: null,
          avatarUrl: null,
          echoPreset: null,
        })),
        hydrated: false,
        updatedAt: Date.now(),
      });
      return snapshot;
    }
    profiles = new Map((profileRows ?? []).map((profile) => [profile.id, profile]));
    hydrated = true;
  } else if (reconciled.rows.length === 0) {
    hydrated = hydrate;
  }
  const settled = reconcileIncomingFollowRows(
    reconciled.rows,
    suppressed,
    readRevision,
    revision
  );
  suppressed = settled.hidden;
  if (!sessionStillOwns(generation)) return snapshot;
  publish({
    profileId,
    generation,
    revision,
    phase: "ready",
    confirmedEmpty: settled.rows.length === 0,
    hydrated: hydrated || snapshot.hydrated,
    rows: settled.rows.map((row) => {
      const profile = profiles.get(row.followerId);
      const cached = profile ? null : getProfileCached(row.followerId);
      const previous = snapshot.rows.find(
        (item) => item.followerId === row.followerId,
      );
      return mapIncomingFollowIdentity({
        followerId: row.followerId,
        followingId: row.followingId,
        createdAt: row.createdAt,
        profile,
        cached,
        previous,
      });
    }),
    updatedAt: Date.now(),
  });
  return snapshot;
}

export async function loadIncomingFollowRequests(options?: {
  hydrate?: boolean;
  force?: boolean;
}): Promise<IncomingFollowSnapshot> {
  const hydrate = options?.hydrate === true;
  const fresh =
    !options?.force &&
    snapshot.phase === "ready" &&
    snapshot.generation === getSessionGeneration() &&
    Date.now() - snapshot.updatedAt < FRESH_MS &&
    (!hydrate || snapshot.hydrated || snapshot.rows.length === 0);
  if (fresh) return snapshot;
  if (inflight && (!hydrate || inflightHydrate)) return inflight;
  inflightHydrate = hydrate;
  inflight = fetchIncoming(hydrate).finally(() => {
    inflight = null;
    inflightHydrate = false;
  });
  return inflight;
}

export function __resetIncomingFollowRequestsForTests(): void {
  revision = 0;
  suppressed = new Set();
  snapshot = emptySnapshot(0);
  inflight = null;
  inflightHydrate = false;
  listeners.clear();
}
