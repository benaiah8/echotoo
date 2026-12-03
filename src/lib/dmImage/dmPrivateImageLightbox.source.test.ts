/**
 * M5.6A/B — Private fullscreen image viewer contracts.
 * Pinch/pan runtime gestures remain manual QA.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();

function read(path: string): string {
  return readFileSync(join(root, path), "utf8");
}

describe("M5.6A/B DmPrivateImageLightbox source contracts", () => {
  const lightbox = read(
    "src/components/messages/DmPrivateImageLightbox.tsx"
  );
  const bubble = read("src/components/messages/DmImageBubble.tsx");
  const target = read("src/components/messages/DmMessageActionTarget.tsx");
  const page = read("src/pages/messages/DirectMessagePage.tsx");
  const resolve = read("src/lib/dmImage/resolvePrivateImageViewerUrl.ts");
  const sign = read("src/lib/dmImage/privateImageSign.ts");

  it("opens from DM/group image short-tap and authorizes via resolve", () => {
    expect(page).toContain("DmPrivateImageLightbox");
    expect(page).toContain("privateImageViewer");
    expect(page).toContain("onOpenImage={(src) => {");
    expect(page).toContain("hintSrc: src");
    expect(page).toContain("viewerUserId={viewerUserId}");
    expect(lightbox).toContain("resolvePrivateImageViewerUrl");
    const openStart = page.indexOf("onOpenImage={(src) => {");
    expect(page.slice(openStart, openStart + 320)).not.toContain("isGroup");
  });

  it("uses allowClick so long-press does not open the viewer", () => {
    expect(target).toContain("allowClick");
    expect(target).toContain("onClickCapture");
  });

  it("keeps Swiper Zoom and existing dismiss / lock behavior", () => {
    expect(lightbox).toContain("zoom={ZOOM_OPTS}");
    expect(lightbox).toContain("maxRatio: 3");
    expect(lightbox).toContain("toggle: true");
    expect(lightbox).toContain("subscribeAndroidHardwareBack");
    expect(lightbox).toContain("useOverlayBackgroundScrollLock");
    expect(lightbox).toContain("acquirePullToRefreshBlock");
    expect(lightbox).toContain("zoomScaleRef.current > ZOOMED_EPS");
  });

  it("refreshes securely without public URL fallback or polling", () => {
    expect(resolve).toContain("loadSignedPrivateImage");
    expect(resolve).toContain("resignSignedPrivateImage");
    expect(resolve).toContain("forceRefresh");
    expect(resolve).not.toContain("imgUrlPublic");
    expect(resolve).not.toContain("getPublicUrl");
    expect(lightbox).toContain("recoverFromLoadFailure");
    expect(lightbox).toContain("loadRetryUsedRef");
    expect(lightbox).toContain("forceRefresh: true");
    expect(lightbox).not.toContain("setInterval");
    expect(lightbox).not.toContain("postgres_changes");
    expect(lightbox).not.toContain("imgUrlPublic");
    expect(sign).toContain("signDmImageMessages");
    expect(sign).toContain("inflight");
  });

  it("ignores stale async after close and does not pass blobs to sign", () => {
    expect(lightbox).toContain("resolveGenRef");
    expect(lightbox).toContain("cancelled");
    expect(resolve).toContain("never send to sign API");
    expect(resolve).toContain("getDmSenderImagePreview");
    expect(bubble).toContain("loadSignedPrivateImage");
  });

  it("preserves Reply/Edit long-press wiring", () => {
    expect(page).toContain("DmMessageActionTarget");
    expect(page).toContain("canShowMessageEditAction");
    expect(page).toContain("beginReplyToMessage");
  });
});
