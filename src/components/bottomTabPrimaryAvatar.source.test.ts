import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function read(rel: string): string {
  return readFileSync(new URL(`../../${rel}`, import.meta.url), "utf8");
}

describe("BottomTab primary avatar — qualifying face", () => {
  const src = read("src/components/BottomTab.tsx");
  const publish = read("src/lib/publishProfileIdentityRow.ts");

  it("selects primary face from profile_photos, not raw avatar_url alone", () => {
    expect(src).toContain("resolvePrimaryProfileFaceUrl");
    expect(src).toContain("applyViewerFaceFromProfile");
    expect(src).toContain("isLoadableUploadedAvatar");
    expect(src).not.toMatch(
      /const url = profile\?\.avatar_url \?\? null;\s*const name = profile\?\.display_name/,
    );
  });

  it("9. prefers profile:updated detail (no extra profile request per avatar update)", () => {
    expect(src).toContain("detail?.profile");
    expect(src).toContain("ownerId === expectedUserId");
    expect(src).toContain("applyViewerFaceFromProfile(profile");
    expect(src).toContain("sessionStillOwns");
    expect(src).toContain("capturedGeneration");
    const onUpdatedIdx = src.indexOf("const onUpdated = (event: Event)");
    const applyIdx = src.indexOf(
      "applyViewerFaceFromProfile(profile,",
      onUpdatedIdx,
    );
    expect(onUpdatedIdx).toBeGreaterThan(-1);
    expect(applyIdx).toBeGreaterThan(onUpdatedIdx);
  });

  it("10. photo writes normalize managed-own slots", () => {
    expect(publish).toContain("normalizeQualifyingProfilePhotosForWrite");
    expect(publish).toContain("uniqueOrderedProfilePhotos(nextPhotos)");
    expect(publish).toContain("userId");
    expect(publish).toContain("resolvePrimaryProfileFaceUrl");
    expect(publish).toContain("user_id: row.user_id");
  });

  it("never seeds from unscoped my_avatar_url; disables Avatar cache writes", () => {
    expect(src).toContain("readViewerScopedCachedAvatar");
    expect(src).toContain("clearLegacyViewerPresentationKeys");
    expect(src).toContain("persistUrlToCache={false}");
    expect(src).not.toContain('localStorage.getItem("my_avatar_url")');
    expect(src).toContain("publishVerifiedViewerFace");
  });
});
