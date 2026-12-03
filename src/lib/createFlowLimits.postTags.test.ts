/**
 * Phase 4B — Create Post tag limit + legacy draft/edit safety.
 */
import { describe, expect, it } from "vitest";
import {
  CREATE_FLOW_HASHTAG_MAX,
  CREATE_FLOW_HASHTAG_STORAGE_CEILING,
  CREATE_POST_TAG_MAX,
  assertCreatePostTagsForPublish,
  canAcceptAnotherCreatePostTag,
  createPostTagsOverLimitMessage,
  isCreatePostTagLimitError,
  normalizeHashtagToken,
  sanitizeTagsForPublish,
} from "./createFlowLimits";

describe("create post tag limits (Phase 4B)", () => {
  it("defines product max 4 and storage ceiling 12", () => {
    expect(CREATE_POST_TAG_MAX).toBe(4);
    expect(CREATE_FLOW_HASHTAG_MAX).toBe(4);
    expect(CREATE_FLOW_HASHTAG_STORAGE_CEILING).toBe(12);
  });

  it("normalizes tokens like Interest Discovery (trim, lower, strip #, 24 cap)", () => {
    expect(normalizeHashtagToken("  #Food  ")).toBe("food");
    expect(normalizeHashtagToken("##Coffee")).toBe("coffee");
    expect(normalizeHashtagToken("A".repeat(30)).length).toBe(24);
  });

  it("sanitizeTagsForPublish normalizes+dedupes without truncating to 4", () => {
    const legacy = [
      "Food",
      "#food",
      "drinks",
      "coffee",
      "outdoors",
      "music",
      "art",
    ];
    const out = sanitizeTagsForPublish(legacy);
    expect(out).toEqual([
      "food",
      "drinks",
      "coffee",
      "outdoors",
      "music",
      "art",
    ]);
    expect(out.length).toBe(6);
  });

  it("sanitizeTagsForPublish stops at storage ceiling only", () => {
    const many = Array.from({ length: 20 }, (_, i) => `tag${i}`);
    expect(sanitizeTagsForPublish(many)).toHaveLength(
      CREATE_FLOW_HASHTAG_STORAGE_CEILING
    );
  });

  it("create: accepts 0–4 tags", () => {
    expect(
      assertCreatePostTagsForPublish({ tags: [], isEditMode: false })
    ).toEqual([]);
    expect(
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d"],
        isEditMode: false,
      })
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("create: rejects a fifth distinct tag", () => {
    expect(() =>
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d", "e"],
        isEditMode: false,
      })
    ).toThrow(/at most 4/i);
  });

  it("create: duplicates and # variants collapse before the limit", () => {
    expect(
      assertCreatePostTagsForPublish({
        tags: ["Food", "#food", "DRINKS", "coffee", "Coffee"],
        isEditMode: false,
      })
    ).toEqual(["food", "drinks", "coffee"]);
  });

  it("create: over-limit draft list is preserved by sanitize but blocked on publish", () => {
    const draft = ["a", "b", "c", "d", "e", "f"];
    expect(sanitizeTagsForPublish(draft)).toEqual(draft);
    expect(() =>
      assertCreatePostTagsForPublish({ tags: draft, isEditMode: false })
    ).toThrow(expect.objectContaining({ code: "CREATE_POST_TAG_LIMIT" }));
  });

  it("edit: unchanged legacy >4 tags are preserved", () => {
    const baseline = ["a", "b", "c", "d", "e", "f"];
    expect(
      assertCreatePostTagsForPublish({
        tags: baseline,
        isEditMode: true,
        baselineTags: baseline,
      })
    ).toEqual(baseline);
  });

  it("edit: removing historical tags works while still over max", () => {
    const baseline = ["a", "b", "c", "d", "e", "f"];
    expect(
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d", "e"],
        isEditMode: true,
        baselineTags: baseline,
      })
    ).toEqual(["a", "b", "c", "d", "e"]);
  });

  it("edit: reducing to ≤4 accepts any remaining subset", () => {
    expect(
      assertCreatePostTagsForPublish({
        tags: ["f", "a"],
        isEditMode: true,
        baselineTags: ["a", "b", "c", "d", "e", "f"],
      })
    ).toEqual(["f", "a"]);
  });

  it("edit: cannot add new tags while still over the product max", () => {
    expect(() =>
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d", "e", "new"],
        isEditMode: true,
        baselineTags: ["a", "b", "c", "d", "e"],
      })
    ).toThrow(/cannot add/i);
  });

  it("edit: cannot grow count above baseline while over max", () => {
    expect(() =>
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d", "e", "f"],
        isEditMode: true,
        baselineTags: ["a", "b", "c", "d", "e"],
      })
    ).toThrow(/cannot add/i);
  });

  it("edit: once ≤4, new tags within the product max are allowed", () => {
    expect(
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "z"],
        isEditMode: true,
        baselineTags: ["a", "b", "c", "d", "e"],
      })
    ).toEqual(["a", "b", "z"]);
  });

  it("canAcceptAnotherCreatePostTag blocks at 4+ (including legacy over-limit)", () => {
    expect(canAcceptAnotherCreatePostTag(0)).toBe(true);
    expect(canAcceptAnotherCreatePostTag(3)).toBe(true);
    expect(canAcceptAnotherCreatePostTag(4)).toBe(false);
    expect(canAcceptAnotherCreatePostTag(6)).toBe(false);
  });

  it("over-limit message is present for create and edit", () => {
    expect(createPostTagsOverLimitMessage({ count: 4 })).toBeNull();
    expect(createPostTagsOverLimitMessage({ count: 6, isEditMode: false })).toMatch(
      /at most 4/i
    );
    expect(createPostTagsOverLimitMessage({ count: 6, isEditMode: true })).toMatch(
      /remove tags/i
    );
  });

  it("isCreatePostTagLimitError detects thrown limit errors", () => {
    try {
      assertCreatePostTagsForPublish({
        tags: ["a", "b", "c", "d", "e"],
        isEditMode: false,
      });
      expect.unreachable();
    } catch (e) {
      expect(isCreatePostTagLimitError(e)).toBe(true);
    }
  });
});
