/**
 * @vitest-environment jsdom
 * M5.6C — Private image Save/Download helpers.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { clearDmPrivateImageCache, setDmPrivateSignedView } from "./privateImageCache";
import {
  downloadPrivateDmImageBlob,
  exportPrivateDmImage,
  fetchAuthorizedPrivateDmImage,
  isAuthorizedExportUrl,
  privateDmImageExportFilename,
  validatePrivateDmImageBlob,
} from "./exportPrivateDmImage";

vi.mock("../../api/services/dmImage", () => ({
  signDmImageMessages: vi.fn(),
}));

vi.mock("../storage/utils/capacitorDetection", () => ({
  isNativeApp: vi.fn(() => false),
}));

import { signDmImageMessages } from "../../api/services/dmImage";
import { isNativeApp } from "../storage/utils/capacitorDetection";

const signMock = vi.mocked(signDmImageMessages);
const nativeMock = vi.mocked(isNativeApp);

const message = {
  id: "22222222-2222-4222-8222-222222222222",
  message_kind: "image" as const,
  image_expires_at: "2099-01-01T00:00:00.000Z",
  image_expired_at: null,
};

afterEach(() => {
  clearDmPrivateImageCache();
  signMock.mockReset();
  nativeMock.mockReturnValue(false);
  vi.unstubAllGlobals();
});

describe("exportPrivateDmImage helpers", () => {
  it("builds safe filenames and rejects blob/public-path export URLs", () => {
    expect(privateDmImageExportFilename("image/jpeg")).toBe("echotoo-photo.jpg");
    expect(privateDmImageExportFilename("image/webp")).toBe("echotoo-photo.webp");
    expect(privateDmImageExportFilename("image/png")).toBe("echotoo-photo.png");
    expect(isAuthorizedExportUrl("https://signed.example/x")).toBe(true);
    expect(isAuthorizedExportUrl("blob:http://localhost/1")).toBe(false);
    expect(isAuthorizedExportUrl("r/abcdef")).toBe(false);
  });

  it("validates MIME and size", () => {
    expect(
      validatePrivateDmImageBlob(new Blob([new Uint8Array([1])], { type: "image/jpeg" }))
        .ok
    ).toBe(true);
    expect(
      validatePrivateDmImageBlob(new Blob([], { type: "image/jpeg" })).ok
    ).toBe(false);
    expect(
      validatePrivateDmImageBlob(
        new Blob([new Uint8Array([1])], { type: "application/pdf" })
      ).ok
    ).toBe(false);
  });

  it("fetches authorized https URLs only", async () => {
    const blob = new Blob([new Uint8Array([9, 9, 9])], { type: "image/jpeg" });
    const fetchMock = vi.fn(async () => ({
      ok: true,
      headers: { get: () => "image/jpeg" },
      blob: async () => blob,
    }));
    vi.stubGlobal("fetch", fetchMock);
    const bad = await fetchAuthorizedPrivateDmImage("blob:x");
    expect(bad.ok).toBe(false);

    const good = await fetchAuthorizedPrivateDmImage(
      "https://signed.example/photo"
    );
    expect(good.ok).toBe(true);
    if (good.ok) {
      expect(good.contentType).toBe("image/jpeg");
      expect(good.blob.size).toBe(3);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("revokes object URLs after web download", () => {
    const create = vi.fn(() => "blob:download-1");
    const revoke = vi.fn();
    const click = vi.fn();
    vi.stubGlobal("URL", {
      createObjectURL: create,
      revokeObjectURL: revoke,
    });
    const append = vi
      .spyOn(document.body, "appendChild")
      .mockImplementation((node) => {
        if (node instanceof HTMLAnchorElement) {
          Object.defineProperty(node, "click", { value: click });
        }
        return node;
      });
    const remove = vi
      .spyOn(document.body, "removeChild")
      .mockImplementation((node) => node);

    downloadPrivateDmImageBlob(
      new Blob([new Uint8Array([1])], { type: "image/webp" }),
      "image/webp"
    );
    expect(create).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revoke).toHaveBeenCalledWith("blob:download-1");
    append.mockRestore();
    remove.mockRestore();
  });
});

describe("exportPrivateDmImage authorization", () => {
  it("force-refreshes membership-gated signature before export", async () => {
    setDmPrivateSignedView("viewer", message.id, {
      url: "https://signed.example/stale",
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
          signedUrl: "https://signed.example/fresh",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    const blob = new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(url).toBe("https://signed.example/fresh");
        return {
          ok: true,
          headers: { get: () => "image/jpeg" },
          blob: async () => blob,
        };
      })
    );
    vi.stubGlobal("URL", {
      createObjectURL: () => "blob:out",
      revokeObjectURL: vi.fn(),
    });
    vi.spyOn(document.body, "appendChild").mockImplementation((n) => {
      if (n instanceof HTMLAnchorElement) {
        Object.defineProperty(n, "click", { value: vi.fn() });
      }
      return n;
    });
    vi.spyOn(document.body, "removeChild").mockImplementation((n) => n);

    const result = await exportPrivateDmImage({
      viewerUserId: "viewer",
      message,
    });
    expect(result).toEqual({ ok: true, outcome: "download" });
    expect(signMock).toHaveBeenCalledTimes(1);
  });

  it("blocks expired images and unauthorized signing", async () => {
    expect(
      await exportPrivateDmImage({
        viewerUserId: "viewer",
        message: {
          ...message,
          image_expires_at: "2020-01-01T00:00:00.000Z",
        },
      })
    ).toMatchObject({ ok: false, code: "expired" });
    expect(signMock).not.toHaveBeenCalled();

    signMock.mockResolvedValue({ data: null, error: "Not a member" });
    expect(
      await exportPrivateDmImage({
        viewerUserId: "viewer",
        message,
      })
    ).toMatchObject({ ok: false, code: "unauthorized" });
  });

  it("rejects blob-only authorization for export", async () => {
    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: null,
          expiresIn: null,
        },
      ],
      error: null,
    });
    // Simulate a signed response that somehow lacked https — fail closed.
    setDmPrivateSignedView("viewer", message.id, {
      url: null,
      objectUrl: "blob:local",
      expired: false,
      refreshAfter: Date.now() + 60_000,
      failureKind: null,
    });
    // forceRefresh clears cache then signs — sign returns no URL
    const result = await exportPrivateDmImage({
      viewerUserId: "viewer",
      message,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(["unauthorized", "unavailable"]).toContain(result.code);
    }
  });

  it("ignores success when the viewer closed mid-export", async () => {
    signMock.mockResolvedValue({
      data: [
        {
          messageId: message.id,
          expired: false,
          signedUrl: "https://signed.example/fresh",
          expiresIn: 120,
        },
      ],
      error: null,
    });
    let current = true;
    const result = await exportPrivateDmImage({
      viewerUserId: "viewer",
      message,
      isCurrent: () => {
        current = false;
        return current;
      },
    });
    expect(result).toMatchObject({ ok: false, code: "closed" });
  });
});
