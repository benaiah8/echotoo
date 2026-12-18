import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(new URL(`../../../${rel}`, import.meta.url), "utf8");
}

describe("ProfilePhotoQuickSetup source — qualifying slots", () => {
  const src = read("src/components/profile/ProfilePhotoQuickSetup.tsx");

  it("builds the three-card stack from qualifying uploads only", () => {
    expect(src).toContain("listQualifyingUploadedProfilePhotos");
    expect(src).toContain("listQualifyingUploadedProfilePhotos(photosProp)");
    expect(src).not.toMatch(
      /const normalizedPhotos = useMemo\(\s*\(\) => normalizeProfilePhotos\(photosProp\)/,
    );
  });
});
