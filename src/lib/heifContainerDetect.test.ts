import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const HEIF_BRANDS = new Set([
  "heic",
  "heix",
  "heim",
  "heis",
  "hevc",
  "hevx",
  "mif1",
  "msf1",
  "heif",
]);

/** Mirrors EchoPhotoNormalizeEngine.isHeifContainer brand rules for synthetic headers. */
function isHeifContainerBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 16) return false;
  if (
    bytes[4] !== 0x66 ||
    bytes[5] !== 0x74 ||
    bytes[6] !== 0x79 ||
    bytes[7] !== 0x70
  ) {
    return false;
  }
  const declaredSize =
    (bytes[0]! << 24) | (bytes[1]! << 16) | (bytes[2]! << 8) | bytes[3]!;
  if (declaredSize === 1 || (declaredSize !== 0 && declaredSize < 16)) {
    return false;
  }
  const boxLimit =
    declaredSize === 0 ? Math.min(bytes.length, 256) : Math.min(declaredSize, 256, bytes.length);

  const brandAt = (offset: number): string =>
    String.fromCharCode(
      bytes[offset]! | 0x20,
      bytes[offset + 1]! | 0x20,
      bytes[offset + 2]! | 0x20,
      bytes[offset + 3]! | 0x20,
    );

  if (HEIF_BRANDS.has(brandAt(8))) return true;
  for (let offset = 16; offset + 4 <= boxLimit; offset += 4) {
    if (HEIF_BRANDS.has(brandAt(offset))) return true;
  }
  return false;
}

function ftypBox(major: string, compatible: string[], trailing: number[] = []): Uint8Array {
  const brands = [major, "\0\0\0\0", ...compatible];
  const size = 8 + brands.length * 4;
  const bytes = new Uint8Array(size + trailing.length);
  bytes[0] = (size >>> 24) & 0xff;
  bytes[1] = (size >>> 16) & 0xff;
  bytes[2] = (size >>> 8) & 0xff;
  bytes[3] = size & 0xff;
  bytes.set([0x66, 0x74, 0x79, 0x70], 4);
  brands.forEach((brand, index) => {
    const offset = 8 + index * 4;
    for (let i = 0; i < 4; i += 1) bytes[offset + i] = brand.charCodeAt(i);
  });
  trailing.forEach((value, index) => {
    bytes[size + index] = value;
  });
  return bytes;
}

describe("HEIF container detection contract", () => {
  it("accepts HEIC brands even when later header bytes are not ASCII", () => {
    const heic = ftypBox("heic", ["mif1", "miaf"], [0x00, 0x00, 0x00, 0x80, 0x6d, 0x65, 0x74, 0x61]);
    expect(isHeifContainerBytes(heic)).toBe(true);
    const heif = ftypBox("mif1", ["heic"], [0xff, 0x80]);
    expect(isHeifContainerBytes(heif)).toBe(true);
  });

  it("rejects JPEG, PNG, truncated files, and ftyp boxes without HEIF brands", () => {
    expect(isHeifContainerBytes(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]))).toBe(
      false,
    );
    expect(
      isHeifContainerBytes(
        Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]),
      ),
    ).toBe(false);
    expect(isHeifContainerBytes(Uint8Array.from([0, 0, 0, 12, 0x66, 0x74, 0x79, 0x70]))).toBe(false);
    expect(isHeifContainerBytes(ftypBox("isom", ["mp41", "avc1"]))).toBe(false);
  });

  it("keeps the native detector on raw brand bytes", () => {
    const swift = readFileSync(
      join(process.cwd(), "ios/App/App/plugins/EchoPhotoNormalize/EchoPhotoNormalizeEngine.swift"),
      "utf8",
    );
    expect(swift).toContain("brandIsHeif");
    expect(swift).toContain('Array("heic".utf8)');
    expect(swift).not.toContain("encoding: .ascii");
    expect(swift).toContain("isHeifImageSource");
  });
});
