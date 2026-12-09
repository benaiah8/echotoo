import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dataCache } from "./dataCache";
import {
  __resetCollectionMembershipForTests,
  commitCollectionReconcile,
  getCollectionMembership,
  nextCollectionWindow,
  noteCollectionReconcileFailed,
  readSavedCollectionCache,
  recordCollectionMembershipChange,
  shouldRequestCollectionReconcile,
  withoutMembershipIds,
  writeSavedDisplayCache,
} from "./collectionMembership";
import {
  readPersistedProfilePosts,
  writePersistedProfilePosts,
} from "./profilePostListCache";
import {
  __resetSessionOwnershipForTests,
  applyBootstrapSession,
  applySessionAuthEvent,
  getSessionGeneration,
} from "./sessionOwnership";
import type { FeedItem } from "../api/queries/getPublicFeed";

function post(id: string): FeedItem {
  return { id, type: "experience", effective_like_count: 12, like_count: 4 } as FeedItem;
}

describe("saved collection membership", () => {
  const memory = new Map<string, string>();

  beforeEach(() => {
    memory.clear();
    __resetSessionOwnershipForTests();
    __resetCollectionMembershipForTests();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => memory.set(key, value),
      removeItem: (key: string) => memory.delete(key),
      clear: () => memory.clear(),
      key: (index: number) => [...memory.keys()][index] ?? null,
      get length() {
        return memory.size;
      },
    });
    applyBootstrapSession("user-a");
  });

  afterEach(() => {
    dataCache.delete("profile_saved_user-a");
    dataCache.delete("profile_saved_user-b");
    vi.unstubAllGlobals();
    __resetCollectionMembershipForTests();
    __resetSessionOwnershipForTests();
  });

  it("keeps a second save out of an initialized snapshot until reconciliation", () => {
    writePersistedProfilePosts("saved", "user-a", [post("post-1")]);
    const generation = getSessionGeneration();
    expect(
      recordCollectionMembershipChange({
        collection: "saved",
        userId: "user-a",
        postId: "post-2",
        member: true,
        generation,
      })
    ).toBe(true);
    const cached = readSavedCollectionCache("user-a");
    expect(cached.items?.map((item) => item.id)).toEqual(["post-1"]);
    expect(cached.stale).toBe(true);
    expect(cached.items?.some((item) => item.id === "post-2")).toBe(false);
    expect(shouldRequestCollectionReconcile({
      membership: getCollectionMembership("saved", "user-a"),
      visible: false,
      becameVisible: false,
    })).toBe(false);
  });

  it("falls back to the persisted snapshot after the memory cache is cleared", () => {
    writePersistedProfilePosts("saved", "user-a", [post("post-1")]);
    dataCache.set("profile_saved_user-a", [post("post-1")], 1000);
    dataCache.delete("profile_saved_user-a");
    expect(readSavedCollectionCache("user-a").items?.map((item) => item.id)).toEqual([
      "post-1",
    ]);
  });

  it("removes an unsaved id from the mounted list and from the snapshot", () => {
    writePersistedProfilePosts("saved", "user-a", [post("post-1"), post("post-2")]);
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-2",
      member: false,
      generation,
    });
    const shown = withoutMembershipIds(
      [post("post-1"), post("post-2")],
      getCollectionMembership("saved", "user-a").removedIds
    );
    expect(shown.map((item) => item.id)).toEqual(["post-1"]);
    expect(readPersistedProfilePosts("saved", "user-a")?.items.map((item) => item.id)).toEqual([
      "post-1",
    ]);
    expect(readPersistedProfilePosts("saved", "user-a")?.stale).toBe(true);
  });

  it("persists a confirmed empty collection after the last post is unsaved", () => {
    writePersistedProfilePosts("saved", "user-a", [post("post-1")]);
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-1",
      member: false,
      generation,
    });
    expect(readPersistedProfilePosts("saved", "user-a")?.items).toEqual([]);
    expect(readPersistedProfilePosts("saved", "user-a")?.confirmedEmpty).toBe(false);
    const revision = getCollectionMembership("saved", "user-a").revision;
    expect(
      commitCollectionReconcile({
        collection: "saved",
        userId: "user-a",
        revision,
        generation,
        items: [],
      })
    ).toBe("committed");
    const restored = readSavedCollectionCache("user-a");
    expect(restored.confirmedEmpty).toBe(true);
    expect(restored.items).toEqual([]);
    expect(restored.stale).toBe(false);
  });

  it("coalesces hidden saves into one visible reconciliation", () => {
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-1",
      member: true,
      generation,
    });
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-2",
      member: true,
      generation,
    });
    const hidden = getCollectionMembership("saved", "user-a");
    expect(hidden.revision).toBe(2);
    expect(
      shouldRequestCollectionReconcile({
        membership: hidden,
        visible: false,
        becameVisible: false,
      })
    ).toBe(false);
    expect(
      shouldRequestCollectionReconcile({
        membership: hidden,
        visible: true,
        becameVisible: true,
      })
    ).toBe(true);
  });

  it("rejects an older reconciliation and a superseded session", () => {
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-1",
      member: true,
      generation,
    });
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-2",
      member: true,
      generation,
    });
    const current = getCollectionMembership("saved", "user-a").revision;
    expect(
      commitCollectionReconcile({
        collection: "saved",
        userId: "user-a",
        revision: current - 1,
        generation,
        items: [post("post-1")],
      })
    ).toBe("stale");
    expect(readPersistedProfilePosts("saved", "user-a")?.stale).not.toBe(false);
    applySessionAuthEvent("SIGNED_IN", "user-b");
    expect(
      commitCollectionReconcile({
        collection: "saved",
        userId: "user-a",
        revision: current,
        generation,
        items: [post("post-1"), post("post-2")],
      })
    ).toBe("superseded");
    expect(
      recordCollectionMembershipChange({
        collection: "saved",
        userId: "user-a",
        postId: "post-3",
        member: true,
        generation,
      })
    ).toBe(false);
  });

  it("keeps the collection dirty after a failed reconciliation and retries once when shown again", () => {
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-1",
      member: true,
      generation,
    });
    const membership = getCollectionMembership("saved", "user-a");
    noteCollectionReconcileFailed("saved", "user-a", membership.revision);
    const failed = getCollectionMembership("saved", "user-a");
    expect(
      shouldRequestCollectionReconcile({
        membership: failed,
        visible: true,
        becameVisible: false,
      })
    ).toBe(false);
    expect(
      shouldRequestCollectionReconcile({
        membership: failed,
        visible: true,
        becameVisible: true,
      })
    ).toBe(true);
    expect(readSavedCollectionCache("user-a").confirmedEmpty).toBe(false);
  });

  it("replaces the loaded window instead of keeping an unsaved tail", () => {
    const fresh = [post("post-3"), post("post-1")];
    const window = nextCollectionWindow(
      [...fresh, post("post-1")],
      2
    );
    expect(window.items.map((item) => item.id)).toEqual(["post-3", "post-1"]);
    expect(window.nextOffset).toBe(2);
    expect(window.hasMore).toBe(true);
    const done = nextCollectionWindow([post("post-3")], 2);
    expect(done.hasMore).toBe(false);
    expect(done.items.map((item) => item.id)).toEqual(["post-3"]);
    expect(nextCollectionWindow([], 2)).toEqual({
      items: [],
      nextOffset: 0,
      hasMore: false,
    });
  });

  it("does not let an older display write replace a committed snapshot", () => {
    const generation = getSessionGeneration();
    recordCollectionMembershipChange({
      collection: "saved",
      userId: "user-a",
      postId: "post-1",
      member: true,
      generation,
    });
    const revision = getCollectionMembership("saved", "user-a").revision;
    commitCollectionReconcile({
      collection: "saved",
      userId: "user-a",
      revision,
      generation,
      items: [post("post-1"), post("post-2")],
    });
    expect(writeSavedDisplayCache("user-a", [post("post-1")], "display", revision)).toBe(
      false
    );
    expect(readSavedCollectionCache("user-a").items?.map((item) => item.id)).toEqual([
      "post-1",
      "post-2",
    ]);
    expect(displayedLike(readSavedCollectionCache("user-a").items?.[0])).toBe(12);
  });

  it("does not request a hidden collection and does not clear the Home feed on save", () => {
    const saved = readFileSync(
      join(process.cwd(), "src/api/services/savedPosts.ts"),
      "utf8"
    );
    const invalidation = readFileSync(
      join(process.cwd(), "src/lib/cacheInvalidation.ts"),
      "utf8"
    );
    const profile = readFileSync(
      join(process.cwd(), "src/sections/profile/OwnProfilePostsSection.tsx"),
      "utf8"
    );
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8"
    );
    expect(saved).not.toContain("saved_posts_cache");
    expect(saved).not.toContain("export async function getSavedPosts(");
    const saveFn = saved.slice(
      saved.indexOf("export async function savePost"),
      saved.indexOf("export async function unsavePost")
    );
    expect(saveFn.indexOf("viewerMutationWasSuperseded")).toBeLessThan(
      saveFn.indexOf("recordCollectionMembershipChange")
    );
    expect(saveFn.indexOf("if (!error)")).toBeLessThan(
      saveFn.indexOf("recordCollectionMembershipChange")
    );
    const saveInvalidation = invalidation.slice(
      invalidation.indexOf("export function invalidateOnSave"),
      invalidation.indexOf("export function invalidateOnRSVP")
    );
    expect(saveInvalidation).not.toContain("clearFeedCache");
    expect(profile).toContain("backgroundRevalidateOnMount");
    expect(profile).toContain("collectionMembership={savedMembership}");
    expect(feed).toContain("shouldRequestCollectionReconcile");
    expect(feed).toContain("nextCollectionWindow");
  });
});

function displayedLike(item: FeedItem | undefined): number | null {
  if (!item || typeof item.effective_like_count !== "number") return null;
  return item.effective_like_count;
}
