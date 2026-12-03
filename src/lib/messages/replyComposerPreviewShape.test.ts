/**
 * M3.8 — reply composer preview shape metrics.
 */
import { describe, expect, it } from "vitest";
import { replyComposerPreviewShapeFromMetrics } from "./replyComposerPreviewShape";

describe("replyComposerPreviewShapeFromMetrics", () => {
  it("uses pill for a single-line height", () => {
    expect(
      replyComposerPreviewShapeFromMetrics({
        contentHeightPx: 18,
        lineHeightPx: 18,
        hasExplicitNewline: false,
      })
    ).toBe("pill");
  });

  it("uses multiline when content wraps past one line", () => {
    expect(
      replyComposerPreviewShapeFromMetrics({
        contentHeightPx: 36,
        lineHeightPx: 18,
        hasExplicitNewline: false,
      })
    ).toBe("multiline");
  });

  it("uses multiline for an explicit newline even if height is short", () => {
    expect(
      replyComposerPreviewShapeFromMetrics({
        contentHeightPx: 16,
        lineHeightPx: 18,
        hasExplicitNewline: true,
      })
    ).toBe("multiline");
  });

  it("treats group-like stacked blocks (sender + body) as multiline", () => {
    expect(
      replyComposerPreviewShapeFromMetrics({
        contentHeightPx: 34,
        lineHeightPx: 17.5,
        hasExplicitNewline: false,
      })
    ).toBe("multiline");
  });
});
