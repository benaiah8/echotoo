/**
 * M3.8 — Decide reply-composer preview shell from measured layout.
 * Uses displayed height (wrap + Unicode), not only "\n".
 */

export type ReplyComposerPreviewShape = "pill" | "multiline";

export function replyComposerPreviewShapeFromMetrics(input: {
  contentHeightPx: number;
  lineHeightPx: number;
  hasExplicitNewline: boolean;
}): ReplyComposerPreviewShape {
  if (input.hasExplicitNewline) return "multiline";
  const lh = Number.isFinite(input.lineHeightPx) && input.lineHeightPx > 0
    ? input.lineHeightPx
    : 18;
  const h = Number.isFinite(input.contentHeightPx) ? input.contentHeightPx : 0;
  // > ~1.25 lines → wrapped / multi-block (e.g. group sender + body).
  if (h > Math.ceil(lh * 1.25)) return "multiline";
  return "pill";
}

export function readElementLineHeightPx(el: Element): number {
  const cs = getComputedStyle(el);
  const fontSize = parseFloat(cs.fontSize || "13") || 13;
  let lh = parseFloat(cs.lineHeight);
  if (!Number.isFinite(lh) || lh < 8) {
    lh = fontSize * 1.35;
  }
  return lh;
}
