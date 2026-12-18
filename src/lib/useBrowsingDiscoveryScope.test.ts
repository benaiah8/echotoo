import { describe, expect, it } from "vitest";
import { heldBrowsingScope } from "./useBrowsingDiscoveryScope";

describe("held browsing scope", () => {
  it("follows the live city only while the surface is showing", () => {
    expect(heldBrowsingScope(true, ":vegas", ":addis")).toBe(":vegas");
    expect(heldBrowsingScope(false, ":vegas", ":addis")).toBe(":addis");
  });
});
