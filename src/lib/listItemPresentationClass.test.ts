import { describe, expect, it } from "vitest";
import {
  listItemPresentationClass,
  listWrapperUsesRestingTransform,
} from "./listItemPresentationClass";

describe("list item presentation class", () => {
  it("keeps ordinary resting wrappers free of translate and will-change", () => {
    const resting = listItemPresentationClass({
      exiting: false,
      restingTransform: false,
      extra: "feed-item",
    });
    expect(resting).toContain("transition-opacity");
    expect(resting).toContain("opacity-100");
    expect(resting).not.toContain("translate");
    expect(resting).not.toContain("will-change");
    expect(resting).not.toContain("transform");
  });

  it("applies translate only during the exit animation", () => {
    const exiting = listItemPresentationClass({
      exiting: true,
      restingTransform: false,
    });
    expect(exiting).toContain("-translate-y-1");
    expect(exiting).toContain("will-change-[opacity,transform]");
  });

  it("restores the Build 78 resting translate only for that reference mode", () => {
    expect(listWrapperUsesRestingTransform("normal")).toBe(false);
    expect(listWrapperUsesRestingTransform("build-78-reference")).toBe(true);
    const reference = listItemPresentationClass({
      exiting: false,
      restingTransform: true,
    });
    expect(reference).toContain("translate-y-0");
  });
});
