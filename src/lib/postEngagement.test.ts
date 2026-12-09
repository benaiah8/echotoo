import { describe, expect, it } from "vitest";
import { applyPostPatch } from "./applyPostPatch";
import { convertSavedToFeedItem } from "./profilePostsConverters";
import {
  displayedLikeCount,
  projectEngagementCounts,
} from "./postEngagement";
import type { SavedPostWithDetails } from "../api/services/savedPosts";

describe("post engagement contract", () => {
  it("keeps the experience effective count distinct from the canonical count", () => {
    const home = projectEngagementCounts({
      type: "experience",
      like_count: 4,
      effective_like_count: 12,
    });
    const saved = projectEngagementCounts({
      type: "experience",
      like_count: 4,
    });
    expect(displayedLikeCount(home)).toBe(12);
    expect(displayedLikeCount(saved)).toBeNull();
    expect(saved.like_count).toBe(4);
    expect(saved.effective_like_count).toBeUndefined();
  });

  it("uses the canonical count for a hangout when no separate effective count exists", () => {
    expect(
      displayedLikeCount({ type: "hangout", like_count: 3 }),
    ).toBe(3);
  });

  it("does not turn a missing count into zero", () => {
    expect(displayedLikeCount({ type: "hangout" })).toBeNull();
    expect(displayedLikeCount({ type: "experience", like_count: null })).toBeNull();
  });

  it("moves both counts on a like and ignores a delta when the base is unknown", () => {
    const known = applyPostPatch(
      { type: "experience", like_count: 4, effective_like_count: 12 },
      { likesDelta: 1, viewerLiked: true },
    );
    expect(known.like_count).toBe(5);
    expect(known.effective_like_count).toBe(13);

    const unknown = applyPostPatch(
      { type: "experience", like_count: 4 },
      { likesDelta: 1 },
    ) as { like_count?: number; effective_like_count?: number };
    expect(unknown.like_count).toBe(5);
    expect(unknown.effective_like_count).toBeUndefined();
    expect(displayedLikeCount(unknown)).toBeNull();
  });

  it("does not let a canonical absolute overwrite a newer effective count", () => {
    const patched = applyPostPatch(
      { like_count: 5, effective_like_count: 13 },
      { likeCount: 4 },
    );
    expect(patched.like_count).toBe(4);
    expect(patched.effective_like_count).toBe(13);
  });

  it("does not show a saved experience as zero likes when the effective field was omitted", () => {
    const saved = {
      posts: {
        id: "post-1",
        type: "experience",
        caption: "Synthetic",
        is_anonymous: false,
        created_at: "2026-01-01T00:00:00.000Z",
        author_id: "author-1",
        profiles: { username: "a", display_name: "A", avatar_url: null },
        activities: [],
        like_count: 4,
      },
    } as unknown as SavedPostWithDetails;
    const item = convertSavedToFeedItem(saved);
    expect(item.like_count).toBe(4);
    expect(item.effective_like_count).toBeUndefined();
    expect(displayedLikeCount(item)).toBeNull();
  });
});
