/**
 * M3.4.3 — Position a compact floating message action menu relative to a bubble.
 * Usable vertical band must exclude the fixed composer / reply preview / keyboard.
 */

export type MenuAnchorRect = {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width: number;
  height: number;
};

export type MenuViewport = {
  width: number;
  /** Absolute Y of the top of the unobstructed message band. */
  usableTop: number;
  /** Absolute Y of the bottom of the unobstructed message band (above composer). */
  usableBottom: number;
  safeLeft: number;
  safeRight: number;
};

export type MenuPlacementInput = {
  anchor: MenuAnchorRect;
  viewport: MenuViewport;
  menuWidth: number;
  menuHeight: number;
  /** Prefer aligning the menu with the bubble's start (incoming) or end (outgoing). */
  align: "start" | "end";
  gapPx?: number;
};

export type MenuPlacement = {
  top: number;
  left: number;
  placement: "below" | "above";
};

/**
 * Separate glass pills + gaps (matches DmMessageActionsSheet layout).
 * Actions panel: Reply + optional Copy/Edit/Pin|Unpin/Text size → 1–5 rows.
 * Text-size panel: Back + Small/Medium/Large → 4 rows.
 */
export function estimateMessageActionMenuHeight(input: {
  canCopy: boolean;
  canEdit?: boolean;
  /** At most one of pin/unpin should be true. */
  canPin?: boolean;
  canUnpin?: boolean;
  canTextSize?: boolean;
  /** Secondary Small/Medium/Large picker (replaces action list). */
  panel?: "actions" | "textSize";
}): number {
  const row = 40;
  const gap = 6; // gap-1.5
  const rowsFor = (n: number) => n * row + Math.max(0, n - 1) * gap;

  if (input.panel === "textSize") {
    // Back + Small + Medium + Large
    return rowsFor(4);
  }

  const pinRow = input.canPin || input.canUnpin ? 1 : 0;
  const textSizeRow = input.canTextSize ? 1 : 0;
  const rows =
    1 +
    (input.canCopy ? 1 : 0) +
    (input.canEdit ? 1 : 0) +
    pinRow +
    textSizeRow;
  return rowsFor(rows);
}

export function placeMessageActionMenu(
  input: MenuPlacementInput
): MenuPlacement {
  const gap = input.gapPx ?? 8;
  const { anchor, viewport, menuWidth, menuHeight, align } = input;

  const minTop = viewport.usableTop;
  const maxBottom = Math.max(minTop, viewport.usableBottom);
  const minLeft = viewport.safeLeft + 8;
  const maxRight = viewport.width - viewport.safeRight - 8;

  const spaceBelow = maxBottom - (anchor.bottom + gap);
  const spaceAbove = anchor.top - gap - minTop;
  const fitsBelow = spaceBelow >= menuHeight;
  const fitsAbove = spaceAbove >= menuHeight;

  let placement: "below" | "above";
  if (fitsBelow) {
    placement = "below";
  } else if (fitsAbove) {
    placement = "above";
  } else {
    placement = spaceAbove > spaceBelow ? "above" : "below";
  }

  let top =
    placement === "below"
      ? anchor.bottom + gap
      : anchor.top - gap - menuHeight;

  // Clamp within the usable band without flipping the chosen side incorrectly.
  if (top < minTop) top = minTop;
  if (top + menuHeight > maxBottom) {
    top = Math.max(minTop, maxBottom - menuHeight);
  }

  let left =
    align === "end" ? anchor.right - menuWidth : anchor.left;
  if (left < minLeft) left = minLeft;
  if (left + menuWidth > maxRight) {
    left = Math.max(minLeft, maxRight - menuWidth);
  }

  return { top, left, placement };
}

export function readSafeAreaInsets(
  style: CSSStyleDeclaration | null | undefined
): {
  safeTop: number;
  safeRight: number;
  safeBottom: number;
  safeLeft: number;
} {
  const parse = (v: string | null | undefined): number => {
    const n = Number.parseFloat(v ?? "");
    return Number.isFinite(n) ? n : 0;
  };
  if (!style) {
    return { safeTop: 0, safeRight: 0, safeBottom: 0, safeLeft: 0 };
  }
  return {
    safeTop: Math.max(
      parse(style.getPropertyValue("--safe-area-top-layout")),
      parse(style.paddingTop),
      0
    ),
    safeRight: Math.max(
      parse(style.getPropertyValue("--safe-area-right-layout")),
      parse(style.paddingRight),
      0
    ),
    safeBottom: Math.max(
      parse(style.getPropertyValue("--safe-area-bottom-layout")),
      parse(style.paddingBottom),
      0
    ),
    safeLeft: Math.max(
      parse(style.getPropertyValue("--safe-area-left-layout")),
      parse(style.paddingLeft),
      0
    ),
  };
}

/**
 * Build the usable placement band from visual viewport + fixed chrome obstruction.
 * `obstructionTop` is the viewport Y of the top of the composer (or reply preview).
 */
export function buildMessageActionUsableViewport(input: {
  windowWidth: number;
  windowHeight: number;
  visualViewport?: {
    offsetTop: number;
    height: number;
    width: number;
  } | null;
  safe: {
    safeTop: number;
    safeRight: number;
    safeBottom: number;
    safeLeft: number;
  };
  /** Absolute Y of the top edge of fixed bottom chrome (composer / reply preview). */
  obstructionTop: number | null;
}): MenuViewport {
  const vv = input.visualViewport;
  const viewTop = vv ? vv.offsetTop : 0;
  const viewBottom = vv
    ? vv.offsetTop + vv.height
    : input.windowHeight;
  const viewWidth = vv?.width ?? input.windowWidth;

  const usableTop = viewTop + input.safe.safeTop + 4;
  const safeFloor = viewBottom - input.safe.safeBottom - 4;
  const chromeFloor =
    input.obstructionTop != null && Number.isFinite(input.obstructionTop)
      ? input.obstructionTop - 8
      : safeFloor;

  return {
    width: viewWidth,
    usableTop,
    usableBottom: Math.min(safeFloor, chromeFloor),
    safeLeft: input.safe.safeLeft,
    safeRight: input.safe.safeRight,
  };
}
