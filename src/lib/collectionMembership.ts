/**
 * Collection membership is not the bookmark flag.
 * A successful save or unsave bumps one revision per collection and viewer.
 * Hidden surfaces record the revision and do not fetch. The next visible
 * reconciliation loads the authoritative window once. Older completions
 * cannot publish over a newer revision or a newer session.
 */
import { dataCache } from "./dataCache";
import {
  readPersistedProfilePosts,
  writePersistedProfilePosts,
  type ProfilePostListPersistedPayload,
} from "./profilePostListCache";
import { sessionStillOwns } from "./sessionOwnership";
import type { FeedItem } from "../api/queries/getPublicFeed";

export type MembershipCollection = "saved";

export type CollectionMembership = {
  revision: number;
  reconciledRevision: number;
  failedRevision: number;
  removedIds: readonly string[];
  generation: number;
};

const EMPTY: CollectionMembership = {
  revision: 0,
  reconciledRevision: 0,
  failedRevision: 0,
  removedIds: [],
  generation: 0,
};

const entries = new Map<string, CollectionMembership>();
const listeners = new Set<() => void>();

function storageKey(collection: MembershipCollection, userId: string): string {
  return `${collection}:${userId}`;
}

function notify(): void {
  for (const listener of listeners) listener();
}

export function subscribeCollectionMembership(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getCollectionMembership(
  collection: MembershipCollection,
  userId: string
): CollectionMembership {
  if (!userId) return EMPTY;
  return entries.get(storageKey(collection, userId)) ?? EMPTY;
}

export function __resetCollectionMembershipForTests(): void {
  entries.clear();
  notify();
}

export function recordCollectionMembershipChange(args: {
  collection: MembershipCollection;
  userId: string;
  postId: string;
  member: boolean;
  generation: number;
}): boolean {
  if (!args.userId || !args.postId) return false;
  if (!sessionStillOwns(args.generation)) return false;
  const id = storageKey(args.collection, args.userId);
  const prev = entries.get(id) ?? EMPTY;
  const removed = new Set(prev.removedIds);
  if (args.member) removed.delete(args.postId);
  else removed.add(args.postId);
  const next: CollectionMembership = {
    revision: prev.revision + 1,
    reconciledRevision: prev.reconciledRevision,
    failedRevision: 0,
    removedIds: [...removed],
    generation: args.generation,
  };
  entries.set(id, next);
  if (args.collection === "saved") {
    markSavedSnapshotStale(args.userId, next.revision, next.removedIds);
  }
  notify();
  return true;
}

export function collectionNeedsReconcile(
  collection: MembershipCollection,
  userId: string
): boolean {
  const entry = getCollectionMembership(collection, userId);
  return entry.revision > entry.reconciledRevision;
}

/**
 * Hidden mutations coalesce into the current revision. A failed visible
 * attempt does not retry until the collection is shown again or a newer
 * mutation arrives.
 */
export function shouldRequestCollectionReconcile(args: {
  membership: CollectionMembership;
  visible: boolean;
  becameVisible: boolean;
}): boolean {
  if (!args.visible) return false;
  if (args.membership.revision <= args.membership.reconciledRevision) return false;
  if (
    args.membership.failedRevision === args.membership.revision &&
    !args.becameVisible
  ) {
    return false;
  }
  return true;
}

export function noteCollectionReconcileFailed(
  collection: MembershipCollection,
  userId: string,
  revision: number
): void {
  const id = storageKey(collection, userId);
  const entry = entries.get(id);
  if (!entry || entry.revision !== revision) return;
  entries.set(id, { ...entry, failedRevision: revision });
  notify();
}

export function commitCollectionReconcile(args: {
  collection: MembershipCollection;
  userId: string;
  revision: number;
  generation: number;
  items: FeedItem[];
}): "committed" | "stale" | "superseded" {
  if (!sessionStillOwns(args.generation)) return "superseded";
  const id = storageKey(args.collection, args.userId);
  const entry = entries.get(id);
  if (!entry || args.revision !== entry.revision) return "stale";
  entries.set(id, {
    ...entry,
    reconciledRevision: args.revision,
    failedRevision: 0,
    removedIds: [],
    generation: args.generation,
  });
  if (args.collection === "saved") {
    commitSavedSnapshot(args.userId, args.items, args.revision);
  }
  notify();
  return "committed";
}

export function nextCollectionWindow<T extends { id: string }>(
  fresh: readonly T[],
  requestedLimit: number
): { items: T[]; nextOffset: number; hasMore: boolean } {
  const items: T[] = [];
  const seen = new Set<string>();
  for (const item of fresh) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    items.push(item);
  }
  return {
    items,
    nextOffset: items.length,
    hasMore: items.length > 0 && items.length === requestedLimit,
  };
}

export function withoutMembershipIds<T extends { id: string }>(
  items: readonly T[],
  removedIds: readonly string[]
): T[] {
  if (removedIds.length === 0) return items as T[];
  const drop = new Set(removedIds);
  return items.filter((item) => !drop.has(item.id));
}

function savedCacheKey(userId: string): string {
  return `profile_saved_${userId}`;
}

function markSavedSnapshotStale(
  userId: string,
  revision: number,
  removedIds: readonly string[]
): void {
  const existing = readPersistedProfilePosts("saved", userId);
  if (!existing) return;
  const drop = new Set(removedIds);
  const items = existing.items.filter((item) => !drop.has(item.id));
  writePersistedProfilePosts("saved", userId, items, {
    stale: true,
    confirmedEmpty: false,
    membershipRevision: revision,
  });
}

function commitSavedSnapshot(
  userId: string,
  items: FeedItem[],
  revision: number
): void {
  writeSavedDisplayCache(userId, items, "reconcile", revision);
}

/**
 * Display writes may refresh memory. They must not replace a snapshot that a
 * newer membership revision or a completed reconciliation already owns.
 * Only the matching reconciliation commit publishes a fresh snapshot,
 * including a confirmed empty list.
 */
export function writeSavedDisplayCache(
  userId: string,
  items: FeedItem[],
  source: "display" | "reconcile",
  revision = getCollectionMembership("saved", userId).revision
): boolean {
  if (!userId) return false;
  const entry = getCollectionMembership("saved", userId);
  if (revision !== entry.revision) return false;
  const page = items.slice(0, 20);
  const dirty = entry.revision > entry.reconciledRevision;
  if (source === "display") {
    if (dirty) {
      dataCache.set(savedCacheKey(userId), page, 30 * 60 * 1000);
      return true;
    }
    if (entry.revision > 0) return false;
    if (page.length === 0) return true;
    dataCache.set(savedCacheKey(userId), page, 30 * 60 * 1000);
    writePersistedProfilePosts("saved", userId, page, {
      stale: false,
      confirmedEmpty: false,
      membershipRevision: entry.revision,
    });
    return true;
  }
  if (dirty) return false;
  dataCache.set(savedCacheKey(userId), page, 30 * 60 * 1000);
  writePersistedProfilePosts("saved", userId, page, {
    stale: false,
    confirmedEmpty: page.length === 0,
    membershipRevision: entry.revision,
  });
  return true;
}

export function readSavedCollectionCache(userId: string): {
  items: FeedItem[] | null;
  confirmedEmpty: boolean;
  stale: boolean;
} {
  const persisted: ProfilePostListPersistedPayload | null =
    readPersistedProfilePosts("saved", userId);
  if (persisted?.confirmedEmpty && !persisted.stale) {
    return { items: [], confirmedEmpty: true, stale: false };
  }
  const memory = dataCache.get<FeedItem[]>(savedCacheKey(userId));
  if (Array.isArray(memory) && memory.length > 0) {
    return {
      items: memory,
      confirmedEmpty: false,
      stale: Boolean(persisted?.stale) || collectionNeedsReconcile("saved", userId),
    };
  }
  if (persisted?.items.length) {
    return {
      items: persisted.items,
      confirmedEmpty: false,
      stale: Boolean(persisted.stale),
    };
  }
  if (persisted?.stale) {
    return { items: [], confirmedEmpty: false, stale: true };
  }
  return { items: null, confirmedEmpty: false, stale: false };
}
