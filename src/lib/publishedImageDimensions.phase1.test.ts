/**
 * Phase 1: persist final image width/height through normalize → draft → media_order → PublishedMediaItem.
 * No carousel / frame-policy behavior changes.
 */
import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  mapDraftMediaOrderToPublished,
  withOptionalImageDimensions,
  positiveMediaDimension,
  imageOrderItem,
  rememberImageMediaDimensions,
  writeDraftMediaOrderState,
  readDraftMediaOrderState,
} from "./createDraftMediaOrder";
import {
  buildPublishedMediaItems,
  isPublishedMediaOrder,
} from "./publishedMedia/types";

function read(rel: string) {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function installLocalStorage(): void {
  const store = new Map<string, string>();
  const api = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, String(v));
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() {
      return store.size;
    },
  };
  Object.defineProperty(globalThis, "localStorage", {
    value: api,
    configurable: true,
  });
}

describe("Phase 1 published image dimensions", () => {
  beforeEach(() => {
    installLocalStorage();
    localStorage.clear();
  });
  afterEach(() => {
    localStorage.clear();
  });

  it("positiveMediaDimension accepts only positive finite integers", () => {
    expect(positiveMediaDimension(1080)).toBe(1080);
    expect(positiveMediaDimension(1080.4)).toBe(1080);
    expect(positiveMediaDimension(0)).toBeUndefined();
    expect(positiveMediaDimension(-3)).toBeUndefined();
    expect(positiveMediaDimension(NaN)).toBeUndefined();
    expect(positiveMediaDimension("900")).toBeUndefined();
  });

  it("withOptionalImageDimensions only sets both when valid", () => {
    expect(
      withOptionalImageDimensions({ kind: "image", url: "a" }, 100, 200),
    ).toEqual({ kind: "image", url: "a", width: 100, height: 200 });
    expect(
      withOptionalImageDimensions({ kind: "image", url: "a" }, 100, undefined),
    ).toEqual({ kind: "image", url: "a" });
  });

  it("normalize + prepare return final width/height fields (source)", () => {
    const pipeline = read("src/lib/postImagePipeline.ts");
    expect(pipeline).toContain("width?: number");
    expect(pipeline).toContain("height?: number");
    expect(pipeline).toMatch(/width:\s*w,\s*height:\s*h/);
    expect(pipeline).toContain("width,");
    expect(pipeline).toContain("height,");

    const prepare = read("src/lib/prepareImageForUpload.ts");
    expect(prepare).toContain("width: normalized.width");
    expect(prepare).toContain("height: normalized.height");
  });

  it("create draft persist wires width/height (source)", () => {
    const provider = read("src/components/create/CreatePostMediaProvider.tsx");
    expect(provider).toContain("width: normalized.width");
    expect(provider).toContain("height: normalized.height");
    expect(provider).toContain("patchDraftMediaOrderImageDimensions");
  });

  it("draft media order parse round-trip preserves dimensions", () => {
    writeDraftMediaOrderState({
      mediaOrder: [
        imageOrderItem("https://cdn.example/a.jpg", "cid-1", {
          width: 800,
          height: 1200,
        }),
      ],
      imageMediaClientIds: { "https://cdn.example/a.jpg": "cid-1" },
    });
    const round = readDraftMediaOrderState();
    expect(round.mediaOrder[0]).toMatchObject({
      kind: "image",
      url: "https://cdn.example/a.jpg",
      width: 800,
      height: 1200,
    });
  });

  it("mapDraftMediaOrderToPublished copies dimensions from order / draft map", () => {
    rememberImageMediaDimensions("https://cdn.example/a.jpg", 900, 1600);
    const published = mapDraftMediaOrderToPublished(
      [
        imageOrderItem("https://cdn.example/a.jpg", "cid-1", {
          width: 900,
          height: 1600,
        }),
      ],
      null,
    );
    expect(published).toEqual([
      {
        kind: "image",
        url: "https://cdn.example/a.jpg",
        width: 900,
        height: 1600,
      },
    ]);
  });

  it("isPublishedMediaOrder accepts optional width/height and legacy url-only", () => {
    expect(
      isPublishedMediaOrder([
        {
          kind: "image",
          url: "https://cdn.example/a.jpg",
          width: 1,
          height: 2,
        },
      ]),
    ).toBe(true);
    expect(
      isPublishedMediaOrder([
        { kind: "image", url: "https://cdn.example/a.jpg" },
      ]),
    ).toBe(true);
  });

  it("buildPublishedMediaItems exposes image dimensions from media_order", () => {
    const items = buildPublishedMediaItems({
      imageUrls: ["https://cdn.example/a.jpg"],
      mediaOrder: [
        {
          kind: "image",
          url: "https://cdn.example/a.jpg",
          width: 720,
          height: 1280,
        },
      ],
      postMedia: [],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      kind: "image",
      width: 720,
      height: 1280,
    });
  });

  it("legacy media_order without dimensions still builds", () => {
    const items = buildPublishedMediaItems({
      imageUrls: ["https://cdn.example/legacy.jpg"],
      mediaOrder: [{ kind: "image", url: "https://cdn.example/legacy.jpg" }],
      postMedia: [],
    });
    expect(items[0]?.kind).toBe("image");
    if (items[0]?.kind === "image") {
      expect(items[0].width).toBeUndefined();
      expect(items[0].height).toBeUndefined();
    }
  });

  it("does not change carousel frame resolver / cover policy (source)", () => {
    const resolver = read(
      "src/lib/publishedMedia/resolvePublishedMultiMediaFrame.ts",
    );
    const hook = read("src/lib/publishedMedia/usePublishedMultiMediaFrame.ts");
    const surface = read("src/components/PublishedMediaSurface.tsx");
    expect(resolver).toContain("findPrimaryPublishedVideoAspectRatio");
    expect(hook).toContain("imageAspectSamples: []");
    expect(surface).toContain('fit={singleImage ? "contain" : "cover"}');
  });

  it("editPublishedMedia preserves image dimensions when remapping (source)", () => {
    const edit = read("src/lib/editPublishedMedia.ts");
    expect(edit).toContain("width: item.width");
    expect(edit).toContain("height: item.height");
  });
});
