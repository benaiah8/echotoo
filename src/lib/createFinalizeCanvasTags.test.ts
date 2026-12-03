/**
 * Source/contract tests for Create Finalize canvas saved-hashtag row.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function readRepo(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("CreateFinalize canvas tags row", () => {
  const row = () =>
    readRepo("src/components/create/CreateFinalizeCanvasTagsRow.tsx");
  const page = () => readRepo("src/pages/CreateFinalizePage.tsx");
  const meta = () =>
    readRepo("src/components/create/CreateFinalizeMetadataRow.tsx");

  it("renders nothing when tags empty; uses formatHashtagForDisplay", () => {
    const src = row();
    expect(src).toContain("if (tags.length === 0) return null");
    expect(src).toContain("formatHashtagForDisplay");
    expect(src).toContain('aria-label="Selected discovery tags"');
    expect(src).toContain("data-create-finalize-canvas-tags");
    expect(src).toContain("flex-wrap");
    expect(src).not.toContain("onClick");
    expect(src).not.toContain("×");
    expect(src).not.toContain("Remove");
  });

  it("page places canvas tags after structured meta and before Add section", () => {
    const src = page();
    const metaIdx = src.indexOf("<CreateFinalizeStructuredMetaBlocks");
    const tagsIdx = src.indexOf("<CreateFinalizeCanvasTagsRow");
    const addIdx = src.indexOf("<CreateFinalizeAddSectionTrigger");
    expect(metaIdx).toBeGreaterThan(-1);
    expect(tagsIdx).toBeGreaterThan(metaIdx);
    expect(addIdx).toBeGreaterThan(tagsIdx);
    expect(src).toContain("<CreateFinalizeCanvasTagsRow tags={tags} />");
  });

  it("Finalize uses publish discovery overlay only — no freeform Tags sheet or hash pill", () => {
    const src = page();
    expect(src).toContain("CreateFinalizePublishTagsOverlay");
    expect(src).toContain("openPublishTagsOverlay");
    expect(src).not.toContain("CreateFinalizeTagsSheet");
    expect(src).not.toContain("openTagsSheet");
    expect(src).not.toContain("tagsSheetOpen");
    expect(src).not.toContain("onTagsClick");
    expect(meta()).not.toContain("PiHash");
    expect(meta()).not.toContain("onTagsClick");
    expect(meta()).not.toContain('aria-label="Tags"');
  });

  it("bottom composer toolbar is Undo | Redo | Settings only (legacy # removed)", () => {
    const src = meta();
    expect(src).toContain('aria-label="Post composer"');
    expect(src).toContain('aria-label="Undo last structural change"');
    expect(src).toContain('aria-label="Redo last structural change"');
    expect(src).toContain('aria-label="Post settings"');
    expect(src).toContain("PiArrowCounterClockwiseBold");
    expect(src).toContain("PiArrowClockwiseBold");
    expect(src).toContain("PiGear");
    expect(src).not.toContain("PiHash");
    expect(src).not.toContain("hasTags");
    expect(src).not.toContain("tagsSheetOpen");
    expect(src).not.toContain("highlightTagsPill");
    // Exactly three icon buttons in the measured group (no Tags/#).
    const undo = src.indexOf('aria-label="Undo last structural change"');
    const redo = src.indexOf('aria-label="Redo last structural change"');
    const settings = src.indexOf('aria-label="Post settings"');
    expect(undo).toBeGreaterThan(-1);
    expect(redo).toBeGreaterThan(undo);
    expect(settings).toBeGreaterThan(redo);
    expect(src).not.toMatch(/aria-label=["']Tags["']/);
  });

  it("does not change PostDetailBody published hashtag strip gate", () => {
    const body = readRepo("src/components/detail/PostDetailBody.tsx");
    expect(body).toContain("!composeFinalizeStripPreviewMeta");
    expect(body).toContain("data-hashtag-row");
  });
});
