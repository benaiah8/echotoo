import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

describe("ProgressiveImage same-source presentation", () => {
  const src = read("src/components/ui/ProgressiveImage.tsx");

  it("uses one displayed image when low and high quality URLs match", () => {
    expect(src).toContain("lowQualityUrl === optimizedUrl");
    expect(src).toContain('data-progressive-same-source={sameSourceProgression ? "true" : "false"}');
    expect(src).toContain("if (sameSourceProgression) return;");
    expect(src).toContain("Same-source presentation uses the displayed <img> as the only prepare.");
  });

  it("keeps genuine low-to-high progression when the URLs differ", () => {
    expect(src).toContain("lowQualityLoaded && !highQualityLoaded");
    expect(src).toContain("q_auto:low");
  });

  it("does not introduce paid render or Cloudinary delivery transforms", () => {
    expect(src).not.toContain("/storage/v1/render/image/");
    expect(src).not.toContain("c_limit");
    expect(src).not.toContain("listMediaDelivery");
  });
});
