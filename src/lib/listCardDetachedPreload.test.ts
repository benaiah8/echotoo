import { describe, expect, it, beforeEach } from "vitest";
import {
  __resetListCardDetachedPreloadStartsForTests,
  listCardDetachedPreloadEnabled,
  noteListCardDetachedPreloadStart,
  readListCardDetachedPreloadStarts,
} from "./listCardDetachedPreload";

describe("listCardDetachedPreload", () => {
  beforeEach(() => {
    __resetListCardDetachedPreloadStartsForTests();
  });

  it("enables detached list-card preparation only for Build 78 Reference", () => {
    expect(listCardDetachedPreloadEnabled("normal")).toBe(false);
    expect(listCardDetachedPreloadEnabled("static-media-load-states")).toBe(
      false,
    );
    expect(listCardDetachedPreloadEnabled("full-media-residency")).toBe(false);
    expect(listCardDetachedPreloadEnabled("document-scroll-home")).toBe(false);
    expect(listCardDetachedPreloadEnabled("build-78-reference")).toBe(true);
  });

  it("counts detached preparation starts without recording URLs", () => {
    noteListCardDetachedPreloadStart(3);
    noteListCardDetachedPreloadStart(2);
    expect(readListCardDetachedPreloadStarts()).toBe(5);
  });
});
