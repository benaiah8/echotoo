/**
 * M5.6C — Save/Download wiring in the private lightbox (source contracts).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("M5.6C private image save source contracts", () => {
  const lightbox = read(
    "src/components/messages/DmPrivateImageLightbox.tsx"
  );
  const exportLib = read("src/lib/dmImage/exportPrivateDmImage.ts");
  const page = read("src/pages/messages/DirectMessagePage.tsx");

  it("shows Save only for exportable ready images and disables while exporting", () => {
    expect(lightbox).toContain("data-dm-private-lightbox-save");
    expect(lightbox).toContain('aria-label={exporting ? "Saving photo…" : "Save photo"}');
    expect(lightbox).toContain("canExport");
    expect(lightbox).toContain("showSave");
    expect(lightbox).toContain("saveDisabled");
    expect(lightbox).toContain("exportBusyRef");
    expect(lightbox).toContain("phase.kind !== \"ready\" || !phase.canExport");
  });

  it("fresh-authorizes before export and rejects sender blobs", () => {
    expect(lightbox).toContain("exportPrivateDmImage");
    expect(exportLib).toContain("forceRefresh: true");
    expect(exportLib).toContain("hintSrc: null");
    expect(exportLib).toContain("authorized.source === \"blob\"");
    expect(exportLib).toContain("isAuthorizedExportUrl");
    expect(exportLib).not.toContain("imgUrlPublic");
    expect(exportLib).not.toContain("getPublicUrl");
  });

  it("supports web download and native Cache + Share without new plugins", () => {
    expect(exportLib).toContain("downloadPrivateDmImageBlob");
    expect(exportLib).toContain("sharePrivateDmImageNative");
    expect(exportLib).toContain("Directory.Cache");
    expect(exportLib).toContain("Share.share");
    expect(exportLib).toContain("echotoo-photo");
    expect(exportLib).toContain("revokeObjectURL");
    expect(exportLib).toContain("@capacitor/filesystem");
    expect(exportLib).toContain("@capacitor/share");
  });

  it("preserves zoom/back chrome and shared DM+group page wiring", () => {
    expect(lightbox).toContain("zoom={ZOOM_OPTS}");
    expect(lightbox).toContain("subscribeAndroidHardwareBack");
    expect(lightbox).toContain("data-dm-private-lightbox-close");
    expect(page).toContain("DmPrivateImageLightbox");
    expect(page).toContain("viewerUserId={viewerUserId}");
    expect(lightbox).not.toContain("setInterval");
    expect(lightbox).not.toContain("postgres_changes");
  });
});
