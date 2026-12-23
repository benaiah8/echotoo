import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getPostScheduleLabelClasses } from "./postScheduleLabelStyles";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("iOS Home scroll and Event rail card paint", () => {
  it("marks native iOS and disables unmarked backdrop-filter inside tab scroll panes", () => {
    const main = read("src/main.tsx");
    const css = read("src/index.css");
    expect(main).toContain('classList.add("native-ios")');
    expect(css).toContain("html.native-ios [data-tab]:not([data-ios-frost])");
    expect(css).toContain("html.native-ios [data-tab] :not([data-ios-frost])");
    expect(css).toContain("backdrop-filter: none !important");
    expect(css).toContain("-webkit-backdrop-filter: none !important");
    expect(css).not.toContain("html.native-ios [data-tab] *");
  });

  it("keeps tab panes as contained overflow scrollers", () => {
    const tabs = read("src/router/PersistentTabContainer.new.tsx");
    expect(tabs).toContain('overflowY: documentHomePane');
    expect(tabs).toContain(': "auto"');
    expect(tabs).toContain('overscrollBehavior: documentHomePane ? "auto" : "contain"');
    expect(tabs).toContain(
      'WebkitOverflowScrolling: documentHomePane ? undefined : "touch"',
    );
    expect(tabs).toContain('touchAction: "pan-y"');
    expect(read("src/index.css")).toContain('[data-people-feed-list="true"]');
    expect(read("src/index.css")).toContain('[data-people-duo-immersive="true"]');
    expect(read("src/index.css")).not.toContain("touch-action: none");
  });

  it("keeps Event rail cover cards readable when iOS drops backdrop-filter", () => {
    const backdrop = read("src/components/RailCardImageBackdrop.tsx");
    const hangout = read("src/components/Hangout.tsx");
    const css = read("src/index.css");
    expect(backdrop).toContain("bg-[var(--glass-bg)]");
    expect(backdrop).toContain('loading="eager"');
    expect(hangout).toContain("data-hangout-rail-card-body");
    expect(hangout).toContain("isolate");
    expect(hangout).toContain('"translateZ(0)"');
    expect(hangout).toContain('className="relative z-10 flex flex-col"');
    expect(hangout).not.toContain(
      "data-hangout-rail-card-body\r\n          style=",
    );
    expect(hangout).not.toContain(
      "data-hangout-rail-card-body\n          style=",
    );
    expect(backdrop).toContain("getBestImageUrl(coverUrl, compact ? 160 : 240)");
    expect(backdrop).not.toContain("/storage/v1/render/image/");
    expect(backdrop).toContain('data-rail-media-admitted="true"');
    expect(read("src/components/ProgressiveHorizontalRail.tsx")).toContain(
      "RailMediaAdmissionProvider",
    );
    expect(css).toContain("html.native-ios [data-tab] :not([data-ios-frost])");
    expect(getPostScheduleLabelClasses("next_weekday", "railCover")).toContain(
      "bg-[var(--glass-bg)]",
    );
  });
});
