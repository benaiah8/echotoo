import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("injected home rails during continuation", () => {
  const section = read("src/sections/home/HomePostsSection.tsx");
  const rail = read("src/sections/home/HomeHangoutSection.tsx");

  it("passes stable rail inputs so a vertical chunk does not rebuild every rail", () => {
    expect(section).toContain("const EMPTY_INJECTED_RAIL_ITEMS: FeedItem[] = []");
    expect(section).toContain("items={EMPTY_INJECTED_RAIL_ITEMS}");
    expect(section).toContain("initialItems={EMPTY_INJECTED_RAIL_ITEMS}");
    expect(section).toContain("getCachedItems={injectedRailGetCachedItems}");
    expect(section).toContain("setCachedItems={injectedRailSetCachedItems}");
    expect(section).not.toContain("initialItems={[]}");
    expect(rail).toContain("export default memo(HomeHangoutSection)");
  });
});
