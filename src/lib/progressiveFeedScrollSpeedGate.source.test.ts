/**
 * ProgressiveFeed scroll-speed adaptive buffer must not run when unused.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(__dirname, "..");

function read(rel: string): string {
  return readFileSync(join(root, rel), "utf8");
}

describe("ProgressiveFeed scroll-speed gate (source)", () => {
  const feed = read("components/ProgressiveFeed.tsx");
  const home = read("sections/home/HomePostsSection.tsx");
  const hook = read("hooks/useAdaptiveBuffer.ts");

  it("enables scroll-speed awareness only when visible and virtualized", () => {
    expect(feed).toContain("useAdaptiveBuffer({");
    expect(feed).toContain("enableConnectionAware: true");
    expect(feed).toMatch(
      /enableScrollSpeedAware:\s*Boolean\(isVisible\)\s*&&\s*enableVirtualScrolling/
    );
    expect(feed).not.toMatch(
      /enableScrollSpeedAware:\s*true\s*,/
    );
  });

  it("Home ProgressiveFeed keeps virtualization disabled", () => {
    expect(home).toContain("enableVirtualScrolling={false}");
    expect(home).toContain('bufferSize="adaptive"');
    expect(home).toContain("isVisible={isVisible}");
  });

  it("useAdaptiveBuffer skips scroll listener when scroll-speed off", () => {
    expect(hook).toContain("if (!enableScrollSpeedAware) return;");
    expect(hook).toContain("scrollElement ?? window");
    expect(hook).toContain(
      'target.addEventListener("scroll", handleScroll, { passive: true })'
    );
    expect(feed).toContain("scrollElement: scrollRootRef?.current ?? null");
  });

  it("connection-aware page sizing path remains separate", () => {
    expect(feed).toContain("useConnectionAware({");
    expect(feed).toContain("connectionAwarePageSize");
    expect(feed).toContain("connectionAwareBufferSize");
  });
});
