import { describe, expect, it } from "vitest";
import { getBottomTabOwlSlot } from "./bottomTabPeek";

describe("getBottomTabOwlSlot", () => {
  it("Home → slot 0", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/",
        activeIconIndex: 0,
        createChooserOpen: false,
      }),
    ).toBe(0);
  });

  it("People → slot 1", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/people",
        activeIconIndex: 1,
        createChooserOpen: false,
      }),
    ).toBe(1);
  });

  it("Messages → slot 3", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/messages",
        activeIconIndex: 3,
        createChooserOpen: false,
      }),
    ).toBe(3);
  });

  it("Profile → slot 4", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/u/me",
        activeIconIndex: 4,
        createChooserOpen: false,
      }),
    ).toBe(4);
  });

  it("Create index 2 → no owl", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/",
        activeIconIndex: 2,
        createChooserOpen: false,
      }),
    ).toBeNull();
  });

  it("/create → no owl", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/create/experience",
        activeIconIndex: 2,
        createChooserOpen: false,
      }),
    ).toBeNull();
  });

  it("Create chooser open → no owl", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/",
        activeIconIndex: 0,
        createChooserOpen: true,
      }),
    ).toBeNull();
  });

  it("unsupported route → no owl", () => {
    expect(
      getBottomTabOwlSlot({
        pathname: "/notifications",
        activeIconIndex: null,
        createChooserOpen: false,
      }),
    ).toBeNull();
  });
});
