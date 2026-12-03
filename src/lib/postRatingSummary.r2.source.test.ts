/**
 * R2 — Post Detail PostRatingSummary touch-target + amber token contracts.
 * Behavior (upsert/delete, optimistic, toasts) must stay intact.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("PostRatingSummary R2 touch-target refinement", () => {
  const src = read("components/ui/PostRatingSummary.tsx");

  it("keeps immediate upsert/delete submit and clear-on-re-tap behavior", () => {
    expect(src).toContain("upsertPostRating(postId, stars)");
    expect(src).toContain("deletePostRating(postId)");
    expect(src).toContain("const clearing = prevRounded > 0 && prevRounded === stars");
    expect(src).toContain('toast.error(\n          clearing ? "Failed to remove rating"');
    expect(src).toContain("inlineInteractive");
  });

  it("uses ~36px hit targets with compact 18px icons", () => {
    expect(src).toContain('h-9 w-9');
    expect(src).toContain("h-[18px] w-[18px]");
    expect(src).not.toContain("p-0.5 transition-[opacity,transform,background-color,filter,color]");
    expect(src).not.toContain('PiStarFill className="h-4 w-4"');
  });

  it("aligns amber tokens with rating modal colors and drops glow decoration", () => {
    expect(src).toContain("text-amber-500 app-dark:text-amber-300");
    expect(src).toContain("text-amber-500/70 app-dark:text-amber-300/65");
    expect(src).not.toContain("drop-shadow-[0_0_5px");
    expect(src).not.toContain("text-amber-600");
  });

  it("keeps clear/rate aria-labels and pressed/disabled wiring", () => {
    expect(src).toContain("`Clear ${n}-star rating`");
    expect(src).toContain("`Rate ${n} star${n > 1 ? \"s\" : \"\"}`");
    expect(src).toContain("aria-pressed={isFilled}");
    expect(src).toContain("disabled={isSubmitting}");
  });

  it("does not alter Feed modal or PostActions hosts", () => {
    const modal = read("components/ui/PostRatingModal.tsx");
    expect(modal).toContain("usePublishedVideoObscuringOverlay");
    const actions = read("components/ui/PostActions.tsx");
    expect(actions).toContain("<PostRatingChip");
    expect(actions).not.toContain("PostRatingSummary");
  });
});

describe("Post Detail rating order (unchanged)", () => {
  it("keeps Rating after Tags in PostDetailBody", () => {
    const body = read("components/detail/PostDetailBody.tsx");
    const tags = body.indexOf("data-hashtag-row");
    const rating = body.indexOf("<PostRatingSummary");
    expect(tags).toBeGreaterThan(-1);
    expect(rating).toBeGreaterThan(tags);
  });
});
