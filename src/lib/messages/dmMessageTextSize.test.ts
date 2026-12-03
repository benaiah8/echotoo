/**
 * M7.3B — Message bubble text-size preference (device-local; no Supabase).
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  applyDmMessageTextSize,
  DM_BUBBLE_FONT_SIZE_CSS_VAR,
  DM_MESSAGE_TEXT_SIZE_DEFAULT,
  DM_MESSAGE_TEXT_SIZE_PX,
  DM_MESSAGE_TEXT_SIZE_STORAGE_KEY,
  getInitialDmMessageTextSize,
  initDmMessageTextSize,
  parseDmMessageTextSize,
} from "./dmMessageTextSize";

describe("parseDmMessageTextSize", () => {
  it("1–3) maps small/medium/large and defaults invalid to medium", () => {
    expect(parseDmMessageTextSize("small")).toBe("small");
    expect(parseDmMessageTextSize("medium")).toBe("medium");
    expect(parseDmMessageTextSize("large")).toBe("large");
    expect(parseDmMessageTextSize("huge")).toBe("medium");
    expect(parseDmMessageTextSize("")).toBe("medium");
    expect(parseDmMessageTextSize(null)).toBe("medium");
    expect(DM_MESSAGE_TEXT_SIZE_DEFAULT).toBe("medium");
    expect(DM_MESSAGE_TEXT_SIZE_PX.small).toBe("13px");
    expect(DM_MESSAGE_TEXT_SIZE_PX.medium).toBe("14px");
    expect(DM_MESSAGE_TEXT_SIZE_PX.large).toBe("17px");
  });
});

describe("dmMessageTextSize storage + CSS var", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty(DM_BUBBLE_FONT_SIZE_CSS_VAR);
  });

  afterEach(() => {
    localStorage.clear();
    document.documentElement.style.removeProperty(DM_BUBBLE_FONT_SIZE_CSS_VAR);
    vi.restoreAllMocks();
  });

  it("1) default medium = 14px", () => {
    expect(getInitialDmMessageTextSize()).toBe("medium");
    const size = initDmMessageTextSize();
    expect(size).toBe("medium");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("14px");
    expect(localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)).toBe(
      "medium"
    );
  });

  it("2–3) small=13px and large=17px", () => {
    applyDmMessageTextSize("small");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("13px");
    expect(localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)).toBe("small");

    applyDmMessageTextSize("large");
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("17px");
    expect(localStorage.getItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY)).toBe("large");
  });

  it("4) invalid storage value falls back to medium", () => {
    localStorage.setItem(DM_MESSAGE_TEXT_SIZE_STORAGE_KEY, "xlarge");
    expect(getInitialDmMessageTextSize()).toBe("medium");
    initDmMessageTextSize();
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("14px");
  });

  it("5) storage unavailable does not crash", () => {
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("denied");
      });
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("denied");
      });
    expect(getInitialDmMessageTextSize()).toBe("medium");
    expect(() => applyDmMessageTextSize("large")).not.toThrow();
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("17px");
    getItem.mockRestore();
    setItem.mockRestore();
  });

  it("6–7) preference persists and CSS var reapplies after reload simulation", () => {
    applyDmMessageTextSize("small");
    document.documentElement.style.removeProperty(DM_BUBBLE_FONT_SIZE_CSS_VAR);
    expect(getInitialDmMessageTextSize()).toBe("small");
    initDmMessageTextSize();
    expect(
      document.documentElement.style.getPropertyValue(DM_BUBBLE_FONT_SIZE_CSS_VAR)
    ).toBe("13px");
  });

  it("13) does not touch Supabase or invent network writes", () => {
    const src = [
      applyDmMessageTextSize.toString(),
      initDmMessageTextSize.toString(),
      getInitialDmMessageTextSize.toString(),
    ].join("\n");
    expect(src).not.toMatch(/supabase/i);
    expect(src).not.toMatch(/fetch\s*\(/);
  });
});
