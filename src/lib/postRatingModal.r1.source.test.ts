/**
 * R1 — PostRatingModal visual clarity contracts (UI-only).
 * Behavior (upsert, auth, video obscure) must stay intact.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("PostRatingModal R1 UI refinement", () => {
  const src = read("components/ui/PostRatingModal.tsx");

  it("preserves video obscuring registration and upsert submit path", () => {
    expect(src).toContain(
      'usePublishedVideoObscuringOverlay(open, "post-rating-modal")'
    );
    expect(src).toContain("upsertPostRating(postId, selectedRating)");
    expect(src).toContain('toast.error("Failed to submit rating")');
    expect(src).not.toContain("deletePostRating");
  });

  it("distinguishes pending vs saved stars and shows a short selection hint", () => {
    expect(src).toContain("savedRating");
    expect(src).toContain('data-star-state');
    expect(src).toContain('"pending"');
    expect(src).toContain('"saved"');
    expect(src).toContain('"saved-beyond"');
    expect(src).toContain("data-rating-selection-hint");
    expect(src).toContain("Tap Rate to save");
    expect(src).toContain("Tap Update to save");
    expect(src).toContain("Your rating");
    expect(src).toContain("Choose a rating");
  });

  it("uses a clearer disabled submit style and keeps Rate / Update labels", () => {
    expect(src).toContain('return "Update rating"');
    expect(src).toContain('return "Rate"');
    expect(src).toContain("cursor-not-allowed");
    expect(src).toContain("bg-[color-mix(in_oklab,var(--surface)_42%,transparent)]");
    expect(src).toContain("Saving…");
  });

  it("removes redundant tap-outside copy but keeps Close + backdrop dismiss", () => {
    expect(src).not.toContain("Tap outside to close");
    expect(src).toContain("Close");
    expect(src).toContain("onBackdropClick={() => onClose()}");
  });

  it("does not change shared FrostedCenterModal infrastructure or Feed hosts", () => {
    expect(src).toContain("FrostedCenterModal");
    const actions = read("components/ui/PostActions.tsx");
    expect(actions).toContain("<PostRatingModal");
    const frosted = read("components/ui/FrostedCenterModal.tsx");
    expect(frosted).not.toContain("post-rating-modal");
  });
});
