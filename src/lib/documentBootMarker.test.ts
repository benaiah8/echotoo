/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import {
  DOCUMENT_BOOT_STORAGE_KEY,
  __resetDocumentBootMarkerForTests,
  readDocumentBootMarker,
  recordDocumentBoot,
} from "./documentBootMarker";

afterEach(() => {
  __resetDocumentBootMarkerForTests();
  sessionStorage.clear();
});

describe("document boot marker", () => {
  it("records one boot for the document and ignores a later remount call", () => {
    const first = recordDocumentBoot(sessionStorage);
    const second = recordDocumentBoot(sessionStorage);
    expect(first.boot).toBe(1);
    expect(second).toBe(first);
    expect(readDocumentBootMarker()?.boot).toBe(1);
    expect(JSON.parse(sessionStorage.getItem(DOCUMENT_BOOT_STORAGE_KEY) ?? "{}").boot).toBe(1);
  });

  it("increments only when a new document reads the previous boot", () => {
    recordDocumentBoot(sessionStorage);
    __resetDocumentBootMarkerForTests();
    const next = recordDocumentBoot(sessionStorage);
    expect(next.boot).toBe(2);
    expect(next.platform).toBe("web");
    expect(next).not.toHaveProperty("userId");
  });

  it("still records a marker when sessionStorage refuses writes", () => {
    const blocked = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    const marker = recordDocumentBoot(blocked);
    expect(marker.boot).toBe(1);
    expect(marker.navigationType.length).toBeGreaterThan(0);
  });
});
