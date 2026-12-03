/**
 * M3.4.3 / M4.4 — floating message action menu placement vs composer / keyboard.
 */
import { describe, expect, it } from "vitest";
import {
  buildMessageActionUsableViewport,
  estimateMessageActionMenuHeight,
  placeMessageActionMenu,
} from "./dmMessageActionMenuPosition";

const menuHeightTwo = estimateMessageActionMenuHeight({ canCopy: true });
const menuHeightThree = estimateMessageActionMenuHeight({
  canCopy: true,
  canEdit: true,
});
const menuHeightFour = estimateMessageActionMenuHeight({
  canCopy: true,
  canEdit: true,
  canPin: true,
});
const menuHeightFive = estimateMessageActionMenuHeight({
  canCopy: true,
  canEdit: true,
  canPin: true,
  canTextSize: true,
});
const menuHeightTextSizePanel = estimateMessageActionMenuHeight({
  canCopy: false,
  panel: "textSize",
});

describe("estimateMessageActionMenuHeight", () => {
  it("accounts for Reply-only through Reply+Copy+Edit+Pin+Text size", () => {
    expect(estimateMessageActionMenuHeight({ canCopy: false })).toBe(40);
    expect(estimateMessageActionMenuHeight({ canCopy: true })).toBe(86);
    expect(
      estimateMessageActionMenuHeight({ canCopy: false, canEdit: true })
    ).toBe(86);
    expect(menuHeightTwo).toBe(86);
    expect(menuHeightThree).toBe(132); // 3*40 + 2*6
    expect(menuHeightFour).toBe(178); // 4*40 + 3*6
    expect(menuHeightFive).toBe(224); // 5*40 + 4*6
    expect(menuHeightTextSizePanel).toBe(178); // Back + 3 sizes
    expect(
      estimateMessageActionMenuHeight({
        canCopy: true,
        canEdit: true,
        canPin: true,
        canUnpin: true,
      })
    ).toBe(178); // pin+unpin still one row budget in estimator when both true — sheet shows one
  });
});

describe("M7.3C five-row + text-size picker fit small usable bands", () => {
  const viewport = {
    width: 360,
    usableTop: 51,
    usableBottom: 480,
    safeLeft: 0,
    safeRight: 0,
  };

  it("16) keeps a five-action menu within the usable band", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 360,
        bottom: 420,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightFive,
      align: "start",
    });
    expect(result.top).toBeGreaterThanOrEqual(viewport.usableTop);
    expect(result.top + menuHeightFive).toBeLessThanOrEqual(
      viewport.usableBottom
    );
  });

  it("17) keeps the text-size picker (4 rows) within the usable band", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 360,
        bottom: 420,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTextSizePanel,
      align: "end",
    });
    expect(result.top).toBeGreaterThanOrEqual(viewport.usableTop);
    expect(result.top + menuHeightTextSizePanel).toBeLessThanOrEqual(
      viewport.usableBottom
    );
  });
});

describe("M6.4A four-row menu fits small usable bands", () => {
  it("keeps a four-action menu above the composer on a short phone band", () => {
    const viewport = {
      width: 375,
      usableTop: 51,
      usableBottom: 520,
      safeLeft: 0,
      safeRight: 0,
    };
    const result = placeMessageActionMenu({
      anchor: {
        top: 400,
        bottom: 460,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightFour,
      align: "start",
    });
    expect(result.placement).toBe("above");
    expect(result.top + menuHeightFour).toBeLessThanOrEqual(
      viewport.usableBottom
    );
    expect(result.top + menuHeightFour).toBeLessThanOrEqual(400);
  });
});

describe("buildMessageActionUsableViewport", () => {
  it("cuts the usable bottom at the composer obstruction", () => {
    const band = buildMessageActionUsableViewport({
      windowWidth: 390,
      windowHeight: 844,
      visualViewport: null,
      safe: { safeTop: 47, safeRight: 0, safeBottom: 34, safeLeft: 0 },
      obstructionTop: 700,
    });
    expect(band.usableTop).toBe(51);
    expect(band.usableBottom).toBe(692); // 700 - 8
  });

  it("respects the visual viewport when the keyboard is open", () => {
    const band = buildMessageActionUsableViewport({
      windowWidth: 390,
      windowHeight: 844,
      visualViewport: { offsetTop: 0, height: 500, width: 390 },
      safe: { safeTop: 47, safeRight: 0, safeBottom: 0, safeLeft: 0 },
      obstructionTop: 480,
    });
    expect(band.usableBottom).toBe(472); // min(500-4, 480-8)
    expect(band.usableTop).toBe(51);
  });
});

describe("placeMessageActionMenu", () => {
  const viewport = {
    width: 390,
    usableTop: 51,
    usableBottom: 692,
    safeLeft: 0,
    safeRight: 0,
  };

  it("places top messages below the bubble", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 80,
        bottom: 140,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "start",
    });
    expect(result.placement).toBe("below");
    expect(result.top).toBe(148);
  });

  it("places bottom messages above so the menu clears the composer", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 620,
        bottom: 680,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "start",
    });
    expect(result.placement).toBe("above");
    expect(result.top + menuHeightTwo).toBeLessThanOrEqual(620);
    expect(result.top + menuHeightTwo).toBeLessThanOrEqual(
      viewport.usableBottom
    );
  });

  it("keeps a three-action menu above the composer band", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 560,
        bottom: 620,
        left: 200,
        right: 360,
        width: 160,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightThree,
      align: "end",
    });
    expect(result.placement).toBe("above");
    expect(result.top + menuHeightThree).toBeLessThanOrEqual(
      viewport.usableBottom
    );
    expect(result.top + menuHeightThree).toBeLessThanOrEqual(560);
  });

  it("prefers below in the middle when space allows", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 300,
        bottom: 360,
        left: 40,
        right: 220,
        width: 180,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "start",
    });
    expect(result.placement).toBe("below");
    expect(result.top).toBe(368);
  });

  it("never overlaps the composer band for near-bottom anchors", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 640,
        bottom: 700,
        left: 200,
        right: 360,
        width: 160,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "end",
    });
    expect(result.top + menuHeightTwo).toBeLessThanOrEqual(
      viewport.usableBottom
    );
    expect(result.placement).toBe("above");
  });

  it("picks the roomier side when neither fully fits, then clamps", () => {
    const tight = {
      width: 390,
      usableTop: 400,
      usableBottom: 500,
      safeLeft: 0,
      safeRight: 0,
    };
    const result = placeMessageActionMenu({
      anchor: {
        top: 430,
        bottom: 450,
        left: 40,
        right: 200,
        width: 160,
        height: 20,
      },
      viewport: tight,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "start",
    });
    expect(result.placement).toBe("below");
    expect(result.top).toBeGreaterThanOrEqual(tight.usableTop);
    expect(result.top + menuHeightTwo).toBeLessThanOrEqual(tight.usableBottom);
  });

  it("when the usable band is shorter than the menu, keeps top in-band", () => {
    const tiny = {
      width: 390,
      usableTop: 400,
      usableBottom: 470,
      safeLeft: 0,
      safeRight: 0,
    };
    const result = placeMessageActionMenu({
      anchor: {
        top: 420,
        bottom: 440,
        left: 40,
        right: 200,
        width: 160,
        height: 20,
      },
      viewport: tiny,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "start",
    });
    expect(result.top).toBe(tiny.usableTop);
    expect(result.top).toBeLessThan(tiny.usableBottom);
  });

  it("keeps end-aligned menus inside narrow horizontal edges", () => {
    const result = placeMessageActionMenu({
      anchor: {
        top: 300,
        bottom: 360,
        left: 300,
        right: 380,
        width: 80,
        height: 60,
      },
      viewport,
      menuWidth: 172,
      menuHeight: menuHeightTwo,
      align: "end",
    });
    expect(result.left).toBeGreaterThanOrEqual(8);
    expect(result.left + 172).toBeLessThanOrEqual(viewport.width - 8);
  });
});
