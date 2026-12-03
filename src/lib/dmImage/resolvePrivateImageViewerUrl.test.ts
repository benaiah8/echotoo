/**
 * M5.6B — Private viewer URL authorization / refresh.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clearDmPrivateImageCache,
  getDmSenderImagePreview,
  rememberDmSenderImagePreview,
  setDmPrivateSignedView,
} from "./privateImageCache";
import {
  isPrivateViewerDisplayUrl,
  resolvePrivateImageViewerUrl,
} from "./resolvePrivateImageViewerUrl";

vi.mock("../../api/services/dmImage", () => ({
  signDmImageMessages: vi.fn(),
}));

import { signDmImageMessages } from "../../api/services/dmImage";

const signMock = vi.mocked(signDmImageMessages);

const message = {
  id: "11111111-1111-4111-8111-111111111111",
  message_kind: "image" as const,
  image_expires_at: "2099-01-01T00:00:00.000Z",
  image_expired_at: null,
};

afterEach(() => {
  clearDmPrivateImageCache();
  signMock.mockReset();
});

describe("resolvePrivateImageViewerUrl", () => {
  it("reuses a still-fresh cached signed URL without calling sign", async () => {
    setDmPrivateSignedView("viewer", message.id, {
      url: "https://example.test/signed-fresh",
      objectUrl: null,
      expired: false,
      refreshAfter: Date.now() + 60_000,
      failureKind: null,
    });
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
      hintSrc: "https://example.test/stale-hint",
    });
    expect(result).toEqual({
      status: "ready",
      src: "https://example.test/signed-fresh",
      source: "cache",
    });
    expect(signMock).not.toHaveBeenCalled();
  });

  it("refreshes when the cache entry is past refreshAfter", async () => {
    setDmPrivateSignedView("viewer", message.id, {
      url: "https://example.test/signed-stale",
      objectUrl: null,
      expired: false,
      refreshAfter: Date.now() - 1,
      failureKind: null,
    });
    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: "https://example.test/signed-new",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
      hintSrc: "https://example.test/signed-stale",
    });
    expect(result).toEqual({
      status: "ready",
      src: "https://example.test/signed-new",
      source: "signed",
    });
    expect(signMock).toHaveBeenCalledTimes(1);
    expect(signMock).toHaveBeenCalledWith([message.id]);
  });

  it("forceRefresh resigns even when a fresh cache exists", async () => {
    setDmPrivateSignedView("viewer", message.id, {
      url: "https://example.test/signed-fresh",
      objectUrl: null,
      expired: false,
      refreshAfter: Date.now() + 60_000,
      failureKind: null,
    });
    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: "https://example.test/signed-retry",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
      forceRefresh: true,
    });
    expect(result).toEqual({
      status: "ready",
      src: "https://example.test/signed-retry",
      source: "signed",
    });
    expect(signMock).toHaveBeenCalledTimes(1);
  });

  it("rejects past message-image expiry without signing", async () => {
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message: {
        ...message,
        image_expires_at: "2020-01-01T00:00:00.000Z",
      },
      hintSrc: "https://example.test/signed",
    });
    expect(result).toEqual({ status: "expired" });
    expect(signMock).not.toHaveBeenCalled();
  });

  it("maps sign expired / failure / missing viewer", async () => {
    expect(
      await resolvePrivateImageViewerUrl({
        viewerUserId: "",
        message,
      })
    ).toEqual({ status: "unavailable", reason: "missing_viewer" });

    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: true,
          signedUrl: null,
          expiresIn: null,
        },
      ],
      error: null,
    });
    expect(
      await resolvePrivateImageViewerUrl({
        viewerUserId: "viewer",
        message,
      })
    ).toEqual({ status: "expired" });

    clearDmPrivateImageCache();
    signMock.mockResolvedValue({ data: null, error: "Unauthorized" });
    expect(
      await resolvePrivateImageViewerUrl({
        viewerUserId: "viewer",
        message,
      })
    ).toEqual({ status: "unavailable", reason: "signing_failure" });
  });

  it("uses matching sender blob without calling sign", async () => {
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
    const objectUrl = rememberDmSenderImagePreview("viewer", message.id, blob);
    expect(objectUrl).toBeTruthy();
    expect(getDmSenderImagePreview("viewer", message.id)).toBe(objectUrl);
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
      hintSrc: objectUrl,
    });
    expect(result).toEqual({
      status: "ready",
      src: objectUrl,
      source: "blob",
    });
    expect(signMock).not.toHaveBeenCalled();
  });

  it("does not treat arbitrary https hints as authorized without cache", async () => {
    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: "https://example.test/authorized",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    const result = await resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
      hintSrc: "https://evil.example/public.jpg",
    });
    expect(result.status).toBe("ready");
    if (result.status === "ready") {
      expect(result.src).toBe("https://example.test/authorized");
      expect(result.source).toBe("signed");
    }
    expect(signMock).toHaveBeenCalledTimes(1);
  });

  it("rejects public path helpers and bare storage paths", () => {
    expect(isPrivateViewerDisplayUrl("https://x/y")).toBe(true);
    expect(isPrivateViewerDisplayUrl("blob:http://localhost/1")).toBe(true);
    expect(isPrivateViewerDisplayUrl("r/abcdef")).toBe(false);
    expect(isPrivateViewerDisplayUrl("dm-images/r/x")).toBe(false);
  });

  it("deduplicates concurrent sign requests for the same message", async () => {
    let resolveSign!: (v: Awaited<ReturnType<typeof signDmImageMessages>>) => void;
    const pending = new Promise<Awaited<ReturnType<typeof signDmImageMessages>>>(
      (resolve) => {
        resolveSign = resolve;
      }
    );
    signMock.mockReturnValue(pending);

    const a = resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
    });
    const b = resolvePrivateImageViewerUrl({
      viewerUserId: "viewer",
      message,
    });
    resolveSign({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: "https://example.test/once",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra).toEqual({
      status: "ready",
      src: "https://example.test/once",
      source: "signed",
    });
    expect(rb).toEqual(ra);
    expect(signMock).toHaveBeenCalledTimes(1);
  });
});
