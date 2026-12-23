import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  FEED_ITEM_INTRINSIC_FALLBACK,
  FEED_ITEM_INTRINSIC_VAR,
  rememberFeedItemIntrinsicHeight,
} from "./feedItemOffscreenRendering";

describe("feed item offscreen rendering", () => {
  it("uses remembered intrinsic height after a real layout", () => {
    const el = {
      offsetHeight: 812,
      getBoundingClientRect: () => ({ height: 812, top: 40, bottom: 852 }),
      style: {
        value: "",
        setProperty(name: string, value: string) {
          this.value = `${name}:${value}`;
        },
      },
    } as unknown as HTMLElement;
    rememberFeedItemIntrinsicHeight(el);
    expect(
      (el.style as unknown as { value: string }).value,
    ).toBe(`${FEED_ITEM_INTRINSIC_VAR}:812px`);
  });

  it("does not remember a zero skipped height", () => {
    const el = {
      offsetHeight: 0,
      getBoundingClientRect: () => ({ height: 0, top: 40, bottom: 40 }),
      style: {
        value: "",
        setProperty(name: string, value: string) {
          this.value = `${name}:${value}`;
        },
      },
    } as unknown as HTMLElement;
    rememberFeedItemIntrinsicHeight(el);
    expect((el.style as unknown as { value: string }).value).toBe("");
  });

  it("declares content-visibility on Post shells with a non-universal fallback", () => {
    const css = readFileSync(join(process.cwd(), "src/index.css"), "utf8");
    expect(css).toContain("content-visibility: auto");
    expect(css).toContain("contain-intrinsic-size: auto var(--feed-item-intrinsic-height, 36rem)");
    expect(css).not.toContain("contain-intrinsic-size: auto 700px");
    expect(FEED_ITEM_INTRINSIC_FALLBACK).toBe("36rem");
    const feed = readFileSync(
      join(process.cwd(), "src/components/ProgressiveFeed.tsx"),
      "utf8",
    );
    expect(feed).toContain("observeFeedItemIntrinsicHeights");
    expect(feed).toContain('extra: "feed-item"');
  });
});
